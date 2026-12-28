'use client';

import type React from 'react';
import { type OutcomeDraft, utcDate } from './outcomes';

interface ExpectedOutcomeFieldsProps {
  value: OutcomeDraft;
  onChange: (next: OutcomeDraft) => void;
  /** Offered only when a pod has leaders to keep the written review to. */
  allowPrivate: boolean;
  error?: string | null;
}

const INPUT =
  'w-full px-4 py-3 border border-gray-300 rounded-lg bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#2F5D50]';

/** The optional "Expected outcome" section of the proposal and bounty forms. */
export const ExpectedOutcomeFields: React.FC<ExpectedOutcomeFieldsProps> = ({
  value,
  onChange,
  allowPrivate,
  error,
}) => {
  const set = (patch: Partial<OutcomeDraft>) => onChange({ ...value, ...patch });

  return (
    <fieldset className="p-4 rounded-lg border border-[#B8D9CA] bg-[#E8F1EE] space-y-4">
      <legend className="px-2 text-sm font-semibold text-[#1F453A]">
        Expected outcome (optional)
      </legend>
      <p className="text-xs text-[#5F5A54]">
        Say what should change if this goes ahead. On the review date you will be
        asked to post what really happened next to it. This can&apos;t be edited later.
      </p>

      <label className="block text-sm font-medium text-gray-700">
        What do you expect to happen?
        <textarea
          className={`${INPUT} mt-1`}
          rows={2}
          maxLength={4000}
          value={value.expected}
          onChange={(e) => set({ expected: e.target.value })}
          placeholder="More registered members can make the weekday meeting"
        />
      </label>

      <label className="block text-sm font-medium text-gray-700">
        How will you know?
        <textarea
          className={`${INPUT} mt-1`}
          rows={2}
          maxLength={2000}
          value={value.measure}
          onChange={(e) => set({ measure: e.target.value })}
          placeholder="At least 8 of 12 registered members check in (last time: 6 of 12)"
        />
      </label>

      <label className="block text-sm font-medium text-gray-700">
        Whose experience might prove this wrong? (optional)
        <textarea
          className={`${INPUT} mt-1`}
          rows={2}
          maxLength={2000}
          value={value.concerns}
          onChange={(e) => set({ concerns: e.target.value })}
          placeholder="Members who rely on the bus home. Leave names out unless they agreed."
        />
      </label>

      <label className="block text-sm font-medium text-gray-700">
        Review date
        <input
          type="date"
          className={`${INPUT} mt-1`}
          min={utcDate(new Date(), 1)}
          value={value.reviewOn}
          onChange={(e) => set({ reviewOn: e.target.value })}
        />
      </label>

      {allowPrivate && (
        <label className="flex items-start gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            className="mt-1"
            checked={value.detailsPrivate}
            onChange={(e) => set({ detailsPrivate: e.target.checked })}
          />
          <span>
            Keep the written review to pod leaders
            <span className="block text-xs text-[#5F5A54]">
              For results that involve personal details. Members still see the
              expected outcome and whether it was met.
            </span>
          </span>
        </label>
      )}

      {error && <p className="text-xs text-[#8B3A3A]">{error}.</p>}
    </fieldset>
  );
};
