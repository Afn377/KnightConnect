from threading import Barrier, Event, Thread
import unittest
from unittest.mock import patch

from django.db import connection, connections
from django.test import TransactionTestCase

from connections.models import ConnectionRequest
from connections.services import accept_request, send_request
from core.exceptions import Conflict
from core.testing import make_opportunity, make_user
from opportunities.models import Opportunity
from opportunities.services import close_opportunity as close_opportunity_service


@unittest.skipUnless(connection.vendor == "postgresql", "PostgreSQL row locks are required for this test")
class ConnectionRequestConcurrencyTests(TransactionTestCase):
    reset_sequences = True

    @patch("connections.services.send_connection_accepted_emails")
    def test_simultaneous_acceptances_never_exceed_team_capacity(self, _send_email):
        owner = make_user()
        opportunity = make_opportunity(owner=owner, team_capacity=2)
        requests = [
            ConnectionRequest.objects.create(
                opportunity=opportunity,
                kind=ConnectionRequest.Kind.JOIN,
                sender=make_user(),
                recipient=owner,
            )
            for _ in range(2)
        ]
        barrier = Barrier(len(requests))
        outcomes = []

        def accept(request_id):
            connections.close_all()
            try:
                connection_request = ConnectionRequest.objects.get(pk=request_id)
                barrier.wait(timeout=10)
                try:
                    accept_request(connection_request, actor=owner)
                except Conflict:
                    outcomes.append("conflict")
                else:
                    outcomes.append("accepted")
            except Exception as error:  # surfaced in the main test thread below
                outcomes.append(error)
            finally:
                connections.close_all()

        threads = [Thread(target=accept, args=(request.pk,)) for request in requests]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)

        self.assertFalse(any(thread.is_alive() for thread in threads), "Acceptance workers did not finish")
        self.assertEqual(outcomes.count("accepted"), 1, outcomes)
        self.assertEqual(outcomes.count("conflict"), 1, outcomes)

        opportunity.refresh_from_db()
        self.assertEqual(opportunity.confirmed_count, opportunity.team_capacity)
        self.assertEqual(opportunity.status, Opportunity.Status.CLOSED)
        self.assertEqual(
            ConnectionRequest.objects.filter(
                opportunity=opportunity, status=ConnectionRequest.Status.ACCEPTED
            ).count(),
            1,
        )

    def test_opposing_join_and_invite_race_cannot_create_two_pending_requests(self):
        owner = make_user()
        candidate = make_user()
        opportunity = make_opportunity(owner=owner)
        barrier = Barrier(2)
        outcomes = []

        attempts = [
            {
                "opportunity": opportunity,
                "sender": candidate,
                "recipient": owner,
                "kind": ConnectionRequest.Kind.JOIN,
            },
            {
                "opportunity": opportunity,
                "sender": owner,
                "recipient": candidate,
                "kind": ConnectionRequest.Kind.INVITE,
            },
        ]

        def send(arguments):
            connections.close_all()
            try:
                barrier.wait(timeout=10)
                try:
                    send_request(**arguments)
                except Conflict:
                    outcomes.append("conflict")
                else:
                    outcomes.append("created")
            except Exception as error:  # surfaced in the main test thread below
                outcomes.append(error)
            finally:
                connections.close_all()

        threads = [Thread(target=send, args=(attempt,)) for attempt in attempts]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)

        self.assertFalse(any(thread.is_alive() for thread in threads), "Request workers did not finish")
        self.assertEqual(outcomes.count("created"), 1, outcomes)
        self.assertEqual(outcomes.count("conflict"), 1, outcomes)
        self.assertEqual(
            ConnectionRequest.objects.filter(opportunity=opportunity, status=ConnectionRequest.Status.PENDING).count(),
            1,
        )

    @patch("connections.services.send_connection_accepted_emails")
    def test_send_racing_last_acceptance_is_rejected_after_opportunity_closes(self, _send_email):
        owner = make_user()
        opportunity = make_opportunity(owner=owner, team_capacity=2)
        pending = ConnectionRequest.objects.create(
            opportunity=opportunity,
            kind=ConnectionRequest.Kind.JOIN,
            sender=make_user(),
            recipient=owner,
        )
        incoming_candidate = make_user()
        send_started = Event()
        acceptance_holds_lock = Event()
        outcomes = []

        def close_after_send_starts(locked_opportunity, reason):
            acceptance_holds_lock.set()
            if not send_started.wait(timeout=10):
                raise AssertionError("Concurrent send did not start while acceptance held the opportunity lock")
            return close_opportunity_service(locked_opportunity, reason)

        def accept_last_spot():
            connections.close_all()
            try:
                accept_request(ConnectionRequest.objects.get(pk=pending.pk), actor=owner)
                outcomes.append("accepted")
            except Exception as error:
                outcomes.append(error)
            finally:
                connections.close_all()

        def send_after_lock_is_held():
            connections.close_all()
            try:
                if not acceptance_holds_lock.wait(timeout=10):
                    raise AssertionError("Acceptance did not acquire the opportunity lock")
                send_started.set()
                send_request(
                    opportunity=opportunity,
                    sender=incoming_candidate,
                    recipient=owner,
                    kind=ConnectionRequest.Kind.JOIN,
                )
                outcomes.append("created")
            except Conflict:
                outcomes.append("conflict")
            except Exception as error:
                outcomes.append(error)
            finally:
                connections.close_all()

        threads = [Thread(target=accept_last_spot), Thread(target=send_after_lock_is_held)]
        with patch("connections.services.close_opportunity", side_effect=close_after_send_starts):
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join(timeout=30)

        self.assertFalse(any(thread.is_alive() for thread in threads), "Request workers did not finish")
        self.assertEqual(outcomes.count("accepted"), 1, outcomes)
        self.assertEqual(outcomes.count("conflict"), 1, outcomes)
        self.assertEqual(ConnectionRequest.objects.filter(opportunity=opportunity).count(), 1)
        opportunity.refresh_from_db()
        self.assertEqual(opportunity.status, Opportunity.Status.CLOSED)
