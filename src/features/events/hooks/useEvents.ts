import { getCurrentSession } from '@/features/identity/utils/serverAuth';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useEvmAddress } from '@coinbase/cdp-hooks';
import { useUserWallet } from '@/hooks/useUserWallet';
import { EventService } from '../lib/supabase';
import { supabase } from '../../../utils/supabaseClient';
import type {
  Event,
  EventWithStats,
  EventRegistration,
  EventAgenda,
  CreateEventForm,
  CreateAgendaForm,
} from '../types/event';

export function useEvents(filters?: {
  status?: string;
  creator_address?: string;
  organizing_pod_id?: string;
  upcoming_only?: boolean;
}) {
  const [events, setEvents] = useState<EventWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Stabilize filters object to prevent infinite re-renders
  const stableFilters = useMemo(() => {
    if (!filters) return null;
    return JSON.stringify(filters);
  }, [filters]);

  const fetchEvents = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await EventService.getEvents(filters);
      setEvents(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch events');
    } finally {
      setLoading(false);
    }
  }, [stableFilters]); // Use stable string instead of object

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  return {
    events,
    loading,
    error,
    refetch: fetchEvents,
  };
}

export function useEvent(eventId: string | null) {
  const [event, setEvent] = useState<EventWithStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchEvent = useCallback(async () => {
    if (!eventId) return;

    try {
      setLoading(true);
      setError(null);
      const data = await EventService.getEvent(eventId);
      setEvent(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch event');
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    fetchEvent();
  }, [fetchEvent]);

  return {
    event,
    loading,
    error,
    refetch: fetchEvent,
  };
}

export function useCreateEvent() {
  // Identity: the creator is the account (the service stamps creator_address
  // from user_profiles), not this device's wallet.
  const address = useUserWallet();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createEvent = useCallback(
    async (eventData: CreateEventForm): Promise<Event | null> => {
      if (!address) {
        setError('Wallet not connected');
        return null;
      }

      try {
        setLoading(true);
        setError(null);
        const event = await EventService.createEvent(eventData, address);
        return event;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to create event');
        return null;
      } finally {
        setLoading(false);
      }
    },
    [address],
  );

  return {
    createEvent,
    loading,
    error,
  };
}

export function useEventRegistrations(eventId: string | null) {
  const [registrations, setRegistrations] = useState<EventRegistration[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRegistrations = useCallback(async () => {
    if (!eventId) return;

    try {
      setLoading(true);
      setError(null);
      const data = await EventService.getEventRegistrations(eventId);
      setRegistrations(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to fetch registrations',
      );
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    fetchRegistrations();
  }, [fetchRegistrations]);

  return {
    registrations,
    loading,
    error,
    refetch: fetchRegistrations,
  };
}

export function useEventRegistration(eventId: string | null) {
  // Identity: the account's wallet. A registration row is stored under the
  // wallet of the device it was made on, so reads cover every linked wallet.
  const address = useUserWallet();
  const { evmAddress: deviceAddress } = useEvmAddress();
  const [registration, setRegistration] = useState<EventRegistration | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registering, setRegistering] = useState(false);

  const fetchRegistration = useCallback(async () => {
    if (!eventId || !address) return;

    try {
      setLoading(true);
      setError(null);
      const all = await EventService.getMyRegistrations(address, deviceAddress);
      const isActive = (r: EventRegistration) =>
        ['registered', 'checked_in', 'completed'].includes(
          r.registration_status || '',
        );
      let data: EventRegistration | null = null;
      for (const reg of all) {
        if (reg.event_id !== eventId) continue;
        if (!data || (isActive(reg) && !isActive(data))) data = reg;
      }
      setRegistration(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to fetch registration',
      );
    } finally {
      setLoading(false);
    }
  }, [eventId, address, deviceAddress]);

  const registerForEvent = useCallback(
    async (paymentAmount?: string, paymentToken?: string): Promise<boolean> => {
      if (!eventId || !address) {
        setError('Event ID or wallet address missing');
        return false;
      }

      try {
        setRegistering(true);
        setError(null);
        const newRegistration = await EventService.registerForEvent(
          eventId,
          address,
          paymentAmount,
          paymentToken,
        );
        setRegistration(newRegistration);
        return true;
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to register for event',
        );
        return false;
      } finally {
        setRegistering(false);
      }
    },
    [eventId, address],
  );

  const cancelRegistration = useCallback(async (): Promise<boolean> => {
    if (!registration) {
      setError('No registration found');
      return false;
    }

    try {
      setRegistering(true);
      setError(null);
      const updatedRegistration = await EventService.cancelRegistration(
        registration.id,
      );
      setRegistration(updatedRegistration);
      return true;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to cancel registration',
      );
      return false;
    } finally {
      setRegistering(false);
    }
  }, [registration]);

  useEffect(() => {
    fetchRegistration();
  }, [fetchRegistration]);

  return {
    registration,
    loading,
    error,
    registering,
    registerForEvent,
    cancelRegistration,
    refetch: fetchRegistration,
  };
}

export function useEventAgendas(eventId: string | null) {
  const [agendas, setAgendas] = useState<EventAgenda[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchAgendas = useCallback(async () => {
    if (!eventId) return;

    try {
      setLoading(true);
      setError(null);
      const data = await EventService.getEventAgendas(eventId);
      setAgendas(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch agendas');
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  const createAgenda = useCallback(
    async (agendaData: CreateAgendaForm): Promise<boolean> => {
      if (!eventId) {
        console.error('Event ID missing in createAgenda');
        setError('Event ID missing');
        return false;
      }

      try {
        setError(null);

        // Check session before proceeding
        const session = await getCurrentSession();
        console.log('Hook session check:', {
          session,
          hasUser: !!session?.user,
          userId: session?.user?.id,
        });

        if (!session?.user?.id) {
          console.error('Authentication check failed in hook:', {
            session,
          });
          setError('Authentication required - please log in again');
          return false;
        }

        console.log('Calling EventService.createAgenda with:', {
          ...agendaData,
          event_id: eventId,
        });
        const result = await EventService.createAgenda({
          ...agendaData,
          event_id: eventId,
        });
        console.log('EventService.createAgenda result:', result);
        await fetchAgendas();
        return true;
      } catch (err) {
        console.error('Error in createAgenda hook:', err);
        const errorMessage =
          err instanceof Error ? err.message : 'Failed to create agenda';
        setError(errorMessage);
        return false;
      }
    },
    [eventId, fetchAgendas],
  );

  const updateAgenda = useCallback(
    async (
      agendaId: string,
      updates: Partial<EventAgenda>,
    ): Promise<boolean> => {
      try {
        setError(null);
        await EventService.updateAgenda(agendaId, updates);
        await fetchAgendas();
        return true;
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to update agenda',
        );
        return false;
      }
    },
    [fetchAgendas],
  );

  const deleteAgenda = useCallback(
    async (agendaId: string): Promise<boolean> => {
      try {
        setError(null);
        await EventService.deleteAgenda(agendaId);
        await fetchAgendas();
        return true;
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to delete agenda',
        );
        return false;
      }
    },
    [fetchAgendas],
  );

  useEffect(() => {
    fetchAgendas();
  }, [fetchAgendas]);

  return {
    agendas,
    loading,
    error,
    createAgenda,
    updateAgenda,
    deleteAgenda,
    refetch: fetchAgendas,
  };
}

export function useUserEvents() {
  // Identity read: the account's wallet, not this device's signing wallet.
  const address = useUserWallet();
  const [events, setEvents] = useState<EventWithStats[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchUserEvents = useCallback(async () => {
    if (!address) return;

    try {
      setLoading(true);
      setError(null);
      const data = await EventService.getUserEvents(address);
      setEvents(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to fetch user events',
      );
    } finally {
      setLoading(false);
    }
  }, [address]);

  useEffect(() => {
    fetchUserEvents();
  }, [fetchUserEvents]);

  return {
    events,
    loading,
    error,
    refetch: fetchUserEvents,
  };
}

export function useEventActions(eventId: string | null) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ensureAuthenticated = useCallback(async (): Promise<boolean> => {
    const session = await getCurrentSession();

    if (!session?.user?.id) {
      console.error('No active session found');
      throw new Error(
        'Please sign in with your wallet to perform this action',
      );
    }

    return true;
  }, []);

  const publishEvent = useCallback(async (): Promise<boolean> => {
    if (!eventId) {
      console.error('Event ID missing in publishEvent');
      setError('Event ID missing');
      return false;
    }

    try {
      setLoading(true);
      setError(null);

      // Ensure user is authenticated before making the request
      await ensureAuthenticated();

      console.log('Publishing event:', eventId);
      const result = await EventService.publishEvent(eventId);
      console.log('Publish event result:', result);
      return true;
    } catch (err) {
      console.error('Error publishing event:', err);
      setError(err instanceof Error ? err.message : 'Failed to publish event');
      return false;
    } finally {
      setLoading(false);
    }
  }, [eventId, ensureAuthenticated]);

  // onChainCancelled MUST be true only when the caller has already executed the
  // on-chain EventManager.cancelEvent() (which refunds attendees). Passing it
  // when no on-chain refund ran would falsely mark attendees 'refunded'.
  const cancelEvent = useCallback(async (
    onChainCancelled: boolean = false,
  ): Promise<boolean> => {
    if (!eventId) {
      setError('Event ID missing');
      return false;
    }

    try {
      setLoading(true);
      setError(null);

      // Ensure user is authenticated before making the request
      await ensureAuthenticated();

      await EventService.cancelEvent(eventId, onChainCancelled);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel event');
      return false;
    } finally {
      setLoading(false);
    }
  }, [eventId, ensureAuthenticated]);

  const completeEvent = useCallback(async (): Promise<boolean> => {
    if (!eventId) {
      setError('Event ID missing');
      return false;
    }

    try {
      setLoading(true);
      setError(null);

      // Ensure user is authenticated before making the request
      await ensureAuthenticated();

      await EventService.completeEvent(eventId);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to complete event');
      return false;
    } finally {
      setLoading(false);
    }
  }, [eventId, ensureAuthenticated]);

  return {
    loading,
    error,
    publishEvent,
    cancelEvent,
    completeEvent,
  };
}
