def single_line(value):
    """Collapse line breaks and repeated spaces, for names and titles."""
    return " ".join(value.split())
