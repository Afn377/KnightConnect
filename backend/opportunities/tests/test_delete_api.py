from unittest.mock import patch

from connections.models import ConnectionRequest
from core.testing import APITestCase, make_opportunity, make_user
from opportunities.models import Opportunity
from opportunities.views import OpportunityDetailView


class DeleteOpportunityTests(APITestCase):
    def setUp(self):
        super().setUp()
        self.owner = self.login(make_user())
        self.opportunity = make_opportunity(owner=self.owner, title="HackRU Spring Teammates Needed")
        self.member = make_user()
        self.accepted = ConnectionRequest.objects.create(
            opportunity=self.opportunity, kind="join", sender=self.member, recipient=self.owner, status="accepted"
        )
        self.pending = ConnectionRequest.objects.create(
            opportunity=self.opportunity, kind="join", sender=make_user(), recipient=self.owner
        )

    def delete(self, opportunity=None):
        return self.client.delete(f"/api/opportunities/{(opportunity or self.opportunity).id}/")

    def test_owner_deletes_post_and_its_pending_requests(self):
        response = self.delete()

        self.assertEqual(response.status_code, 204)
        self.assertFalse(Opportunity.objects.filter(pk=self.opportunity.pk).exists())
        self.assertFalse(ConnectionRequest.objects.filter(pk=self.pending.pk).exists())

    def test_accepted_connections_remain_with_the_post_title(self):
        self.delete()
        self.login(self.member)

        response = self.client.get(f"/api/requests/{self.accepted.id}/")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "accepted")
        self.assertEqual(body["opportunity"], {"id": None, "title": "HackRU Spring Teammates Needed", "status": "deleted"})
        self.assertIsNotNone(body["contact_methods"])

    def test_deletes_drafts_too(self):
        draft = make_opportunity(owner=self.owner, status="draft")

        self.assertEqual(self.client.delete(f"/api/opportunities/{draft.id}/?draft_only=1").status_code, 204)
        self.assertFalse(Opportunity.objects.filter(pk=draft.pk).exists())

    def test_draft_only_delete_rejects_published_post(self):
        response = self.client.delete(f"/api/opportunities/{self.opportunity.id}/?draft_only=1")

        self.assertEqual(response.status_code, 409)
        self.assertTrue(Opportunity.objects.filter(pk=self.opportunity.pk).exists())

    def test_draft_only_delete_rechecks_status_after_lookup(self):
        draft = make_opportunity(owner=self.owner, status="draft")
        original_get_object = OpportunityDetailView.get_object

        def publish_after_lookup(view):
            opportunity = original_get_object(view)
            Opportunity.objects.filter(pk=opportunity.pk).update(
                status=Opportunity.Status.OPEN,
                published_at=opportunity.created_at,
            )
            return opportunity

        with patch.object(OpportunityDetailView, "get_object", publish_after_lookup):
            response = self.client.delete(f"/api/opportunities/{draft.id}/?draft_only=1")

        self.assertEqual(response.status_code, 409)
        self.assertTrue(Opportunity.objects.filter(pk=draft.pk, status=Opportunity.Status.OPEN).exists())

    def test_non_owner_is_forbidden(self):
        self.login(make_user())

        self.assertEqual(self.delete().status_code, 403)
        self.assertTrue(Opportunity.objects.filter(pk=self.opportunity.pk).exists())
