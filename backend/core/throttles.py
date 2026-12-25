import hashlib

from django.core.exceptions import ImproperlyConfigured
from django.db import transaction
from rest_framework import throttling
from rest_framework.settings import api_settings

from .locks import lock_name


class ThrottleMixin:
    """Read the rate from the current settings, and count simultaneous requests one at a time.

    DRF's throttles copy DEFAULT_THROTTLE_RATES at import time, which makes
    rates impossible to change per environment in tests. They also read the
    counter and write it back separately, so requests sent together would all
    see the same count.
    """

    def get_rate(self):
        try:
            return api_settings.DEFAULT_THROTTLE_RATES[self.scope]
        except KeyError:
            raise ImproperlyConfigured(f"No throttle rate set for scope '{self.scope}'.")

    @transaction.atomic
    def allow_request(self, request, view):
        return super().allow_request(request, view)

    def get_cache_key(self, request, view):
        key = self.get_counter_key(request, view)
        if key is not None:
            lock_name(key)
        return key

    def get_counter_key(self, request, view):
        return super().get_cache_key(request, view)


class ScopedRateThrottle(ThrottleMixin, throttling.ScopedRateThrottle):
    """Limit by user when signed in, otherwise by IP, using view.throttle_scope."""


class EmailRateThrottle(ThrottleMixin, throttling.SimpleRateThrottle):
    """Limit requests that target the same email address, whoever sends them."""

    scope = "login_code_email"

    def get_counter_key(self, request, view):
        email = str(request.data.get("email", "")).strip().lower()
        if not email:
            return None
        ident = hashlib.sha256(email.encode()).hexdigest()
        return self.cache_format % {"scope": self.scope, "ident": ident}


class AdminLoginThrottle(ThrottleMixin, throttling.SimpleRateThrottle):
    """Limit password attempts on the admin site by IP."""

    scope = "admin_login"

    def get_counter_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}
