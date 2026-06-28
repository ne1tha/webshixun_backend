from .annotations import router as annotations_router
from .discussion import router as discussion_router
from .forums import router as forums_router
from .health import health_router
from .internal import router as internal_router
from .moderation import router as moderation_router
from .peer_reviews import router as peer_reviews_router
from .quality import router as quality_router
from .resources import router as resources_router
from .review import router as review_router
from .rubric_reviews import router as rubric_reviews_router
from .social import router as social_router

__all__ = [
    "annotations_router",
    "discussion_router",
    "forums_router",
    "health_router",
    "internal_router",
    "moderation_router",
    "peer_reviews_router",
    "quality_router",
    "resources_router",
    "review_router",
    "rubric_reviews_router",
    "social_router",
]
