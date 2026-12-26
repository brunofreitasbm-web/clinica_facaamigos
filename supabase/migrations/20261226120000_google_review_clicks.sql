-- Convite fixo de avaliação no Google (/familia): some para o responsável depois que ele abre o link.
-- Uma linha por login. O Google não informa quem avaliou, então o que vale é o clique.
create table if not exists google_review_clicks (
  profile_id uuid primary key references profiles(id) on delete cascade,
  clicked_at timestamptz not null default now()
);

alter table google_review_clicks enable row level security;

create policy google_review_clicks_own_read on google_review_clicks for select
  using (profile_id = (select auth.uid()));
create policy google_review_clicks_own_insert on google_review_clicks for insert
  with check (profile_id = (select auth.uid()));

revoke all on google_review_clicks from anon, authenticated;
grant select, insert on google_review_clicks to authenticated;
