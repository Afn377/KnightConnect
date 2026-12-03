"""Create a repeatable, larger dataset for HTTP/API load testing.

Examples (run from ``backend/``):
    DATABASE_URL=sqlite:///db.sqlite3 python manage.py seed_load_test --reset
    DATABASE_URL=sqlite:///db.sqlite3 python manage.py seed_load_test --users 1000 --opportunities 750 --requests 5000

Generated accounts use the ``loadtest-`` prefix and are fake. This command
refuses to run on a database with non-demo student accounts unless explicitly
overridden, to reduce the chance of polluting a pilot database.
"""

import random
from datetime import timedelta

from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from django.utils import timezone
from accounts.models import User, UserSkill
from catalog.models import Event, Interest, Role, Skill
from connections.models import ConnectionRequest
from opportunities.models import Opportunity, OpportunityRole, OpportunitySkill


PREFIX = "loadtest-"
DOMAIN = "scarletmail.rutgers.edu"
STATUS_WEIGHTS = [("pending", 30), ("accepted", 25), ("declined", 25), ("cancelled", 15), ("expired", 5)]
MAJORS = ["Computer Science", "Data Science", "Information Technology", "Electrical Engineering", "Mathematics", "Design", "Business Analytics"]
YEARS = ["freshman", "sophomore", "junior", "senior", "grad"]
FIRST_NAMES = ["Aarav", "Maya", "Jordan", "Priya", "Ethan", "Sofia", "Noah", "Aisha", "Liam", "Zara", "Lucas", "Mei", "Omar", "Elena", "Dev", "Chloe", "Marcus", "Nina", "Ravi", "Grace"]
LAST_NAMES = ["Patel", "Kim", "Nguyen", "Garcia", "Shah", "Chen", "Okafor", "Rossi", "Singh", "Cohen", "Ali", "Park", "Lopez", "Mehta", "Brown", "Wu"]
PROJECTS = [
    ("Campus Dining Wait Times", "Estimate dining hall lines and share live wait times around campus."),
    ("Accessible Campus Map", "Map accessible routes and flag stairs, elevators, and temporary closures."),
    ("AI Study Buddy", "Build a study companion that quizzes students from their own course notes."),
    ("Hackathon Team Finder", "Help students find teammates by skills, interests, and availability."),
    ("Textbook Price Tracker", "Compare textbook prices and let students share affordable options."),
    ("Club Event Finder", "Create a searchable calendar for student organization events."),
    ("Bus Arrival Accuracy", "Compare scheduled and actual campus bus arrivals by route."),
    ("Food Pantry Inventory", "Help campus food pantries publish current inventory and hours."),
]


class Command(BaseCommand):
    help = "Create fake users, hackathon opportunities, and requests for API/load testing."

    def add_arguments(self, parser):
        parser.add_argument("--users", type=int, default=1000)
        parser.add_argument("--opportunities", type=int, default=750)
        parser.add_argument("--requests", type=int, default=5000)
        parser.add_argument("--seed", type=int, default=42)
        parser.add_argument("--reset", action="store_true", help="Replace prior load-test data first.")
        parser.add_argument("--allow-real-data", action="store_true", help="Override the real-account safety check.")

    def handle(self, *args, **options):
        users_count, opportunities_count, requests_count = options["users"], options["opportunities"], options["requests"]
        if users_count < 10 or opportunities_count < 1 or requests_count < 0:
            raise CommandError("Use at least 10 users, 1 opportunity, and a non-negative request count.")
        real_count = User.objects.exclude(email__startswith=PREFIX).filter(is_staff=False).count()
        if real_count and not options["allow_real_data"]:
            raise CommandError(
                f"This database has {real_count} non-load-test student account(s). Use a local test database, "
                "or pass --allow-real-data only if this is an isolated test database."
            )
        if options["reset"]:
            self.reset()
        elif User.objects.filter(email__startswith=PREFIX).exists():
            raise CommandError("Load-test data already exists. Pass --reset to replace it.")

        self.random = random.Random(options["seed"])
        self.stdout.write(f"Target database: {connection.vendor} ({connection.settings_dict['NAME']})")
        self.stdout.write("Creating synthetic data; no real email is sent.")
        with transaction.atomic():
            call_command("seed_catalog", stdout=self.stdout)
            users = self.create_users(users_count)
            event = self.create_event()
            opportunities = self.create_opportunities(users, event, opportunities_count)
            request_count = self.create_requests(users, opportunities, requests_count)

        self.stdout.write(self.style.SUCCESS(
            f"Created {len(users)} users, {len(opportunities)} opportunities, {request_count} requests, "
            f"and 1 event (seed={options['seed']})."
        ))

    def reset(self):
        users = User.objects.filter(email__startswith=PREFIX)
        opportunities = Opportunity.objects.filter(owner__in=users)
        ConnectionRequest.objects.filter(opportunity__in=opportunities).delete()
        opportunities.delete()
        EventInterest.objects.filter(user__in=users).delete()
        users.delete()
        Event.objects.filter(slug="load-test-hackathon").delete()

    def create_users(self, count):
        rng = self.random
        all_skills = list(Skill.objects.all())
        all_roles = list(Role.objects.all())
        all_interests = list(Interest.objects.all())
        now = timezone.now()
        users = [User(
            email=f"{PREFIX}{i:05d}@{DOMAIN}",
            display_name=f"{rng.choice(FIRST_NAMES)} {rng.choice(LAST_NAMES)}",
            major=rng.choices(MAJORS, weights=[40, 12, 10, 8, 6, 5, 6])[0],
            year=rng.choices(YEARS, weights=[15, 25, 30, 22, 8])[0],
            bio="Synthetic load-test student profile.",
            availability=rng.sample(
                ["weekend_morning", "weekend_afternoon", "weekend_evening", "weekday_evening", "weekday_afternoon", "weekday_morning"],
                rng.randint(1, 4),
            ),
            commitment=rng.choices(["full", "partial"], weights=[60, 40])[0],
            open_to_requests=rng.random() > 0.1,
            last_seen_at=now - timedelta(hours=rng.randint(0, 24 * 30)),
        ) for i in range(1, count + 1)]
        User.objects.bulk_create(users, batch_size=500)
        users = list(User.objects.filter(email__startswith=PREFIX).order_by("email"))

        skill_links, role_links, interest_links, event_interest_links = [], [], [], []
        for user in users:
            chosen_skills = rng.sample(all_skills, min(len(all_skills), rng.randint(2, 6)))
            skill_links.extend(UserSkill(user=user, skill=skill, proficiency=rng.choices(
                ["beginner", "intermediate", "advanced"], weights=[30, 45, 25]
            )[0]) for skill in chosen_skills)
            role_links.extend((user, role) for role in rng.sample(all_roles, min(len(all_roles), rng.randint(1, 2))))
            interest_links.extend((user, interest) for interest in rng.sample(all_interests, min(len(all_interests), rng.randint(1, 3))))
        UserSkill.objects.bulk_create(skill_links, batch_size=1000)
        through_roles = User.preferred_roles.through
        through_interests = User.interests.through
        through_roles.objects.bulk_create([through_roles(user_id=u.pk, role_id=r.pk) for u, r in role_links], batch_size=1000)
        through_interests.objects.bulk_create([through_interests(user_id=u.pk, interest_id=i.pk) for u, i in interest_links], batch_size=1000)
        return users

    def create_event(self):
        now = timezone.now()
        event, _ = Event.objects.get_or_create(
            slug="load-test-hackathon",
            defaults={
                "name": "Load Test Hackathon",
                "description": "Synthetic event used for local API performance testing.",
                "starts_at": now + timedelta(days=14),
                "ends_at": now + timedelta(days=15),
                "recruiting_ends_at": now + timedelta(days=14),
            },
        )
        return event

    def create_opportunities(self, users, event, count):
        rng, now = self.random, timezone.now()
        interests, roles, skills = list(Interest.objects.all()), list(Role.objects.all()), list(Skill.objects.all())
        posts = []
        for i in range(count):
            title, description = PROJECTS[i % len(PROJECTS)]
            posts.append(Opportunity(
                owner=users[i % len(users)], event=event, title=f"{title} — Team {i + 1:04d}",
                description=description, project_ideas=description,
                required_availability="Available for at least two event days.",
                opportunity_type="hackathon", status="open", commitment=rng.choices(["full", "partial"], [65, 35])[0],
                availability=rng.sample(["weekend_morning", "weekend_afternoon", "weekend_evening", "weekday_evening"], rng.randint(1, 3)),
                event_availability=[], team_capacity=rng.choices([3, 4, 5, 6], [15, 50, 25, 10])[0],
                expires_at=now + timedelta(days=rng.randint(2, 13)), published_at=now - timedelta(days=rng.randint(0, 10)),
            ))
        Opportunity.objects.bulk_create(posts, batch_size=500)
        posts = list(Opportunity.objects.filter(owner__email__startswith=PREFIX).order_by("created_at", "title"))
        role_links, skill_links, interest_links = [], [], []
        for post in posts:
            role_links.extend(OpportunityRole(opportunity=post, role=role) for role in rng.sample(roles, min(len(roles), rng.randint(1, 3))))
            for skill in rng.sample(skills, min(len(skills), rng.randint(2, 5))):
                skill_links.append(OpportunitySkill(opportunity=post, skill=skill, requirement_type=rng.choices(["required", "preferred"], [45, 55])[0]))
            # Skew event topics to model popular interests while retaining variety.
            interest_links.extend((post, interest) for interest in rng.sample(interests, min(len(interests), rng.randint(1, 2))))
        OpportunityRole.objects.bulk_create(role_links, batch_size=1000)
        OpportunitySkill.objects.bulk_create(skill_links, batch_size=1000)
        through = Opportunity.interests.through
        through.objects.bulk_create([through(opportunity_id=p.pk, interest_id=i.pk) for p, i in interest_links], batch_size=1000)
        return posts

    def create_requests(self, users, opportunities, target):
        if target == 0:
            return 0
        rng = self.random
        requests = []
        user_positions = {user.pk: index for index, user in enumerate(users)}
        roles_by_post = {
            post.pk: list(post.roles.all())
            for post in Opportunity.objects.filter(pk__in=[post.pk for post in opportunities]).prefetch_related("roles")
        }
        per_post_counts = [0] * len(opportunities)
        accepted_by_post = [0] * len(opportunities)
        now = timezone.now()
        for index in range(target):
            post_index = index % len(opportunities)
            post = opportunities[post_index]
            owner = post.owner
            # Give each post a distinct candidate for each request, respecting
            # the pending-pair uniqueness constraint without quadratic lookups.
            candidate_index = (user_positions[owner.pk] + 1 + per_post_counts[post_index]) % len(users)
            per_post_counts[post_index] += 1
            candidate = users[candidate_index]
            kind = rng.choices(["join", "invite"], [75, 25])[0]
            sender, recipient = (candidate, owner) if kind == "join" else (owner, candidate)
            status = rng.choices([s for s, _ in STATUS_WEIGHTS], [w for _, w in STATUS_WEIGHTS])[0]
            if status == "accepted" and accepted_by_post[post_index] >= post.team_capacity - 1:
                status = rng.choices(["pending", "declined", "cancelled", "expired"], [40, 33, 20, 7])[0]
            if status == "accepted":
                accepted_by_post[post_index] += 1
            post_roles = roles_by_post[post.pk]
            requests.append(ConnectionRequest(
                opportunity=post, opportunity_title=post.title, opportunity_role=rng.choice(post_roles) if post_roles else None,
                kind=kind, sender=sender, recipient=recipient, message="Synthetic test request.", status=status,
                responded_at=None if status == "pending" else now - timedelta(days=rng.randint(0, 10)),
            ))
        ConnectionRequest.objects.bulk_create(requests, batch_size=1000)
        return ConnectionRequest.objects.filter(opportunity__in=opportunities).count()
