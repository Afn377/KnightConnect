/** Where the API is. An empty value means the same address as the site itself. */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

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

function waitTime(seconds: number) {
  const [count, unit] = seconds > 3600 ? [Math.ceil(seconds / 3600), "hour"] : [Math.ceil(seconds / 60), "minute"];
  return count ? `${count} ${unit}${count === 1 ? "" : "s"}` : "a while";
}

/** What to tell a student about an error answer, in place of the framework's own wording. */
export function errorText(status: number, body: unknown) {
  const message = status < 500 ? firstMessage(body) : undefined;
  if (status === 401) return "You’ve been signed out. Sign in again to continue.";
  if (status === 404) return "This is no longer available.";
  if (status === 429) {
    return `Too many tries. Please wait ${waitTime(Number(message?.match(/(\d+) second/)?.[1]))} and try again.`;
  }
  return message ?? "Could not complete the request. Please try again.";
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
  if (!response.ok) throw new ApiError(errorText(response.status, body), response.status);
  return body;
}
