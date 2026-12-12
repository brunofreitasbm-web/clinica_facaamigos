import type { Metadata, Viewport } from "next";
import { APP_ORIGIN, CLINIC_BRAND, CLINIC_NAME } from "@/lib/clinic-identity";
import { Nunito, Fredoka } from "next/font/google";
import { AuthStatus } from "@/components/auth-status";
import { CurrentUserProvider } from "@/components/current-user-context";
import { loadCurrentUserMenu } from "@/lib/current-user-menu";
import { HideOnRoutes } from "@/components/hide-on-routes";
import { OfflineBanner } from "@/components/offline-banner";
import { ChatFab } from "@/components/chat-fab";
import "./globals.css";

const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin"],
  weight: ["400", "600", "700", "800", "900"],
  style: ["normal", "italic"],
});

const fredoka = Fredoka({
  variable: "--font-fredoka",
  subsets: ["latin"],
  // Fredoka é fonte variável (eixos wdth + wght). Com `weight` explícito o
  // Google devolve @font-face com `font-stretch` e o Turbopack falha
  // ("queries have exactly one entry"). Sem `weight`, carrega o range inteiro.
});

export const metadata: Metadata = {
  // Base para resolver as URLs relativas de metadata (app/opengraph-image.png, canonical).
  metadataBase: new URL(APP_ORIGIN),
  // Aba do navegador mostra só a marca ("FaçaAmigos") — o nome oficial
  // completo (com "Centro de Terapia Comportamental") fica na description,
  // que é onde ele aparece como "subtítulo" (prévia de busca/compartilhamento).
  title: {
    default: CLINIC_BRAND,
    template: `%s · ${CLINIC_BRAND}`,
  },
  description: `${CLINIC_NAME} — sistema de gestão clínica (TEA/TDAH).`,
  // Sistema com dado de saúde atrás de login: fora dos buscadores.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#065264", // ui-exempt: themeColor do navegador não lê var CSS; é o petróleo da marca
};

import { ToastProvider } from "@/components/toast-provider";
import { RouteProgressBar } from "@/components/route-progress-bar";
import { NavHistoryTracker } from "@/components/nav-history-tracker";
import { AuthSessionManager } from "@/components/auth-session-manager";
import { FrictionTracker } from "@/components/friction-tracker";
import { Suspense } from "react";

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const currentUser = await loadCurrentUserMenu();

  return (
    <html
      lang="pt-BR"
      data-scroll-behavior="smooth"
      className={`${nunito.variable} ${fredoka.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="h-full flex flex-col" suppressHydrationWarning>
        <CurrentUserProvider user={currentUser}>
        <ToastProvider>
          <AuthSessionManager />
          <FrictionTracker />
          <Suspense fallback={null}>
            <NavHistoryTracker />
          </Suspense>
          <Suspense fallback={null}>
            <RouteProgressBar />
          </Suspense>
          <OfflineBanner />
          <Suspense fallback={null}>
            {/* Sem a barra global: chat mobile (altura toda) */}
            <HideOnRoutes prefixes={["/recepcao/atendimento"]}>
              <AuthStatus />
            </HideOnRoutes>
          </Suspense>
          {children}
          <ChatFab />
        </ToastProvider>
        </CurrentUserProvider>
      </body>
    </html>
  );
}
