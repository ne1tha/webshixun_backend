from discussion_service.main import create_app as _create_app, load_observability_config
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request

__all__ = ["create_app", "load_observability_config"]

_PREFIX = "/discussion"

def create_app(*args, **kwargs):
    app = _create_app(*args, **kwargs)

    class StripPrefix(BaseHTTPMiddleware):
        async def dispatch(self, request: Request, call_next):
            scope = request.scope
            path = scope.get("path", "")
            if path.startswith(_PREFIX):
                scope["path"] = path[len(_PREFIX):] or "/"
                raw = scope.get("raw_path", b"")
                scope["raw_path"] = raw[len(_PREFIX.encode()):] or b"/"
            return await call_next(request)

    app.add_middleware(StripPrefix)
    return app
