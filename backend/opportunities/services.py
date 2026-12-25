from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from analytics.models import FunnelEvent
from connections.models import ConnectionRequest
from core.exceptions import Conflict
from opportunities.models import Opportunity


def lock_opportunity(pk):
    """The post as it is now, unchanged by others until the current transaction ends.

    Take this lock before a request's own, so two actions never wait on each other.
    """
    try:
        return Opportunity.objects.select_for_update().get(pk=pk)
    except Opportunity.DoesNotExist as error:
        raise Conflict("This post is no longer available.") from error


def expire_pending_requests(requests):
    now = timezone.now()
    return requests.filter(status=ConnectionRequest.Status.PENDING).update(
        status=ConnectionRequest.Status.EXPIRED, responded_at=now, updated_at=now
    )


@transaction.atomic
def close_opportunity(opportunity, reason, *, actor=None):
    """Close an opportunity to new requests.

    When the owner closes recruiting early, pending requests stay open for
    review until the deadline. For any other reason (team filled, expired,
    moderation) pending requests expire. Accepted connections are kept.
    """
    opportunity = lock_opportunity(opportunity.pk)
    # A post its owner closed early could be reopened, so a moderator can still remove it.
    withdrawn = (
        opportunity.status == Opportunity.Status.CLOSED
        and opportunity.close_reason == Opportunity.CloseReason.OWNER_CLOSED
    )
    can_close = opportunity.status == Opportunity.Status.OPEN or (
        withdrawn and reason in (Opportunity.CloseReason.FILLED, Opportunity.CloseReason.MODERATION)
    )
    if not can_close:
        raise Conflict("This opportunity is already closed.")
    if opportunity.is_past_deadline and reason == Opportunity.CloseReason.OWNER_CLOSED:
        raise Conflict("The recruiting deadline has passed.")
    opportunity.close(reason)
    if reason != Opportunity.CloseReason.OWNER_CLOSED:
        expire_pending_requests(opportunity.connection_requests.all())
    FunnelEvent.record(
        FunnelEvent.Type.OPPORTUNITY_CLOSED, user=actor, opportunity=opportunity, reason=reason
    )
    return opportunity


@transaction.atomic
def reopen_opportunity(opportunity):
    """Resume recruiting on a post its owner closed early, before the deadline."""
    opportunity = lock_opportunity(opportunity.pk)
    if not (
        opportunity.status == Opportunity.Status.CLOSED
        and opportunity.close_reason == Opportunity.CloseReason.OWNER_CLOSED
    ):
        raise Conflict("Only posts you closed early can be reopened.")
    if opportunity.expires_at <= timezone.now():
        raise Conflict("The recruiting deadline has passed.")
    if opportunity.is_full:
        raise Conflict("This team is already full.")
    opportunity.reopen()
    return opportunity


def publish_problems(opportunity):
    """What a draft is missing before it can be published, as {field: [messages]}."""
    problems = {}
    for field in ("title", "opportunity_type", "commitment", "expires_at"):
        if not getattr(opportunity, field):
            problems[field] = ["This field is required to publish."]
    if not opportunity.roles.exists():
        problems["roles"] = ["List at least one open role."]
    if opportunity.expires_at and opportunity.expires_at <= timezone.now():
        problems["expires_at"] = ["Expiry must be in the future."]
    if not problems:
        try:
            opportunity.clean()
        except ValidationError as error:
            problems.update(error.message_dict)
    if opportunity.event_id and not opportunity.event.is_recruiting:
        problems.setdefault("event", ["This event is no longer recruiting."])
    return problems


@transaction.atomic
def publish_opportunity(opportunity, *, actor):
    """Open a complete draft to requests. Raises ValidationError listing what's missing."""
    opportunity = lock_opportunity(opportunity.pk)
    if opportunity.status != Opportunity.Status.DRAFT:
        raise Conflict("Only drafts can be published.")

    problems = publish_problems(opportunity)
    if problems:
        raise ValidationError(problems)
    opportunity.status = opportunity.Status.OPEN
    opportunity.published_at = timezone.now()
    opportunity.save(update_fields=["status", "published_at", "updated_at"])
    FunnelEvent.record(FunnelEvent.Type.OPPORTUNITY_CREATED, user=actor, opportunity=opportunity)
    return opportunity


@transaction.atomic
def delete_opportunity(opportunity, *, draft_only=False):
    """Delete a post and its pending requests.

    Other requests (accepted connections and history) are kept; they keep
    the post title they were made for.
    """
    opportunity = lock_opportunity(opportunity.pk)
    if draft_only and opportunity.status != Opportunity.Status.DRAFT:
        raise Conflict("This post is no longer a draft.")

    requests = opportunity.connection_requests.all()
    requests.filter(status=ConnectionRequest.Status.PENDING).delete()
    requests.filter(opportunity_title="").update(opportunity_title=opportunity.title)
    opportunity.delete()
