"""Dummy-account regression checks; SQLite does not validate PostgreSQL row locks."""
from datetime import timedelta

import pytest
from fastapi import HTTPException

from app.api.endpoints.billing import (
    TeamInvitationDecision, decide_team_invitation, remove_team_member,
)
from app.models.team_invitation import TeamInvitation
from app.models.user import User
from app.services.billing_service import utcnow
from app.tests.test_billing import env, make_user, get_user  # noqa: F401


def seed(Session):
    old, _ = make_user(Session, "team-old@example.test", plan_tier="campus")
    new, _ = make_user(Session, "team-new@example.test", plan_tier="campus")
    member, _ = make_user(Session, "team-member@example.test", owner_id=old)
    with Session() as db:
        invitation = TeamInvitation(owner_id=new, invitee_id=member,
                                    expires_at=utcnow() + timedelta(days=1))
        db.add(invitation)
        db.commit()
        invitation_id = invitation.id
    return old, new, member, invitation_id


def remove(Session, actor_id, member_id):
    with Session() as db:
        return remove_team_member(member_id, db=db, current_user=db.get(User, actor_id))


def decide(Session, member_id, invitation_id, accept=True):
    with Session() as db:
        return decide_team_invitation(
            invitation_id, TeamInvitationDecision(accept=accept),
            db=db, current_user=db.get(User, member_id),
        )


@pytest.mark.parametrize("self_leave", [False, True])
def test_removal_or_self_leave_allows_later_invitation(env, self_leave):
    _, Session = env
    old, new, member, invitation = seed(Session)
    assert remove(Session, member if self_leave else old, member) == {"ok": True}
    assert get_user(Session, member).owner_id is None
    assert decide(Session, member, invitation) == {"ok": True}
    assert get_user(Session, member).owner_id == new
    with Session() as db:
        assert db.get(TeamInvitation, invitation).status == "accepted"


def test_stale_former_owner_cannot_remove_new_membership(env):
    _, Session = env
    old, new, member, invitation = seed(Session)
    with Session() as stale:
        actor = stale.get(User, old)
        cached_member = stale.get(User, member)
        assert cached_member.owner_id == old
        remove(Session, member, member)
        decide(Session, member, invitation)
        # Keep a strong reference: the ORM identity map still contains the old team.
        assert cached_member.owner_id == old
        with pytest.raises(HTTPException) as error:
            remove_team_member(member, db=stale, current_user=actor)
        assert error.value.status_code == 404
        stale.rollback()
    assert get_user(Session, member).owner_id == new
    with Session() as db:
        assert db.get(TeamInvitation, invitation).status == "accepted"


def test_current_owner_can_remove_even_when_session_cached_previous_team(env):
    _, Session = env
    _, new, member, invitation = seed(Session)
    with Session() as stale:
        actor = stale.get(User, new)
        cached_member = stale.get(User, member)
        remove(Session, member, member)
        decide(Session, member, invitation)
        assert cached_member.owner_id != new
        assert remove_team_member(member, db=stale, current_user=actor) == {"ok": True}
    assert get_user(Session, member).owner_id is None


def test_acceptance_while_member_still_linked_leaves_invitation_pending(env):
    _, Session = env
    old, _, member, invitation = seed(Session)
    with pytest.raises(HTTPException) as error:
        decide(Session, member, invitation)
    assert error.value.status_code == 409
    assert get_user(Session, member).owner_id == old
    with Session() as db:
        assert db.get(TeamInvitation, invitation).status == "pending"


def test_declining_invitation_preserves_existing_membership(env):
    _, Session = env
    old, _, member, invitation = seed(Session)
    assert decide(Session, member, invitation, accept=False) == {"ok": True}
    assert get_user(Session, member).owner_id == old
    with Session() as db:
        assert db.get(TeamInvitation, invitation).status == "declined"


def test_unrelated_owner_cannot_remove_and_repeated_leave_is_rejected(env):
    _, Session = env
    old, new, member, _ = seed(Session)
    with pytest.raises(HTTPException) as error:
        remove(Session, new, member)
    assert error.value.status_code == 404
    assert get_user(Session, member).owner_id == old
    remove(Session, member, member)
    with pytest.raises(HTTPException) as error:
        remove(Session, member, member)
    assert error.value.status_code == 404
    assert get_user(Session, member).owner_id is None
