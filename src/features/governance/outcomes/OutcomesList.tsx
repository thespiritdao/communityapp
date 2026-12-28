'use client';

import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useUserWallet } from '@/hooks/useUserWallet';
import { OutcomeRecord, ResultBadge } from './OutcomeRecord';
import { listOutcomeChecks, listPastOutcomes } from './outcomeService';
import { type OutcomeCheck, formatDay, groupOutcomes } from './outcomes';

/** The Outcomes tab: every expected outcome the member can see, due ones first. */
export const OutcomesList: React.FC<{ focusId: string | null }> = ({ focusId }) => {
  const address = useUserWallet();
  const { data, isLoading, isError } = useQuery({
    queryKey: ['outcome-checks', address],
    queryFn: listOutcomeChecks,
    enabled: !!address,
  });
  const groups = useMemo(() => groupOutcomes(data ?? []), [data]);
  const [openId, setOpenId] = useState<string | null>(focusId);

  useEffect(() => {
    if (focusId) setOpenId(focusId);
  }, [focusId]);

  const note = (text: string) => (
    <div className="text-center p-8 bg-white rounded-lg shadow-lg text-[#5F5A54]">{text}</div>
  );
  if (!address) return note('Connect your wallet to view outcomes');
  if (isLoading) return note('Loading outcomes…');
  if (isError) return note('Outcomes could not be loaded. Please try again shortly.');

  const listed = [...groups.due, ...groups.upcoming, ...groups.reviewed];
  // A linked record can be older than the list, or for a decision that stopped.
  const linkedElsewhere = focusId && !listed.some((check) => check.id === focusId);

  const section = (title: string, checks: OutcomeCheck[]) =>
    checks.length > 0 && (
      <div>
        <h2 className="text-lg font-semibold text-[#2F5D50] mb-3">
          {title} ({checks.length})
        </h2>
        <ul className="space-y-3">
          {checks.map((check) => (
            <li key={check.id} className="bg-white rounded-lg shadow p-4 space-y-3">
              <button
                type="button"
                className="w-full text-left flex items-start justify-between gap-3"
                aria-expanded={openId === check.id}
                onClick={() => setOpenId(openId === check.id ? null : check.id)}
              >
                <span className="min-w-0">
                  <span className="block font-medium break-words">{check.title}</span>
                  <span className="block text-xs text-[#5F5A54]">
                    {check.bounty_id ? 'Bounty' : 'Proposal'}, {check.pods?.name ?? 'SpiritDAO'}.{' '}
                    {check.reviewed_at
                      ? `Reviewed ${formatDay(check.reviewed_at)}`
                      : `Review date ${formatDay(check.review_on)}`}
                  </span>
                </span>
                {check.latest_result && <ResultBadge result={check.latest_result} />}
              </button>
              {openId === check.id && <OutcomeRecord target={{ checkId: check.id }} />}
            </li>
          ))}
        </ul>
      </div>
    );

  return (
    <div className="space-y-8">
      {linkedElsewhere && <OutcomeRecord target={{ checkId: focusId }} />}
      {listed.length === 0 &&
        !linkedElsewhere &&
        note(
          'No outcomes yet. Fill in "Expected outcome" when you create a proposal or bounty and it will appear here.',
        )}
      {section('Ready to review', groups.due)}
      {section('Coming up', groups.upcoming)}
      {section('Reviewed', groups.reviewed)}
    </div>
  );
};

/** On the create forms: what the same pod's last reviewed decisions led to. */
export const PastOutcomes: React.FC<{ scope: string }> = ({ scope }) => {
  const address = useUserWallet();
  const { data } = useQuery({
    queryKey: ['past-outcomes', scope, address],
    queryFn: () => listPastOutcomes(scope),
    enabled: !!address && !!scope,
  });
  if (!data?.length) return null;

  return (
    <div className="p-4 rounded-lg border border-[#E8E4DC] bg-[#F5F4ED] space-y-2">
      <h4 className="text-sm font-semibold text-[#1F453A]">What happened last time</h4>
      {data.map((check) => (
        <details key={check.id} className="text-sm">
          <summary className="cursor-pointer">
            {check.title} {check.latest_result && <ResultBadge result={check.latest_result} />}
          </summary>
          <div className="mt-2">
            <OutcomeRecord target={{ checkId: check.id }} readOnly />
          </div>
        </details>
      ))}
    </div>
  );
};
