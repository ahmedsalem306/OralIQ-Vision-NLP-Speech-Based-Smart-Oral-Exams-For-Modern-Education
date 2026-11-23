import pytest

from app.services.khokha_dialogue import intent


@pytest.mark.parametrize("text", [
    "ماشي انا عاوز اكمل السؤال",
    "حاضر عاوز اكمل السؤال",
    "مغشيتش عاوز اكمل السؤال",
    "والله مغشتش عاوز اكمل السؤال",
    "خوخة ماشي أنا عايز أكمل السؤال",
    "ممكن أكمل إجابتي",
])
def test_combined_resume_requests(text):
    assert intent(text) == "resume"


def test_responses_and_normal_answers_are_not_accidental_resume_commands():
    assert intent("والله مغشتش") == "denial"
    assert intent("حاضر") == "ack"
    assert intent("الطالب عاوز يكمل تعليمه") == "answer"
    assert intent("حاضر عاوز اكمل السؤال", require_name=True) == "answer"
    assert intent("خوخة حاضر عاوز اكمل السؤال", require_name=True) == "resume"
