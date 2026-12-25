"""Malformed input answers 4xx (or is ignored), never 500, on every endpoint."""

import itertools
import json

from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from catalog.models import Role, Skill
from connections.models import ConnectionRequest
from core.testing import APITestCase, make_event, make_opportunity, make_user, throttle_rates
from opportunities.models import OpportunityRole

NO_LIMITS = dict.fromkeys(
    [
        "login_code", "login_code_email", "login_verify", "report", "connection_request", "analytics", "catalog_create",
        "opportunity_create",
    ],
    "10000/day",
)

QUERY_VALUES = ["abc", "a\x00b", "-1", "9" * 40, "é%'", "x" * 3000, "0001-01-01", "9999-12-31", "2026-02-30"]
QUERIES = {
    "/api/opportunities/": [
        "q", "event", "role", "skill", "interest", "type", "commitment", "location", "status", "sort", "page",
    ],
    "/api/opportunities/mine/": ["status", "type", "page"],
    "/api/requests/": ["box", "status", "opportunity", "page"],
    "/api/skills/": ["search"],
    "/api/events/": ["status"],
    "/api/analytics/funnel/": ["start", "end"],
    "/api/analytics/pilot/": ["start", "end"],
}

NOT_OBJECTS = ["[]", "[1]", '"text"', "1", "null", "true", "{", "", "\x00"]
FIELD_VALUES = [
    None, True, -1, 10**30, "", "abc", "a\x00b", "\ud800", "x" * 5000, [], [None], [[]], [{}], ["a\x00b"], {},
    [{"date": "9999-12-31"}], [{"date": "2026-02-30"}], [{"date": "2026-02-28", "start": {"a": 1}, "end": {"a": 1}}],
    [{"event": "hackru", "full_event": False, "windows": [{"date": "2026-02-30"}]}],
    "0001-01-01T00:00:00Z", "9999-12-31T23:59:59-12:00",
]
BODIES = {
    ("post", "/api/auth/request-code/"): ["email"],
    ("post", "/api/auth/verify-code/"): ["email", "code"],
    ("patch", "/api/me/"): [
        "display_name", "major", "year", "bio", "open_to_requests", "availability", "commitment", "preferred_roles",
        "interests", "interested_events", "event_availability", "skills",
    ],
    ("post", "/api/me/contact-methods/"): ["kind", "value", "is_preferred"],
    ("patch", "/api/me/contact-methods/{contact}/"): ["kind", "value", "is_preferred"],
    ("post", "/api/skills/"): ["name"],
    ("post", "/api/opportunities/"): [
        "title", "description", "project_ideas", "required_availability", "location_type", "opportunity_type", "event",
        "availability", "event_availability", "commitment", "interests", "roles", "skills", "team_capacity",
        "expires_at", "draft_step", "draft",
    ],
    ("patch", "/api/opportunities/{post}/"): [
        "title", "event", "availability", "event_availability", "interests", "roles", "skills", "team_capacity",
        "expires_at", "draft_step", "draft",
    ],
    ("post", "/api/requests/"): ["opportunity", "recipient", "role", "message"],
    ("post", "/api/requests/{accepted}/feedback/"): ["was_useful", "comment"],
    ("post", "/api/blocks/"): ["user"],
    ("post", "/api/reports/"): ["reported_user", "opportunity", "reason", "details"],
    ("post", "/api/analytics/track/"): ["event_type", "opportunity", "match_result"],
}


@throttle_rates(**NO_LIMITS)
class BadInputTests(APITestCase):
    maxDiff = None

    def setUp(self):
        super().setUp()
        self.user = self.login(make_user("netid@rutgers.edu", is_staff=True))
        self.client = APIClient(raise_request_exception=False)
        self.client.force_login(self.user)
        self.role = Role.objects.create(name="Designer")
        Skill.objects.create(name="Python")
        self.event = make_event(name="HackRU")
        self.other_post = make_opportunity()
        post = make_opportunity(owner=self.user, event=self.event)
        OpportunityRole.objects.create(opportunity=post, role=self.role)
        accepted = ConnectionRequest.objects.create(
            opportunity=post, kind="join", sender=make_user(), recipient=self.user, status="accepted"
        )
        contact = self.user.contact_methods.create(kind="discord", value="knight")
        self.ids = {"post": post.pk, "accepted": accepted.pk, "contact": contact.pk}

    def valid_body(self, path):
        """A body that is fine apart from the field under test."""
        return {
            "/api/auth/request-code/": {"email": "netid@rutgers.edu"},
            "/api/auth/verify-code/": {"email": "netid@rutgers.edu", "code": "123456"},
            "/api/me/contact-methods/": {"kind": "other", "value": "x"},
            "/api/opportunities/": {
                "title": "Post", "opportunity_type": "hackathon", "commitment": "full", "event": "hackru",
                "roles": [{"role": "designer"}], "expires_at": self.event.starts_at.isoformat(),
            },
            "/api/requests/": {"opportunity": str(self.other_post.pk)},
            "/api/reports/": {"reported_user": str(self.other_post.owner_id), "reason": "spam"},
            "/api/analytics/track/": {"event_type": "opportunity_viewed", "opportunity": str(self.other_post.pk)},
        }.get(path, {})

    def assert_handled(self, response, description):
        if response.status_code >= 500:
            error = response.exc_info[1] if response.exc_info else ""
            self.failures_seen.append(f"{description}: {type(error).__name__}: {error}"[:220])

    def run(self, result=None):
        self.failures_seen = []
        return super().run(result)

    def test_query_parameters(self):
        for path, names in QUERIES.items():
            for name, value in itertools.product(names, QUERY_VALUES):
                self.assert_handled(self.client.get(path, {name: value}), f"GET {path}?{name}={value[:20]!r}")
        self.assertEqual(self.failures_seen, [])

    def test_bodies_that_are_not_objects(self):
        for method, path in BODIES:
            for body in NOT_OBJECTS:
                response = getattr(self.client, method)(
                    path.format(**self.ids), data=body, content_type="application/json"
                )
                self.assert_handled(response, f"{method} {path} {body!r}")
                self.assertGreaterEqual(response.status_code, 200 if method == "patch" else 400, (path, body))
        self.assertEqual(self.failures_seen, [])

    def test_deeply_nested_body(self):
        for depth in (900, 100_000):
            with self.subTest(depth=depth):
                body = '{"title": ' + "[" * depth + "]" * depth + "}"
                response = self.client.post("/api/opportunities/", body, content_type="application/json")
                self.assertEqual(response.status_code, 400)

    def test_field_values(self):
        for (method, path), names in BODIES.items():
            for name, value in itertools.product(names, FIELD_VALUES):
                body = json.dumps({**self.valid_body(path), name: value})
                response = getattr(self.client, method)(
                    path.format(**self.ids), data=body, content_type="application/json"
                )
                self.assert_handled(response, f"{method} {path} {name}={str(value)[:40]!r}")
        self.assertEqual(self.failures_seen, [])

    def test_avatar_uploads(self):
        uploads = [
            {}, {"image": "text"}, {"image": SimpleUploadedFile("a.png", b"")},
            {"image": SimpleUploadedFile("a.png", b"\x89PNG\r\n\x1a\n")},
            {"image": SimpleUploadedFile("a.gif", b"GIF89a\x01\x00\x01\x00")},
        ]
        for data in uploads:
            response = self.client.post("/api/me/avatar/", data, format="multipart")
            self.assertEqual(response.status_code, 400, data)

    def test_filter_ids_must_be_ids(self):
        response = self.client.get("/api/requests/", {"opportunity": "abc"})

        self.assertEqual(response.status_code, 400)
        self.assertIn("opportunity", response.json())
