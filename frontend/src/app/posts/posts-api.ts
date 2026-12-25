const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export type CatalogEntry = { slug: string; name: string };
export type EventEntry = CatalogEntry & {
  status: string;
  is_recruiting: boolean;
  recruiting_ends_at: string;
};
export type OwnPost = {
  id: string;
  title: string;
  description: string;
  opportunity_type: string;
  event: CatalogEntry | null;
  event_availability: unknown[];
  status: string;
  close_reason: string;
  is_owner: boolean;
  location_type: string;
  draft_step: number;
  expires_at: string | null;
  published_at: string | null;
  interests: CatalogEntry[];
  project_ideas: string;
  roles: { role: CatalogEntry; notes: string }[];
  skills: { skill: CatalogEntry; requirement_type: string }[];
  team_capacity: number;
  confirmed: number;
  spots_remaining: number;
  commitment: string;
  required_availability: string;
  pending_requests: number | null;
};

export class PostsApiError extends Error {
  /** `field` is the request field the message is about, when the API names one. */
  constructor(message: string, readonly status: number, readonly field?: string) {
    super(message);
  }
}

export async function postsApi<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.method && options.method !== "GET") {
    const csrf = await postsApi<{ csrf_token: string }>("auth/csrf/");
    headers.set("X-CSRFToken", csrf.csrf_token);
    if (options.body) headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/${path}`, {
      ...options, headers, credentials: "include", cache: "no-store",
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new PostsApiError("Could not reach KnightConnect. Check your connection and try again.", 0);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const values = body && typeof body === "object" ? Object.values(body).flat() : [];
    const message = values.find((value) => typeof value === "string");
    throw new PostsApiError(
      typeof message === "string" ? message : "Could not complete the request. Please try again.",
      response.status,
      Object.keys(body ?? {}).find((key) => key !== "detail" && key !== "non_field_errors"),
    );
  }
  return body;
}
