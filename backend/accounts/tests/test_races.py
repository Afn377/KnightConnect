from datetime import timedelta
from io import BytesIO
from unittest.mock import patch

from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from PIL import Image

from accounts.deletion import restore_account
from accounts.login_codes import issue_login_code
from accounts.models import LoginCode, User
from core.maintenance import run_maintenance
from core.testing import RaceTestCase, make_user


def picture():
    output = BytesIO()
    Image.new("RGB", (10, 10)).save(output, "PNG")
    return SimpleUploadedFile("me.png", output.getvalue(), "image/png")


@override_settings(
    STORAGES={**settings.STORAGES, "default": {"BACKEND": "django.core.files.storage.InMemoryStorage"}}
)
class AccountRaceTests(RaceTestCase):
    """The same student does two things at once, e.g. from two tabs or with a double click."""

    def setUp(self):
        super().setUp()
        # Seen just now, so requests don't take turns on the account's row to record it.
        self.user = make_user("netid@rutgers.edu", display_name="Before", last_seen_at=timezone.now())
        self.client = self.client_for(self.user)
        self.other_tab = self.client_for(self.user)

    def test_choosing_two_preferred_contact_methods(self):
        discord = self.user.contact_methods.create(kind="discord", value="knight")
        github = self.user.contact_methods.create(kind="github", value="knight")

        def prefer(client, method):
            return client.patch(f"/api/me/contact-methods/{method.pk}/", {"is_preferred": True}, format="json")

        response = self.race(lambda: prefer(self.client, discord), lambda: prefer(self.other_tab, github))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.user.contact_methods.get(is_preferred=True), github)

    def test_adding_the_same_contact_method_twice(self):
        def add(client):
            return client.post("/api/me/contact-methods/", {"kind": "discord", "value": "knight"}, format="json")

        response = self.race(lambda: add(self.client), lambda: add(self.other_tab))

        self.assertEqual(response.status_code, 400)

    def test_saving_the_profile_does_not_undo_a_moderator_disabling_the_account(self):
        self.race(
            lambda: User.objects.filter(pk=self.user.pk).update(is_active=False),
            lambda: self.client.patch("/api/me/", {"bio": "Hi"}, format="json"),
        )

        self.user.refresh_from_db()
        self.assertEqual((self.user.is_active, self.user.bio), (False, "Hi"))

    def test_picture_uploaded_while_saving_the_profile(self):
        response = self.race(
            lambda: self.client.patch("/api/me/", {"display_name": "After"}, format="json"),
            lambda: self.other_tab.post("/api/me/avatar/", {"image": picture()}, format="multipart"),
        )

        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertEqual(self.user.display_name, "After")
        self.assertTrue(self.user.avatar.storage.exists(self.user.avatar.name))

    def test_two_pictures_at_once_leave_one_file(self):
        def upload(client):
            return client.post("/api/me/avatar/", {"image": picture()}, format="multipart")

        self.race(lambda: upload(self.client), lambda: upload(self.other_tab))

        self.user.refresh_from_db()
        folder, name = self.user.avatar.name.rsplit("/", 1)
        self.assertEqual(self.user.avatar.storage.listdir(folder)[1], [name])

    def test_first_sign_in_from_two_places(self):
        def sign_in():
            return self.client_class().post(
                "/api/auth/verify-code/", {"email": "new@rutgers.edu", "code": "123456"}, "application/json"
            )

        with patch("accounts.views.verify_login_code"):
            response = self.race(lambda: User.objects.create_user("new@rutgers.edu"), sign_in)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(User.objects.filter(email="new@rutgers.edu").count(), 1)

    def test_only_one_code_works_after_asking_twice(self):
        self.race(lambda: issue_login_code("netid@rutgers.edu"), lambda: issue_login_code("netid@rutgers.edu"))

        self.assertEqual(LoginCode.objects.filter(email="netid@rutgers.edu").count(), 1)

    def test_signing_in_as_the_account_is_about_to_be_deleted_keeps_it(self):
        self.user.deletion_scheduled_for = timezone.now() - timedelta(minutes=1)
        self.user.save()

        self.race(lambda: restore_account(self.user), run_maintenance)

        self.assertTrue(User.objects.filter(pk=self.user.pk).exists())
