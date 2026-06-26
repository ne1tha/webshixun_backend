from .analytics import analytics_router, internal_router, review_router
from .auth import auth_router
from .courses import batch_import_router, course_router
from .debug import debug_router
from .grade import grade_router
from .health import health_router
from .tasks import task_router, video_router

__all__ = [
    "analytics_router",
    "auth_router",
    "batch_import_router",
    "course_router",
    "debug_router",
    "grade_router",
    "health_router",
    "internal_router",
    "review_router",
    "task_router",
    "video_router",
]
