import { api } from "./api";
import type { StudentSummary } from "./students";

export type Suggestions = {
  results: { match_id: string; explanations: { label: string }[]; candidate: StudentSummary }[];
  sparse: boolean;
};

// Each load is recorded as recommendations shown, so returning from a profile reuses a recent one.
const REUSE_MS = 5 * 60 * 1000;
const recent = new Map<string, { suggestions: Suggestions; loadedAt: number }>();

export async function loadSuggestions(postId: string, reuse: boolean, signal: AbortSignal) {
  const saved = recent.get(postId);
  if (reuse && saved && Date.now() - saved.loadedAt < REUSE_MS) return saved.suggestions;
  const suggestions = await api<Suggestions>(`opportunities/${postId}/matches/`, { signal });
  recent.set(postId, { suggestions, loadedAt: Date.now() });
  return suggestions;
}

/** Call after a change to who fits, such as editing a post or blocking someone. */
export function forgetSuggestions() {
  recent.clear();
}
