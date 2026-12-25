from django.conf import settings

from accounts.models import ContactMethod
from core.email import send_notification

from .contact import shared_contact_methods


def _describe(user):
    return user.display_name or "Your new teammate"


def send_connection_accepted_emails(connection_request):
    """Tell both participants they're connected and how to reach each other."""
    title = connection_request.opportunity_title or connection_request.opportunity.title
    pairs = (
        (connection_request.sender, connection_request.recipient),
        (connection_request.recipient, connection_request.sender),
    )
    for person, other in pairs:
        contact_lines = "\n".join(
            f"- {ContactMethod.Kind(method['kind']).label}: {method['value']}"
            for method in shared_contact_methods(other)
        )
        send_notification(
            subject=f"You're connected on KnightConnect: {title}",
            message=(
                f"Hi {person.display_name or 'there'},\n\n"
                f"You and {_describe(other)} are now connected about \"{title}\". "
                f"Here's how to reach them:\n\n{contact_lines}\n\n"
                "Good luck with your team!"
            ),
            recipient=person.email,
        )


def send_new_request_email(connection_request):
    """Tell the recipient a join request or invite is waiting, without the sender's contact details."""
    sender = connection_request.sender.display_name or "A Rutgers student"
    title = connection_request.opportunity.title
    joining = connection_request.kind == connection_request.Kind.JOIN
    action = "wants to join" if joining else "invited you to"

    lines = [f"Hi {connection_request.recipient.display_name or 'there'},", f"{sender} {action} \"{title}\"."]
    if connection_request.opportunity_role:
        lines.append(f"Role: {connection_request.opportunity_role.role.name}")
    if connection_request.message:
        # Quoted so that nothing in it can pass for the rest of this email.
        quoted = "\n".join(f"> {line}" for line in connection_request.message.splitlines())
        lines.append(f"Their message:\n{quoted}")
    lines.append(f"Accept or decline on your Requests page:\n{settings.FRONTEND_URL.rstrip('/')}/requests")
    lines.append("You'll both see each other's contact details once you accept.")
    send_notification(
        subject=f"{sender} {action} {title}",
        message="\n\n".join(lines),
        recipient=connection_request.recipient.email,
    )
