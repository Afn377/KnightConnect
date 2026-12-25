from django.http import JsonResponse


class RejectNullBytesMiddleware:
    """Answer 400 to query strings holding a null byte, which PostgreSQL text can't store or compare."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if any("\x00" in value for _, values in request.GET.lists() for value in values):
            return JsonResponse({"detail": "Invalid characters in the query."}, status=400)
        return self.get_response(request)
