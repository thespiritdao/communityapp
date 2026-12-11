// src/lib/conferenceAuth.ts
// Server-side authority for LiveKit conference rooms, shared by the
// /api/conference/{rooms,token,host-action} routes. SERVER ONLY.
//
// Nothing here trusts conference_participants.role: members can write their
// own participant row under RLS (raise hand, leave), so a role stored there
// says nothing about what a host decided. Leadership comes from the pod /
// event / Executive hat, and speaker promotions live in
// conference_rooms.settings.promotedSpeakers, which only the room's host
// (RLS) and these service-role routes can write.

import { supabaseAdmin } from '@/utils/supabaseAdminClient';
import { isExecutiveLeader, isPodLeader } from '@/lib/serverPodAuth';

export type ConferenceRole = 'host' | 'co_host' | 'speaker' | 'attendee';

interface RoomContext {
  pod_id: string | null;
  event_id: string | null;
}

/** Event creator/manager, or a leader of the event's organizing pod. */
export async function isEventOrganizer(eventId: string, wallet: string): Promise<boolean> {
  const w = wallet.toLowerCase();
  const { data: event } = await supabaseAdmin
    .from('events')
    .select('creator_address, manager_address, organizing_pod_id')
    .eq('id', eventId)
    .maybeSingle();
  if (!event) return false;
  if (
    (event.creator_address || '').toLowerCase() === w ||
    (event.manager_address || '').toLowerCase() === w
  ) {
    return true;
  }
  return !!event.organizing_pod_id && (await isPodLeader(event.organizing_pod_id, w));
}

/**
 * Leader of the room's context — co_host inside the room:
 * leaders of its pod, organizers of its event, Executive Leaders.
 */
export async function isConferenceLeader(room: RoomContext, wallet: string): Promise<boolean> {
  const w = wallet.toLowerCase();
  if (room.pod_id && (await isPodLeader(room.pod_id, w))) return true;
  if (room.event_id && (await isEventOrganizer(room.event_id, w))) return true;
  return isExecutiveLeader(w);
}

/**
 * May this wallet start a new room? Same rule as the "Start Meeting" button:
 * a pod room needs a pod leader, an event room an event organizer, and
 * Executive Leaders may start any. Every context named must be satisfied, so
 * a pod leader cannot attach their room to someone else's event. A room tied
 * to neither (no UI creates one) is Executive-only.
 */
export async function canCreateRoom(
  ctx: { podId?: string | null; eventId?: string | null },
  wallet: string,
): Promise<boolean> {
  const w = wallet.toLowerCase();
  if (await isExecutiveLeader(w)) return true;
  if (!ctx.podId && !ctx.eventId) return false;
  if (ctx.podId && !(await isPodLeader(ctx.podId, w))) return false;
  if (ctx.eventId && !(await isEventOrganizer(ctx.eventId, w))) return false;
  return true;
}

/** Wallets a host/co-host has promoted to speaker in this room (lowercase). */
export function promotedSpeakers(settings: unknown): string[] {
  const list = (settings as { promotedSpeakers?: unknown } | null)?.promotedSpeakers;
  return Array.isArray(list)
    ? list.filter((x): x is string => typeof x === 'string').map((x) => x.toLowerCase())
    : [];
}

/**
 * Record or clear a speaker promotion for the life of the room. Called only
 * from host-action after the caller is verified as host/co-host. The room
 * ending ends it too: the token route refuses ended rooms outright.
 */
export async function setSpeakerPromotion(
  roomId: string,
  wallet: string,
  promoted: boolean,
): Promise<void> {
  const w = wallet.toLowerCase();
  const { data, error: readError } = await supabaseAdmin
    .from('conference_rooms')
    .select('settings')
    .eq('id', roomId)
    .single();
  if (readError) throw readError;
  const settings =
    data?.settings && typeof data.settings === 'object' ? data.settings : {};
  const current = promotedSpeakers(settings);
  const next = promoted
    ? Array.from(new Set([...current, w]))
    : current.filter((x) => x !== w);
  const { error } = await supabaseAdmin
    .from('conference_rooms')
    .update({ settings: { ...settings, promotedSpeakers: next } })
    .eq('id', roomId);
  if (error) throw error;
}

/**
 * The highest role this wallet is entitled to in the room:
 *   host     — the room's host
 *   co_host  — isConferenceLeader
 *   speaker  — promoted by a host/co-host in this room (host-action)
 *   attendee — everyone else
 */
export async function grantedRoleFor(
  room: RoomContext & { host_wallet: string; settings?: unknown },
  wallet: string,
): Promise<ConferenceRole> {
  const w = wallet.toLowerCase();
  if ((room.host_wallet || '').toLowerCase() === w) return 'host';
  if (await isConferenceLeader(room, w)) return 'co_host';
  if (promotedSpeakers(room.settings).includes(w)) return 'speaker';
  return 'attendee';
}
