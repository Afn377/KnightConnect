import { CalendarDays, Puzzle, UserRound } from "lucide-react";

export type CatalogItem = { slug: string; name: string };
export type CatalogEvent = CatalogItem & { starts_at: string; ends_at: string };

export type Opportunity = {
  id: string;
  title: string;
  event: CatalogItem | null;
  commitment: string;
  event_availability: { date: string; start: string | null; end: string | null }[];
  roles: { role: CatalogItem }[];
  skills: { skill: CatalogItem; requirement_type: string }[];
  owner: { display_name: string; major: string | null; year: string | null };
  match: { explanations: { label: string }[] } | null;
};

const easternDates = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York",
});
const calendarDays = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", timeZone: "UTC",
});

function Tags({ heading, items }: { heading: string; items: CatalogItem[] }) {
  return (
    <div>
      <h4 className="mb-1.5 text-sm text-gray-700">{heading}</h4>
      {items.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {items.map(({ slug, name }) => (
            <li key={slug} className="rounded-full bg-gray-100 px-2.5 py-1 text-xs text-gray-800">{name}</li>
          ))}
        </ul>
      ) : <p className="text-xs text-gray-500">None listed</p>}
    </div>
  );
}

export function OpportunityCard({ opportunity, event }: { opportunity: Opportunity; event?: CatalogEvent }) {
  const { title, owner, match, roles, skills, event_availability: windows } = opportunity;
  const preferredSkills = skills.filter(({ requirement_type }) => requirement_type === "preferred");
  const eventDays = [...new Set(windows.map(({ date }) => date))].sort();
  const availability = eventDays.length
    ? eventDays.map((day) => calendarDays.format(new Date(day + "T00:00:00Z"))).join(", ") + " (scheduled windows)"
    : event
      ? easternDates.formatRange(new Date(event.starts_at), new Date(event.ends_at)) +
        (opportunity.commitment === "full" ? " (Full event)" : "")
      : opportunity.event?.name;

  return (
    <article className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <h3 className="border-b border-gray-200 pb-3 text-base font-bold">{title}</h3>
      <Tags heading="Open roles" items={roles.map(({ role }) => role)} />
      <Tags heading="Preferred skills" items={preferredSkills.map(({ skill }) => skill)} />

      {availability && (
        <div className="rounded-lg border border-gray-200 p-2.5">
          <h4 className="text-sm font-semibold">Event availability</h4>
          <p className="mt-1 flex items-center gap-2 text-xs text-gray-700">
            <CalendarDays aria-hidden="true" size={16} className="shrink-0" />
            {availability}
          </p>
        </div>
      )}

      {!!match?.explanations.length && (
        <div className="rounded-lg border border-(--color-scarlet-border) bg-(--color-scarlet-surface) p-2.5">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-(--color-scarlet-dark)">
            <Puzzle aria-hidden="true" size={16} />
            Why you match
          </h4>
          <ul className="mt-1 space-y-0.5 pl-6 text-xs text-gray-700">
            {match.explanations.map(({ label }, index) => <li key={index}>{label}</li>)}
          </ul>
        </div>
      )}

      <footer className="mt-auto border-t border-gray-200 pt-3">
        <p className="mb-1.5 text-xs text-gray-600">Posted by</p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="rounded-full bg-gray-100 p-1 text-gray-600">
            <UserRound aria-hidden="true" size={14} />
          </span>
          <span className="font-semibold">{owner.display_name || "Rutgers Student"}</span>
          <span className="capitalize text-gray-500">{[owner.major, owner.year].filter(Boolean).join(" · ")}</span>
        </div>
      </footer>
    </article>
  );
}
