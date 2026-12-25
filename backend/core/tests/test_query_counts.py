from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from accounts.models import EventInterest
from catalog.models import Interest, Role, Skill
from connections.models import ConnectionRequest
from core.testing import APITestCase, make_event, make_opportunity, make_user
from opportunities.models import OpportunityRole, OpportunitySkill
from safety.models import Block


class QueryCountTests(APITestCase):
    maxDiff = None
    """List pages take the same number of queries however much they show."""

    def setUp(self):
        super().setUp()
        self.role = Role.objects.create(name="Designer")
        self.skill = Skill.objects.create(name="Python")
        self.interest = Interest.objects.create(name="AI")
        self.event = make_event()
        self.viewer = self.login(self.make_student(last_seen_at=timezone.now()))
        self.own_post = self.make_post(self.viewer)

    def make_student(self, **fields):
        user = make_user(
            availability=["weekend_morning"], commitment="full", preferred_roles=[self.role],
            interests=[self.interest], **fields,
        )
        user.user_skills.create(skill=self.skill)
        user.contact_methods.create(kind="discord", value="knight")
        EventInterest.objects.create(user=user, event=self.event)
        EventInterest.objects.create(user=user, event=make_event())
        return user

    def make_post(self, owner):
        post = make_opportunity(
            owner=owner, event=self.event, availability=["weekend_morning"], interests=[self.interest], team_capacity=12
        )
        OpportunityRole.objects.create(opportunity=post, role=self.role)
        OpportunitySkill.objects.create(opportunity=post, skill=self.skill, requirement_type="required")
        return post

    def add_activity(self):
        """One more of everything the viewer's pages list."""
        self.make_post(self.viewer)
        other_post = self.make_post(self.make_student())
        self.make_post(self.make_student())
        for status in ("pending", "accepted"):
            sender = self.make_student()
            request = ConnectionRequest.objects.create(
                opportunity=self.own_post, sender=sender, recipient=self.viewer, kind="join", status=status,
                opportunity_role=self.own_post.roles.get(),
            )
            if status == "accepted":
                request.feedback.create(user=sender, was_useful=True)
        ConnectionRequest.objects.create(
            opportunity=other_post, sender=self.viewer, recipient=other_post.owner, kind="join"
        )
        Block.objects.create(blocker=self.viewer, blocked=make_user())

    def test_pages_do_not_query_per_row(self):
        pages = [
            "/api/opportunities/?sort=best_match", "/api/opportunities/?sort=newest", "/api/opportunities/mine/",
            f"/api/opportunities/{self.own_post.pk}/", f"/api/opportunities/{self.own_post.pk}/team/",
            f"/api/opportunities/{self.own_post.pk}/matches/", "/api/recommendations/", "/api/requests/",
            "/api/blocks/", "/api/me/", "/api/me/contact-methods/", "/api/events/", "/api/skills/",
        ]

        def query_counts():
            counts = {}
            for page in pages:
                with CaptureQueriesContext(connection) as captured:
                    self.assertEqual(self.client.get(page).status_code, 200)
                counts[page] = len(captured)
            return counts

        self.add_activity()
        before = query_counts()
        for _ in range(3):
            self.add_activity()

        self.assertEqual(query_counts(), before)
