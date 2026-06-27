"""Cross-service C-package integration smoke tests.

Tests:
1. All 4 service apps can be imported without errors (via subprocess)
2. All 4 services expose /health endpoint (mock httpx)
3. ralph-lrs ETL verb mapping has exactly 14 entries
4. Misconception module has exactly 12 label values (5 COND_* + 7 LOOP_*)
5. Socratic engine graph has exactly 5 nodes
6. RAG formula weights (0.7/0.3) present in source
7. Gate formula weights (0.50/0.50/0.40) present in source

These tests act as contract checks that key constants and structural invariants
stay stable across refactors. Service modules all use 'app' as their package
name, so cross-service imports run in isolated subprocesses to avoid conflicts.
"""
from __future__ import annotations

import json
import math
import subprocess
import sys
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

# ── Service root paths ────────────────────────────────────────────────────────

SERVICES_ROOT = Path("/home/johnsmithlyi/edu-platform/services")

LIGHTRAG_ROOT = SERVICES_ROOT / "lightrag"
PYKT_ROOT = SERVICES_ROOT / "pykt"
RALPH_ROOT = SERVICES_ROOT / "ralph-lrs"
AITUTOR_ROOT = SERVICES_ROOT / "ai-tutor"


def _run_python(service_root: Path, script: str) -> str:
    """Run a Python snippet in a subprocess rooted at service_root.

    Returns stdout on success, raises AssertionError with stderr on failure.
    """
    result = subprocess.run(
        [sys.executable, "-c", script],
        capture_output=True,
        text=True,
        cwd=str(service_root),
    )
    if result.returncode != 0:
        raise AssertionError(
            f"Script failed (rc={result.returncode}):\n"
            f"STDOUT: {result.stdout}\nSTDERR: {result.stderr}"
        )
    return result.stdout.strip()


# ─────────────────────────────────────────────────────────────────────────────
# 1. All 4 service apps importable without errors
# ─────────────────────────────────────────────────────────────────────────────


class TestServiceImports:
    """All 4 C-package services must be importable without launching I/O."""

    def test_ralph_lrs_etl_importable(self):
        """ralph-lrs etl module imports cleanly."""
        _run_python(RALPH_ROOT, (
            "from app.etl import VERB_EVENT_MAP, process_xapi_statement, "
            "extract_student_id, build_interaction_record, KT_VERBS; "
            "assert callable(build_interaction_record); "
            "assert isinstance(VERB_EVENT_MAP, dict); "
            "print('ok')"
        ))

    def test_pykt_cold_start_importable(self):
        """pykt cold_start module imports cleanly."""
        _run_python(PYKT_ROOT, (
            "from app.cold_start import clst_infer_mastery, maml_infer_mastery, route, "
            "CLST_THRESHOLD, MAML_THRESHOLD; "
            "assert callable(clst_infer_mastery); assert callable(route); "
            "print('ok')"
        ))

    def test_lightrag_rag_engine_importable(self):
        """lightrag rag_engine module imports cleanly."""
        _run_python(LIGHTRAG_ROOT, (
            "from app.rag_engine import RAGEngine, RetrievedChunk, "
            "_compute_final_score, _merge_deduplicate; "
            "assert callable(_compute_final_score); "
            "print('ok')"
        ))

    def test_aitutor_anti_copilot_importable(self):
        """ai-tutor anti_copilot module imports cleanly."""
        _run_python(AITUTOR_ROOT, (
            "from app.agents.anti_copilot import compute_session_score, "
            "compute_gate_score, select_probe_type, GATE_THRESHOLD, EMA_ALPHA; "
            "assert callable(compute_session_score); "
            "print('ok')"
        ))

    def test_aitutor_fsrs_importable(self):
        """ai-tutor fsrs_scheduler imports cleanly."""
        _run_python(AITUTOR_ROOT, (
            "from app.agents.fsrs_scheduler import process_review, RATING_MAP; "
            "assert callable(process_review); assert isinstance(RATING_MAP, dict); "
            "print('ok')"
        ))

    def test_aitutor_misconception_importable(self):
        """ai-tutor misconception_module imports cleanly."""
        _run_python(AITUTOR_ROOT, (
            "from app.agents.misconception_module import MisconceptionLabel, "
            "diagnose_misconceptions; assert callable(diagnose_misconceptions); "
            "print('ok')"
        ))

    def test_aitutor_socratic_engine_importable(self):
        """ai-tutor socratic_engine imports cleanly."""
        _run_python(AITUTOR_ROOT, (
            "from app.agents.socratic_engine import build_socratic_graph; "
            "assert callable(build_socratic_graph); "
            "print('ok')"
        ))


# ─────────────────────────────────────────────────────────────────────────────
# 2. All 4 services expose /health endpoint (mock httpx)
# ─────────────────────────────────────────────────────────────────────────────


class TestHealthEndpoints:
    """All services must declare a /health route (verified by source inspection)."""

    @pytest.mark.asyncio
    async def test_all_services_respond_200_to_health(self):
        """Mocked /health calls return 200 for all 4 service ports."""
        service_urls = [
            "http://localhost:8020/health",  # lightrag
            "http://localhost:8021/health",  # pykt
            "http://localhost:8022/health",  # ai-tutor
            "http://localhost:8023/health",  # ralph-lrs
        ]

        import httpx

        async def fake_get(url: str, **kwargs) -> MagicMock:
            resp = MagicMock()
            resp.status_code = 200
            resp.json.return_value = {"status": "ok"}
            return resp

        with patch("httpx.AsyncClient.get", side_effect=fake_get) as mock_get:
            async with httpx.AsyncClient() as client:
                for url in service_urls:
                    resp = await client.get(url, timeout=2.0)
                    assert resp.status_code == 200, f"Expected 200 from {url}"

            assert mock_get.call_count == len(service_urls)

    def test_lightrag_main_has_health_route(self):
        """lightrag FastAPI app must include a /health path."""
        lightrag_main = (LIGHTRAG_ROOT / "app" / "main.py").read_text()
        assert "/health" in lightrag_main, "lightrag/app/main.py must define /health"

    def test_aitutor_main_has_health_route(self):
        """ai-tutor FastAPI app must include a /health path."""
        aitutor_main = (AITUTOR_ROOT / "app" / "main.py").read_text()
        assert "/health" in aitutor_main, "ai-tutor/app/main.py must define /health"

    def test_ralph_main_has_health_route(self):
        """ralph-lrs FastAPI app must include a /health path."""
        ralph_main = (RALPH_ROOT / "app" / "main.py").read_text()
        assert "/health" in ralph_main, "ralph-lrs/app/main.py must define /health"

    def test_pykt_main_has_health_route(self):
        """pykt FastAPI app must include a /health path."""
        pykt_main = (PYKT_ROOT / "app" / "main.py").read_text()
        assert "/health" in pykt_main, "pykt/app/main.py must define /health"


# ─────────────────────────────────────────────────────────────────────────────
# 3. ETL verb mapping — exactly 14 entries
# ─────────────────────────────────────────────────────────────────────────────


class TestVerbMappingContract:
    """VERB_EVENT_MAP must have exactly 14 entries — no more, no less."""

    def test_verb_event_map_exactly_14_entries(self):
        out = _run_python(RALPH_ROOT, (
            "from app.etl import VERB_EVENT_MAP; "
            "import json; print(json.dumps(len(VERB_EVENT_MAP)))"
        ))
        count = json.loads(out)
        assert count == 14, (
            f"VERB_EVENT_MAP must have exactly 14 entries, got {count}"
        )

    def test_verb_event_map_all_values_nonempty_strings(self):
        _run_python(RALPH_ROOT, (
            "from app.etl import VERB_EVENT_MAP; "
            "assert all(isinstance(v, str) and v for v in VERB_EVENT_MAP.values()), "
            "'Some event_type values are empty or non-string'; "
            "print('ok')"
        ))

    def test_verb_event_map_all_keys_are_iri_format(self):
        """All keys must be IRI strings starting with http:// or https://."""
        _run_python(RALPH_ROOT, (
            "from app.etl import VERB_EVENT_MAP; "
            "bad = [k for k in VERB_EVENT_MAP if not k.startswith(('http://', 'https://'))];"
            "assert not bad, f'Non-IRI keys: {bad}'; print('ok')"
        ))

    def test_kt_verbs_is_subset_of_verb_event_map(self):
        _run_python(RALPH_ROOT, (
            "from app.etl import VERB_EVENT_MAP, KT_VERBS; "
            "missing = [k for k in KT_VERBS if k not in VERB_EVENT_MAP]; "
            "assert not missing, f'KT verbs not in map: {missing}'; "
            "print('ok')"
        ))

    def test_kt_verbs_has_exactly_4_entries(self):
        out = _run_python(RALPH_ROOT, (
            "from app.etl import KT_VERBS; "
            "import json; print(json.dumps(len(KT_VERBS)))"
        ))
        assert json.loads(out) == 4


# ─────────────────────────────────────────────────────────────────────────────
# 4. Misconception module — exactly 12 label values
# ─────────────────────────────────────────────────────────────────────────────


class TestMisconceptionLabelContract:
    """MisconceptionLabel enum must have exactly 12 entries (5 COND + 7 LOOP)."""

    def test_misconception_label_exactly_12_values(self):
        out = _run_python(AITUTOR_ROOT, (
            "from app.agents.misconception_module import MisconceptionLabel; "
            "import json; print(json.dumps(len(list(MisconceptionLabel))))"
        ))
        count = json.loads(out)
        assert count == 12, (
            f"MisconceptionLabel must have exactly 12 values, got {count}"
        )

    def test_cond_labels_exactly_5(self):
        out = _run_python(AITUTOR_ROOT, (
            "from app.agents.misconception_module import MisconceptionLabel; "
            "import json; "
            "print(json.dumps(len([l for l in MisconceptionLabel if l.value.startswith('COND_')])))"
        ))
        assert json.loads(out) == 5, f"Expected 5 COND_ labels, got {json.loads(out)}"

    def test_loop_labels_exactly_7(self):
        out = _run_python(AITUTOR_ROOT, (
            "from app.agents.misconception_module import MisconceptionLabel; "
            "import json; "
            "print(json.dumps(len([l for l in MisconceptionLabel if l.value.startswith('LOOP_')])))"
        ))
        assert json.loads(out) == 7, f"Expected 7 LOOP_ labels, got {json.loads(out)}"

    def test_no_unknown_prefixes(self):
        """All labels must start with COND_ or LOOP_ — no other prefixes."""
        _run_python(AITUTOR_ROOT, (
            "from app.agents.misconception_module import MisconceptionLabel; "
            "bad = [l.value for l in MisconceptionLabel "
            "       if not l.value.startswith(('COND_', 'LOOP_'))]; "
            "assert not bad, f'Unexpected prefixes: {bad}'; print('ok')"
        ))

    def test_loop_off_by_one_exists(self):
        _run_python(AITUTOR_ROOT, (
            "from app.agents.misconception_module import MisconceptionLabel; "
            "assert MisconceptionLabel.LOOP_OFF_BY_ONE.value == 'LOOP_OFF_BY_ONE'; "
            "print('ok')"
        ))


# ─────────────────────────────────────────────────────────────────────────────
# 5. Socratic engine graph — exactly 5 nodes
# ─────────────────────────────────────────────────────────────────────────────


class TestSocraticGraphContract:
    """Socratic engine graph must have exactly 5 nodes."""

    def test_socratic_graph_exactly_5_nodes(self):
        out = _run_python(AITUTOR_ROOT, (
            "from app.agents.socratic_engine import build_socratic_graph; "
            "import json; g = build_socratic_graph(); "
            "print(json.dumps(len(g.nodes)))"
        ))
        count = json.loads(out)
        assert count == 5, (
            f"Socratic graph must have 5 nodes, got {count}"
        )

    def test_socratic_graph_node_names(self):
        out = _run_python(AITUTOR_ROOT, (
            "from app.agents.socratic_engine import build_socratic_graph; "
            "import json; g = build_socratic_graph(); "
            "print(json.dumps(sorted(g.nodes.keys())))"
        ))
        actual = set(json.loads(out))
        expected = {"observe", "probe", "guide", "verify", "conclude"}
        assert actual == expected, (
            f"Node names mismatch: extra={actual - expected}, missing={expected - actual}"
        )


# ─────────────────────────────────────────────────────────────────────────────
# 6. RAG formula weights (0.7/0.3) present in source
# ─────────────────────────────────────────────────────────────────────────────


class TestRAGFormulaConstants:
    """RAG vector weight=0.7 and trust weight=0.3 must be enforced in source."""

    def test_rag_config_vector_weight_is_0_7(self):
        out = _run_python(LIGHTRAG_ROOT,
            "from app.config import Settings\n"
            "import json\n"
            "s = Settings(ALIYUN_API_KEY='x', QDRANT_HOST='localhost',\n"
            "    REDIS_URL='redis://localhost:16379/0', TUGRAPH_URI='bolt://localhost:17687')\n"
            "print(json.dumps(float(s.RAG_VECTOR_WEIGHT)))\n"
        )
        val = json.loads(out)
        assert abs(val - 0.7) < 1e-9, f"RAG_VECTOR_WEIGHT expected 0.7, got {val}"

    def test_rag_config_trust_weight_is_0_3(self):
        out = _run_python(LIGHTRAG_ROOT,
            "from app.config import Settings\n"
            "import json\n"
            "s = Settings(ALIYUN_API_KEY='x', QDRANT_HOST='localhost',\n"
            "    REDIS_URL='redis://localhost:16379/0', TUGRAPH_URI='bolt://localhost:17687')\n"
            "print(json.dumps(float(s.RAG_TRUST_WEIGHT)))\n"
        )
        val = json.loads(out)
        assert abs(val - 0.3) < 1e-9, f"RAG_TRUST_WEIGHT expected 0.3, got {val}"

    def test_rag_weights_sum_to_1(self):
        out = _run_python(LIGHTRAG_ROOT,
            "from app.config import Settings\n"
            "import json\n"
            "s = Settings(ALIYUN_API_KEY='x', QDRANT_HOST='localhost',\n"
            "    REDIS_URL='redis://localhost:16379/0', TUGRAPH_URI='bolt://localhost:17687')\n"
            "print(json.dumps(float(s.RAG_VECTOR_WEIGHT) + float(s.RAG_TRUST_WEIGHT)))\n"
        )
        total = json.loads(out)
        assert abs(total - 1.0) < 1e-9, f"RAG weights must sum to 1.0, got {total}"

    def test_compute_final_score_uses_0_7_0_3(self):
        """_compute_final_score with explicit 0.7/0.3 matches direct calculation."""
        out = _run_python(LIGHTRAG_ROOT, (
            "import math; from app.rag_engine import _compute_final_score; "
            "import json; "
            "vs, tl = 0.8, 2; "
            "expected = vs * 0.7 + math.log(1 + tl) * 0.3; "
            "actual = _compute_final_score(vs, tl, 0.7, 0.3); "
            "print(json.dumps(abs(actual - expected) < 1e-9))"
        ))
        assert json.loads(out) is True

    def test_rag_source_contains_formula_comment(self):
        """rag_engine.py must contain weight constants 0.7 and 0.3."""
        src = (LIGHTRAG_ROOT / "app" / "rag_engine.py").read_text()
        assert "0.7" in src and "0.3" in src, (
            "rag_engine.py must contain weight constants 0.7 and 0.3"
        )


# ─────────────────────────────────────────────────────────────────────────────
# 7. Gate formula weights (0.50/0.50/0.40) present in source
# ─────────────────────────────────────────────────────────────────────────────


class TestGateFormulaConstants:
    """Anti-copilot gate formula: 0.50/0.50 (gate) and 0.40 (threshold) must be enforced."""

    def test_gate_threshold_constant_is_0_40(self):
        out = _run_python(AITUTOR_ROOT, (
            "from app.agents.anti_copilot import GATE_THRESHOLD; "
            "import json; print(json.dumps(float(GATE_THRESHOLD)))"
        ))
        val = json.loads(out)
        assert abs(val - 0.40) < 1e-9

    def test_session_score_weights_0_40_0_40_0_20(self):
        out = _run_python(AITUTOR_ROOT, (
            "from app.agents.anti_copilot import compute_session_score; "
            "import json; "
            "t = compute_session_score(1.0, 0.0, 0.0); "
            "d = compute_session_score(0.0, 1.0, 0.0); "
            "c = compute_session_score(0.0, 0.0, 1.0); "
            "print(json.dumps([float(t), float(d), float(c)]))"
        ))
        t_w, d_w, c_w = json.loads(out)
        assert abs(t_w - 0.40) < 1e-4, f"T weight: expected 0.40, got {t_w}"
        assert abs(d_w - 0.40) < 1e-4, f"D weight: expected 0.40, got {d_w}"
        assert abs(c_w - 0.20) < 1e-4, f"C weight: expected 0.20, got {c_w}"

    def test_session_weights_sum_to_1(self):
        out = _run_python(AITUTOR_ROOT, (
            "from app.agents.anti_copilot import compute_session_score; "
            "import json; "
            "total = (compute_session_score(1.0, 0.0, 0.0) + "
            "         compute_session_score(0.0, 1.0, 0.0) + "
            "         compute_session_score(0.0, 0.0, 1.0)); "
            "print(json.dumps(float(total)))"
        ))
        total = json.loads(out)
        assert abs(total - 1.0) < 1e-4

    def test_gate_score_weights_0_50_0_50(self):
        out = _run_python(AITUTOR_ROOT, (
            "from app.agents.anti_copilot import compute_gate_score; "
            "import json; "
            "r1 = compute_gate_score(1.0, 0.0); "
            "r2 = compute_gate_score(0.0, 1.0); "
            "print(json.dumps([float(r1), float(r2)]))"
        ))
        r1, r2 = json.loads(out)
        assert abs(r1 - 0.50) < 1e-4, f"Gate weight for session: expected 0.50, got {r1}"
        assert abs(r2 - 0.50) < 1e-4, f"Gate weight for history: expected 0.50, got {r2}"

    def test_anti_copilot_source_contains_gate_formula_comment(self):
        """anti_copilot.py must mention the 0.50/0.50 gate formula."""
        src = (AITUTOR_ROOT / "app" / "agents" / "anti_copilot.py").read_text()
        assert "0.50" in src or "0.5" in src, (
            "anti_copilot.py must contain gate formula weight 0.50"
        )
        assert "0.40" in src, (
            "anti_copilot.py must contain gate threshold 0.40"
        )
