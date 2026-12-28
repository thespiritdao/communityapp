// Outcome reviews: pure types and helpers, no database or React imports.
//
// A creator records what a proposal or bounty is expected to achieve before the
// decision. Later the creator or a pod leader posts what happened. The rules
// are enforced by supabase/migrations/20261228000001_outcome_reviews.sql.

export type OutcomeResult = 'met' | 'partly' | 'not_met' | 'unclear';

export const RESULT_LABELS: Record<OutcomeResult, string> = {
  met: 'Met',
  partly: 'Partly met',
  not_met: 'Not met',
  unclear: "Can't tell yet",
};

export interface OutcomeCheck {
  id: string;
  pod_proposal_id: string | null;
  proposal_metadata_id: string | null;
  bounty_id: string | null;
  title: string;
  pod_id: string | null;
  app_wide: boolean;
  expected_outcome: string;
  measure: string;
  concerns: string | null;
  review_on: string; // YYYY-MM-DD
  details_private: boolean;
  created_by: string;
  created_at: string;
  reviewed_at: string | null;
  latest_result: OutcomeResult | null;
  pods?: { name: string } | null;
  pod_level_proposals?: { status: string } | null;
  bounties?: { status: string } | null;
}

export interface OutcomeReview {
  id: string;
  check_id: string;
  corrects_id: string | null;
  result: OutcomeResult;
  what_happened: string;
  still_open: string | null;
  next_step: string | null;
  author: string;
  created_at: string;
}

/** What the creator types into the proposal or bounty form. */
export interface OutcomeDraft {
  expected: string;
  measure: string;
  concerns: string;
  reviewOn: string;
  detailsPrivate: boolean;
}

/** Dates are compared in UTC, like current_date in the database. */
export function utcDate(date: Date = new Date(), addDays = 0): string {
  return new Date(date.getTime() + addDays * 86_400_000).toISOString().slice(0, 10);
}

export function emptyDraft(now: Date = new Date()): OutcomeDraft {
  return {
    expected: '',
    measure: '',
    concerns: '',
    reviewOn: utcDate(now, 30),
    detailsPrivate: false,
  };
}

/** The section is optional: nothing typed means nothing to save. */
export function isDraftStarted(draft: OutcomeDraft): boolean {
  return Boolean(draft.expected.trim() || draft.measure.trim() || draft.concerns.trim());
}

/** Why a started draft can't be saved yet, or null when it can (or is empty). */
export function draftError(draft: OutcomeDraft, now: Date = new Date()): string | null {
  if (!isDraftStarted(draft)) return null;
  if (!draft.expected.trim()) return 'Say what you expect to happen, or clear the expected outcome section';
  if (!draft.measure.trim()) return 'Say how you will know whether the expected outcome happened';
  if (!draft.reviewOn || draft.reviewOn <= utcDate(now)) return 'Pick an outcome review date after today';
  return null;
}

/**
 * Where the underlying decision stands.
 *   undecided  still being voted on, or a bounty nobody has been assigned to
 *   ready      it went ahead, so a result can be reported
 *   stopped    rejected or cancelled, so there is nothing to review
 * The result of an on-chain vote is not in the database; those count as ready.
 */
export type OutcomeStage = 'undecided' | 'ready' | 'stopped';

export function outcomeStage(
  check: Pick<OutcomeCheck, 'pod_level_proposals' | 'bounties'>,
): OutcomeStage {
  const proposal = check.pod_level_proposals?.status;
  if (proposal) {
    if (proposal === 'rejected') return 'stopped';
    return proposal === 'approved' || proposal === 'executed' ? 'ready' : 'undecided';
  }
  const bounty = check.bounties?.status;
  if (bounty) {
    if (bounty === 'cancelled') return 'stopped';
    return bounty === 'open' || bounty === 'draft' ? 'undecided' : 'ready';
  }
  return 'ready';
}

/** Split into the lists shown on the Outcomes tab. Stopped decisions are left out. */
export function groupOutcomes<T extends OutcomeCheck>(
  checks: T[],
  now: Date = new Date(),
): { due: T[]; upcoming: T[]; reviewed: T[] } {
  const today = utcDate(now);
  const byReviewDate = (a: T, b: T) => a.review_on.localeCompare(b.review_on);
  const reviewed = checks
    .filter((c) => c.reviewed_at)
    .sort((a, b) => (b.reviewed_at ?? '').localeCompare(a.reviewed_at ?? ''));
  const waiting = checks.filter((c) => !c.reviewed_at && outcomeStage(c) !== 'stopped');
  const isDue = (c: T) => outcomeStage(c) === 'ready' && c.review_on <= today;
  return {
    due: waiting.filter(isDue).sort(byReviewDate),
    upcoming: waiting.filter((c) => !isDue(c)).sort(byReviewDate),
    reviewed,
  };
}

export function formatDay(value: string): string {
  return new Date(value).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** The downloadable copy: only what the reader can already see on screen. */
export function outcomeRecordMarkdown(check: OutcomeCheck, reviews: OutcomeReview[]): string {
  const lines = [
    `# ${check.title}`,
    '',
    `Recorded ${formatDay(check.created_at)}. Review date: ${formatDay(check.review_on)}.`,
    '',
    '## Expected outcome',
    '',
    check.expected_outcome,
    '',
    '## How we will know',
    '',
    check.measure,
    '',
  ];
  if (check.concerns) {
    lines.push('## Whose experience might prove this wrong', '', check.concerns, '');
  }
  if (!check.reviewed_at) {
    lines.push('## Result', '', 'Not reviewed yet.', '');
  } else if (reviews.length === 0) {
    lines.push(
      '## Result',
      '',
      `${check.latest_result ? RESULT_LABELS[check.latest_result] : 'Reviewed'} (${formatDay(check.reviewed_at)}). The written review is kept to pod leaders.`,
      '',
    );
  }
  reviews.forEach((review) => {
    lines.push(
      `## ${review.corrects_id ? 'Correction' : 'Review'}, ${formatDay(review.created_at)}: ${RESULT_LABELS[review.result]}`,
      '',
      review.what_happened,
      '',
    );
    if (review.still_open) lines.push('**Still open:**', '', review.still_open, '');
    if (review.next_step) lines.push('**Next time:**', '', review.next_step, '');
  });
  return lines.join('\n');
}
