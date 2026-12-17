-- Sensemaker question log.
--
-- Sensemaker is a public AI (the app's /sensemaker-ai page and the widget on spiritdao.org).
-- The route has always tried to log every exchange, but the table was never created in
-- production, so nothing was recorded. When usage spiked on 2026-12-16 there was no way to see
-- what was being asked or by whom. This creates the table.
--
-- Replaces create_sensemaker_conversations.sql, which was never applied and had three problems:
--   * a SELECT policy that let any caller read every anonymous conversation,
--   * an INSERT policy open to anyone (the route writes with the service role; nobody else should),
--   * session_id as UUID, while the website widget sends ids like 'web-k3j2…' (every insert failed).
--
-- Access: service role only. anon and authenticated get no grants and no policies, so the
-- questions people type are never readable from the browser. Read them with SQL (service role).
--
-- Abuse signals without storing raw IPs: ip_hash is an HMAC of the client IP with a server
-- secret (same IP -> same hash, not reversible), plus the calling site and a truncated user agent.
--
-- Applied to production: 2026-12-17.

create table if not exists public.sensemaker_conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_date date generated always as ((created_at at time zone 'UTC')::date) stored,

  -- Who (optional: most Sensemaker users are anonymous)
  user_id uuid references auth.users(id) on delete set null,
  user_address text,

  -- What
  role text not null check (role in ('user', 'assistant')),
  content text not null,

  -- How it was answered
  query_type text check (query_type in ('spiritdao', 'temporal-naturalism')),
  model text,
  context_count integer,
  response_time_ms integer,
  relevance_score numeric(4,3),

  -- Conversation grouping (client-generated; the app sends a UUID, the website 'web-…')
  session_id text,
  conversation_history jsonb,

  -- Where it came from (for spotting abuse)
  source text,        -- 'app', 'website', another allowed origin, or 'direct' (no Origin header)
  ip_hash text,       -- HMAC-SHA256 of the client IP, first 16 hex chars
  user_agent text,    -- first 200 chars

  -- Quality tracking (not wired up yet)
  user_feedback text check (user_feedback in ('helpful', 'not_helpful', 'report')),
  feedback_note text
);

create index if not exists idx_sensemaker_conversations_created_at
  on public.sensemaker_conversations (created_at desc);
create index if not exists idx_sensemaker_conversations_ip_hash
  on public.sensemaker_conversations (ip_hash, created_at desc) where ip_hash is not null;
create index if not exists idx_sensemaker_conversations_session_id
  on public.sensemaker_conversations (session_id) where session_id is not null;
create index if not exists idx_sensemaker_conversations_user_id
  on public.sensemaker_conversations (user_id) where user_id is not null;

alter table public.sensemaker_conversations enable row level security;
revoke all on public.sensemaker_conversations from anon, authenticated;

comment on table public.sensemaker_conversations is
  'Every Sensemaker exchange (one user row + one assistant row), written by /api/sensemaker/chat with the service role. Not readable by anon or members.';
comment on column public.sensemaker_conversations.ip_hash is
  'HMAC-SHA256(client IP, SENSEMAKER_LOG_SALT or the service role key), first 16 hex chars. Groups requests by caller without storing the IP.';
comment on column public.sensemaker_conversations.source is
  'Calling site: app, website, another allowed origin, or direct (no Origin header, i.e. a script).';
