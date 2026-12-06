// Shaping for the public events feed (/api/public/events). Pure functions, no
// database access, so the exact set of fields that leaves the app is easy to
// read and to test.

export const MAX_TAGS = 6;
export const MAX_TAG_LENGTH = 24;
const PUBLIC_DESCRIPTION_LENGTH = 600;

/** The only event columns the public feed reads. */
export const PUBLIC_EVENT_COLUMNS =
  'id, title, description, event_date, event_end_date, location, event_image_url, price_token, required_tokens, organizing_pod_id, tags';

export interface PublicEventRow {
  id: string;
  title: string;
  description: string | null;
  event_date: string;
  event_end_date: string | null;
  location: string | null;
  event_image_url: string | null;
  price_token: string | null;
  required_tokens: string[] | null;
  organizing_pod_id: string | null;
  tags: string[] | null;
}

export interface PublicEvent {
  id: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  image_url: string | null;
  tags: string[];
  host: string | null;
  is_free: boolean;
  members_only: boolean;
  url: string;
}

/**
 * Turn free text ("Grief, Meaning  & sensemaking,,GRIEF") into a clean tag
 * list: trimmed, lowercased, de-duplicated, capped in length and count.
 */
export function normalizeTags(input: string | string[] | null | undefined): string[] {
  const parts = Array.isArray(input) ? input : (input ?? '').split(',');
  const seen = new Set<string>();
  for (const part of parts) {
    const tag = String(part)
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^#+\s*/, '')
      .trim()
      .slice(0, MAX_TAG_LENGTH)
      .trim();
    if (tag) { seen.add(tag); }
    if (seen.size >= MAX_TAGS) { break; }
  }
  return [...seen];
}

function truncate(text: string, max: number): string {
  if (text.length <= max) { return text; }
  const cut = text.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

// Web addresses and bare domains with a path (meeting links such as
// meet.google.com/abc-defg-hij or zoom.us/j/123). Plain place names never match.
const LINK_PATTERN = /\bhttps?:\/\/\S+|\bwww\.\S+|\b[\w-]+(\.[\w-]+)+\/\S*/gi;

/**
 * The location as shown to the public. Members-only meeting links are removed,
 * so an online event reads "Online" instead of exposing the link.
 */
export function publicLocation(location: string | null | undefined): string | null {
  const raw = (location ?? '').trim();
  if (!raw) {
    return null;
  }
  if (!LINK_PATTERN.test(raw)) {
    return raw;
  }
  LINK_PATTERN.lastIndex = 0;
  const rest = raw
    .replace(LINK_PATTERN, ' ')
    .replace(/\s*([·|,;:–—-])\s*(?=[·|,;:–—-]|$)/g, '')
    .replace(/^[\s·|,;:–—-]+|[\s·|,;:–—-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return rest ? `${rest} (online)` : 'Online';
}

export function toPublicEvent(
  row: PublicEventRow,
  podNames: Record<string, string>,
  baseUrl: string,
): PublicEvent {
  return {
    id: row.id,
    title: row.title,
    description: truncate((row.description ?? '').trim(), PUBLIC_DESCRIPTION_LENGTH),
    starts_at: row.event_date,
    ends_at: row.event_end_date,
    location: publicLocation(row.location),
    image_url: row.event_image_url || null,
    tags: row.tags ?? [],
    host: row.organizing_pod_id ? (podNames[row.organizing_pod_id] ?? null) : null,
    is_free: !row.price_token || row.price_token === 'free',
    members_only: (row.required_tokens ?? []).length > 0,
    url: `${baseUrl}/events/${row.id}`,
  };
}

function escapeIcs(str: string): string {
  return (str || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function toIcsDate(date: Date): string {
  return `${date.toISOString().replace(/[-:]/g, '').split('.')[0]}Z`;
}

/** iCalendar feed of public events, for "subscribe to calendar" links. */
export function buildPublicIcs(events: PublicEvent[], calendarName: string, now = new Date()): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SpiritDAO//Public Events//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcs(calendarName)}`,
  ];
  for (const event of events) {
    const start = new Date(event.starts_at);
    // Same default as the member feed: two hours when no end is set.
    const end = event.ends_at ? new Date(event.ends_at) : new Date(start.getTime() + 2 * 60 * 60 * 1000);
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${event.id}@spiritdao`);
    lines.push(`DTSTAMP:${toIcsDate(now)}`);
    lines.push(`DTSTART:${toIcsDate(start)}`);
    lines.push(`DTEND:${toIcsDate(end)}`);
    lines.push(`SUMMARY:${escapeIcs(event.title)}`);
    if (event.description) { lines.push(`DESCRIPTION:${escapeIcs(event.description)}`); }
    if (event.location) { lines.push(`LOCATION:${escapeIcs(event.location)}`); }
    if (event.tags.length) { lines.push(`CATEGORIES:${event.tags.map(escapeIcs).join(',')}`); }
    lines.push(`URL:${event.url}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
