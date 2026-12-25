"use client";

import { Check, CircleCheck, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { forgetSuggestions } from "@/lib/suggestions";
import { postsApi, PostsApiError, type CatalogEntry, type EventEntry, type OwnPost } from "../posts-api";

const steps = ["Choose a hackathon", "Project Interests", "Teammates Needed", "Availability"];
const descriptions = [
  "Select an event and recruiting deadline.",
  "You can form a team before deciding what to build.",
  "Add open roles, capacity, and skills.",
  "Set the minimum commitment required from teammates.",
];
const field = "w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-normal focus-visible:outline-2 focus-visible:outline-(--color-scarlet) aria-invalid:border-red-600";
const primary = "rounded-md bg-(--color-scarlet) px-4 py-2 text-sm font-semibold text-white hover:bg-(--color-scarlet-dark) disabled:opacity-60";
const secondary = "rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-gray-50 disabled:opacity-60";

// The step that shows each API field, so an error from the server can be shown next to its field.
const fieldSteps: Record<string, number> = {
  location_type: 1, event: 1, expires_at: 1,
  title: 2, description: 2, interests: 2, project_ideas: 2,
  roles: 3, team_capacity: 3, skills: 3,
  commitment: 4, required_availability: 4,
};
type FormError = { message: string; field?: string };
type ControlProps = { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string };

const maxTeam = 12;
const maxOpenTime = 30 * 24 * 60 * 60 * 1000;
const deadlineFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

function generatedTitle(eventName: string) {
  return `${eventName.slice(0, 96)} Teammates Needed`;
}

function skillSlugs(post: OwnPost | undefined, requirement: string) {
  return post?.skills.filter(({ requirement_type }) => requirement_type === requirement).map(({ skill }) => skill.slug) ?? [];
}

function localDateTime(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function deadlineError(deadline: string, event?: EventEntry, publishedAt?: string | null): FormError | undefined {
  const problem = (message: string) => ({ field: "expires_at", message });
  if (!deadline) return problem("Choose a recruiting deadline.");
  const time = new Date(deadline).getTime();
  const now = Date.now();
  if (!Number.isFinite(time) || time <= now) return problem("Choose a deadline in the future.");
  if (event && time > Date.parse(event.recruiting_ends_at)) return problem("Choose a deadline by the hackathon’s recruiting cutoff.");
  if (time > (publishedAt ? Date.parse(publishedAt) : now) + maxOpenTime) {
    return problem(`Recruiting can stay open for up to 30 days${publishedAt ? " after a post is published" : ""}.`);
  }
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-medium">{label}{children}</label>;
}

function CatalogPicker({ label, hint, control, options, selected, onChange }: {
  label: string;
  hint?: string;
  control: ControlProps;
  options: CatalogEntry[];
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  const select = useRef<HTMLSelectElement>(null);
  return (
    <div className="space-y-2">
      <Field label={label}>
        <select ref={select} {...control} className={field} value="" onChange={(event) => {
          if (event.target.value) onChange([...selected, event.target.value]);
        }}>
          <option value="">Choose an option</option>
          {options.filter(({ slug }) => !selected.includes(slug)).map(({ slug, name }) => (
            <option key={slug} value={slug}>{name}</option>
          ))}
        </select>
      </Field>
      {hint && <p id={`${control.id}-hint`} className="text-xs text-gray-600">{hint}</p>}
      <ul aria-label={`Selected: ${label}`} aria-live="polite" className="flex flex-wrap gap-1.5">
        {selected.map((slug) => {
          const name = options.find((entry) => entry.slug === slug)?.name ?? slug;
          return (
            <li key={slug}>
              <button type="button" aria-label={`Remove ${name}`}
                onClick={() => {
                  onChange(selected.filter((value) => value !== slug));
                  select.current?.focus();
                }}
                className="tag hover:bg-gray-200">
                {name}<X size={12} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The four-step hackathon recruiting form, shared by new posts, saved drafts, and editing a published post. */
export function PostForm({ post, events, tracks, roles, skills }: {
  post?: OwnPost;
  events: EventEntry[];
  tracks: CatalogEntry[];
  roles: CatalogEntry[];
  skills: CatalogEntry[];
}) {
  const live = !!post && post.status !== "draft";
  // A draft can outlive its hackathon's recruiting period, so start where another one can be chosen.
  const eventClosed = !live && !!post?.event && !events.some(({ slug, is_recruiting }) => slug === post.event?.slug && is_recruiting);
  const [step, setStep] = useState(live || eventClosed ? 1 : Math.min(4, Math.max(1, post?.draft_step ?? 1)));
  const [saved, setSaved] = useState(post);
  const confirmed = post?.confirmed ?? 1;
  const maxSpots = maxTeam - confirmed;
  const [eventSlug, setEventSlug] = useState(post?.event?.slug ?? "");
  const [location, setLocation] = useState(post?.location_type ?? "in_person");
  const [eventStatus, setEventStatus] = useState(events.find(({ slug }) => slug === eventSlug)?.status ?? "");
  const [deadline, setDeadline] = useState(post?.expires_at ? localDateTime(new Date(post.expires_at)) : "");
  const [selectedTracks, setTracks] = useState(post?.interests.map(({ slug }) => slug) ?? []);
  const [title, setTitle] = useState(post && !(post.event && post.title === generatedTitle(post.event.name)) ? post.title : "");
  const [description, setDescription] = useState(post?.description ?? "");
  const [ideas, setIdeas] = useState(post?.project_ideas ?? "");
  const [selectedRoles, setRoles] = useState(post?.roles.map(({ role }) => role.slug) ?? []);
  const [requiredSkills, setRequiredSkills] = useState(skillSlugs(post, "required"));
  const [preferredSkills, setPreferredSkills] = useState(skillSlugs(post, "preferred"));
  const [spots, setSpots] = useState(String((post?.team_capacity ?? 4) - confirmed));
  const [commitment, setCommitment] = useState(post?.commitment || "full");
  const [availability, setAvailability] = useState(post?.required_availability ?? "");
  const [error, setError] = useState<FormError>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [published, setPublished] = useState(false);
  const writing = useRef(false);
  const confirmation = useRef<HTMLDialogElement>(null);
  const formId = useId();
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const shownStep = useRef(step);

  const event = events.find(({ slug }) => slug === eventSlug);
  const [openedAt] = useState(() => Date.now());
  const eventName = event?.name ?? (eventSlug && post?.event?.name ? post.event.name : "Hackathon");
  const publishedAt = live ? post.published_at : undefined;
  const latestDeadline = event
    ? new Date(Math.min(Date.parse(event.recruiting_ends_at), (publishedAt ? Date.parse(publishedAt) : openedAt) + maxOpenTime))
    : undefined;
  const deadlineHintId = `${formId}-deadline-hint`;
  const spotsHintId = `${formId}-spots-hint`;
  const titleHintId = `${formId}-title-hint`;

  const answers = JSON.stringify([
    eventSlug, location, deadline, title, description, selectedTracks, ideas,
    selectedRoles, spots, requiredSkills, preferredSkills, commitment, availability,
  ]);
  const [savedAnswers, setSavedAnswers] = useState(answers);
  const unsaved = answers !== savedAnswers;

  // This page stays mounted when hidden, and an open modal would keep blocking the page shown instead.
  useLayoutEffect(() => {
    const dialog = confirmation.current;
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  useEffect(() => {
    const moved = shownStep.current !== step;
    shownStep.current = step;
    if (error?.field) document.getElementById(`${formId}-${error.field}`)?.focus();
    else if (moved) stepHeading.current?.focus();
  }, [error, formId, step]);

  function move(next: number) {
    setError(undefined);
    setNotice("");
    setStep(next);
  }

  function fail(problem: FormError) {
    if (problem.field && fieldSteps[problem.field]) setStep(fieldSteps[problem.field]);
    setNotice("");
    setError(problem);
  }

  function control(name: string, hintId?: string): ControlProps {
    const invalid = error?.field === name;
    return {
      id: `${formId}-${name}`,
      "aria-invalid": invalid || undefined,
      "aria-describedby": [invalid && `${formId}-error`, hintId].filter(Boolean).join(" ") || undefined,
    };
  }

  function eventError(): FormError | undefined {
    if (live && eventSlug === (saved?.event?.slug ?? "")) return;
    if (!eventSlug) return { field: "event", message: "Choose a hackathon first." };
    if (!event?.is_recruiting) return { field: "event", message: "This hackathon is no longer recruiting. Choose another one." };
  }

  /** The saved deadline to the second while it is unchanged, because the picker only holds minutes. */
  function savedDeadline() {
    return saved?.expires_at && deadline === localDateTime(new Date(saved.expires_at)) ? saved.expires_at : undefined;
  }

  function spotsError(): FormError | undefined {
    if (!Number.isInteger(Number(spots)) || Number(spots) < 1 || Number(spots) > maxSpots) {
      return { field: "team_capacity", message: `Enter between 1 and ${maxSpots} spots.` };
    }
  }

  function teamError(): FormError | undefined {
    return selectedRoles.length ? spotsError() : { field: "roles", message: "Choose at least one open role." };
  }

  async function save(publish: boolean) {
    if (writing.current || published) return;
    setError(undefined);
    setNotice("");

    const checkDeadline = live ? !savedDeadline() : publish || deadline;
    const problem = eventError() ?? (checkDeadline ? deadlineError(deadline, event, publishedAt) : undefined)
      ?? (publish || live ? teamError() : spotsError());
    if (problem) {
      fail(problem);
      return;
    }

    const payload = {
      title: title.trim() || generatedTitle(eventName),
      description: description.trim(),
      opportunity_type: post?.opportunity_type || "hackathon",
      event: eventSlug || null,
      location_type: location,
      ...(saved?.event && saved.event.slug !== eventSlug ? { event_availability: [] } : {}),
      expires_at: savedDeadline() ?? (deadline ? new Date(deadline).toISOString() : null),
      interests: selectedTracks,
      project_ideas: ideas,
      roles: selectedRoles.map((role) => ({
        role, notes: saved?.roles.find((entry) => entry.role.slug === role)?.notes ?? "",
      })),
      skills: [
        ...requiredSkills.map((skill) => ({ skill, requirement_type: "required" })),
        ...preferredSkills.map((skill) => ({ skill, requirement_type: "preferred" })),
      ],
      team_capacity: Number(spots) + confirmed,
      commitment,
      required_availability: commitment === "partial" ? availability
        : commitment === saved?.commitment ? saved.required_availability : "",
      ...(live ? {} : { draft_step: step }),
    };

    writing.current = true;
    setBusy(true);
    try {
      const result = saved
        ? await postsApi<OwnPost>(`opportunities/${saved.id}/`, { method: "PATCH", body: JSON.stringify(payload) })
        : await postsApi<OwnPost>("opportunities/", { method: "POST", body: JSON.stringify({ ...payload, draft: !publish }) });
      setSaved(result);
      if (saved && publish) await postsApi<OwnPost>(`opportunities/${saved.id}/publish/`, { method: "POST" });
      setSavedAnswers(answers);
      forgetSuggestions();
      if (publish) {
        setPublished(true);
        confirmation.current?.showModal();
      } else {
        // Someone may have joined, or the draft been published in another tab, since this form was opened.
        setNotice(result.status === "draft" ? "Draft saved. You can resume it from Your posts."
          : result.close_reason === "filled" ? "Changes saved. Your team is now complete, so recruiting is closed."
            : "Changes saved.");
      }
    } catch (failure) {
      fail({
        message: failure instanceof Error ? failure.message : "Could not save the post.",
        field: failure instanceof PostsApiError ? failure.field : undefined,
      });
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  function submit(submission: FormEvent<HTMLFormElement>) {
    submission.preventDefault();
    if (live) {
      void save(false);
      return;
    }
    const problem = step === 1 ? eventError() ?? deadlineError(deadline, event) : step === 3 ? teamError() : undefined;
    if (problem) {
      fail(problem);
      return;
    }
    if (step === 4) void save(true);
    else move(step + 1);
  }

  return (
    <div className="grid gap-6 md:grid-cols-[15rem_minmax(0,36rem)]">
      <ol aria-label={live ? "Edit post steps" : "Create post steps"} className="grid grid-cols-2 gap-2 md:block md:space-y-3 md:border-r md:border-gray-300 md:pr-4">
        {steps.map((label, index) => (
          <li key={label}>
            <button type="button" aria-current={step === index + 1 ? "step" : undefined}
              disabled={(live ? index + 1 === step : index + 1 >= step) || busy || published} onClick={() => move(index + 1)}
              className="flex items-center gap-2 text-left text-sm font-medium">
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border ${!live && index + 1 < step ? "border-green-100 bg-green-50 text-green-700" : index + 1 === step ? "border-(--color-scarlet) bg-(--color-scarlet) text-white" : "border-gray-400 bg-white"}`}>
                {!live && index + 1 < step ? <Check size={17} aria-label="Completed" /> : index + 1}
              </span>
              {label}
            </button>
          </li>
        ))}
      </ol>
      {published && (
        <p className="h-fit rounded-lg border border-gray-200 bg-white p-4 text-sm">
          This post is published. You can find it in <Link href="/posts" className="text-(--color-scarlet) underline">Your posts</Link>.
        </p>
      )}
      <div className="min-w-0" hidden={published}>
        <h2 ref={stepHeading} tabIndex={-1} className="font-bold focus:outline-none">Step {step}: {steps[step - 1]}</h2>
        <p className="mt-1 text-sm text-gray-600">{descriptions[step - 1]}</p>
        <form onSubmit={submit} onChange={() => setError(undefined)} className="mt-5">
          <fieldset className="space-y-4" disabled={busy}>
            {step === 1 && (
              <>
                <Field label="Location">
                  <select {...control("location_type")} className={field} value={location} onChange={(e) => setLocation(e.target.value)}>
                    <option value="in_person">In person</option><option value="virtual">Virtual</option><option value="hybrid">Hybrid</option>
                  </select>
                </Field>
                <Field label="Event status">
                  <select className={field} value={eventStatus} onChange={(e) => {
                    const status = e.target.value;
                    setEventStatus(status);
                    if (status && event?.status !== status) { setEventSlug(""); setDeadline(""); }
                  }}>
                    <option value="">All recruiting events</option><option value="upcoming">Upcoming</option><option value="ongoing">Ongoing</option>
                  </select>
                </Field>
                <Field label="Hackathon / Event">
                  <select {...control("event")} className={field} required={!live || !!post.event} value={eventSlug} onChange={(e) => {
                    setEventSlug(e.target.value); setDeadline("");
                  }}>
                    <option value="">{live && !post.event ? "No event" : "Select an event"}</option>
                    {events.filter((item) => item.slug === eventSlug || (item.is_recruiting && (!eventStatus || item.status === eventStatus))).map((item) => (
                      <option key={item.slug} value={item.slug}>{item.name}</option>
                    ))}
                    {post?.event && eventSlug === post.event.slug && !event && <option value={eventSlug}>{post.event.name}{live ? "" : " (unavailable)"}</option>}
                  </select>
                </Field>
                {eventClosed && eventSlug === post?.event?.slug && (
                  <p className="text-sm text-amber-800">{post.event.name} is no longer recruiting. Choose another hackathon to keep using this draft.</p>
                )}
                {!!saved?.event_availability.length && saved.event && eventSlug !== saved.event.slug && (
                  <p className="text-sm text-amber-800">The event days set on this post are for {saved.event.name}, so they’ll be removed.</p>
                )}
                {events.every((item) => !item.is_recruiting) && <p className="text-sm text-gray-600">There are no hackathons recruiting right now.</p>}
                <Field label="Recruiting deadline (your local time)">
                  <input {...control("expires_at", latestDeadline && deadlineHintId)} type="datetime-local" className={field} value={deadline} required
                    min={localDateTime(new Date(openedAt))} max={latestDeadline && localDateTime(latestDeadline)}
                    onChange={(e) => setDeadline(e.target.value)} />
                </Field>
                {latestDeadline && (
                  <p id={deadlineHintId} className="text-xs text-gray-600">
                    {deadlineFormat.format(latestDeadline)} at the latest: posts stay open for up to 30 days and close by the hackathon’s recruiting cutoff.
                  </p>
                )}
              </>
            )}
            {step === 2 && (
              <>
                <Field label="Post title (optional)">
                  <input {...control("title", titleHintId)} type="text" className={field} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
                </Field>
                <p id={titleHintId} className="text-xs text-gray-600">
                  Leave empty to use “{generatedTitle(eventName)}”.
                </p>
                <Field label="Short description (optional)">
                  <textarea {...control("description")} className={field} rows={3} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} />
                </Field>
                <CatalogPicker label="Interested tracks / Sponsor tracks (optional)" control={control("interests")} options={tracks} selected={selectedTracks} onChange={setTracks} />
                <Field label="Project ideas (optional)">
                  <textarea {...control("project_ideas")} className={field} rows={5} maxLength={2000} value={ideas} onChange={(e) => setIdeas(e.target.value)} />
                </Field>
              </>
            )}
            {step === 3 && (
              <>
                <CatalogPicker label="Open roles" control={control("roles")} options={roles} selected={selectedRoles} onChange={setRoles} />
                <Field label="Spots remaining">
                  <input {...control("team_capacity", confirmed > 1 ? spotsHintId : undefined)} type="number" className={field} min={1} max={maxSpots} required value={spots} onChange={(e) => setSpots(e.target.value)} />
                </Field>
                {confirmed > 1 && <p id={spotsHintId} className="text-xs text-gray-600">On top of the {confirmed} people already on your team, including you.</p>}
                <CatalogPicker label="Required skills (optional)" control={control("required_skills", `${formId}-required_skills-hint`)}
                  hint="Students missing any of these won’t be suggested to you. If a skill is only nice to have, add it as preferred."
                  options={skills.filter(({ slug }) => !preferredSkills.includes(slug))} selected={requiredSkills} onChange={setRequiredSkills} />
                <CatalogPicker label="Preferred skills (optional)" control={control("skills")}
                  options={skills.filter(({ slug }) => !requiredSkills.includes(slug))} selected={preferredSkills} onChange={setPreferredSkills} />
              </>
            )}
            {step === 4 && (
              <>
                <Field label="Required commitment">
                  <select {...control("commitment")} className={field} value={commitment} onChange={(e) => setCommitment(e.target.value)}>
                    <option value="full">Full commitment</option><option value="partial">Partial availability</option>
                  </select>
                </Field>
                {commitment === "partial" && (
                  <Field label="Availability details (optional)">
                    <textarea {...control("required_availability")} className={field} rows={3} maxLength={300} value={availability} onChange={(e) => setAvailability(e.target.value)} />
                  </Field>
                )}
              </>
            )}
          </fieldset>
          {error && <p id={`${formId}-error`} role="alert" className="mt-3 text-sm text-red-700">{error.message}</p>}
          {notice && <p role="status" className="mt-3 text-sm text-green-700">{notice}{live && <> <Link href={`/posts/${post.id}`} className="underline">Back to managing this post</Link></>}</p>}
          <div className="mt-5 grid grid-cols-2 gap-2">
            {live ? <button type="button" className={secondary} disabled={busy || step === 4} onClick={() => move(step + 1)}>Next</button>
              : <button type="button" className={secondary} disabled={busy} onClick={() => void save(false)}>Save draft</button>}
            <button type="submit" className={primary} disabled={busy}>{busy ? "Saving…" : live ? "Save changes" : step === 4 ? "Post" : "Next"}</button>
          </div>
        </form>
      </div>
      <dialog ref={confirmation} aria-labelledby="published-heading"
        className="m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-xl border border-gray-200 bg-white p-6 text-center shadow-xl backdrop:bg-black/60">
        <CircleCheck className="mx-auto mb-3 text-green-700" size={30} aria-hidden="true" />
        <h2 id="published-heading" className="font-bold">Your opportunity is posted!</h2>
        <div className="mt-4 grid gap-2">
          {saved && (
            <Link href={`/posts/${saved.id}`} onNavigate={() => confirmation.current?.close()}
              className={`block ${primary}`}>Find teammates to invite</Link>
          )}
          <Link href="/posts" onNavigate={() => confirmation.current?.close()}
            className={`block ${secondary}`}>Back to your posts</Link>
        </div>
      </dialog>
    </div>
  );
}
