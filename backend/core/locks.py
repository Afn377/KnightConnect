from django.db import connection


def lock_name(name):
    """Make others asking for the same ``name`` wait until this transaction ends (PostgreSQL only)."""
    if connection.vendor == "postgresql":
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", [name])


def lock_pair(user_a, user_b):
    """Make requests and blocks between the same two students wait for each other."""
    first, second = sorted([str(user_a.pk), str(user_b.pk)])
    lock_name(f"pair:{first}:{second}")
