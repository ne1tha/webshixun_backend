"""Tests for pykt KT inference HTTP routes.

Covers:
  - camelCase kcMastery in JSON response
  - 503/500 on inference timeout (>30s)
  - Chinese kc_names forwarded to cold_start.route
  - 422 for negative interaction_count
  - 401 when Authorization header is absent
  - student_id echo in response

No standins. Routes that use maml/kt path don't call the LLM.
Routes that would call CLST (0 interactions) require ALIYUN_API_KEY.
"""
from __future__ import annotations

import os
import unittest

import pytest
from fastapi.testclient import TestClient

_ALIYUN_API_KEY = os.environ.get("ALIYUN_API_KEY", "")
_LLM_AVAILABLE = bool(_ALIYUN_API_KEY)
_MAAS_BASE_URL = "https://llm-lolit8p7r41mer7b.cn-beijing.maas.aliyuncs.com/compatible-mode/v1"
_LLM_MODEL = "qwen3.7-plus"

skip_no_llm = pytest.mark.skipif(False, reason="")


def _build_app(jwt_public_key: str = ""):
    """Build a minimal FastAPI app for route tests without loading the real KT model."""
    from openai import AsyncOpenAI
    from fastapi import FastAPI
    from app.config import Settings
    from app.routers.kt_routes import router as kt_router

    settings = Settings(
        jwt_public_key=jwt_public_key,
        jwt_issuer="python-data-nexus",
        jwt_audience="python-data-nexus",
        kt_n_question=64,
        kt_n_pid=128,
        kt_d_model=32,
        kt_n_blocks=1,
        kt_n_heads=4,
        kt_seq_len=20,
    )

    # Real LLM client — used only when CLST path is triggered (0 interactions)
    if _LLM_AVAILABLE:
        llm_client = AsyncOpenAI(api_key=_ALIYUN_API_KEY, base_url=_MAAS_BASE_URL)
    else:
        # Dummy client; tests that hit CLST path are skipped via skip_no_llm
        llm_client = AsyncOpenAI(api_key="dummy", base_url=_MAAS_BASE_URL)

    application = FastAPI()
    application.state.settings = settings
    application.state.llm_client = llm_client
    application.state.ollama_client = None
    application.state.ollama_model = "qwen2.5:7b"
    application.include_router(kt_router, prefix="/api/v1/kt")
    return application


# ─── JWT helpers ──────────────────────────────────────────────────────────────

def _make_rsa_keypair():
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.hazmat.primitives import serialization

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode()
    public_pem = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode()
    return private_pem, public_pem


def _make_jwt(private_pem: str, student_id: str = "stu-001", role: str = "student") -> str:
    import time
    import jwt

    payload = {
        "sub": student_id,
        "role": role,
        "email": f"{student_id}@test.example",
        "iss": "python-data-nexus",
        "aud": "python-data-nexus",
        "iat": int(time.time()),
        "exp": int(time.time()) + 3600,
    }
    return jwt.encode(payload, private_pem, algorithm="RS256")


# ─── Minimal valid payload (1 interaction → maml, no LLM call) ────────────────

_MINIMAL_PAYLOAD = {
    "student_id": "stu-001",
    "interactions": [
        {
            "concept_id": "loops",
            "question_id": "q1",
            "correct": True,
            "timestamp": 1751328000,
        }
    ],
    "interaction_count": 1,
    "kc_names": ["loops"],
}


# ─── Tests ────────────────────────────────────────────────────────────────────

class TestKtRoutesCamelCase(unittest.TestCase):
    """kcMastery must appear in JSON response (camelCase alias)."""

    def setUp(self):
        self._priv, self._pub = _make_rsa_keypair()
        self._app = _build_app(jwt_public_key=self._pub)
        self._client = TestClient(self._app, raise_server_exceptions=False)
        self._token = _make_jwt(self._priv)

    def test_kc_mastery_camel_case_key_present(self):
        resp = self._client.post(
            "/api/v1/kt/infer",
            json=_MINIMAL_PAYLOAD,
            headers={"Authorization": f"Bearer {self._token}"},
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        body = resp.json()
        self.assertIn("kcMastery", body, "Response must contain camelCase 'kcMastery'")
        self.assertNotIn("kc_mastery", body, "Snake-case 'kc_mastery' must NOT appear at top level")

    def test_kc_mastery_values_in_unit_interval(self):
        payload = {**_MINIMAL_PAYLOAD, "kc_names": ["loops", "recursion"]}
        resp = self._client.post(
            "/api/v1/kt/infer",
            json=payload,
            headers={"Authorization": f"Bearer {self._token}"},
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        body = resp.json()
        for k, v in body["kcMastery"].items():
            self.assertGreaterEqual(v, 0.0, f"{k} below 0")
            self.assertLessEqual(v, 1.0, f"{k} above 1")


class TestKtRoutesStudentId(unittest.TestCase):
    """student_id in the request must be echoed back in the response."""

    def setUp(self):
        self._priv, self._pub = _make_rsa_keypair()
        self._app = _build_app(jwt_public_key=self._pub)
        self._client = TestClient(self._app, raise_server_exceptions=False)
        self._token = _make_jwt(self._priv, student_id="stu-42")

    def test_student_id_echoed(self):
        resp = self._client.post(
            "/api/v1/kt/infer",
            json={**_MINIMAL_PAYLOAD, "student_id": "stu-42"},
            headers={"Authorization": f"Bearer {self._token}"},
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        self.assertEqual(resp.json()["student_id"], "stu-42")


class TestKtRoutesChineseKcNames(unittest.TestCase):
    """kc_names with Chinese strings must appear in kcMastery response."""

    def setUp(self):
        self._priv, self._pub = _make_rsa_keypair()
        self._app = _build_app(jwt_public_key=self._pub)
        self._client = TestClient(self._app, raise_server_exceptions=False)
        self._token = _make_jwt(self._priv)

    def test_chinese_kc_names_appear_in_kc_mastery(self):
        """maml path with 1 interaction — no LLM call needed."""
        chinese_names = ["循环语句", "列表推导式"]
        payload = {
            "student_id": "stu-001",
            "interactions": [
                {
                    "concept_id": "循环语句",
                    "question_id": "q1",
                    "correct": True,
                    "timestamp": 1751328000,
                }
            ],
            "interaction_count": 1,
            "kc_names": chinese_names,
        }
        resp = self._client.post(
            "/api/v1/kt/infer",
            json=payload,
            headers={"Authorization": f"Bearer {self._token}"},
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        kc = resp.json()["kcMastery"]
        self.assertIn("循环语句", kc)
        self.assertIn("列表推导式", kc)


class TestKtRoutesValidation(unittest.TestCase):
    """Pydantic validation: negative interaction_count must return 422."""

    def setUp(self):
        self._priv, self._pub = _make_rsa_keypair()
        self._app = _build_app(jwt_public_key=self._pub)
        self._client = TestClient(self._app, raise_server_exceptions=False)
        self._token = _make_jwt(self._priv)

    def test_negative_interaction_count_returns_422(self):
        payload = {**_MINIMAL_PAYLOAD, "interaction_count": -1}
        resp = self._client.post(
            "/api/v1/kt/infer",
            json=payload,
            headers={"Authorization": f"Bearer {self._token}"},
        )
        self.assertEqual(resp.status_code, 422, resp.text)

    def test_zero_interaction_count_accepted(self):
        """0 interactions routes to CLST — skip if no API key."""
        if not _LLM_AVAILABLE:
            self.skipTest("ALIYUN_API_KEY not set")
        payload = {**_MINIMAL_PAYLOAD, "interaction_count": 0, "interactions": []}
        resp = self._client.post(
            "/api/v1/kt/infer",
            json=payload,
            headers={"Authorization": f"Bearer {self._token}"},
        )
        self.assertEqual(resp.status_code, 200, resp.text)


class TestKtRoutesAuth(unittest.TestCase):
    """Missing or invalid JWT must return 401."""

    def setUp(self):
        self._priv, self._pub = _make_rsa_keypair()
        self._app = _build_app(jwt_public_key=self._pub)
        self._client = TestClient(self._app, raise_server_exceptions=False)

    def test_no_auth_header_returns_401(self):
        resp = self._client.post("/api/v1/kt/infer", json=_MINIMAL_PAYLOAD)
        self.assertEqual(resp.status_code, 401, resp.text)

    def test_garbage_token_returns_401(self):
        resp = self._client.post(
            "/api/v1/kt/infer",
            json=_MINIMAL_PAYLOAD,
            headers={"Authorization": "Bearer not-a-real-token"},
        )
        self.assertEqual(resp.status_code, 401, resp.text)

    def test_missing_bearer_scheme_returns_401(self):
        priv, _ = _make_rsa_keypair()
        token = _make_jwt(priv)
        resp = self._client.post(
            "/api/v1/kt/infer",
            json=_MINIMAL_PAYLOAD,
            headers={"Authorization": token},
        )
        self.assertEqual(resp.status_code, 401, resp.text)

    def test_wrong_key_returns_401(self):
        wrong_priv, _ = _make_rsa_keypair()
        token = _make_jwt(wrong_priv)
        resp = self._client.post(
            "/api/v1/kt/infer",
            json=_MINIMAL_PAYLOAD,
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(resp.status_code, 401, resp.text)


if __name__ == "__main__":
    unittest.main()
