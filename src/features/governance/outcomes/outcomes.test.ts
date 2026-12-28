import { describe, expect, it } from 'vitest';
import {
  type OutcomeCheck,
  type OutcomeReview,
  draftError,
  emptyDraft,
  groupOutcomes,
  isDraftStarted,
  outcomeRecordMarkdown,
  outcomeStage,
} from './outcomes';

const now = new Date('2026-12-28T23:30:00Z');

const check = (over: Partial<OutcomeCheck>): OutcomeCheck => ({
  id: 'c',
  pod_proposal_id: 'p',
  proposal_metadata_id: null,
  bounty_id: null,
  title: 'Move the weekday meeting later',
  pod_id: 'pod',
  app_wide: false,
  expected_outcome: 'More members can come',
  measure: 'At least 8 of 12 check in',
  concerns: null,
  review_on: '2026-12-28',
  details_private: false,
  created_by: '0xabc',
  created_at: '2026-12-01T00:00:00Z',
  reviewed_at: null,
  latest_result: null,
  pod_level_proposals: { status: 'approved' },
  ...over,
});

const review = (over: Partial<OutcomeReview>): OutcomeReview => ({
  id: 'r1',
  check_id: 'c',
  corrects_id: null,
  result: 'met',
  what_happened: '6 of 8 checked in',
  still_open: null,
  next_step: null,
  author: '0xabc',
  created_at: '2026-12-28T00:00:00Z',
  ...over,
});

describe('draftError', () => {
  it('lets the section stay empty', () => {
    expect(isDraftStarted(emptyDraft(now))).toBe(false);
    expect(draftError(emptyDraft(now), now)).toBeNull();
  });

  it('needs an expectation, a measure and a later date once started', () => {
    const draft = { ...emptyDraft(now), expected: 'More members' };
    expect(draftError(draft, now)).toMatch(/how you will know/);
    expect(draftError({ ...emptyDraft(now), concerns: 'Late finish' }, now)).toMatch(/expect to happen/);
    const full = { ...draft, measure: '8 of 12' };
    expect(draftError({ ...full, reviewOn: '2026-12-28' }, now)).toMatch(/after today/);
    expect(draftError({ ...full, reviewOn: '2026-12-29' }, now)).toBeNull();
  });
});

describe('outcomeStage', () => {
  it('follows the proposal or bounty', () => {
    const stage = (over: Partial<OutcomeCheck>) => outcomeStage(check(over));
    expect(stage({ pod_level_proposals: { status: 'proposed' } })).toBe('undecided');
    expect(stage({ pod_level_proposals: { status: 'approved' } })).toBe('ready');
    expect(stage({ pod_level_proposals: { status: 'rejected' } })).toBe('stopped');
    const bounty = (status: string) => stage({ pod_level_proposals: null, bounties: { status } });
    expect(bounty('open')).toBe('undecided');
    expect(bounty('assigned')).toBe('ready');
    expect(bounty('completed')).toBe('ready');
    expect(bounty('cancelled')).toBe('stopped');
    expect(stage({ pod_level_proposals: null, bounties: null })).toBe('ready');
  });
});

describe('groupOutcomes', () => {
  it('separates due, upcoming and reviewed, and drops stopped decisions', () => {
    const groups = groupOutcomes(
      [
        check({ id: 'due' }),
        check({ id: 'later', review_on: '2027-01-10' }),
        check({ id: 'still-voting', pod_level_proposals: { status: 'proposed' } }),
        check({ id: 'rejected', pod_level_proposals: { status: 'rejected' } }),
        check({ id: 'done', reviewed_at: '2026-12-20T00:00:00Z', latest_result: 'met' }),
      ],
      now,
    );
    expect(groups.due.map((c) => c.id)).toEqual(['due']);
    expect(groups.upcoming.map((c) => c.id)).toEqual(['still-voting', 'later']);
    expect(groups.reviewed.map((c) => c.id)).toEqual(['done']);
  });
});

describe('outcomeRecordMarkdown', () => {
  it('keeps the first review next to its correction', () => {
    const text = outcomeRecordMarkdown(
      check({ reviewed_at: '2026-12-29T00:00:00Z', latest_result: 'unclear' }),
      [
        review({}),
        review({ id: 'r2', corrects_id: 'r1', result: 'unclear', what_happened: 'Miscounted: 5 of 8' }),
      ],
    );
    expect(text).toContain('Review, December 28, 2026: Met');
    expect(text).toContain("Correction, December 28, 2026: Can't tell yet");
    expect(text.indexOf('6 of 8')).toBeLessThan(text.indexOf('Miscounted'));
  });

  it('says when the written review is private instead of hiding it silently', () => {
    const text = outcomeRecordMarkdown(
      check({ reviewed_at: '2026-12-28T00:00:00Z', latest_result: 'partly', details_private: true }),
      [],
    );
    expect(text).toContain('Partly met');
    expect(text).toContain('kept to pod leaders');
  });
});
