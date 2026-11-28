"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendTwilioSMS, isTwilioConfigured, getTwilioContentSidForCategory } from "@/lib/twilio";
import { sendWhatsApp } from "@/lib/whatsapp";
import {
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

/**
 * Solicita envio de código OTP para telefone de um responsável cadastrado.
 */
export async function requestFamilyOtp(
  rawPhone: string,
): Promise<{ success: boolean; error?: string; message?: string }> {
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
  const { data: matchingGuardian, error: gError } = await admin
    .from("guardians")
    .select("id")
    .eq("phone_digits", digits)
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

  // Envio real via SMS quando o Twilio está configurado — em dev/sem
  // credenciais, isTwilioConfigured() é false e o console.log abaixo é o
  // único "envio". Só loga o código em texto claro nesse caso (sem Twilio
  // configurado não é produção); com Twilio ativo o código nunca vai pro
  // log do servidor.
  if (!isTwilioConfigured()) {
    console.log(`[OTP FAMÍLIA] Código gerado para o telefone ${digits}: ${code}`);
  }

  if (isTwilioConfigured()) {
    const messageText = `Seu código de acesso ao Portal da Família FaçaAmigos é: ${code}\n\nEle expira em 5 minutos. Não compartilhe este código.`;

    // WhatsApp primeiro (template de autenticação, `{{1}}` = código): custa uma fração do SMS no
    // Brasil. Sem o template configurado, ou se a entrega falhar, cai no SMS.
    const whatsappSid = getTwilioContentSidForCategory("otp_whatsapp");
    let delivered = false;
    if (whatsappSid) {
      const viaWhatsApp = await sendWhatsApp({
        to: digits,
        message: messageText,
        contentSid: whatsappSid,
        contentVariables: { "1": code },
      }).catch(() => null);
      delivered = Boolean(viaWhatsApp?.success);
    }
    if (!delivered) {
      await sendTwilioSMS({ to: digits, message: messageText });
    }
  }

  return {
    success: true,
    message: "Código de verificação enviado! Digite os 6 dígitos para continuar.",
  };
}

/**
 * Valida o código OTP e efetua o login da sessão do responsável.
 */
export async function verifyFamilyOtp(
  rawPhone: string,
  code: string,
  cpf?: string,
): Promise<{ success: boolean; error?: string; requiresCpf?: boolean }> {
  const digits = normalizeDigits(rawPhone);
  const cleanCode = code.trim();

  if (!digits || cleanCode.length !== 6) {
    return { success: false, error: "Preencha o telefone e o código de 6 dígitos." };
  }

  const admin = createAdminClient();

  // Buscar último OTP ativo para o número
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

  // Checar expiração ou limite de tentativas
  if (new Date(otp.expires_at) < new Date() || otp.attempts >= OTP_MAX_ATTEMPTS) {
    return {
      success: false,
      error: "Código expirado ou limite de tentativas excedido. Solicite um novo código.",
    };
  }

  // Validar o código digitado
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

  // Marcar código como utilizado
  await admin.from("family_otp_codes").update({ used: true }).eq("id", otp.id);

  // Buscar dados da clínica vinculada ao paciente
  const { data: patient } = await admin
    .from("patients")
    .select("clinic_id")
    .eq("id", guardian.patient_id)
    .single();

  if (!patient) {
    return { success: false, error: "Paciente vinculado não encontrado." };
  }

  let email = guardian.email
    ? guardian.email.toLowerCase().trim()
    : `responsavel_${digits}@familia.clinica.local`;

  // Senha da conta de auth: aleatória a cada login e nunca guardada. Antes era montada com telefone +
  // clinic_id (derivável), o que dava login sem OTP a quem soubesse o telefone. O OTP acima é a única
  // prova de identidade; a senha só existe para abrir esta sessão e já nasce descartada.
  const secretPassword = generateSessionPassword();

  let targetUserId = guardian.profile_id;

  // Se não possuir profile_id ou usuário auth, obter ou criar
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

    // Criar perfil em `profiles` se não existir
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

    // Vincular `profile_id` na tabela `guardians`
    await admin
      .from("guardians")
      .update({ profile_id: targetUserId, portal_enabled: true })
      .eq("id", guardian.id);

    // Conceder permissão na tabela `patient_access` se necessário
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

  // Efetuar o login do cliente na sessão da requisição Next.js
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
