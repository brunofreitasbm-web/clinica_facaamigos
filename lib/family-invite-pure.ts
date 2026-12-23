// E-mail de convite para completar o cadastro (Gestão > Famílias). Puro: testado sem rede.
// Não lista o que falta: dado de saúde não vai por e-mail.
import { CLINIC_BRAND } from "./clinic-identity.ts";
import { renderBrandEmailHtml } from "./email.ts";

const escapeHtml = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function buildInviteEmail(input: { guardianName: string; url: string }) {
  const first = input.guardianName.trim().split(/\s+/)[0];
  const greeting = first ? `Olá, ${first}!` : "Olá, família!";
  const message = `Faltam algumas informações no cadastro. Entre no portal com o seu telefone e toque em "Atualização cadastral": leva poucos minutos.`;
  // ui-exempt-start: e-mail não lê variável CSS (hex exigido pelos clientes de e-mail)
  const html = renderBrandEmailHtml({
    title: escapeHtml(greeting),
    preheader: "Complete o cadastro no portal da família.",
    contentHtml: `<p style="margin:0 0 12px;">${escapeHtml(message)}</p><p style="margin:0;font-size:13px;color:#5a636e;">Você recebe este aviso porque é responsável cadastrado no ${escapeHtml(CLINIC_BRAND)}.</p>`,
    actionButton: { text: "Atualizar cadastro", url: escapeHtml(input.url) },
  });
  // ui-exempt-end
  const text = `${greeting}\n\n${message}\n\nAtualizar cadastro: ${input.url}`;
  return { subject: "Complete o cadastro no portal da família", html, text };
}
