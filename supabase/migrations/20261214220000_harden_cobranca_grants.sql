-- A view de BI é só leitura e só para quem está logado; a função do portal só roda logada.
-- (Os privilégios padrão do Supabase abrem as duas para anon; esta migration fecha.)
revoke all on metabase_particular_recebimentos from anon, authenticated;
grant select on metabase_particular_recebimentos to authenticated;
revoke execute on function family_open_invoices(uuid) from anon;
