-- Cron do follow-up do lead do atendimento particular: a cada 30 min chama
-- /api/twilio/particular-followup/tick (lib/particular-followup.ts).
--
-- Mesmo padrão de 20261029140000_evaluation_offers_cron.sql: URL literal e o
-- segredo lido do Vault (`cron_secret`). Aplicar DEPOIS do deploy da rota —
-- antes disso o job só recebe 404, sem efeito. Para pausar sem desfazer o
-- cron, defina PARTICULAR_FOLLOWUP_DISABLED=1 na Vercel.

do $$
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron indisponível — agende /api/twilio/particular-followup/tick manualmente.';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'particular_followup_tick';
  perform cron.schedule(
    'particular_followup_tick',
    '10,40 * * * *',
    $cmd$
      select net.http_post(
        url := 'https://sistema.institutofacaamigos.com.br/api/twilio/particular-followup/tick',
        headers := jsonb_build_object(
          'content-type', 'application/json',
          'x-cron-secret', coalesce(
            (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'),
            ''
          )
        ),
        body := '{}'::jsonb
      );
    $cmd$
  );
exception when others then
  raise notice 'não foi possível agendar particular_followup_tick: %', sqlerrm;
end;
$$;
