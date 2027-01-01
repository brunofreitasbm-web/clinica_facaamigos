import assert from "node:assert/strict";
import { test } from "node:test";
import { deliverOtpToPhone, type OtpPhoneDeps } from "../lib/family-otp-delivery.ts";

const ok = async () => ({ success: true });
const no = async () => ({ success: false });
const boom = async () => {
  throw new Error("rede");
};
const deps = (over: Partial<OtpPhoneDeps>): OtpPhoneDeps => ({
  whatsappReady: true,
  templateId: "HX1",
  sendWhatsApp: ok,
  ...over,
});

test("sem Twilio, o código sai pelo WhatsApp do provedor ativo", async () => {
  assert.equal(await deliverOtpToPhone(deps({})), "whatsapp");
});

test("falha de envio nunca vira sucesso", async () => {
  assert.equal(await deliverOtpToPhone(deps({ sendWhatsApp: no })), "falhou");
  assert.equal(await deliverOtpToPhone(deps({ sendWhatsApp: boom })), "falhou");
});

test("sem modelo ou sem provedor, não há canal", async () => {
  assert.equal(await deliverOtpToPhone(deps({ templateId: undefined })), "sem_canal");
  assert.equal(await deliverOtpToPhone(deps({ whatsappReady: false })), "sem_canal");
});
