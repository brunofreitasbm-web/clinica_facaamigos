-- Continuação de 20261211130000: is_rt e is_at_professional também só o gestor define.
-- Sem a trava, qualquer usuário se marcava RT/AT pela política de auto-edição.
create or replace function public.current_profile_is_rt() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce(is_rt, false) from profiles where id = auth.uid();
$$;

create or replace function public.current_profile_is_at_professional() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce(is_at_professional, false) from profiles where id = auth.uid();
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
    and is_rt = (select current_profile_is_rt())
    and is_at_professional = (select current_profile_is_at_professional())
  );
