from rest_framework.exceptions import ParseError
from rest_framework.parsers import JSONParser as DRFJSONParser


def _has_unstorable_text(value):
    """Whether any string holds a null byte or half a surrogate pair, which databases reject."""
    if isinstance(value, str):
        return "\x00" in value or any("\ud800" <= character <= "\udfff" for character in value)
    if isinstance(value, dict):
        return any(_has_unstorable_text(item) for pair in value.items() for item in pair)
    if isinstance(value, list):
        return any(_has_unstorable_text(item) for item in value)
    return False


class JSONParser(DRFJSONParser):
    """Accept only JSON objects made of storable text, which every endpoint expects."""

    def parse(self, stream, media_type=None, parser_context=None):
        try:
            data = super().parse(stream, media_type=media_type, parser_context=parser_context)
            unstorable = _has_unstorable_text(data)
        except RecursionError:
            raise ParseError("The request is nested too deeply.")
        if not isinstance(data, dict):
            raise ParseError("Send a JSON object.")
        if unstorable:
            raise ParseError("The request contains invalid characters.")
        return data
