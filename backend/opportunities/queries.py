from django.db.models import (
    Case,
    Count,
    FilteredRelation,
    IntegerField,
    OuterRef,
    Prefetch,
    Q,
    Subquery,
    Value,
    When,
)
from django.db.models.functions import Coalesce
from django.utils import timezone

from accounts.models import User
from catalog.models import Interest
from connections.models import ConnectionRequest

from .models import Opportunity, OpportunityRole, OpportunitySkill


def with_details(queryset):
    """Load everything the opportunity serializer needs, with request counts."""
    roles = OpportunityRole.objects.select_related("role").order_by("role__name")
    skills = OpportunitySkill.objects.select_related("skill").order_by("skill__name")
    return queryset.select_related("owner", "event").annotate(
        pending_count=Count("connection_requests", filter=Q(connection_requests__status="pending"), distinct=True),
        accepted_count=Count("connection_requests", filter=Q(connection_requests__status="accepted"), distinct=True),
    ).prefetch_related(
        "interests",
        Prefetch("roles", queryset=roles),
        Prefetch("opportunity_skills", queryset=skills),
    )


def with_match_fields(queryset, viewer):
    """Load matching and card data together so the ranked page can be reused."""
    roles = OpportunityRole.objects.select_related("role").only(
        "opportunity_id", "role_id", "notes", "role__slug", "role__name"
    ).order_by("role__name")
    skills = OpportunitySkill.objects.select_related("skill").only(
        "opportunity_id", "skill_id", "skill__slug", "skill__name", "requirement_type"
    ).order_by("skill__name")
    opportunities = queryset.select_related("owner", "event").only(
        "id", "owner_id", "owner__display_name", "owner__major", "owner__year", "owner__avatar",
        "event_id", "event__slug", "event__name", "event__starts_at", "event__ends_at",
        "event__recruiting_ends_at", "event__is_active", "title", "description", "project_ideas",
        "required_availability", "location_type", "opportunity_type", "availability",
        "event_availability", "commitment", "status", "close_reason", "team_capacity",
        "expires_at", "draft_step", "published_at", "created_at",
    ).annotate(
        accepted_requests=FilteredRelation(
            "connection_requests", condition=Q(connection_requests__status="accepted")
        )
    ).annotate(
        accepted_count=Count("accepted_requests", distinct=True)
    )
    pending_count = (
        ConnectionRequest.objects.filter(
            opportunity_id=OuterRef("pk"), status=ConnectionRequest.Status.PENDING
        )
        .order_by()
        .values("opportunity_id")
        .annotate(total=Count("pk"))
        .values("total")
    )
    opportunities = opportunities.annotate(
        pending_count=Case(
            When(
                owner_id=viewer.pk,
                then=Coalesce(Subquery(pending_count), Value(0)),
            ),
            default=Value(0),
            output_field=IntegerField(),
        )
    )
    return opportunities.prefetch_related(
        Prefetch("interests", queryset=Interest.objects.only("slug", "name")),
        Prefetch("roles", queryset=roles),
        Prefetch("opportunity_skills", queryset=skills),
    )


def browsable_by(user):
    """Active opportunities whose owners are visible to ``user``."""
    return Opportunity.objects.active().filter(owner__in=User.objects.visible_to(user))


def viewable_by(user):
    """Opportunities ``user`` may open directly.

    Active opportunities are viewable by anyone who can see the owner. Closed
    or expired ones stay viewable by their owner and by anyone with a
    connection request on them.
    """
    is_active = Q(status=Opportunity.Status.OPEN, expires_at__gt=timezone.now())
    is_participant = Q(connection_requests__sender=user) | Q(connection_requests__recipient=user)
    return (
        Opportunity.objects.filter(owner__in=User.objects.visible_to(user))
        .filter(Q(owner=user) | is_active | is_participant)
        .distinct()
    )


def attach_my_requests(opportunities, viewer):
    """Attach ``my_request``, the viewer's most recent request on each post they don't own."""
    involving_viewer = ConnectionRequest.objects.filter(Q(sender=viewer) | Q(recipient=viewer))
    latest = {
        request.opportunity_id: request
        for request in involving_viewer.filter(opportunity__in=opportunities).order_by("created_at")
    }
    for opportunity in opportunities:
        my_request = None if opportunity.owner_id == viewer.pk else latest.get(opportunity.pk)
        if my_request is not None:
            my_request.opportunity = opportunity
        opportunity.my_request = my_request
    return opportunities


def effective_status_filter(status):
    """Filter for the Your posts tabs; "expired" includes open posts past their deadline."""
    now = timezone.now()
    filters = {
        "active": Q(status=Opportunity.Status.OPEN, expires_at__gt=now),
        "expired": Q(status=Opportunity.Status.EXPIRED) | Q(status=Opportunity.Status.OPEN, expires_at__lte=now),
        "closed": Q(status=Opportunity.Status.CLOSED),
        "draft": Q(status=Opportunity.Status.DRAFT),
    }
    return filters.get(status)


def status_counts(queryset):
    counts = {"all": queryset.count()}
    for name in ("active", "closed", "expired", "draft"):
        counts[name] = queryset.filter(effective_status_filter(name)).count()
    return counts
