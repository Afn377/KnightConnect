#!/usr/bin/env bash
# Starts the API for the browser tests on a throwaway database. Emails, including the
# sign-in codes the tests need, are written to e2e/.output/backend.log.
set -euo pipefail

python="${1:-python}"
output="$(cd "$(dirname "$0")" && pwd)/.output"
mkdir -p "$output"
rm -f "$output/e2e.sqlite3" "$output/backend.log"

export DJANGO_DEBUG=true PYTHONUNBUFFERED=1
export DATABASE_URL="sqlite:///$output/e2e.sqlite3"
export EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend
# Every test signs in from the same address.
export THROTTLE_LOGIN_CODE=1000/hour THROTTLE_LOGIN_CODE_EMAIL=1000/hour THROTTLE_LOGIN_VERIFY=1000/hour
export THROTTLE_CONNECTION_REQUEST=1000/day THROTTLE_REPORT=1000/day THROTTLE_OPPORTUNITY_CREATE=1000/day

cd "$(dirname "$0")/../../backend"
"$python" manage.py migrate --verbosity 0
"$python" manage.py seed_showcase
exec "$python" manage.py runserver localhost:8000 --noreload > "$output/backend.log" 2>&1
