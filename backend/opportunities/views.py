from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Q
from rest_framework import generics, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from analytics.models import FunnelEvent
from catalog.models import Event
from connections.models import ConnectionRequest
from core.exceptions import Conflict
from core.throttles import ScopedRateThrottle
from matching.engine import describe_matches

from .models import Opportunity
from .queries import (
    attach_my_requests,
    browsable_by,
    effective_status_filter,
    status_counts,
    viewable_by,
    with_details,
    with_match_fields,
)
from .serializers import OpportunitySerializer, TeamMemberSerializer
from .services import (
    close_opportunity,
    delete_opportunity,
    lock_opportunity,
    publish_opportunity,
    reopen_opportunity,
)


SORTS = ("best_match", "newest")


class OpportunityListView(generics.ListCreateAPIView):
    """Browse active opportunities (GET) or post a new one (POST).

    Every card includes ``match`` for the viewer. ``sort`` is best_match
    (default; ties newest first) or newest.

    Query parameters: ``q`` (searches title, description, role, and skill
    names), ``event``, ``role``, ``skill``, and ``interest`` (slugs),
    ``type`` (including ``project`` for class and personal projects), ``commitment``, ``location``, and ``status`` (the event's: upcoming or ongoing).
    """

    serializer_class = OpportunitySerializer
    throttle_scope = "opportunity_create"

    def get_throttles(self):
        if self.request.method == "POST":
            return [ScopedRateThrottle()]
        return super().get_throttles()

    def get_queryset(self):
        queryset = browsable_by(self.request.user)
        params = self.request.query_params

        if q := params.get("q", "").strip():
            queryset = queryset.filter(
                Q(title__icontains=q)
                | Q(description__icontains=q)
                | Q(roles__role__name__icontains=q)
                | Q(opportunity_skills__skill__name__icontains=q)
            )
        if event := params.get("event"):
            queryset = queryset.filter(event__slug=event)
        if role := params.get("role"):
            queryset = queryset.filter(roles__role__slug=role)
        if skill := params.get("skill"):
            queryset = queryset.filter(opportunity_skills__skill__slug=skill)
        if opportunity_type := params.get("type"):
            if opportunity_type == "project":
                queryset = queryset.filter(
                    opportunity_type__in=(Opportunity.Type.CLASS_PROJECT, Opportunity.Type.PERSONAL_PROJECT)
                )
            else:
                queryset = queryset.filter(opportunity_type=opportunity_type)
        if interest := params.get("interest"):
            queryset = queryset.filter(interests__slug=interest)
        if commitment := params.get("commitment"):
            queryset = queryset.filter(commitment=commitment)
        if location := params.get("location"):
            queryset = queryset.filter(location_type=location)
        if event_status := params.get("status"):
            queryset = queryset.filter(event__in=Event.objects.with_status(event_status))

        return queryset.distinct().order_by("-created_at", "-pk")

    def list(self, request, *args, **kwargs):
        sort = request.query_params.get("sort", "best_match")
        if sort not in SORTS:
            raise ValidationError({"sort": [f"Use one of: {', '.join(SORTS)}."]})
        queryset = self.filter_queryset(self.get_queryset())

        if sort == "best_match":
            opportunities = describe_matches(
                list(with_match_fields(queryset, viewer=request.user)), request.user
            )
            opportunities.sort(key=lambda o: o.match["score"] if o.match else -1, reverse=True)
            page = self.paginate_queryset(opportunities)
        else:
            page = describe_matches(self.paginate_queryset(with_details(queryset)), request.user)

        attach_my_requests(page, request.user)
        return self.get_paginated_response(self.get_serializer(page, many=True).data)

    def perform_create(self, serializer):
        opportunity = serializer.save()
        if opportunity.status == Opportunity.Status.OPEN:
            FunnelEvent.record(
                FunnelEvent.Type.OPPORTUNITY_CREATED, user=self.request.user, opportunity=opportunity
            )


class OpportunityDetailView(generics.RetrieveUpdateAPIView):
    """View an opportunity (GET); as its owner, edit it while it is open (PATCH) or delete it (DELETE)."""

    serializer_class = OpportunitySerializer
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get_queryset(self):
        return with_details(viewable_by(self.request.user))

    def retrieve(self, request, *args, **kwargs):
        opportunity = self.get_object()
        describe_matches([opportunity], request.user)
        attach_my_requests([opportunity], request.user)
        return Response(self.get_serializer(opportunity).data)

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        lock_opportunity(self.get_object().pk)
        opportunity = self.get_object()
        if opportunity.owner_id != request.user.id:
            raise PermissionDenied("Only the owner can edit this opportunity.")
        if opportunity.status != Opportunity.Status.DRAFT and not opportunity.is_active:
            raise Conflict("Closed or expired opportunities can't be edited.")
        serializer = self.get_serializer(opportunity, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        opportunity = serializer.save()
        # Shrinking the team to the people already on it is the same as filling the last spot.
        if opportunity.is_active and opportunity.is_full:
            close_opportunity(opportunity, Opportunity.CloseReason.FILLED, actor=request.user)
        opportunity = with_details(Opportunity.objects.filter(pk=opportunity.pk)).get()
        return Response(self.get_serializer(opportunity).data)

    def delete(self, request, *args, **kwargs):
        opportunity = self.get_object()
        if opportunity.owner_id != request.user.id:
            raise PermissionDenied("Only the owner can delete this opportunity.")
        delete_opportunity(opportunity, draft_only=request.query_params.get("draft_only") == "1")
        return Response(status=status.HTTP_204_NO_CONTENT)


class OpportunityCloseView(generics.GenericAPIView):
    """Let the owner stop recruiting before the opportunity expires."""

    serializer_class = OpportunitySerializer

    def get_queryset(self):
        return viewable_by(self.request.user)

    def post(self, request, *args, **kwargs):
        opportunity = self.get_object()
        if opportunity.owner_id != request.user.id:
            raise PermissionDenied("Only the owner can close this opportunity.")
        close_opportunity(opportunity, Opportunity.CloseReason.OWNER_CLOSED, actor=request.user)
        opportunity = with_details(Opportunity.objects.filter(pk=opportunity.pk)).get()
        return Response(self.get_serializer(opportunity).data)


class MyOpportunitiesView(generics.ListAPIView):
    """The signed-in user's own opportunities in any state, plus counts per tab.

    Optional ``status``: active, closed, expired (including open posts past
    their deadline), or draft.
    """

    serializer_class = OpportunitySerializer

    def owned_queryset(self):
        queryset = Opportunity.objects.filter(owner=self.request.user)
        if opportunity_type := self.request.query_params.get("type"):
            queryset = queryset.filter(opportunity_type=opportunity_type)
        return queryset

    def get_queryset(self):
        queryset = self.owned_queryset()
        if status_filter := self.request.query_params.get("status"):
            condition = effective_status_filter(status_filter)
            if condition is None:
                raise ValidationError({"status": ["Use active, closed, expired, or draft."]})
            queryset = queryset.filter(condition)
        return with_details(queryset.order_by("-created_at"))

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        response.data["counts"] = status_counts(self.owned_queryset())
        return response


class OpportunityPublishView(generics.GenericAPIView):
    """Publish a draft once it has everything a post needs."""

    serializer_class = OpportunitySerializer

    def get_queryset(self):
        return viewable_by(self.request.user)

    def post(self, request, *args, **kwargs):
        opportunity = self.get_object()
        if opportunity.owner_id != request.user.id:
            raise PermissionDenied("Only the owner can publish this opportunity.")
        try:
            opportunity = publish_opportunity(opportunity, actor=request.user)
        except DjangoValidationError as error:
            raise ValidationError(error.message_dict)
        opportunity = with_details(Opportunity.objects.filter(pk=opportunity.pk)).get()
        return Response(self.get_serializer(opportunity).data)


class OpportunityReopenView(generics.GenericAPIView):
    """Reopen recruiting on a post its owner closed early, before the deadline."""

    serializer_class = OpportunitySerializer

    def get_queryset(self):
        return viewable_by(self.request.user)

    def post(self, request, *args, **kwargs):
        opportunity = self.get_object()
        if opportunity.owner_id != request.user.id:
            raise PermissionDenied("Only the owner can reopen this opportunity.")
        reopen_opportunity(opportunity)
        opportunity = with_details(Opportunity.objects.filter(pk=opportunity.pk)).get()
        return Response(self.get_serializer(opportunity).data)


class OpportunityTeamView(generics.GenericAPIView):
    """The confirmed team: the owner plus accepted members. Visible to the team only."""

    def get_queryset(self):
        return viewable_by(self.request.user)

    def get(self, request, *args, **kwargs):
        opportunity = self.get_object()
        accepted = (
            opportunity.connection_requests.filter(status=ConnectionRequest.Status.ACCEPTED)
            .select_related("sender", "recipient", "opportunity_role__role")
            .order_by("responded_at")
        )
        team = [
            {
                "user": opportunity.owner,
                "is_owner": True,
                "role": None,
                "confirmed_at": opportunity.published_at or opportunity.created_at,
            }
        ] + [
            {
                "user": request_.candidate,
                "is_owner": False,
                "role": request_.opportunity_role.role if request_.opportunity_role else None,
                "confirmed_at": request_.responded_at,
            }
            for request_ in accepted
        ]
        if request.user.id not in {member["user"].id for member in team}:
            raise PermissionDenied("Only the team can see its members.")
        return Response(TeamMemberSerializer(team, many=True).data)
