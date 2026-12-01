"""The ordinary exam is the default; Khokha is a separate server-owned entitlement."""
from datetime import timedelta

from app.models.user import User
from app.services.billing_service import utcnow
from app.tests.test_billing import env, make_user  # noqa: F401


def create(client, headers, **extra):
    return client.post(
        "/api/v1/questions/",
        headers=headers,
        json={"text": "Explain photosynthesis", "model_answer": "Plants convert light", "duration_minutes": 1, **extra},
    )


def test_standard_exam_needs_no_addon_and_public_mode_is_plain(env):
    client, Session = env
    _, headers = make_user(Session, "standard-addon@dummy.test")
    created = create(client, headers)
    assert created.status_code == 200
    assert created.json()["khokha_enabled"] is False
    token = created.json()["group_token"]
    public = client.get(f"/api/v1/questions/by-group/{token}", headers=headers)
    assert public.status_code == 200
    assert public.json()[0]["khokha_enabled"] is False
    assert create(client, headers, group_token=token, khokha_enabled=True).json()["khokha_enabled"] is False


def test_new_khokha_exam_requires_current_monthly_entitlement(env):
    client, Session = env
    uid, headers = make_user(
        Session, "paid-addon@dummy.test", plan_tier="pro",
        plan_expires_at=utcnow() + timedelta(days=30),
    )
    denied = create(client, headers, khokha_enabled=True)
    assert denied.status_code == 402
    assert client.get("/api/v1/billing/status", headers=headers).json()["khokha_addon"]["active"] is False

    with Session() as db:
        account = db.get(User, uid)
        account.khokha_expires_at = utcnow() + timedelta(days=30)
        db.commit()

    status = client.get("/api/v1/billing/status", headers=headers).json()
    assert status["khokha_addon"]["active"] is True
    assert status["khokha_addon"]["checkout_available"] is False
    assert status["khokha_addon"]["proposed_monthly_price_egp"] == 40
    created = create(client, headers, khokha_enabled=True)
    assert created.status_code == 200
    assert created.json()["khokha_enabled"] is True
    token = created.json()["group_token"]
    assert create(client, headers, group_token=token, khokha_enabled=False).json()["khokha_enabled"] is True
    _, first_student = make_user(Session, "first-addon-student@dummy.test", role="student")
    admitted = client.get(f"/api/v1/exams/access-check/{token}", headers=first_student)
    assert admitted.status_code == 200

    with Session() as db:
        db.get(User, uid).khokha_expires_at = utcnow() - timedelta(seconds=1)
        db.commit()
    assert create(client, headers, khokha_enabled=True).status_code == 402
    # A sitting already admitted under the active add-on keeps its server deadline.
    assert client.get(f"/api/v1/exams/access-check/{token}", headers=first_student).status_code == 200
    _, second_student = make_user(Session, "second-addon-student@dummy.test", role="student")
    assert client.get(f"/api/v1/exams/access-check/{token}", headers=second_student).status_code == 402
