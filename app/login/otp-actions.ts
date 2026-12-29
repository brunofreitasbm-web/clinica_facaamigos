"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendTwilioSMS, isTwilioConfigured, getTwilioContentSidForCategory } from "@/lib/twilio";
import { isWhatsAppConfigured, sendWhatsApp } from "@/lib/whatsapp";
import { deliverOtpToPhone } from "@/lib/family-otp-delivery";
import { renderBrandEmailHtml, sendEmail } from "@/lib/email";
import {
  type OtpChannel,
  isValidEmail,
  pickOtpChannel,
  OTP_MAX_ATTEMPTS,
  OTP_TTL_MS,
  canIssueOtp,
  generateOtpCode,
  generateSessionPassword,
  getOtpHashKey,
  hashOtpCode,
  normalizeDigits,
  otpMatches,
} from "@/lib/family-otp-pure";

interface FamilyOtpRecord {
  id: string;
  phone: string;
  code: string;
  expires_at: string;
  attempts: number;
  used: boolean;
  created_at?: string;
}

const INVITE_TOKEN_RE = /^[a-hj-km-zA-HJ-NP-Z2-9]{16}$/;
const INVITE_VALID_DAYS = 30;

/**
 * Link do convite por WhatsApp (/login?perfil=familia&convite=<token>): devolve o telefone do responsável
 * convidado para o login abrir já preenchido (só falta digitar o código). O token tem 16 caracteres
 * aleatórios, só foi enviado para esse telefone e vale 30 dias; token inválido ou vencido devolve null e o
 * login segue normal. Marca a abertura do convite (`opened_at`).
 */
export async function resolveInviteToken(token: string): Promise<{ phone: string } | null> {
  if (!INVITE_TOKEN_RE.test(token)) return null;
  // portal_invites ainda não está em lib/database.types.ts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any;
  const { data } = await admin
    .from("portal_invites")
    .select("id, phone_e164, sent_at, opened_at")
    .eq("token", token)
    .maybeSingle();
  if (!data) return null;
  if (Date.now() - Date.parse(data.sent_at) > INVITE_VALID_DAYS * 24 * 3600 * 1000) return null;
  if (!data.opened_at) await admin.from("portal_invites").update({ opened_at: new Date().toISOString() }).eq("id", data.id);
  return { phone: normalizeDigits(data.phone_e164) };
}

export async function requestFamilyOtp(
  rawPhone: string,
  opts: { forceWhatsApp?: boolean } = {},
): Promise<{ success: boolean; error?: string; message?: string; channel?: OtpChannel }> {
  const digits = normalizeDigits(rawPhone);

  if (!digits || digits.length < 10) {
    return {
      success: false,
      error: "Informe um número de telefone ou celular válido com DDD.",
    };
  }

  const admin = createAdminClient();

  // Responsável com esse telefone, direto no índice de guardians.phone_digits (mesma regra de
  // normalizeDigits, ver migration 20261128120000). Só precisamos saber se existe.
  // Mesma escolha determinística do verifyFamilyOtp (conta vinculada primeiro, depois menor id).
  // portal_first_login_at ainda não está em lib/database.types.ts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: matchingGuardian, error: gError } = await (admin as any)
    .from("guardians")
    .select("id, email, portal_first_login_at")
    .eq("phone_digits", digits)
    .order("profile_id", { ascending: false, nullsFirst: false })
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (gError) {
    console.error("Erro ao buscar responsáveis:", gError);
    return { success: false, error: "Erro interno ao buscar cadastro. Tente novamente." };
  }

  if (!matchingGuardian) {
    // Também verificar na tabela de profiles por segurança
    const { data: matchingProfile } = await admin
      .from("profiles")
      .select("id")
      .eq("role", "responsavel")
      .eq("phone_digits", digits)
      .limit(1)
      .maybeSingle();

    if (!matchingProfile) {
      return {
        success: false,
        error:
          "Telefone não encontrado no cadastro de responsáveis da clínica. Entre em contato com a recepção para cadastrar seu número.",
      };
    }
  }

  // Um código por minuto por telefone: sem isso a ação pública vira disparador de SMS e deixa
  // chutar 3 códigos novos a cada clique.
  const { data: lastOtp } = await admin
    .from("family_otp_codes")
    .select("created_at")
    .eq("phone", digits)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!canIssueOtp(lastOtp?.created_at, Date.now())) {
    return { success: false, error: "Um código acabou de ser enviado. Aguarde 1 minuto para pedir outro." };
  }

  // Código de 6 dígitos de fonte criptográfica; no banco fica só o HMAC (a tabela sozinha não revela o código).
  const code = generateOtpCode();
  const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();

  const { error: insertError } = await admin.from("family_otp_codes").insert({
    phone: digits,
    code: hashOtpCode(code, getOtpHashKey(), digits),
    expires_at: expiresAt,
  });

  if (insertError) {
    console.error("Erro ao salvar código OTP:", insertError);
    return { success: false, error: "Falha ao gerar código OTP. Tente novamente." };
  }

  const messageText = `Seu código de acesso ao Portal da Família FaçaAmigos é: ${code}\n\nEle expira em 5 minutos. Não compartilhe este código.`;

  // 1º acesso: WhatsApp. Depois: e-mail cadastrado (corta o custo do WhatsApp). Falhou o e-mail, cai no WhatsApp.
  const guardianEmail = matchingGuardian?.email?.trim() ?? null;
  let channel: OtpChannel = pickOtpChannel(
    { firstLoginAt: (matchingGuardian as { portal_first_login_at?: string | null } | null)?.portal_first_login_at, email: guardianEmail },
    opts.forceWhatsApp,
  );
  if (channel === "email" && guardianEmail) {
    const sent = await sendEmail({
      to: guardianEmail,
      subject: "Seu código de acesso ao Portal da Família",
      text: messageText,
      html: renderBrandEmailHtml({
        title: "Seu código de acesso",
        preheader: `Seu código é ${code}`,
        contentHtml: `<p>Use este código para entrar no Portal da Família:</p><p style="font-size:32px;font-weight:800;letter-spacing:6px;margin:16px 0;">${code}</p><p>Ele expira em 5 minutos. Não compartilhe este código.</p>`,
      }),
    });
    if (!sent.success) channel = "whatsapp";
  }

  if (channel === "whatsapp") {
    const result = await deliverOtpToPhone({
      whatsappReady: isWhatsAppConfigured(),
      smsReady: isTwilioConfigured() && Boolean(process.env.TWILIO_PHONE_NUMBER),
      templateId: getTwilioContentSidForCategory("otp_whatsapp"),
      sendWhatsApp: (contentSid) =>
        sendWhatsApp({ to: digits, message: messageText, contentSid, contentVariables: { "1": code } }),
      sendSms: () => sendTwilioSMS({ to: digits, message: messageText }),
    });

    // Em desenvolvimento, sem nenhum provedor, o log é o único "envio". Em produção o código nunca vai ao log.
    if (result === "sem_canal" && process.env.NODE_ENV !== "production") {
      console.log(`[OTP FAMÍLIA] Código gerado para o telefone ${digits}: ${code}`);
    } else if (result === "sem_canal" || result === "falhou") {
      console.error(`[OTP FAMÍLIA] Código não entregue (${result}).`);
      // Apaga só o código que não saiu, para o responsável poder pedir outro sem esperar 1 minuto.
      await admin.from("family_otp_codes").delete().eq("phone", digits).eq("expires_at", expiresAt);
      return {
        success: false,
        error: "Não consegui enviar o código agora. Tente de novo em instantes ou fale com a recepção.",
      };
    }
  }

  return {
    success: true,
    message: "Código de verificação enviado! Digite os 6 dígitos para continuar.",
    // Nunca devolver o e-mail (nem mascarado): quem pede o código só provou conhecer o telefone.
    channel,
  };
}

export async function verifyFamilyOtp(
  rawPhone: string,
  code: string,
  cpf?: string,
  emailInput?: string,
): Promise<{ success: boolean; error?: string; requiresCpf?: boolean; requiresEmail?: boolean }> {
  const digits = normalizeDigits(rawPhone);
  const cleanCode = code.trim();

  if (!digits || cleanCode.length !== 6) {
    return { success: false, error: "Preencha o telefone e o código de 6 dígitos." };
  }

  const admin = createAdminClient();

  const { data: otpRecords, error: otpError } = await admin
    .from("family_otp_codes")
    .select("*")
    .eq("phone", digits)
    .eq("used", false)
    .order("created_at", { ascending: false })
    .limit(1);

  if (otpError || !otpRecords || (otpRecords as FamilyOtpRecord[]).length === 0) {
    return {
      success: false,
      error: "Nenhum código ativo encontrado. Solicite um novo código.",
    };
  }

  const otp = (otpRecords as FamilyOtpRecord[])[0];

  if (new Date(otp.expires_at) < new Date() || otp.attempts >= OTP_MAX_ATTEMPTS) {
    return {
      success: false,
      error: "Código expirado ou limite de tentativas excedido. Solicite um novo código.",
    };
  }

  if (!otpMatches(otp.code, cleanCode, getOtpHashKey(), digits)) {
    await admin
      .from("family_otp_codes")
      .update({ attempts: otp.attempts + 1 })
      .eq("id", otp.id);

    return {
      success: false,
      error: `Código incorreto. Tentativa ${otp.attempts + 1} de 3.`,
    };
  }

  // Localizar o responsável no sistema — antes de marcar o OTP como usado,
  // pra permitir reenviar/reconferir o CPF (abaixo) sem gastar o código.
  // Vários responsáveis podem ter o mesmo telefone (ex.: pai e mãe, irmãos). Escolha determinística:
  // primeiro quem já tem conta vinculada (profile_id), depois o menor id, para o mesmo telefone cair
  // sempre no mesmo cadastro.
  const { data: guardian } = await admin
    .from("guardians")
    .select("id, patient_id, profile_id, full_name, email, phone, cpf")
    .eq("phone_digits", digits)
    .order("profile_id", { ascending: false, nullsFirst: false })
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!guardian) {
    return {
      success: false,
      error: "Cadastro do responsável não localizado.",
    };
  }

  // PRD §3.1: no primeiro acesso (ainda sem profile_id vinculado), exige
  // confirmação do CPF cadastrado antes de liberar o portal — só quando a
  // clínica já cadastrou um CPF pra esse responsável; sem isso, não há como
  // validar e o fluxo antigo (só telefone) continua valendo, pra não travar
  // cadastros incompletos.
  if (!guardian.profile_id && guardian.cpf) {
    const cpfDigits = (cpf ?? "").replace(/\D/g, "");
    if (!cpfDigits) {
      return {
        success: false,
        requiresCpf: true,
        error: "Confirme o CPF do responsável cadastrado na clínica para continuar.",
      };
    }
    if (cpfDigits !== guardian.cpf.replace(/\D/g, "")) {
      // Mesmo contador de tentativas do código OTP (family_otp_codes.attempts)
      // — evita brute-force de CPF sem precisar de uma coluna nova.
      await admin
        .from("family_otp_codes")
        .update({ attempts: otp.attempts + 1 })
        .eq("id", otp.id);

      return {
        success: false,
        requiresCpf: true,
        error: `CPF não confere com o cadastro. Tentativa ${otp.attempts + 1} de 3.`,
      };
    }
  }

  // Sem e-mail no cadastro: pede agora (sem gastar o código) e grava já na ficha do responsável. Os próximos
  // códigos chegam por esse e-mail em vez do WhatsApp.
  if (!guardian.email?.trim()) {
    const typed = (emailInput ?? "").trim().toLowerCase();
    if (!typed) {
      return { success: false, requiresEmail: true, error: "Informe seu e-mail. Os próximos códigos chegam por ele." };
    }
    if (!isValidEmail(typed)) {
      return { success: false, requiresEmail: true, error: "E-mail inválido. Confira e tente de novo." };
    }
    const { error: emailErr } = await admin.from("guardians").update({ email: typed }).eq("id", guardian.id);
    if (emailErr) {
      console.error("Erro ao salvar e-mail do responsável:", emailErr);
      return { success: false, requiresEmail: true, error: "Não consegui salvar o e-mail. Tente novamente." };
    }
  }

  await admin.from("family_otp_codes").update({ used: true }).eq("id", otp.id);

  const { data: patient } = await admin
    .from("patients")
    .select("clinic_id")
    .eq("id", guardian.patient_id)
    .single();

  if (!patient) {
    return { success: false, error: "Paciente vinculado não encontrado." };
  }

  // E-mail da conta de auth: sempre o sintético do telefone. O e-mail do cadastro (digitado pelo responsável)
  // serve só para receber o código; usá-lo aqui deixaria alguém herdar a conta de outra família digitando o e-mail dela.
  let email = `responsavel_${digits}@familia.clinica.local`;

  // Senha da conta de auth: aleatória a cada login e nunca guardada. Antes era montada com telefone +
  // clinic_id (derivável), o que dava login sem OTP a quem soubesse o telefone. O OTP acima é a única
  // prova de identidade; a senha só existe para abrir esta sessão e já nasce descartada.
  const secretPassword = generateSessionPassword();

  let targetUserId = guardian.profile_id;

  if (!targetUserId) {
    const { data: userList } = await admin.auth.admin.listUsers();
    const existingUser = userList?.users?.find((u) => u.email === email);

    if (existingUser) {
      targetUserId = existingUser.id;
      await admin.auth.admin.updateUserById(targetUserId, {
        password: secretPassword,
      });
    } else {
      const { data: newUser, error: createError } = await admin.auth.admin.createUser({
        email,
        password: secretPassword,
        email_confirm: true,
        user_metadata: { full_name: guardian.full_name, role: "responsavel" },
      });

      if (createError || !newUser.user) {
        console.error("Erro ao criar usuário auth para responsável:", createError);
        return { success: false, error: "Falha ao provisionar conta de acesso da família." };
      }
      targetUserId = newUser.user.id;
    }

    const { data: existingProfile } = await admin
      .from("profiles")
      .select("id")
      .eq("id", targetUserId)
      .maybeSingle();

    if (!existingProfile) {
      await admin.from("profiles").insert({
        id: targetUserId,
        clinic_id: patient.clinic_id,
        role: "responsavel",
        full_name: guardian.full_name,
        phone: guardian.phone,
        active: true,
      });
    }

    await admin
      .from("guardians")
      .update({ profile_id: targetUserId, portal_enabled: true })
      .eq("id", guardian.id);

    const { data: access } = await admin
      .from("patient_access")
      .select("id")
      .eq("patient_id", guardian.patient_id)
      .eq("profile_id", targetUserId)
      .maybeSingle();

    if (!access) {
      await admin.from("patient_access").insert({
        patient_id: guardian.patient_id,
        profile_id: targetUserId,
        access_type: "responsavel",
      });
    }
  } else {
    // Troca a senha por uma nova aleatória (invalida a anterior, inclusive a derivável de versões antigas).
    const { error: pwError } = await admin.auth.admin.updateUserById(targetUserId, {
      password: secretPassword,
    });
    if (pwError) {
      console.error("Erro ao renovar credencial da família:", pwError);
      return { success: false, error: "Falha ao iniciar sessão. Tente novamente." };
    }
    // O e-mail de login é o da conta de auth, que pode divergir do cadastro do responsável.
    const { data: authUser } = await admin.auth.admin.getUserById(targetUserId);
    if (authUser?.user?.email) email = authUser.user.email;
  }

  // Marca o 1º acesso ao Portal (convite por WhatsApp e KPI de adesão). Só a primeira vez grava.
  // portal_first_login_at ainda não está em lib/database.types.ts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (admin as any)
    .from("guardians")
    .update({ portal_first_login_at: new Date().toISOString() })
    .eq("id", guardian.id)
    .is("portal_first_login_at", null);
  // Último login, mostrado em Gestão > Famílias. Chamada separada: se falhar, o 1º acesso continua gravado.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (admin as any).from("guardians").update({ portal_last_login_at: new Date().toISOString() }).eq("id", guardian.id);

  const supabase = await createClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({
    email,
    password: secretPassword,
  });

  if (signInError) {
    console.error("Erro no signInWithPassword da família:", signInError);
    return { success: false, error: "Falha ao iniciar sessão. Tente novamente." };
  }

  redirect("/familia");
}
