// Circular dos Destaques em PDF. Lê com a sessão da pessoa: a RLS só entrega mês publicado, e só à equipe.
import type { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { inlineHeaders, messagePage, notFoundPage } from "@/lib/file-access-server";
import { requireStaff } from "@/lib/require-staff";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { getClinicIdentity } from "@/lib/clinic-identity";
import { CircularDestaques } from "@/lib/destaques/circular-pdf";
import { clienteDestaques, publicacaoDoMes } from "@/lib/destaques/dados";
import { ehMes } from "@/lib/destaques/pure";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ mes: string }> }) {
  const { mes } = await ctx.params;
  if (!ehMes(mes)) return notFoundPage();
  const staff = await requireStaff();
  if (!staff.ok) return messagePage(403, staff.error);
  const db = await clienteDestaques();
  const [pub, clinic] = await Promise.all([publicacaoDoMes(db, mes), getClinicIdentity(db, DEV_CLINIC_ID)]);
  if (!pub) return notFoundPage();
  const pdf = await renderToBuffer(createElement(CircularDestaques, { clinic, mes, destaques: pub.destaques }) as Parameters<typeof renderToBuffer>[0]);
  return new Response(new Uint8Array(pdf), { headers: inlineHeaders("application/pdf", `destaques-${mes.slice(0, 7)}.pdf`, pdf.length) });
}
