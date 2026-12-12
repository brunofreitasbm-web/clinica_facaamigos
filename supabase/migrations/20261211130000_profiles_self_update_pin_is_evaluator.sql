-- Só o gestor (profiles_admin_update) pode ligar/desligar is_evaluator. Sem isto, qualquer
-- usuário se marcava como Avaliador pela política de auto-edição — e Avaliador agora marca
-- Devolutiva do paciente. Mesmo padrão de can_create_pts.
create or replace function public.current_profile_is_evaluator() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce(is_evaluator, false) from profiles where id = auth.uid();
$$;

alter policy profiles_self_update on public.profiles
  with check (
    id = (select auth.uid())
    and role = (select app_current_role())
    and clinic_id = (select current_clinic_id())
    and esdm_certified = (select current_esdm_certified())
    and active = (select current_profile_active())
    and can_create_pts = (select current_profile_can_pts())
    and is_evaluator = (select current_profile_is_evaluator())
  );
