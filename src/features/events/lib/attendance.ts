// A member's attendance history, and the small summary shown above it. The
// tag counts here are also the starting point for suggesting events later.

export interface AttendedEvent {
  id: string;
  title: string;
  event_date: string;
  location: string | null;
  tags: string[];
  attended_at: string | null;
}

export interface AttendanceSummary {
  total: number;
  thisYear: number;
  /** Up to three tags, most attended first; ties broken alphabetically. */
  topTags: string[];
}

export function summarizeAttendance(events: AttendedEvent[], now = new Date()): AttendanceSummary {
  const year = now.getUTCFullYear();
  const counts = new Map<string, number>();
  let thisYear = 0;

  for (const event of events) {
    if (new Date(event.event_date).getUTCFullYear() === year) { thisYear++; }
    for (const tag of event.tags) { counts.set(tag, (counts.get(tag) ?? 0) + 1); }
  }

  const topTags = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([tag]) => tag);

  return { total: events.length, thisYear, topTags };
}
