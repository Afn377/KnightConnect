"""What students see when the mail provider is down or their text would break an email."""

from django.core import mail
from django.test import override_settings

from connections.models import ConnectionRequest
from core.testing import APITestCase, make_opportunity, make_user

BROKEN_MAIL = "core.testing.BrokenEmailBackend"


@override_settings(EMAIL_BACKEND=BROKEN_MAIL)
class MailProviderDownTests(APITestCase):
    def test_accepting_a_request_still_works(self):
        post = make_opportunity()
        request = ConnectionRequest.objects.create(
            opportunity=post, kind="join", sender=make_user(), recipient=post.owner
        )
        self.login(post.owner)

        with self.assertLogs("core.email", "ERROR") as logs:
            response = self.client.post(f"/api/requests/{request.id}/accept/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "accepted")
        self.assertEqual(len(logs.records), 2)  # tried both participants

    def test_deleting_an_account_still_signs_out(self):
        self.login(make_user())

        with self.assertLogs("core.email", "ERROR"):
            response = self.client.delete("/api/me/")

        self.assertEqual(response.status_code, 202)
        self.assertNotIn("_auth_user_id", self.client.session)

    def test_requesting_a_code_explains_the_problem(self):
        with self.assertLogs("django.request", "ERROR"), self.assertLogs("accounts.login_codes", "ERROR") as logs:
            response = self.client.post("/api/auth/request-code/", {"email": "netid@rutgers.edu"}, format="json")

        self.assertEqual(response.status_code, 503)
        self.assertIn("try again", response.json()["detail"])
        self.assertNotRegex(" ".join(logs.output), r"\d{6}")


class LineBreaksInNamesTests(APITestCase):
    def test_post_title_with_a_line_break_does_not_break_the_accepted_email(self):
        post = make_opportunity(title="Teammates\nBcc: everyone@rutgers.edu")
        request = ConnectionRequest.objects.create(
            opportunity=post, kind="join", sender=make_user(), recipient=post.owner
        )
        self.login(post.owner)

        response = self.client.post(f"/api/requests/{request.id}/accept/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual(
            mail.outbox[0].subject, "You're connected on KnightConnect: Teammates Bcc: everyone@rutgers.edu"
        )
