from django.conf import settings
from django.test import override_settings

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
