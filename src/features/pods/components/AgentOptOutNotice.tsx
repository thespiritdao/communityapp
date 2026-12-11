// src/features/pods/components/AgentOptOutNotice.tsx
//
// Small "Community agent" notice on the pod page. Renders nothing unless the
// pod has an active community agent and the viewer is a member. Lets every
// member (not just managers) keep their own words out of agent corpora, or
// opt back in. The preference is personal and ecosystem-wide; the server
// (/api/community-agent/corpus-optout) only ever writes the caller's own row.

'use client';

import { useEffect, useState } from 'react';
import { Bot, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/utils/supabaseClient';

interface Props {
  podId: string;
  isMember: boolean;
}

export function AgentOptOutNotice({ podId, isMember }: Props) {
  const [agentName, setAgentName] = useState<string | null>(null);
  const [myOptOut, setMyOptOut] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isMember) return;
    let cancelled = false;
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token;
        if (!token) return;
        const headers = { Authorization: `Bearer ${token}` };

        // 404 = no active agent for this pod → render nothing.
        const tRes = await fetch(`/api/community-agent/transparency?podId=${podId}`, { headers });
        if (!tRes.ok) return;
        const t = await tRes.json();

        let name = 'Community Agent';
        try {
          const cRes = await fetch(`/api/community-agent/config?podId=${podId}`, { headers });
          if (cRes.ok) {
            const c = await cRes.json();
            if (c?.config?.agent_name) name = c.config.agent_name;
          }
        } catch {
          // Fall back to the default name
        }

        if (!cancelled) {
          setAgentName(name);
          setMyOptOut(typeof t.myOptOut === 'boolean' ? t.myOptOut : null);
        }
      } catch {
        // Notice simply won't render
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [podId, isMember]);

  if (!isMember || !agentName) return null;

  const toggle = async () => {
    if (myOptOut === null) return;
    setSaving(true);
    setError(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/community-agent/corpus-optout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({ optOut: !myOptOut }),
      });
      if (!res.ok) throw new Error('Could not update your preference');
      setMyOptOut(!myOptOut);
    } catch (e: any) {
      setError(e?.message || 'Could not update your preference');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="p-3 rounded-lg text-sm flex flex-col sm:flex-row sm:items-center gap-2 sm:justify-between"
      style={{ backgroundColor: '#F5EDD7', border: '1px solid #D1C4A9' }}
    >
      <div className="flex items-start gap-2">
        <Bot className="h-4 w-4 mt-0.5 flex-shrink-0" style={{ color: '#8B5E3C' }} />
        <div>
          <p className="font-medium text-[#3C3C3C]">
            Community agent: {agentName}
          </p>
          <p className="text-xs text-[#7C6F5B]">
            {myOptOut
              ? 'Your forum posts are excluded from all agent corpora.'
              : 'Your forum posts may be included when a pod ingests its discourse.'}
          </p>
          {error && <p className="text-xs text-red-700 mt-1">{error}</p>}
        </div>
      </div>
      {myOptOut !== null && (
        <Button
          size="sm"
          variant="outline"
          className="text-xs self-start sm:self-auto"
          disabled={saving}
          onClick={toggle}
        >
          {saving ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : myOptOut ? (
            'Opt back in'
          ) : (
            'Keep my words out'
          )}
        </Button>
      )}
    </div>
  );
}

export default AgentOptOutNotice;
