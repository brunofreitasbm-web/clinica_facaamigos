import { SupervisaoTabProvider } from "./supervisao-tab-context";
import { SupervisaoHeader } from "@/components/supervisao-header";
import { BonusFloatingWidget } from "@/components/bonus-floating-widget";
import { createClient } from "@/lib/supabase/server";
import { participaDoIncentivo } from "@/lib/incentivo/acesso";

export default async function SupervisaoLayout({ children }: { children: React.ReactNode }) {
  let userName: string | null = null;
  let temIncentivo = false;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const [{ data: profile }, participa] = await Promise.all([
        supabase.from("profiles").select("full_name, role").eq("id", user.id).maybeSingle(),
        participaDoIncentivo(user.id),
      ]);
      temIncentivo = participa || profile?.role === "gestor";
      userName = profile?.full_name?.trim() || user.email || null;
    }
  } catch {
    // Sem nome o cabeçalho cai no rótulo genérico; nunca derruba o módulo.
    userName = null;
  }

  return (
    <SupervisaoTabProvider>
      <div className="flex min-h-0 flex-1 flex-col">
        <SupervisaoHeader userName={userName} temIncentivo={temIncentivo} />
        {children}
        <BonusFloatingWidget />
      </div>
    </SupervisaoTabProvider>
  );
}
