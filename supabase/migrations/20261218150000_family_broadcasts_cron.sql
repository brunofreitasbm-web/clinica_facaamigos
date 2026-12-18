-- supabase/migrations/20261218150000_family_broadcasts_cron.sql
-- Publica as campanhas vencidas do mural da família e envia o e-mail de aviso:
-- dias úteis às 10h de Belém (13h UTC, sem horário de verão). Chama a rota
-- /api/mural-familia/publicar, que roda publish_due_family_broadcasts() e o
-- envio pelo Brevo. Mesmo padrão fail-soft de 20260913250000: requer
--   alter database postgres set app.settings.app_url = 'https://<dominio>';
--   alter database postgres set app.settings.cron_secret = '<mesmo valor de CRON_SECRET>';
-- já configurados para os outros jobs deste projeto.
do $$
begin
  create extension if not exists pg_cron;
  create extension if not exists pg_net;
  perform cron.schedule(
    'publish_family_broadcasts',
    '0 13 * * 1-5',
    $job$
      select net.http_post(
        url := coalesce(current_setting('app.settings.app_url', true), '') || '/api/mural-familia/publicar',
        headers := jsonb_build_object(
          'content-type', 'application/json',
          'x-cron-secret', coalesce(current_setting('app.settings.cron_secret', true), '')
        ),
        body := '{}'::jsonb
      );
    $job$
  );
exception when others then
  raise notice 'pg_cron/pg_net indisponível neste ambiente — dispare /api/mural-familia/publicar externamente. %', sqlerrm;
end;
$$;
