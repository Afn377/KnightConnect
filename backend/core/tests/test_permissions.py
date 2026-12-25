"""Who can reach what, checked on every endpoint rather than one at a time."""

from datetime import timedelta
from uuid import uuid4

from django.urls import get_resolver
from django.utils import timezone

from catalog.models import Role
from connections.models import ConnectionRequest
from core.testing import APITestCase, make_opportunity, make_user, throttle_rates
from opportunities.models import OpportunityRole
from safety.models import Block

PUBLIC = {"health", "auth-csrf", "auth-request-code", "auth-verify-code"}


def api_endpoints():
    """Every (route name, method, example path) under /api/ that needs a signed-in student."""
    for include in get_resolver().url_patterns:
        if str(include.pattern) != "api/":
            continue
        for route in include.url_patterns:
            view = getattr(route.callback, "view_class", None) or getattr(route.callback, "cls", None)
            if route.name in PUBLIC or view is None:
                continue
            path = "/api/" + str(route.pattern)
            for argument in ("<uuid:pk>", "<uuid:user_id>"):
                path = path.replace(argument, str(uuid4()))
            path = path.replace("<int:pk>", "1")
            for method in ("get", "post", "patch", "delete"):
                if method in view.http_method_names and hasattr(view, method):
                    yield route.name, method, path


class SignedInOnlyTests(APITestCase):
    def assert_all_refused(self, user=None):
        endpoints = list(api_endpoints())
        self.assertGreater(len(endpoints), 35)
        for name, method, path in endpoints:
            if user is not None:
                self.client.force_login(user)
            with self.subTest(name=name, method=method):
                expected = 403 if name == "maintenance" else 401  # the job checks its own secret
                self.assertEqual(getattr(self.client, method)(path, {}, format="json").status_code, expected)

    def test_visitors(self):
        self.assert_all_refused()

    def test_disabled_accounts(self):
        self.assert_all_refused(make_user(is_active=False))

    def test_accounts_being_deleted_are_signed_out_on_every_device(self):
        self.assert_all_refused(make_user(deletion_scheduled_for=timezone.now() + timedelta(days=3)))


@throttle_rates(connection_request="1000/day")
class OtherStudentTests(APITestCase):
    """What one student can do with another's post, requests, and contact details."""

    def setUp(self):
        super().setUp()
        self.owner = self.make_student("owner")
        self.applicant = self.make_student("applicant")
        self.invited = self.make_student("invited")
        self.member = self.make_student("member")
        self.post = self.make_post(self.owner)
        self.pending = self.connect(self.applicant, self.owner, "join")
        self.invite = self.connect(self.owner, self.invited, "invite")
        self.accepted = self.connect(self.member, self.owner, "join", status="accepted")

    def make_student(self, name):
        user = make_user(f"{name}@rutgers.edu", display_name=name.title(), availability=["weekend_morning"])
        user.contact_methods.create(kind="discord", value=f"{name}-discord")
        return user

    def make_post(self, owner):
        post = make_opportunity(owner=owner, availability=["weekend_morning"])
        OpportunityRole.objects.create(opportunity=post, role=Role.objects.get_or_create(name="Designer")[0])
        return post

    def connect(self, sender, recipient, kind, **fields):
        return ConnectionRequest.objects.create(
            opportunity=self.post, sender=sender, recipient=recipient, kind=kind, **fields
        )

    def request_actions(self, request):
        return [f"/api/requests/{request.pk}/{action}/" for action in ("accept", "decline", "cancel", "feedback")]

    def readable_pages(self):
        post = f"/api/opportunities/{self.post.pk}/"
        own_posts = [f"/api/opportunities/{p.pk}/matches/" for p in self.viewer.opportunities.all()]
        people = [self.owner, self.applicant, self.invited, self.member]
        return [
            "/api/opportunities/", "/api/opportunities/?sort=newest", "/api/opportunities/mine/", post, f"{post}team/",
            f"{post}matches/", "/api/recommendations/", "/api/requests/", "/api/blocks/", *own_posts,
            *(f"/api/requests/{r.pk}/" for r in (self.pending, self.invite, self.accepted)),
            *(f"/api/users/{person.pk}/" for person in people),
        ]

    def assert_contact_details_seen(self, viewer, *expected):
        """Only ``expected`` people's contact details appear anywhere ``viewer`` can look."""
        self.viewer = self.login(viewer)
        pages = "".join(self.client.get(path).content.decode() for path in self.readable_pages())
        people = {self.owner, self.applicant, self.invited, self.member} - {viewer}
        seen = {person for person in people if person.email in pages or f"{person.display_name.lower()}-discord" in pages}
        self.assertEqual(seen, set(expected))

    def test_contact_details_appear_only_after_acceptance(self):
        outsider = self.make_student("outsider")
        self.make_post(outsider)

        self.assert_contact_details_seen(outsider)
        self.assert_contact_details_seen(self.applicant)
        self.assert_contact_details_seen(self.invited)
        self.assert_contact_details_seen(self.owner, self.member)
        self.assert_contact_details_seen(self.member, self.owner)

    def test_outsiders_cannot_touch_someone_elses_post_or_requests(self):
        self.login(self.make_student("outsider"))
        post = f"/api/opportunities/{self.post.pk}/"

        self.assertEqual(self.client.patch(post, {"title": "Mine"}, format="json").status_code, 403)
        self.assertEqual(self.client.delete(post).status_code, 403)
        for action in ("close", "reopen", "publish"):
            self.assertEqual(self.client.post(f"{post}{action}/").status_code, 403, action)
        for page in ("team", "matches"):
            self.assertEqual(self.client.get(f"{post}{page}/").status_code, 403, page)
        for request in (self.pending, self.invite, self.accepted):
            self.assertEqual(self.client.get(f"/api/requests/{request.pk}/").status_code, 404)
            for path in self.request_actions(request):
                self.assertEqual(self.client.post(path, {"was_useful": True}, format="json").status_code, 404, path)

    def test_only_the_recipient_answers_and_only_the_sender_withdraws(self):
        for request in (self.pending, self.invite):
            self.login(request.sender)
            for action in ("accept", "decline"):
                self.assertEqual(self.client.post(f"/api/requests/{request.pk}/{action}/").status_code, 403)
            self.login(request.recipient)
            self.assertEqual(self.client.post(f"/api/requests/{request.pk}/cancel/").status_code, 403)

    def test_blocked_students_cannot_reach_each_other(self):
        for blocker_first in (True, False):
            stranger = self.make_student(f"stranger{blocker_first}".lower())
            blocker, blocked = (self.owner, stranger) if blocker_first else (stranger, self.owner)
            Block.objects.create(blocker=blocker, blocked=blocked)
            self.login(stranger)
            post = f"/api/opportunities/{self.post.pk}/"
            with self.subTest(blocker_first=blocker_first):
                for path in (post, f"{post}team/", f"{post}matches/", f"/api/users/{self.owner.pk}/"):
                    self.assertEqual(self.client.get(path).status_code, 404, path)
                body = {"opportunity": str(self.post.pk)}
                self.assertEqual(self.client.post("/api/requests/", body, format="json").status_code, 400)
                self.login(self.owner)
                body["recipient"] = str(stranger.pk)
                self.assertEqual(self.client.post("/api/requests/", body, format="json").status_code, 400)

    def test_opening_the_api_in_a_browser_lists_no_students(self):
        """DRF's HTML forms offer every student as a choice, by email when they have no name."""
        nameless = make_user("nameless@rutgers.edu")
        self.login(self.make_student("outsider"))

        for path in ("/api/reports/", "/api/blocks/", "/api/requests/"):
            page = self.client.get(path, HTTP_ACCEPT="text/html").content.decode()
            self.assertNotIn(nameless.email, page)
            self.assertNotIn("Applicant", page)
