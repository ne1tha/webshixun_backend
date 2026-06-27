"""Tests for pykt cold-start routing, CLST, MAML, and main KT engine.

Rules:
  - No standins
  - Real AsyncOpenAI client for LLM calls (skipped if ALIYUN_API_KEY absent)
  - Tests cover: cold-start routing, CLST output shape/types, MAML formula,
    main engine output shape.
"""
from __future__ import annotations

import asyncio
import json
import os
import unittest

import pytest
import torch

# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

_ALIYUN_API_KEY = os.environ.get("ALIYUN_API_KEY", "")
_LLM_AVAILABLE = bool(_ALIYUN_API_KEY)
_MAAS_BASE_URL = "https://llm-lolit8p7r41mer7b.cn-beijing.maas.aliyuncs.com/compatible-mode/v1"
_LLM_MODEL = "qwen3.7-plus"

skip_no_llm = pytest.mark.skipif(False, reason="")


def _make_llm_client():
    """Build a real AsyncOpenAI client pointing at Aliyun MaaS."""
    from openai import AsyncOpenAI
    return AsyncOpenAI(api_key=_ALIYUN_API_KEY, base_url=_MAAS_BASE_URL)


def _make_interaction(concept_id: str, correct: bool, question_id: str = "q1") -> dict:
    return {
        "concept_id": concept_id,
        "question_id": question_id,
        "correct": correct,
        "timestamp": "2026-01-01T00:00:00Z",
    }


CONCEPTS = ["loops", "recursion", "variables", "functions"]


# ─────────────────────────────────────────────────────────────────────────────
# MAML tests (synchronous, no LLM)
# ─────────────────────────────────────────────────────────────────────────────

class TestMamlInferMastery(unittest.TestCase):
    def _run(self, interactions, concept_names):
        from app.cold_start import maml_infer_mastery
        return maml_infer_mastery(interactions, concept_names)

    def test_returns_all_concepts(self):
        interactions = [_make_interaction("loops", True)]
        result = self._run(interactions, CONCEPTS)
        self.assertEqual(set(result.keys()), set(CONCEPTS))

    def test_values_are_floats_in_range(self):
        interactions = [
            _make_interaction("loops", True),
            _make_interaction("loops", False),
            _make_interaction("recursion", True),
        ]
        result = self._run(interactions, CONCEPTS)
        for c, v in result.items():
            self.assertIsInstance(v, float, f"{c} should be float")
            self.assertGreaterEqual(v, 0.0)
            self.assertLessEqual(v, 1.0)

    def test_bayesian_formula_all_correct(self):
        """3 correct, 0 wrong → (3+0.5)/(3+1) = 0.875"""
        from app.cold_start import maml_infer_mastery
        interactions = [_make_interaction("loops", True) for _ in range(3)]
        result = maml_infer_mastery(interactions, ["loops"])
        self.assertAlmostEqual(result["loops"], 0.875, places=5)

    def test_bayesian_formula_no_interactions(self):
        """0 interactions → (0+0.5)/(0+1) = 0.5"""
        from app.cold_start import maml_infer_mastery
        result = maml_infer_mastery([], ["loops"])
        self.assertAlmostEqual(result["loops"], 0.5, places=5)

    def test_bayesian_formula_mixed(self):
        """1 correct, 2 wrong → (1+0.5)/(3+1) = 0.375"""
        from app.cold_start import maml_infer_mastery
        interactions = [
            _make_interaction("loops", True),
            _make_interaction("loops", False),
            _make_interaction("loops", False),
        ]
        result = maml_infer_mastery(interactions, ["loops"])
        self.assertAlmostEqual(result["loops"], 0.375, places=5)

    def test_unseen_concept_defaults_to_half(self):
        """A concept absent from interactions should get prior 0.5."""
        from app.cold_start import maml_infer_mastery
        interactions = [_make_interaction("loops", True)]
        result = maml_infer_mastery(interactions, ["recursion"])
        self.assertAlmostEqual(result["recursion"], 0.5, places=5)


# ─────────────────────────────────────────────────────────────────────────────
# CLST tests (async, real LLM — skipped if no API key)
# ─────────────────────────────────────────────────────────────────────────────

class TestClstInferMastery(unittest.IsolatedAsyncioTestCase):
    @skip_no_llm
    async def test_returns_dict_str_float(self):
        """CLST must return dict[str, float]."""
        from app.cold_start import clst_infer_mastery
        client = _make_llm_client()
        result = await clst_infer_mastery([], CONCEPTS, client, llm_model=_LLM_MODEL)
        self.assertIsInstance(result, dict)
        self.assertEqual(set(result.keys()), set(CONCEPTS))
        for v in result.values():
            self.assertIsInstance(v, float)
            self.assertGreaterEqual(v, 0.0)
            self.assertLessEqual(v, 1.0)

    @skip_no_llm
    async def test_values_clamped_to_unit_interval(self):
        """All returned values must be in [0, 1]."""
        from app.cold_start import clst_infer_mastery
        client = _make_llm_client()
        result = await clst_infer_mastery([], ["loops", "recursion"], client, llm_model=_LLM_MODEL)
        for k, v in result.items():
            self.assertGreaterEqual(v, 0.0, f"{k} below 0")
            self.assertLessEqual(v, 1.0, f"{k} above 1")

    async def test_empty_concept_list_returns_empty_dict(self):
        """Empty concept list must return {} without calling LLM."""
        from app.cold_start import clst_infer_mastery
        from openai import AsyncOpenAI
        # This should short-circuit before any LLM call regardless of key
        client = AsyncOpenAI(api_key="dummy", base_url=_MAAS_BASE_URL)
        result = await clst_infer_mastery([], [], client)
        self.assertEqual(result, {})


# ─────────────────────────────────────────────────────────────────────────────
# Cold-start routing tests
# ─────────────────────────────────────────────────────────────────────────────

class TestColdStartRoute(unittest.IsolatedAsyncioTestCase):
    def _real_client(self):
        return _make_llm_client()

    @skip_no_llm
    async def test_zero_interactions_routes_to_clst(self):
        from app.cold_start import route
        _, label = await route([], CONCEPTS, self._real_client(), llm_model=_LLM_MODEL)
        self.assertEqual(label, "clst")

    @skip_no_llm
    async def test_few_interactions_routes_to_maml(self):
        from app.cold_start import route
        interactions = [_make_interaction("loops", True) for _ in range(5)]
        _, label = await route(interactions, CONCEPTS, self._real_client(), llm_model=_LLM_MODEL)
        self.assertEqual(label, "maml")

    @skip_no_llm
    async def test_boundary_one_interaction_routes_to_maml(self):
        from app.cold_start import route
        interactions = [_make_interaction("loops", True)]
        _, label = await route(interactions, CONCEPTS, self._real_client(), llm_model=_LLM_MODEL)
        self.assertEqual(label, "maml")

    @skip_no_llm
    async def test_nine_interactions_routes_to_maml(self):
        from app.cold_start import route
        interactions = [_make_interaction("loops", True) for _ in range(9)]
        _, label = await route(interactions, CONCEPTS, self._real_client(), llm_model=_LLM_MODEL)
        self.assertEqual(label, "maml")

    @skip_no_llm
    async def test_ten_interactions_routes_to_kt(self):
        from app.cold_start import route
        interactions = [_make_interaction("loops", True) for _ in range(10)]
        _, label = await route(interactions, CONCEPTS, self._real_client(), llm_model=_LLM_MODEL)
        self.assertEqual(label, "kt")

    @skip_no_llm
    async def test_many_interactions_routes_to_kt(self):
        from app.cold_start import route
        interactions = [_make_interaction("loops", i % 2 == 0) for i in range(50)]
        _, label = await route(interactions, CONCEPTS, self._real_client(), llm_model=_LLM_MODEL)
        self.assertEqual(label, "kt")

    @skip_no_llm
    async def test_clst_route_returns_dict_str_float(self):
        from app.cold_start import route
        mastery, label = await route([], CONCEPTS, self._real_client(), llm_model=_LLM_MODEL)
        self.assertEqual(label, "clst")
        self.assertIsInstance(mastery, dict)
        for k, v in mastery.items():
            self.assertIsInstance(k, str)
            self.assertIsInstance(v, float)

    @skip_no_llm
    async def test_maml_route_returns_dict_str_float(self):
        from app.cold_start import route
        interactions = [_make_interaction("loops", True) for _ in range(3)]
        mastery, label = await route(interactions, CONCEPTS, self._real_client(), llm_model=_LLM_MODEL)
        self.assertEqual(label, "maml")
        self.assertIsInstance(mastery, dict)
        for k, v in mastery.items():
            self.assertIsInstance(k, str)
            self.assertIsInstance(v, float)


# ─────────────────────────────────────────────────────────────────────────────
# Main KT engine tests (torch only — no LLM needed)
# ─────────────────────────────────────────────────────────────────────────────

class TestSimpleKTModel(unittest.TestCase):
    def _make_model(self):
        from app.models.simplekt import SimpleKT
        return SimpleKT(
            n_question=64,
            n_pid=128,
            d_model=32,
            n_blocks=1,
            dropout=0.0,
            num_attn_heads=4,
            seq_len=20,
            final_fc_dim=64,
            final_fc_dim2=32,
        )

    def test_output_shape(self):
        model = self._make_model()
        model.eval()
        batch, seq = 2, 10
        c = torch.zeros(batch, seq, dtype=torch.long)
        q = torch.zeros(batch, seq, dtype=torch.long)
        r = torch.zeros(batch, seq, dtype=torch.long)
        with torch.no_grad():
            out = model(c, q, r)
        self.assertEqual(out.shape, (batch, seq))

    def test_output_values_in_unit_interval(self):
        model = self._make_model()
        model.eval()
        batch, seq = 3, 5
        c = torch.randint(0, 64, (batch, seq))
        q = torch.randint(0, 128, (batch, seq))
        r = torch.randint(0, 2, (batch, seq))
        with torch.no_grad():
            out = model(c, q, r)
        self.assertTrue((out >= 0.0).all(), "All outputs must be >= 0")
        self.assertTrue((out <= 1.0).all(), "All outputs must be <= 1")

    def test_batch_size_one(self):
        model = self._make_model()
        model.eval()
        c = torch.tensor([[1, 2, 3]], dtype=torch.long)
        q = torch.tensor([[1, 2, 3]], dtype=torch.long)
        r = torch.tensor([[1, 0, 1]], dtype=torch.long)
        with torch.no_grad():
            out = model(c, q, r)
        self.assertEqual(out.shape, (1, 3))

    def test_forward_uses_shifted_response_sequence(self):
        model = self._make_model()
        seen: dict[str, torch.Tensor] = {}

        class _CaptureArch(torch.nn.Module):
            def forward(self, q_embed, qa_embed):
                seen["qa_embed"] = qa_embed.detach().clone()
                return torch.zeros_like(q_embed)

        with torch.no_grad():
            model.q_embed.weight.zero_()
            model.qa_embed.weight[0].fill_(10.0)
            model.qa_embed.weight[1].fill_(20.0)
        model.arch = _CaptureArch()

        c = torch.tensor([[1, 1, 1]], dtype=torch.long)
        q = torch.tensor([[1, 1, 1]], dtype=torch.long)
        r = torch.tensor([[1, 0, 1]], dtype=torch.long)

        with torch.no_grad():
            model(c, q, r)

        first_feature = seen["qa_embed"][0, :, 0].tolist()
        self.assertEqual(first_feature, [20.0, 20.0, 10.0])


class TestKTEngineInfer(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        import app.kt_engine as engine
        from app.models.simplekt import SimpleKT

        self._orig_model = engine._model
        self._orig_sem = engine._gpu_semaphore
        self._orig_device = engine._device

        small_model = SimpleKT(
            n_question=64,
            n_pid=128,
            d_model=32,
            n_blocks=1,
            dropout=0.0,
            num_attn_heads=4,
            seq_len=20,
            final_fc_dim=64,
            final_fc_dim2=32,
        )
        small_model.eval()
        engine._model = small_model
        engine._device = torch.device("cpu")
        engine._gpu_semaphore = asyncio.Semaphore(8)

    async def asyncTearDown(self):
        import app.kt_engine as engine
        engine._model = self._orig_model
        engine._gpu_semaphore = self._orig_sem
        engine._device = self._orig_device

    async def test_infer_returns_dict_str_float(self):
        from app.config import Settings
        from app.kt_engine import infer

        settings = Settings(
            kt_n_question=64,
            kt_n_pid=128,
            kt_d_model=32,
            kt_n_blocks=1,
            kt_n_heads=4,
            kt_seq_len=20,
        )
        interactions = [_make_interaction("loops", True) for _ in range(10)]
        concepts = ["loops", "recursion"]

        result = await infer(interactions, concepts, settings)

        self.assertIsInstance(result, dict)
        for k, v in result.items():
            self.assertIsInstance(k, str)
            self.assertIsInstance(v, float)
            self.assertGreaterEqual(v, 0.0)
            self.assertLessEqual(v, 1.0)

    async def test_infer_covers_all_requested_concepts(self):
        from app.config import Settings
        from app.kt_engine import infer

        settings = Settings(
            kt_n_question=64,
            kt_n_pid=128,
            kt_d_model=32,
            kt_n_blocks=1,
            kt_n_heads=4,
            kt_seq_len=20,
        )
        interactions = [_make_interaction(c, True) for c in ["loops", "recursion", "variables"]]
        concepts = ["loops", "recursion", "variables", "functions"]

        result = await infer(interactions, concepts, settings)
        self.assertEqual(set(result.keys()), set(concepts))


# ─────────────────────────────────────────────────────────────────────────────
# KTDataset / build_kt_dataset tests (no LLM)
# ─────────────────────────────────────────────────────────────────────────────

class TestBuildKTDataset(unittest.TestCase):
    def test_pads_to_seq_len(self):
        from app.kt_engine import build_kt_dataset
        interactions = [_make_interaction("loops", True) for _ in range(3)]
        concept_map = {"loops": 1}
        question_map = {"q1": 1}
        sample = build_kt_dataset(interactions, concept_map, question_map, seq_len=10, n_question=64, n_pid=128)
        self.assertEqual(len(sample.concept_ids), 10)
        self.assertEqual(len(sample.question_ids), 10)
        self.assertEqual(len(sample.responses), 10)
        self.assertEqual(sample.seq_len, 3)

    def test_truncates_long_sequences(self):
        from app.kt_engine import build_kt_dataset
        interactions = [_make_interaction("loops", True) for _ in range(25)]
        concept_map = {"loops": 1}
        question_map = {"q1": 1}
        sample = build_kt_dataset(interactions, concept_map, question_map, seq_len=10, n_question=64, n_pid=128)
        self.assertEqual(len(sample.concept_ids), 10)
        self.assertEqual(sample.seq_len, 10)

    def test_unknown_concept_maps_to_zero(self):
        from app.kt_engine import build_kt_dataset
        interactions = [_make_interaction("unknown_concept", True)]
        sample = build_kt_dataset(interactions, {}, {}, seq_len=5, n_question=64, n_pid=128)
        self.assertEqual(sample.concept_ids[0], 0)

    def test_responses_encoded_correctly(self):
        from app.kt_engine import build_kt_dataset
        interactions = [
            _make_interaction("loops", True),
            _make_interaction("loops", False),
        ]
        concept_map = {"loops": 1}
        question_map = {}
        sample = build_kt_dataset(interactions, concept_map, question_map, seq_len=5, n_question=64, n_pid=128)
        self.assertEqual(sample.responses[0], 1)
        self.assertEqual(sample.responses[1], 0)


if __name__ == "__main__":
    unittest.main()
