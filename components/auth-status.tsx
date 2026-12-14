import { getSessionProfile } from "@/lib/session-profile";
import { type Role } from "@/lib/roles";
import { signOut } from "@/app/login/actions";
import { isNextError } from "@/lib/next-utils";
import { RoleSwitcherMenu } from "@/components/role-switcher-menu";

const MODULE_LINKS = [
  { label: "🏢 Gestor", href: "/gestor", role: "gestor" },
  { label: "📋 Recepção", href: "/recepcao", role: "recepcao" },
  { label: "🩺 Terapeuta", href: "/terapeuta", role: "terapeuta" },
  { label: "🔍 Supervisão", href: "/supervisao", role: "supervisor" },
  { label: "💰 Faturamento", href: "/faturamento", role: "faturamento" },
  { label: "💵 Financeiro", href: "/financeiro", role: "gestor" },
  { label: "👨‍👩‍👧 Família", href: "/familia", role: "responsavel" },
] as const;

export async function AuthStatus() {
  let userDisplayName: string;
  try {
    const { user, profile } = await getSessionProfile();
    if (!user) return null;
    if ((profile?.role as Role | undefined) !== "gestor") return null;
    userDisplayName = profile?.full_name ?? user.email ?? "Usuário";
  } catch (error) {
    if (isNextError(error)) throw error;
    console.error("Erro ao carregar AuthStatus no servidor:", error);
    return null;
  }

  return (
    <div className="flex items-center justify-end gap-4 border-b border-paper-line-strong bg-neutral-900 px-6 py-1 text-xs text-neutral-200 sm:px-10">
      <RoleSwitcherMenu links={MODULE_LINKS} />

      <span className="flex items-center gap-1.5">
        <strong className="text-white">{userDisplayName}</strong>
        <span className="inline-flex items-center rounded border border-status-pending/40 bg-status-pending/20 px-2 py-0.5 text-xs font-semibold text-status-pending-soft">
          Gestor
        </span>
      </span>
      <form action={signOut}>
        <button type="submit" className="btn btn-danger btn-sm">
          Sair
        </button>
      </form>
    </div>
  );
}
