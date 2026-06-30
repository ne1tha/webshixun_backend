"""Integration test to verify OBS obs_key is populated in course_material table.

This test requires:
- Sprint0 infrastructure running (openGauss, Kvrocks, TuGraph, Qdrant)
- OBS credentials configured in sprint0/.env
"""
import os
import uuid

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

# Use real DATABASE_URL from sprint0 environment
DATABASE_URL = "postgresql+asyncpg://edu_app:EduApp%232026@localhost:15432/edu_platform"


async def _get_material_from_db(material_id: str) -> dict | None:
    """Query course_material table directly."""
    engine = create_async_engine(DATABASE_URL, echo=False)
    async with engine.begin() as conn:
        result = await conn.execute(
            text("SELECT id, obs_key, filename, file_size FROM course_material WHERE id = :mid"),
            {"mid": material_id},
        )
        row = result.fetchone()
    await engine.dispose()
    if row is None:
        return None
    return {
        "id": str(row.id),
        "obs_key": row.obs_key,
        "filename": row.filename,
        "file_size": row.file_size,
    }


async def test_obs_key_is_populated_after_material_upload(
    test_app: FastAPI,
    auth_override_teacher,
):
    """Verify that obs_key is NOT NULL after uploading a course material.

    This test validates the full OBS integration:
    1. POST /api/v1/kg/materials uploads file to OBS
    2. course_material.obs_key is set to the OBS object key
    3. The object key follows format: kg-materials/{course_id}/{uuid}.{ext}
    """
    # Skip if OBS credentials are not configured
    if not os.getenv("OBS_ACCESS_KEY_ID") or not os.getenv("OBS_SECRET_ACCESS_KEY"):
        pytest.skip("OBS credentials not configured in environment")

    # Prepare test data
    course_id = f"course-obs-test-{uuid.uuid4().hex[:8]}"
    test_content = b"%PDF-1.4\n%Test PDF content for OBS integration test"

    # Upload material using the test client
    async with AsyncClient(transport=ASGITransport(app=test_app), base_url="http://test") as client:
        response = await client.post(
            "/api/v1/kg/materials",
            data={"course_id": course_id, "source_type": "teacher"},
            files={"file": ("integration_test.pdf", test_content, "application/pdf")},
        )

    # Assert upload succeeded
    assert response.status_code == 202, f"Upload failed: {response.text}"
    body = response.json()
    material_id = body["material_id"]
    assert material_id is not None

    # Query database directly to check obs_key
    material = await _get_material_from_db(material_id)
    assert material is not None, "Material record not found in database"

    # CRITICAL ASSERTION: obs_key must NOT be NULL
    assert material["obs_key"] is not None, (
        "obs_key is NULL in course_material table! "
        "OBS integration is broken."
    )

    # Validate obs_key format: kg-materials/{course_id}/{uuid}.{ext}
    obs_key = material["obs_key"]
    assert obs_key.startswith(f"kg-materials/{course_id}/"), (
        f"obs_key has wrong prefix. Expected: kg-materials/{course_id}/, "
        f"Got: {obs_key}"
    )
    assert obs_key.endswith(".pdf"), (
        f"obs_key has wrong extension. Expected: .pdf, Got: {obs_key}"
    )

    print(f"\n✓ OBS integration verified:")
    print(f"  material_id: {material_id}")
    print(f"  obs_key: {obs_key}")
    print(f"  filename: {material['filename']}")
    print(f"  file_size: {material['file_size']} bytes")
