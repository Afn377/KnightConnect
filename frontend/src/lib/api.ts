export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }

  /** The visitor has no session, so the page should offer to sign in. */
  get signedOut() {
    return this.status === 401;
  }
}

/** Finds the first message in a DRF error body, however deeply it is nested. */
function firstMessage(body: unknown): string | undefined {
  if (typeof body === "string") return body;
  if (body && typeof body === "object") {
    for (const value of Object.values(body)) {
      const message = firstMessage(value);
      if (message) return message;
    }
  }
  return undefined;
}

/**
 * Calls the KnightConnect API with the session cookie, adding the CSRF token to writes.
 * `path` is relative to /api/, for example `api<Me>("me/")`.
 */
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.method && options.method !== "GET") {
    const csrf = await api<{ csrf_token: string }>("auth/csrf/", { signal: options.signal });
    headers.set("X-CSRFToken", csrf.csrf_token);
    if (typeof options.body === "string") headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/${path}`, {
      ...options, headers, credentials: "include", cache: "no-store",
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError("Could not reach KnightConnect. Check your connection and try again.", 0);
  }

  // Deletes and sign-out answer 204 with no body.
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const fallback = "Could not complete the request. Please try again.";
    throw new ApiError(response.status < 500 ? firstMessage(body) ?? fallback : fallback, response.status);
  }
  return body;
}
