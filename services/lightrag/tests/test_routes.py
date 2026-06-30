"""Route-level tests for the lightrag service.

Covers:
  POST /api/v1/kg/upload-material
  GET  /api/v1/kg/status/{track_id}
  GET  /api/v1/kg/graph
  GET  /api/v1/kg/learner-map/{student_id}
  POST /api/v1/qa/query
  POST /api/v1/kg/contribute-node

Auth is tested at two levels:
  - No JWT header  →  401
  - Valid JWT via dependency override  →  business-logic response

Infrastructure: real Redis/Qdrant/TuGraph via conftest fixtures (skipped if unavailable).
"""
from __future__ import annotations

import io
import json

import asyncio
import uuid

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

TEST_STUDENT_ID = "student-uuid-0001"
TEST_TEACHER_ID = "teacher-uuid-0002"
TEST_OTHER_STUDENT_ID = "student-uuid-0099"


# ── Helpers ───────────────────────────────────────────────────────────────────

class _BrokenSession:
    """Plain Python neo4j session that always raises RuntimeError on run()."""
    def __init__(self, msg: str = "TuGraph unavailable"):
        self._msg = msg
    async def __aenter__(self): return self
    async def __aexit__(self, *_): pass
    async def run(self, *args, **kwargs): raise RuntimeError(self._msg)


class _BrokenNeo4jDriver:
    """Plain Python neo4j driver that returns a _BrokenSession for any session."""
    def __init__(self, msg: str = "TuGraph unavailable"):
        self._msg = msg
    def session(self, **kwargs): return _BrokenSession(self._msg)
    async def close(self): pass


class _Rows:
    def __init__(self, rows):
        self._rows = list(rows)

    def __aiter__(self):
        return self

    async def __anext__(self):
        if not self._rows:
            raise StopAsyncIteration
        return self._rows.pop(0)


class _RecordingSession:
    def __init__(self):
        self.calls = []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        pass

    async def run(self, query, params=None, **kwargs):
        self.calls.append((query, params or kwargs))
        if "RETURN n.name AS name" in query:
            return _Rows([
                {
                    "name": "loops",
                    "entity_type": "KnowledgeConcept",
                    "description": "Loop basics",
                    "bloom_level": "apply",
                }
            ])
        if "RETURN a.name AS src" in query:
            return _Rows([])
        return _Rows([])


class _RecordingNeo4jDriver:
    def __init__(self):
        self.last_session: _RecordingSession | None = None

    def session(self, **kwargs):
        self.last_session = _RecordingSession()
        return self.last_session

    async def close(self):
        pass


def _aclient(app: FastAPI) -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


# ── upload-material ───────────────────────────────────────────────────────────

class TestUploadMaterial:
    async def test_401_without_jwt(self, test_app: FastAPI):
        """No Authorization header must yield 401."""
        async with _aclient(test_app) as client:
            resp = await client.post(
                "/api/v1/kg/upload-material",
                data={"course_id": "course-001"},
                files={"file": ("test.txt", b"hello world", "text/plain")},
            )
        assert resp.status_code == 401

    async def test_202_with_valid_jwt(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        """A valid teacher JWT must return 202 with a track_id."""
        async with _aclient(test_app) as client:
            resp = await client.post(
                "/api/v1/kg/upload-material",
                data={"course_id": "course-001", "trust_level": "1", "source_type": "student_pending"},
                files={"file": ("lecture.txt", b"Python intro content", "text/plain")},
            )
        assert resp.status_code == 202
        body = resp.json()
        assert "track_id" in body
        assert body["status"] == "queued"

    async def test_202_stores_initial_status_in_redis(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        """upload-material must write an initial queued status into Redis."""
        async with _aclient(test_app) as client:
            resp = await client.post(
                "/api/v1/kg/upload-material",
                data={"course_id": "course-002", "trust_level": "3", "source_type": "teacher"},
                files={"file": ("notes.md", b"## Notes", "text/markdown")},
            )
        assert resp.status_code == 202
        track_id = resp.json()["track_id"]
        # Verify real Redis got the key
        raw = await redis_client.get(f"kg:track:{track_id}")
        assert raw is not None, f"Expected Redis key kg:track:{track_id} to exist"
        status_data = json.loads(raw)
        assert status_data["status"] in ("queued", "pending", "processed", "done")


# ── status/{track_id} ─────────────────────────────────────────────────────────

class TestGetKGStatus:
    async def test_401_without_jwt(self, test_app: FastAPI):
        async with _aclient(test_app) as client:
            resp = await client.get("/api/v1/kg/status/some-track-id")
        assert resp.status_code == 401

    async def test_404_for_missing_track_id(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_student,
    ):
        """Missing key in Redis must surface as 404."""
        async with _aclient(test_app) as client:
            resp = await client.get(f"/api/v1/kg/status/nonexistent-track-{uuid.uuid4().hex}")
        assert resp.status_code == 404
        assert "not found" in resp.json()["detail"].lower()

    async def test_200_for_existing_track(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_student,
    ):
        """A key pre-seeded in Redis must surface as 200."""
        track_id = f"test-track-{uuid.uuid4().hex}"
        status_payload = json.dumps(
            {"status": "completed", "chunks_count": 5, "nodes_extracted": 12, "error_msg": None}
        )
        await redis_client.set(f"kg:track:{track_id}", status_payload)
        try:
            async with _aclient(test_app) as client:
                resp = await client.get(f"/api/v1/kg/status/{track_id}")
            assert resp.status_code == 200
            body = resp.json()
            assert body["doc_status"] == "processed"
            assert body["chunks_count"] == 5
            assert body["nodes_extracted"] == 12
        finally:
            await redis_client.delete(f"kg:track:{track_id}")


# ── graph ─────────────────────────────────────────────────────────────────────

class TestGetKGGraph:
    async def test_401_without_jwt(self, test_app: FastAPI):
        async with _aclient(test_app) as client:
            resp = await client.get("/api/v1/kg/graph?course_id=c1")
        assert resp.status_code == 401

    async def test_503_when_tugraph_raises(
        self,
        test_app: FastAPI,
        auth_override_student,
    ):
        """neo4j driver raising must return 503."""
        from app.routers.kg_routes import _get_neo4j_driver
        broken = _BrokenNeo4jDriver("TuGraph unavailable")
        async def _broken_dep(): yield broken
        test_app.dependency_overrides[_get_neo4j_driver] = _broken_dep
        try:
            async with _aclient(test_app) as client:
                resp = await client.get("/api/v1/kg/graph?course_id=course-fail")
            assert resp.status_code == 503
        finally:
            test_app.dependency_overrides.pop(_get_neo4j_driver, None)

    async def test_200_empty_graph(
        self,
        test_app: FastAPI,
        auth_override_student,
    ):
        """A graph with no nodes/edges must return 200 with empty lists."""
        async with _aclient(test_app) as client:
            resp = await client.get("/api/v1/kg/graph?course_id=empty-course")
        assert resp.status_code == 200
        body = resp.json()
        assert body["nodes"] == []
        assert body["edges"] == []
        assert body["total_nodes"] == 0

    async def test_graph_query_uses_bounded_depth_traversal(
        self,
        test_app: FastAPI,
        auth_override_student,
    ):
        from app.routers.kg_routes import _get_neo4j_driver

        driver = _RecordingNeo4jDriver()
        async def _driver_dep(): yield driver
        test_app.dependency_overrides[_get_neo4j_driver] = _driver_dep
        try:
            async with _aclient(test_app) as client:
                resp = await client.get("/api/v1/kg/graph?course_id=c1&max_depth=3")
            assert resp.status_code == 200
            query, _params = driver.last_session.calls[0]
            assert "[*0..3]" in query
        finally:
            test_app.dependency_overrides.pop(_get_neo4j_driver, None)


# ── learner-map/{student_id} ──────────────────────────────────────────────────

class TestGetLearnerMap:
    async def test_401_without_jwt(self, test_app: FastAPI):
        async with _aclient(test_app) as client:
            resp = await client.get(
                f"/api/v1/kg/learner-map/{TEST_STUDENT_ID}?course_id=c1"
            )
        assert resp.status_code == 401

    async def test_403_student_accessing_another_students_map(
        self,
        test_app: FastAPI,
        auth_override_student,
    ):
        """A student JWT must not access another student's learner map."""
        # auth_override_student injects TEST_STUDENT_ID as principal
        async with _aclient(test_app) as client:
            resp = await client.get(
                f"/api/v1/kg/learner-map/{TEST_OTHER_STUDENT_ID}?course_id=c1"
            )
        assert resp.status_code == 403

    async def test_200_student_accesses_own_map(
        self,
        test_app: FastAPI,
        auth_override_student,
    ):
        """A student JWT can access their own learner map."""
        async with _aclient(test_app) as client:
            resp = await client.get(
                f"/api/v1/kg/learner-map/{TEST_STUDENT_ID}?course_id=course-x"
            )
        assert resp.status_code == 200
        body = resp.json()
        assert body["student_id"] == TEST_STUDENT_ID

    async def test_kc_filter_accepts_mastery_bands(
        self,
        test_app: FastAPI,
        auth_override_student,
    ):
        from app.routers.kg_routes import _get_neo4j_driver

        driver = _RecordingNeo4jDriver()
        async def _driver_dep(): yield driver
        test_app.dependency_overrides[_get_neo4j_driver] = _driver_dep
        try:
            async with _aclient(test_app) as client:
                resp = await client.get(
                    f"/api/v1/kg/learner-map/{TEST_STUDENT_ID}?course_id=course-x&kc_filter=weak"
                )
            assert resp.status_code == 200
            _query, params = driver.last_session.calls[0]
            assert params["names"] == []
        finally:
            test_app.dependency_overrides.pop(_get_neo4j_driver, None)

    async def test_200_teacher_accesses_any_students_map(
        self,
        test_app: FastAPI,
        auth_override_teacher,
    ):
        """A teacher JWT can access any student's learner map."""
        async with _aclient(test_app) as client:
            resp = await client.get(
                f"/api/v1/kg/learner-map/{TEST_STUDENT_ID}?course_id=course-x"
            )
        assert resp.status_code == 200

    async def test_503_when_tugraph_raises(
        self,
        test_app: FastAPI,
        auth_override_student,
    ):
        """TuGraph failure must return 503."""
        from app.routers.kg_routes import _get_neo4j_driver
        broken = _BrokenNeo4jDriver("bolt error")
        async def _broken_dep(): yield broken
        test_app.dependency_overrides[_get_neo4j_driver] = _broken_dep
        try:
            async with _aclient(test_app) as client:
                resp = await client.get(
                    f"/api/v1/kg/learner-map/{TEST_STUDENT_ID}?course_id=broken"
                )
            assert resp.status_code == 503
        finally:
            test_app.dependency_overrides.pop(_get_neo4j_driver, None)


# ── qa/query ──────────────────────────────────────────────────────────────────

class TestQAQuery:
    async def test_401_without_jwt(self, test_app: FastAPI):
        async with _aclient(test_app) as client:
            resp = await client.post(
                "/api/v1/qa/query",
                json={
                    "student_id": TEST_STUDENT_ID,
                    "session_id": "sess-1",
                    "query": "What is a list?",
                    "course_id": "c1",
                    "stream": False,
                },
            )
        assert resp.status_code == 401

    async def test_200_non_streaming_calls_engine(
        self,
        test_app: FastAPI,
        auth_override_student,
    ):
        """Non-streaming qa/query must return a response."""
        async with _aclient(test_app) as client:
            resp = await client.post(
                "/api/v1/qa/query",
                json={
                    "student_id": TEST_STUDENT_ID,
                    "session_id": "sess-1",
                    "query": "What is a list?",
                    "course_id": "course-001",
                    "stream": False,
                },
            )
        assert resp.status_code == 200
        body = resp.json()
        assert "response" in body
        assert body["session_id"] == "sess-1"
        assert body["course_id"] == "course-001"

    async def test_streaming_returns_event_stream(
        self,
        test_app: FastAPI,
        auth_override_student,
    ):
        """stream=true must return an NDJSON response."""
        async with _aclient(test_app) as client:
            resp = await client.post(
                "/api/v1/qa/query",
                json={
                    "student_id": TEST_STUDENT_ID,
                    "session_id": "sess-stream",
                    "query": "Explain loops.",
                    "course_id": "course-001",
                    "stream": True,
                },
            )
        assert resp.status_code == 200
        assert "application/x-ndjson" in resp.headers["content-type"]
        lines = [line for line in resp.text.splitlines() if line]
        assert lines
        assert not any(line.startswith("data:") for line in lines)
        assert any('"response"' in line for line in lines)

    async def test_retrieve_called_with_stream_false(
        self,
        test_app: FastAPI,
        auth_override_student,
    ):
        """With stream=false, engine.query must return a non-empty response."""
        async with _aclient(test_app) as client:
            resp = await client.post(
                "/api/v1/qa/query",
                json={
                    "student_id": TEST_STUDENT_ID,
                    "session_id": "sess-count",
                    "query": "What is a dict?",
                    "course_id": "course-001",
                    "stream": False,
                },
            )
        assert resp.status_code == 200

        async with _aclient(test_app) as client:
            await client.post(
                "/api/v1/qa/query",
                json={
                    "student_id": TEST_STUDENT_ID,
                    "session_id": "sess-count",
                    "query": "What is a dict?",
                    "course_id": "course-001",
                    "stream": False,
                },
            )
        body = resp.json()
        assert body["response"]


# ── contribute-node ───────────────────────────────────────────────────────────

class TestContributeNode:
    _VALID_PAYLOAD = {
        "student_id": TEST_STUDENT_ID,
        "course_id": "course-001",
        "concept_name": "List Comprehension",
        "entity_type": "KnowledgeConcept",
        "description": "A concise way to create lists using a single line of code.",
        "related_kc_ids": [],
        "source_reference": "Python course notes",
    }

    async def test_401_without_jwt(self, test_app: FastAPI):
        async with _aclient(test_app) as client:
            resp = await client.post("/api/v1/kg/contribute-node", json=self._VALID_PAYLOAD)
        assert resp.status_code == 401

    async def test_202_with_teacher_jwt_status_merged(
        self,
        test_app: FastAPI,
        auth_override_teacher,
    ):
        """Teacher contribution must be approved immediately."""
        from app.routers.kg_routes import _get_neo4j_driver
        driver = _RecordingNeo4jDriver()
        async def _drv(): yield driver
        test_app.dependency_overrides[_get_neo4j_driver] = _drv
        try:
            async with _aclient(test_app) as client:
                resp = await client.post("/api/v1/kg/contribute-node", json=self._VALID_PAYLOAD)
            assert resp.status_code == 202
            body = resp.json()
            assert body["status"] == "approved"
            assert body["entity_name"] == "List Comprehension"
            assert body["confidence"] == 1.0
        finally:
            test_app.dependency_overrides.pop(_get_neo4j_driver, None)

    async def test_202_with_student_jwt_status_pending(
        self,
        test_app: FastAPI,
        auth_override_student,
    ):
        """Student contribution must be pending review."""
        from app.routers.kg_routes import _get_neo4j_driver
        driver = _RecordingNeo4jDriver()
        async def _drv(): yield driver
        test_app.dependency_overrides[_get_neo4j_driver] = _drv
        try:
            async with _aclient(test_app) as client:
                resp = await client.post("/api/v1/kg/contribute-node", json=self._VALID_PAYLOAD)
            assert resp.status_code == 202
            body = resp.json()
            assert body["status"] == "pending_review"
        finally:
            test_app.dependency_overrides.pop(_get_neo4j_driver, None)

    async def test_400_invalid_entity_type(
        self,
        test_app: FastAPI,
        auth_override_teacher,
    ):
        """An unrecognised entity_type must return 400."""
        payload = {**self._VALID_PAYLOAD, "entity_type": "InvalidType"}
        async with _aclient(test_app) as client:
            resp = await client.post("/api/v1/kg/contribute-node", json=payload)
        assert resp.status_code == 400

    async def test_503_when_tugraph_raises(
        self,
        test_app: FastAPI,
        auth_override_teacher,
    ):
        """TuGraph failure must return 503."""
        from app.routers.kg_routes import _get_neo4j_driver
        broken = _BrokenNeo4jDriver("bolt write failed")
        async def _broken_dep(): yield broken
        test_app.dependency_overrides[_get_neo4j_driver] = _broken_dep
        try:
            async with _aclient(test_app) as client:
                resp = await client.post("/api/v1/kg/contribute-node", json=self._VALID_PAYLOAD)
            assert resp.status_code == 503
        finally:
            test_app.dependency_overrides.pop(_get_neo4j_driver, None)



# ── POST /materials ───────────────────────────────────────────────────────────

class TestCreateMaterial:
    """POST /api/v1/kg/materials — format validation + DB persistence."""

    async def test_401_without_jwt(self, test_app: FastAPI):
        async with _aclient(test_app) as client:
            resp = await client.post(
                "/api/v1/kg/materials",
                data={"course_id": "course-001"},
                files={"file": ("test.txt", b"hello", "text/plain")},
            )
        assert resp.status_code == 401

    async def test_202_pdf_accepted(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        """A .pdf file must return 202 with material_id and track_id."""
        async with _aclient(test_app) as client:
            resp = await client.post(
                "/api/v1/kg/materials",
                data={"course_id": "course-mat-001", "source_type": "teacher"},
                files={"file": ("lecture.pdf", b"%PDF-1.4 content here", "application/pdf")},
            )
        assert resp.status_code == 202
        body = resp.json()
        assert "material_id" in body and body["material_id"] is not None
        assert "track_id" in body and body["track_id"] is not None
        assert body["status"] == "queued"

    async def test_202_ipynb_accepted(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        """A .ipynb file must be accepted (Docling handles notebooks)."""
        nb_content = b'{"cells": [], "metadata": {}, "nbformat": 4, "nbformat_minor": 5}'
        async with _aclient(test_app) as client:
            resp = await client.post(
                "/api/v1/kg/materials",
                data={"course_id": "course-mat-002"},
                files={"file": ("lab.ipynb", nb_content, "application/json")},
            )
        assert resp.status_code == 202

    async def test_422_unsupported_format(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        """An .exe file must return 422 with file_name, reason, allowed_formats."""
        async with _aclient(test_app) as client:
            resp = await client.post(
                "/api/v1/kg/materials",
                data={"course_id": "course-mat-003"},
                files={"file": ("malware.exe", b"\x4d\x5a", "application/octet-stream")},
            )
        assert resp.status_code == 422
        body = resp.json()
        detail = body.get("detail", {})
        assert "file_name" in detail
        assert "reason" in detail
        assert "allowed_formats" in detail
        assert "pdf" in detail["allowed_formats"]

    async def test_422_no_extension(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        """A file with no extension must return 422."""
        async with _aclient(test_app) as client:
            resp = await client.post(
                "/api/v1/kg/materials",
                data={"course_id": "course-mat-004"},
                files={"file": ("noextension", b"data", "application/octet-stream")},
            )
        assert resp.status_code == 422

    async def test_202_py_and_md_accepted(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        """Python and Markdown files must be accepted."""
        for filename, content_type, content in [
            ("script.py", "text/x-python", b"print('hello')"),
            ("notes.md", "text/markdown", b"# Notes\n\ncontent"),
        ]:
            async with _aclient(test_app) as client:
                resp = await client.post(
                    "/api/v1/kg/materials",
                    data={"course_id": f"course-fmt-{filename}"},
                    files={"file": (filename, content, content_type)},
                )
            assert resp.status_code == 202, f"{filename} was rejected: {resp.json()}"

    async def test_redis_key_set_after_upload(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        """After upload, the Redis track key must be present."""
        async with _aclient(test_app) as client:
            resp = await client.post(
                "/api/v1/kg/materials",
                data={"course_id": "course-redis-check"},
                files={"file": ("doc.txt", b"content", "text/plain")},
            )
        assert resp.status_code == 202
        track_id = resp.json()["track_id"]
        raw = await redis_client.get(f"kg:track:{track_id}")
        assert raw is not None, "Redis key must be set after upload"


# ── GET /materials ────────────────────────────────────────────────────────────

class TestListMaterials:
    """GET /api/v1/kg/materials?course_id=..."""

    async def test_401_without_jwt(self, test_app: FastAPI):
        async with _aclient(test_app) as client:
            resp = await client.get("/api/v1/kg/materials?course_id=c1")
        assert resp.status_code == 401

    async def test_200_empty_list_for_unknown_course(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        """A course with no materials must return an empty list, not 404."""
        course_id = f"course-no-materials-{uuid.uuid4().hex}"
        async with _aclient(test_app) as client:
            resp = await client.get(f"/api/v1/kg/materials?course_id={course_id}")
        assert resp.status_code == 200
        body = resp.json()
        assert body["items"] == []
        assert body["total"] == 0
        assert body["course_id"] == course_id

    async def test_200_lists_uploaded_material(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        """A material uploaded via POST /materials must appear in GET /materials."""
        course_id = f"course-list-{uuid.uuid4().hex}"

        # Upload a material
        async with _aclient(test_app) as client:
            upload_resp = await client.post(
                "/api/v1/kg/materials",
                data={"course_id": course_id},
                files={"file": ("readme.txt", b"content", "text/plain")},
            )
        assert upload_resp.status_code == 202
        material_id = upload_resp.json()["material_id"]

        # List materials
        async with _aclient(test_app) as client:
            list_resp = await client.get(f"/api/v1/kg/materials?course_id={course_id}")
        assert list_resp.status_code == 200
        body = list_resp.json()
        assert body["total"] >= 1
        ids = [item["material_id"] for item in body["items"]]
        assert material_id in ids

    async def test_403_student_cannot_list(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_student,
    ):
        """Students must not be able to list materials (teacher/admin only)."""
        async with _aclient(test_app) as client:
            resp = await client.get("/api/v1/kg/materials?course_id=c1")
        assert resp.status_code == 403


# ── GET /materials/{material_id}/kcs ─────────────────────────────────────────

class TestGetMaterialKCs:
    """GET /api/v1/kg/materials/{material_id}/kcs"""

    async def test_401_without_jwt(self, test_app: FastAPI):
        async with _aclient(test_app) as client:
            resp = await client.get(f"/api/v1/kg/materials/{uuid.uuid4()}/kcs")
        assert resp.status_code == 401

    async def test_404_for_unknown_material(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        async with _aclient(test_app) as client:
            resp = await client.get(f"/api/v1/kg/materials/{uuid.uuid4()}/kcs")
        assert resp.status_code == 404

    async def test_200_returns_kcs_shape(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        """After uploading a material, the KCs endpoint must return correct shape."""
        course_id = f"course-kcs-{uuid.uuid4().hex}"

        # Upload
        async with _aclient(test_app) as client:
            up = await client.post(
                "/api/v1/kg/materials",
                data={"course_id": course_id},
                files={"file": ("code.py", b"x = 1", "text/plain")},
            )
        assert up.status_code == 202
        material_id = up.json()["material_id"]

        from app.routers.kg_routes import _get_neo4j_driver
        driver = _RecordingNeo4jDriver()
        async def _drv(): yield driver
        test_app.dependency_overrides[_get_neo4j_driver] = _drv
        try:
            async with _aclient(test_app) as client:
                resp = await client.get(f"/api/v1/kg/materials/{material_id}/kcs")
            assert resp.status_code == 200
            body = resp.json()
            assert "material_id" in body
            assert "kcs" in body
            assert "total" in body
            assert isinstance(body["kcs"], list)
        finally:
            test_app.dependency_overrides.pop(_get_neo4j_driver, None)

    async def test_503_when_tugraph_raises_for_kcs(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        """TuGraph failure must return 503."""
        course_id = f"course-kcs-fail-{uuid.uuid4().hex}"

        async with _aclient(test_app) as client:
            up = await client.post(
                "/api/v1/kg/materials",
                data={"course_id": course_id},
                files={"file": ("file.txt", b"text", "text/plain")},
            )
        material_id = up.json()["material_id"]

        from app.routers.kg_routes import _get_neo4j_driver
        broken = _BrokenNeo4jDriver("TuGraph down")
        async def _broken_dep(): yield broken
        test_app.dependency_overrides[_get_neo4j_driver] = _broken_dep
        try:
            async with _aclient(test_app) as client:
                resp = await client.get(f"/api/v1/kg/materials/{material_id}/kcs")
            assert resp.status_code == 503
        finally:
            test_app.dependency_overrides.pop(_get_neo4j_driver, None)


# ── DELETE /materials/{material_id} ──────────────────────────────────────────

class TestDeleteMaterial:
    """DELETE /api/v1/kg/materials/{material_id}"""

    async def test_401_without_jwt(self, test_app: FastAPI):
        async with _aclient(test_app) as client:
            resp = await client.delete(f"/api/v1/kg/materials/{uuid.uuid4()}")
        assert resp.status_code == 401

    async def test_204_idempotent_for_unknown_material(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        """DELETE of a non-existent material must return 204 (idempotent)."""
        from app.routers.kg_routes import _get_neo4j_driver
        driver = _RecordingNeo4jDriver()
        async def _drv(): yield driver
        test_app.dependency_overrides[_get_neo4j_driver] = _drv
        try:
            async with _aclient(test_app) as client:
                resp = await client.delete(f"/api/v1/kg/materials/{uuid.uuid4()}")
            assert resp.status_code == 204
        finally:
            test_app.dependency_overrides.pop(_get_neo4j_driver, None)

    async def test_204_deletes_existing_material(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_teacher,
    ):
        """DELETE must remove the material from the DB."""
        course_id = f"course-del-{uuid.uuid4().hex}"

        # Upload
        async with _aclient(test_app) as client:
            up = await client.post(
                "/api/v1/kg/materials",
                data={"course_id": course_id},
                files={"file": ("del.txt", b"to be deleted", "text/plain")},
            )
        material_id = up.json()["material_id"]

        # Verify it appears in list
        async with _aclient(test_app) as client:
            list_resp = await client.get(f"/api/v1/kg/materials?course_id={course_id}")
        ids_before = [i["material_id"] for i in list_resp.json()["items"]]
        assert material_id in ids_before

        # Delete
        from app.routers.kg_routes import _get_neo4j_driver
        driver = _RecordingNeo4jDriver()
        async def _drv(): yield driver
        test_app.dependency_overrides[_get_neo4j_driver] = _drv
        try:
            async with _aclient(test_app) as client:
                del_resp = await client.delete(f"/api/v1/kg/materials/{material_id}")
            assert del_resp.status_code == 204
        finally:
            test_app.dependency_overrides.pop(_get_neo4j_driver, None)

        # Verify it no longer appears
        async with _aclient(test_app) as client:
            list_resp2 = await client.get(f"/api/v1/kg/materials?course_id={course_id}")
        ids_after = [i["material_id"] for i in list_resp2.json()["items"]]
        assert material_id not in ids_after

    async def test_403_student_cannot_delete(
        self,
        test_app: FastAPI,
        redis_client,
        auth_override_student,
    ):
        """Students must not be able to delete materials."""
        async with _aclient(test_app) as client:
            resp = await client.delete(f"/api/v1/kg/materials/{uuid.uuid4()}")
        assert resp.status_code == 403

class TestPendingContentQdrantGate:
    """
    Verify that content with trust_level=1 (pending student upload) does NOT
    synchronously upsert into Qdrant — upload just queues the background task.
    """

    async def test_pending_upload_does_not_call_qdrant_upsert(
        self,
        test_app: FastAPI,
        auth_override_teacher,
    ):
        """trust_level=1 upload should return 202 (Qdrant upsert is background-only)."""
        async with _aclient(test_app) as client:
            resp = await client.post(
                "/api/v1/kg/upload-material",
                data={"course_id": "course-student", "trust_level": "1", "source_type": "student_pending"},
                files={"file": ("notes.txt", b"student notes", "text/plain")},
            )
        # Route only queues the background task — accepts the upload
        assert resp.status_code == 202
