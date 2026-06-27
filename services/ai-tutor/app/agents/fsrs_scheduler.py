"""FSRS Scheduler — fsrs.Card() per KC, Celery beat daily push, DB sync.

Uses the `fsrs` package (v6.x) API:
  - Card.to_dict() / Card.from_dict() for serialisation
  - Card.state (State enum: New=1, Learning=2, Review=3, Relearning=4)
  - Card.step (int, step within learning/relearning sequence)
  - No .reps/.lapses — use .state and review logs instead
"""
from __future__ import annotations

import asyncio
import json
import logging
import uuid
from datetime import datetime, timezone
from typing import Any

from fsrs import Card, Rating, Scheduler, State
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine, async_sessionmaker

from app.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

# ── fsrs setup ────────────────────────────────────────────────────────────────

_scheduler = Scheduler()

RATING_MAP: dict[int, Rating] = {
    1: Rating.Again,
    2: Rating.Hard,
    3: Rating.Good,
    4: Rating.Easy,
}

# ── DB engine ─────────────────────────────────────────────────────────────────

_engine = None
_session_factory: async_sessionmaker | None = None
_celery_app = None


def _get_engine():
    global _engine, _session_factory
    if _engine is None:
        _engine = create_async_engine(settings.database_url, pool_pre_ping=True)
        _session_factory = async_sessionmaker(_engine, expire_on_commit=False)
    return _engine, _session_factory


# ── Card serialisation ────────────────────────────────────────────────────────


def card_to_dict(card: Card) -> dict[str, Any]:
    """Serialise an fsrs Card to a plain dict for JSONB storage."""
    d = card.to_dict()
    # Ensure next_review_at is also directly accessible
    d["next_review_at"] = d.get("due")
    return d


def dict_to_card(data: dict[str, Any]) -> Card:
    """Deserialise a plain dict (from JSONB) back to an fsrs Card."""
    # Remove non-standard keys before passing to from_dict
    clean = {
        k: v for k, v in data.items()
        if k in {"card_id", "state", "step", "stability", "difficulty", "due", "last_review"}
    }
    return Card.from_dict(clean)


# ── Core review processing ────────────────────────────────────────────────────


def process_review(card_data: dict[str, Any] | None, rating: int) -> dict[str, Any]:
    """Apply a review result to a card and return updated card dict.

    Args:
        card_data: Existing card JSONB dict (None for brand-new card).
        rating: 1=Again, 2=Hard, 3=Good, 4=Easy

    Returns:
        Updated card dict with next_review_at set.
    """
    if rating not in RATING_MAP:
        raise ValueError(f"rating must be 1-4, got {rating}")

    card = dict_to_card(card_data) if card_data else Card()
    fs_rating = RATING_MAP[rating]

    updated_card, review_log = _scheduler.review_card(card, fs_rating)

    result = updated_card.to_dict()
    due_val = result.get("due")
    result["next_review_at"] = due_val
    result["last_rating"] = rating
    result["review_log"] = {
        "rating": review_log.rating.value,
        "review_datetime": review_log.review_datetime.isoformat() if review_log.review_datetime else None,
    }
    return result


# ── DB helpers ────────────────────────────────────────────────────────────────


async def get_due_cards(student_id: str) -> list[dict[str, Any]]:
    """Return all due KC cards for a student from learner_state."""
    _, sf = _get_engine()
    now = datetime.now(timezone.utc).isoformat()
    async with sf() as db:
        result = await db.execute(
            text(
                """
                SELECT ls.kc_id,
                       kc.name AS kc_name,
                       ls.mastery_prob,
                       ls.next_review_at,
                       ls.stability,
                       ls.difficulty,
                       ls.reps,
                       ls.lapses,
                       ls.fsrs_cards
                FROM learner_state ls
                JOIN knowledge_concept kc ON kc.id = ls.kc_id
                WHERE ls.student_id = :sid
                  AND ls.next_review_at IS NOT NULL
                  AND ls.next_review_at <= :now
                ORDER BY ls.next_review_at ASC
                """
            ),
            {"sid": student_id, "now": now},
        )
        rows = result.fetchall()

    due = []
    for row in rows:
        due.append(
            {
                "kc_id": str(row.kc_id),
                "kc_name": row.kc_name,
                "mastery_prob": float(row.mastery_prob) if row.mastery_prob else 0.0,
                "next_review_at": row.next_review_at.isoformat() if row.next_review_at else None,
                "stability": float(row.stability) if row.stability else None,
                "difficulty": float(row.difficulty) if row.difficulty else None,
                "reps": row.reps or 0,
                "lapses": row.lapses or 0,
                "fsrs_cards": row.fsrs_cards or {},
            }
        )
    return due


async def save_review_result(
    db: AsyncSession,
    student_id: str,
    kc_id: str,
    rating: int,
) -> dict[str, Any]:
    """Process a review and persist updated FSRS state to learner_state.

    Must be called within an active transaction (db.begin()).
    """
    # Load existing card data
    result = await db.execute(
        text(
            "SELECT fsrs_cards FROM learner_state "
            "WHERE student_id = :sid AND kc_id = :kc_id FOR UPDATE"
        ),
        {"sid": student_id, "kc_id": kc_id},
    )
    row = result.fetchone()
    existing_fsrs = row.fsrs_cards if row else None

    # Compute new card state
    updated = process_review(existing_fsrs, rating)
    next_review = updated.get("next_review_at")

    # Upsert learner_state
    await db.execute(
        text(
            """
            INSERT INTO learner_state (id, student_id, kc_id, mastery_prob,
                misconceptions, last_review_at, next_review_at,
                stability, difficulty, reps, lapses, elapse_days, fsrs_cards)
            VALUES (
                :id, :sid, :kc_id, 0,
                '[]', :now, :next_review,
                :stability, :difficulty, 1, :initial_lapses, 0, :fsrs_cards
            )
            ON CONFLICT (student_id, kc_id) DO UPDATE SET
                last_review_at = EXCLUDED.last_review_at,
                next_review_at = EXCLUDED.next_review_at,
                stability = EXCLUDED.stability,
                difficulty = EXCLUDED.difficulty,
                fsrs_cards = EXCLUDED.fsrs_cards,
                reps = learner_state.reps + 1,
                lapses = CASE WHEN :rating = 1 THEN learner_state.lapses + 1 ELSE learner_state.lapses END
            """
        ),
        {
            "id": str(uuid.uuid4()),
            "sid": student_id,
            "kc_id": kc_id,
            "now": datetime.now(timezone.utc).isoformat(),
            "next_review": next_review,
            "stability": updated.get("stability"),
            "difficulty": updated.get("difficulty"),
            "initial_lapses": 1 if rating == 1 else 0,
            "rating": rating,
            "fsrs_cards": json.dumps(updated),
        },
    )
    await db.flush()
    return updated


# ── Celery beat task ──────────────────────────────────────────────────────────


def _get_celery_app():
    global _celery_app
    if _celery_app is not None:
        return _celery_app
    from celery import Celery
    from celery.schedules import crontab
    _celery_app = Celery(
        "fsrs_scheduler",
        broker=settings.celery_broker_url,
        backend=settings.celery_result_backend,
    )
    _celery_app.conf.beat_schedule = {
        "daily-review-reminder": {
            "task": "app.agents.fsrs_scheduler.send_daily_review_reminders",
            "schedule": crontab(hour=8, minute=0),  # 08:00 daily
        },
    }
    return _celery_app


@_get_celery_app().task(name="app.agents.fsrs_scheduler.send_daily_review_reminders")
def send_daily_review_reminders() -> dict[str, Any]:
    """Celery beat task: find all students with due cards and queue reminders.

    Registered as a task via _get_celery_app() at worker startup.
    """
    async def _run() -> dict[str, Any]:
        _, sf = _get_engine()
        async with sf() as db:
            result = await db.execute(
                text(
                    """
                    SELECT DISTINCT student_id
                    FROM learner_state
                    WHERE next_review_at IS NOT NULL
                      AND next_review_at <= :now
                    """
                ),
                {"now": datetime.now(timezone.utc).isoformat()},
            )
            student_ids = [str(row.student_id) for row in result.fetchall()]

        notifications = []
        for sid in student_ids:
            cards = await get_due_cards(sid)
            if cards:
                notifications.append(
                    {"student_id": sid, "due_count": len(cards)}
                )
                logger.info(
                    "Review reminder queued: student=%s due_cards=%d", sid, len(cards)
                )

        return {
            "status": "ok",
            "reminded_students": len(notifications),
            "details": notifications,
        }

    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(_run())
    finally:
        loop.close()
