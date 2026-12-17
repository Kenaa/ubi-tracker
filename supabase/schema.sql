-- Run this once in Supabase: SQL Editor > New query > paste > Run.

create table if not exists public.entries (
  day        date primary key,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.entries enable row level security;

-- Only a signed-in user can read or write. With sign-ups turned off,
-- the accounts you add by hand are the only users that can exist.
drop policy if exists "signed in can read"   on public.entries;
drop policy if exists "signed in can insert" on public.entries;
drop policy if exists "signed in can update" on public.entries;
drop policy if exists "signed in can delete" on public.entries;

create policy "signed in can read"   on public.entries for select to authenticated using (true);
create policy "signed in can insert" on public.entries for insert to authenticated with check (true);
create policy "signed in can update" on public.entries for update to authenticated using (true) with check (true);
create policy "signed in can delete" on public.entries for delete to authenticated using (true);

-- Signed-in users may use the table; nobody who is signed out gets anything.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.entries to authenticated;
revoke truncate, references, trigger on public.entries from authenticated;
revoke all on public.entries from anon;
