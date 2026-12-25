from connections.models import ConnectionRequest
from core.testing import RaceTestCase, make_opportunity, make_user
from safety.services import block_user


class BlockRaceTests(RaceTestCase):
    def test_request_sent_while_the_owner_blocks_the_sender_is_refused(self):
        post = make_opportunity()
        student = make_user()
        client = self.client_for(student)
        body = {"opportunity": str(post.pk)}

        response = self.race(
            lambda: block_user(post.owner, student), lambda: client.post("/api/requests/", body, format="json")
        )

        self.assertEqual(response.status_code, 409)
        self.assertFalse(ConnectionRequest.objects.exists())

    def test_block_while_a_request_is_being_sent_cancels_it(self):
        post = make_opportunity()
        student = make_user()
        client = self.client_for(post.owner)
        student_client = self.client_for(student)

        response = self.race(
            lambda: student_client.post("/api/requests/", {"opportunity": str(post.pk)}, format="json"),
            lambda: client.post("/api/blocks/", {"user": str(student.pk)}, format="json"),
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(ConnectionRequest.objects.get().status, "cancelled")
