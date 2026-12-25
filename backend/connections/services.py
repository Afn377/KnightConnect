from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from accounts.models import User
from analytics.models import FunnelEvent
from core.exceptions import Conflict
from core.locks import lock_pair
from opportunities.models import Opportunity
from opportunities.services import close_opportunity, lock_opportunity

from .emails import send_connection_accepted_emails, send_new_request_email
from .models import ConnectionFeedback, ConnectionRequest


def _check_request_conflicts(*, opportunity, sender, recipient, kind):
    """Reject an existing pending pair or a candidate already on the team."""
    candidate = sender if kind == ConnectionRequest.Kind.JOIN else recipient
    between_pair = Q(sender=sender, recipient=recipient) | Q(sender=recipient, recipient=sender)
    on_opportunity = ConnectionRequest.objects.filter(opportunity=opportunity)

    if on_opportunity.filter(between_pair, status=ConnectionRequest.Status.PENDING).exists():
        raise Conflict("There is already a pending request between you for this opportunity.")
    already_member = Q(kind=ConnectionRequest.Kind.JOIN, sender=candidate) | Q(
        kind=ConnectionRequest.Kind.INVITE, recipient=candidate
    )
    if on_opportunity.filter(already_member, status=ConnectionRequest.Status.ACCEPTED).exists():
        raise Conflict("This student is already on the team.")


def _check_available(viewer, other):
    """Refuse when either student blocked the other, or the other's account is disabled or being deleted.

    Holds the pair's lock so that a block can't slip in before the request is saved.
    """
    lock_pair(viewer, other)
    if not User.objects.visible_to(viewer).filter(pk=other.pk).exists():
        raise Conflict("This student is no longer available.")


def send_request(*, opportunity, sender, recipient, kind, opportunity_role=None, message=""):
    """Create a pending request after rechecking the opportunity under its row lock."""
    try:
        with transaction.atomic():
            opportunity = lock_opportunity(opportunity.pk)
            if not opportunity.is_active:
                raise Conflict("This opportunity is no longer accepting requests.")
            if opportunity.is_full:
                raise Conflict("This team is already full.")
            _check_available(sender, recipient)
            _check_request_conflicts(opportunity=opportunity, sender=sender, recipient=recipient, kind=kind)
            request = ConnectionRequest.objects.create(
                opportunity=opportunity,
                opportunity_role=opportunity_role,
                kind=kind,
                sender=sender,
                recipient=recipient,
                message=message,
            )
            FunnelEvent.record(
                FunnelEvent.Type.REQUEST_SENT,
                user=sender,
                opportunity=opportunity,
                connection_request=request,
                kind=kind,
            )
    except IntegrityError:
        raise Conflict("There is already a pending request between you for this opportunity.")

    send_new_request_email(request)
    return request


def _lock_request(connection_request):
    try:
        return ConnectionRequest.objects.select_for_update().get(pk=connection_request.pk)
    except ConnectionRequest.DoesNotExist as error:
        raise Conflict("This request is no longer available.") from error


def accept_request(connection_request, *, actor):
    """Accept a pending request, closing the opportunity once the team is full.

    Both participants are emailed each other's contact details afterwards.
    """
    with transaction.atomic():
        opportunity = lock_opportunity(connection_request.opportunity_id)
        _check_available(connection_request.recipient, connection_request.sender)
        connection_request = _lock_request(connection_request)

        if connection_request.status != ConnectionRequest.Status.PENDING:
            raise Conflict("Only pending requests can be accepted.")
        if not opportunity.can_accept_requests:
            raise Conflict("This opportunity is no longer recruiting.")
        if opportunity.is_full:
            raise Conflict("This team is already full.")

        connection_request.status = ConnectionRequest.Status.ACCEPTED
        connection_request.responded_at = timezone.now()
        connection_request.save(update_fields=["status", "responded_at", "updated_at"])
        FunnelEvent.record(
            FunnelEvent.Type.REQUEST_ACCEPTED,
            user=actor,
            opportunity=opportunity,
            connection_request=connection_request,
        )

        if opportunity.is_full:
            close_opportunity(opportunity, Opportunity.CloseReason.FILLED)

    send_connection_accepted_emails(connection_request)
    return connection_request


def _resolve_pending(connection_request, *, status, event_type, actor):
    with transaction.atomic():
        if connection_request.opportunity_id is not None:
            lock_opportunity(connection_request.opportunity_id)
        connection_request = _lock_request(connection_request)
        if connection_request.status != ConnectionRequest.Status.PENDING:
            raise Conflict("Only pending requests can be changed.")
        if connection_request.current_status == ConnectionRequest.Status.EXPIRED:
            raise Conflict("This request has expired.")
        connection_request.status = status
        connection_request.responded_at = timezone.now()
        connection_request.save(update_fields=["status", "responded_at", "updated_at"])
        FunnelEvent.record(
            event_type,
            user=actor,
            opportunity=connection_request.opportunity,
            connection_request=connection_request,
        )
    return connection_request


def decline_request(connection_request, *, actor):
    return _resolve_pending(
        connection_request,
        status=ConnectionRequest.Status.DECLINED,
        event_type=FunnelEvent.Type.REQUEST_DECLINED,
        actor=actor,
    )


def cancel_request(connection_request, *, actor):
    return _resolve_pending(
        connection_request,
        status=ConnectionRequest.Status.CANCELLED,
        event_type=FunnelEvent.Type.REQUEST_CANCELLED,
        actor=actor,
    )


def rate_connection(connection_request, *, user, was_useful, comment=""):
    """Record one participant's verdict on whether an accepted connection helped."""
    if connection_request.status != ConnectionRequest.Status.ACCEPTED:
        raise Conflict("Only accepted connections can be rated.")
    try:
        with transaction.atomic():
            feedback = ConnectionFeedback.objects.create(
                connection_request=connection_request, user=user, was_useful=was_useful, comment=comment
            )
    except IntegrityError:
        raise Conflict("You have already rated this connection.")
    FunnelEvent.record(
        FunnelEvent.Type.CONNECTION_RATED,
        user=user,
        opportunity=connection_request.opportunity,
        connection_request=connection_request,
        was_useful=was_useful,
    )
    return feedback
