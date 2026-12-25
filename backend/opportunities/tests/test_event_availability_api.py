from datetime import datetime, time, timedelta

from django.utils import timezone

from catalog.models import Role
from core.testing import APITestCase, make_event, make_user


class PostEventAvailabilityTests(APITestCase):
    url = "/api/opportunities/"

    def setUp(self):
        super().setUp()
        Role.objects.create(name="Backend developer")
        self.login(make_user())
        # Counted from today, because a post can only be made while its event is recruiting.
        first = timezone.localdate() + timedelta(days=20)
        self.first_day, self.second_day, self.after_event = (
            (first + timedelta(days=days)).isoformat() for days in (0, 1, 5)
        )
        self.event = make_event(
            name="HackRU Spring",
            starts_at=self.at(first, 17),
            ends_at=self.at(first + timedelta(days=2), 15),
            recruiting_ends_at=self.at(first, 12),
        )

    def at(self, day, hour):
        return timezone.make_aware(datetime.combine(day, time(hour)))

    def post(self, windows, **overrides):
        data = {
            "title": "HackRU Spring Teammates Needed",
            "opportunity_type": "hackathon",
            "commitment": "partial",
            "event": "hackru-spring",
            "roles": [{"role": "backend-developer"}],
            "expires_at": (timezone.now() + timedelta(days=3)).isoformat(),
            "event_availability": windows,
        }
        data.update(overrides)
        return self.client.post(self.url, data, format="json")

    def test_saves_day_and_time_windows(self):
        windows = [
            {"date": self.first_day, "start": None, "end": None},
            {"date": self.second_day, "start": "10:00", "end": "18:00"},
        ]

        response = self.post(windows)

        self.assertEqual(response.status_code, 201, response.json())
        self.assertEqual(response.json()["event_availability"], windows)

    def test_defaults_to_no_windows(self):
        self.assertEqual(self.post(None).status_code, 400)
        response = self.client.post(self.url, {**self._base(), "event": "hackru-spring"}, format="json")

        self.assertEqual(response.json()["event_availability"], [])

    def _base(self):
        return {
            "title": "t", "opportunity_type": "hackathon", "commitment": "full",
            "roles": [{"role": "backend-developer"}],
            "expires_at": (timezone.now() + timedelta(days=3)).isoformat(),
        }

    def test_rejects_malformed_windows(self):
        self.assertEqual(self.post([{"date": "March 28"}]).status_code, 400)
        self.assertEqual(self.post([{"date": self.first_day, "start": "10:00", "end": None}]).status_code, 400)
        self.assertEqual(self.post([{"date": self.first_day, "start": "18:00", "end": "10:00"}]).status_code, 400)
        self.assertEqual(self.post([{"date": self.first_day, "start": "25:00", "end": "26:00"}]).status_code, 400)

    def test_dates_must_fall_within_the_event(self):
        response = self.post([{"date": self.after_event, "start": None, "end": None}])

        self.assertEqual(response.status_code, 400)
        self.assertIn("event_availability", response.json())

    def test_windows_need_an_event(self):
        response = self.post([{"date": self.first_day, "start": None, "end": None}], event=None, opportunity_type="personal_project")

        self.assertEqual(response.status_code, 400)
