from datetime import timedelta

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from catalog.models import Interest, Role, Skill
from connections.models import ConnectionRequest
from core.testing import APITestCase, make_event, make_opportunity, make_user, throttle_rates
from opportunities.models import Opportunity, OpportunityRole, OpportunitySkill
from safety.models import Block


class OpportunityFixtures:
    def make_catalog(self):
        self.backend = Role.objects.create(name="Backend developer")
        self.designer = Role.objects.create(name="Designer")
        self.python = Skill.objects.create(name="Python")
        self.figma = Skill.objects.create(name="Figma")
        self.ai = Interest.objects.create(name="AI")


class OpportunityBrowseTests(OpportunityFixtures, APITestCase):
    url = "/api/opportunities/"

    def setUp(self):
        super().setUp()
        self.make_catalog()
        self.viewer = self.login(make_user())

    def browse(self, **params):
        response = self.client.get(self.url, params)
        self.assertEqual(response.status_code, 200)
        return response.json()

    def titles(self, **params):
        return {item["title"] for item in self.browse(**params)["results"]}

    def test_lists_active_opportunities_with_details(self):
        event = make_event(name="HackRU Fall")
        owner = make_user(display_name="Jane Doe", major="Computer Science", year="senior")
        opportunity = make_opportunity(owner=owner, event=event, interests=[self.ai])
        role = OpportunityRole.objects.create(opportunity=opportunity, role=self.backend, notes="Django")
        OpportunitySkill.objects.create(opportunity=opportunity, skill=self.python, requirement_type="required")
        ConnectionRequest.objects.create(
            opportunity=opportunity, opportunity_role=role, kind="join", sender=make_user(), recipient=owner, status="accepted"
        )

        body = self.browse()

        self.assertEqual(body["count"], 1)
        item = body["results"][0]
        self.assertEqual(item["id"], str(opportunity.id))
        self.assertEqual(item["title"], opportunity.title)
        self.assertEqual(item["description"], opportunity.description)
        self.assertEqual(item["opportunity_type"], "hackathon")
        self.assertEqual(item["event"], {"slug": "hackru-fall", "name": "HackRU Fall"})
        self.assertEqual(
            item["owner"],
            {
                "id": str(owner.id), "display_name": "Jane Doe", "major": "Computer Science", "year": "senior",
                "avatar_url": None,
            },
        )
        self.assertEqual(item["availability"], opportunity.availability)
        self.assertEqual(item["commitment"], "full")
        self.assertEqual(item["interests"], [{"slug": "ai", "name": "AI"}])
        self.assertEqual(
            item["roles"],
            [{"role": {"slug": "backend-developer", "name": "Backend developer"}, "notes": "Django"}],
        )
        self.assertEqual((item["team_capacity"], item["confirmed"], item["spots_remaining"]), (4, 2, 2))
        self.assertEqual(item["skills"], [{"skill": {"slug": "python", "name": "Python"}, "requirement_type": "required"}])
        self.assertEqual(item["status"], "open")
        self.assertFalse(item["is_owner"])
        self.assertIn("expires_at", item)
        self.assertIn("created_at", item)

    def test_shows_when_a_post_was_published(self):
        published_at = timezone.now() - timedelta(days=1)
        make_opportunity(published_at=published_at)

        for sort in ("newest", "best_match"):
            with self.subTest(sort=sort):
                item = self.browse(sort=sort)["results"][0]
                self.assertEqual(parse_datetime(item["published_at"]), published_at)

    def test_query_count_does_not_grow_with_the_page(self):
        def queries(sort):
            with CaptureQueriesContext(connection) as captured:
                self.browse(sort=sort)
            return len(captured)

        make_opportunity()
        self.browse()  # records last_seen_at
        for sort in ("newest", "best_match"):
            with self.subTest(sort=sort):
                before = queries(sort)
                for _ in range(3):
                    make_opportunity()
                self.assertEqual(queries(sort), before)

    def test_excludes_inactive_and_hidden_opportunities(self):
        make_opportunity(title="Visible")
        make_opportunity(title="Closed").close(Opportunity.CloseReason.OWNER_CLOSED)
        make_opportunity(title="Past expiry", expires_at=timezone.now() - timedelta(minutes=1))
        make_opportunity(title="Owner deleting", owner=make_user(deletion_scheduled_for=timezone.now() + timedelta(days=1)))
        make_opportunity(title="Owner disabled", owner=make_user(is_active=False))
        blocked = make_opportunity(title="Blocked by viewer")
        Block.objects.create(blocker=self.viewer, blocked=blocked.owner)
        blocker = make_opportunity(title="Owner blocked viewer")
        Block.objects.create(blocker=blocker.owner, blocked=self.viewer)

        self.assertEqual(self.titles(), {"Visible"})

    def test_newest_first_when_sorted_by_newest(self):
        make_opportunity(title="Older")
        make_opportunity(title="Newer")

        self.assertEqual([item["title"] for item in self.browse(sort="newest")["results"]], ["Newer", "Older"])

    def test_filters_by_event(self):
        event = make_event(name="HackRU Fall")
        make_opportunity(title="At HackRU", event=event)
        make_opportunity(title="Personal", opportunity_type="personal_project")

        self.assertEqual(self.titles(event="hackru-fall"), {"At HackRU"})

    def test_filters_by_role(self):
        wants_backend = make_opportunity(title="Needs backend")
        OpportunityRole.objects.create(opportunity=wants_backend, role=self.backend)
        wants_designer = make_opportunity(title="Needs designer")
        OpportunityRole.objects.create(opportunity=wants_designer, role=self.designer)

        self.assertEqual(self.titles(role="designer"), {"Needs designer"})

    def test_filters_by_skill(self):
        python = make_opportunity(title="Python project")
        OpportunitySkill.objects.create(opportunity=python, skill=self.python)
        make_opportunity(title="Other")

        self.assertEqual(self.titles(skill="python"), {"Python project"})

    def test_filters_by_type(self):
        make_opportunity(title="Hackathon")
        make_opportunity(title="Research", opportunity_type="research")

        self.assertEqual(self.titles(type="research"), {"Research"})

    def test_project_type_includes_class_and_personal_projects(self):
        make_opportunity(title="Class project", opportunity_type="class_project")
        make_opportunity(title="Personal project", opportunity_type="personal_project")
        make_opportunity(title="Hackathon")
        make_opportunity(title="Research", opportunity_type="research")

        self.assertEqual(self.titles(type="project"), {"Class project", "Personal project"})
        self.assertEqual(self.titles(type="class_project"), {"Class project"})

    def test_search_matches_title_description_role_and_skill(self):
        make_opportunity(title="Climate dashboard")
        make_opportunity(title="Second", description="We are building a climate model")
        by_role = make_opportunity(title="Third")
        OpportunityRole.objects.create(opportunity=by_role, role=self.designer)
        by_skill = make_opportunity(title="Fourth")
        OpportunitySkill.objects.create(opportunity=by_skill, skill=self.figma)
        make_opportunity(title="Unrelated")

        self.assertEqual(self.titles(q="climate"), {"Climate dashboard", "Second"})
        self.assertEqual(self.titles(q="design"), {"Third"})
        self.assertEqual(self.titles(q="figma"), {"Fourth"})

    def test_matching_several_roles_returns_opportunity_once(self):
        opportunity = make_opportunity(title="Both")
        OpportunityRole.objects.create(opportunity=opportunity, role=self.backend)
        OpportunityRole.objects.create(opportunity=opportunity, role=self.designer)

        self.assertEqual(self.browse(q="e")["count"], 1)

    def test_own_opportunities_are_marked(self):
        make_opportunity(owner=self.viewer)

        self.assertTrue(self.browse()["results"][0]["is_owner"])

    def test_requires_authentication(self):
        self.client.logout()

        self.assertEqual(self.client.get(self.url).status_code, 401)


class OpportunityCreateTests(OpportunityFixtures, APITestCase):
    url = "/api/opportunities/"

    def setUp(self):
        super().setUp()
        self.make_catalog()
        self.owner = self.login(make_user())
        self.event = make_event(name="HackRU Fall")

    def payload(self, **overrides):
        data = {
            "title": "HackRU Teammates Needed",
            "description": "Building an AI study buddy.",
            "opportunity_type": "hackathon",
            "event": "hackru-fall",
            "availability": ["weekend_morning", "weekend_afternoon"],
            "commitment": "full",
            "interests": ["ai"],
            "roles": [{"role": "backend-developer", "notes": "Django or FastAPI"}, {"role": "designer"}],
            "team_capacity": 3,
            "skills": [
                {"skill": "python", "requirement_type": "required"},
                {"skill": "figma", "requirement_type": "preferred"},
            ],
            "expires_at": (timezone.now() + timedelta(days=3)).isoformat(),
        }
        data.update(overrides)
        return data

    def post(self, **overrides):
        return self.client.post(self.url, self.payload(**overrides), format="json")

    def test_creates_opportunity_owned_by_requester(self):
        response = self.post()

        self.assertEqual(response.status_code, 201, response.json())
        opportunity = Opportunity.objects.get()
        self.assertEqual(opportunity.owner, self.owner)
        self.assertEqual(opportunity.event, self.event)
        self.assertEqual(opportunity.status, "open")
        self.assertEqual(list(opportunity.interests.values_list("slug", flat=True)), ["ai"])
        self.assertEqual(
            sorted(opportunity.roles.values_list("role__slug", "notes")),
            [("backend-developer", "Django or FastAPI"), ("designer", "")],
        )
        self.assertEqual(
            sorted(opportunity.opportunity_skills.values_list("skill__slug", "requirement_type")),
            [("figma", "preferred"), ("python", "required")],
        )
        body = response.json()
        self.assertEqual(body["id"], str(opportunity.id))
        self.assertTrue(body["is_owner"])
        self.assertEqual(len(body["roles"]), 2)
        self.assertEqual((body["team_capacity"], body["confirmed"], body["spots_remaining"]), (3, 1, 2))

    def test_line_breaks_in_the_title_become_spaces(self):
        response = self.post(title="HackRU\nteam  needed", description="Line one\nLine two")

        self.assertEqual(response.status_code, 201, response.json())
        self.assertEqual(response.json()["title"], "HackRU team needed")
        self.assertEqual(response.json()["description"], "Line one\nLine two")

    def test_records_funnel_event(self):
        from analytics.models import FunnelEvent

        self.post()

        event = FunnelEvent.objects.get()
        self.assertEqual(event.event_type, "opportunity_created")
        self.assertEqual(event.user, self.owner)
        self.assertEqual(event.opportunity, Opportunity.objects.get())

    @throttle_rates(opportunity_create="2/day")
    def test_new_posts_and_drafts_are_rate_limited(self):
        self.assertEqual(self.post().status_code, 201)
        self.assertEqual(self.post(draft=True).status_code, 201)

        self.assertEqual(self.post().status_code, 429)
        self.assertEqual(self.client.get(self.url).status_code, 200)

    def test_event_is_optional(self):
        response = self.post(event=None, opportunity_type="personal_project")

        self.assertEqual(response.status_code, 201)
        self.assertIsNone(Opportunity.objects.get().event)

    def test_requires_at_least_one_role(self):
        self.assertEqual(self.post(roles=[]).status_code, 400)

    def test_rejects_duplicate_roles(self):
        response = self.post(roles=[{"role": "designer"}, {"role": "designer", "notes": "again"}])

        self.assertEqual(response.status_code, 400)
        self.assertFalse(Opportunity.objects.exists())

    def test_rejects_duplicate_skills(self):
        response = self.post(skills=[{"skill": "python"}, {"skill": "python", "requirement_type": "required"}])

        self.assertEqual(response.status_code, 400)

    def test_rejects_unknown_slugs(self):
        self.assertEqual(self.post(roles=[{"role": "astronaut"}]).status_code, 400)
        self.assertEqual(self.post(event="no-such-event").status_code, 400)

    def test_rejects_past_or_distant_expiry(self):
        self.assertEqual(self.post(expires_at=(timezone.now() - timedelta(hours=1)).isoformat()).status_code, 400)
        self.assertEqual(self.post(event=None, expires_at=(timezone.now() + timedelta(days=45)).isoformat()).status_code, 400)

    def test_rejects_expiry_after_event_recruiting_deadline(self):
        response = self.post(expires_at=(self.event.recruiting_ends_at + timedelta(hours=1)).isoformat())

        self.assertEqual(response.status_code, 400)
        self.assertIn("expires_at", response.json())

    def test_rejects_event_no_longer_recruiting(self):
        now = timezone.now()
        make_event(name="Started", starts_at=now - timedelta(hours=1), ends_at=now + timedelta(days=1), recruiting_ends_at=now - timedelta(hours=1))

        response = self.post(event="started", expires_at=(now + timedelta(hours=5)).isoformat())

        self.assertEqual(response.status_code, 400)
        self.assertIn("event", response.json())

    def test_rejects_invalid_availability(self):
        self.assertEqual(self.post(availability=["sometime"]).status_code, 400)

    def test_rejects_invalid_team_capacity(self):
        self.assertEqual(self.post(team_capacity=1).status_code, 400)
        self.assertEqual(self.post(team_capacity=13).status_code, 400)

    def test_team_capacity_defaults_to_four(self):
        payload = self.payload()
        del payload["team_capacity"]

        self.assertEqual(self.client.post(self.url, payload, format="json").json()["team_capacity"], 4)

    def test_requires_authentication(self):
        self.client.logout()

        self.assertEqual(self.post().status_code, 401)


class OpportunityDetailTests(OpportunityFixtures, APITestCase):
    def setUp(self):
        super().setUp()
        self.make_catalog()
        self.viewer = self.login(make_user())
        self.opportunity = make_opportunity()
        OpportunityRole.objects.create(opportunity=self.opportunity, role=self.backend)

    def get(self, opportunity=None):
        return self.client.get(f"/api/opportunities/{(opportunity or self.opportunity).id}/")

    def test_returns_active_opportunity(self):
        response = self.get()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["id"], str(self.opportunity.id))
        self.assertEqual(response.json()["confirmed"], 1)

    def test_closed_opportunity_hidden_from_others(self):
        self.opportunity.close(Opportunity.CloseReason.OWNER_CLOSED)

        self.assertEqual(self.get().status_code, 404)

    def test_owner_can_view_closed_opportunity(self):
        self.opportunity.close(Opportunity.CloseReason.FILLED)
        self.login(self.opportunity.owner)

        response = self.get()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "closed")
        self.assertEqual(response.json()["close_reason"], "filled")

    def test_request_participant_can_view_closed_opportunity(self):
        ConnectionRequest.objects.create(
            opportunity=self.opportunity, kind="join", sender=self.viewer, recipient=self.opportunity.owner, status="accepted"
        )
        self.opportunity.close(Opportunity.CloseReason.FILLED)

        self.assertEqual(self.get().status_code, 200)

    def test_hidden_when_blocked(self):
        Block.objects.create(blocker=self.opportunity.owner, blocked=self.viewer)

        self.assertEqual(self.get().status_code, 404)

    def test_requires_authentication(self):
        self.client.logout()

        self.assertEqual(self.get().status_code, 401)


class OpportunityUpdateTests(OpportunityFixtures, APITestCase):
    def setUp(self):
        super().setUp()
        self.make_catalog()
        self.owner = self.login(make_user())
        self.opportunity = make_opportunity(owner=self.owner, interests=[self.ai])
        self.backend_role = OpportunityRole.objects.create(opportunity=self.opportunity, role=self.backend)
        OpportunitySkill.objects.create(opportunity=self.opportunity, skill=self.python)

    def patch(self, data):
        return self.client.patch(f"/api/opportunities/{self.opportunity.id}/", data, format="json")

    def accept_for(self, role):
        return ConnectionRequest.objects.create(
            opportunity=self.opportunity, opportunity_role=role, kind="join", sender=make_user(), recipient=self.owner, status="accepted"
        )

    def test_owner_updates_details(self):
        expires_at = timezone.now() + timedelta(days=5)

        response = self.patch({"title": "New title", "description": "New description", "expires_at": expires_at.isoformat()})

        self.assertEqual(response.status_code, 200)
        self.opportunity.refresh_from_db()
        self.assertEqual(self.opportunity.title, "New title")
        self.assertEqual(self.opportunity.description, "New description")
        self.assertEqual(self.opportunity.expires_at, expires_at)

    def test_updates_existing_roles_and_adds_new_ones(self):
        response = self.patch({"roles": [{"role": "backend-developer", "notes": "Django"}, {"role": "designer"}]})

        self.assertEqual(response.status_code, 200)
        self.backend_role.refresh_from_db()
        self.assertEqual(self.backend_role.notes, "Django")
        self.assertEqual(sorted(self.opportunity.roles.values_list("role__slug", flat=True)), ["backend-developer", "designer"])

    def test_removes_roles_left_out(self):
        OpportunityRole.objects.create(opportunity=self.opportunity, role=self.designer)

        response = self.patch({"roles": [{"role": "backend-developer"}]})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(list(self.opportunity.roles.values_list("role__slug", flat=True)), ["backend-developer"])

    def test_keeps_accepted_requests_linked_to_their_role(self):
        accepted = self.accept_for(self.backend_role)

        self.patch({"roles": [{"role": "backend-developer", "notes": "Updated"}]})

        accepted.refresh_from_db()
        self.assertEqual(accepted.opportunity_role, self.backend_role)

    def test_changes_team_capacity(self):
        response = self.patch({"team_capacity": 6})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["spots_remaining"], 5)

    def test_cannot_shrink_capacity_below_confirmed_team(self):
        self.accept_for(self.backend_role)
        self.accept_for(self.backend_role)

        response = self.patch({"team_capacity": 2})

        self.assertEqual(response.status_code, 400)
        self.assertIn("team_capacity", response.json())

    def test_shrinking_capacity_to_the_confirmed_team_closes_the_post_as_filled(self):
        self.accept_for(self.backend_role)
        pending = ConnectionRequest.objects.create(
            opportunity=self.opportunity, kind="join", sender=make_user(), recipient=self.owner
        )

        body = self.patch({"team_capacity": 2}).json()

        self.assertEqual((body["status"], body["close_reason"]), ("closed", "filled"))
        self.assertEqual((body["spots_remaining"], body["pending_requests"]), (0, 0))
        pending.refresh_from_db()
        self.assertEqual(pending.status, "expired")

    def test_removing_a_role_keeps_its_members_on_the_team(self):
        accepted = self.accept_for(self.backend_role)

        response = self.patch({"roles": [{"role": "designer"}]})

        self.assertEqual(response.status_code, 200)
        accepted.refresh_from_db()
        self.assertEqual(accepted.status, "accepted")
        self.assertIsNone(accepted.opportunity_role)

    def test_replaces_skills_and_interests(self):
        response = self.patch({"skills": [{"skill": "figma", "requirement_type": "required"}], "interests": []})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(list(self.opportunity.opportunity_skills.values_list("skill__slug", "requirement_type")), [("figma", "required")])
        self.assertFalse(self.opportunity.interests.exists())

    def test_validation_still_applies(self):
        response = self.patch({"expires_at": (timezone.now() + timedelta(days=45)).isoformat()})

        self.assertEqual(response.status_code, 400)

    def test_non_owner_is_forbidden(self):
        self.login(make_user())

        self.assertEqual(self.patch({"title": "Hijacked"}).status_code, 403)
        self.opportunity.refresh_from_db()
        self.assertNotEqual(self.opportunity.title, "Hijacked")

    def test_closed_opportunity_cannot_be_edited(self):
        self.opportunity.close(Opportunity.CloseReason.OWNER_CLOSED)

        self.assertEqual(self.patch({"title": "Too late"}).status_code, 409)

    def test_requires_authentication(self):
        self.client.logout()

        self.assertEqual(self.patch({"title": "x"}).status_code, 401)


class OpportunityCloseTests(APITestCase):
    def setUp(self):
        super().setUp()
        self.owner = self.login(make_user())
        self.opportunity = make_opportunity(owner=self.owner)

    def close(self):
        return self.client.post(f"/api/opportunities/{self.opportunity.id}/close/")

    def test_owner_closes_opportunity(self):
        response = self.close()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "closed")
        self.opportunity.refresh_from_db()
        self.assertEqual(self.opportunity.status, "closed")
        self.assertEqual(self.opportunity.close_reason, "owner_closed")

    def test_keeps_pending_requests_reviewable(self):
        pending = ConnectionRequest.objects.create(opportunity=self.opportunity, kind="join", sender=make_user(), recipient=self.owner)
        accepted = ConnectionRequest.objects.create(
            opportunity=self.opportunity, kind="join", sender=make_user(), recipient=self.owner, status="accepted"
        )

        self.close()

        pending.refresh_from_db()
        accepted.refresh_from_db()
        self.assertEqual(pending.status, "pending")
        self.assertEqual(accepted.status, "accepted")

    def test_owner_can_still_accept_pending_requests_after_closing(self):
        pending = ConnectionRequest.objects.create(opportunity=self.opportunity, kind="join", sender=make_user(), recipient=self.owner)
        self.close()

        response = self.client.post(f"/api/requests/{pending.id}/accept/")

        self.assertEqual(response.status_code, 200)

    def test_closed_post_takes_no_new_requests(self):
        self.close()
        self.login(make_user())

        response = self.client.post("/api/requests/", {"opportunity": str(self.opportunity.id)}, format="json")

        self.assertEqual(response.status_code, 400)

    def test_records_funnel_event(self):
        from analytics.models import FunnelEvent

        self.close()

        event = FunnelEvent.objects.get(event_type="opportunity_closed")
        self.assertEqual(event.opportunity, self.opportunity)
        self.assertEqual(event.metadata, {"reason": "owner_closed"})

    def test_non_owner_is_forbidden(self):
        self.login(make_user())

        self.assertEqual(self.close().status_code, 403)
        self.opportunity.refresh_from_db()
        self.assertEqual(self.opportunity.status, "open")

    def test_already_closed_is_conflict(self):
        self.opportunity.close(Opportunity.CloseReason.FILLED)

        self.assertEqual(self.close().status_code, 409)

    def test_requires_authentication(self):
        self.client.logout()

        self.assertEqual(self.close().status_code, 401)


class MyOpportunitiesTests(APITestCase):
    url = "/api/opportunities/mine/"

    def setUp(self):
        super().setUp()
        self.owner = self.login(make_user())

    def test_lists_own_opportunities_in_any_state_newest_first(self):
        make_opportunity(owner=self.owner, title="Closed").close(Opportunity.CloseReason.FILLED)
        make_opportunity(owner=self.owner, title="Expired", expires_at=timezone.now() - timedelta(hours=1))
        make_opportunity(owner=self.owner, title="Open")
        make_opportunity(title="Someone else's")

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["title"] for item in response.json()["results"]], ["Open", "Expired", "Closed"])

    def test_filters_by_status(self):
        make_opportunity(owner=self.owner, title="Closed").close(Opportunity.CloseReason.FILLED)
        make_opportunity(owner=self.owner, title="Open")

        response = self.client.get(self.url, {"status": "closed"})

        self.assertEqual([item["title"] for item in response.json()["results"]], ["Closed"])

    def test_requires_authentication(self):
        self.client.logout()

        self.assertEqual(self.client.get(self.url).status_code, 401)


class OpportunityBrowseMoreFiltersTests(OpportunityFixtures, APITestCase):
    url = "/api/opportunities/"

    def setUp(self):
        super().setUp()
        self.make_catalog()
        self.login(make_user())

    def titles(self, **params):
        response = self.client.get(self.url, params)
        self.assertEqual(response.status_code, 200)
        return {item["title"] for item in response.json()["results"]}

    def test_filters_by_interest(self):
        make_opportunity(title="AI project", interests=[self.ai])
        make_opportunity(title="Other")

        self.assertEqual(self.titles(interest="ai"), {"AI project"})

    def test_filters_by_commitment(self):
        make_opportunity(title="Weekend sprint", commitment="full")
        make_opportunity(title="Side project", commitment="partial")

        self.assertEqual(self.titles(commitment="partial"), {"Side project"})


class OpportunityBrowseEventStatusTests(APITestCase):
    def test_filters_by_event_status(self):
        now = timezone.now()
        upcoming = make_event(name="Upcoming")
        ongoing = make_event(
            name="Ongoing", starts_at=now - timedelta(hours=1), ends_at=now + timedelta(days=1),
            recruiting_ends_at=now + timedelta(hours=5),
        )
        make_opportunity(title="Before", event=upcoming)
        make_opportunity(title="During", event=ongoing, expires_at=now + timedelta(hours=4))
        make_opportunity(title="No event", opportunity_type="personal_project")
        self.login(make_user())

        titles = {item["title"] for item in self.client.get("/api/opportunities/", {"status": "upcoming"}).json()["results"]}

        self.assertEqual(titles, {"Before"})


class OpportunityDesignFieldsTests(OpportunityFixtures, APITestCase):
    url = "/api/opportunities/"

    def setUp(self):
        super().setUp()
        self.make_catalog()
        self.login(make_user())

    def payload(self, **overrides):
        data = {
            "title": "HackRU Spring Teammates Needed",
            "opportunity_type": "hackathon",
            "commitment": "full",
            "roles": [{"role": "backend-developer"}],
            "interests": ["ai"],
            "location_type": "virtual",
            "project_ideas": "An AI study buddy",
            "required_availability": "Available for the full HackRU weekend.",
            "expires_at": (timezone.now() + timedelta(days=3)).isoformat(),
        }
        data.update(overrides)
        return data

    def test_creates_post_with_design_fields_and_no_description(self):
        response = self.client.post(self.url, self.payload(), format="json")

        self.assertEqual(response.status_code, 201, response.json())
        body = response.json()
        self.assertEqual(body["location_type"], "virtual")
        self.assertEqual(body["project_ideas"], "An AI study buddy")
        self.assertEqual(body["required_availability"], "Available for the full HackRU weekend.")
        self.assertEqual(body["description"], "")
        self.assertEqual(body["interests"], [{"slug": "ai", "name": "AI"}])

    def test_location_defaults_to_in_person(self):
        body = self.client.post(self.url, self.payload(location_type=None) | {"location_type": "in_person"}, format="json").json()
        payload = self.payload()
        del payload["location_type"]

        self.assertEqual(self.client.post(self.url, payload, format="json").json()["location_type"], "in_person")
        self.assertEqual(body["location_type"], "in_person")

    def test_rejects_unknown_location(self):
        self.assertEqual(self.client.post(self.url, self.payload(location_type="moon"), format="json").status_code, 400)

    def test_browse_filters_by_location(self):
        make_opportunity(title="Remote", location_type="virtual")
        make_opportunity(title="On campus")

        titles = {item["title"] for item in self.client.get(self.url, {"location": "virtual"}).json()["results"]}

        self.assertEqual(titles, {"Remote"})


class OpportunityReopenTests(APITestCase):
    def setUp(self):
        super().setUp()
        self.owner = self.login(make_user())
        self.opportunity = make_opportunity(owner=self.owner)

    def reopen(self):
        return self.client.post(f"/api/opportunities/{self.opportunity.id}/reopen/")

    def test_owner_reopens_a_post_they_closed(self):
        self.opportunity.close(Opportunity.CloseReason.OWNER_CLOSED)

        response = self.reopen()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "open")
        self.opportunity.refresh_from_db()
        self.assertEqual((self.opportunity.status, self.opportunity.close_reason, self.opportunity.closed_at), ("open", "", None))

    def test_open_post_cannot_be_reopened(self):
        self.assertEqual(self.reopen().status_code, 409)

    def test_cannot_reopen_after_the_recruiting_deadline(self):
        self.opportunity.close(Opportunity.CloseReason.OWNER_CLOSED)
        Opportunity.objects.filter(pk=self.opportunity.pk).update(expires_at=timezone.now() - timedelta(minutes=1))

        self.assertEqual(self.reopen().status_code, 409)

    def test_cannot_reopen_a_full_team(self):
        self.opportunity.team_capacity = 2
        self.opportunity.close(Opportunity.CloseReason.OWNER_CLOSED, save=False)
        self.opportunity.save()
        ConnectionRequest.objects.create(
            opportunity=self.opportunity, kind="join", sender=make_user(), recipient=self.owner, status="accepted"
        )

        self.assertEqual(self.reopen().status_code, 409)

    def test_only_posts_closed_by_the_owner_can_be_reopened(self):
        self.opportunity.close(Opportunity.CloseReason.MODERATION)

        self.assertEqual(self.reopen().status_code, 409)

    def test_non_owner_is_forbidden(self):
        self.opportunity.close(Opportunity.CloseReason.OWNER_CLOSED)
        ConnectionRequest.objects.create(opportunity=self.opportunity, kind="join", sender=self.login(make_user()), recipient=self.owner)

        self.assertEqual(self.reopen().status_code, 403)
