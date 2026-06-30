from .admin_mgmt import admin_mgmt_router
from .analytics import analytics_router, internal_router, review_router
from .auth import auth_router
from .courses import batch_import_router, course_router
from .debug import debug_router
from .exam import exam_router
from .grade import grade_router
from .health import health_router
from .profile import profile_router
from .tasks import task_router, video_router

__all__ = [
    "admin_mgmt_router",
    "analytics_router",
    "auth_router",
    "batch_import_router",
    "course_router",
    "debug_router",
    "exam_router",
    "grade_router",
    "health_router",
    "internal_router",
    "profile_router",
    "review_router",
    "task_router",
    "video_router",
]
