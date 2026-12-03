-- Events: opt-in public listing and tags.
--
-- is_public  The organiser has chosen to list this event outside the app
--            (the website feed at /api/public/events). Default false: nothing
--            becomes public without someone ticking the box.
-- tags       Free-form topic labels, lowercased by the app. Used for filtering
--            and, later, for suggesting events to members.
--
-- The public feed is served by a server route using the service role and an
-- explicit column list. This migration grants nothing to anon.
--
-- Applied to production: 2026-12-03

alter table public.events
  add column if not exists is_public boolean not null default false,
  add column if not exists tags text[] not null default '{}';

create index if not exists events_public_upcoming_idx
  on public.events (event_date)
  where is_public and status = 'published';

-- Same view as before with the two new columns appended (a view's column list
-- can only grow at the end under CREATE OR REPLACE).
create or replace view public.events_with_stats with (security_invoker = 'true') as
 select e.id,
    e.title,
    e.description,
    e.event_date,
    e.event_end_date,
    e.location,
    e.max_attendees,
    e.price_amount,
    e.price_token,
    e.required_tokens,
    e.organizing_pod_id,
    e.fund_recipient_pod_id,
    e.fund_recipient_type,
    e.creator_address,
    e.registration_contract_address,
    e.completion_contract_address,
    e.status,
    e.qr_code_data,
    e.event_image_url,
    e.event_metadata,
    e.created_at,
    e.updated_at,
    coalesce(reg_stats.registration_count, 0::bigint) as registration_count,
    coalesce(reg_stats.checked_in_count, 0::bigint) as checked_in_count,
    coalesce(reg_stats.completed_count, 0::bigint) as completed_count,
    e.is_public,
    e.tags
   from public.events e
     left join ( select event_registrations.event_id,
            count(*) as registration_count,
            count(
                case
                    when event_registrations.registration_status = 'checked_in'::text then 1
                    else null::integer
                end) as checked_in_count,
            count(
                case
                    when event_registrations.registration_status = 'completed'::text then 1
                    else null::integer
                end) as completed_count
           from public.event_registrations
          where event_registrations.registration_status <> 'cancelled'::text
          group by event_registrations.event_id) reg_stats on e.id = reg_stats.event_id;
