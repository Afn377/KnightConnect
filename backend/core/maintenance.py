import logging
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from accounts.models import LoginCode, User
from connections.models import ConnectionRequest
from core.exceptions import Conflict
from opportunities.models import Opportunity
from opportunities.services import close_opportunity, expire_pending_requests

logger = logging.getLogger(__name__)

LOGIN_CODE_RETENTION = timedelta(days=1)


def expire_opportunities():
    due = Opportunity.objects.filter(status=Opportunity.Status.OPEN, expires_at__lte=timezone.now())
    count = 0
    for opportunity in due:
        try:
            close_opportunity(opportunity, Opportunity.CloseReason.EXPIRED)
        except Conflict:  # closed or deleted since the list was read
            continue
        count += 1
    # Posts the owner closed early keep pending requests reviewable only until the deadline.
    expire_pending_requests(
        ConnectionRequest.objects.filter(opportunity__expires_at__lte=timezone.now())
    )
    return count


def delete_accounts_past_grace_period():
    """Permanently delete accounts whose recovery window has passed.

    Funnel events and reports they filed survive anonymized (SET_NULL).
    """
    due = User.objects.filter(deletion_scheduled_for__lte=timezone.now())
    count = 0
    for pk in due.values_list("pk", flat=True):
        with transaction.atomic():
            # Signing in restores an account, so check again before deleting it.
            user = due.select_for_update().filter(pk=pk).first()
            if user is None:
                continue
            user.delete()
        if user.avatar:
            try:
                user.avatar.storage.delete(user.avatar.name)
            except Exception:
                logger.exception("Could not remove %s, the picture of a deleted account.", user.avatar.name)
        count += 1
    return count


def purge_login_codes():
    cutoff = timezone.now() - LOGIN_CODE_RETENTION
    deleted, _ = LoginCode.objects.filter(Q(expires_at__lt=cutoff) | Q(consumed_at__lt=cutoff)).delete()
    return deleted


def run_maintenance():
    return {
        "expired_opportunities": expire_opportunities(),
        "deleted_accounts": delete_accounts_past_grace_period(),
        "purged_login_codes": purge_login_codes(),
    }
