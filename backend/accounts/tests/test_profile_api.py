from datetime import timedelta

from django.utils import timezone

from accounts.models import UserSkill
from catalog.models import Interest, Role, Skill
from connections.models import ConnectionRequest
from core.testing import APITestCase, make_opportunity, make_user


class MeRetrieveTests(APITestCase):
    url = "/api/me/"

    def setUp(self):
        super().setUp()
        self.backend = Role.objects.create(name="Backend developer")
        self.ai = Interest.objects.create(name="AI/ML")
        self.python = Skill.objects.create(name="Python")
        self.user = make_user(
            "netid@rutgers.edu",
            display_name="Scarlet Knight",
            bio="CS junior",
            availability=["weekend_morning"],
            commitment="partial",
            preferred_roles=[self.backend],
            interests=[self.ai],
        )
        UserSkill.objects.create(user=self.user, skill=self.python, proficiency="advanced")

    def test_returns_own_profile(self):
        self.login(self.user)

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["id"], str(self.user.id))
        self.assertEqual(body["email"], "netid@rutgers.edu")
        self.assertEqual(body["display_name"], "Scarlet Knight")
        self.assertEqual(body["bio"], "CS junior")
        self.assertTrue(body["open_to_requests"])
        self.assertEqual(body["availability"], ["weekend_morning"])
        self.assertEqual(body["commitment"], "partial")
        self.assertEqual(body["preferred_roles"], [{"slug": "backend-developer", "name": "Backend developer"}])
        self.assertEqual(body["interests"], [{"slug": "aiml", "name": "AI/ML"}])
        self.assertEqual(body["skills"], [{"skill": {"slug": "python", "name": "Python"}, "proficiency": "advanced"}])
        self.assertTrue(body["is_profile_complete"])

    def test_requires_authentication(self):
        self.assertEqual(self.client.get(self.url).status_code, 401)


class MePendingRequestsTests(APITestCase):
    """``pending_requests`` counts requests waiting for my answer, for the navbar badge."""

    url = "/api/me/"

    def setUp(self):
        super().setUp()
        self.user = self.login(make_user())
        self.post = make_opportunity(owner=self.user)

    def request(self, opportunity=None, **fields):
        opportunity = opportunity or self.post
        defaults = {"kind": "join", "sender": make_user(), "recipient": opportunity.owner}
        return ConnectionRequest.objects.create(opportunity=opportunity, **{**defaults, **fields})

    def count(self):
        return self.client.get(self.url).json()["pending_requests"]

    def test_counts_join_requests_and_invites_i_can_still_accept(self):
        self.assertEqual(self.count(), 0)
        theirs = make_opportunity()
        self.request()
        self.request(theirs, kind="invite", sender=theirs.owner, recipient=self.user)

        self.assertEqual(self.count(), 2)

    def test_leaves_out_answered_and_outgoing_requests(self):
        for status in ("accepted", "declined", "cancelled", "expired"):
            self.request(status=status)
        self.request(make_opportunity(), sender=self.user)

        self.assertEqual(self.count(), 0)

    def test_counts_requests_on_a_post_closed_early_until_its_deadline(self):
        self.request()
        self.post.close(self.post.CloseReason.OWNER_CLOSED)
        self.assertEqual(self.count(), 1)

        self.post.expires_at = timezone.now() - timedelta(minutes=1)
        self.post.save()
        self.assertEqual(self.count(), 0)

    def test_is_read_only(self):
        self.client.patch(self.url, {"pending_requests": 9}, format="json")

        self.assertEqual(self.count(), 0)


class MeUpdateTests(APITestCase):
    url = "/api/me/"

    def setUp(self):
        super().setUp()
        self.backend = Role.objects.create(name="Backend developer")
        self.designer = Role.objects.create(name="Designer")
        self.fintech = Interest.objects.create(name="Fintech")
        self.python = Skill.objects.create(name="Python")
        self.react = Skill.objects.create(name="React")
        self.user = self.login(make_user("netid@rutgers.edu", preferred_roles=[self.designer]))
        UserSkill.objects.create(user=self.user, skill=self.react)

    def patch(self, data):
        return self.client.patch(self.url, data, format="json")

    def test_line_breaks_in_names_become_spaces(self):
        body = self.patch({"display_name": "Scarlet\nKnight", "major": "Computer\r\nScience", "bio": "Hi\nthere"}).json()

        self.assertEqual((body["display_name"], body["major"]), ("Scarlet Knight", "Computer Science"))
        self.assertEqual(body["bio"], "Hi\nthere")

    def test_updates_profile_fields(self):
        response = self.patch(
            {
                "display_name": "Scarlet Knight",
                "bio": "Looking for a HackRU team",
                "open_to_requests": False,
                "availability": ["weekday_evening", "weekend_afternoon"],
                "commitment": "partial",
            }
        )

        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertEqual(self.user.display_name, "Scarlet Knight")
        self.assertEqual(self.user.bio, "Looking for a HackRU team")
        self.assertFalse(self.user.open_to_requests)
        self.assertEqual(self.user.availability, ["weekday_evening", "weekend_afternoon"])
        self.assertEqual(self.user.commitment, "partial")
        self.assertEqual(response.json()["display_name"], "Scarlet Knight")

    def test_replaces_roles_and_interests_by_slug(self):
        response = self.patch({"preferred_roles": ["backend-developer"], "interests": ["fintech"]})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(list(self.user.preferred_roles.all()), [self.backend])
        self.assertEqual(list(self.user.interests.all()), [self.fintech])

    def test_replaces_skills(self):
        response = self.patch({"skills": [{"skill": "python", "proficiency": "beginner"}]})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            list(self.user.user_skills.values_list("skill__slug", "proficiency")),
            [("python", "beginner")],
        )
        self.assertEqual(response.json()["skills"], [{"skill": {"slug": "python", "name": "Python"}, "proficiency": "beginner"}])

    def test_leaves_omitted_fields_untouched(self):
        self.patch({"bio": "Updated"})

        self.assertEqual(list(self.user.preferred_roles.all()), [self.designer])
        self.assertEqual(self.user.user_skills.count(), 1)

    def test_rejects_unknown_slug(self):
        response = self.patch({"preferred_roles": ["astronaut"]})

        self.assertEqual(response.status_code, 400)
        self.assertIn("preferred_roles", response.json())

    def test_rejects_duplicate_skills(self):
        response = self.patch(
            {"skills": [{"skill": "python", "proficiency": "beginner"}, {"skill": "python", "proficiency": "advanced"}]}
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.user.user_skills.get().skill, self.react)

    def test_rejects_invalid_availability(self):
        response = self.patch({"availability": ["whenever"]})

        self.assertEqual(response.status_code, 400)
        self.assertIn("availability", response.json())

    def test_email_cannot_be_changed(self):
        self.patch({"email": "other@rutgers.edu"})

        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "netid@rutgers.edu")

    def test_requires_authentication(self):
        self.client.logout()

        self.assertEqual(self.patch({"bio": "x"}).status_code, 401)


class MajorAndYearTests(APITestCase):
    def setUp(self):
        super().setUp()
        self.user = self.login(make_user())

    def test_updates_major_and_year(self):
        response = self.client.patch("/api/me/", {"major": "Computer Science", "year": "senior"}, format="json")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["major"], "Computer Science")
        self.assertEqual(response.json()["year"], "senior")

    def test_rejects_unknown_year(self):
        self.assertEqual(self.client.patch("/api/me/", {"year": "super senior"}, format="json").status_code, 400)

    def test_public_profile_shows_major_and_year(self):
        other = make_user(major="Design", year="grad")

        body = self.client.get(f"/api/users/{other.id}/").json()

        self.assertEqual((body["major"], body["year"]), ("Design", "grad"))


class InterestedEventsTests(APITestCase):
    def setUp(self):
        super().setUp()
        from core.testing import make_event

        self.user = self.login(make_user())
        self.hackru = make_event(name="HackRU Spring")
        self.princeton = make_event(name="HackPrinceton Spring")

    def test_sets_interested_hackathons_by_slug(self):
        response = self.client.patch(
            "/api/me/", {"interested_events": ["hackru-spring", "hackprinceton-spring"]}, format="json"
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            sorted(event["slug"] for event in response.json()["interested_events"]),
            ["hackprinceton-spring", "hackru-spring"],
        )
        self.assertEqual(self.user.interested_events.count(), 2)

    def test_rejects_unknown_event(self):
        self.assertEqual(self.client.patch("/api/me/", {"interested_events": ["nope"]}, format="json").status_code, 400)

    def test_public_profile_lists_interested_hackathons(self):
        other = make_user()
        other.interested_events.set([self.hackru])

        body = self.client.get(f"/api/users/{other.id}/").json()

        self.assertEqual(body["interested_events"], [{"slug": "hackru-spring", "name": "HackRU Spring"}])


class CommitmentChoicesTests(APITestCase):
    def test_commitment_is_full_or_partial(self):
        self.login(make_user())

        self.assertEqual(self.client.patch("/api/me/", {"commitment": "full"}, format="json").status_code, 200)
        self.assertEqual(self.client.patch("/api/me/", {"commitment": "partial"}, format="json").status_code, 200)
        self.assertEqual(self.client.patch("/api/me/", {"commitment": "full_event"}, format="json").status_code, 400)
