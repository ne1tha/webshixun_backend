"""OBS client for uploading and deleting course materials.

Wraps Huawei Cloud OBS SDK (esdk-obs-python) with async interface for
material file lifecycle management.
"""
from __future__ import annotations

import asyncio
import os
import tempfile
from pathlib import Path
from typing import BinaryIO

import structlog
from obs import ObsClient  # type: ignore[import-untyped]

log = structlog.get_logger(__name__)


class OBSClientError(Exception):
    """Raised when OBS operations fail."""


class OBSClient:
    """Thread-safe OBS client for material file uploads and deletes.

    Usage:
        client = OBSClient()
        object_key = await client.upload_file(file_bytes, "material.pdf", "course-123")
        await client.delete_object(object_key)
    """

    def __init__(self) -> None:
        self.access_key_id = os.getenv("OBS_ACCESS_KEY_ID")
        self.secret_access_key = os.getenv("OBS_SECRET_ACCESS_KEY")
        self.bucket = os.getenv("OBS_BUCKET", "python-data-nexus")
        self.endpoint = os.getenv("OBS_ENDPOINT", "obs.cn-north-4.myhuaweicloud.com")

        if not self.access_key_id or not self.secret_access_key:
            raise OBSClientError(
                "OBS credentials missing: set OBS_ACCESS_KEY_ID and OBS_SECRET_ACCESS_KEY"
            )

        # ObsClient is thread-safe and reusable
        self._client = ObsClient(
            access_key_id=self.access_key_id,
            secret_access_key=self.secret_access_key,
            server=f"https://{self.endpoint}",
        )

    async def upload_file(
        self, file_bytes: bytes, filename: str, course_id: str
    ) -> str:
        """Upload file bytes to OBS and return the object key.

        Args:
            file_bytes: Raw file content
            filename: Original filename (for extension extraction)
            course_id: Course UUID (used in object key path)

        Returns:
            Object key in format: kg-materials/{course_id}/{uuid}.{ext}

        Raises:
            OBSClientError: If upload fails
        """
        import hashlib
        import uuid

        ext = Path(filename).suffix or ".bin"
        unique_id = uuid.uuid4().hex[:12]
        object_key = f"kg-materials/{course_id}/{unique_id}{ext}"

        # OBS SDK requires a file path; write to temp file
        with tempfile.NamedTemporaryFile(delete=False, suffix=ext) as tmp:
            tmp.write(file_bytes)
            tmp_path = tmp.name

        try:
            # Run blocking I/O in thread pool
            loop = asyncio.get_event_loop()
            resp = await loop.run_in_executor(
                None,
                lambda: self._client.putFile(
                    bucketName=self.bucket,
                    objectKey=object_key,
                    file_path=tmp_path,
                ),
            )

            if resp.status >= 300:
                raise OBSClientError(
                    f"OBS upload failed: status={resp.status} reason={resp.reason}"
                )

            log.info(
                "obs.upload_success",
                object_key=object_key,
                size=len(file_bytes),
                course_id=course_id,
            )
            return object_key

        except Exception as exc:
            log.error(
                "obs.upload_failed",
                object_key=object_key,
                error=str(exc),
            )
            raise OBSClientError(f"Failed to upload to OBS: {exc}") from exc
        finally:
            # Clean up temp file
            try:
                os.unlink(tmp_path)
            except Exception:
                pass

    async def delete_object(self, object_key: str) -> None:
        """Delete an object from OBS.

        Args:
            object_key: Full object key (e.g., kg-materials/course-id/file.pdf)

        Raises:
            OBSClientError: If delete fails (logged but not blocking)
        """
        try:
            loop = asyncio.get_event_loop()
            resp = await loop.run_in_executor(
                None,
                lambda: self._client.deleteObject(
                    bucketName=self.bucket,
                    objectKey=object_key,
                ),
            )

            if resp.status >= 300 and resp.status != 404:
                # 404 is acceptable — object already gone
                raise OBSClientError(
                    f"OBS delete failed: status={resp.status} reason={resp.reason}"
                )

            log.info("obs.delete_success", object_key=object_key)

        except Exception as exc:
            log.warning(
                "obs.delete_failed",
                object_key=object_key,
                error=str(exc),
            )
            # Soft-fail: log the error but don't block DB deletion
            # Material record should be removed even if OBS cleanup fails

    def close(self) -> None:
        """Close the OBS client connection."""
        try:
            self._client.close()
        except Exception:
            pass


# Global singleton instance (thread-safe, reusable)
_obs_client: OBSClient | None = None


def get_obs_client() -> OBSClient:
    """Get or create the global OBS client instance."""
    global _obs_client
    if _obs_client is None:
        _obs_client = OBSClient()
    return _obs_client
