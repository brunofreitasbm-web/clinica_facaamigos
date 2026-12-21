-- Supervisão também dispara no Mural da Família (/supervisao/mural): mesmas permissões do gestor.
drop policy if exists family_broadcasts_gestor_read on family_broadcasts;
drop policy if exists family_broadcasts_gestor_insert on family_broadcasts;
drop policy if exists family_broadcasts_gestor_update on family_broadcasts;
drop policy if exists family_broadcast_deliveries_gestor_read on family_broadcast_deliveries;

create policy family_broadcasts_gestor_read on family_broadcasts for select
  using (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor'));

create policy family_broadcasts_gestor_insert on family_broadcasts for insert
  with check (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor') and created_by = auth.uid());

create policy family_broadcasts_gestor_update on family_broadcasts for update
  using (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor'))
  with check (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor'));

create policy family_broadcast_deliveries_gestor_read on family_broadcast_deliveries for select
  using (
    app_current_role() in ('gestor', 'supervisor')
    and exists (
      select 1 from family_broadcasts b
      where b.id = family_broadcast_deliveries.broadcast_id and b.clinic_id = current_clinic_id()
    )
  );

create or replace function family_poll_results() returns table (broadcast_id uuid, option_index integer, votes integer)
language sql stable security definer set search_path = public as $$
  select v.broadcast_id, v.option_index::int, count(*)::int
  from family_poll_votes v
  join family_broadcasts b on b.id = v.broadcast_id
  where app_current_role() in ('gestor', 'supervisor') and b.clinic_id = current_clinic_id()
  group by v.broadcast_id, v.option_index
$$;
revoke all on function family_poll_results() from public;
grant execute on function family_poll_results() to authenticated, service_role;
