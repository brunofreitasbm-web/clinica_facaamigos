-- Método FaçaAmigos: a avaliação no playground deixa de ter limite de 5 visitas.
alter table playground_series drop constraint if exists playground_series_total_visits_check;
alter table playground_series add constraint playground_series_total_visits_check check (total_visits >= 1);
alter table playground_visits drop constraint if exists playground_visits_visit_no_check;
alter table playground_visits add constraint playground_visits_visit_no_check check (visit_no >= 1);
