from dataclasses import dataclass
from datetime import timedelta
from statistics import median, quantiles
from time import perf_counter
from unittest.mock import patch
from uuid import uuid4

from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from django.db.models import QuerySet
from django.test import Client
from django.utils import timezone
from rest_framework.serializers import ListSerializer

from catalog.models import Role
from core.testing import make_event, make_user
from matching import engine
from opportunities import views
from opportunities.models import Opportunity, OpportunityRole
from opportunities.serializers import OpportunitySerializer


WARMUP_RUNS = 2
MEASURED_RUNS = 30
POST_COUNTS = (100, 1000)
SORTS = ("best_match", "newest")


@dataclass
class Sample:
    total_seconds: float = 0.0
    sql_seconds: float = 0.0
    orm_seconds: float = 0.0
    matching_seconds: float = 0.0
    score_seconds: float = 0.0
    sort_seconds: float = 0.0
    serializer_seconds: float = 0.0
    query_count: int = 0
    scored_count: int = 0


def measure(client, params, expected_count):
    sample = Sample()
    score = engine.score
    fetch_all = QuerySet._fetch_all
    describe = views.describe_matches
    represent = ListSerializer.to_representation

    def timed_fetch(queryset):
        if queryset.model is not Opportunity or queryset._result_cache is not None:
            return fetch_all(queryset)
        started = perf_counter()
        try:
            return fetch_all(queryset)
        finally:
            sample.orm_seconds += perf_counter() - started

    class TimedMatches(list):
        def sort(self, *args, **kwargs):
            started = perf_counter()
            try:
                return super().sort(*args, **kwargs)
            finally:
                sample.sort_seconds += perf_counter() - started

    def timed_describe(opportunities, viewer):
        started = perf_counter()
        matches = describe(opportunities, viewer)
        sample.matching_seconds += perf_counter() - started
        return TimedMatches(matches)

    def timed_representation(serializer, data):
        if not isinstance(serializer.child, OpportunitySerializer):
            return represent(serializer, data)
        started = perf_counter()
        try:
            return represent(serializer, data)
        finally:
            sample.serializer_seconds += perf_counter() - started

    def timed_query(execute, sql, params, many, context):
        started = perf_counter()
        try:
            return execute(sql, params, many, context)
        finally:
            sample.sql_seconds += perf_counter() - started
            sample.query_count += 1

    def timed_score(requirements, profile):
        started = perf_counter()
        try:
            return score(requirements, profile)
        finally:
            sample.score_seconds += perf_counter() - started
            sample.scored_count += 1

    with (
        connection.execute_wrapper(timed_query),
        patch.object(QuerySet, "_fetch_all", timed_fetch),
        patch.object(views, "describe_matches", timed_describe),
        patch.object(engine, "score", timed_score),
        patch.object(ListSerializer, "to_representation", timed_representation),
    ):
        started = perf_counter()
        response = client.get("/api/opportunities/", params)
        sample.total_seconds = perf_counter() - started

    if response.status_code != 200:
        raise CommandError(f"Browse API returned HTTP {response.status_code}.")
    if response.json()["count"] != expected_count:
        raise CommandError(f"Browse API did not return the expected {expected_count} candidates.")
    return sample


def format_timings(seconds):
    p95 = quantiles(seconds, n=100, method="inclusive")[94]
    return f"{median(seconds) * 1000:7.1f}/{p95 * 1000:<7.1f}"


class Command(BaseCommand):
    help = "Compare Best match and Newest using temporary hackathon posts rolled back at the end."

    def handle(self, *args, **options):
        with transaction.atomic():
            suffix = uuid4().hex
            role = Role.objects.first() or Role.objects.create(name="Backend Developer")
            viewer = make_user(f"benchmark.viewer.{suffix}@rutgers.edu", preferred_roles=[role])
            owner = make_user(f"benchmark.owner.{suffix}@rutgers.edu")
            event = make_event(name=f"Matching benchmark {suffix}")
            deadline = timezone.now() + timedelta(days=3)
            client = Client(HTTP_HOST="localhost")
            client.force_login(viewer)

            self.stdout.write(f"{connection.vendor} | 2 warmups, 30 samples | timing columns in ms (p50/p95)")
            self.stdout.write(
                "Posts  Sort         API total        SQL execute      Opportunity ORM  Match minus score  "
                "Python score     Sort             Serializer       Queries  Scored"
            )
            previous_count = 0
            for count in POST_COUNTS:
                posts = Opportunity.objects.bulk_create([
                    Opportunity(
                        owner=owner, event=event, title=f"Benchmark post {index}",
                        opportunity_type="hackathon", commitment="full", expires_at=deadline,
                    )
                    for index in range(previous_count, count)
                ])
                OpportunityRole.objects.bulk_create([
                    OpportunityRole(opportunity=post, role=role) for post in posts
                ])
                previous_count = count

                for sort in SORTS:
                    params = {"type": "hackathon", "event": event.slug, "sort": sort}
                    for _ in range(WARMUP_RUNS):
                        measure(client, params, count)
                    samples = [measure(client, params, count) for _ in range(MEASURED_RUNS)]
                    total = format_timings([sample.total_seconds for sample in samples])
                    sql = format_timings([sample.sql_seconds for sample in samples])
                    orm = format_timings([sample.orm_seconds for sample in samples])
                    preparation = format_timings([
                        sample.matching_seconds - sample.score_seconds for sample in samples
                    ])
                    scoring = format_timings([sample.score_seconds for sample in samples])
                    sorting = format_timings([sample.sort_seconds for sample in samples])
                    serialization = format_timings([sample.serializer_seconds for sample in samples])
                    queries = median(sample.query_count for sample in samples)
                    scored = median(sample.scored_count for sample in samples)
                    self.stdout.write(
                        f"{count:5}  {sort:11}  {total}  {sql}  {orm}  {preparation}  "
                        f"{scoring}  {sorting}  {serialization}  {queries:7.0f}  {scored:6.0f}"
                    )

            transaction.set_rollback(True)
