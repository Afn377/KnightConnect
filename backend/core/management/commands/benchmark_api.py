"""Measure repeatable GET endpoint timings against a seeded local database.

This uses Django's test client, so it includes routing, middleware, auth,
serialization, and database work but excludes network/server-process latency.
Each sample runs in a rolled-back transaction so GET endpoints that record
match history do not grow the test database while the benchmark runs.

    DATABASE_URL=sqlite:///db.sqlite3 python manage.py benchmark_api
"""

from statistics import median, quantiles
from time import perf_counter

from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from django.test import Client

from accounts.models import User
from connections.models import ConnectionRequest
from opportunities.models import Opportunity


class Command(BaseCommand):
    help = "Benchmark common read-only API endpoints using Django's in-process test client."

    def add_arguments(self, parser):
        parser.add_argument("--samples", type=int, default=30)
        parser.add_argument("--warmups", type=int, default=2)
        parser.add_argument("--only", help="Run endpoints whose label contains this text, e.g. requests.")
        parser.add_argument("--prefix", default="loadtest-", help="Email prefix used to select the benchmark user.")

    def handle(self, *args, **options):
        samples, warmups = options["samples"], options["warmups"]
        if samples < 2 or warmups < 0:
            raise CommandError("Use at least 2 measured samples and a non-negative warmup count.")
        user = User.objects.filter(email__startswith=options["prefix"]).order_by("email").first()
        if user is None:
            raise CommandError(f"No benchmark user found with email prefix {options['prefix']!r}; run seed_load_test first.")
        opportunity = Opportunity.objects.filter(owner=user, status=Opportunity.Status.OPEN).first()
        if opportunity is None:
            raise CommandError("The selected benchmark user needs at least one open opportunity.")
        request_ = ConnectionRequest.objects.filter(sender=user).first() or ConnectionRequest.objects.filter(recipient=user).first()

        client = Client(HTTP_HOST="localhost")
        client.force_login(user)
        public_user = User.objects.exclude(pk=user.pk).filter(email__startswith=options["prefix"]).first()
        endpoints = [
            ("Health", "/api/health/"),
            ("Skills catalog", "/api/skills/"),
            ("Roles catalog", "/api/roles/"),
            ("Interests catalog", "/api/interests/"),
            ("Events catalog", "/api/events/"),
            ("My profile", "/api/me/"),
            ("Contact methods", "/api/me/contact-methods/"),
            ("Public profile", f"/api/users/{public_user.pk}/") if public_user else None,
            ("Browse newest", "/api/opportunities/?type=hackathon&event=load-test-hackathon&sort=newest"),
            ("Browse best match", "/api/opportunities/?type=hackathon&event=load-test-hackathon&sort=best_match"),
            ("My opportunities", "/api/opportunities/mine/"),
            ("Opportunity detail", f"/api/opportunities/{opportunity.pk}/"),
            ("Opportunity team", f"/api/opportunities/{opportunity.pk}/team/"),
            ("Opportunity matches", f"/api/opportunities/{opportunity.pk}/matches/"),
            ("Recommendations", "/api/recommendations/"),
            ("My requests", "/api/requests/"),
            ("Request detail", f"/api/requests/{request_.pk}/") if request_ else None,
            ("My blocks", "/api/blocks/"),
        ]
        endpoints = [item for item in endpoints if item]
        if options["only"]:
            needle = options["only"].casefold()
            endpoints = [item for item in endpoints if needle in item[0].casefold()]
            if not endpoints:
                raise CommandError(f"No endpoint labels contain {options['only']!r}.")

        self.stdout.write(f"Target database: {connection.vendor} ({connection.settings_dict['NAME']})")
        self.stdout.write(f"Django test client | {warmups} warmups, {samples} samples per endpoint")
        self.stdout.write("Endpoint                 HTTP   p50 ms   p90 ms   p95 ms   SQL p50 ms   queries p50")
        failures = []
        for name, path in endpoints:
            for _ in range(warmups):
                self.measure(client, path)
            timings, sql_timings, query_counts = [], [], []
            for _ in range(samples):
                result = self.measure(client, path)
                if result["status"] != 200:
                    failures.append((name, result["status"]))
                    break
                timings.append(result["total"])
                sql_timings.append(result["sql"])
                query_counts.append(result["queries"])
            if timings:
                self.stdout.write(
                    f"{name:24}  200  {self.percentile(timings, 50):7.1f}  "
                    f"{self.percentile(timings, 90):7.1f}  {self.percentile(timings, 95):7.1f}  "
                    f"{median(sql_timings) * 1000:10.1f}  {median(query_counts):11.0f}"
                )
            else:
                self.stdout.write(f"{name:24}  FAILED ({failures[-1][1]})")
        if failures:
            summary = ", ".join(f"{name}: HTTP {status}" for name, status in failures)
            raise CommandError(f"Some endpoint requests failed: {summary}")

    @staticmethod
    def percentile(seconds, percentile):
        if percentile == 50:
            return median(seconds) * 1000
        return quantiles(seconds, n=100, method="inclusive")[percentile - 1] * 1000

    @staticmethod
    def measure(client, path):
        query_time = 0.0
        query_count = 0

        def time_query(execute, sql, params, many, context):
            nonlocal query_time, query_count
            started = perf_counter()
            try:
                return execute(sql, params, many, context)
            finally:
                query_time += perf_counter() - started
                query_count += 1

        # Matching GETs persist a MatchResult batch. Roll back all endpoint-side
        # writes so repeat runs are comparable and don't leave benchmark artifacts.
        with transaction.atomic():
            with connection.execute_wrapper(time_query):
                started = perf_counter()
                response = client.get(path)
                elapsed = perf_counter() - started
            transaction.set_rollback(True)
        return {"status": response.status_code, "total": elapsed, "sql": query_time, "queries": query_count}
