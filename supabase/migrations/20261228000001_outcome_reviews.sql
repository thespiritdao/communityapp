-- Outcome reviews: what a decision was expected to achieve, and what happened.
--
-- Before: a proposal's record stops at the vote, and a bounty's at payment.
-- Nothing kept what the group expected, who would check, or what they found.
--
-- After, two new tables:
--   outcome_checks    one per proposal or bounty, written by its creator before
--                     the decision: the expected outcome, how it will be judged,
--                     whose experience might prove it wrong, and a review date.
--   outcome_reviews   the result, posted later by the creator or a pod leader.
--                     A correction is a new row that points at the one it
--                     corrects, so each record is a single unbroken chain.
--
-- Members can add rows but never edit or delete them, so a prediction can't be
-- rewritten once the result is known.
--
-- Who can read: members of the pod; every signed-in member for a DAO-wide
-- proposal or a bounty open to any member. If details_private is set, the
-- expectation and the verdict stay visible to them, and the written review is
-- readable only by the creator and the pod's leaders.
--
-- Adds only; no existing table, policy or row is changed. Idempotent.
-- Not applied yet. Apply before (or with) the app version that uses it.

begin;

create table if not exists public.outcome_checks (
  id uuid primary key default gen_random_uuid(),

  -- Exactly one subject.
  pod_proposal_id uuid unique references public.pod_level_proposals(id) on delete cascade,
  proposal_metadata_id uuid unique references public.proposal_metadata(id) on delete cascade,
  bounty_id uuid unique references public.bounties(id) on delete cascade,

  -- Written by the creator.
  expected_outcome text not null check (char_length(btrim(expected_outcome)) between 1 and 4000),
  measure text not null check (char_length(btrim(measure)) between 1 and 2000),
  concerns text check (char_length(concerns) <= 2000),
  review_on date not null,
  details_private boolean not null default false,

  -- Set by the database (outcome_checks_stamp / outcome_reviews_stamp / cron).
  title text not null,
  pod_id uuid references public.pods(id) on delete cascade,
  app_wide boolean not null default false,
  created_by text not null,
  created_at timestamptz not null default now(),
  reminded_at timestamptz,
  reviewed_at timestamptz,
  latest_result text check (latest_result in ('met', 'partly', 'not_met', 'unclear')),

  constraint outcome_checks_one_subject
    check (num_nonnulls(pod_proposal_id, proposal_metadata_id, bounty_id) = 1)
);

create index if not exists idx_outcome_checks_pod
  on public.outcome_checks (pod_id, reviewed_at desc);
create index if not exists idx_outcome_checks_due
  on public.outcome_checks (review_on) where reviewed_at is null and reminded_at is null;

create table if not exists public.outcome_reviews (
  id uuid primary key default gen_random_uuid(),
  check_id uuid not null references public.outcome_checks(id) on delete cascade,
  corrects_id uuid unique,
  result text not null check (result in ('met', 'partly', 'not_met', 'unclear')),
  what_happened text not null check (char_length(btrim(what_happened)) between 1 and 8000),
  still_open text check (char_length(still_open) <= 4000),
  next_step text check (char_length(next_step) <= 4000),
  author text not null,
  created_at timestamptz not null default now(),

  unique (check_id, id),
  -- A correction can only point at a review of the same decision.
  constraint outcome_reviews_corrects_fkey
    foreign key (check_id, corrects_id) references public.outcome_reviews (check_id, id) on delete cascade,
  constraint outcome_reviews_not_itself check (corrects_id is distinct from id)
);

-- One first review per decision; everything after it must correct an earlier one.
create unique index if not exists idx_outcome_reviews_first
  on public.outcome_reviews (check_id) where corrects_id is null;

-- ── Stamping ────────────────────────────────────────────────────────────
-- Title, pod, audience and creator come from the proposal or bounty itself,
-- never from the caller.
create or replace function public.outcome_checks_stamp()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_open boolean;
  v_token text;
begin
  if new.pod_proposal_id is not null then
    select p.title, p.pod_id, false, p.created_by,
           p.status in ('draft', 'proposed', 'active')
             and (p.voting_deadline is null or p.voting_deadline > now())
      into new.title, new.pod_id, new.app_wide, new.created_by, v_open
      from public.pod_level_proposals p where p.id = new.pod_proposal_id;
  elsif new.proposal_metadata_id is not null then
    -- The close of an on-chain vote is not stored in the database, so the
    -- window for adding an expectation is three days from submission.
    select m.title, m.token_id, m.proposer_address, m.created_at > now() - interval '3 days'
      into new.title, v_token, new.created_by, v_open
      from public.proposal_metadata m where m.id = new.proposal_metadata_id;
    new.app_wide := coalesce(v_token, 'dao-wide') = 'dao-wide';
    new.pod_id := case
      when v_token ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then v_token::uuid
    end;
  else
    select b.title, b.pod_id, coalesce(b.restriction_level = 'public', false), b.creator_address,
           b.status in ('draft', 'open')
      into new.title, new.pod_id, new.app_wide, new.created_by, v_open
      from public.bounties b where b.id = new.bounty_id;
  end if;

  if new.created_by is null then
    raise exception 'Proposal or bounty not found' using errcode = '23503';
  end if;
  if v_open is not true then
    raise exception 'The expected outcome has to be recorded before the decision is made'
      using errcode = '42501';
  end if;
  if new.review_on <= current_date then
    raise exception 'The review date has to be after today' using errcode = '22023';
  end if;

  new.created_by := lower(new.created_by);
  new.details_private := coalesce(new.details_private, false) and new.pod_id is not null;
  new.created_at := now();
  new.reminded_at := null;
  new.reviewed_at := null;
  new.latest_result := null;
  return new;
end;
$$;
revoke all on function public.outcome_checks_stamp() from public, anon, authenticated;

drop trigger if exists trg_outcome_checks_stamp on public.outcome_checks;
create trigger trg_outcome_checks_stamp
  before insert on public.outcome_checks
  for each row execute function public.outcome_checks_stamp();

-- Keeps the verdict on the parent row, where members can read it even when
-- the written review is private.
create or replace function public.outcome_reviews_stamp()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.author := lower(new.author);
  new.created_at := now();
  update public.outcome_checks
     set latest_result = new.result, reviewed_at = new.created_at
   where id = new.check_id;
  return new;
end;
$$;
revoke all on function public.outcome_reviews_stamp() from public, anon, authenticated;

drop trigger if exists trg_outcome_reviews_stamp on public.outcome_reviews;
create trigger trg_outcome_reviews_stamp
  before insert on public.outcome_reviews
  for each row execute function public.outcome_reviews_stamp();

-- ── Who can post a review ───────────────────────────────────────────────
-- The creator or a leader of the pod, once the decision went ahead: an approved
-- pod proposal, or a bounty someone was assigned to. For on-chain proposals the
-- outcome of the vote is not in the database, so that part is left to them.
create or replace function public.can_review_outcome(p_check_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.outcome_checks c
    left join public.pod_level_proposals p on p.id = c.pod_proposal_id
    left join public.bounties b on b.id = c.bounty_id
    where c.id = p_check_id
      and (public.is_my_wallet(c.created_by)
           or (c.pod_id is not null and public.is_pod_leader_current_user(c.pod_id)))
      and case
            when c.pod_proposal_id is not null then p.status in ('approved', 'executed')
            when c.bounty_id is not null then b.status not in ('draft', 'open', 'cancelled')
            else true
          end
  );
$$;
revoke all on function public.can_review_outcome(uuid) from public, anon, authenticated;
grant execute on function public.can_review_outcome(uuid) to authenticated, service_role;

-- ── Access ──────────────────────────────────────────────────────────────
alter table public.outcome_checks enable row level security;
alter table public.outcome_reviews enable row level security;

-- Read and add only: no update or delete for members.
revoke all on public.outcome_checks from public, anon, authenticated;
revoke all on public.outcome_reviews from public, anon, authenticated;
grant select, insert on public.outcome_checks to authenticated;
grant select, insert on public.outcome_reviews to authenticated;
grant all on public.outcome_checks to service_role;
grant all on public.outcome_reviews to service_role;

drop policy if exists "Members read outcome checks" on public.outcome_checks;
create policy "Members read outcome checks" on public.outcome_checks
  for select to authenticated
  using (
    app_wide
    or public.is_my_wallet(created_by)
    or (pod_id is not null
        and (public.is_pod_member_current_user(pod_id) or public.is_pod_leader_current_user(pod_id)))
  );

drop policy if exists "Creators record the expected outcome" on public.outcome_checks;
create policy "Creators record the expected outcome" on public.outcome_checks
  for insert to authenticated
  with check (public.is_my_wallet(created_by));

-- The subquery runs under the outcome_checks policy above, so a reader must
-- first be allowed to see the check itself.
drop policy if exists "Members read outcome reviews" on public.outcome_reviews;
create policy "Members read outcome reviews" on public.outcome_reviews
  for select to authenticated
  using (
    exists (
      select 1 from public.outcome_checks c
      where c.id = check_id
        and (not c.details_private
             or public.is_my_wallet(c.created_by)
             or public.is_pod_leader_current_user(c.pod_id))
    )
  );

drop policy if exists "Creators and leaders post outcome reviews" on public.outcome_reviews;
create policy "Creators and leaders post outcome reviews" on public.outcome_reviews
  for insert to authenticated
  with check (public.is_my_wallet(author) and public.can_review_outcome(check_id));

commit;
