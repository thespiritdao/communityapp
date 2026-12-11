import { useState, useEffect, useCallback, useMemo } from 'react';
import { useEvmAddress } from '@coinbase/cdp-hooks';
import { useUserWallet } from '@/hooks/useUserWallet';
import { EventService } from '../lib/supabase';
import type { EventRegistration } from '../types/event';

const isActive = (reg: EventRegistration) =>
  ['registered', 'checked_in', 'completed'].includes(
    reg.registration_status || '',
  );

export function useEventRegistrationStatus(eventId: string | null) {
  const address = useUserWallet();
  // This device's wallet: registrations are written under it.
  const { evmAddress: deviceAddress } = useEvmAddress();
  const [registration, setRegistration] = useState<EventRegistration | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRegistration = useCallback(async () => {
    if (!eventId || !address) {
      setRegistration(null);
      return;
    }

    try {
      setLoading(true);
      setError(null);
      // Across every wallet linked to the member: a registration made on
      // another device is stored under that device's wallet. An active row
      // wins over a cancelled one.
      const all = await EventService.getMyRegistrations(address, deviceAddress);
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
      setRegistration(null);
    } finally {
      setLoading(false);
    }
  }, [eventId, address, deviceAddress]);

  useEffect(() => {
    fetchRegistration();
  }, [fetchRegistration]);

  const isRegistered =
    registration !== null &&
    ['registered', 'checked_in', 'completed'].includes(
      registration.registration_status || '',
    );

  return {
    registration,
    isRegistered,
    loading,
    error,
    refetch: fetchRegistration,
  };
}

// Batch hook for multiple events (more efficient for lists)
export function useBatchEventRegistrationStatus(
  eventIds: string[],
  refreshKey = 0,
) {
  const address = useUserWallet();
  // This device's wallet: registrations are written under it.
  const { evmAddress: deviceAddress } = useEvmAddress();
  const [registrations, setRegistrations] = useState<
    Record<string, EventRegistration>
  >({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Stabilize eventIds array to prevent infinite re-renders
  const stableEventIds = useMemo(() => {
    return eventIds.sort().join(',');
  }, [eventIds]);

  const fetchRegistrations = useCallback(async () => {
    if (!address || eventIds.length === 0) {
      setRegistrations({});
      return;
    }

    try {
      setLoading(true);
      setError(null);

      // Batch fetch all registrations for this member, across every wallet
      // linked to the account (a registration is stored under the wallet of
      // the device it was made on).
      const allRegistrations = await EventService.getMyRegistrations(
        address,
        deviceAddress,
      );

      // Create a map of event_id -> registration for the requested events.
      // If the member has more than one row for an event (two devices), an
      // active registration wins over a cancelled one.
      const registrationMap: Record<string, EventRegistration> = {};
      allRegistrations.forEach((reg) => {
        if (!eventIds.includes(reg.event_id)) return;
        const current = registrationMap[reg.event_id];
        if (!current || (isActive(reg) && !isActive(current))) {
          registrationMap[reg.event_id] = reg;
        }
      });

      setRegistrations(registrationMap);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to fetch registrations',
      );
      setRegistrations({});
    } finally {
      setLoading(false);
    }
  }, [address, deviceAddress, stableEventIds, refreshKey]); // Include refreshKey to trigger refetch

  useEffect(() => {
    fetchRegistrations();
  }, [fetchRegistrations]);

  const getRegistrationStatus = useCallback(
    (eventId: string) => {
      const registration = registrations[eventId];
      const isRegistered =
        registration !== undefined &&
        ['registered', 'checked_in', 'completed'].includes(
          registration.registration_status || '',
        );

      return {
        registration,
        isRegistered,
      };
    },
    [registrations],
  );

  return {
    registrations,
    loading,
    error,
    getRegistrationStatus,
    refetch: fetchRegistrations,
  };
}
