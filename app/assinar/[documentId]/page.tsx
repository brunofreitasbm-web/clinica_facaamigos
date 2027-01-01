"use client";

import { useEffect, useState, use } from "react";
import { 
  FileText, 
  ShieldCheck, 
  Smartphone, 
  Mail, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  Send, 
  Lock, 
  ArrowRight
} from "lucide-react";
import {
  getDocumentForSignature,
  sendSignatureOtpCode,
  confirmDocumentSignature,
  sendSignedDocumentEmail,
  type DocumentSignatureData,
} from "./signature-actions";
import { maskCpf } from "@/lib/pii-mask";
import { useBackLayers } from "@/lib/use-back-handler";

export default function DocumentSignaturePage({
  params: paramsPromise,
}: {
  params: Promise<{ documentId: string }>;
}) {
  const { documentId } = use(paramsPromise);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [docData, setDocData] = useState<DocumentSignatureData | null>(null);

  const [signerName, setSignerName] = useState("");
  const [signerCpf, setSignerCpf] = useState("");
  const [signerPhone, setSignerPhone] = useState("");

  const [otpStep, setOtpStep] = useState<"initial" | "sent" | "confirmed">("initial");


  // Botão/gesto voltar do celular volta ao passo inicial do código (mesma ação do botão da tela).
  useBackLayers([{ active: otpStep === "sent", back: () => setOtpStep("initial") }]);
  const [otpCode, setOtpCode] = useState("");
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpMessage, setOtpMessage] = useState<string | null>(null);

  const [signatureResult, setSignatureResult] = useState<{
    signedAt: string;
    documentHash: string;
    validationCode: string;
  } | null>(null);

  const [emailLoading, setEmailLoading] = useState(false);
  const [emailSuccess, setEmailSuccess] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  useEffect(() => {
    async function loadDoc() {
      setLoading(true);
      const res = await getDocumentForSignature(documentId);
      if (!res.success || !res.data) {
        setError(res.error || "Não foi possível carregar o documento.");
      } else {
        setDocData(res.data);

        if (res.data.isSigned && res.data.signatureDetails) {
          setOtpStep("confirmed");
          setSignatureResult({
            signedAt: res.data.signatureDetails.signedAt,
            documentHash: res.data.signatureDetails.documentHash,
            validationCode: res.data.signatureDetails.validationCode,
          });
          if (res.data.signatureDetails.emailSentTo) {
            setEmailSuccess(`Cópia enviada para ${res.data.signatureDetails.emailSentTo}`);
          }
        }
      }
      setLoading(false);
    }
    loadDoc();
  }, [documentId]);

  const handleRequestOtp = async () => {
    if (!signerName.trim()) {
      setOtpError("Por favor, preencha o nome completo do responsável.");
      return;
    }
    if (!signerCpf.trim() || signerCpf.replace(/\D/g, "").length !== 11) {
      setOtpError("Informe um CPF válido com 11 dígitos.");
      return;
    }
    if (!signerPhone.trim()) {
      setOtpError("Informe um telefone de celular válido para receber o código.");
      return;
    }

    setOtpLoading(true);
    setOtpError(null);

    const res = await sendSignatureOtpCode(documentId, signerPhone);
    setOtpLoading(false);

    if (!res.success) {
      setOtpError(res.error || "Falha ao enviar código OTP. Verifique o telefone.");
    } else {
      setOtpStep("sent");
      setOtpMessage(res.message || "Código enviado com sucesso! Confira seu WhatsApp ou e-mail.");
    }
  };

  const handleConfirmSignature = async () => {
    if (otpCode.trim().length !== 6) {
      setOtpError("Digite os 6 dígitos do código de verificação recebido.");
      return;
    }

    setOtpLoading(true);
    setOtpError(null);

    const res = await confirmDocumentSignature({
      documentId,
      rawPhone: signerPhone,
      otpCode,
      signerName,
      signerCpf,
    });

    setOtpLoading(false);

    if (!res.success || !res.signatureDetails) {
      setOtpError(res.error || "Código de verificação incorreto ou expirado.");
    } else {
      setOtpStep("confirmed");
      setSignatureResult(res.signatureDetails);
    }
  };

  const handleSendEmail = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    setEmailLoading(true);
    setEmailError(null);
    setEmailSuccess(null);

    // O destino é o e-mail cadastrado do responsável; o servidor não aceita endereço digitado.
    const res = await sendSignedDocumentEmail({ documentId });

    setEmailLoading(false);

    if (!res.success) {
      setEmailError(res.error || "Não foi possível enviar o e-mail no momento.");
    } else {
      setEmailSuccess(res.message || "Cópia enviada com sucesso!");
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-paper text-ink flex flex-col items-center justify-center p-6">
        <Loader2 className="w-10 h-10 text-status-positive-text animate-spin mb-4" />
        <p className="text-ink-faint font-medium text-lg">Carregando documento da clínica...</p>
      </div>
    );
  }

  if (error || !docData) {
    return (
      <div className="min-h-screen bg-paper text-ink flex flex-col items-center justify-center p-6">
        <div className="bg-white border border-status-negative p-8 rounded-2xl max-w-md text-center shadow-lg">
          <AlertCircle className="w-14 h-14 text-status-negative-text mx-auto mb-4" />
          <h2 className="text-2xl font-bold mb-2 text-status-negative-text">Documento Indisponível</h2>
          <p className="text-ink-faint mb-6">{error || "Não foi possível localizar o termo solicitado."}</p>
          <a
            href="/"
            className="btn btn-secondary inline-flex"
          >
            Voltar ao Início
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper text-ink font-sans antialiased pb-16">
      <header className="bg-white border-b border-paper-line sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-chart flex items-center justify-center">
              <ShieldCheck className="w-6 h-6 text-white stroke-[2.5]" />
            </div>
            <div>
              <h1 className="font-extrabold text-lg text-ink tracking-tight flex items-center gap-2">
                Clínica Faça Amigos
                <span className="bg-status-positive-soft text-status-positive-text text-xs px-2 py-0.5 rounded-full border border-status-positive font-semibold">
                  Portal Seguro
                </span>
              </h1>
              <p className="text-xs text-ink-faint">Assinatura Eletrônica de Documentos Terapêuticos</p>
            </div>
          </div>
          <div className="hidden sm:flex items-center gap-2 text-xs text-status-positive-text bg-status-positive-soft border border-status-positive px-3 py-1.5 rounded-lg">
            <Lock className="w-3.5 h-3.5" />
            <span>Código por WhatsApp ou e-mail</span>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pt-8">
        <div className="bg-white border border-paper-line rounded-2xl p-6 mb-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="inline-block bg-chart-soft text-chart-strong text-xs font-semibold px-3 py-1 rounded-md border border-chart uppercase tracking-wider mb-2">
                {docData.category}
              </span>
              <h2 className="text-xl sm:text-2xl font-bold text-ink leading-snug">
                {docData.title}
              </h2>
              <p className="text-ink-faint text-sm mt-1">
                Paciente: <strong className="text-ink">{docData.patientName}</strong>
              </p>
            </div>
            <div className="text-left sm:text-right border-t sm:border-t-0 pt-3 sm:pt-0 border-paper-line">
              <p className="text-xs text-ink-faint">Data de Emissão</p>
              <p className="text-sm font-semibold text-ink">
                {new Date(docData.uploadedAt).toLocaleDateString("pt-BR")}
              </p>
            </div>
          </div>
        </div>

        <div className="bg-white border border-paper-line rounded-2xl overflow-hidden mb-8">
          <div className="bg-paper border-b border-paper-line px-6 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2 text-ink-faint font-semibold text-sm">
              <FileText className="w-4 h-4 text-status-positive-text" />
              <span>Conteúdo do Termo de Consentimento</span>
            </div>
            <span className="text-xs text-ink-faint">Role para ler na íntegra</span>
          </div>

          <div className="p-6 max-h-[380px] overflow-y-auto font-mono text-sm leading-relaxed text-ink-faint whitespace-pre-wrap">
            {docData.content}
          </div>
        </div>

        <div className="bg-white border border-status-positive rounded-2xl p-6 sm:p-8 relative overflow-hidden">

          {/* CASO 1: AINDA NÃO ASSINADO - PREENCHIMENTO E OTP */}
          {otpStep !== "confirmed" && (
            <div>
              <div className="flex items-center gap-3 mb-6">
                <div className="w-10 h-10 rounded-xl bg-status-positive-soft border border-status-positive flex items-center justify-center text-status-positive-text">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-ink">Assinar Eletronicamente</h3>
                  <p className="text-xs text-ink-faint">
                    Insira os dados do responsável legal para receber o código de confirmação no celular.
                  </p>
                </div>
              </div>

              {otpError && (
                <div className="bg-status-negative-soft border border-status-negative text-status-negative-text text-sm p-4 rounded-xl mb-6 flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-status-negative-text shrink-0 mt-0.5" />
                  <div>{otpError}</div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                <div>
                  <label className="block text-xs font-semibold text-ink-faint mb-1.5">
                    Nome Completo do Responsável *
                  </label>
                  <input
                    type="text"
                    value={signerName}
                    onChange={(e) => setSignerName(e.target.value)}
                    placeholder="Ex: Maria da Silva"
                    disabled={otpStep === "sent"}
                    className="input w-full"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink-faint mb-1.5">
                    CPF do Responsável *
                  </label>
                  <input
                    type="text"
                    value={signerCpf}
                    inputMode="numeric"
                    autoComplete="off"
                    onChange={(e) => setSignerCpf(e.target.value)}
                    placeholder="000.000.000-00"
                    disabled={otpStep === "sent"}
                    className="input w-full"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink-faint mb-1.5">
                    Celular (WhatsApp) *
                  </label>
                  <input
                    type="text"
                    value={signerPhone}
                    inputMode="tel"
                    autoComplete="tel"
                    onChange={(e) => setSignerPhone(e.target.value)}
                    placeholder="(11) 99999-8888"
                    disabled={otpStep === "sent"}
                    className="input w-full"
                  />
                </div>
              </div>

              {otpStep === "initial" && (
                <button
                  type="button"
                  onClick={handleRequestOtp}
                  disabled={otpLoading}
                  className="btn btn-primary w-full"
                >
                  {otpLoading ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>Gerando código de verificação...</span>
                    </>
                  ) : (
                    <>
                      <span>Enviar Código de Confirmação no Celular</span>
                      <ArrowRight className="w-5 h-5" />
                    </>
                  )}
                </button>
              )}

              {otpStep === "sent" && (
                <div className="bg-white border border-status-positive p-6 rounded-2xl">
                  {otpMessage && (
                    <p className="text-xs text-status-positive-text mb-4 bg-status-positive-soft border border-status-positive p-3 rounded-lg flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-status-positive-text shrink-0" />
                      {otpMessage}
                    </p>
                  )}

                  <label className="block text-sm font-semibold text-ink mb-2">
                    Digite o Código de 6 Dígitos Recebido:
                  </label>

                  <div className="flex flex-col sm:flex-row items-center gap-3">
                    <input
                      type="text"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                      placeholder="123456"
                      className="input w-full sm:w-48 text-center font-mono text-2xl font-bold tracking-[0.3em]"
                    />

                    <button
                      type="button"
                      onClick={handleConfirmSignature}
                      disabled={otpLoading || otpCode.length !== 6}
                      className="btn btn-primary w-full sm:flex-1"
                    >
                      {otpLoading ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin" />
                          <span>Validando Assinatura...</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-5 h-5" />
                          <span>Confirmar e Assinar Documento</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="mt-4 flex items-center justify-between text-xs text-ink-faint">
                    <button
                      type="button"
                      onClick={() => setOtpStep("initial")}
                      className="btn btn-link"
                    >
                      Alterar dados ou telefone
                    </button>
                    <span>Código expira em 5 minutos</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* CASO 2: ASSINATURA CONFIRMADA COM SUCESSO - SELO E OPÇÃO DE E-MAIL */}
          {otpStep === "confirmed" && signatureResult && (
            <div>
              <div className="bg-status-positive-soft border border-status-positive p-6 rounded-2xl mb-8 relative">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-12 h-12 rounded-2xl bg-white border border-status-positive flex items-center justify-center text-status-positive-text">
                    <CheckCircle2 className="w-7 h-7" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-status-positive-text">
                      Documento Assinado com Sucesso!
                    </h3>
                    <p className="text-xs text-status-positive-text">
                      Autenticação válida registrada no Prontuário Único Unificado.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono bg-white p-4 rounded-xl border border-status-positive">
                  <div>
                    <span className="text-ink-faint block">Assinado por:</span>
                    <strong className="text-ink text-sm font-sans">{signerName}</strong>
                    <span className="text-ink-faint block mt-1">CPF: {maskCpf(signerCpf)}</span>
                  </div>
                  <div>
                    <span className="text-ink-faint block">Data e Hora exatas:</span>
                    <strong className="text-ink text-sm font-sans">
                      {new Date(signatureResult.signedAt).toLocaleString("pt-BR")}
                    </strong>
                    <span className="text-ink-faint block mt-1">
                      Código: {signatureResult.validationCode}
                    </span>
                  </div>
                  <div className="sm:col-span-2 border-t border-paper-line pt-2 text-[11px] text-ink-faint break-all">
                    <span>Hash SHA-256 da Assinatura: </span>
                    <span className="text-status-positive-text">{signatureResult.documentHash}</span>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-paper-line p-6 rounded-2xl">
                <div className="flex items-center gap-3 mb-3">
                  <Mail className="w-5 h-5 text-chart" />
                  <h4 className="text-base font-bold text-ink">
                    Deseja receber uma cópia assinada no seu e-mail?
                  </h4>
                </div>

                <p className="text-xs text-ink-faint mb-4">
                  Digite seu e-mail abaixo e pressione <kbd className="bg-paper text-ink border border-paper-line px-1.5 py-0.5 rounded text-[10px]">Enter</kbd> para receber o comprovante em PDF imediatamente.
                </p>

                {emailSuccess && (
                  <div className="bg-status-positive-soft border border-status-positive text-status-positive-text text-xs p-3.5 rounded-xl mb-4 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-status-positive-text shrink-0" />
                    <span>{emailSuccess}</span>
                  </div>
                )}

                {emailError && (
                  <div className="bg-status-negative-soft border border-status-negative text-status-negative-text text-xs p-3.5 rounded-xl mb-4 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-status-negative-text shrink-0" />
                    <span>{emailError}</span>
                  </div>
                )}

                <form onSubmit={handleSendEmail} className="flex flex-col sm:flex-row items-center gap-3">
                  <p className="w-full sm:flex-1 text-sm text-ink-faint">
                    A cópia vai para o e-mail cadastrado na clínica.
                  </p>
                  <button
                    type="submit"
                    disabled={emailLoading}
                    className="btn btn-primary w-full sm:w-auto"
                  >
                    {emailLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        <span>Enviar por E-mail</span>
                      </>
                    )}
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
