-- Heads-up notifications, step 4 of 4 (see README). Runs the heads-up
-- function every 15 minutes. Before running, replace YOUR_SECRET_KEY with the
-- secret key named "default" (Project Settings > API Keys > Secret keys,
-- starts with sb_secret_). It is stored encrypted in Supabase Vault, never in
-- this repo.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://oyefbrvdnfifxlqyyeju.supabase.co', 'project_url');
select vault.create_secret('YOUR_SECRET_KEY', 'secret_key');

select cron.schedule('heads-up', '*/15 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/heads-up',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'secret_key')),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
$$);

-- To stop it later: select cron.unschedule('heads-up');
