"""KT inference engine.

Wraps SimpleKT with:
  - GPU semaphore (max 8 concurrent forward passes)
  - Checkpoint loading (optional)
  - KTDataset tensor builder
  - async infer() → dict[concept_id → mastery_prob]
"""
from __future__ import annotations

import asyncio
import logging
import os
from dataclasses import dataclass, field
from typing import Any

import torch
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.config import Settings
from app.models.simplekt import SimpleKT

logger = logging.getLogger(__name__)

# Module-level GPU semaphore: initialised in load_model()
_gpu_semaphore: asyncio.Semaphore | None = None
_model: SimpleKT | None = None
_device: torch.device | None = None
_kc_vocab: dict[str, int] = {}


@dataclass
class KTSample:
    """A single student interaction sequence."""
    concept_ids: list[int]    # zero-padded to seq_len
    question_ids: list[int]   # zero-padded to seq_len
    responses: list[int]      # zero-padded to seq_len
    seq_len: int


def build_kt_dataset(
    interactions: list[dict[str, Any]],
    concept_id_map: dict[str, int],
    question_id_map: dict[str, int],
    seq_len: int,
    n_question: int,
    n_pid: int,
) -> KTSample:
    """Convert a list of interaction dicts into a padded KTSample.

    Each interaction dict has keys: concept_id (str), question_id (str), correct (bool).
    IDs are mapped to integer indices using the supplied maps; unknown IDs fall back to
    index 0 (pad token).
    """
    concept_ids: list[int] = []
    question_ids: list[int] = []
    responses: list[int] = []

    for item in interactions[-seq_len:]:  # truncate long sequences from the left
        cid = concept_id_map.get(str(item.get("concept_id", "")), 0)
        qid = question_id_map.get(str(item.get("question_id", "")), 0)
        r = 1 if item.get("correct", False) else 0

        # Clamp to valid embedding range
        cid = min(max(cid, 0), n_question)
        qid = min(max(qid, 0), n_pid)

        concept_ids.append(cid)
        question_ids.append(qid)
        responses.append(r)

    # Pad to seq_len (right-pad with zeros)
    actual_len = len(concept_ids)
    pad = seq_len - actual_len
    concept_ids = concept_ids + [0] * pad
    question_ids = question_ids + [0] * pad
    responses = responses + [0] * pad

    return KTSample(
        concept_ids=concept_ids,
        question_ids=question_ids,
        responses=responses,
        seq_len=actual_len,
    )


def load_model(settings: Settings) -> SimpleKT:
    """Initialise the SimpleKT model.  Loads checkpoint if MODEL_CHECKPOINT_PATH is set."""
    global _model, _device, _gpu_semaphore

    _device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    logger.info("KT engine using device: %s", _device)

    model = SimpleKT(
        n_question=settings.kt_n_question,
        n_pid=settings.kt_n_pid,
        d_model=settings.kt_d_model,
        n_blocks=settings.kt_n_blocks,
        dropout=settings.kt_dropout,
        num_attn_heads=settings.kt_n_heads,
        seq_len=settings.kt_seq_len,
    )

    checkpoint_path = settings.model_checkpoint_path
    if checkpoint_path and os.path.isfile(checkpoint_path):
        logger.info("Loading KT checkpoint from %s", checkpoint_path)
        state = torch.load(checkpoint_path, map_location=_device, weights_only=True)
        # Accept both raw state_dicts and Lightning-style checkpoints
        if "state_dict" in state:
            state = state["state_dict"]
        model.load_state_dict(state, strict=False)
        logger.info("Checkpoint loaded successfully")
    else:
        logger.warning(
            "No checkpoint loaded (MODEL_CHECKPOINT_PATH=%r); using random weights",
            checkpoint_path,
        )

    model.to(_device)
    model.eval()
    _model = model

    _gpu_semaphore = asyncio.Semaphore(settings.kt_max_concurrent)
    logger.info("GPU semaphore initialised (max_concurrent=%d)", settings.kt_max_concurrent)
    return model


async def load_kc_vocab(settings: Settings) -> dict[str, int]:
    """Load stable KC name/id vocabulary from lms-core knowledge_concept rows."""
    global _kc_vocab
    engine = create_async_engine(settings.database_url, pool_pre_ping=True)
    try:
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        async with session_factory() as db:
            result = await db.execute(
                text("SELECT id::text AS id, name FROM knowledge_concept ORDER BY id")
            )
            rows = result.mappings().all()
            vocab: dict[str, int] = {}
            used: set[int] = {0}
            for ordinal, row in enumerate(rows, start=1):
                raw_key = row["id"] or row["name"]
                slot = ordinal % settings.kt_n_question
                if slot == 0:
                    slot = 1
                while slot in used:
                    slot = (slot + 1) % settings.kt_n_question
                    if slot == 0:
                        slot = 1
                used.add(slot)
                vocab[str(raw_key)] = slot
                if row["name"]:
                    vocab.setdefault(str(row["name"]), slot)
            _kc_vocab = vocab
            return _kc_vocab
    finally:
        await engine.dispose()


def get_kc_vocab() -> dict[str, int]:
    return dict(_kc_vocab)


def get_model() -> SimpleKT:
    if _model is None:
        raise RuntimeError("KT model not initialised; call load_model() first")
    return _model


async def infer(
    interactions: list[dict[str, Any]],
    concept_names: list[str],
    settings: Settings,
) -> dict[str, float]:
    """Run the main KT engine forward pass.

    Returns a dict mapping each concept name to an estimated mastery probability.
    The last sequence position's prediction is used as current mastery.
    """
    global _gpu_semaphore

    if _gpu_semaphore is None:
        raise RuntimeError("KT engine not initialised; call load_model() first")

    model = get_model()

    # Build concept name → stable DB-backed index (1-based; 0 is padding).
    concept_id_map: dict[str, int] = {}
    question_id_map: dict[str, int] = {}
    used_cids: set[int] = {0, *_kc_vocab.values()}  # 0 is padding
    used_qids: set[int] = {0}
    for i, name in enumerate(concept_names):
        cid = _kc_vocab.get(str(name), 0)
        if cid == 0:
            cid = (i + 1) % settings.kt_n_question
            while cid in used_cids:
                cid = (cid + 1) % settings.kt_n_question
                if cid == 0:
                    cid = 1
            used_cids.add(cid)
        concept_id_map[name] = cid

        qid = (i + 1) % settings.kt_n_pid
        while qid in used_qids:
            qid = (qid + 1) % settings.kt_n_pid
            if qid == 0:
                qid = 1
        used_qids.add(qid)
        question_id_map[name] = qid

    sample = build_kt_dataset(
        interactions=interactions,
        concept_id_map=concept_id_map,
        question_id_map=question_id_map,
        seq_len=settings.kt_seq_len,
        n_question=settings.kt_n_question,
        n_pid=settings.kt_n_pid,
    )

    # Build tensors (batch size = 1)
    c_ids = torch.tensor([sample.concept_ids], dtype=torch.long, device=_device)
    q_ids = torch.tensor([sample.question_ids], dtype=torch.long, device=_device)
    r_ids = torch.tensor([sample.responses], dtype=torch.long, device=_device)

    # Acquire semaphore before running on GPU
    try:
        async with asyncio.timeout(30):
            async with _gpu_semaphore:
                preds = await asyncio.get_running_loop().run_in_executor(
                    None, _forward_sync, model, c_ids, q_ids, r_ids
                )
    except TimeoutError:
        from fastapi import HTTPException, status
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GPU inference queue timeout (30s) — please retry",
        )

    # preds shape: (1, seq_len)
    preds_np = preds[0].cpu().numpy()  # (seq_len,)

    # For each concept name, find the last position where that concept appeared
    mastery: dict[str, float] = {}
    actual_len = sample.seq_len if sample.seq_len > 0 else 1

    for name in concept_names:
        idx = concept_id_map.get(name, 0)
        concept_arr = sample.concept_ids
        # Find last occurrence of this concept in the actual sequence
        last_pos = None
        for pos in range(actual_len - 1, -1, -1):
            if concept_arr[pos] == idx:
                last_pos = pos
                break
        if last_pos is not None:
            mastery_pos = min(last_pos + 1, actual_len - 1)
            mastery[name] = float(preds_np[mastery_pos])
        else:
            # Concept not seen: use the final position prediction as a prior
            mastery[name] = float(preds_np[actual_len - 1])

    return mastery


def _forward_sync(
    model: SimpleKT,
    c_ids: torch.Tensor,
    q_ids: torch.Tensor,
    r_ids: torch.Tensor,
) -> torch.Tensor:
    """Synchronous forward pass — runs in a thread pool executor."""
    with torch.no_grad():
        return model(c_ids, q_ids, r_ids)
