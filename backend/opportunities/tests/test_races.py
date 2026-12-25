from connections.models import ConnectionRequest
from connections.services import accept_request, cancel_request, send_request
from core.testing import RaceTestCase, make_opportunity, make_user
from opportunities.models import Opportunity
from opportunities.services import close_opportunity, delete_opportunity


class PostRaceTests(RaceTestCase):
    """The owner changes a post at the same moment as a request on it is sent or answered."""

    def setUp(self):
        super().setUp()
        self.owner = make_user()
        self.post = make_opportunity(owner=self.owner, team_capacity=2)
        self.request = self.make_request()
        self.owner_client = self.client_for(self.owner)
        self.url = f"/api/opportunities/{self.post.pk}/"

    def make_request(self, **fields):
        defaults = {"kind": "join", "sender": make_user(), "recipient": self.owner}
        return ConnectionRequest.objects.create(opportunity=self.post, **{**defaults, **fields})

    def accept(self):
        accept_request(self.request, actor=self.owner)

    def assert_still_filled(self):
        self.post.refresh_from_db()
        self.assertEqual((self.post.status, self.post.close_reason), ("closed", "filled"))

    def test_close_does_not_overwrite_a_team_that_just_filled(self):
        response = self.race(self.accept, lambda: self.owner_client.post(f"{self.url}close/"))

        self.assertEqual(response.status_code, 409)
        self.assert_still_filled()

    def test_reopen_does_not_reopen_a_team_that_just_filled(self):
        close_opportunity(self.post, Opportunity.CloseReason.OWNER_CLOSED)

        response = self.race(self.accept, lambda: self.owner_client.post(f"{self.url}reopen/"))

        self.assertEqual(response.status_code, 409)
        self.assert_still_filled()

    def test_edit_does_not_reopen_a_team_that_just_filled(self):
        response = self.race(
            self.accept, lambda: self.owner_client.patch(self.url, {"title": "New title"}, format="json")
        )

        self.assertEqual(response.status_code, 409)
        self.assert_still_filled()

    def test_capacity_cannot_drop_below_a_team_that_just_grew(self):
        Opportunity.objects.filter(pk=self.post.pk).update(team_capacity=5)
        self.make_request(status="accepted")

        response = self.race(
            self.accept, lambda: self.owner_client.patch(self.url, {"team_capacity": 2}, format="json")
        )

        self.assertEqual(response.status_code, 400)
        self.post.refresh_from_db()
        self.assertEqual(self.post.team_capacity, 5)

    def test_request_sent_while_the_post_is_deleted_leaves_nothing_pending(self):
        def send():
            send_request(opportunity=self.post, sender=make_user(), recipient=self.owner, kind="join")

        response = self.race(send, lambda: self.owner_client.delete(self.url))

        self.assertEqual(response.status_code, 204)
        self.assertFalse(ConnectionRequest.objects.exists())

    def test_answering_a_request_whose_post_was_just_deleted_is_a_conflict(self):
        for action in ("accept", "decline"):
            with self.subTest(action=action):
                self.post = make_opportunity(owner=self.owner)
                request = self.make_request()

                response = self.race(
                    lambda: delete_opportunity(self.post),
                    lambda: self.owner_client.post(f"/api/requests/{request.pk}/{action}/"),
                )

                self.assertEqual(response.status_code, 409)

    def test_requesting_a_post_that_was_just_deleted_is_a_conflict(self):
        student = self.client_for(make_user())
        body = {"opportunity": str(self.post.pk)}

        response = self.race(
            lambda: delete_opportunity(self.post), lambda: student.post("/api/requests/", body, format="json")
        )

        self.assertEqual(response.status_code, 409)

    def test_cancelling_and_accepting_at_once_do_not_deadlock(self):
        response = self.race(
            lambda: cancel_request(self.request, actor=self.request.sender),
            lambda: self.owner_client.post(f"/api/requests/{self.request.pk}/accept/"),
        )

        self.assertEqual(response.status_code, 409)
        self.request.refresh_from_db()
        self.assertEqual(self.request.status, "cancelled")
