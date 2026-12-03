import { describe, expect, it } from 'vitest';
import { type AttendedEvent, summarizeAttendance } from './attendance';

const event = (id: string, date: string, tags: string[]): AttendedEvent => ({
  id,
  title: id,
  event_date: date,
  location: null,
  tags,
  attended_at: date,
});

describe('summarizeAttendance', () => {
  it('counts totals, this year, and the most attended tags', () => {
    const summary = summarizeAttendance(
      [
        event('a', '2026-03-01T00:00:00Z', ['workshop', 'philosophy']),
        event('b', '2026-06-01T00:00:00Z', ['philosophy']),
        event('c', '2025-06-01T00:00:00Z', ['social', 'philosophy', 'art', 'workshop']),
      ],
      new Date('2026-12-03T00:00:00Z'),
    );
    expect(summary.total).toBe(3);
    expect(summary.thisYear).toBe(2);
    expect(summary.topTags).toEqual(['philosophy', 'workshop', 'art']);
  });

  it('handles an empty history', () => {
    expect(summarizeAttendance([])).toEqual({ total: 0, thisYear: 0, topTags: [] });
  });
});
