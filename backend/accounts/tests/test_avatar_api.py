import io
import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image

from core.testing import APITestCase, make_user

MEDIA_ROOT = tempfile.mkdtemp(prefix="kc-test-media-")


def image_file(name="photo.png", size=(800, 400), image_format="PNG", exif=False):
    buffer = io.BytesIO()
    image = Image.new("RGB", size, (200, 30, 30))
    options = {}
    if exif:
        exif_data = Image.Exif()
        exif_data[0x010F] = "SecretCameraMaker"
        options["exif"] = exif_data
    image.save(buffer, format=image_format, **options)
    return SimpleUploadedFile(name, buffer.getvalue(), content_type=f"image/{image_format.lower()}")


@override_settings(MEDIA_ROOT=MEDIA_ROOT)
class AvatarUploadTests(APITestCase):
    url = "/api/me/avatar/"

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA_ROOT, ignore_errors=True)

    def setUp(self):
        super().setUp()
        self.user = self.login(make_user())

    def upload(self, file):
        return self.client.post(self.url, {"image": file}, format="multipart")

    def stored_image(self):
        self.user.refresh_from_db()
        return Image.open(self.user.avatar.open("rb"))

    def test_uploads_a_square_resized_jpeg(self):
        response = self.upload(image_file())

        self.assertEqual(response.status_code, 200, response.json())
        self.assertTrue(response.json()["avatar_url"].startswith("http"))
        image = self.stored_image()
        self.assertEqual(image.size, (256, 256))
        self.assertEqual(image.format, "JPEG")

    def test_strips_photo_metadata(self):
        self.upload(image_file(name="photo.jpg", image_format="JPEG", exif=True))

        self.assertEqual(dict(self.stored_image().getexif()), {})

    def test_accepts_gif(self):
        self.assertEqual(self.upload(image_file(name="photo.gif", image_format="GIF")).status_code, 200)

    def test_replacing_removes_the_old_file(self):
        self.upload(image_file())
        self.user.refresh_from_db()
        old_name = self.user.avatar.name

        self.upload(image_file())

        self.user.refresh_from_db()
        self.assertNotEqual(self.user.avatar.name, old_name)
        self.assertFalse(self.user.avatar.storage.exists(old_name))

    def test_rejects_files_that_are_not_images(self):
        fake = SimpleUploadedFile("photo.png", b"not really an image", content_type="image/png")

        self.assertEqual(self.upload(fake).status_code, 400)

    def test_rejects_unsupported_formats(self):
        self.assertEqual(self.upload(image_file(name="photo.bmp", image_format="BMP")).status_code, 400)

    def test_accepts_phone_photos_that_hold_several_pictures(self):
        """Phones save HDR and portrait shots as a .jpg that Pillow calls MPO."""
        buffer = io.BytesIO()
        picture = Image.new("RGB", (800, 400), (200, 30, 30))
        picture.save(buffer, format="MPO", save_all=True, append_images=[picture.resize((80, 40))])
        photo = SimpleUploadedFile("photo.jpg", buffer.getvalue(), content_type="image/jpeg")

        self.assertEqual(self.upload(photo).status_code, 200)

    def test_rejects_damaged_files_of_unsupported_formats(self):
        damaged = SimpleUploadedFile("photo.png", b"qoif" + bytes([0, 0, 0, 40, 0, 0, 0, 40, 3, 0]))

        self.assertEqual(self.upload(damaged).status_code, 400)

    @override_settings(AVATAR_MAX_UPLOAD_BYTES=100)
    def test_rejects_large_files(self):
        self.assertEqual(self.upload(image_file()).status_code, 400)

    def test_profiles_and_cards_show_the_avatar(self):
        self.upload(image_file())
        url = self.client.get("/api/me/").json()["avatar_url"]

        self.login(make_user())
        self.assertEqual(self.client.get(f"/api/users/{self.user.id}/").json()["avatar_url"], url)
        self.assertIsNone(self.client.get("/api/me/").json()["avatar_url"])

    def test_requires_authentication(self):
        self.client.logout()

        self.assertEqual(self.upload(image_file()).status_code, 401)


@override_settings(MEDIA_ROOT=MEDIA_ROOT)
class AvatarRemoveTests(APITestCase):
    url = "/api/me/avatar/"

    def setUp(self):
        super().setUp()
        self.user = self.login(make_user())

    def test_removes_the_picture_and_its_file(self):
        self.client.post(self.url, {"image": image_file()}, format="multipart")
        self.user.refresh_from_db()
        name = self.user.avatar.name

        response = self.client.delete(self.url)

        self.assertEqual(response.status_code, 204)
        self.user.refresh_from_db()
        self.assertFalse(self.user.avatar)
        self.assertFalse(self.user.avatar.storage.exists(name))
        self.assertIsNone(self.client.get("/api/me/").json()["avatar_url"])

    def test_removing_without_a_picture_is_harmless(self):
        self.assertEqual(self.client.delete(self.url).status_code, 204)
