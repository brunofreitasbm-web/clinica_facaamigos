import type { NextRequest } from "next/server";

export function formToParams(form: FormData): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    params[key] = value.toString();
  }
  return params;
}

/** `params` é o dicionário exato que o Twilio assinou, o que `isValidTwilioSignature` exige. */
export async function readTwilioForm(req: NextRequest): Promise<{ form: FormData; params: Record<string, string> }> {
  const form = await req.formData();
  return { form, params: formToParams(form) };
}
