-- Optional extra lock (recommended). Run once in Supabase:
-- SQL Editor > New query > paste > Run, AFTER both accounts exist
-- (Authentication > Users).
--
-- Without this, every signed-in account can read and change all entries, and
-- the only thing keeping strangers out is "Allow new users to sign up" being
-- off. With this, entries are open only to the accounts listed in
-- private.members, so even if sign-ups were ever turned on by mistake, a new
-- account would see nothing.

create schema if not exists private;          -- not exposed by the API
create table if not exists private.members (
  user_id uuid primary key references auth.users (id) on delete cascade
);
revoke all on schema private from anon, public;
grant usage on schema private to authenticated;
revoke all on private.members from anon, authenticated, public;
grant select on private.members to authenticated; -- needed by the rules below

-- Everyone who has an account right now becomes a member. Check the list
-- first: Authentication > Users should show only your two accounts.
insert into private.members (user_id)
  select id from auth.users
  on conflict do nothing;
-- To add someone later: insert into private.members values ('<their user id>');

drop policy if exists "signed in can read"   on public.entries;
drop policy if exists "signed in can insert" on public.entries;
drop policy if exists "signed in can update" on public.entries;
drop policy if exists "signed in can delete" on public.entries;
drop policy if exists "members can read"     on public.entries;
drop policy if exists "members can insert"   on public.entries;
drop policy if exists "members can update"   on public.entries;
drop policy if exists "members can delete"   on public.entries;

create policy "members can read" on public.entries for select to authenticated
  using ((select auth.uid()) in (select user_id from private.members));
create policy "members can insert" on public.entries for insert to authenticated
  with check ((select auth.uid()) in (select user_id from private.members));
create policy "members can update" on public.entries for update to authenticated
  using ((select auth.uid()) in (select user_id from private.members))
  with check ((select auth.uid()) in (select user_id from private.members));
create policy "members can delete" on public.entries for delete to authenticated
  using ((select auth.uid()) in (select user_id from private.members));

-- Signed-in users only need these four; Supabase also hands out TRUNCATE,
-- REFERENCES and TRIGGER by default, which the app never uses.
revoke truncate, references, trigger on public.entries   from authenticated;
revoke truncate, references, trigger on public.push_subs from authenticated;
