import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeBrLocalPhone, lastPhoneDigits8 } from "../lib/phone.ts";

// Oráculos: implementações originais copiadas dos arquivos de origem.
function twilioNormalize(rawPhone: string): string {
  let digits = rawPhone.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length > 11) {
    digits = digits.slice(2);
  }
  if (digits.length === 11) {
    return digits.slice(0, 2) + digits.slice(3);
  }
  return digits;
}
function leadNormalize(rawPhone: string): string {
  let digits = rawPhone.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length > 11) digits = digits.slice(2);
  if (digits.length === 11) return digits.slice(0, 2) + digits.slice(3);
  return digits;
}
const oracleLast8 = (s: string) => s.replace(/\D/g, "").slice(-8);
// whatsapp-lead.ts: phoneDigits(phone).slice(-8), com phoneDigits = replace(/\D/g, "")
const oracleLast8ViaPhoneDigits = (s: string) => s.replace(/\D/g, "").slice(-8);

const GRID = [
  "", " ", "abc", "+55 (11) 98888-7777", "5511988887777", "11988887777", "1188887777", "(11) 8888-7777",
  "+5511888887777", "551188887777", "55", "5", "12345678", "1234567", "123456789", "0", "00000000000",
  "55 11 9 8888 7777 extra", "ção 11 98888", "+1 (415) 555-0132", "551", "5511", "5511988887777999",
  "\n11\t98888-7777\n", "٣٣٣", "55119888877770", "55999999999", "5599999999999",
];

test("normalizeBrLocalPhone == originais (twilio.ts e whatsapp-lead.ts)", () => {
  for (const g of GRID) {
    assert.equal(normalizeBrLocalPhone(g), twilioNormalize(g), JSON.stringify(g));
    assert.equal(normalizeBrLocalPhone(g), leadNormalize(g), JSON.stringify(g));
  }
});

test("normalizeBrLocalPhone: exemplos conhecidos", () => {
  assert.equal(normalizeBrLocalPhone("(11) 98888-7777"), "1188887777");
  assert.equal(normalizeBrLocalPhone("+55 11 8888-7777"), "1188887777");
});

test("lastPhoneDigits8 == slice(-8) original", () => {
  for (const g of GRID) {
    assert.equal(lastPhoneDigits8(g), oracleLast8(g), JSON.stringify(g));
    assert.equal(lastPhoneDigits8(g), oracleLast8ViaPhoneDigits(g), JSON.stringify(g));
  }
});
