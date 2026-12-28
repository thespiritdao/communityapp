/**
 * Outcome review reminders.
 *
 * On the review date recorded with a proposal or bounty, tells its creator and
 * the pod's leaders that it is time to post what happened. One reminder per
 * decision: outcome_checks.reminded_at is set once it has gone out.
 *
 * Decisions still open on their review date are left for a later run; rejected
 * and cancelled ones are skipped, because there is nothing to review.
 *
 * Schedule: daily (see vercel.json). Auth: CRON_SECRET.
 */

import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabaseAdminClient';
import { sendServerNotificationBatch } from '@/lib/serverNotifications';
import { requireCron } from '@/lib/cronAuth';
import { type OutcomeCheck, outcomeStage, utcDate } from '@/features/governance/outcomes/outcomes';

export const runtime = 'nodejs';

type DueCheck = Omit<OutcomeCheck, 'pods'> & { pods: { pod_leads: string[] | null } | null };

export async function GET(req: NextRequest) {
  const denied = requireCron(req);
  if (denied) return denied;

  const { data, error } = await supabaseAdmin
    .from('outcome_checks')
    .select('*, pods(pod_leads), pod_level_proposals(status), bounties(status)')
    .is('reviewed_at', null)
    .is('reminded_at', null)
    .lte('review_on', utcDate())
    .order('review_on', { ascending: true });

  if (error) {
    console.error('[outcome-reviews] Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const results = { reminded: 0, waiting: 0, stopped: 0, errors: [] as string[] };

  for (const check of (data ?? []) as unknown as DueCheck[]) {
    const stage = outcomeStage(check);
    if (stage !== 'ready') {
      results[stage === 'stopped' ? 'stopped' : 'waiting']++;
      continue;
    }

    const recipients = new Set(
      [check.created_by, ...(check.pods?.pod_leads ?? [])].map((w) => w.toLowerCase()),
    );
    // 'system_alert' is a type the notifications table already accepts.
    const { sent, skipped } = await sendServerNotificationBatch(
      [...recipients].map((recipient) => ({
        recipient_address: recipient,
        sender_address: 'system',
        notification_type: 'system_alert',
        title: `Time to review: ${check.title}`,
        message: 'The review date has arrived. Post what happened next to what was expected.',
        context_url: `/governance?outcome=${check.id}`,
        context_type: 'governance',
        context_id: check.id,
        priority: 'high' as const,
        category: 'general',
      })),
    );
    if (sent + skipped === 0) {
      results.errors.push(`${check.id}: no reminder could be delivered`);
      continue;
    }

    const { error: updateError } = await supabaseAdmin
      .from('outcome_checks')
      .update({ reminded_at: new Date().toISOString() })
      .eq('id', check.id);
    if (updateError) results.errors.push(`${check.id}: ${updateError.message}`);
    else results.reminded++;
  }

  console.log('[outcome-reviews]', JSON.stringify(results));
  return NextResponse.json({ success: true, ...results });
}
