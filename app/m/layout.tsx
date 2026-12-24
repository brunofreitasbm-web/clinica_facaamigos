import type { Metadata, Viewport } from "next";
import { ParticularSaleAlert } from "@/components/particular-sale-alert";

/**
 * Layout do PWA "Atendimento" (mobile). Diferente de app/recepcao/layout.tsx,
 * aqui NÃO entra o RecepcaoNav (barra de navegação de desktop) — a tela é
 * pensada pra caber inteira num celular, com sua própria fila/chat em tela
 * cheia. ToastProvider/OfflineBanner já vêm do RootLayout
 * (app/layout.tsx), que envolve toda a árvore de rotas.
 */
export const metadata: Metadata = {
  title: "Chat",
  manifest: "/m/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Chat",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: "#065264", // ui-exempt: themeColor do navegador não lê var CSS; é o petróleo da marca
  viewportFit: "cover",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  interactiveWidget: "resizes-content",
};

export default function MobileAtendimentoLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-dvh min-h-0 flex-1 flex-col overflow-hidden">
      {children}
      <ParticularSaleAlert placement="top" conversationHref={(id) => `/m/atendimento/${id}`} />
    </div>
  );
}
