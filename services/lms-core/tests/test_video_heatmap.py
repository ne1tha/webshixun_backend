"""Tests for GET /api/v1/videos/{resource_id}/heatmap.

Zero mocks — all assertions hit the real openGauss instance.
Resources are inserted directly via asyncpg because lms-core has no
POST /resources API — that lives in the community service.
"""
from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timezone

import asyncpg
import pytest
from fastapi.testclient import TestClient

from lms_core.main import create_app

_OG_HOST = "localhost"
_OG_PORT = 15432
_OG_USER = "edu_app"
_OG_PASS = "EduApp#2026"
_OG_DB = "edu_platform_test"


async def _insert_resource(contributor_id: str, title: str) -> str:
    """Insert a resource row directly into openGauss. Returns the new resource ID."""
    rid = str(uuid.uuid4())
    conn = await asyncpg.connect(
        host=_OG_HOST, port=_OG_PORT, user=_OG_USER,
        password=_OG_PASS, database=_OG_DB,
    )
    try:
        await conn.execute(
            """INSERT INTO resource
               (id, title, type, status, source_type, trust_level,
                contributor_id, content_url, related_kcs)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::json)""",
            rid, title, "video", "approved", "teacher", 3,
            contributor_id, "https://example.com/vid.mp4", "[]",
        )
    finally:
        await conn.close()
    return rid

PRIVATE_KEY = """-----BEGIN RSA PRIVATE KEY-----
MIIEpAIBAAKCAQEAstORdq6WyZASq7pSuc/snaRaUTDldVYXuyx+RTFjtJGX+RiJ
gtsyDMWVOA816iDRjIKT7rSn2/t1GYydggHrrc8TO+xY2ck5F5dLig1Kn0zt3TKA
DtmD1cXjEOTGdumBw7jknwBvg+mKiNvGcxA4UCSqGyOxQqDW8MhTiP146O9kNcLW
fj+UBo1kiQ0ZlzY09IpFsVDCC20TTCkeLbFDsj2XXFB/ySbOYGnI2iZrALrWaKcM
lIdVWE7aXycL1n54bw1sB+0f6hLLl8emWqpWmQrwewYBvzE/6bLjY+w+9cRnw3xe
duNgZgTYTQbNKTE4T1ar+IVhmXz68mMpF0E86QIDAQABAoIBABdosJsLobuC+561
Rk0ClePQ9u236+GfQn4DBgiCvZ2OjYlTF/UkQnn/h1gOTa13XFb7ZOgTiAG4+gw9
JwU0wShAejEW8E6aE7ot2PqaYNFXna+eA7tt598dB2tXt08rpAv98ReLVA29jZ/6
vRCk5+o90nK5CmRBb8GXR7AgFirPq3JvLllUPVNiY2IDG8D3o43QviLdIQPIvBQ4
/8MUnQ3DCUC6FEkJ6FJERjjTDLdKv6cdMPLCeUisEZfg9d5wqghZTYY+qXIMhKvf
ciHKUGvTdgbWDfVY8vz4Z1KKynGgI2ke6nI1sHerI8yFw1l6G1faUyS3DbhD3Y1Z
QsH0DvECgYEA5dFzzAOTxtELnF0aYu0blBeQM+KjW/zMGnQG6h+Xxs+lB1N1AbEF
1mLXcBNGxlh5giIZ99bC/3hBmTSyihJnMyZMuznw+caylBrKMNYy8I7kSbloGKa4
eUi26p/93xLkFa2eBhgQLzPEZwVYJe5y4qPr2Xk7RJFppBvfz8tvChUCgYEAxzL2
x58l8sJkPzj5QWttera2c+8bGGKqpPblidf1QfgbrjXRG5Z/KfAgMWofL9oiYu5o
UN73c1pi8q/5VWlM/7neBwba4uMC6hnEfmcevJop8C83xfYoftXhIvYPOqm29f2R
m92Nfq5PQlntgDDxN72wf95D7GmEOwU3/7WNAIUCgYEAzjQ/1TcEeiiJZXQ4P7kF
vLvjvFpHPzs1GysuJRXRxiX7qfYdDzZ5yWGIclwpbcBmzfexGypMbpLFMSUSaUaX
6FIeGQOlD0hUZQUgk+8tZ6CefvPnze6RqOkwjpadYHF/y1+rYUZoByJIwDMQY4Bu
/qIb9VaMcjqS8he8mqKq7/0CgYEAxZN0GF1vO1C6M8cj21JdfWi6oVUY79/1V7gX
xdgwyCT595ojdRSZvpQQqlKS6liW4L+NMiFlGMIfAI2wZZoTKFZHtXqEIqR9oIq8
TY+kefcC/9slm7FjSyKCsrWSN2JcObMu+IUQsgTcUnh1zD8/EkWQSdPAVT33TL8J
YxTE7S0CgYAV8E5G/obb/MBPy3STieJYo0b3ZyzUUJR+BXPORLeIYN/9yZNYGyxd
wzS8zlr49JijZ7KuZKFHb3gQHZauGokTQzHpYxJaFnAbWi44L2k3/5NVOgCotUjq
jQkwDIJOAYz0ERbnfdV1g673o/pNULRvWu3/VgEBoAC5ecorznLjkw==
-----END RSA PRIVATE KEY-----"""

PUBLIC_KEY = """-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAstORdq6WyZASq7pSuc/s
naRaUTDldVYXuyx+RTFjtJGX+RiJgtsyDMWVOA816iDRjIKT7rSn2/t1GYydggHr
rc8TO+xY2ck5F5dLig1Kn0zt3TKADtmD1cXjEOTGdumBw7jknwBvg+mKiNvGcxA4
UCSqGyOxQqDW8MhTiP146O9kNcLWfj+UBo1kiQ0ZlzY09IpFsVDCC20TTCkeLbFD
sj2XXFB/ySbOYGnI2iZrALrWaKcMlIdVWE7aXycL1n54bw1sB+0f6hLLl8emWqpW
mQrwewYBvzE/6bLjY+w+9cRnw3xeduNgZgTYTQbNKTE4T1ar+IVhmXz68mMpF0E8
6QIDAQAB
-----END PUBLIC KEY-----"""

SETTINGS = {
    "JWT_PRIVATE_KEY": PRIVATE_KEY,
    "JWT_PUBLIC_KEY": PUBLIC_KEY,
    "JWT_ISSUER": "edu-platform-test",
    "JWT_AUDIENCE": "edu-platform-clients",
    "DATABASE_URL": "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform_test",
    "INTERNAL_API_KEY": "test-internal-secret",
    # No REDIS_URL — cache layer gracefully skipped in tests
    "REDIS_URL": "",
}


@pytest.fixture
def client():
    app = create_app(settings_override=SETTINGS)
    with TestClient(app) as c:
        yield c


# ── helpers ────────────────────────────────────────────────────────────────────

def _register(client, email, role="student"):
    if role != "student":
        from conftest import create_privileged_user
        create_privileged_user(email, "pw12345678", role)
        return {"email": email}
    r = client.post("/api/v1/auth/register", json={"email": email, "password": "pw12345678", "role": role})
    assert r.status_code == 201, r.text
    return r.json()


def _login(client, email):
    r = client.post("/api/v1/auth/login", json={"email": email, "password": "pw12345678"})
    assert r.status_code == 200, r.text
    return r.json()


def _bearer(token):
    return {"Authorization": f"Bearer {token}"}


def _create_resource(contributor_id: str, title: str = "Test Video") -> str:
    """Insert a resource row directly into openGauss. Returns resource_id."""
    return asyncio.run(_insert_resource(contributor_id, title))


def _post_video_event(client, student_token, video_id, verb, time_from, time_to):
    """Record a single video_event via the existing POST endpoint."""
    r = client.post(
        "/api/v1/video-events",
        json={
            "video_id": video_id,
            "verb": verb,
            "time_from": time_from,
            "time_to": time_to,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
        headers=_bearer(student_token),
    )
    assert r.status_code == 201, f"video_event post failed: {r.text}"


def _setup_course(client):
    """Create teacher + student + published course. Return (t_tok, s_tok, t_student_id, course_id)."""
    suffix = uuid.uuid4().hex[:6]
    _register(client, f"t-hm-{suffix}@x.com", "teacher")
    _register(client, f"s-hm-{suffix}@x.com", "student")
    t = _login(client, f"t-hm-{suffix}@x.com")
    s = _login(client, f"s-hm-{suffix}@x.com")
    course = client.post(
        "/api/v1/courses",
        json={"name": f"HM-Course-{suffix}"},
        headers=_bearer(t["access_token"]),
    ).json()
    client.post(f"/api/v1/courses/{course['id']}/publish", headers=_bearer(t["access_token"]))
    # Decode teacher student_id from token (it's stored as subject in JWT)
    import base64, json as _json
    payload_b64 = t["access_token"].split(".")[1]
    padding = 4 - len(payload_b64) % 4
    payload = _json.loads(base64.urlsafe_b64decode(payload_b64 + "=" * padding))
    t_student_id = payload.get("sub") or payload.get("student_id", "")
    return t["access_token"], s["access_token"], t_student_id, course["id"]


# ── tests ──────────────────────────────────────────────────────────────────────

class TestVideoHeatmap:
    def test_empty_heatmap_when_no_events(self, client):
        """Resource with zero video events returns empty hotspots list."""
        t_tok, s_tok, t_id, course_id = _setup_course(client)
        resource_id = _create_resource(t_id)

        r = client.get(f"/api/v1/videos/{resource_id}/heatmap", headers=_bearer(s_tok))
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["resource_id"] == resource_id
        assert body["hotspots"] == []
        assert body["duration_seconds"] == 0

    def test_heatmap_identifies_hotspot_bucket(self, client):
        """Bucket with many events is flagged; sparse buckets are not."""
        t_tok, s_tok, t_id, course_id = _setup_course(client)
        resource_id = _create_resource(t_id, "HotspotVideo")

        # 10 paused events near t=50s (bucket 5) — dominates
        for _ in range(10):
            _post_video_event(client, s_tok, resource_id, "paused", 50.0, 50.0)

        # 1 event each in buckets 0, 1, 2 (sparse)
        for t in [5.0, 15.0, 25.0]:
            _post_video_event(client, s_tok, resource_id, "paused", t, t)

        r = client.get(f"/api/v1/videos/{resource_id}/heatmap", headers=_bearer(s_tok))
        assert r.status_code == 200, r.text
        body = r.json()

        hotspots = body["hotspots"]
        assert len(hotspots) >= 1, "Expected at least one hotspot"
        hotspot_times = [h["time_seconds"] for h in hotspots]
        assert 50 in hotspot_times, f"Expected 50s hotspot, got {hotspot_times}"

        hs = next(h for h in hotspots if h["time_seconds"] == 50)
        assert hs["ratio"] >= 1.5
        assert hs["event_count"] == 10

    def test_max_five_hotspots_returned(self, client):
        """At most 5 hotspots are returned regardless of how many exceed threshold."""
        t_tok, s_tok, t_id, course_id = _setup_course(client)
        resource_id = _create_resource(t_id, "ManyHots")

        # 7 hot buckets with 10 events each, 1 cold bucket with 1 event
        hot_times = [5.0, 15.0, 25.0, 35.0, 45.0, 55.0, 65.0]
        for t in hot_times:
            for _ in range(10):
                _post_video_event(client, s_tok, resource_id, "paused", t, t)
        _post_video_event(client, s_tok, resource_id, "paused", 75.0, 75.0)

        r = client.get(f"/api/v1/videos/{resource_id}/heatmap", headers=_bearer(s_tok))
        assert r.status_code == 200, r.text
        body = r.json()
        assert len(body["hotspots"]) <= 5, f"Got {len(body['hotspots'])} hotspots, expected <= 5"

    def test_seeked_events_also_counted(self, client):
        """seeked verb events are included in heatmap aggregation."""
        t_tok, s_tok, t_id, course_id = _setup_course(client)
        resource_id = _create_resource(t_id, "SeekVideo")

        for _ in range(8):
            _post_video_event(client, s_tok, resource_id, "seeked", 100.0, 110.0)
        _post_video_event(client, s_tok, resource_id, "seeked", 200.0, 200.0)

        r = client.get(f"/api/v1/videos/{resource_id}/heatmap", headers=_bearer(s_tok))
        assert r.status_code == 200, r.text
        body = r.json()
        hotspot_times = [h["time_seconds"] for h in body["hotspots"]]
        assert 100 in hotspot_times, f"Expected 100s hotspot from seeked events, got {hotspot_times}"

    def test_teacher_can_access_heatmap(self, client):
        """Teachers can access the heatmap endpoint."""
        t_tok, s_tok, t_id, course_id = _setup_course(client)
        resource_id = _create_resource(t_id, "TeacherView")

        r = client.get(f"/api/v1/videos/{resource_id}/heatmap", headers=_bearer(t_tok))
        assert r.status_code == 200, r.text

    def test_unauthenticated_rejected(self, client):
        """Unauthenticated request returns 401 or 403."""
        fake_id = str(uuid.uuid4())
        r = client.get(f"/api/v1/videos/{fake_id}/heatmap")
        assert r.status_code in (401, 403)

    def test_nonexistent_resource_returns_404(self, client):
        """Valid UUID that is not in the DB returns 404."""
        t_tok, s_tok, t_id, course_id = _setup_course(client)
        fake_id = str(uuid.uuid4())
        r = client.get(f"/api/v1/videos/{fake_id}/heatmap", headers=_bearer(s_tok))
        assert r.status_code == 404, r.text

    def test_response_schema(self, client):
        """Response conforms to documented schema: resource_id, duration_seconds, hotspots[]."""
        t_tok, s_tok, t_id, course_id = _setup_course(client)
        resource_id = _create_resource(t_id, "SchemaCheck")
        _post_video_event(client, s_tok, resource_id, "paused", 30.0, 30.0)

        r = client.get(f"/api/v1/videos/{resource_id}/heatmap", headers=_bearer(s_tok))
        assert r.status_code == 200
        body = r.json()
        assert "resource_id" in body
        assert "duration_seconds" in body
        assert "hotspots" in body
        assert isinstance(body["hotspots"], list)
        for hs in body["hotspots"]:
            assert "time_seconds" in hs
            assert "event_count" in hs
            assert "ratio" in hs
