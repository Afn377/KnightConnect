import json
import os
import subprocess
import sys

from django.conf import settings
from django.test import SimpleTestCase

SECRET_KEY = "a-long-random-production-key-0123456789-abcdefghijklmnopqrstuvwxyz"
SHOW_SETTINGS = """
import json, sys
import django
from django.conf import settings
django.setup()
print(json.dumps({name: getattr(settings, name) for name in sys.argv[1:]}))
"""
VISIT = """
import json, sys
import django
django.setup()
from django.test import Client
response = Client().get(sys.argv[1], secure=False, headers=json.loads(sys.argv[2]))
print(json.dumps([response.status_code, dict(response.headers)]))
"""


class ProductionSettingsTests(SimpleTestCase):
    """Loads the settings the way a deployment does, in a process of its own with DEBUG off."""

    def run_python(self, *args, **env):
        base = {name: os.environ[name] for name in ("PATH", "HOME") if name in os.environ}
        defaults = {
            "DJANGO_SETTINGS_MODULE": "config.settings", "DJANGO_DEBUG": "false", "DJANGO_SECRET_KEY": SECRET_KEY,
            "DJANGO_ALLOWED_HOSTS": "testserver", "DATABASE_URL": "sqlite://:memory:",
            "EMAIL_BACKEND": "django.core.mail.backends.smtp.EmailBackend",
        }
        return subprocess.run(
            [sys.executable, *args], cwd=settings.BASE_DIR, env={**base, **defaults, **env}, capture_output=True, text=True
        )

    def settings(self, *names, **env):
        result = self.run_python("-c", SHOW_SETTINGS, *names, **env)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def visit(self, path, **headers):
        result = self.run_python("-c", VISIT, path, json.dumps(headers))
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout.splitlines()[-1])

    def test_deployment_check_is_clean(self):
        result = self.run_python("manage.py", "check", "--deploy", "--fail-level", "WARNING")

        self.assertEqual(result.returncode, 0, result.stderr)

    def test_refuses_the_example_secret_key(self):
        for key in ("", "change-me"):
            with self.subTest(key=key):
                result = self.run_python("manage.py", "check", DJANGO_SECRET_KEY=key)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("DJANGO_SECRET_KEY", result.stderr)

    def test_refuses_to_print_sign_in_codes_to_the_log(self):
        result = self.run_python("manage.py", "check", EMAIL_BACKEND="")

        self.assertNotEqual(result.returncode, 0)
        self.assertIn("EMAIL_BACKEND", result.stderr)

    def test_vercel_addresses_are_allowed_and_used_in_emails(self):
        values = self.settings(
            "ALLOWED_HOSTS", "FRONTEND_URL",
            DJANGO_ALLOWED_HOSTS="knights.example.com",
            VERCEL_PROJECT_PRODUCTION_URL="knightconnect.vercel.app", VERCEL_URL="knightconnect-abc123.vercel.app",
        )

        self.assertEqual(values, {
            "ALLOWED_HOSTS": ["knights.example.com", "knightconnect.vercel.app", "knightconnect-abc123.vercel.app"],
            "FRONTEND_URL": "https://knightconnect.vercel.app",
        })

    def test_plain_http_is_redirected_except_for_the_health_check(self):
        status, headers = self.visit("/api/me/")
        self.assertEqual((status, headers["Location"]), (301, "https://testserver/api/me/"))

        self.assertEqual(self.visit("/api/health/")[0], 200)

    def test_https_ended_by_the_proxy_is_not_redirected_again(self):
        status, headers = self.visit("/api/me/", **{"X-Forwarded-Proto": "https"})

        self.assertEqual(status, 401)
        self.assertIn("max-age=", headers["Strict-Transport-Security"])
        self.assertEqual(headers["Referrer-Policy"], "same-origin")
        self.assertEqual(headers["Content-Type"], "application/json")

    def test_deployments_can_turn_off_what_their_proxy_already_does(self):
        values = self.settings(
            "SECURE_SSL_REDIRECT", "SECURE_HSTS_SECONDS", DJANGO_SSL_REDIRECT="false", DJANGO_HSTS_SECONDS="0"
        )

        self.assertEqual(values, {"SECURE_SSL_REDIRECT": False, "SECURE_HSTS_SECONDS": 0})

    def test_cookies_need_https(self):
        values = self.settings("SESSION_COOKIE_SECURE", "CSRF_COOKIE_SECURE")

        self.assertEqual(values, {"SESSION_COOKIE_SECURE": True, "CSRF_COOKIE_SECURE": True})

    def test_one_proxy_is_trusted_on_vercel(self):
        self.assertEqual(self.settings("TRUSTED_PROXY_COUNT"), {"TRUSTED_PROXY_COUNT": 0})
        self.assertEqual(self.settings("TRUSTED_PROXY_COUNT", VERCEL="1"), {"TRUSTED_PROXY_COUNT": 1})

    def test_errors_are_written_to_stderr(self):
        crash = (
            "import django; django.setup()\n"
            "import logging\n"
            "logging.getLogger('django.request').error('Internal Server Error: /api/x/')\n"
            "logging.getLogger('core.email').error('Could not send')\n"
        )
        stderr = self.run_python("-c", crash).stderr

        self.assertEqual(stderr.count("Internal Server Error: /api/x/"), 1)
        self.assertRegex(stderr, r"ERROR core\.email: Could not send")

    def test_mail_server_comes_from_the_environment(self):
        values = self.settings(
            "EMAIL_HOST", "EMAIL_PORT", "EMAIL_USE_TLS", "EMAIL_TIMEOUT",
            EMAIL_HOST="smtp.example.com", EMAIL_PORT="587", EMAIL_USE_TLS="true",
        )

        self.assertEqual(
            values, {"EMAIL_HOST": "smtp.example.com", "EMAIL_PORT": 587, "EMAIL_USE_TLS": True, "EMAIL_TIMEOUT": 10}
        )
