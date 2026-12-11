// src/features/passwords/components/PodVaultLink.tsx
//
// Pod-page entry point to the Password Vault for ordinary members. The
// "Manage Pod" button is manager-only, so without this a member holding
// passwordsAccess has no way to find the vault tab. Renders nothing unless
// the passwords module is on and the viewer holds passwordsAccess (the
// same gate as the Passwords tab on /pods/{id}/manage).

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { KeyRound } from 'lucide-react';
import { supabase } from '@/utils/supabaseClient';
import { useHybridPodPermission } from '@/hooks/useHybridPodPermission';

interface Props {
  podId: string;
}

export function PodVaultLink({ podId }: Props) {
  const [enabled, setEnabled] = useState(false);
  const { hasPermission: canAccess } = useHybridPodPermission(
    podId,
    'passwordsAccess',
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) return;
        const res = await fetch(`/api/pods/${podId}/modules`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled) setEnabled(json.modules?.passwords_enabled ?? false);
      } catch {
        // Link simply won't render
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [podId]);

  if (!enabled || !canAccess) return null;

  return (
    <Link
      href={`/pods/${podId}/manage?tab=passwords`}
      className="flex items-center gap-2 p-3 rounded-lg text-sm hover:opacity-90"
      style={{ backgroundColor: '#E8F1EE', border: '1px solid #B8D9CA', color: '#1F453A' }}
    >
      <KeyRound className="h-4 w-4 flex-shrink-0" />
      <span>
        <span className="font-medium">Password vault</span>
        <span className="text-xs block" style={{ color: '#2F5D50' }}>
          Shared logins for this pod, end-to-end encrypted.
        </span>
      </span>
    </Link>
  );
}

export default PodVaultLink;
