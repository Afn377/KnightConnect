from rest_framework.authentication import SessionAuthentication as DRFSessionAuthentication


class SessionAuthentication(DRFSessionAuthentication):
    """Session authentication that answers unauthenticated requests with 401.

    An account scheduled for deletion counts as signed out on every device,
    until signing in again restores it.

    DRF's version returns 403 because it sends no WWW-Authenticate header,
    which makes "not signed in" indistinguishable from "not allowed" for the
    frontend.
    """

    def authenticate(self, request):
        result = super().authenticate(request)
        if result is not None and result[0].deletion_scheduled_for is not None:
            return None
        return result

    def authenticate_header(self, request):
        return "Session"


class CsrfForAnonymous(DRFSessionAuthentication):
    """Check the CSRF token without looking at who is signed in, for the sign-in endpoints.

    Session authentication only checks it for signed-in users.
    """

    def authenticate(self, request):
        self.enforce_csrf(request)
        return None
