from rest_framework import status
from rest_framework.exceptions import APIException


class Conflict(APIException):
    """The request is valid but conflicts with the resource's current state."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "This action conflicts with the current state of the resource."
    default_code = "conflict"


class ServiceUnavailable(APIException):
    """Something this action depends on is down; the user can try again later."""

    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "This isn't available right now. Please try again in a few minutes."
    default_code = "service_unavailable"
