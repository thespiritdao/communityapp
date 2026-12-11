import { useState, useEffect, useCallback } from 'react';
import { useUserWallet, useSigningWallet } from '@/hooks/useUserWallet';
import { supabase } from '@/lib/supabase';
import { EventService } from '../lib/supabase';

/**
 * "Is this member already registered for the event?" An identity question,
 * so it is keyed on the account, not on this device's wallet. A registration
 * row is stored under the wallet of the device it was made on, so the check
 * covers every wallet linked to the member (plus this device's wallet, in
 * case the linked-wallet lookup fails).
 */
export function useRegistrationStatus(eventId: string | null) {
  const address = useUserWallet();
  const { address: deviceAddress } = useSigningWallet();
  const [isRegistered, setIsRegistered] = useState(false);
  const [registrationStatus, setRegistrationStatus] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkRegistrationStatus = useCallback(async () => {
    if (!eventId || !address) {
      setIsRegistered(false);
      setRegistrationStatus(null);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const wallets = await EventService.getMyWalletAddresses(
        address,
        deviceAddress,
      );
      const { data: rows, error: regError } = await supabase
        .from('event_registrations')
        .select('id, registration_status, registered_at')
        .eq('event_id', eventId)
        .in('user_address', wallets)
        .in('registration_status', ['registered', 'checked_in', 'completed'])
        .limit(1);

      if (regError && regError.code !== 'PGRST116') {
        throw regError;
      }

      const existingRegistration = rows?.[0];
      if (existingRegistration) {
        setIsRegistered(true);
        setRegistrationStatus(existingRegistration.registration_status);
      } else {
        setIsRegistered(false);
        setRegistrationStatus(null);
      }
    } catch (err) {
      console.error('Error checking registration status:', err);
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to check registration status',
      );
      setIsRegistered(false);
      setRegistrationStatus(null);
    } finally {
      setLoading(false);
    }
  }, [eventId, address, deviceAddress]);

  useEffect(() => {
    checkRegistrationStatus();
  }, [checkRegistrationStatus]);

  return {
    isRegistered,
    registrationStatus,
    loading,
    error,
    refetch: checkRegistrationStatus,
  };
}
