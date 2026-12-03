// GET /api/public/events
//
// Events whose organiser ticked "List on the public website". No login, any
// origin: this is what the marketing site and anyone else may show.
//
//   ?limit=20        1–50
//   ?tag=grief       only events carrying this tag
//   ?past=1          past events, newest first
//   ?format=ics      iCalendar instead of JSON (also at /api/public/events.ics)

import { type NextRequest, NextResponse } from 'next/server';
import { buildPublicIcs } from '@/features/events/lib/publicEvents';
import { loadPublicEvents } from '@/features/events/lib/publicEvents.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};
const CACHE = 'public, s-maxage=300, stale-while-revalidate=600';

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const limit = Number.parseInt(searchParams.get('limit') ?? '20', 10);

  try {
    const events = await loadPublicEvents({
      limit: Number.isFinite(limit) ? limit : 20,
      tag: searchParams.get('tag'),
      past: searchParams.get('past') === '1',
    });

    if (searchParams.get('format') === 'ics') {
      return new NextResponse(buildPublicIcs(events, 'SpiritDAO Events'), {
        headers: { ...CORS, 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': CACHE },
      });
    }

    return NextResponse.json({ events }, { headers: { ...CORS, 'Cache-Control': CACHE } });
  } catch (err) {
    console.error('[public/events] failed:', err);
    return NextResponse.json({ error: 'Could not load events' }, { status: 500, headers: CORS });
  }
}
