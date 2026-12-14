-- supabase/migrations/20261213120000_nps_espaco_equipe.sql
--
-- Pesquisa de satisfação com duas notas (1 a 5): uma sobre o ESPAÇO e outra sobre a EQUIPE,
-- respondida pelo WhatsApp (lib/nps-whatsapp-reply.ts) ou pelo portal da família.
--
-- - score_espaco / score_equipe: as duas notas. `score` continua existindo e passa a guardar a média
--   arredondada, para as métricas atuais de /gestor/nps não mudarem. Pesquisas antigas seguem só com `score`.
-- - comment_requested_at: marca quando o WhatsApp pediu o comentário opcional (vale por 30 min).
-- - submit_nps_response ganha p_score_equipe (opcional). Com ele, p_score é a nota do espaço.
--   Sem ele, o comportamento antigo (uma nota só) é idêntico.
--
-- Aditiva e idempotente. Aplicar em produção é uma ação separada, só com autorização do dono.

alter table nps_surveys
  add column if not exists score_espaco smallint check (score_espaco is null or score_espaco between 1 and 5),
  add column if not exists score_equipe smallint check (score_equipe is null or score_equipe between 1 and 5),
  add column if not exists comment_requested_at timestamptz;

-- Busca da pesquisa pendente por responsável (resposta pelo WhatsApp).
create index if not exists nps_surveys_guardian_pending_idx
  on nps_surveys (guardian_id, dispatched_at desc)
  where responded_at is null;

drop function if exists submit_nps_response(uuid, int, text);

create function submit_nps_response(
  p_survey_id uuid,
  p_score int,
  p_feedback text default null,
  p_score_equipe int default null
)
returns void
language plpgsql security definer set search_path = public as $$
declare
  survey nps_surveys%rowtype;
  min_score int;
  max_score int;
  is_detractor boolean;
  final_score int;
begin
  select * into survey from nps_surveys where id = p_survey_id for update;
  if not found then
    raise exception 'Pesquisa não encontrada.';
  end if;

  if not exists (
    select 1 from guardians g
    where g.id = survey.guardian_id and g.profile_id = auth.uid()
  ) then
    raise exception 'Sem permissão para responder esta pesquisa.';
  end if;

  if survey.responded_at is not null then
    raise exception 'Esta pesquisa já foi respondida.';
  end if;

  min_score := case when survey.trigger_type = 'mensal' then 0 else 1 end;
  max_score := case when survey.trigger_type = 'mensal' then 10 else 5 end;
  if p_score < min_score or p_score > max_score then
    raise exception 'Nota fora da faixa permitida.';
  end if;

  if p_score_equipe is not null then
    if survey.trigger_type = 'mensal' then
      raise exception 'Pesquisa mensal tem uma nota só.';
    end if;
    if p_score_equipe < 1 or p_score_equipe > 5 then
      raise exception 'Nota fora da faixa permitida.';
    end if;
    final_score := round((p_score + p_score_equipe) / 2.0);
    is_detractor := p_score <= 3 or p_score_equipe <= 3;
    update nps_surveys
    set score = final_score,
        score_espaco = p_score,
        score_equipe = p_score_equipe,
        feedback_text = nullif(trim(p_feedback), ''),
        responded_at = now(),
        alert_status = case when is_detractor then 'pending_contact' else survey.alert_status end
    where id = p_survey_id;
    return;
  end if;

  is_detractor := case when survey.trigger_type = 'mensal' then p_score <= 6 else p_score <= 3 end;

  update nps_surveys
  set score = p_score,
      feedback_text = nullif(trim(p_feedback), ''),
      responded_at = now(),
      alert_status = case when is_detractor then 'pending_contact' else survey.alert_status end
  where id = p_survey_id;
end;
$$;

revoke execute on function submit_nps_response(uuid, int, text, int) from public, anon;
grant execute on function submit_nps_response(uuid, int, text, int) to authenticated;
