-- Second Look: wake the free Render server while people are likely to play.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
-- Every 10 minutes from 07:30 to 01:20 India time (02:00 to 19:50 UTC), so the free Render server is awake
-- when people play, without using up the free hours shared with the workspace's other services.
select cron.schedule('keep-game-server-awake', '*/10 2-19 * * *',
  $$ select net.http_get(url := 'https://second-look-server-dyn1.onrender.com/api/health', timeout_milliseconds := 60000) $$);
-- Keep the job history short.
select cron.schedule('trim-cron-history', '15 20 * * 0',
  $$ delete from cron.job_run_details where end_time < now() - interval '14 days' $$);
