from django.db import connection
from django.test.utils import CaptureQueriesContext

from connections.models import ConnectionRequest
from core.testing import APITestCase, make_opportunity, make_user


class MyRequestTests(APITestCase):
    """Opportunities show the viewer's own latest request, so cards can say "Requested"."""

    url = "/api/opportunities/"

    def setUp(self):
        super().setUp()
        self.viewer = self.login(make_user())
        self.opportunity = make_opportunity()

    def make_request(self, opportunity=None, **fields):
        opportunity = opportunity or self.opportunity
        defaults = {"kind": "join", "sender": self.viewer, "recipient": opportunity.owner}
        defaults.update(fields)
        return ConnectionRequest.objects.create(opportunity=opportunity, **defaults)

    def seen(self):
        """``my_request`` from the detail page and from browse in both sort orders."""
        values = [self.client.get(f"{self.url}{self.opportunity.pk}/").json()["my_request"]]
        for sort in ("best_match", "newest"):
            results = self.client.get(self.url, {"sort": sort}).json()["results"]
            values.append(next(item["my_request"] for item in results if item["id"] == str(self.opportunity.pk)))
        return values

    def test_null_without_a_request(self):
        self.make_request(sender=make_user())

        self.assertEqual(self.seen(), [None] * 3)

    def test_shows_a_join_request_i_sent(self):
        request = self.make_request()

        self.assertEqual(
            self.seen(), [{"id": str(request.id), "status": "pending", "kind": "join", "direction": "outgoing"}] * 3
        )

    def test_shows_an_invite_i_received(self):
        invite = self.make_request(kind="invite", sender=self.opportunity.owner, recipient=self.viewer)

        self.assertEqual(
            self.seen(), [{"id": str(invite.id), "status": "pending", "kind": "invite", "direction": "incoming"}] * 3
        )

    def test_shows_only_the_most_recent_request(self):
        self.make_request(status="declined")
        latest = self.make_request()

        self.assertEqual([value["id"] for value in self.seen()], [str(latest.id)] * 3)

    def test_null_for_the_owner(self):
        self.opportunity = make_opportunity(owner=self.viewer)
        self.make_request(sender=make_user())

        self.assertEqual(self.seen(), [None] * 3)

    def test_browse_loads_requests_for_the_whole_page_in_one_query(self):
        def queries(sort):
            with CaptureQueriesContext(connection) as captured:
                self.client.get(self.url, {"sort": sort})
            return len(captured)

        self.make_request()
        self.client.get(self.url)  # records last_seen_at
        for sort in ("best_match", "newest"):
            with self.subTest(sort=sort):
                before = queries(sort)
                for _ in range(3):
                    self.make_request(make_opportunity())
                self.assertEqual(queries(sort), before)
