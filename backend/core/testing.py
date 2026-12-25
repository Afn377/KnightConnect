"""Shared helpers for building test data and exercising the API."""

import itertools
import time
import unittest
from datetime import timedelta
from smtplib import SMTPException
from threading import Thread

from django.conf import settings
from django.core.cache import cache
from django.core.mail.backends.base import BaseEmailBackend
from django.db import connection, connections, transaction
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework.test import APITestCase as DRFAPITestCase

from accounts.models import User
from catalog.models import Event
from opportunities.models import Opportunity

# Keeps uploaded files in memory: ``@override_settings(STORAGES=MEMORY_STORAGES)``.
MEMORY_STORAGES = {
    **settings.STORAGES, "default": {"BACKEND": "django.core.files.storage.InMemoryStorage"}
}

_sequence = itertools.count(1)


def make_user(email=None, **fields):
    email = email or f"student{next(_sequence)}@rutgers.edu"
    many_to_many = {name: fields.pop(name) for name in ("preferred_roles", "interests") if name in fields}
    user = User.objects.create_user(email, **fields)
    for name, values in many_to_many.items():
        getattr(user, name).set(values)
    return user


def make_event(**fields):
    now = timezone.now()
    defaults = {
        "name": f"Hackathon {next(_sequence)}",
        "starts_at": now + timedelta(days=10),
        "ends_at": now + timedelta(days=11),
        "recruiting_ends_at": now + timedelta(days=10),
    }
    defaults.update(fields)
    return Event.objects.create(**defaults)


def make_opportunity(owner=None, **fields):
    owner = owner or make_user()
    interests = fields.pop("interests", None)
    defaults = {
        "title": "HackRU Teammates Needed",
        "description": "Looking for teammates for HackRU.",
        "opportunity_type": Opportunity.Type.HACKATHON,
        "commitment": "full",
        "availability": ["weekend_morning", "weekend_afternoon"],
        "expires_at": timezone.now() + timedelta(days=3),
    }
    defaults.update(fields)
    opportunity = Opportunity.objects.create(owner=owner, **defaults)
    if interests is not None:
        opportunity.interests.set(interests)
    return opportunity


def throttle_rates(**rates):
    """Override selected DRF throttle rates, e.g. ``@throttle_rates(report="2/day")``."""
    return override_settings(
        REST_FRAMEWORK={
            **settings.REST_FRAMEWORK,
            "DEFAULT_THROTTLE_RATES": {**settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"], **rates},
        }
    )


class APITestCase(DRFAPITestCase):
    """API test case that resets rate-limit counters between tests."""

    def setUp(self):
        super().setUp()
        cache.clear()

    def login(self, user):
        self.client.force_login(user)
        return user


class BrokenEmailBackend(BaseEmailBackend):
    """A mail provider that is down."""

    def send_messages(self, email_messages):
        raise SMTPException("The mail provider is down.")


@unittest.skipUnless(connection.vendor == "postgresql", "PostgreSQL row locks are required for this test")
class RaceTestCase(TransactionTestCase):
    """Runs one action while another has made its changes but not committed them yet."""

    def setUp(self):
        super().setUp()
        cache.clear()
        self.addCleanup(cache.clear)

    def client_for(self, user):
        client = APIClient(raise_request_exception=False)
        client.force_login(user)
        return client

    def race(self, first, second):
        """Start ``second`` before ``first`` commits, and return the result of ``second``."""
        results = []

        def run_second():
            try:
                results.append(second())
            except Exception as error:  # surfaced in the main test thread below
                results.append(error)
            finally:
                connections.close_all()

        thread = Thread(target=run_second)
        with transaction.atomic():
            first()
            thread.start()
            self._wait_until_blocked_or_done(thread)
        thread.join(timeout=30)
        self.assertFalse(thread.is_alive(), "The second action did not finish")
        if isinstance(results[0], Exception):
            raise results[0]
        return results[0]

    def _wait_until_blocked_or_done(self, thread):
        deadline = time.monotonic() + 10
        while thread.is_alive() and time.monotonic() < deadline:
            with connection.cursor() as cursor:
                cursor.execute(
                    "SELECT EXISTS (SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid)))"
                )
                if cursor.fetchone()[0]:
                    return
            time.sleep(0.01)
