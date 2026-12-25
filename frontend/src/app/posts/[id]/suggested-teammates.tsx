"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { studentName, type StudentSummary } from "@/lib/students";
import type { OwnPost } from "../posts-api";
import { InviteDialog } from "./invite-dialog";
import type { ManagedPost, PostRequest } from "./manage-data";
import { StudentHeading } from "./student-heading";
import { Fit } from "./waiting-request";

type Suggestion = {
  match_id: string;
  explanations: { label: string }[];
  candidate: StudentSummary;
};
type Suggestions = { results: Suggestion[]; sparse: boolean };

function recordProfileView(matchId: string) {
  // Best effort: a failure here must never get in the way of opening the profile.
  void api("analytics/track/", {
    method: "POST",
    body: JSON.stringify({ event_type: "recommendation_viewed", match_result: matchId }),
  }).catch(() => undefined);
}

// Each load is recorded as recommendations shown, so returning from a profile reuses a recent one.
const REUSE_MS = 5 * 60 * 1000;
const recent = new Map<string, { suggestions: Suggestions; loadedAt: number }>();

async function loadSuggestions(postId: string, reuse: boolean, signal: AbortSignal) {
  const saved = recent.get(postId);
  if (reuse && saved && Date.now() - saved.loadedAt < REUSE_MS) return saved.suggestions;
  const suggestions = await api<Suggestions>(`opportunities/${postId}/matches/`, { signal });
  recent.set(postId, { suggestions, loadedAt: Date.now() });
  return suggestions;
}

function SparseNote({ post, empty, someoneAsked }: { post: OwnPost; empty: boolean; someoneAsked: boolean }) {
  const requiresSkills = post.skills.some(({ requirement_type }) => requirement_type === "required");
  return (
    <p className="mb-3 rounded-lg border border-dashed border-gray-300 bg-white p-4 text-sm text-gray-600">
      {empty ? `No ${someoneAsked ? "other " : ""}students fit this post right now.` : "Only a few students fit this post right now."}
      {requiresSkills && <> Students need every required skill to be suggested, so <Link href={`/posts/${post.id}/edit`} className="text-(--color-scarlet) underline">making some of them preferred</Link> can bring up more people.</>}
      {" "}New profiles are added all the time, so check back later.
    </p>
  );
}

/** Ranked students to invite. */
export function SuggestedTeammates({ data, onInvited }: { data: ManagedPost; onInvited: (invite: PostRequest) => void }) {
  const { post, team, incoming, outgoing } = data;
  const headingId = useId();
  const [result, setResult] = useState<{ suggestions?: Suggestions; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  const [inviting, setInviting] = useState<StudentSummary>();

  useEffect(() => {
    const controller = new AbortController();
    loadSuggestions(post.id, attempt === 0, controller.signal)
      .then((suggestions) => {
        if (!controller.signal.aborted) setResult({ suggestions });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setResult({ error: error instanceof ApiError ? error.message : "Could not load suggestions." });
      });
    return () => controller.abort();
  }, [attempt, post.id]);

  function reload() {
    setResult(undefined);
    setAttempt((value) => value + 1);
  }

  const suggestions = result?.suggestions;
  const members = new Set(team.map(({ id }) => id));
  const invited = new Set(outgoing.results.map(({ recipient }) => recipient.id));
  const asking = new Set(incoming.results.map(({ sender }) => sender.id));
  const available = suggestions?.results.filter(({ candidate }) => !members.has(candidate.id)) ?? [];

  return (
    <section aria-labelledby={headingId} aria-busy={!result} className="border-t border-gray-200 pt-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={headingId} className="text-lg font-bold">Suggested teammates</h2>
        {suggestions && <button type="button" onClick={reload} className="text-sm underline">Refresh suggestions</button>}
      </div>
      {!result && <p role="status" className="text-sm text-gray-600">Finding students who fit…</p>}
      {result?.error && (
        <div role="alert" className="rounded-lg border border-gray-200 bg-white p-4 text-sm">
          <p>{result.error}</p>
          <button type="button" className="mt-2 underline" onClick={reload}>Try again</button>
        </div>
      )}
      {suggestions && (suggestions.sparse || !available.length) && <SparseNote post={post} empty={!available.length} someoneAsked={members.size > 1 || invited.size > 0 || asking.size > 0} />}
      <ol className="grid gap-3 sm:grid-cols-2">
        {available.map(({ match_id: matchId, candidate, explanations }) => (
          <li key={matchId} className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <StudentHeading student={candidate} postId={post.id} onOpen={() => recordProfileView(matchId)} />
            <Fit reasons={explanations} />
            <div className="mt-auto">
              {invited.has(candidate.id) ? <p className="rounded-md bg-gray-100 px-3 py-2 text-center text-sm text-gray-700">Invite sent</p>
                : asking.has(candidate.id) ? <p className="rounded-md bg-gray-100 px-3 py-2 text-center text-sm text-gray-700">Waiting for your answer above</p>
                  : (
                    <button type="button" onClick={() => setInviting(candidate)} aria-label={`Invite ${studentName(candidate)}`}
                      className="w-full rounded-md bg-(--color-scarlet) px-3 py-2 text-sm font-semibold text-white hover:bg-(--color-scarlet-dark)">Invite</button>
                  )}
            </div>
          </li>
        ))}
      </ol>
      {inviting && (
        <InviteDialog post={post} student={inviting} onClose={() => setInviting(undefined)}
          onSent={(invite) => {
            setInviting(undefined);
            onInvited(invite);
          }} />
      )}
    </section>
  );
}
