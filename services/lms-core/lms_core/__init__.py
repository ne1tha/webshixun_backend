"""LMS Core service package."""

from .main import create_app, load_observability_config

__all__ = ["create_app", "load_observability_config"]
