import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/page-container";
import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID, CLINIC_TIMEZONE } from "@/lib/constants";
import { canInvite, FAMILY_GAP_LABEL } from "@/lib/family-registration-pure";
import { getFamilyRows } from "./data";
import { AccessToggle } from "./access-toggle";
import { InviteButton } from "./invite-button";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

type Search = { q?: string; pendentes?: string; pagina?: string };

export default async function FamiliasPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { q = "", pendentes, pagina } = await searchParams;
  const all = await getFamilyRows(await createClient(), DEV_CLINIC_ID);
  const onlyPending = pendentes === "1";
  const needle = q.trim().toLowerCase();

  const matches = all.filter(
    (f) =>
      (!onlyPending || f.gaps.length > 0) &&
      (!needle || [f.name, f.email ?? "", ...f.children.map((c) => c.name)].some((v) => v.toLowerCase().includes(needle))),
  );
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number(pagina) || 1));
  const rows = matches.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pendingCount = all.filter((f) => f.gaps.length > 0).length;
  const now = new Date();
  const invitable = all.filter((f) => canInvite(f, now)).length;

  const href = (next: Search) => {
    const params = new URLSearchParams(
      Object.entries({ q, pendentes, ...next }).filter(([, v]) => !!v) as [string, string][],
    );
    return `/gestor/cadastros/familias?${params}`;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-canvas">
      <PageHeader hideTitle title="Famílias" description="Responsáveis, contato real e o que ainda falta no cadastro." />
      <PageContainer>
        <div className="flex flex-wrap items-center gap-3">
          <form className="flex flex-wrap items-center gap-2" action="/gestor/cadastros/familias">
            <input
              type="search"
              name="q"
              defaultValue={q}
              aria-label="Buscar por responsável, criança ou e-mail"
              placeholder="Responsável, criança ou e-mail"
              className="input w-72"
            />
            {onlyPending && <input type="hidden" name="pendentes" value="1" />}
            <button type="submit" className="btn btn-primary">
              Buscar
            </button>
          </form>
          <Link
            href={href({ pendentes: onlyPending ? "" : "1", pagina: "" })}
            aria-current={onlyPending ? "true" : undefined}
            className={`btn text-sm ${onlyPending ? "btn-secondary" : "btn-ghost"}`}
          >
            Só com pendências ({pendingCount} de {all.length})
          </Link>
          {invitable > 0 && (
            <InviteButton familyKey={null} count={invitable} label={`Convidar ${invitable} por e-mail`} />
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border border-paper-line bg-paper-panel shadow-sm">
          <table className="table w-full">
            <thead>
              <tr>
                <th>Responsável</th>
                <th>Criança</th>
                <th>E-mail</th>
                <th>Último login</th>
                <th>Cadastro</th>
                <th className="text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => (
                <tr key={f.key}>
                  <td>
                    <div className="flex flex-col">
                      <span className="font-semibold text-ink-strong">{f.name}</span>
                      <span className="text-xs text-ink-soft">{f.phone}</span>
                    </div>
                  </td>
                  <td>{f.children.map((c) => c.name).join(", ")}</td>
                  <td>
                    {f.email ?? (
                      <span className="tag bg-status-pending-soft text-status-pending-text">E-mail pendente</span>
                    )}
                  </td>
                  <td>
                    {f.lastLoginAt
                      ? new Date(f.lastLoginAt).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE })
                      : "Nunca entrou"}
                    {f.active === false && <span className="block text-xs text-status-negative-text">Acesso desativado</span>}
                  </td>
                  <td className="text-sm">
                    {f.gaps.length === 0 ? "Completo" : `Falta: ${f.gaps.map((g) => FAMILY_GAP_LABEL[g]).join(", ")}`}
                  </td>
                  <td>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {f.children.map((c) => (
                        <Link key={c.id} href={`/gestor/pacientes/${c.id}/cadastro`} className="btn btn-secondary text-xs">
                          {f.children.length > 1 ? `Cadastro de ${c.name.split(" ")[0]}` : "Abrir cadastro"}
                        </Link>
                      ))}
                      {canInvite(f, now) && <InviteButton familyKey={f.key} label="Convidar" />}
                      {f.invitedAt && (
                        <span className="text-xs text-ink-faint">
                          Convidada em {new Date(f.invitedAt).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE })}
                        </span>
                      )}
                      {f.profileId && f.active !== null && (
                        <details className="relative">
                          <summary className="btn btn-ghost cursor-pointer list-none text-xs">Mais ações</summary>
                          <div className="absolute right-0 z-10 mt-1 w-48 rounded-lg border border-paper-line-strong bg-paper p-2 shadow-lg">
                            <AccessToggle profileId={f.profileId} name={f.name} active={f.active} />
                          </div>
                        </details>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-ink-soft">
                    {all.length === 0 ? "Nenhum responsável cadastrado ainda." : "Nada encontrado. Limpe a busca ou o filtro."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {pages > 1 && (
          <nav aria-label="Páginas" className="flex items-center justify-end gap-3 text-sm">
            {page > 1 && (
              <Link href={href({ pagina: String(page - 1) })} className="btn btn-ghost">
                Anterior
              </Link>
            )}
            <span className="text-ink-soft">
              Página {page} de {pages}
            </span>
            {page < pages && (
              <Link href={href({ pagina: String(page + 1) })} className="btn btn-ghost">
                Próxima
              </Link>
            )}
          </nav>
        )}
      </PageContainer>
    </div>
  );
}
