import Link from "next/link";
import { ProtocolForm } from "./protocol-form";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";

export const dynamic = "force-dynamic";

export default function NovoProtocoloPage() {
  return (
    <PageContainer>
      <div>
        <Link href="/gestor/cadastros/protocolos" className="text-[13px] font-semibold no-underline" style={{ color: "var(--color-accent)" }}>
          ← Protocolos
        </Link>
      </div>
      <PageHeader title="Cadastrar protocolo licenciado" />
      <ProtocolForm />
    </PageContainer>
  );
}
