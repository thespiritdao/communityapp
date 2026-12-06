import { describe, expect, it } from 'vitest';
import { buildPublicIcs, normalizeTags, type PublicEventRow, toPublicEvent } from './publicEvents';

const row: PublicEventRow = {
  id: 'e1',
  title: 'Salon; one, two',
  description: 'First line\nSecond line',
  event_date: '2027-01-10T18:00:00.000Z',
  event_end_date: null,
  location: 'Main Hall',
  event_image_url: null,
  price_token: 'free',
  required_tokens: [],
  organizing_pod_id: 'p1',
  tags: ['grief'],
};

describe('normalizeTags', () => {
  it('trims, lowercases and de-duplicates', () => {
    expect(normalizeTags(' Grief, #Meaning  &  sensemaking ,,GRIEF')).toEqual(['grief', 'meaning & sensemaking']);
  });

  it('caps the number and length of tags', () => {
    expect(normalizeTags('a,b,c,d,e,f,g,h')).toHaveLength(6);
    expect(normalizeTags('x'.repeat(80))[0]).toHaveLength(24);
  });

  it('accepts arrays and empty input', () => {
    expect(normalizeTags(['One', 'one'])).toEqual(['one']);
    expect(normalizeTags(null)).toEqual([]);
  });
});

describe('toPublicEvent', () => {
  it('exposes only the public shape', () => {
    const event = toPublicEvent(row, { p1: 'Kairos' }, 'https://app.example');
    expect(Object.keys(event).sort()).toEqual(
      ['description', 'ends_at', 'host', 'id', 'image_url', 'is_free', 'location', 'members_only', 'starts_at', 'tags', 'title', 'url'].sort(),
    );
    expect(event.host).toBe('Kairos');
    expect(event.url).toBe('https://app.example/events/e1');
    expect(event.is_free).toBe(true);
    expect(event.members_only).toBe(false);
  });

  it('never exposes meeting links in the location', () => {
    const at = (location: string | null) =>
      toPublicEvent({ ...row, location }, {}, 'https://app.example').location;
    expect(at('https://meet.google.com/twa-ghig-qxp')).toBe('Online');
    expect(at('meet.google.com/twa-ghig-qxp')).toBe('Online');
    expect(at('Zoom: https://us02web.zoom.us/j/123?pwd=abc')).toBe('Zoom (online)');
    expect(at('Main Hall, 12 Oak St. or www.example.org/live')).toBe('Main Hall, 12 Oak St. or (online)');
    expect(at('Virtual — In-App Conference Room')).toBe('Virtual — In-App Conference Room');
    expect(at('St. Mark’s Church, 3rd Ave.')).toBe('St. Mark’s Church, 3rd Ave.');
    expect(at('   ')).toBeNull();
    expect(at(null)).toBeNull();
  });

  it('flags gated and paid events and shortens long descriptions', () => {
    const event = toPublicEvent(
      { ...row, price_token: 'SELF', required_tokens: ['0xabc'], description: 'word '.repeat(400) },
      {},
      'https://app.example',
    );
    expect(event.is_free).toBe(false);
    expect(event.members_only).toBe(true);
    expect(event.host).toBeNull();
    expect(event.description.length).toBeLessThanOrEqual(601);
    expect(event.description.endsWith('…')).toBe(true);
  });
});

describe('buildPublicIcs', () => {
  it('writes escaped events with a two-hour default length', () => {
    const ics = buildPublicIcs(
      [toPublicEvent(row, {}, 'https://app.example')],
      'SpiritDAO Events',
      new Date('2027-01-01T00:00:00Z'),
    );
    expect(ics).toContain('SUMMARY:Salon\\; one\\, two');
    expect(ics).toContain('DESCRIPTION:First line\\nSecond line');
    expect(ics).toContain('DTSTART:20270110T180000Z');
    expect(ics).toContain('DTEND:20270110T200000Z');
    expect(ics).toContain('CATEGORIES:grief');
    expect(ics.startsWith('BEGIN:VCALENDAR')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR')).toBe(true);
  });
});
