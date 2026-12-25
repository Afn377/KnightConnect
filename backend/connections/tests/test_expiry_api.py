from datetime import timedelta

from django.utils import timezone

from connections.models import ConnectionRequest
from core.testing import APITestCase, make_opportunity, make_user
from opportunities.models import Opportunity


class PastDeadlineTests(APITestCase):
    """A post past its deadline is over for everyone, even before the hourly job marks it expired."""

    def setUp(self):
        super().setUp()
        self.owner = make_user()
        self.student = make_user()
        self.post = make_opportunity(owner=self.owner)
        self.request = ConnectionRequest.objects.create(
            opportunity=self.post, kind="join", sender=self.student, recipient=self.owner
        )
        Opportunity.objects.update(expires_at=timezone.now() - timedelta(minutes=1))

    def requests(self, **params):
        return self.client.get("/api/requests/", params).json()

    def test_pending_request_is_shown_as_expired(self):
        for user in (self.owner, self.student):
            self.login(user)
            with self.subTest(user=user):
                body = self.requests()
                self.assertEqual(body["results"][0]["status"], "expired")
                self.assertEqual(body["results"][0]["opportunity"]["status"], "expired")
                self.assertEqual(body["counts"], {"sent": 0, "received": 0, "history": 1})
                detail = self.client.get(f"/api/requests/{self.request.pk}/").json()
                self.assertEqual(detail["status"], "expired")

    def test_status_filter_agrees(self):
        self.login(self.owner)

        self.assertEqual(self.requests(status="pending,accepted")["count"], 0)
        self.assertEqual(self.requests(status="expired")["count"], 1)

    def test_request_on_a_post_closed_early_expires_at_the_deadline_too(self):
        self.post.close(Opportunity.CloseReason.OWNER_CLOSED)
        self.login(self.owner)

        self.assertEqual(self.requests()["results"][0]["status"], "expired")

    def test_request_can_no_longer_be_answered_or_withdrawn(self):
        for user, action in ((self.owner, "accept"), (self.owner, "decline"), (self.student, "cancel")):
            self.login(user)
            with self.subTest(action):
                self.assertEqual(self.client.post(f"/api/requests/{self.request.pk}/{action}/").status_code, 409)

    def test_post_and_my_request_are_shown_as_expired(self):
        self.login(self.student)

        body = self.client.get(f"/api/opportunities/{self.post.pk}/").json()

        self.assertEqual((body["status"], body["close_reason"]), ("expired", "expired"))
        self.assertEqual(body["my_request"]["status"], "expired")

    def test_owner_cannot_use_the_post(self):
        self.login(self.owner)
        url = f"/api/opportunities/{self.post.pk}/"

        self.assertEqual(self.client.post(f"{url}close/").status_code, 409)
        self.assertEqual(self.client.post(f"{url}reopen/").status_code, 409)
        self.assertEqual(self.client.patch(url, {"title": "New"}, format="json").status_code, 409)
        self.assertEqual(self.client.get(f"{url}matches/").status_code, 409)
        invite = {"opportunity": str(self.post.pk), "recipient": str(make_user().pk)}
        self.assertEqual(self.client.post("/api/requests/", invite, format="json").status_code, 400)
        mine = self.client.get("/api/opportunities/mine/").json()["results"][0]
        self.assertEqual((mine["status"], mine["pending_requests"]), ("expired", 0))

    def test_others_cannot_find_or_request_the_post(self):
        self.login(make_user())

        self.assertEqual(self.client.get("/api/opportunities/").json()["count"], 0)
        self.assertEqual(self.client.get("/api/recommendations/").json()["results"], [])
        self.assertEqual(self.client.get(f"/api/opportunities/{self.post.pk}/").status_code, 404)
        self.assertEqual(
            self.client.post("/api/requests/", {"opportunity": str(self.post.pk)}, format="json").status_code, 400
        )
