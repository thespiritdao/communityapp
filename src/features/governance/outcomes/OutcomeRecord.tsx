'use client';

import type React from 'react';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useUserWallet } from '@/hooks/useUserWallet';
import { UserProfileDisplay } from '@/components/UserProfileDisplay';
import { ExpectedOutcomeFields } from './ExpectedOutcomeFields';
import {
  type OutcomeSubject,
  addExpectedOutcome,
  addOutcomeReview,
  canReviewOutcome,
  getOutcomeCheck,
  getOutcomeReviews,
} from './outcomeService';
import {
  type OutcomeCheck,
  type OutcomeResult,
  type OutcomeReview,
  RESULT_LABELS,
  draftError,
  emptyDraft,
  formatDay,
  isDraftStarted,
  outcomeRecordMarkdown,
  outcomeStage,
} from './outcomes';

const BUTTON =
  'px-4 py-2 rounded-lg text-sm font-medium bg-[#2F5D50] hover:bg-[#1F453A] text-white disabled:opacity-50 disabled:cursor-not-allowed';
const INPUT =
  'w-full mt-1 px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#2F5D50]';

const RESULT_COLORS: Record<OutcomeResult, string> = {
  met: 'bg-[#D1E6DC] text-[#1F453A]',
  partly: 'bg-[#FAF4EC] text-[#8F6B2F]',
  not_met: 'bg-[#F5E6E6] text-[#5C1F1F]',
  unclear: 'bg-[#EDEAF0] text-[#574C66]',
};

export const ResultBadge: React.FC<{ result: OutcomeResult }> = ({ result }) => (
  <span
    className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${RESULT_COLORS[result]}`}
  >
    {RESULT_LABELS[result]}
  </span>
);

interface OutcomeRecordProps {
  target: OutcomeSubject | { checkId: string };
  /** Wallet that created the proposal or bounty; only they can add a missing expectation. */
  creator?: string;
  /** True while the decision is still open, so an expectation can still be added. */
  canStillAdd?: boolean;
  /** The decision belongs to a pod, so the written review can be kept to its leaders. */
  allowPrivate?: boolean;
  /** Show the record without the review and add forms. */
  readOnly?: boolean;
}

/**
 * What a decision was expected to achieve and what happened, with corrections
 * kept beside the review they correct. Renders nothing when there is no record
 * and the viewer can't add one.
 */
export const OutcomeRecord: React.FC<OutcomeRecordProps> = ({
  target,
  creator,
  canStillAdd = false,
  allowPrivate = false,
  readOnly = false,
}) => {
  const address = useUserWallet();
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);

  const checkQuery = useQuery({
    queryKey: ['outcome-check', target, address],
    queryFn: () => getOutcomeCheck(target),
    enabled: !!address,
  });
  const check = checkQuery.data;

  const reviewsQuery = useQuery({
    queryKey: ['outcome-reviews', check?.id, address],
    queryFn: () => getOutcomeReviews(check!.id),
    enabled: !!check?.reviewed_at,
  });
  const permission = useQuery({
    queryKey: ['outcome-can-review', check?.id, address],
    queryFn: () => canReviewOutcome(check!.id),
    enabled: !!check && !readOnly,
  });

  const refresh = async () => {
    setFormOpen(false);
    await Promise.all(
      ['outcome-check', 'outcome-reviews', 'outcome-can-review', 'outcome-checks', 'past-outcomes'].map(
        (key) => queryClient.invalidateQueries({ queryKey: [key] }),
      ),
    );
  };

  if (!checkQuery.isSuccess) return null;

  if (!check) {
    const isCreator = !!address && creator?.toLowerCase() === address.toLowerCase();
    if (readOnly || !canStillAdd || !isCreator || 'checkId' in target) return null;
    return formOpen ? (
      <AddExpectedOutcome
        subject={target}
        allowPrivate={allowPrivate}
        onSaved={refresh}
        onCancel={() => setFormOpen(false)}
      />
    ) : (
      <button type="button" className={BUTTON} onClick={() => setFormOpen(true)}>
        Add the expected outcome
      </button>
    );
  }

  const reviews = reviewsQuery.data ?? [];
  const stage = outcomeStage(check);
  const reviewsReady = !check.reviewed_at || reviewsQuery.isSuccess;

  return (
    <section className="p-4 rounded-lg border border-[#B8D9CA] bg-[#F7FAF8] space-y-4 text-sm text-gray-700">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-lg font-semibold text-[#1F453A]">Expected outcome</h3>
        {check.latest_result && <ResultBadge result={check.latest_result} />}
      </div>

      <Entry label="What was expected" text={check.expected_outcome} />
      <Entry label="How we will know" text={check.measure} />
      {check.concerns && (
        <Entry label="Whose experience might prove this wrong" text={check.concerns} />
      )}
      <p className="text-xs text-[#5F5A54]">
        Recorded {formatDay(check.created_at)}. Review date: {formatDay(check.review_on)}.
        {!check.reviewed_at && stage === 'stopped' && ' This did not go ahead, so there is nothing to review.'}
      </p>

      {reviews.map((review) => (
        <ReviewEntry
          key={review.id}
          review={review}
          corrected={reviews.some((r) => r.corrects_id === review.id)}
        />
      ))}
      {check.reviewed_at && reviewsQuery.isError && (
        <p className="text-xs text-[#8B3A3A]">The review could not be loaded. Try again shortly.</p>
      )}
      {check.reviewed_at && reviewsQuery.isSuccess && reviews.length === 0 && (
        <p className="text-xs text-[#5F5A54]">
          Reviewed {formatDay(check.reviewed_at)}. The written review is kept to pod leaders.
        </p>
      )}

      {formOpen && address ? (
        <ReviewForm
          check={check}
          previous={reviews[reviews.length - 1] ?? null}
          author={address}
          onSaved={refresh}
          onCancel={() => setFormOpen(false)}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {!readOnly && permission.data && reviewsReady && (
            <button type="button" className={BUTTON} onClick={() => setFormOpen(true)}>
              {check.reviewed_at ? 'Add a correction' : 'Post what happened'}
            </button>
          )}
          {reviewsReady && (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-sm text-[#2F5D50] hover:underline"
              onClick={() => downloadRecord(check, reviews)}
            >
              <Download className="h-4 w-4" /> Download this record
            </button>
          )}
        </div>
      )}
    </section>
  );
};

const Entry: React.FC<{ label: string; text: string }> = ({ label, text }) => (
  <div>
    <div className="font-medium text-[#1F453A]">{label}</div>
    <p className="whitespace-pre-wrap break-words">{text}</p>
  </div>
);

const ReviewEntry: React.FC<{ review: OutcomeReview; corrected: boolean }> = ({
  review,
  corrected,
}) => (
  <div className="p-3 rounded-lg border border-[#D1C4A9] bg-white space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-semibold text-[#1F453A]">
        {review.corrects_id ? 'Correction' : 'What happened'}
      </span>
      <ResultBadge result={review.result} />
      <span className="text-xs text-[#5F5A54]">{formatDay(review.created_at)}</span>
      {corrected && <span className="text-xs text-[#8F6B2F]">Corrected below</span>}
    </div>
    <p className="whitespace-pre-wrap break-words">{review.what_happened}</p>
    {review.still_open && <Entry label="Still open" text={review.still_open} />}
    {review.next_step && <Entry label="Next time" text={review.next_step} />}
    <UserProfileDisplay walletAddress={review.author} size="sm" />
  </div>
);

function downloadRecord(check: OutcomeCheck, reviews: OutcomeReview[]) {
  const url = URL.createObjectURL(
    new Blob([outcomeRecordMarkdown(check, reviews)], { type: 'text/markdown' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `outcome-${check.id}.md`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const errorText = (error: unknown) =>
  (error as { message?: string } | null)?.message || 'Something went wrong. Please try again.';

const AddExpectedOutcome: React.FC<{
  subject: OutcomeSubject;
  allowPrivate: boolean;
  onSaved: () => Promise<void>;
  onCancel: () => void;
}> = ({ subject, allowPrivate, onSaved, onCancel }) => {
  const [draft, setDraft] = useState(() => emptyDraft());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const problem = draftError(draft);

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await addExpectedOutcome(subject, draft);
      await onSaved();
    } catch (error) {
      setSaveError(errorText(error));
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <ExpectedOutcomeFields
        value={draft}
        onChange={setDraft}
        allowPrivate={allowPrivate}
        error={problem ?? saveError}
      />
      <FormButtons
        label="Save expected outcome"
        disabled={saving || !isDraftStarted(draft) || !!problem}
        onSave={save}
        onCancel={onCancel}
      />
    </div>
  );
};

const ReviewForm: React.FC<{
  check: OutcomeCheck;
  previous: OutcomeReview | null;
  author: string;
  onSaved: () => Promise<void>;
  onCancel: () => void;
}> = ({ check, previous, author, onSaved, onCancel }) => {
  const [result, setResult] = useState<OutcomeResult | ''>('');
  const [whatHappened, setWhatHappened] = useState('');
  const [stillOpen, setStillOpen] = useState('');
  const [nextStep, setNextStep] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const save = async () => {
    if (!result) return;
    setSaving(true);
    setSaveError(null);
    try {
      await addOutcomeReview({
        checkId: check.id,
        correctsId: previous?.id ?? null,
        author,
        result,
        whatHappened,
        stillOpen,
        nextStep,
      });
      await onSaved();
    } catch (error) {
      setSaveError(errorText(error));
      setSaving(false);
    }
  };

  return (
    <div className="p-3 rounded-lg border border-[#D1C4A9] bg-white space-y-3">
      <p className="text-xs text-[#5F5A54]">
        {previous
          ? 'The earlier review stays visible above your correction. '
          : 'Reviews can be corrected later, but not edited or removed. '}
        {check.details_private
          ? 'Only pod leaders and the person who created this will read what you write; members see the result.'
          : check.app_wide
            ? 'Every signed-in member can read this.'
            : 'Everyone in the pod can read this.'}{' '}
        Leave out names and personal details unless the person agreed.
      </p>
      <label className="block font-medium">
        Did it turn out as expected?
        <select
          className={INPUT}
          value={result}
          onChange={(e) => setResult(e.target.value as OutcomeResult | '')}
        >
          <option value="">Choose one</option>
          {(Object.keys(RESULT_LABELS) as OutcomeResult[]).map((key) => (
            <option key={key} value={key}>
              {RESULT_LABELS[key]}
            </option>
          ))}
        </select>
      </label>
      <label className="block font-medium">
        {previous ? 'What needs correcting, and what is right?' : 'What happened?'}
        <textarea
          className={INPUT}
          rows={3}
          maxLength={8000}
          value={whatHappened}
          onChange={(e) => setWhatHappened(e.target.value)}
        />
      </label>
      <label className="block font-medium">
        What is still open? (optional)
        <textarea
          className={INPUT}
          rows={2}
          maxLength={4000}
          value={stillOpen}
          onChange={(e) => setStillOpen(e.target.value)}
          placeholder="What the result can't tell us, or who we did not hear from"
        />
      </label>
      <label className="block font-medium">
        What should we do differently next time? (optional)
        <textarea
          className={INPUT}
          rows={2}
          maxLength={4000}
          value={nextStep}
          onChange={(e) => setNextStep(e.target.value)}
        />
      </label>
      {saveError && <p className="text-xs text-[#8B3A3A]">{saveError}</p>}
      <FormButtons
        label={previous ? 'Post correction' : 'Post review'}
        disabled={saving || !result || !whatHappened.trim()}
        onSave={save}
        onCancel={onCancel}
      />
    </div>
  );
};

const FormButtons: React.FC<{
  label: string;
  disabled: boolean;
  onSave: () => void;
  onCancel: () => void;
}> = ({ label, disabled, onSave, onCancel }) => (
  <div className="flex gap-3">
    <button type="button" className={BUTTON} disabled={disabled} onClick={onSave}>
      {label}
    </button>
    <button type="button" className="text-sm text-[#2F5D50] hover:underline" onClick={onCancel}>
      Cancel
    </button>
  </div>
);
