import { api, ApiError } from "@/lib/api";
import type { StudentSummary } from "@/lib/students";
import type { CatalogEntry, OwnPost } from "../posts-api";

export type TeamMember = Omit<StudentSummary, "avatar_url"> & {
  is_owner: boolean;
  role: CatalogEntry | null;
};

export type PostRequest = {
  id: string;
  role: CatalogEntry | null;
  sender: StudentSummary;
  recipient: StudentSummary;
  message: string;
  fit: { label: string }[];
  created_at: string;
};

export type RequestPage = { count: number; results: PostRequest[] };

export type ManagedPost = {
  post: OwnPost;
  team: TeamMember[];
  incoming: RequestPage;
  outgoing: RequestPage;
  loadedAt: number;
};

const none: RequestPage = { count: 0, results: [] };

export async function loadManagedPost(id: string, signal: AbortSignal): Promise<ManagedPost> {
  const post = await api<OwnPost>(`opportunities/${encodeURIComponent(id)}/`, { signal });
  if (!post.is_owner) throw new ApiError("This post isn’t available.", 404);
  if (post.status === "draft") return { post, team: [], incoming: none, outgoing: none, loadedAt: Date.now() };

  const waiting = `requests/?opportunity=${post.id}&status=pending`;
  const [team, incoming, outgoing] = await Promise.all([
    api<TeamMember[]>(`opportunities/${post.id}/team/`, { signal }),
    api<RequestPage>(`${waiting}&box=incoming`, { signal }),
    api<RequestPage>(`${waiting}&box=outgoing`, { signal }),
  ]);
  return { post, team, incoming, outgoing, loadedAt: Date.now() };
}
