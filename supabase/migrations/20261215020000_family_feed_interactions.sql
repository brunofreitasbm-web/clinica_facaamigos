-- Fase 2 do Portal da Família: reações e confirmação de leitura nos posts do Mural (feed_posts).

create table if not exists feed_post_reactions (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references feed_posts(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  reaction text not null check (reaction in ('heart', 'clap')),
  created_at timestamptz not null default now(),
  unique (post_id, profile_id)
);

create index if not exists idx_feed_post_reactions_post on feed_post_reactions (post_id);

create table if not exists feed_post_reads (
  post_id uuid not null references feed_posts(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (post_id, profile_id)
);

create index if not exists idx_feed_post_reads_post on feed_post_reads (post_id);

alter table feed_post_reactions enable row level security;
alter table feed_post_reads enable row level security;

create policy feed_post_reactions_read on feed_post_reactions for select
  using (
    exists (
      select 1 from feed_posts fp
      join patients p on p.id = fp.patient_id
      where fp.id = feed_post_reactions.post_id
        and p.clinic_id = (select current_clinic_id())
        and (
          (select app_current_role()) in ('gestor','supervisor','recepcao')
          or (select has_patient_access(fp.patient_id, array['terapeuta','responsavel']))
        )
    )
  );

create policy feed_post_reactions_write on feed_post_reactions for insert
  with check (
    profile_id = auth.uid()
    and exists (
      select 1 from feed_posts fp
      join patients p on p.id = fp.patient_id
      where fp.id = feed_post_reactions.post_id
        and p.clinic_id = (select current_clinic_id())
        and (select has_patient_access(fp.patient_id, array['responsavel']))
    )
  );

create policy feed_post_reactions_update on feed_post_reactions for update
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());

create policy feed_post_reactions_delete on feed_post_reactions for delete
  using (profile_id = auth.uid());

create policy feed_post_reads_read on feed_post_reads for select
  using (
    exists (
      select 1 from feed_posts fp
      join patients p on p.id = fp.patient_id
      where fp.id = feed_post_reads.post_id
        and p.clinic_id = (select current_clinic_id())
        and (
          (select app_current_role()) in ('gestor','supervisor','recepcao')
          or (select has_patient_access(fp.patient_id, array['terapeuta','responsavel']))
        )
    )
  );

create policy feed_post_reads_write on feed_post_reads for insert
  with check (
    profile_id = auth.uid()
    and exists (
      select 1 from feed_posts fp
      join patients p on p.id = fp.patient_id
      where fp.id = feed_post_reads.post_id
        and p.clinic_id = (select current_clinic_id())
        and (select has_patient_access(fp.patient_id, array['responsavel']))
    )
  );
