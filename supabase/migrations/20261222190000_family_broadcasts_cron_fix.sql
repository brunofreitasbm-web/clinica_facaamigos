-- supabase/migrations/20261222190000_family_broadcasts_cron_fix.sql
-- Os disparos do mural de 21/12 e 22/12/2026 falharam ("invalid URL ... Bad scheme"):
-- 20261218150000 montava a URL com app.settings.app_url, que não existe neste
-- projeto (ver 20260921040000). Agora: URL literal e segredo do Vault, como os
-- demais jobs. Mesmo horário: dias úteis às 13h UTC (10h de Belém).
do $$
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron indisponível — agende /api/mural-familia/publicar manualmente.';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'publish_family_broadcasts';
  perform cron.schedule(
    'publish_family_broadcasts',
    '0 13 * * 1-5',
    $cmd$
      select net.http_post(
        url := 'https://sistema.institutofacaamigos.com.br/api/mural-familia/publicar',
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
end;
$$;

-- Autor "Equipe FaçaAmigos" que ficou pela metade em 19/12: o usuário foi criado,
-- mas o perfil ficou como terapeuta ativo e a clínica sem autor. Sem autor, os
-- publicadores pulam a clínica. Sem efeito onde não há essa sobra.
update profiles p
set role = 'faturamento', full_name = 'Equipe FaçaAmigos', active = false
from clinics c
where c.family_broadcast_author_id is null
  and p.clinic_id = c.id
  and p.email = 'mural-' || c.id || '@equipe.invalid';

update clinics c
set family_broadcast_author_id = p.id
from profiles p
where c.family_broadcast_author_id is null
  and p.clinic_id = c.id
  and p.email = 'mural-' || c.id || '@equipe.invalid';
