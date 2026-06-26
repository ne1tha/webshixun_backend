from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from packages.contracts import ERROR_HTTP_STATUS, ErrorCode, create_error_response


class ContractHTTPError(Exception):
    def __init__(
        self,
        error_code: ErrorCode,
        message: str,
        *,
        details: Any = None,
    ) -> None:
        super().__init__(message)
        self.error_code = error_code
        self.message = message
        self.details = details


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ContractHTTPError)
    async def handle_contract_error(
        request: Request,
        exc: ContractHTTPError,
    ) -> JSONResponse:
        request_id = request.headers.get("x-request-id")
        payload = create_error_response(
            exc.error_code,
            exc.message,
            request_id=request_id,
            details=exc.details,
        )
        return JSONResponse(
            status_code=ERROR_HTTP_STATUS[exc.error_code],
            content=payload,
        )
