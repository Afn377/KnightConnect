from django.utils import dateparse


def parse_date(value):
    """A date from YYYY-MM-DD text, or None for anything else, including days that don't exist."""
    if not isinstance(value, str) or len(value) != 10:
        return None
    try:
        return dateparse.parse_date(value)
    except ValueError:
        return None
