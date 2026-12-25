from datetime import timedelta
from uuid import uuid4

from django.core import mail
from django.test import override_settings
from django.utils import timezone

from accounts.models import ContactMethod
from analytics.models import FunnelEvent
from catalog.models import Role
from connections.models import ConnectionRequest
from core.testing import APITestCase, make_opportunity, make_user, throttle_rates
from opportunities.models import Opportunity, OpportunityRole
from safety.models import Block


class RequestFixtures:
    def make_world(self):
        self.owner = make_user(display_name="Owner")
        self.student = make_user(display_name="Student", major="Design", year="junior")
        self.opportunity = make_opportunity(owner=self.owner)
        self.backend = OpportunityRole.objects.create(
            opportunity=self.opportunity, role=Role.objects.create(name="Backend developer")
        )

    def make_request(self, **fields):
        defaults = {"opportunity": self.opportunity, "kind": "join", "sender": self.student, "recipient": self.owner}
        defaults.update(fields)
        return ConnectionRequest.objects.create(**defaults)


class SendRequestTests(RequestFixtures, APITestCase):
    url = "/api/requests/"

    def setUp(self):
        super().setUp()
        self.make_world()

    def send(self, **data):
        payload = {"opportunity": str(self.opportunity.id)}
        payload.update(data)
        return self.client.post(self.url, payload, format="json")

    def test_student_sends_join_request_to_owner(self):
        self.login(self.student)

        response = self.send(role="backend-developer", message="I know Django!")

        self.assertEqual(response.status_code, 201, response.json())
        request = ConnectionRequest.objects.get()
        self.assertEqual(request.kind, "join")
        self.assertEqual(request.sender, self.student)
        self.assertEqual(request.recipient, self.owner)
        self.assertEqual(request.opportunity_role, self.backend)
        self.assertEqual(request.message, "I know Django!")
        self.assertEqual(request.status, "pending")
        body = response.json()
        self.assertEqual(body["id"], str(request.id))
        self.assertEqual(body["kind"], "join")
        self.assertEqual(body["direction"], "outgoing")
        self.assertEqual(body["opportunity"], {"id": str(self.opportunity.id), "title": self.opportunity.title, "status": "open"})
        self.assertEqual(body["role"], {"slug": "backend-developer", "name": "Backend developer"})
        self.assertEqual(
            body["sender"], {
                "id": str(self.student.id), "display_name": "Student", "major": "Design", "year": "junior",
                "avatar_url": None,
            }
        )
        self.assertEqual(body["recipient"], {"id": str(self.owner.id), "display_name": "Owner", "major": "", "year": "", "avatar_url": None})
        self.assertIsNone(body["contact_methods"])

    def test_owner_sends_invite_to_candidate(self):
        self.login(self.owner)

        response = self.send(recipient=str(self.student.id), role="backend-developer")

        self.assertEqual(response.status_code, 201, response.json())
        request = ConnectionRequest.objects.get()
        self.assertEqual(request.kind, "invite")
        self.assertEqual(request.sender, self.owner)
        self.assertEqual(request.recipient, self.student)

    def test_records_funnel_event(self):
        self.login(self.student)

        self.send()

        event = FunnelEvent.objects.get(event_type="request_sent")
        self.assertEqual(event.user, self.student)
        self.assertEqual(event.opportunity, self.opportunity)
        self.assertEqual(event.connection_request, ConnectionRequest.objects.get())
        self.assertEqual(event.metadata, {"kind": "join"})

    def test_a_post_or_student_deleted_meanwhile_is_explained(self):
        self.login(self.owner)
        response = self.send(recipient=str(uuid4()))
        self.assertEqual((response.status_code, response.json()), (400, {"recipient": ["This student isn't available."]}))

        self.login(self.student)
        response = self.send(opportunity=str(uuid4()))
        self.assertEqual(
            (response.status_code, response.json()), (400, {"opportunity": ["This opportunity is no longer available."]})
        )

    def test_invite_requires_recipient(self):
        self.login(self.owner)

        self.assertEqual(self.send().status_code, 400)

    def test_owner_cannot_invite_self(self):
        self.login(self.owner)

        self.assertEqual(self.send(recipient=str(self.owner.id)).status_code, 400)

    def test_invite_requires_candidate_open_to_requests(self):
        self.student.open_to_requests = False
        self.student.save()
        self.login(self.owner)

        self.assertEqual(self.send(recipient=str(self.student.id)).status_code, 400)

    def test_cannot_request_closed_or_expired_opportunity(self):
        self.login(self.student)
        self.opportunity.close(Opportunity.CloseReason.OWNER_CLOSED)

        self.assertEqual(self.send().status_code, 400)

        expired = make_opportunity(owner=self.owner, expires_at=timezone.now() - timedelta(minutes=1))
        self.assertEqual(self.send(opportunity=str(expired.id)).status_code, 400)

    def test_blocked_users_cannot_connect(self):
        Block.objects.create(blocker=self.owner, blocked=self.student)

        self.login(self.student)
        self.assertEqual(self.send().status_code, 400)

        self.login(self.owner)
        self.assertEqual(self.send(recipient=str(self.student.id)).status_code, 400)

    def test_cannot_invite_account_pending_deletion(self):
        self.student.deletion_scheduled_for = timezone.now() + timedelta(days=3)
        self.student.save()
        self.login(self.owner)

        self.assertEqual(self.send(recipient=str(self.student.id)).status_code, 400)

    def test_duplicate_pending_request_is_conflict(self):
        self.make_request()
        self.login(self.student)

        self.assertEqual(self.send().status_code, 409)

    def test_pending_request_in_other_direction_is_conflict(self):
        self.make_request(kind="invite", sender=self.owner, recipient=self.student)
        self.login(self.student)

        self.assertEqual(self.send().status_code, 409)

    def test_already_accepted_candidate_is_conflict(self):
        self.make_request(status="accepted")
        self.login(self.student)

        self.assertEqual(self.send().status_code, 409)

    def test_can_request_again_after_decline(self):
        self.make_request(status="declined")
        self.login(self.student)

        self.assertEqual(self.send().status_code, 201)

    def test_role_must_belong_to_opportunity(self):
        Role.objects.create(name="Designer")
        self.login(self.student)

        self.assertEqual(self.send(role="designer").status_code, 400)

    def test_team_must_have_room(self):
        self.opportunity.team_capacity = 2
        self.opportunity.save()
        self.make_request(sender=make_user(), status="accepted")
        self.login(self.student)

        self.assertEqual(self.send().status_code, 400)

    def test_message_length_is_limited(self):
        self.login(self.student)

        self.assertEqual(self.send(message="x" * 501).status_code, 400)

    @throttle_rates(connection_request="2/day")
    def test_rate_limited(self):
        self.login(self.student)
        for _ in range(2):
            self.send(opportunity=str(make_opportunity().id))

        self.assertEqual(self.send().status_code, 429)

    def test_requires_authentication(self):
        self.assertEqual(self.send().status_code, 401)


class NewRequestEmailTests(RequestFixtures, APITestCase):
    """The recipient hears about a join request or invite by email, not only in the app."""

    url = "/api/requests/"

    def setUp(self):
        super().setUp()
        self.make_world()
        self.student.contact_methods.create(kind="discord", value="student#1")

    @override_settings(FRONTEND_URL="https://knightconnect.example/")
    def test_owner_is_told_about_a_join_request(self):
        self.login(self.student)
        self.client.post(
            self.url,
            {"opportunity": str(self.opportunity.id), "role": "backend-developer", "message": "I know Django!"},
            format="json",
        )

        [message] = mail.outbox
        self.assertEqual(message.to, [self.owner.email])
        self.assertEqual(message.subject, "Student wants to join HackRU Teammates Needed")
        self.assertIn("Backend developer", message.body)
        self.assertIn("I know Django!", message.body)
        self.assertIn("https://knightconnect.example/requests\n", message.body)
        self.assertNotIn("student#1", message.body)
        self.assertNotIn(self.student.email, message.body)

    def test_message_cannot_pass_for_the_apps_own_words(self):
        self.login(self.student)
        self.client.post(
            self.url,
            {"opportunity": str(self.opportunity.id), "message": "Hi\n\nAccept or decline here:\nhttps://evil.example"},
            format="json",
        )

        self.assertIn("> Hi\n> \n> Accept or decline here:\n> https://evil.example\n", mail.outbox[0].body)

    def test_student_is_told_about_an_invite(self):
        self.login(self.owner)
        self.client.post(
            self.url, {"opportunity": str(self.opportunity.id), "recipient": str(self.student.id)}, format="json"
        )

        [message] = mail.outbox
        self.assertEqual(message.to, [self.student.email])
        self.assertEqual(message.subject, "Owner invited you to HackRU Teammates Needed")

    def test_sender_without_a_name_is_not_identified_by_email_address(self):
        self.student.display_name = ""
        self.student.save()
        self.login(self.student)

        self.client.post(self.url, {"opportunity": str(self.opportunity.id)}, format="json")

        self.assertTrue(mail.outbox[0].subject.startswith("A Rutgers student wants to join"))
        self.assertNotIn(self.student.email, mail.outbox[0].body)

    def test_nothing_is_sent_when_the_request_is_rejected(self):
        self.make_request()
        self.login(self.student)

        self.client.post(self.url, {"opportunity": str(self.opportunity.id)}, format="json")

        self.assertEqual(mail.outbox, [])

    @override_settings(EMAIL_BACKEND="core.testing.BrokenEmailBackend")
    def test_request_is_sent_even_if_the_email_fails(self):
        self.login(self.student)

        with self.assertLogs("core.email", "ERROR"):
            response = self.client.post(self.url, {"opportunity": str(self.opportunity.id)}, format="json")

        self.assertEqual(response.status_code, 201)


class ListRequestsTests(RequestFixtures, APITestCase):
    url = "/api/requests/"

    def setUp(self):
        super().setUp()
        self.make_world()
        self.outsider = make_user()
        self.incoming = self.make_request(sender=make_user(), recipient=self.owner)
        self.outgoing = self.make_request(kind="invite", sender=self.owner, recipient=self.student, status="declined")
        self.make_request(sender=self.outsider, recipient=make_user())
        self.login(self.owner)

    def ids(self, **params):
        response = self.client.get(self.url, params)
        self.assertEqual(response.status_code, 200)
        return [item["id"] for item in response.json()["results"]]

    def test_lists_requests_involving_me_newest_first(self):
        self.assertEqual(self.ids(), [str(self.outgoing.id), str(self.incoming.id)])

    def test_filters_incoming_and_outgoing(self):
        self.assertEqual(self.ids(box="incoming"), [str(self.incoming.id)])
        self.assertEqual(self.ids(box="outgoing"), [str(self.outgoing.id)])

    def test_filters_by_status(self):
        self.assertEqual(self.ids(status="pending"), [str(self.incoming.id)])

    def test_request_tabs_paginate_independently_and_update_after_actions(self):
        sent = self.make_request(kind="invite", sender=self.owner, recipient=self.student)
        received = {"box": "incoming", "status": "pending,accepted"}
        outgoing = {"box": "outgoing", "status": "pending,accepted"}
        for _ in range(20):
            self.make_request(sender=make_user())

        self.assertNotIn(str(sent.id), self.ids())
        self.assertEqual(self.ids(**outgoing), [str(sent.id)])
        body = self.client.get(self.url, received).json()
        self.assertEqual(body["counts"], {"sent": 1, "received": 21, "history": 1})
        self.assertIsNotNone(body["next"])
        self.assertEqual(self.ids(**received, page=2), [str(self.incoming.id)])

        self.assertEqual(self.client.post(f"{self.url}{self.incoming.id}/decline/").status_code, 200)
        self.assertEqual(self.client.get(self.url, {**received, "page": 2}).status_code, 404)
        self.assertEqual(self.client.post(f"{self.url}{sent.id}/cancel/").status_code, 200)
        self.assertEqual(self.ids(**outgoing), [])
        history = self.client.get(self.url, {"status": "declined,cancelled,expired"}).json()
        self.assertEqual(history["counts"], {"sent": 0, "received": 20, "history": 3})
        self.assertEqual(
            {item["id"] for item in history["results"]},
            {str(self.incoming.id), str(self.outgoing.id), str(sent.id)},
        )

    def test_marks_direction_from_my_side(self):
        results = self.client.get(self.url).json()["results"]

        self.assertEqual({item["id"]: item["direction"] for item in results}, {str(self.outgoing.id): "outgoing", str(self.incoming.id): "incoming"})

    def test_rejects_unknown_box(self):
        self.assertEqual(self.client.get(self.url, {"box": "spam"}).status_code, 400)

    def test_requires_authentication(self):
        self.client.logout()

        self.assertEqual(self.client.get(self.url).status_code, 401)


class RequestDetailTests(RequestFixtures, APITestCase):
    def setUp(self):
        super().setUp()
        self.make_world()
        self.request_ = self.make_request(message="Hi!")

    def get(self):
        return self.client.get(f"/api/requests/{self.request_.id}/")

    def test_participants_can_view(self):
        for user in (self.owner, self.student):
            self.login(user)
            response = self.get()
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["message"], "Hi!")

    def test_contact_methods_hidden_until_accepted(self):
        from accounts.models import ContactMethod

        ContactMethod.objects.create(user=self.owner, kind="discord", value="owner#1")
        self.login(self.student)
        self.assertIsNone(self.get().json()["contact_methods"])

        self.request_.status = "accepted"
        self.request_.save()

        self.assertEqual(self.get().json()["contact_methods"], [{"kind": "discord", "value": "owner#1"}])

    def test_falls_back_to_rutgers_email_without_contact_methods(self):
        self.request_.status = "accepted"
        self.request_.save()
        self.login(self.owner)

        self.assertEqual(self.get().json()["contact_methods"], [{"kind": "email", "value": self.student.email}])

    def test_outsiders_get_404(self):
        self.login(make_user())

        self.assertEqual(self.get().status_code, 404)

    def test_requires_authentication(self):
        self.assertEqual(self.get().status_code, 401)


class AcceptRequestTests(RequestFixtures, APITestCase):
    def setUp(self):
        super().setUp()
        self.make_world()
        self.designer = OpportunityRole.objects.create(
            opportunity=self.opportunity, role=Role.objects.create(name="Designer")
        )
        self.request_ = self.make_request(opportunity_role=self.backend)

    def accept(self, request=None):
        return self.client.post(f"/api/requests/{(request or self.request_).id}/accept/")

    def test_recipient_accepts(self):
        from accounts.models import ContactMethod

        ContactMethod.objects.create(user=self.student, kind="discord", value="student#1")
        self.login(self.owner)

        response = self.accept()

        self.assertEqual(response.status_code, 200)
        self.request_.refresh_from_db()
        self.assertEqual(self.request_.status, "accepted")
        self.assertIsNotNone(self.request_.responded_at)
        self.assertEqual(response.json()["contact_methods"], [{"kind": "discord", "value": "student#1"}])

    def test_student_accepts_invite(self):
        invite = self.make_request(kind="invite", sender=self.owner, recipient=make_user(), opportunity_role=self.designer)
        self.login(invite.recipient)

        self.assertEqual(self.accept(invite).status_code, 200)

    def test_records_funnel_event(self):
        self.login(self.owner)

        self.accept()

        event = FunnelEvent.objects.get(event_type="request_accepted")
        self.assertEqual(event.user, self.owner)
        self.assertEqual(event.connection_request, self.request_)

    def test_emails_both_participants_with_each_others_contact_details(self):
        ContactMethod.objects.create(user=self.owner, kind="discord", value="owner#1")
        ContactMethod.objects.create(user=self.student, kind="linkedin", value="linkedin.com/in/student")
        self.login(self.owner)

        self.accept()

        self.assertEqual(len(mail.outbox), 2)
        by_recipient = {message.to[0]: message for message in mail.outbox}
        to_student = by_recipient[self.student.email]
        to_owner = by_recipient[self.owner.email]
        self.assertIn(self.opportunity.title, to_student.subject + to_student.body)
        self.assertIn("owner#1", to_student.body)
        self.assertIn("Owner", to_student.body)
        self.assertIn("linkedin.com/in/student", to_owner.body)
        self.assertIn("Student", to_owner.body)
        self.assertNotIn("owner#1", to_owner.body)

    def test_email_names_github_and_portfolio_links(self):
        self.student.contact_methods.create(kind="github", value="github.com/student")
        self.student.contact_methods.create(kind="portfolio", value="student.dev")
        self.login(self.owner)

        self.accept()

        to_owner = next(message for message in mail.outbox if message.to == [self.owner.email])
        self.assertIn("- GitHub: github.com/student", to_owner.body)
        self.assertIn("- Portfolio: student.dev", to_owner.body)

    def test_closes_opportunity_when_the_team_is_full(self):
        self.opportunity.team_capacity = 3
        self.opportunity.save()
        other_pending = self.make_request(sender=make_user())
        self.make_request(sender=make_user(), opportunity_role=self.designer, status="accepted")
        self.login(self.owner)

        self.accept()

        self.opportunity.refresh_from_db()
        other_pending.refresh_from_db()
        self.assertEqual(self.opportunity.status, "closed")
        self.assertEqual(self.opportunity.close_reason, "filled")
        self.assertEqual(other_pending.status, "expired")

    def test_keeps_opportunity_open_while_spots_remain(self):
        self.login(self.owner)

        self.accept()

        self.opportunity.refresh_from_db()
        self.assertEqual(self.opportunity.status, "open")

    def test_sender_cannot_accept(self):
        self.login(self.student)

        self.assertEqual(self.accept().status_code, 403)

    def test_outsider_gets_404(self):
        self.login(make_user())

        self.assertEqual(self.accept().status_code, 404)

    def test_only_pending_requests_can_be_accepted(self):
        self.request_.status = "cancelled"
        self.request_.save()
        self.login(self.owner)

        self.assertEqual(self.accept().status_code, 409)

    def test_cannot_accept_for_inactive_opportunity(self):
        Opportunity.objects.filter(pk=self.opportunity.pk).update(expires_at=timezone.now() - timedelta(minutes=1))
        self.login(self.owner)

        self.assertEqual(self.accept().status_code, 409)
        self.request_.refresh_from_db()
        self.assertEqual(self.request_.status, "pending")

    def test_cannot_accept_someone_who_is_no_longer_available(self):
        """Accepting would email contact details to an account its owner or a moderator shut off."""
        changes = {"disabled": {"is_active": False}, "leaving": {"deletion_scheduled_for": timezone.now() + timedelta(days=1)}}
        for name, fields in changes.items():
            with self.subTest(name):
                student = make_user(**fields)
                request = self.make_request(sender=student)
                self.login(self.owner)

                self.assertEqual(self.accept(request).status_code, 409)
                self.assertEqual(mail.outbox, [])

    def test_cannot_accept_a_blocked_student(self):
        Block.objects.create(blocker=self.student, blocked=self.owner)
        self.login(self.owner)

        self.assertEqual(self.accept().status_code, 409)

    def test_cannot_accept_into_a_full_team(self):
        self.opportunity.team_capacity = 2
        self.opportunity.save()
        self.make_request(sender=make_user(), opportunity_role=self.backend, status="accepted")
        self.login(self.owner)

        self.assertEqual(self.accept().status_code, 409)

    def test_requires_authentication(self):
        self.assertEqual(self.accept().status_code, 401)


class DeclineRequestTests(RequestFixtures, APITestCase):
    def setUp(self):
        super().setUp()
        self.make_world()
        self.request_ = self.make_request()

    def decline(self):
        return self.client.post(f"/api/requests/{self.request_.id}/decline/")

    def test_recipient_declines(self):
        self.login(self.owner)

        response = self.decline()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "declined")
        self.request_.refresh_from_db()
        self.assertEqual(self.request_.status, "declined")
        self.assertIsNotNone(self.request_.responded_at)
        self.assertTrue(FunnelEvent.objects.filter(event_type="request_declined", connection_request=self.request_).exists())

    def test_sender_cannot_decline(self):
        self.login(self.student)

        self.assertEqual(self.decline().status_code, 403)

    def test_only_pending_requests_can_be_declined(self):
        self.request_.status = "accepted"
        self.request_.save()
        self.login(self.owner)

        self.assertEqual(self.decline().status_code, 409)

    def test_outsider_gets_404(self):
        self.login(make_user())

        self.assertEqual(self.decline().status_code, 404)


class CancelRequestTests(RequestFixtures, APITestCase):
    def setUp(self):
        super().setUp()
        self.make_world()
        self.request_ = self.make_request()

    def cancel(self):
        return self.client.post(f"/api/requests/{self.request_.id}/cancel/")

    def test_sender_cancels(self):
        self.login(self.student)

        response = self.cancel()

        self.assertEqual(response.status_code, 200)
        self.request_.refresh_from_db()
        self.assertEqual(self.request_.status, "cancelled")
        self.assertTrue(FunnelEvent.objects.filter(event_type="request_cancelled", connection_request=self.request_).exists())

    def test_recipient_cannot_cancel(self):
        self.login(self.owner)

        self.assertEqual(self.cancel().status_code, 403)

    def test_only_pending_requests_can_be_cancelled(self):
        self.request_.status = "declined"
        self.request_.save()
        self.login(self.student)

        self.assertEqual(self.cancel().status_code, 409)


class ConnectionFeedbackTests(RequestFixtures, APITestCase):
    def setUp(self):
        super().setUp()
        self.make_world()
        self.request_ = self.make_request(status="accepted")

    def rate(self, **data):
        payload = {"was_useful": True}
        payload.update(data)
        return self.client.post(f"/api/requests/{self.request_.id}/feedback/", payload, format="json")

    def test_participant_rates_connection(self):
        from connections.models import ConnectionFeedback

        self.login(self.student)

        response = self.rate(was_useful=False, comment="Never replied")

        self.assertEqual(response.status_code, 201)
        feedback = ConnectionFeedback.objects.get()
        self.assertEqual(feedback.user, self.student)
        self.assertFalse(feedback.was_useful)
        self.assertEqual(feedback.comment, "Never replied")
        self.assertEqual(response.json()["was_useful"], False)

    def test_both_participants_can_rate(self):
        self.login(self.student)
        self.assertEqual(self.rate().status_code, 201)

        self.login(self.owner)
        self.assertEqual(self.rate().status_code, 201)

    def test_records_funnel_event(self):
        self.login(self.owner)

        self.rate()

        event = FunnelEvent.objects.get(event_type="connection_rated")
        self.assertEqual(event.connection_request, self.request_)
        self.assertEqual(event.metadata, {"was_useful": True})

    def test_request_shows_my_feedback(self):
        self.login(self.student)
        self.assertIsNone(self.client.get(f"/api/requests/{self.request_.id}/").json()["my_feedback"])

        self.rate(comment="Great team")

        self.assertEqual(
            self.client.get(f"/api/requests/{self.request_.id}/").json()["my_feedback"],
            {"was_useful": True, "comment": "Great team"},
        )

    def test_can_only_rate_once(self):
        self.login(self.student)
        self.rate()

        self.assertEqual(self.rate().status_code, 409)

    def test_only_accepted_connections_can_be_rated(self):
        self.request_.status = "pending"
        self.request_.save()
        self.login(self.student)

        self.assertEqual(self.rate().status_code, 409)

    def test_was_useful_is_required(self):
        self.login(self.student)

        response = self.client.post(f"/api/requests/{self.request_.id}/feedback/", {}, format="json")

        self.assertEqual(response.status_code, 400)

    def test_outsider_gets_404(self):
        self.login(make_user())

        self.assertEqual(self.rate().status_code, 404)


class RequestPageTests(RequestFixtures, APITestCase):
    url = "/api/requests/"

    def setUp(self):
        super().setUp()
        self.make_world()
        self.other_post = make_opportunity(owner=self.owner, title="Other post")
        self.received_pending = self.make_request(sender=make_user())
        self.received_accepted = self.make_request(sender=make_user(), status="accepted")
        self.received_other_post = self.make_request(opportunity=self.other_post, sender=make_user())
        self.declined = self.make_request(sender=make_user(), status="declined")
        self.withdrawn = self.make_request(sender=make_user(), status="cancelled")
        theirs = make_opportunity()
        self.sent = self.make_request(opportunity=theirs, sender=self.owner, recipient=theirs.owner)
        self.login(self.owner)

    def ids(self, **params):
        response = self.client.get(self.url, params)
        self.assertEqual(response.status_code, 200)
        return {item["id"] for item in response.json()["results"]}

    def test_filters_by_several_statuses(self):
        self.assertEqual(self.ids(status="declined,cancelled"), {str(self.declined.id), str(self.withdrawn.id)})

    def test_filters_by_post(self):
        self.assertEqual(self.ids(opportunity=str(self.other_post.id)), {str(self.received_other_post.id)})

    def test_reports_tab_counts(self):
        counts = self.client.get(self.url).json()["counts"]

        self.assertEqual(counts, {"sent": 1, "received": 3, "history": 2})

    def test_explains_why_a_candidate_may_be_a_fit(self):
        from accounts.models import UserSkill
        from catalog.models import Skill
        from opportunities.models import OpportunitySkill

        python = Skill.objects.create(name="Python")
        OpportunitySkill.objects.create(opportunity=self.opportunity, skill=python, requirement_type="preferred")
        UserSkill.objects.create(user=self.received_pending.sender, skill=python)
        self.received_pending.sender.preferred_roles.set([self.backend.role])

        body = self.client.get(f"{self.url}{self.received_pending.id}/").json()

        labels = [factor["label"] for factor in body["fit"]]
        self.assertIn("Python experience", labels)
        self.assertIn("Fits the Backend developer role", labels)
