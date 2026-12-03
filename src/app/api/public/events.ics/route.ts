// GET /api/public/events.ics
//
// Calendar subscription URL for public events (Google, Apple, Outlook).
// Upcoming events only; see ../events/route.ts for the JSON feed.

import { NextResponse } from 'next/server';
import { buildPublicIcs } from '@/features/events/lib/publicEvents';
import { loadPublicEvents } from '@/features/events/lib/publicEvents.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const events = await loadPublicEvents({ limit: 50 });
    return new NextResponse(buildPublicIcs(events, 'SpiritDAO Events'), {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'text/calendar; charset=utf-8',
        'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=3600',
      },
    });
  } catch (err) {
    console.error('[public/events.ics] failed:', err);
    return new NextResponse('Could not load events', { status: 500 });
  }
}
