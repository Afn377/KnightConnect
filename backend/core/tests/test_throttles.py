import unittest
from threading import Barrier, Thread

from django.conf import settings
from django.core.cache import cache
from django.db import connection, connections
from django.test import TransactionTestCase, override_settings

from core.testing import APITestCase, throttle_rates


def behind_proxies(count):
    return override_settings(REST_FRAMEWORK={**settings.REST_FRAMEWORK, "NUM_PROXIES": count})


@throttle_rates(login_verify="2/hour")
class ClientAddressTests(APITestCase):
    """Sign-in limits count the caller's real address, not one the caller makes up."""

    def verify(self, forwarded_for):
        return self.client.post(
            "/api/auth/verify-code/", {"email": "a@rutgers.edu", "code": "111111"}, format="json",
            HTTP_X_FORWARDED_FOR=forwarded_for,
        ).status_code

    def test_changing_the_forwarded_header_does_not_reset_the_limit(self):
        statuses = [self.verify(f"203.0.113.{number}") for number in range(3)]

        self.assertEqual(statuses, [400, 400, 429])

    def test_trusted_proxy_tells_clients_apart(self):
        with behind_proxies(1):
            statuses = [self.verify(f"203.0.113.{number}") for number in range(3)]

        self.assertEqual(statuses, [400, 400, 400])

    def test_addresses_added_before_the_trusted_proxy_are_ignored(self):
        with behind_proxies(1):
            statuses = [self.verify(f"198.51.100.{number}, 203.0.113.1") for number in range(3)]

        self.assertEqual(statuses, [400, 400, 429])


@unittest.skipUnless(connection.vendor == "postgresql", "PostgreSQL shares the counters between workers")
class SharedCounterTests(TransactionTestCase):
    """Deployed workers share no memory, so the counters live in the database."""

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)

    def test_counters_are_kept_in_the_database(self):
        self.client.post("/api/auth/verify-code/", {"email": "a@rutgers.edu", "code": "1"}, "application/json")

        with connection.cursor() as cursor:
            cursor.execute(f"SELECT COUNT(*) FROM {settings.CACHE_TABLE}")
            self.assertEqual(cursor.fetchone()[0], 1)

    @throttle_rates(login_verify="100/hour")
    def test_counters_survive_many_other_callers(self):
        cache.set("throttle_probe", [1], 3600)
        for number in range(400):
            cache.set(f"throttle_other_{number}", [1], 3600)

        self.assertEqual(cache.get("throttle_probe"), [1])

    @throttle_rates(login_verify="3/hour")
    def test_simultaneous_requests_are_all_counted(self):
        barrier = Barrier(8)
        statuses = []

        def verify():
            try:
                client = self.client_class()
                connection.ensure_connection()
                barrier.wait(timeout=10)
                body = {"email": "a@rutgers.edu", "code": "111111"}
                statuses.append(client.post("/api/auth/verify-code/", body, "application/json").status_code)
            finally:
                connections.close_all()

        threads = [Thread(target=verify) for _ in range(8)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)

        self.assertEqual(sorted(statuses), [400] * 3 + [429] * 5)
