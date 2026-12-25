import logging

from django.conf import settings
from django.core.mail import send_mail

from .text import single_line

logger = logging.getLogger(__name__)


def send_email(*, subject, message, recipient):
    # Subjects quote post titles and names; a line break in one is a header injection to Django.
    send_mail(
        subject=single_line(subject),
        message=message,
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[recipient],
    )


def send_notification(*, subject, message, recipient):
    """Send an email about something that has already happened, so a mail failure is only logged."""
    try:
        send_email(subject=subject, message=message, recipient=recipient)
    except Exception:
        logger.exception("Could not send a notification email.")
