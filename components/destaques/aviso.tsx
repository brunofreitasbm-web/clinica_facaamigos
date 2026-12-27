import type { ReactNode } from "react";
import { Trophy } from "lucide-react";
import Link from "next/link";
import { badgesNovos, hojeNaClinica, programaLigado, ultimaPublicacao } from "@/lib/destaques/dados";
import { BADGES, nomeDoMes } from "@/lib/destaques/pure";

function Linha({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="flex min-h-[44px] items-center gap-3 bg-status-positive-soft px-6 py-2 text-sm text-status-positive-text no-underline hover:underline sm:px-10">
      <Trophy size={18} aria-hidden className="shrink-0" />
      <span>{children}</span>
    </Link>
  );
}

/**
 * Uma linha na tela inicial, pelos dias que o gestor configurou depois de publicar. Some sozinha.
 * Antes da primeira publicação, convida para a trilha de conquistas.
 */
export async function AvisoDestaques({ href }: { href: string }) {
  const pub = await ultimaPublicacao();
  if (!pub) {
    if (!(await programaLigado())) return null;
    return <Linha href={href}><strong>Sua trilha de conquistas começou.</strong> Veja os badges que você pode ganhar.</Linha>;
  }
  if (hojeNaClinica() > pub.avisoAte) return null;
  const novos = await badgesNovos(pub.mes);
  return (
    <Linha href={href}>
      {novos.length > 0 && <><strong>Você ganhou {novos.length === 1 ? "um badge" : `${novos.length} badges`}:</strong> {novos.map((b) => BADGES[b].nome).join(", ")}. </>}
      <strong>Destaques de {nomeDoMes(pub.mes)}:</strong> {pub.destaques.map((d) => d.nome).join(", ")}
    </Linha>
  );
}
