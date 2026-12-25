"""
Django settings for the KnightConnect backend.

All deployment-specific values are read from environment variables so the
same settings module works locally, in CI, and on Vercel. See .env.example
for the full list.
"""

from pathlib import Path
import os

import dj_database_url
from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent

load_dotenv(BASE_DIR / ".env")
load_dotenv(BASE_DIR.parent / ".env.local")
load_dotenv(BASE_DIR.parent / ".env")


def env_bool(name, default=False):
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def env_list(name, default=""):
    raw = os.environ.get(name, default)
    return [item.strip() for item in raw.split(",") if item.strip()]


DEBUG = env_bool("DJANGO_DEBUG", default=False)

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY") or "dev-only-insecure-secret-key"
# Anyone can read these on GitHub and use them to forge sessions.
if not DEBUG and SECRET_KEY in {"dev-only-insecure-secret-key", "change-me"}:
    raise ImproperlyConfigured("DJANGO_SECRET_KEY must be set to a private value when DEBUG is off.")

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")
# Vercel names every address of a deployment, so previews work without listing them.
VERCEL_HOSTS = [
    os.environ[name]
    for name in ("VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_BRANCH_URL", "VERCEL_URL")
    if os.environ.get(name)
]
ALLOWED_HOSTS += VERCEL_HOSTS


# Application definition

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third party
    "corsheaders",
    "rest_framework",
    # Local
    "core",
    "catalog",
    "accounts",
    "opportunities",
    "connections",
    "matching",
    "safety",
    "analytics",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "core.middleware.RejectNullBytesMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "accounts.middleware.LastSeenMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"


# Database
# DATABASE_URL points at Neon in deployed environments. When it is unset we
# fall back to a local SQLite file so the project runs with zero setup.

DATABASES = {
    "default": dj_database_url.config(
        default=f"sqlite:///{BASE_DIR / 'db.sqlite3'}",
        conn_max_age=int(os.environ.get("DATABASE_CONN_MAX_AGE", "0")),
        conn_health_checks=True,
    )
}

# Neon's pooled endpoint runs PgBouncer in transaction mode, which does not
# support server-side cursors.
if DATABASES["default"]["ENGINE"] == "django.db.backends.postgresql":
    DATABASES["default"]["DISABLE_SERVER_SIDE_CURSORS"] = env_bool(
        "DATABASE_POOLED", default=True
    )

# By default SQLite answers "database is locked" at once, instead of waiting, when two
# simultaneous requests have both read before writing.
if DATABASES["default"]["ENGINE"] == "django.db.backends.sqlite3":
    DATABASES["default"].setdefault("OPTIONS", {})["transaction_mode"] = "IMMEDIATE"


# Cache
# Holds the rate-limit counters. Deployed workers don't share memory, so with
# PostgreSQL the counters live in a table (created by core's first migration).
# Entries are only dropped early past MAX_ENTRIES, whose default of 300 would let
# someone reset their own limits by making up other callers.

CACHE_TABLE = "knightconnect_cache"
CACHE_BACKEND = os.environ.get("CACHE_BACKEND") or (
    "database" if DATABASES["default"]["ENGINE"] == "django.db.backends.postgresql" else "memory"
)
CACHES = {
    "default": {
        "BACKEND": {
            "database": "django.core.cache.backends.db.DatabaseCache",
            "memory": "django.core.cache.backends.locmem.LocMemCache",
        }[CACHE_BACKEND],
        "LOCATION": CACHE_TABLE,
        "OPTIONS": {"MAX_ENTRIES": 100_000},
    }
}


AUTH_USER_MODEL = "accounts.User"


# Password validation

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]


# Internationalization

LANGUAGE_CODE = "en-us"
TIME_ZONE = "America/New_York"
USE_I18N = True
USE_TZ = True


# Static files

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"


# Uploaded media (profile pictures)
# Stored in Cloudflare R2 (S3-compatible) when R2_BUCKET is set, and in a
# local folder otherwise. Serverless hosts like Vercel can't keep local files.

MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"
# Vercel refuses request bodies over 4.5 MB before they reach Django.
AVATAR_MAX_UPLOAD_BYTES = int(os.environ.get("AVATAR_MAX_UPLOAD_BYTES", str(4 * 1024 * 1024)))

if os.environ.get("R2_BUCKET"):
    _default_storage = {
        "BACKEND": "storages.backends.s3.S3Storage",
        "OPTIONS": {
            "bucket_name": os.environ["R2_BUCKET"],
            "endpoint_url": f"https://{os.environ['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com",
            "access_key": os.environ["R2_ACCESS_KEY_ID"],
            "secret_key": os.environ["R2_SECRET_ACCESS_KEY"],
            "region_name": "auto",
            # Public bucket URL or custom domain, e.g. pub-xxxx.r2.dev or media.example.com
            "custom_domain": os.environ.get("R2_PUBLIC_DOMAIN"),
            "querystring_auth": False,
            "file_overwrite": False,
        },
    }
else:
    _default_storage = {"BACKEND": "django.core.files.storage.FileSystemStorage"}

STORAGES = {
    "default": _default_storage,
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"


# Sessions and cookies
# The Next.js frontend authenticates with Django's session cookie. In
# production the frontend and API are served from the same site, so a Lax
# cookie is sufficient.

SESSION_COOKIE_AGE = int(os.environ.get("SESSION_COOKIE_AGE", str(60 * 60 * 24 * 14)))
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SECURE = not DEBUG
CSRF_TRUSTED_ORIGINS = env_list("DJANGO_CSRF_TRUSTED_ORIGINS", "http://localhost:3000")


# HTTPS
# The hosting proxy ends HTTPS and passes the original scheme on, which is how
# Django knows not to redirect a request that already arrived over HTTPS. Set
# DJANGO_SSL_REDIRECT=false behind a proxy that doesn't send X-Forwarded-Proto.

if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_SSL_REDIRECT = env_bool("DJANGO_SSL_REDIRECT", default=not DEBUG)
SECURE_REDIRECT_EXEMPT = [r"^api/health/$"]
SECURE_HSTS_SECONDS = int(os.environ.get("DJANGO_HSTS_SECONDS", "0" if DEBUG else str(60 * 60 * 24 * 30)))
SECURE_REFERRER_POLICY = "same-origin"
# HSTS for subdomains and browser preload lists would commit the whole domain, not just this app.
SILENCED_SYSTEM_CHECKS = ["security.W005", "security.W021"]


# CORS (only needed when the frontend runs on a different origin, e.g. local dev)

CORS_ALLOWED_ORIGINS = env_list("CORS_ALLOWED_ORIGINS", "http://localhost:3000")
CORS_ALLOW_CREDENTIALS = True


# Django REST Framework

# How many proxies in front of the app can be trusted to add the caller's address to
# X-Forwarded-For. Rate limits use it to tell signed-out callers apart. With 0 the header,
# which anyone can send, is ignored. Vercel overwrites it with the real address.
TRUSTED_PROXY_COUNT = int(os.environ.get("TRUSTED_PROXY_COUNT") or ("1" if os.environ.get("VERCEL") else "0"))

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "core.authentication.SessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    # The avatar upload is the only endpoint that takes a form.
    "DEFAULT_PARSER_CLASSES": ["core.parsers.JSONParser"],
    # DRF's HTML pages are only for looking around during development.
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
        *(["rest_framework.renderers.BrowsableAPIRenderer"] if DEBUG else []),
    ],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 20,
    "NUM_PROXIES": TRUSTED_PROXY_COUNT,
    "DEFAULT_THROTTLE_RATES": {
        # Login code requests, per client (user or IP) and per target email. Students on
        # campus Wi-Fi can share one address, so the per-client limits leave room for a
        # crowd; the per-email limit and the attempts per code are what stop guessing.
        "login_code": os.environ.get("THROTTLE_LOGIN_CODE", "200/hour"),
        "login_code_email": os.environ.get("THROTTLE_LOGIN_CODE_EMAIL", "5/hour"),
        "login_verify": os.environ.get("THROTTLE_LOGIN_VERIFY", "300/hour"),
        "admin_login": os.environ.get("THROTTLE_ADMIN_LOGIN", "10/hour"),
        "opportunity_create": os.environ.get("THROTTLE_OPPORTUNITY_CREATE", "30/day"),
        "report": os.environ.get("THROTTLE_REPORT", "10/day"),
        "connection_request": os.environ.get("THROTTLE_CONNECTION_REQUEST", "30/day"),
        "analytics": os.environ.get("THROTTLE_ANALYTICS", "600/hour"),
        "catalog_create": os.environ.get("THROTTLE_CATALOG_CREATE", "30/day"),
    },
}


# Email
# Locally, emails (including one-time login codes) are printed to the console. A
# deployment must choose a backend, or students would wait for codes that only
# reach the server's log.

EMAIL_BACKEND = os.environ.get("EMAIL_BACKEND")
if not EMAIL_BACKEND:
    if not DEBUG:
        raise ImproperlyConfigured("EMAIL_BACKEND must be set when DEBUG is off.")
    EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
EMAIL_HOST = os.environ.get("EMAIL_HOST", "localhost")
EMAIL_PORT = int(os.environ.get("EMAIL_PORT", "25"))
EMAIL_HOST_USER = os.environ.get("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.environ.get("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = env_bool("EMAIL_USE_TLS")
# Without one, a mail server that doesn't answer would hang the request.
EMAIL_TIMEOUT = int(os.environ.get("EMAIL_TIMEOUT", "10"))
DEFAULT_FROM_EMAIL = os.environ.get("DEFAULT_FROM_EMAIL", "KnightConnect <no-reply@localhost>")


# Logging
# Hosts collect stderr. Without this Django only logs to the console in DEBUG.

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"plain": {"format": "{asctime} {levelname} {name}: {message}", "style": "{"}},
    "handlers": {"stderr": {"class": "logging.StreamHandler", "formatter": "plain"}},
    "root": {"handlers": ["stderr"], "level": os.environ.get("LOG_LEVEL", "INFO")},
    "loggers": {
        "django": {"handlers": ["stderr"], "level": "INFO", "propagate": False},
        # Server errors only; every 4xx answer would be a warning.
        "django.request": {"level": "ERROR"},
    },
}


# KnightConnect

# Where students open the app, for links in emails.
FRONTEND_URL = os.environ.get("FRONTEND_URL") or (
    f"https://{VERCEL_HOSTS[0]}" if VERCEL_HOSTS else "http://localhost:3000"
)

ALLOWED_EMAIL_DOMAINS = env_list(
    "ALLOWED_EMAIL_DOMAINS", "rutgers.edu,scarletmail.rutgers.edu"
)

LOGIN_CODE_LENGTH = 6
LOGIN_CODE_TTL_MINUTES = int(os.environ.get("LOGIN_CODE_TTL_MINUTES", "10"))
LOGIN_CODE_MAX_ATTEMPTS = int(os.environ.get("LOGIN_CODE_MAX_ATTEMPTS", "5"))

# Deleted accounts can be restored by signing in again within this window.
ACCOUNT_DELETION_GRACE_DAYS = int(os.environ.get("ACCOUNT_DELETION_GRACE_DAYS", "3"))


# Shared secret Vercel Cron sends as "Authorization: Bearer <secret>" when calling
# /api/internal/maintenance/. The endpoint refuses every call while it is unset.
CRON_SECRET = os.environ.get("CRON_SECRET", "")


# Matching
# Relative importance of each scoring factor. Factors that don't apply to a
# pairing (e.g. an opportunity with no preferred skills) are left out and the
# remaining weights are renormalized, so scores always fall between 0 and 1.
MATCHING_WEIGHTS = {
    "skills": 0.30,
    "role": 0.25,
    "event": 0.15,
    "availability": 0.20,
    "interests": 0.15,
    "commitment": 0.10,
}
MATCHING_RESULT_LIMIT = int(os.environ.get("MATCHING_RESULT_LIMIT", "20"))
# Fewer results than this are flagged as sparse so the frontend can explain them.
MATCHING_SPARSE_THRESHOLD = 3
