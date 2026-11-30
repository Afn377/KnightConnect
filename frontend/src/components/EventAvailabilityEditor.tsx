"use client";

import { useState } from "react";

export type EventOption = {
  slug: string;
  name: string;
  starts_at: string;
  ends_at: string;
};

type AvailabilityWindow = {
  date: string;
  start: string | null;
  end: string | null;
};

export type SavedAvailability = {
  event: { slug: string; name: string };
  full_event: boolean;
  windows: AvailabilityWindow[];
};

export type AvailabilityDraft = Omit<SavedAvailability, "event"> & {
  event: string;
};

type Props = {
  events: EventOption[];
  availability: AvailabilityDraft[];
  onChange: (entry: AvailabilityDraft) => void;
  disabled: boolean;
};

const easternDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const fieldClass =
  "w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-[#CC0033]";
const buttonClass =
  "rounded-md border border-gray-300 bg-white px-4 py-2 text-sm hover:bg-gray-50";

function eventDate(timestamp: string) {
  const parts = easternDate.formatToParts(new Date(timestamp));
  return ["year", "month", "day"]
    .map((type) => parts.find((part) => part.type === type)?.value)
    .join("-");
}

export function availabilityError(
  entries: AvailabilityDraft[],
  events: EventOption[],
): string {
  for (const { event, full_event, windows } of entries) {
    if (full_event) continue;
    if (windows.length === 0) {
      return "Add at least one window for each hackathon with partial availability.";
    }
    const option = events.find(({ slug }) => slug === event);
    if (option) {
      const firstDay = eventDate(option.starts_at);
      const lastDay = eventDate(option.ends_at);
      if (windows.some(({ date }) => date < firstDay || date > lastDay)) {
        return `Choose dates during ${option.name}.`;
      }
    }
    if (
      windows.some(
        ({ start, end }) =>
          (start !== null || end !== null) && (!start || !end || start >= end),
      )
    ) {
      return "For timed windows, enter a start time before the end time.";
    }
    if (
      new Set(windows.map(({ date, start, end }) => `${date}/${start}/${end}`))
        .size !== windows.length
    ) {
      return "Remove duplicate availability windows.";
    }
  }
  return "";
}

export default function EventAvailabilityEditor({
  events,
  availability,
  onChange,
  disabled,
}: Props) {
  const [selectedSlug, setSelectedSlug] = useState("");
  const event = events.find(({ slug }) => slug === selectedSlug) ?? events[0];

  if (!event) {
    return (
      <div>
        <h3 className="mb-3 text-sm font-semibold">Event Availability</h3>
        <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-500">
          Select an interested hackathon to set your availability.
        </p>
      </div>
    );
  }

  const entry = availability.find((item) => item.event === event.slug);
  const fullEvent = entry?.full_event ?? true;
  const windows = entry?.windows ?? [];
  const firstDay = eventDate(event.starts_at);
  const lastDay = eventDate(event.ends_at);

  function updateWindow(index: number, changes: Partial<AvailabilityWindow>) {
    onChange({
      event: event.slug,
      full_event: false,
      windows: windows.map((window, position) =>
        position === index ? { ...window, ...changes } : window,
      ),
    });
  }

  function addWindow() {
    onChange({
      event: event.slug,
      full_event: false,
      windows: [...windows, { date: firstDay, start: null, end: null }],
    });
  }

  return (
    <div>
      <h3 className="mb-3 text-sm font-semibold">Event Availability</h3>
      <fieldset
        aria-label="Event Availability"
        className="space-y-3 rounded-lg border border-gray-200 p-3"
        disabled={disabled}
      >
        <label className="grid gap-2 text-sm font-semibold">
          Hackathon
          <select
            className={fieldClass}
            value={event.slug}
            onChange={(e) => setSelectedSlug(e.target.value)}
          >
            {events.map(({ slug, name }) => (
              <option key={slug} value={slug}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-2 text-sm font-semibold">
          When can you attend?
          <select
            className={fieldClass}
            value={fullEvent ? "full" : "partial"}
            onChange={(e) => {
              const partial = e.target.value === "partial";
              if (partial && windows.length === 0) {
                addWindow();
              } else {
                onChange({ event: event.slug, full_event: !partial, windows });
              }
            }}
          >
            <option value="full">Full event</option>
            <option value="partial">Partial availability</option>
          </select>
        </label>
        {!fullEvent && (
          <>
            <p className="text-xs text-gray-600">Times are Eastern.</p>
            {windows.map(({ date, start, end }, index) => (
              <fieldset
                key={index}
                className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3"
              >
                <legend className="px-1 text-sm font-medium">
                  Window {index + 1}
                </legend>
                <label className="grid gap-2 text-sm font-semibold">
                  Date
                  <input
                    className={fieldClass}
                    type="date"
                    min={firstDay}
                    max={lastDay}
                    value={date}
                    required
                    onChange={(e) =>
                      updateWindow(index, { date: e.target.value })
                    }
                  />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="accent-[#CC0033]"
                    checked={start === null}
                    onChange={(e) =>
                      updateWindow(
                        index,
                        e.target.checked
                          ? { start: null, end: null }
                          : { start: "", end: "" },
                      )
                    }
                  />
                  All day
                </label>
                {start !== null && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="grid gap-2 text-sm font-semibold">
                      Start time
                      <input
                        className={fieldClass}
                        type="time"
                        value={start}
                        required
                        onChange={(e) =>
                          updateWindow(index, { start: e.target.value })
                        }
                      />
                    </label>
                    <label className="grid gap-2 text-sm font-semibold">
                      End time
                      <input
                        className={fieldClass}
                        type="time"
                        value={end ?? ""}
                        required
                        onChange={(e) =>
                          updateWindow(index, { end: e.target.value })
                        }
                      />
                    </label>
                  </div>
                )}
                <button
                  className={buttonClass}
                  type="button"
                  onClick={() => {
                    onChange({
                      event: event.slug,
                      full_event: false,
                      windows: windows.filter(
                        (_, position) => position !== index,
                      ),
                    });
                  }}
                >
                  Remove window
                </button>
              </fieldset>
            ))}
            <button className={buttonClass} type="button" onClick={addWindow}>
              Add window
            </button>
          </>
        )}
      </fieldset>
    </div>
  );
}
