from .annotations import router as annotations_router
from .forums import router as forums_router
from .health import health_router
from .peer_reviews import router as peer_reviews_router, rubric_reviews_router

__all__ = ["annotations_router", "forums_router", "health_router", "peer_reviews_router", "rubric_reviews_router"]
