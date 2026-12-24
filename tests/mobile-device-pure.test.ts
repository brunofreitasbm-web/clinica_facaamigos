import { test } from "node:test";
import assert from "node:assert/strict";
import { isMobileOrAppRequest, resolveMobileAtendimentoRedirect } from "../lib/atendimento/mobile-device-pure.ts";

test("detecta celular via Sec-CH-UA-Mobile", () => {
  assert.equal(isMobileOrAppRequest({ secChUaMobile: "?1" }), true);
  assert.equal(isMobileOrAppRequest({ secChUaMobile: "?0", userAgent: "Mozilla/5.0 (iPhone)" }), false);
});

test("detecta iPhone, Android Mobile e WebView pelo User-Agent", () => {
  assert.equal(
    isMobileOrAppRequest({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    }),
    true,
  );
  assert.equal(
    isMobileOrAppRequest({
      userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    }),
    true,
  );
  assert.equal(
    isMobileOrAppRequest({
      userAgent: "Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Safari/537.36",
    }),
    true,
  );
});

test("não redireciona desktop nem iPad", () => {
  assert.equal(
    isMobileOrAppRequest({
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    }),
    false,
  );
  assert.equal(
    isMobileOrAppRequest({
      userAgent: "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/604.1",
    }),
    false,
  );
  assert.equal(isMobileOrAppRequest({}), false);
});

test("resolveMobileAtendimentoRedirect preserva deep links e respeita view=desktop", () => {
  const mobileHeaders = { secChUaMobile: "?1" };

  assert.equal(resolveMobileAtendimentoRedirect(mobileHeaders, {}), "/m/atendimento");
  assert.equal(resolveMobileAtendimentoRedirect(mobileHeaders, { c: "conv-123" }), "/m/atendimento/conv-123");
  assert.equal(
    resolveMobileAtendimentoRedirect(mobileHeaders, { tel: "+55 91 98847-0999" }),
    "/m/atendimento?tel=%2B55%2091%2098847-0999",
  );
  assert.equal(resolveMobileAtendimentoRedirect(mobileHeaders, { c: "conv-123", view: "desktop" }), null);
  assert.equal(resolveMobileAtendimentoRedirect({ secChUaMobile: "?0" }, { c: "conv-123" }), null);
});
