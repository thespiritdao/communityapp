// Server-only loader for the public events feed. Reads with the service role
// because anon has no table access; what leaves is limited by
// PUBLIC_EVENT_COLUMNS and toPublicEvent().

import { createClient } from '@supabase/supabase-js';
import { appUrl } from '@/config/deployment';
import {
  PUBLIC_EVENT_COLUMNS,
  type PublicEvent,
  type PublicEventRow,
  toPublicEvent,
} from './publicEvents';

const MAX_LIMIT = 50;

export interface PublicEventQuery {
  limit?: number;
  tag?: string | null;
  /** Past events instead of upcoming ones, newest first. */
  past?: boolean;
}

export async function loadPublicEvents({ limit = 20, tag, past = false }: PublicEventQuery = {}): Promise<PublicEvent[]> {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );

  const nowIso = new Date().toISOString();
  let query = supabase
    .from('events')
    .select(PUBLIC_EVENT_COLUMNS)
    .eq('is_public', true)
    .limit(Math.min(Math.max(limit, 1), MAX_LIMIT));

  query = past
    ? query.in('status', ['published', 'completed']).lt('event_date', nowIso).order('event_date', { ascending: false })
    : query.eq('status', 'published').gte('event_date', nowIso).order('event_date', { ascending: true });

  if (tag) { query = query.contains('tags', [tag.toLowerCase()]); }

  const { data, error } = await query;
  if (error) { throw error; }
  const rows = (data ?? []) as unknown as PublicEventRow[];

  const podIds = [...new Set(rows.map((r) => r.organizing_pod_id).filter(Boolean))] as string[];
  const podNames: Record<string, string> = {};
  if (podIds.length) {
    const { data: pods } = await supabase.from('pods').select('id, name').in('id', podIds);
    for (const pod of pods ?? []) { podNames[pod.id] = pod.name; }
  }

  const base = appUrl();
  return rows.map((row) => toPublicEvent(row, podNames, base));
}
