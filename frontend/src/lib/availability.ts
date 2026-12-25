export type AvailabilityWindow = { date: string; start: string | null; end: string | null };

// Windows are plain campus dates and times, so they are formatted as they are, not converted.
const day = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });

/** "Sat, Apr 10 · 10:00 AM–2:00 PM" */
export function formatWindow({ date, start, end }: AvailabilityWindow) {
  const hours = start && end
    ? `${time.format(new Date(`2000-01-01T${start}:00Z`))}–${time.format(new Date(`2000-01-01T${end}:00Z`))}`
    : "All day";
  return `${day.format(new Date(`${date}T00:00:00Z`))} · ${hours}`;
}

export function sortWindows(windows: AvailabilityWindow[]) {
  return [...windows].sort((first, second) =>
    first.date.localeCompare(second.date) || (first.start ?? "").localeCompare(second.start ?? "")
  );
}
