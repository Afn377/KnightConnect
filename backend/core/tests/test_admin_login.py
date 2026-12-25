from django.core.cache import cache
from django.test import TestCase

from accounts.models import User
from core.testing import throttle_rates


@throttle_rates(admin_login="3/hour")
class AdminLoginLimitTests(TestCase):
    """Admin accounts are the only ones with a password, so guessing one is limited."""

    url = "/admin/login/"

    def setUp(self):
        cache.clear()
        User.objects.create_superuser("admin@rutgers.edu", "correct horse battery")

    def sign_in(self, password):
        return self.client.post(self.url, {"username": "admin@rutgers.edu", "password": password})

    def test_stops_after_too_many_attempts(self):
        self.assertEqual([self.sign_in("wrong").status_code for _ in range(4)], [200, 200, 200, 429])
        self.assertEqual(self.sign_in("correct horse battery").status_code, 429)

    def test_opening_the_page_is_not_an_attempt(self):
        for _ in range(5):
            self.assertEqual(self.client.get(self.url).status_code, 200)

        self.assertEqual(self.sign_in("correct horse battery").status_code, 302)
