"use client";

import Image from "next/image";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { BlockedStudents } from "@/components/blocked-students";
import { DeleteAccount } from "@/components/delete-account";
import { Dialog } from "@/components/dialog";
import { InviteSwitch } from "@/components/invite-switch";
import { Navbar } from "@/components/navbar";
import { ProfilePrompt } from "@/components/profile-prompt";
import {
  EventAvailabilityEditor,
  availabilityError,
  type AvailabilityDraft,
  type EventOption,
  type SavedAvailability,
} from "@/components/event-availability-editor";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const YEAR_OPTIONS = [
  { value: "freshman", label: "Freshman" },
  { value: "sophomore", label: "Sophomore" },
  { value: "junior", label: "Junior" },
  { value: "senior", label: "Senior" },
  { value: "grad", label: "Graduate Student" },
];

const LEVEL_OPTIONS = [
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
];

// The level the API gives a skill when none is chosen.
const DEFAULT_LEVEL = "intermediate";

const CONTACT_OPTIONS = [
  { value: "discord", label: "Discord" },
  { value: "github", label: "GitHub" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "portfolio", label: "Portfolio" },
  { value: "email", label: "Other Email" },
];

type CatalogValue =
  | string
  | {
      slug?: string;
      name?: string;
      label?: string;
    };

type Skill = {
  skill: CatalogValue;
  proficiency: string;
};

type Profile = {
  id: string;
  email: string;
  display_name: string;
  avatar_url: string | null;
  major: string | null;
  year: string | null;
  bio: string;
  open_to_requests: boolean;
  event_availability: SavedAvailability[];
  preferred_roles: CatalogValue[];
  interests: CatalogValue[];
  interested_events: CatalogValue[];
  skills: Skill[];
};

type ContactMethod = {
  id: number;
  kind: string;
  value: string;
  is_preferred: boolean;
};

type CatalogItem = {
  slug: string;
  name: string;
};

type CatalogResponse<T = CatalogItem> = T[] | { results: T[] };

type Catalog = {
  skills: CatalogItem[];
  roles: CatalogItem[];
  interests: CatalogItem[];
  events: EventOption[];
};

type ModalType = "profile" | "matching" | "contact" | null;

type ContactDraft = {
  localId: number;
  kind: string;
  value: string;
  is_preferred: boolean;
  isNew: boolean;
};

function getCookie(name: string): string {
  if (typeof document === "undefined") return "";

  const item = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(`${name}=`));

  return item ? decodeURIComponent(item.split("=").slice(1).join("=")) : "";
}

function errorMessage(data: unknown): string {
  if (typeof data === "string") return data;

  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;

    if (typeof obj.detail === "string") {
      return obj.detail;
    }

    for (const [key, value] of Object.entries(obj)) {
      if (Array.isArray(value) && value.length) {
        return `${key}: ${String(value[0])}`;
      }

      if (typeof value === "string") {
        return `${key}: ${value}`;
      }
    }
  }

  return "Something went wrong. Please try again.";
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const method = (options.method || "GET").toUpperCase();
  const headers = new Headers(options.headers);

  if (method !== "GET" && method !== "HEAD") {
    const csrfResponse = await fetch(`${API_URL}/api/auth/csrf/`, {
      credentials: "include",
    });

    if (!csrfResponse.ok) {
      throw new Error("Could not get the security token.");
    }

    const csrfData = await csrfResponse.json();

    headers.set("X-CSRFToken", csrfData.csrf_token || getCookie("csrftoken"));
  }

  if (options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(errorMessage(data));
  }

  return data as T;
}

function catalogItems<T>(data: CatalogResponse<T>): T[] {
  if (Array.isArray(data)) return data;
  return Array.isArray(data.results) ? data.results : [];
}

function getSlug(value: CatalogValue | null | undefined): string {
  if (typeof value === "string") return value;

  if (value && typeof value === "object") {
    return value.slug || value.name || value.label || "";
  }

  return "";
}

function displayYear(value: string | null): string {
  if (!value) return "Year not added";

  return YEAR_OPTIONS.find((option) => option.value === value)?.label || value;
}

function displayLevel(value: string): string {
  return LEVEL_OPTIONS.find((option) => option.value === value)?.label || value;
}

function displaySlug(value: CatalogValue, options: CatalogItem[]): string {
  const slug = getSlug(value);
  const matching = options.find((option) => option.slug === slug);

  if (matching) return matching.name;

  if (typeof value === "object" && value !== null) {
    return value.name || value.label || slug.replace(/-/g, " ") || "Unknown";
  }

  return slug.replace(/-/g, " ") || "Unknown";
}

function contactLabel(kind: string): string {
  return (
    CONTACT_OPTIONS.find((item) => item.value === kind)?.label ||
    kind.replace(/[_-]/g, " ")
  );
}

function Tags({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.length === 0 ? (
        <span className="text-sm text-gray-400">Not added yet</span>
      ) : (
        items.map((item, index) => (
          <span
            key={`${item}-${index}`}
            className="tag"
          >
            {item}
          </span>
        ))
      )}
    </div>
  );
}

function InfoBox({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-lg bg-gray-50 p-4">
      <h3 className="mb-3 text-sm font-semibold">{title}</h3>
      <Tags items={items} />
    </div>
  );
}

function EditButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-md bg-[#CC0033] px-5 py-2 text-sm font-medium text-white transition hover:bg-[#A00028]"
    >
      Edit
    </button>
  );
}

function TextField({
  label,
  value,
  onChange,
  maxLength,
  type = "text",
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  type?: "text" | "email";
  required?: boolean;
}) {
  return (
    <label className="block text-sm font-semibold">
      {label}
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        maxLength={maxLength}
        className="mt-2 w-full rounded-md border border-gray-300 bg-white px-3 py-2 font-normal outline-none focus:border-[#CC0033]"
      />
    </label>
  );
}

function ChoiceGroup({
  title,
  options,
  selected,
  onChange,
}: {
  title: string;
  options: CatalogItem[];
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  function toggle(slug: string) {
    if (selected.includes(slug)) {
      onChange(selected.filter((item) => item !== slug));
    } else {
      onChange([...selected, slug]);
    }
  }

  return (
    <div>
      <h3 className="mb-3 text-sm font-semibold">{title}</h3>

      {options.length === 0 ? (
        <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-500">
          No options available yet. The catalog may need to be populated in
          Django.
        </p>
      ) : (
        <div className="grid max-h-40 grid-cols-2 gap-2 overflow-y-auto rounded-lg border border-gray-200 p-3">
          {options.map((option) => (
            <label
              key={option.slug}
              className="flex cursor-pointer items-center gap-2 text-sm"
            >
              <input
                type="checkbox"
                checked={selected.includes(option.slug)}
                onChange={() => toggle(option.slug)}
                className="accent-[#CC0033]"
              />
              <span>{option.name}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function Modal({
  title,
  onClose,
  onSave,
  saving,
  error,
  children,
}: {
  title: string;
  onClose: () => void;
  onSave: () => Promise<void>;
  saving: boolean;
  error: string;
  children: ReactNode;
}) {
  return (
    <Dialog title={title} onClose={onClose} busy={saving} wide>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void onSave();
        }}
        className="space-y-5"
      >
        {children}

        {error && (
          <p role="alert" className="text-sm font-medium text-red-600">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-3 pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-md border border-gray-300 px-4 py-2 text-sm"
          >
            Cancel
          </button>

          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-[#CC0033] px-5 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  const [contacts, setContacts] = useState<ContactMethod[]>([]);

  const [catalog, setCatalog] = useState<Catalog>({
    skills: [],
    roles: [],
    interests: [],
    events: [],
  });

  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [pageError, setPageError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);

  const [activeModal, setActiveModal] = useState<ModalType>(null);

  const [draftProfile, setDraftProfile] = useState({
    display_name: "",
    major: "",
    year: "",
    bio: "",
  });

  const [draftMatching, setDraftMatching] = useState({
    skills: [] as string[],
    levels: {} as Record<string, string>,
    roles: [] as string[],
    tracks: [] as string[],
    hackathons: [] as string[],
    availability: [] as AvailabilityDraft[],
  });

  const [contactsFailed, setContactsFailed] = useState(false);
  const [draftContacts, setDraftContacts] = useState<ContactDraft[]>([]);
  const addContactButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    async function loadProfile() {
      try {
        const me = await apiRequest<Profile>("/api/me/");
        setPageError("");
        setProfile(me);

        const [
          skillsResult,
          rolesResult,
          interestsResult,
          eventsResult,
          contactsResult,
        ] = await Promise.allSettled([
          apiRequest<CatalogResponse>("/api/skills/"),
          apiRequest<CatalogResponse>("/api/roles/"),
          apiRequest<CatalogResponse>("/api/interests/"),
          apiRequest<CatalogResponse<EventOption>>("/api/events/"),
          apiRequest<ContactMethod[]>("/api/me/contact-methods/"),
        ]);

        setCatalog({
          skills:
            skillsResult.status === "fulfilled"
              ? catalogItems(skillsResult.value)
              : [],
          roles:
            rolesResult.status === "fulfilled"
              ? catalogItems(rolesResult.value)
              : [],
          interests:
            interestsResult.status === "fulfilled"
              ? catalogItems(interestsResult.value)
              : [],
          events:
            eventsResult.status === "fulfilled"
              ? catalogItems(eventsResult.value)
              : [],
        });

        setContactsFailed(contactsResult.status === "rejected");
        setContacts(
          contactsResult.status === "fulfilled" &&
            Array.isArray(contactsResult.value)
            ? contactsResult.value
            : [],
        );
      } catch (error) {
        setPageError(
          error instanceof Error ? error.message : "Could not load profile.",
        );
      } finally {
        setLoading(false);
      }
    }

    void loadProfile();
  }, [retry]);

  function openProfileEditor() {
    if (!profile) return;

    setDraftProfile({
      display_name: profile.display_name || "",
      major: profile.major || "",
      year: profile.year || "",
      bio: profile.bio || "",
    });

    setSaveError("");
    setActiveModal("profile");
  }

  function openMatchingEditor() {
    if (!profile) return;

    setDraftMatching({
      skills: (profile.skills || []).map((item) => getSlug(item.skill)),
      levels: Object.fromEntries(
        (profile.skills || []).map((item) => [
          getSlug(item.skill),
          item.proficiency,
        ]),
      ),
      roles: (profile.preferred_roles || []).map(getSlug),
      tracks: (profile.interests || []).map(getSlug),
      hackathons: (profile.interested_events || []).map(getSlug),
      availability: (profile.event_availability ?? []).map(
        ({ event, full_event, windows }) => ({
          event: event.slug,
          full_event,
          windows,
        }),
      ),
    });

    setSaveError("");
    setActiveModal("matching");
  }

  function openContactEditor() {
    setDraftContacts(
      contacts.map(({ id, kind, value, is_preferred }) => ({
        localId: id,
        kind,
        value,
        is_preferred,
        isNew: false,
      })),
    );
    setSaveError("");
    setActiveModal("contact");
  }

  // The API keeps one contact method of each kind.
  const unusedKinds = CONTACT_OPTIONS.filter(
    ({ value }) => !draftContacts.some(({ kind }) => kind === value),
  );

  function addContactMethod() {
    setDraftContacts((previous) => [
      ...previous,
      {
        localId: Date.now(),
        kind: unusedKinds[0].value,
        value: "",
        is_preferred: false,
        isNew: true,
      },
    ]);
  }

  function updateContact(localId: number, changes: Partial<ContactDraft>) {
    setDraftContacts((previous) =>
      previous.map((method) =>
        method.localId === localId ? { ...method, ...changes } : method,
      ),
    );
  }

  function preferContact(localId: number) {
    setDraftContacts((previous) =>
      previous.map((method) => ({
        ...method,
        is_preferred: method.localId === localId,
      })),
    );
  }

  function removeContact(localId: number) {
    setDraftContacts((previous) =>
      previous.filter((method) => method.localId !== localId),
    );
    addContactButton.current?.focus();
  }

  async function updatePhoto(file?: File) {
    if (saving) return;
    setSaving(true);
    setSaveError("");

    try {
      let avatarUrl: string | null = null;
      if (file) {
        const body = new FormData();
        body.append("image", file);
        const updated = await apiRequest<{ avatar_url: string }>("/api/me/avatar/", {
          method: "POST",
          body,
        });
        avatarUrl = updated.avatar_url;
      } else {
        await apiRequest("/api/me/avatar/", { method: "DELETE" });
      }
      setProfile((current) => current && { ...current, avatar_url: avatarUrl });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not update your profile picture.");
    } finally {
      setSaving(false);
    }
  }

  async function saveProfile() {
    if (saving) return;
    if (!draftProfile.display_name.trim()) {
      setSaveError("Enter your name.");
      return;
    }
    setSaving(true);
    setSaveError("");

    try {
      const updated = await apiRequest<Profile>("/api/me/", {
        method: "PATCH",
        body: JSON.stringify({
          display_name: draftProfile.display_name.trim(),
          major: draftProfile.major.trim(),
          year: draftProfile.year,
          bio: draftProfile.bio.trim(),
        }),
      });

      setProfile(updated);
      setActiveModal(null);
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "Could not save profile.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function saveMatching() {
    if (!profile || saving) return;

    const availability = draftMatching.hackathons.map((event) => {
      const entry = draftMatching.availability.find(
        (item) => item.event === event,
      );
      return entry && !entry.full_event
        ? entry
        : { event, full_event: true, windows: [] };
    });
    const error = availabilityError(availability, catalog.events);
    if (error) {
      setSaveError(error);
      return;
    }

    setSaving(true);
    setSaveError("");

    try {
      const updated = await apiRequest<Profile>("/api/me/", {
        method: "PATCH",
        body: JSON.stringify({
          skills: draftMatching.skills.map((skill) => ({
            skill,
            proficiency: draftMatching.levels[skill] || DEFAULT_LEVEL,
          })),
          preferred_roles: draftMatching.roles,
          interests: draftMatching.tracks,
          event_availability: availability,
        }),
      });

      setProfile(updated);
      setActiveModal(null);
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "Could not save matching information.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function saveContacts() {
    if (saving) return;
    const empty = draftContacts.find(({ value }) => !value.trim());
    if (empty) {
      setSaveError(
        `Please enter a value for ${contactLabel(empty.kind)}, or remove it.`,
      );
      return;
    }

    setSaving(true);
    setSaveError("");
    const path = "/api/me/contact-methods/";

    try {
      // Compare with what is saved now, so trying again after a failure
      // part way continues from there and never adds a method twice.
      const saved = await apiRequest<ContactMethod[]>(path);

      for (const method of saved) {
        const removed =
          contacts.some(({ kind }) => kind === method.kind) &&
          !draftContacts.some(({ kind }) => kind === method.kind);

        if (removed) {
          await apiRequest(`${path}${method.id}/`, { method: "DELETE" });
        }
      }

      for (const { kind, value, is_preferred } of draftContacts) {
        const current = saved.find((method) => method.kind === kind);
        const body = JSON.stringify({ kind, value: value.trim(), is_preferred });

        if (!current) {
          await apiRequest(path, { method: "POST", body });
        } else if (
          current.value !== value.trim() ||
          current.is_preferred !== is_preferred
        ) {
          await apiRequest(`${path}${current.id}/`, { method: "PATCH", body });
        }
      }

      setContacts(await apiRequest<ContactMethod[]>(path));
      setActiveModal(null);
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "Could not save contact details.",
      );
      // Some of the changes may have been saved, so show what is there now.
      await apiRequest<ContactMethod[]>(path).then(setContacts, () => undefined);
    } finally {
      setSaving(false);
    }
  }

  const name = profile?.display_name || "Rutgers Student";

  const initials =
    name
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "R";

  return (
    <main className="min-h-screen bg-[#FAFAFA] text-gray-900">
      <div className="h-1 bg-[#CC0033]" />

      <Navbar avatarUrl={profile?.avatar_url ?? null} />

      <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8">

        {/* Heading */}
        <div className="mb-7">
          <h1 className="text-3xl font-bold">Your Profile</h1>

          <p className="mt-2 text-sm text-gray-500">
            Review the information KnightConnect uses to match you with
            hackathon teammates.
          </p>
        </div>

        {loading && (
          <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-gray-500">
            Loading your profile...
          </div>
        )}

        {pageError && (
          <div
            role="alert"
            className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            {pageError}

            <Link href="/login?next=%2Fprofile" className="ml-2 font-bold underline">
              Login
            </Link>
          </div>
        )}

        {!loading && !profile && (
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setPageError("");
              setRetry((value) => value + 1);
            }}
            className="rounded-md bg-[#CC0033] px-5 py-2 text-white"
          >
            Try Again
          </button>
        )}

        {profile && (
          <>
            <Suspense>
              <ProfilePrompt
                hasName={!!profile.display_name}
                hasMatching={
                  !!profile.skills.length &&
                  !!profile.preferred_roles.length &&
                  !!profile.interested_events.length
                }
              />
            </Suspense>

            {/* Main Profile */}
            <section className="mb-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#FCE7EC] text-xl font-bold text-[#CC0033]">
                    {profile.avatar_url ? (
                      <Image src={profile.avatar_url} alt="Profile picture" width={64} height={64}
                        className="size-16 rounded-full object-cover" unoptimized />
                    ) : initials}
                  </div>

                  <div>
                    <h2 className="text-lg font-bold">{name}</h2>

                    <p className="mt-1 text-sm text-gray-500">
                      {profile.major || "Major not added"}
                      {" · "}
                      {displayYear(profile.year)}
                    </p>

                    <span className="tag tag--positive mt-2">
                      ✓ Rutgers Account
                    </span>
                  </div>
                </div>

                <EditButton onClick={openProfileEditor} />
              </div>

              {profile.bio && (
                <p className="mt-5 text-sm text-gray-600">{profile.bio}</p>
              )}
            </section>

            <InviteSwitch
              open={profile.open_to_requests}
              onSaved={(open_to_requests) =>
                setProfile((current) => current && { ...current, open_to_requests })
              }
            />

            {/* Matching Context */}
            <section className="mb-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold">Matching Context</h2>

              <p className="mb-6 mt-1 text-sm text-gray-500">
                This information is visible to potential teammates and helps
                them understand how you can contribute to a hackathon.
              </p>

              <div className="grid gap-4 md:grid-cols-2">
                <InfoBox
                  title="Skills"
                  items={(profile.skills || []).map(
                    (item) =>
                      `${displaySlug(item.skill, catalog.skills)} · ${displayLevel(item.proficiency)}`,
                  )}
                />

                <InfoBox
                  title="Roles I Can Contribute To"
                  items={(profile.preferred_roles || []).map((value) =>
                    displaySlug(value, catalog.roles),
                  )}
                />

                <InfoBox
                  title="Interested Tracks"
                  items={(profile.interests || []).map((value) =>
                    displaySlug(value, catalog.interests),
                  )}
                />

                <InfoBox
                  title="Interested Hackathons"
                  items={(profile.interested_events || []).map((value) =>
                    displaySlug(value, catalog.events),
                  )}
                />

                <InfoBox
                  title="Event Availability"
                  items={(profile.event_availability ?? []).map(
                    ({ event, full_event }) =>
                      `${event.name} · ${full_event ? "Full event" : "Partial availability"}`,
                  )}
                />
              </div>

              <div className="mt-6 flex justify-end">
                <EditButton onClick={openMatchingEditor} />
              </div>
            </section>

            {/* Contact Details */}
            <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold">Contact Details</h2>

              <p className="mb-6 mt-1 text-sm text-gray-500">
                These details stay private until a connection request is
                accepted.
              </p>

              <div className="grid gap-4 md:grid-cols-3">
                <div className="rounded-lg bg-gray-50 p-4">
                  <p className="mb-2 text-xs text-gray-500">
                    Rutgers Login Email
                  </p>

                  <p className="break-all text-sm font-semibold">
                    {profile.email}
                  </p>

                  <p className="mt-2 text-xs text-gray-500">
                    Used for signing in. Not editable here.
                  </p>
                </div>

                {contacts.map((method) => (
                  <div key={method.id} className="rounded-lg bg-gray-50 p-4">
                    <p className="mb-2 text-xs capitalize text-gray-500">
                      {contactLabel(method.kind)}
                    </p>

                    <p className="break-all text-sm font-semibold">
                      {method.value}
                    </p>

                    {method.is_preferred && (
                      <span className="tag tag--positive mt-2">
                        Preferred
                      </span>
                    )}
                  </div>
                ))}

                {contacts.length === 0 && !contactsFailed && (
                  <div className="rounded-lg bg-gray-50 p-4 text-sm text-gray-700 md:col-span-2">
                    You haven’t added any contact methods, so your Rutgers email
                    is what gets shared. Add one to share that instead.
                  </div>
                )}

                {contactsFailed && (
                  <div
                    role="alert"
                    className="rounded-lg bg-gray-50 p-4 text-sm text-gray-700 md:col-span-2"
                  >
                    Could not load your contact methods.
                    <button
                      type="button"
                      onClick={() => setRetry((value) => value + 1)}
                      className="ml-2 font-semibold text-[#CC0033] underline"
                    >
                      Try again
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-5 rounded-lg border border-[#F4C6D1] bg-[#FFF5F7] p-4">
                <p className="text-sm font-semibold text-[#A00028]">
                  🔒 Your contact information is private
                </p>

                <p className="mt-1 text-xs text-gray-600">
                  Contact methods are shared with another student only after a
                  connection request is accepted.
                </p>
              </div>

              <div className="mt-6 flex justify-end">
                {!contactsFailed && <EditButton onClick={openContactEditor} />}
              </div>
            </section>

            <BlockedStudents />
            <DeleteAccount />
          </>
        )}

        <footer className="mt-10 border-t border-gray-200 pt-5 text-center text-xs text-gray-400">
          KnightConnect · Connecting Rutgers Students
        </footer>
      </div>

      {/* Edit Profile Modal */}
      {activeModal === "profile" && (
        <Modal
          title="Edit Your Profile"
          onClose={() => setActiveModal(null)}
          onSave={saveProfile}
          saving={saving}
          error={saveError}
        >
          <section aria-label="Profile picture">
            <h3 className="mb-2 text-sm font-semibold">Profile picture</h3>
            <div className="flex flex-wrap items-center justify-between gap-3">
              {profile?.avatar_url ? (
                <Image src={profile.avatar_url} alt="Current profile picture" width={56} height={56}
                  className="size-14 rounded-full object-cover" unoptimized />
              ) : (
                <span className="grid size-14 shrink-0 place-items-center rounded-full bg-gray-100 text-gray-500">
                  <UserRound aria-hidden="true" size={22} />
                </span>
              )}
              <div className="flex gap-2">
                <input
                  ref={photoInput}
                  type="file"
                  hidden
                  accept="image/jpeg,image/gif,image/png"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (file) void updatePhoto(file);
                  }}
                />
                <button type="button" disabled={saving} onClick={() => photoInput.current?.click()}
                  className="rounded-md bg-[#CC0033] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#A00028] disabled:opacity-60">
                  Upload
                </button>
                <button type="button" disabled={saving || !profile?.avatar_url} onClick={() => void updatePhoto()}
                  className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium hover:bg-gray-50 disabled:opacity-50">
                  Remove
                </button>
              </div>
            </div>
            <p className="mt-2 text-right text-xs text-gray-500">JPG, GIF, or PNG</p>
          </section>
          <TextField
            label="Name"
            maxLength={80}
            value={draftProfile.display_name}
            onChange={(value) =>
              setDraftProfile((prev) => ({
                ...prev,
                display_name: value,
              }))
            }
            required
          />

          <TextField
            label="Major"
            maxLength={100}
            value={draftProfile.major}
            onChange={(value) =>
              setDraftProfile((prev) => ({
                ...prev,
                major: value,
              }))
            }
          />

          <label className="block text-sm font-semibold">
            Year
            <select
              value={draftProfile.year}
              onChange={(event) =>
                setDraftProfile((prev) => ({
                  ...prev,
                  year: event.target.value,
                }))
              }
              className="mt-2 w-full rounded-md border border-gray-300 bg-white px-3 py-2 font-normal"
            >
              <option value="">Select your year</option>

              {YEAR_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm font-semibold">
            Bio
            <textarea
              value={draftProfile.bio}
              onChange={(event) =>
                setDraftProfile((prev) => ({
                  ...prev,
                  bio: event.target.value,
                }))
              }
              rows={3}
              maxLength={1000}
              className="mt-2 w-full rounded-md border border-gray-300 bg-white px-3 py-2 font-normal outline-none focus:border-[#CC0033]"
              placeholder="Tell teammates a little about yourself..."
            />
          </label>
        </Modal>
      )}

      {/* Edit Matching Modal */}
      {activeModal === "matching" && (
        <Modal
          title="Edit Matching Context"
          onClose={() => setActiveModal(null)}
          onSave={saveMatching}
          saving={saving}
          error={saveError}
        >
          <p className="text-sm text-gray-500">
            Select the skills, roles, tracks, and hackathons you’re interested
            in.
          </p>

          <ChoiceGroup
            title="Skills"
            options={catalog.skills}
            selected={draftMatching.skills}
            onChange={(skills) =>
              setDraftMatching((prev) => ({
                ...prev,
                skills,
              }))
            }
          />

          {draftMatching.skills.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold">Skill Levels</h3>
              <p className="mb-3 mt-1 text-xs text-gray-600">
                Matching counts stronger skills for more, and other students
                see these levels.
              </p>
              <ul className="space-y-2 rounded-lg border border-gray-200 p-3">
                {draftMatching.skills.map((slug) => {
                  const skill = displaySlug(
                    profile?.skills.find((item) => getSlug(item.skill) === slug)
                      ?.skill ?? slug,
                    catalog.skills,
                  );

                  return (
                    <li
                      key={slug}
                      className="flex items-center justify-between gap-3 text-sm"
                    >
                      <span className="min-w-0 break-words">{skill}</span>
                      <select
                        aria-label={`${skill} level`}
                        value={draftMatching.levels[slug] || DEFAULT_LEVEL}
                        disabled={saving}
                        onChange={(event) =>
                          setDraftMatching((prev) => ({
                            ...prev,
                            levels: { ...prev.levels, [slug]: event.target.value },
                          }))
                        }
                        className="shrink-0 rounded-md border border-gray-300 bg-white px-2 py-1.5"
                      >
                        {LEVEL_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <ChoiceGroup
            title="Preferred Roles"
            options={catalog.roles}
            selected={draftMatching.roles}
            onChange={(roles) =>
              setDraftMatching((prev) => ({
                ...prev,
                roles,
              }))
            }
          />

          <ChoiceGroup
            title="Interested Tracks"
            options={catalog.interests}
            selected={draftMatching.tracks}
            onChange={(tracks) =>
              setDraftMatching((prev) => ({
                ...prev,
                tracks,
              }))
            }
          />

          <ChoiceGroup
            title="Interested Hackathons"
            options={catalog.events}
            selected={draftMatching.hackathons}
            onChange={(hackathons) =>
              setDraftMatching((prev) => ({
                ...prev,
                hackathons,
              }))
            }
          />

          <EventAvailabilityEditor
            events={catalog.events.filter(({ slug }) =>
              draftMatching.hackathons.includes(slug),
            )}
            availability={draftMatching.availability}
            disabled={saving}
            onChange={(entry) => {
              setSaveError("");
              setDraftMatching((prev) => ({
                ...prev,
                availability: [
                  ...prev.availability.filter(
                    ({ event }) => event !== entry.event,
                  ),
                  entry,
                ],
              }));
            }}
          />
        </Modal>
      )}

      {/* Edit Contact Methods Modal */}
      {activeModal === "contact" && (
        <Modal
          title="Edit Contact Information"
          onClose={() => setActiveModal(null)}
          onSave={saveContacts}
          saving={saving}
          error={saveError}
        >
          <p className="text-sm text-gray-500">
            Your Rutgers login email cannot be changed here. It is shared only
            while you have no contact methods.
          </p>

          {draftContacts.map((method) => {
            const label = contactLabel(method.kind);

            return (
              <fieldset
                key={method.localId}
                disabled={saving}
                className="space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-4"
              >
                <legend className="sr-only">
                  {method.isNew ? `New contact method: ${label}` : label}
                </legend>

                {method.isNew && (
                  <label className="block text-sm font-semibold">
                    Contact Type
                    <select
                      value={method.kind}
                      onChange={(event) =>
                        updateContact(method.localId, {
                          kind: event.target.value,
                        })
                      }
                      className="mt-2 w-full rounded-md border border-gray-300 bg-white px-3 py-2 font-normal"
                    >
                      {CONTACT_OPTIONS.filter(
                        (option) =>
                          option.value === method.kind ||
                          unusedKinds.includes(option),
                      ).map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <TextField
                  label={
                    !method.isNew
                      ? label
                      : method.kind === "email"
                        ? "Email Address"
                        : "Username or Link"
                  }
                  type={method.kind === "email" ? "email" : "text"}
                  maxLength={200}
                  value={method.value}
                  onChange={(value) => updateContact(method.localId, { value })}
                  required
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="preferred-contact"
                      checked={method.is_preferred}
                      onChange={() => preferContact(method.localId)}
                      className="accent-[#CC0033]"
                    />
                    Preferred, shown first
                  </label>

                  <button
                    type="button"
                    aria-label={`Remove ${label}`}
                    onClick={() => removeContact(method.localId)}
                    className="text-sm font-semibold text-red-700 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              </fieldset>
            );
          })}

          {unusedKinds.length > 0 && (
            <button
              ref={addContactButton}
              type="button"
              disabled={saving}
              onClick={addContactMethod}
              className="w-full rounded-md border border-dashed border-[#CC0033] bg-[#FFF5F7] px-4 py-3 text-sm font-semibold text-[#CC0033] hover:bg-[#FCE7EC]"
            >
              + Add Contact Method
            </button>
          )}

          <div className="rounded-lg bg-[#FFF5F7] p-4">
            <p className="text-sm font-semibold text-[#A00028]">
              Privacy Reminder
            </p>

            <p className="mt-1 text-xs text-gray-600">
              Sharing contact details are only revealed after a connection is
              accepted.
            </p>
          </div>
        </Modal>
      )}
    </main>
  );
}
