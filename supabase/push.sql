-- Heads-up notifications, step 1 of 4 (see README). Run once in Supabase:
-- SQL Editor > New query > paste > Run.
-- One row per phone that turned notifications on. The app stores the phone's
-- push address and its next few alerts (date + text); the heads-up function
-- sends each alert on its day. No ratings are stored here.

create table if not exists public.push_subs (
  endpoint   text primary key,
  sub        jsonb not null,
  alerts     jsonb not null default '[]',
  sent       jsonb not null default '[]',
  tz         text,
  user_id    uuid not null default auth.uid(),
  updated_at timestamptz not null default now()
);

alter table public.push_subs enable row level security;

-- Each signed-in account sees and changes only its own phones.
drop policy if exists "own phones" on public.push_subs;
create policy "own phones" on public.push_subs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.push_subs to authenticated;
-- The heads-up function reads and updates this table with the secret key.
grant select, insert, update, delete on public.push_subs to service_role;
revoke all on public.push_subs from anon;
