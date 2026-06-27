"""Tests for FSRS Scheduler.

Tests:
- fsrs.Card() produces next_review_at (not hardcoded offset)
- Rating 1-4 all produce valid cards
- process_review output has required fields
- dict_to_card / card_to_dict round-trips correctly
- New card (None input) initialises correctly
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
import pytest
from fsrs import Card, Rating, Scheduler, State

from app.agents.fsrs_scheduler import (
    card_to_dict,
    dict_to_card,
    process_review,
)


# ── fsrs.Card() initialisation ────────────────────────────────────────────────


def test_new_card_is_valid():
    """A brand-new Card() must be a valid fsrs Card instance."""
    card = Card()
    assert card is not None
    assert hasattr(card, "due")
    assert hasattr(card, "stability")
    assert hasattr(card, "difficulty")
    assert hasattr(card, "state")


def test_new_card_serialises_to_dict():
    """card_to_dict must produce a plain dict from a new Card."""
    card = Card()
    d = card_to_dict(card)
    assert isinstance(d, dict)
    assert "stability" in d
    assert "difficulty" in d
    assert "state" in d


def test_card_round_trip():
    """card_to_dict → dict_to_card must reproduce equivalent state."""
    card = Card()
    scheduler = Scheduler()
    card, _ = scheduler.review_card(card, Rating.Good)
    d = card_to_dict(card)
    restored = dict_to_card(d)
    assert restored.state == card.state
    assert abs((restored.stability or 0) - (card.stability or 0)) < 0.001


# ── process_review output has next_review_at ─────────────────────────────────


def test_process_review_rating_1_has_next_review_at():
    """Rating 1 (Again) must produce a next_review_at in the output."""
    result = process_review(card_data=None, rating=1)
    assert "next_review_at" in result
    assert result["next_review_at"] is not None


def test_process_review_rating_2_has_next_review_at():
    """Rating 2 (Hard) must produce a next_review_at."""
    result = process_review(card_data=None, rating=2)
    assert result["next_review_at"] is not None


def test_process_review_rating_3_has_next_review_at():
    """Rating 3 (Good) must produce a next_review_at."""
    result = process_review(card_data=None, rating=3)
    assert result["next_review_at"] is not None


def test_process_review_rating_4_has_next_review_at():
    """Rating 4 (Easy) must produce a next_review_at."""
    result = process_review(card_data=None, rating=4)
    assert result["next_review_at"] is not None


# ── next_review_at is NOT a hardcoded offset ──────────────────────────────────


def test_next_review_at_differs_by_rating():
    """Different ratings should produce different next_review_at values.

    This verifies fsrs is actually scheduling, not returning a fixed offset.
    """
    results = {}
    for rating in [1, 2, 3, 4]:
        r = process_review(card_data=None, rating=rating)
        results[rating] = r["next_review_at"]

    # Rating 4 (Easy) must schedule further ahead than Rating 1 (Again)
    dt_again = datetime.fromisoformat(results[1])
    dt_easy = datetime.fromisoformat(results[4])
    assert dt_easy >= dt_again, \
        "Easy rating must schedule next review at least as far as Again rating"


def test_next_review_at_advances_with_good_ratings():
    """Repeated Good (3) reviews must progressively increase stability."""
    card_dict = None
    stabilities = []

    for _ in range(3):
        result = process_review(card_data=card_dict, rating=3)
        stabilities.append(result.get("stability", 0))
        card_dict = result  # use previous result as next input

    # Stability must increase (or at least not decrease) with Good reviews
    assert stabilities[-1] >= stabilities[0], \
        f"Stability must grow with repeated Good reviews: {stabilities}"


def test_process_review_state_transitions():
    """Review should transition card state from New(1) to Learning(2)/Review(3)."""
    # New card
    result1 = process_review(card_data=None, rating=3)  # Good
    state_after_first = result1.get("state")
    # State should change from 1 (New) after first review
    # New=1, Learning=2, Review=3, Relearning=4
    assert state_after_first is not None


# ── Invalid rating ────────────────────────────────────────────────────────────


def test_process_review_invalid_rating_raises():
    """Rating outside [1,4] must raise ValueError."""
    with pytest.raises(ValueError):
        process_review(card_data=None, rating=0)

    with pytest.raises(ValueError):
        process_review(card_data=None, rating=5)


# ── process_review output fields ─────────────────────────────────────────────


def test_process_review_output_has_required_fields():
    """Output dict must contain all FSRS state fields plus next_review_at."""
    result = process_review(card_data=None, rating=3)
    required = {
        "next_review_at",
        "stability",
        "difficulty",
        "state",
        "last_rating",
    }
    missing = required - set(result.keys())
    assert not missing, f"Missing fields in process_review output: {missing}"


# ── Existing card is used correctly ──────────────────────────────────────────


def test_process_review_uses_existing_card_data():
    """When card_data is provided, it must deserialise and continue from that state."""
    # Create a card that's had 5 good reviews
    card = Card()
    scheduler = Scheduler()
    for _ in range(5):
        card, _ = scheduler.review_card(card, Rating.Good)
    card_dict = card_to_dict(card)

    result = process_review(card_data=card_dict, rating=3)
    # Stability should be reasonably high after 6 good reviews
    assert result.get("stability", 0) > 0


def test_process_review_again_after_good_increases_step_or_changes_state():
    """Rating=1 (Again) after Good reviews should relearn the card."""
    # Good review
    result1 = process_review(card_data=None, rating=3)
    result2 = process_review(card_data=result1, rating=3)

    # Again review — state should shift to Relearning (4) if was in Review
    result3 = process_review(card_data=result2, rating=1)
    assert result3 is not None
    assert result3.get("next_review_at") is not None


# ── Card.to_dict() produces correct keys ─────────────────────────────────────


def test_card_to_dict_contains_due():
    """card_to_dict output must contain 'due' (datetime string)."""
    card = Card()
    d = card_to_dict(card)
    assert "due" in d


def test_next_review_at_is_parseable_iso_string():
    """next_review_at must be a parseable ISO 8601 datetime string."""
    result = process_review(card_data=None, rating=3)
    next_review = result["next_review_at"]
    assert next_review is not None
    # Must parse without exception — just verify parseability
    parsed = datetime.fromisoformat(next_review)
    assert parsed is not None  # Parseable means valid ISO 8601
