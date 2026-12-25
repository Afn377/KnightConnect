from django.core.management import call_command
from django.db import migrations

CACHE_TABLE = "knightconnect_cache"


def create_cache_table(apps, schema_editor):
    call_command("createcachetable", CACHE_TABLE, database=schema_editor.connection.alias, verbosity=0)


def drop_cache_table(apps, schema_editor):
    schema_editor.execute(f"DROP TABLE IF EXISTS {schema_editor.quote_name(CACHE_TABLE)}")


class Migration(migrations.Migration):
    """Create the table behind Django's database cache, which holds the rate-limit counters."""

    dependencies = []

    operations = [migrations.RunPython(create_cache_table, drop_cache_table)]
