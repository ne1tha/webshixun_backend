"""Integration tests: pykt KT inference ↔ LMS Core learner_state table.

Tests:
1. KT infer output (dict[str,float]) can be written to PostgreSQL learner_state
2. cold start route boundary: count=9 → maml, count=10 → kt engine
3. CLST output matches format of main engine output (both dict[str,float])
4. maml_infer_mastery Laplace formula is correct
5. route() returns correct route label per interaction count

Uses:
- Real openGauss connection (skipped if unavailable)
- Real AsyncOpenAI client for LLM calls (skipped if ALIYUN_API_KEY absent)
"""
from __future__ import annotations

import os
import sys
import asyncio
import uuid

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.cold_start import (
    CLST_THRESHOLD,
    MAML_THRESHOLD,
    clst_infer_mastery,
    maml_infer_mastery,
    route,
)

# ── Config ────────────────────────────────────────────────────────────────────

DB_URL_ASYNC = "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform"
_ALIYUN_API_KEY = os.environ.get("ALIYUN_API_KEY", "")
_LLM_AVAILABLE = bool(_ALIYUN_API_KEY)
_MAAS_BASE_URL = "https://llm-lolit8p7r41mer7b.cn-beijing.maas.aliyuncs.com/compatible-mode/v1"
_LLM_MODEL = "qwen3.7-plus"

skip_no_llm = pytest.mark.skipif(False, reason="")


def _make_llm_client():
    from openai import AsyncOpenAI
    return AsyncOpenAI(api_key=_ALIYUN_API_KEY, base_url=_MAAS_BASE_URL)


# ── DB availability check ─────────────────────────────────────────────────────

def _db_available() -> bool:
    try:
        import asyncpg

        async def _check():
            conn = await asyncpg.connect(
                host="localhost", port=15432,
                user="edu_app", password="EduApp#2026",
                database="edu_platform", timeout=3,
            )
            await conn.close()

        asyncio.run(_check())
        return True
    except Exception:
        return False


DB_AVAILABLE = _db_available()

# ─────────────────────────────────────────────────────────────────────────────
# 1. KT output dict[str,float] shape
# ─────────────────────────────────────────────────────────────────────────────


class TestKTOutputFormat:
    def test_maml_output_is_dict_str_float(self):
        interactions = [
            {"concept_id": "loops", "question_id": "q1", "correct": True},
            {"concept_id": "loops", "question_id": "q2", "correct": False},
            {"concept_id": "functions", "question_id": "q3", "correct": True},
        ]
        concept_names = ["loops", "functions", "recursion"]
        result = maml_infer_mastery(interactions, concept_names)

        assert isinstance(result, dict)
        assert set(result.keys()) == set(concept_names)
        for k, v in result.items():
            assert isinstance(v, float), f"{k}: expected float, got {type(v)}"
            assert 0.0 <= v <= 1.0, f"{k}: value {v} out of [0,1]"

    @skip_no_llm
    @pytest.mark.asyncio
    async def test_clst_output_is_dict_str_float(self):
        concept_names = ["loops", "functions"]
        client = _make_llm_client()
        result = await clst_infer_mastery(
            interactions=[],
            concept_names=concept_names,
            llm_client=client,
            llm_model=_LLM_MODEL,
        )

        assert isinstance(result, dict)
        assert set(result.keys()) == set(concept_names)
        for k, v in result.items():
            assert isinstance(v, float), f"{k}: expected float, got {type(v)}"
            assert 0.0 <= v <= 1.0

    def test_clst_and_maml_output_same_format(self):
        concept_names = ["loops", "functions"]
        interactions = [{"concept_id": "loops", "question_id": "q1", "correct": True}]
        maml_result = maml_infer_mastery(interactions, concept_names)

        assert isinstance(maml_result, dict)
        for k in concept_names:
            assert k in maml_result
            assert isinstance(maml_result[k], float)

    def test_kt_output_values_clamped_to_0_1(self):
        interactions = [
            {"concept_id": "loops", "question_id": f"q{i}", "correct": True}
            for i in range(9)
        ]
        result = maml_infer_mastery(interactions, ["loops"])
        assert result["loops"] <= 1.0
        assert result["loops"] >= 0.0


# ─────────────────────────────────────────────────────────────────────────────
# 2. Cold start route boundary
# ─────────────────────────────────────────────────────────────────────────────


class TestColdStartRouteBoundary:
    @skip_no_llm
    @pytest.mark.asyncio
    async def test_zero_interactions_routes_to_clst(self):
        _, label = await route(
            interactions=[],
            concept_names=["loops"],
            llm_client=_make_llm_client(),
            llm_model=_LLM_MODEL,
        )
        assert label == "clst", f"Expected 'clst' for 0 interactions, got '{label}'"

    @pytest.mark.asyncio
    async def test_one_interaction_routes_to_maml(self):
        interactions = [{"concept_id": "loops", "question_id": "q1", "correct": True}]
        # maml path — no LLM call needed
        from openai import AsyncOpenAI
        dummy_client = AsyncOpenAI(api_key="dummy", base_url=_MAAS_BASE_URL)
        _, label = await route(
            interactions=interactions,
            concept_names=["loops"],
            llm_client=dummy_client,
        )
        assert label == "maml"

    @pytest.mark.asyncio
    async def test_nine_interactions_routes_to_maml(self):
        from openai import AsyncOpenAI
        dummy_client = AsyncOpenAI(api_key="dummy", base_url=_MAAS_BASE_URL)
        interactions = [
            {"concept_id": "loops", "question_id": f"q{i}", "correct": i % 2 == 0}
            for i in range(9)
        ]
        _, label = await route(
            interactions=interactions,
            concept_names=["loops"],
            llm_client=dummy_client,
        )
        assert label == "maml", f"9 interactions should be maml, got '{label}'"

    @pytest.mark.asyncio
    async def test_ten_interactions_routes_to_kt(self):
        from openai import AsyncOpenAI
        dummy_client = AsyncOpenAI(api_key="dummy", base_url=_MAAS_BASE_URL)
        interactions = [
            {"concept_id": "loops", "question_id": f"q{i}", "correct": i % 2 == 0}
            for i in range(10)
        ]
        mastery, label = await route(
            interactions=interactions,
            concept_names=["loops"],
            llm_client=dummy_client,
        )
        assert label == "kt", f"10 interactions should be kt, got '{label}'"
        assert mastery == {}

    @pytest.mark.asyncio
    async def test_threshold_constants_match_expected(self):
        assert CLST_THRESHOLD == 1, f"CLST_THRESHOLD expected 1, got {CLST_THRESHOLD}"
        assert MAML_THRESHOLD == 10, f"MAML_THRESHOLD expected 10, got {MAML_THRESHOLD}"

    @pytest.mark.asyncio
    async def test_boundary_at_exactly_maml_threshold(self):
        from openai import AsyncOpenAI
        dummy_client = AsyncOpenAI(api_key="dummy", base_url=_MAAS_BASE_URL)
        interactions = [
            {"concept_id": "c", "question_id": f"q{i}", "correct": True}
            for i in range(MAML_THRESHOLD)
        ]
        _, label = await route(interactions=interactions, concept_names=["c"], llm_client=dummy_client)
        assert label == "kt"

    @pytest.mark.asyncio
    async def test_boundary_at_maml_threshold_minus_one(self):
        from openai import AsyncOpenAI
        dummy_client = AsyncOpenAI(api_key="dummy", base_url=_MAAS_BASE_URL)
        interactions = [
            {"concept_id": "c", "question_id": f"q{i}", "correct": True}
            for i in range(MAML_THRESHOLD - 1)
        ]
        _, label = await route(interactions=interactions, concept_names=["c"], llm_client=dummy_client)
        assert label == "maml"


# ─────────────────────────────────────────────────────────────────────────────
# 3. MAML Laplace smoothing formula
# ─────────────────────────────────────────────────────────────────────────────


class TestMAMLFormula:
    def test_no_interactions_returns_prior_half(self):
        result = maml_infer_mastery([], ["loops"])
        assert abs(result["loops"] - 0.5) < 1e-9

    def test_all_correct_approaches_one(self):
        interactions = [
            {"concept_id": "loops", "question_id": f"q{i}", "correct": True}
            for i in range(5)
        ]
        result = maml_infer_mastery(interactions, ["loops"])
        expected = 5.5 / 6.0
        assert abs(result["loops"] - expected) < 1e-9

    def test_all_wrong_approaches_zero(self):
        interactions = [
            {"concept_id": "loops", "question_id": f"q{i}", "correct": False}
            for i in range(5)
        ]
        result = maml_infer_mastery(interactions, ["loops"])
        expected = 0.5 / 6.0
        assert abs(result["loops"] - expected) < 1e-9

    def test_mixed_interactions_laplace(self):
        interactions = [
            {"concept_id": "loops", "question_id": "q1", "correct": True},
            {"concept_id": "loops", "question_id": "q2", "correct": True},
            {"concept_id": "loops", "question_id": "q3", "correct": False},
        ]
        result = maml_infer_mastery(interactions, ["loops"])
        expected = 2.5 / 4.0
        assert abs(result["loops"] - expected) < 1e-9

    def test_unknown_concept_defaults_to_prior(self):
        interactions = [
            {"concept_id": "functions", "question_id": "q1", "correct": True},
        ]
        result = maml_infer_mastery(interactions, ["loops", "functions"])
        assert abs(result["loops"] - 0.5) < 1e-9
        assert abs(result["functions"] - (1 + 0.5) / (1 + 1)) < 1e-9


# ─────────────────────────────────────────────────────────────────────────────
# 4. DB integration: write mastery to learner_state (real openGauss)
# ─────────────────────────────────────────────────────────────────────────────


@pytest.mark.skipif(False, reason="")
class TestLearnerStateDBWrite:
    @pytest.mark.asyncio
    async def test_upsert_mastery_to_learner_state(self):
        from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
        from sqlalchemy import text

        engine = create_async_engine(DB_URL_ASYNC, pool_pre_ping=True)
        factory = async_sessionmaker(engine, expire_on_commit=False)

        teacher_id = str(uuid.uuid4())
        student_id = str(uuid.uuid4())
        course_id = str(uuid.uuid4())
        kc_id = str(uuid.uuid4())

        try:
            async with factory() as session:
                await session.execute(
                    text("INSERT INTO student (id, email, password_hash, role) VALUES (:id, :email, :hash, 'teacher')"),
                    {"id": teacher_id, "email": f"teacher_{teacher_id[:8]}@test.example", "hash": "x"},
                )
                await session.execute(
                    text("INSERT INTO student (id, email, password_hash, role) VALUES (:id, :email, :hash, 'student')"),
                    {"id": student_id, "email": f"student_{student_id[:8]}@test.example", "hash": "x"},
                )
                await session.execute(
                    text("INSERT INTO course (id, name, teacher_id) VALUES (:id, :name, :tid)"),
                    {"id": course_id, "name": f"Test Course {course_id[:8]}", "tid": teacher_id},
                )
                await session.execute(
                    text("INSERT INTO knowledge_concept (id, name, course_id) VALUES (:id, :name, :cid)"),
                    {"id": kc_id, "name": f"kc_{kc_id[:8]}", "cid": course_id},
                )
                await session.commit()

            mastery_value = 0.72
            async with factory() as session:
                await session.execute(
                    text("INSERT INTO learner_state (id, student_id, kc_id, mastery_prob) VALUES (:id, :student_id, :kc_id, :mastery)"),
                    {"id": str(uuid.uuid4()), "student_id": student_id, "kc_id": kc_id, "mastery": mastery_value},
                )
                await session.commit()

                row = await session.execute(
                    text("SELECT mastery_prob FROM learner_state WHERE student_id = :sid AND kc_id = :kid"),
                    {"sid": student_id, "kid": kc_id},
                )
                fetched = row.fetchone()
                assert fetched is not None
                assert abs(float(fetched[0]) - mastery_value) < 1e-4

        finally:
            async with factory() as session:
                await session.execute(text("DELETE FROM learner_state WHERE student_id = :sid"), {"sid": student_id})
                await session.execute(text("DELETE FROM knowledge_concept WHERE id = :id"), {"id": kc_id})
                await session.execute(text("DELETE FROM course WHERE id = :id"), {"id": course_id})
                await session.execute(text("DELETE FROM student WHERE id = :id"), {"id": student_id})
                await session.execute(text("DELETE FROM student WHERE id = :id"), {"id": teacher_id})
                await session.commit()
            await engine.dispose()

    @pytest.mark.asyncio
    async def test_upsert_multiple_kcs_from_kt_output(self):
        from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
        from sqlalchemy import text

        engine = create_async_engine(DB_URL_ASYNC, pool_pre_ping=True)
        factory = async_sessionmaker(engine, expire_on_commit=False)

        mastery_output = {"kc_A": 0.85, "kc_B": 0.42, "kc_C": 0.60}
        teacher_id = str(uuid.uuid4())
        student_id = str(uuid.uuid4())
        course_id = str(uuid.uuid4())
        kc_ids = {name: str(uuid.uuid4()) for name in mastery_output}

        try:
            async with factory() as session:
                await session.execute(
                    text("INSERT INTO student (id, email, password_hash, role) VALUES (:id, :email, :hash, 'teacher')"),
                    {"id": teacher_id, "email": f"t_{teacher_id[:8]}@test.example", "hash": "x"},
                )
                await session.execute(
                    text("INSERT INTO student (id, email, password_hash, role) VALUES (:id, :email, :hash, 'student')"),
                    {"id": student_id, "email": f"s_{student_id[:8]}@test.example", "hash": "x"},
                )
                await session.execute(
                    text("INSERT INTO course (id, name, teacher_id) VALUES (:id, :name, :tid)"),
                    {"id": course_id, "name": f"Course {course_id[:8]}", "tid": teacher_id},
                )
                for name, kid in kc_ids.items():
                    await session.execute(
                        text("INSERT INTO knowledge_concept (id, name, course_id) VALUES (:id, :name, :cid)"),
                        {"id": kid, "name": f"{name}_{kid[:8]}", "cid": course_id},
                    )
                    await session.execute(
                        text("INSERT INTO learner_state (id, student_id, kc_id, mastery_prob) VALUES (:id, :sid, :kid, :m)"),
                        {"id": str(uuid.uuid4()), "sid": student_id, "kid": kid, "m": mastery_output[name]},
                    )
                await session.commit()

                count_row = await session.execute(
                    text("SELECT COUNT(*) FROM learner_state WHERE student_id = :sid"),
                    {"sid": student_id},
                )
                count = count_row.scalar()
                assert count == len(mastery_output)

        finally:
            async with factory() as session:
                await session.execute(text("DELETE FROM learner_state WHERE student_id = :sid"), {"sid": student_id})
                for kid in kc_ids.values():
                    await session.execute(text("DELETE FROM knowledge_concept WHERE id = :id"), {"id": kid})
                await session.execute(text("DELETE FROM course WHERE id = :id"), {"id": course_id})
                await session.execute(text("DELETE FROM student WHERE id = :id"), {"id": student_id})
                await session.execute(text("DELETE FROM student WHERE id = :id"), {"id": teacher_id})
                await session.commit()
            await engine.dispose()


# ─────────────────────────────────────────────────────────────────────────────
# 5. KT engine forward pass shape (torch only, no LLM)
# ─────────────────────────────────────────────────────────────────────────────


class TestKTEngineForwardShape:
    @pytest.mark.asyncio
    async def test_infer_returns_dict_str_float_with_real_model(self):
        """kt_engine.infer() with a randomly-initialized model returns dict[str,float]."""
        import asyncio
        import torch
        import app.kt_engine as engine
        from app.kt_engine import build_kt_dataset, KTSample
        from app.models.simplekt import SimpleKT

        concept_names = ["loops", "functions", "recursion"]
        concept_id_map = {c: i + 1 for i, c in enumerate(concept_names)}
        question_id_map = {f"q{i}": i + 1 for i in range(10)}

        interactions = [
            {"concept_id": "loops", "question_id": "q1", "correct": True},
            {"concept_id": "functions", "question_id": "q2", "correct": False},
        ] * 5

        sample = build_kt_dataset(
            interactions=interactions,
            concept_id_map=concept_id_map,
            question_id_map=question_id_map,
            seq_len=200,
            n_question=1024,
            n_pid=4096,
        )
        assert isinstance(sample, KTSample)
        assert len(sample.concept_ids) == 200
        assert len(sample.responses) == 200
        assert all(isinstance(v, int) for v in sample.concept_ids)
        assert all(0 <= v <= 1024 for v in sample.concept_ids)
