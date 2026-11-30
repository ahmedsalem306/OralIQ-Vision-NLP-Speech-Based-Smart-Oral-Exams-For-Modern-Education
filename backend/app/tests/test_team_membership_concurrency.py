"""Opt-in PostgreSQL lock regressions using disposable dummy accounts only.

Requires ORALIQ_ISOLATED_TEAM_TESTS=1 and CI=true, with an empty
oraliq_team_test database owned by oraliq_ci on loopback port 5432.
No DATABASE_URL is used.
Run this file serially, without pytest-xdist. The fixture refuses existing user
relations and removes only the three tables it creates. No app startup runs.

These are real transaction/row-lock tests. For team membership, a
before_commit event holds the first endpoint before SQLAlchemy flushes its
changes, so an incidental UPDATE lock cannot disguise a missing FOR UPDATE.
The account-recovery cases reuse this isolated fixture to test both sides of
the password-login/recovery ordering. PostgreSQL lock evidence, not a mere
wall-clock delay, establishes whether the intended query waited.
"""
import os
import threading
import time
from datetime import timedelta

import pytest
from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import URL
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool


if os.environ.get("ORALIQ_ISOLATED_TEAM_TESTS") != "1" or os.environ.get("CI") != "true":
    pytest.skip("Requires the explicitly provisioned isolated PostgreSQL database",
                allow_module_level=True)

from fastapi import HTTPException
from app.api.endpoints.billing import (
    TeamInvitationDecision, decide_team_invitation, remove_team_member,
)
from app.core.database import Base
from app.models.billing_cancellation import BillingCancellationRequest
from app.models.team_invitation import TeamInvitation
from app.models.user import User
from app.services.billing_service import utcnow


WAIT_SECONDS = 10
BLOCK_SECONDS = 5
TABLES = [User.__table__, TeamInvitation.__table__, BillingCancellationRequest.__table__]


class Worker:
    """Each worker owns and closes its own actual database session."""

    def __init__(self, Session, action):
        self.ready = threading.Event()
        self.done = threading.Event()
        self.pid = None
        self.current_statement = None
        self.value = None
        self.error = None

        def run():
            try:
                with Session() as db:
                    # pg_stat_activity.query may truncate wide ORM SELECTs at
                    # track_activity_query_size; retain the complete SQL here.
                    def capture_statement(conn, cursor, statement, parameters, context, executemany):
                        self.current_statement = statement

                    event.listen(db.connection(), "before_cursor_execute", capture_statement)
                    self.pid = db.execute(text("SELECT pg_backend_pid()")).scalar_one()
                    self.ready.set()
                    self.value = action(db)
            except BaseException as exc:
                self.error = exc
            finally:
                self.done.set()

        self.thread = threading.Thread(target=run, daemon=True)
        self.thread.start()

    def result(self):
        assert self.done.wait(WAIT_SECONDS), "Database worker exceeded its deadline"
        self.thread.join(timeout=1)
        assert not self.thread.is_alive(), "Database worker failed to stop"
        if self.error is not None:
            raise self.error
        return self.value


class Harness:
    def __init__(self, engine):
        self.engine = engine
        self.Session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=True)
        self.workers = []
        self.releases = []

    def start(self, action):
        worker = Worker(self.Session, action)
        self.workers.append(worker)
        assert worker.ready.wait(WAIT_SECONDS), "Worker did not establish a connection"
        return worker

    def gate(self):
        entered, release = threading.Event(), threading.Event()
        self.releases.append(release)
        return entered, release

    def hold_commit(self, db, gate, member_id, expected_owner, invitation_id=None):
        def pause(session):
            # Catch an unexpected earlier service commit instead of testing the
            # wrong transaction. Seeded owners need no subscription rollover.
            assert session.get(User, member_id).owner_id == expected_owner
            if invitation_id is not None:
                assert session.get(TeamInvitation, invitation_id).status == "accepted"
            gate[0].set()
            assert gate[1].wait(WAIT_SECONDS), "Commit barrier exceeded its deadline"

        event.listen(db, "before_commit", pause, once=True)

    def assert_blocked_select(self, waiting, holding):
        deadline = time.monotonic() + BLOCK_SECONDS
        last_state = None
        # AUTOCOMMIT gives each observation fresh pg_stat_activity information.
        with self.engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            while time.monotonic() < deadline:
                if waiting.done.is_set():
                    raise AssertionError("Endpoint completed without waiting for the row lock") from waiting.error
                row = conn.execute(text(
                    "SELECT state, wait_event_type, query, pg_blocking_pids(pid) AS blockers "
                    "FROM pg_stat_activity WHERE pid = :pid"
                ), {"pid": waiting.pid}).mappings().one_or_none()
                if row is not None:
                    last_state = (row["state"], row["wait_event_type"], row["blockers"])
                    if row["wait_event_type"] == "Lock" and holding.pid in row["blockers"]:
                        query = row["query"].strip().upper()
                        full_query = (waiting.current_statement or "").strip().upper()
                        assert row["state"] == "active"
                        assert query.startswith("SELECT USERS.ID")
                        assert full_query.startswith(query) and "FOR UPDATE" in full_query, (
                            "Expected the membership SELECT to block, not a later UPDATE"
                        )
                        return
                # Polling cadence only: success requires PostgreSQL lock evidence.
                waiting.done.wait(0.02)
        pytest.fail(f"Did not observe the expected blocking transaction: {last_state!r}")

    def close(self):
        for release in self.releases:
            release.set()
        for worker in self.workers:
            worker.thread.join(timeout=15)
        assert all(not w.thread.is_alive() for w in self.workers), (
            "A bounded worker failed to finish; leaving test tables for inspection"
        )


@pytest.fixture
def pg_team():
    # Fixed dummy CI database; no arbitrary connection string or credentials.
    assert os.environ.get("ORALIQ_ISOLATED_TEAM_TESTS") == "1"
    engine = create_engine(
        URL.create("postgresql+psycopg2", username="oraliq_ci", password="local-ci-test-only",
                   host="127.0.0.1", port=5432, database="oraliq_team_test"),
        poolclass=NullPool,
        isolation_level="READ COMMITTED",
        connect_args={
            "connect_timeout": 3,
            "application_name": "oraliq_isolated_team_concurrency",
            "options": "-c search_path=public -c lock_timeout=10000 "
                       "-c statement_timeout=15000 -c idle_in_transaction_session_timeout=20000",
        },
    )
    created = False
    harness = Harness(engine)
    try:
        with engine.begin() as conn:
            assert conn.execute(text("SELECT current_database()")).scalar_one() == "oraliq_team_test"
            # The client connects through loopback; GitHub's Docker service
            # reports its bridge address as the server address.
            # Refuse tables, views, foreign tables, and sequences in any user
            # schema, not merely matching table names in public.
            existing = conn.execute(text(
                "SELECT n.nspname, c.relname FROM pg_class c "
                "JOIN pg_namespace n ON n.oid = c.relnamespace "
                "WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema' "
                "AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')"
            )).all()
            assert not existing, "Refusing a PostgreSQL database with existing user relations"
            Base.metadata.create_all(conn, tables=TABLES, checkfirst=False)
        created = True
        yield harness
    finally:
        try:
            harness.close()
            if created:
                with engine.begin() as conn:
                    Base.metadata.drop_all(conn, tables=TABLES, checkfirst=False)
        finally:
            engine.dispose()


def seed(harness):
    now = utcnow()
    with harness.Session() as db:
        old, new = [User(
            email=f"team-{name}@example.test", full_name=f"Dummy {name}",
            hashed_password="unused", role="lecturer", is_active=True,
            plan_tier="campus", plan_started_at=now, cycle_started_at=now,
            plan_expires_at=now + timedelta(days=30),
        ) for name in ("old", "new")]
        db.add_all([old, new])
        db.flush()
        member = User(email="team-member@example.test", full_name="Dummy member",
                      hashed_password="unused", role="lecturer", is_active=True,
                      owner_id=old.id)
        db.add(member)
        db.flush()
        invitation = TeamInvitation(owner_id=new.id, invitee_id=member.id,
                                    expires_at=now + timedelta(days=1))
        db.add(invitation)
        db.flush()
        ids = old.id, new.id, member.id, invitation.id
        db.commit()
        return ids


def accept(db, member_id, invitation_id):
    return decide_team_invitation(
        invitation_id, TeamInvitationDecision(accept=True),
        db=db, current_user=db.get(User, member_id),
    )


def assert_accepted(harness, member_id, new_owner_id, invitation_id):
    with harness.Session() as db:
        assert db.get(User, member_id).owner_id == new_owner_id
        assert db.get(TeamInvitation, invitation_id).status == "accepted"


@pytest.mark.parametrize("self_leave", [False, True], ids=["owner-removal", "self-leave"])
def test_removal_holds_member_lock_until_acceptance_can_proceed(pg_team, self_leave):
    old, new, member, invitation = seed(pg_team)
    commit_gate = pg_team.gate()

    def remove_first(db):
        pg_team.hold_commit(db, commit_gate, member, None)
        return remove_team_member(member, db=db,
                                  current_user=db.get(User, member if self_leave else old))

    removal = pg_team.start(remove_first)
    try:
        assert commit_gate[0].wait(WAIT_SECONDS), "Removal did not reach its commit barrier"
        acceptance = pg_team.start(lambda db: accept(db, member, invitation))
        pg_team.assert_blocked_select(acceptance, removal)
    finally:
        commit_gate[1].set()
    assert removal.result() == {"ok": True}
    assert acceptance.result() == {"ok": True}
    assert_accepted(pg_team, member, new, invitation)


def test_acceptance_lock_prevents_stale_former_owner_from_removing_new_team(pg_team):
    old, new, member, invitation = seed(pg_team)
    stale_gate = pg_team.gate()
    commit_gate = pg_team.gate()

    def stale_removal(db):
        actor = db.get(User, old)
        cached_member = db.get(User, member)
        assert cached_member.owner_id == old
        stale_gate[0].set()
        assert stale_gate[1].wait(WAIT_SECONDS), "Stale-session barrier exceeded its deadline"
        # The strong reference preserves the identity-map entry until the call.
        assert cached_member.owner_id == old
        return remove_team_member(member, db=db, current_user=actor)

    removal = pg_team.start(stale_removal)
    try:
        assert stale_gate[0].wait(WAIT_SECONDS), "Former owner's session was not cached"
        with pg_team.Session() as db:
            assert remove_team_member(member, db=db, current_user=db.get(User, member)) == {"ok": True}

        def accept_first(db):
            pg_team.hold_commit(db, commit_gate, member, new, invitation)
            return accept(db, member, invitation)

        acceptance = pg_team.start(accept_first)
        assert commit_gate[0].wait(WAIT_SECONDS), "Acceptance did not reach its commit barrier"
        stale_gate[1].set()
        pg_team.assert_blocked_select(removal, acceptance)
    finally:
        stale_gate[1].set()
        commit_gate[1].set()
    assert acceptance.result() == {"ok": True}
    with pytest.raises(HTTPException) as error:
        removal.result()
    assert error.value.status_code == 404
    assert_accepted(pg_team, member, new, invitation)


def test_password_upgrade_cannot_restore_password_after_mailbox_recovery(pg_team, monkeypatch):
    """Reuse the isolated PostgreSQL fixture to check the account row lock."""
    from types import SimpleNamespace
    import jwt
    from passlib.hash import pbkdf2_sha256
    from sqlalchemy import update

    from app.api.deps import get_current_user
    from app.api.endpoints.auth import _password_session
    from app.core import security
    from app.core.config import settings

    old_password = "dummy-prior-password"
    recovered_password = "dummy-recovered-password"
    old_hash = pbkdf2_sha256.using(rounds=29_000).hash(old_password)
    recovered_hash = security.get_password_hash(recovered_password)
    with pg_team.Session() as db:
        user = User(email="dummy-recovery@example.test", full_name="Dummy recovery",
                    hashed_password=old_hash, role="student", is_active=True,
                    email_verified=True, token_version=0)
        db.add(user)
        db.commit()
        user_id = user.id

    verified, proceed = pg_team.gate()
    original_verify = security.verify_password

    def pause_after_verification(password, stored_hash):
        matches = original_verify(password, stored_hash)
        if password == old_password and matches:
            verified.set()
            assert proceed.wait(WAIT_SECONDS), "Password-verification barrier expired"
        return matches

    monkeypatch.setattr(security, "verify_password", pause_after_verification)

    def login(db):
        form = SimpleNamespace(username="dummy-recovery@example.test", password=old_password)
        return _password_session(db, form, SimpleNamespace(rejected=False))

    def recover(db):
        db.execute(update(User).where(User.id == user_id).values(
            hashed_password=recovered_hash, token_version=1, email_verified=True))
        db.commit()

    old_login = pg_team.start(login)
    try:
        assert verified.wait(WAIT_SECONDS), "Old password was not verified"
        recovery = pg_team.start(recover)
        deadline = time.monotonic() + BLOCK_SECONDS
        with pg_team.engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            while time.monotonic() < deadline:
                if recovery.done.is_set():
                    raise AssertionError("Recovery completed before the login released its row lock") from recovery.error
                row = conn.execute(text(
                    "SELECT state, wait_event_type, query, pg_blocking_pids(pid) AS blockers "
                    "FROM pg_stat_activity WHERE pid = :pid"
                ), {"pid": recovery.pid}).mappings().one_or_none()
                if row and row["wait_event_type"] == "Lock" and old_login.pid in row["blockers"]:
                    assert row["state"] == "active"
                    assert row["query"].strip().upper().startswith("UPDATE USERS SET")
                    break
                recovery.done.wait(0.02)
            else:
                pytest.fail("Recovery was not observed waiting on the login row lock")
    finally:
        proceed.set()

    token = old_login.result()["access_token"]
    recovery.result()
    claims = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    assert claims["tv"] == 0
    with pg_team.Session() as db:
        current = db.get(User, user_id)
        assert current.token_version == 1
        assert security.verify_password(recovered_password, current.hashed_password)
        assert not security.verify_password(old_password, current.hashed_password)
        with pytest.raises(HTTPException) as error:
            get_current_user(db=db, token=token)
        assert error.value.status_code == 401


def test_password_login_rechecks_recovered_password_after_lock_wait(pg_team):
    from types import SimpleNamespace
    from sqlalchemy import update

    from app.api.endpoints.auth import _password_session
    from app.core import security

    old_password = "dummy-old-password"
    recovered_password = "dummy-new-password"
    old_hash = security.get_password_hash(old_password)
    new_hash = security.get_password_hash(recovered_password)
    with pg_team.Session() as db:
        user = User(email="dummy-recovery-first@example.test", full_name="Dummy recovery",
                    hashed_password=old_hash, role="student", is_active=True,
                    email_verified=True, token_version=0)
        db.add(user)
        db.commit()
        user_id = user.id

    updated, proceed = pg_team.gate()

    def recover_first(db):
        db.execute(update(User).where(User.id == user_id).values(
            hashed_password=new_hash, token_version=1))
        updated.set()
        assert proceed.wait(WAIT_SECONDS), "Recovery barrier expired"
        db.commit()

    recovery = pg_team.start(recover_first)
    try:
        assert updated.wait(WAIT_SECONDS), "Recovery did not update the dummy account"

        def login(db):
            form = SimpleNamespace(username="dummy-recovery-first@example.test",
                                   password=old_password)
            return _password_session(db, form, SimpleNamespace(rejected=False))

        old_login = pg_team.start(login)
        pg_team.assert_blocked_select(old_login, recovery)
    finally:
        proceed.set()

    assert recovery.result() is None
    with pytest.raises(HTTPException) as error:
        old_login.result()
    assert error.value.status_code == 400
    with pg_team.Session() as db:
        current = db.get(User, user_id)
        assert current.token_version == 1
        assert security.verify_password(recovered_password, current.hashed_password)
