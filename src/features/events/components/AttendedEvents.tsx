'use client';

import type React from 'react';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useUserWallet } from '@/hooks/useUserWallet';
import { Calendar, MapPin } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { supabase } from '@/lib/supabase';
import { EventService } from '../lib/supabase';
import { type AttendedEvent, summarizeAttendance } from '../lib/attendance';

/**
 * "Events you've come to": every event the member was checked in to, newest
 * first. Reads only the member's own registrations.
 */
export const AttendedEvents: React.FC = () => {
  // Identity read: the account's wallet, not this device's signing wallet.
  const address = useUserWallet();
  const [events, setEvents] = useState<AttendedEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!address) { return; }
    let cancelled = false;

    (async () => {
      setLoading(true);
      setError(null);
      try {
        // Every wallet linked to the member: a registration is stored under
        // the wallet of the device it was made on.
        const wallets = await EventService.getMyWalletAddresses(address);
        const { data: registrations, error: regError } = await supabase
          .from('event_registrations')
          .select('event_id, checked_in_at, completed_at')
          .in('user_address', wallets)
          .in('registration_status', ['checked_in', 'completed']);
        if (regError) { throw regError; }

        const ids = (registrations ?? []).map((r) => r.event_id);
        if (ids.length === 0) {
          if (!cancelled) { setEvents([]); }
          return;
        }

        const { data: rows, error: evError } = await supabase
          .from('events_with_stats')
          .select('id, title, event_date, location, tags, organizing_pod_id')
          .in('id', ids);
        if (evError) { throw evError; }

        const attendedAt = new Map(
          (registrations ?? []).map((r) => [r.event_id, r.checked_in_at ?? r.completed_at]),
        );
        const list: AttendedEvent[] = (rows ?? [])
          .map((e) => ({
            id: e.id,
            title: e.title,
            event_date: e.event_date,
            location: e.location,
            tags: e.tags ?? [],
            attended_at: attendedAt.get(e.id) ?? null,
          }))
          .sort((a, b) => b.event_date.localeCompare(a.event_date));
        if (!cancelled) { setEvents(list); }
      } catch (err) {
        console.error('Failed to load attended events:', err);
        if (!cancelled) { setError('Could not load your event history.'); }
      } finally {
        if (!cancelled) { setLoading(false); }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [address]);

  if (loading) {
    return <div className='h-24 animate-pulse rounded-lg bg-white/60' />;
  }
  if (error) {
    return <p className="text-center text-earth-red-500 text-sm">{error}</p>;
  }
  if (events.length === 0) {
    return (
      <Card>
        <CardContent className="p-8 text-center text-gray-600">
          Events you check in to will appear here.
        </CardContent>
      </Card>
    );
  }

  const summary = summarizeAttendance(events);

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-4">
          <p className="text-gray-900">
            You have attended <strong>{summary.total}</strong> {summary.total === 1 ? 'event' : 'events'}
            {summary.thisYear > 0 && summary.thisYear !== summary.total && <> ({summary.thisYear} this year)</>}.
          </p>
          {summary.topTags.length > 0 && (
            <div className='mt-2 flex flex-wrap items-center gap-1'>
              <span className='mr-1 text-gray-600 text-sm'>Most often:</span>
              {summary.topTags.map((tag) => (
                <Badge key={tag} variant="secondary" className="font-normal">
                  {tag}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {events.map((event) => (
        <Link key={event.id} href={`/events/${event.id}`} className="block">
          <Card className='transition-shadow hover:shadow-md'>
            <CardContent className="p-4">
              <p className="font-semibold text-gray-900">{event.title}</p>
              <div className='mt-1 flex flex-wrap gap-x-4 gap-y-1 text-gray-600 text-sm'>
                <span className="flex items-center">
                  <Calendar className='mr-1 h-4 w-4' />
                  {new Date(event.event_date).toLocaleDateString(undefined, {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })}
                </span>
                {event.location && (
                  <span className="flex items-center">
                    <MapPin className='mr-1 h-4 w-4' />
                    {event.location}
                  </span>
                )}
              </div>
              {event.tags.length > 0 && (
                <div className='mt-2 flex flex-wrap gap-1'>
                  {event.tags.map((tag) => (
                    <Badge key={tag} variant="secondary" className="font-normal">
                      {tag}
                    </Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </Link>
      ))}
    </div>
  );
};
