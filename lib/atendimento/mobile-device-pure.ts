// Detecção pura de acesso via dispositivo móvel ou aplicativo (WebView / PWA)
// para direcionar o chat de atendimento à interface otimizada (/m/atendimento).

type Param = string | string[] | undefined;

const MOBILE_UA_RE =
  /Android.*Mobile|iPhone|iPod|Windows Phone|IEMobile|Opera Mini|BlackBerry|BB10|Mobile Safari|CriOS|FxiOS|EdgiOS|WebView|\bwv\b/i;

const first = (value: Param): string | null => {
  const v = Array.isArray(value) ? value[0] : value;
  return v && v.trim() ? v.trim() : null;
};

/**
 * Identifica se a requisição veio de celular ou aplicativo móvel (WebView / PWA).
 * - Respeita `Sec-CH-UA-Mobile` quando presente (`?1` = móvel, `?0` = desktop).
 * - Faz fallback para o `User-Agent` (iOS/Safari não envia `Sec-CH-UA-Mobile`).
 * - Tablets como iPad (sem "Mobile" no UA) permanecem na interface desktop.
 */
export function isMobileOrAppRequest(input: {
  userAgent?: string | null;
  secChUaMobile?: string | null;
}): boolean {
  const ch = input.secChUaMobile?.trim();
  if (ch === "?1") return true;
  if (ch === "?0") return false;

  const ua = input.userAgent?.trim();
  if (!ua) return false;
  return MOBILE_UA_RE.test(ua);
}

/**
 * Resolve o destino móvel do chat preservando deep links (`?c=` e `?tel=`).
 * Retorna `null` quando o operador pediu explicitamente `?view=desktop`.
 */
export function resolveMobileAtendimentoRedirect(
  headers: { userAgent?: string | null; secChUaMobile?: string | null },
  params: { c?: Param; tel?: Param; view?: Param },
): string | null {
  if (first(params.view) === "desktop") return null;
  if (!isMobileOrAppRequest(headers)) return null;

  const conversationId = first(params.c);
  if (conversationId) {
    return `/m/atendimento/${encodeURIComponent(conversationId)}`;
  }

  const tel = first(params.tel);
  if (tel) {
    return `/m/atendimento?tel=${encodeURIComponent(tel)}`;
  }

  return "/m/atendimento";
}
