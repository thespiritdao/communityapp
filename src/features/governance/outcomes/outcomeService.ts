// Browser-side reads and writes for outcome reviews. Access is decided by the
// database policies; see supabase/migrations/20261228000001_outcome_reviews.sql.

import { supabase } from '@/utils/supabaseClient';
import {
  type OutcomeCheck,
  type OutcomeDraft,
  type OutcomeResult,
  type OutcomeReview,
  isDraftStarted,
} from './outcomes';

export type OutcomeSubject =
  | { podProposalId: string }
  | { proposalMetadataId: string }
  | { bountyId: string };

const CHECK_COLUMNS = '*, pods(name), pod_level_proposals(status), bounties(status)';

function subjectColumn(subject: OutcomeSubject): [string, string] {
  if ('podProposalId' in subject) return ['pod_proposal_id', subject.podProposalId];
  if ('proposalMetadataId' in subject) return ['proposal_metadata_id', subject.proposalMetadataId];
  return ['bounty_id', subject.bountyId];
}

export async function getOutcomeCheck(
  target: OutcomeSubject | { checkId: string },
): Promise<OutcomeCheck | null> {
  const [column, value] = 'checkId' in target ? ['id', target.checkId] : subjectColumn(target);
  const { data, error } = await supabase
    .from('outcome_checks')
    .select(CHECK_COLUMNS)
    .eq(column, value)
    .maybeSingle();
  if (error) throw error;
  return data as unknown as OutcomeCheck | null;
}

export async function listOutcomeChecks(): Promise<OutcomeCheck[]> {
  const { data, error } = await supabase
    .from('outcome_checks')
    .select(CHECK_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as unknown as OutcomeCheck[];
}

/** The latest reviewed decisions of a pod, or of the whole DAO for 'dao-wide'. */
export async function listPastOutcomes(scope: string): Promise<OutcomeCheck[]> {
  const query = supabase
    .from('outcome_checks')
    .select(CHECK_COLUMNS)
    .not('reviewed_at', 'is', null)
    .order('reviewed_at', { ascending: false })
    .limit(3);
  const { data, error } = await (scope === 'dao-wide'
    ? query.is('pod_id', null)
    : query.eq('pod_id', scope));
  if (error) throw error;
  return (data ?? []) as unknown as OutcomeCheck[];
}

/** Oldest first: the first review, then each correction after it. */
export async function getOutcomeReviews(checkId: string): Promise<OutcomeReview[]> {
  const { data, error } = await supabase
    .from('outcome_reviews')
    .select('*')
    .eq('check_id', checkId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as OutcomeReview[];
}

export async function canReviewOutcome(checkId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('can_review_outcome', { p_check_id: checkId });
  if (error) throw error;
  return data === true;
}

export async function addExpectedOutcome(
  subject: OutcomeSubject,
  draft: OutcomeDraft,
): Promise<void> {
  const [column, value] = subjectColumn(subject);
  // Title, pod and creator are filled in by the database from the subject.
  const { error } = await supabase.from('outcome_checks').insert({
    [column]: value,
    expected_outcome: draft.expected.trim(),
    measure: draft.measure.trim(),
    concerns: draft.concerns.trim() || null,
    review_on: draft.reviewOn,
    details_private: draft.detailsPrivate,
  });
  if (error) throw error;
}

/**
 * Save the outcome section of a form after its proposal or bounty was created.
 * Never throws: the decision itself already exists, and its creator can still
 * add the expected outcome from its page. Returns false when that is needed.
 */
export async function saveDraftAfterCreate(
  subject: OutcomeSubject,
  draft: OutcomeDraft,
): Promise<boolean> {
  if (!isDraftStarted(draft)) return true;
  try {
    await addExpectedOutcome(subject, draft);
    return true;
  } catch (error) {
    console.error('Failed to save the expected outcome:', error);
    return false;
  }
}

/** On-chain proposals are keyed by their proposal_metadata row, whose id is stable. */
export async function saveDraftForOnchainProposal(
  onchainProposalId: string,
  draft: OutcomeDraft,
): Promise<boolean> {
  if (!isDraftStarted(draft)) return true;
  const { data, error } = await supabase
    .from('proposal_metadata')
    .select('id')
    .eq('onchain_proposal_id', onchainProposalId)
    .maybeSingle();
  if (error || !data) {
    console.error('No proposal record to attach the expected outcome to:', error);
    return false;
  }
  return saveDraftAfterCreate({ proposalMetadataId: data.id }, draft);
}

export async function addOutcomeReview(args: {
  checkId: string;
  correctsId: string | null;
  author: string;
  result: OutcomeResult;
  whatHappened: string;
  stillOpen: string;
  nextStep: string;
}): Promise<void> {
  const { error } = await supabase.from('outcome_reviews').insert({
    check_id: args.checkId,
    corrects_id: args.correctsId,
    author: args.author,
    result: args.result,
    what_happened: args.whatHappened.trim(),
    still_open: args.stillOpen.trim() || null,
    next_step: args.nextStep.trim() || null,
  });
  if (error) throw error;
}
