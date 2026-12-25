from catalog.models import Skill
from catalog.services import get_or_create_entry
from core.testing import RaceTestCase, make_user


class CatalogRaceTests(RaceTestCase):
    def test_two_students_add_the_same_skill_at_once(self):
        client = self.client_for(make_user())

        response = self.race(
            lambda: get_or_create_entry(Skill, "Rust"),
            lambda: client.post("/api/skills/", {"name": "rust"}, format="json"),
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"slug": "rust", "name": "Rust"})
