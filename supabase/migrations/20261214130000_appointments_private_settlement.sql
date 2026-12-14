-- Baixa de sessão de paciente particular pelo supervisor (Supervisão > Particulares).
-- Nulo = sem baixa. Não afeta guia nem faturamento de convênio.
alter table public.appointments
  add column if not exists private_settled_at timestamptz,
  add column if not exists private_settled_by uuid references public.profiles(id);
