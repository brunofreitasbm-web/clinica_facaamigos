// Mocks dos módulos pesados (WhatsApp, IA, fila, rascunhos) usados por app/recepcao/atendimento/actions.ts.
import { mock } from "node:test";
import { installCommonMocks } from "./recepcao-actions-fake.ts";

type SendResult = { success: boolean; messageId?: string; error?: string; errorCode?: number };

function fresh() {
  return {
    sendCalls: [] as Record<string, unknown>[],
    sendResult: { success: true, messageId: "SM1" } as SendResult,
    templates: {} as Record<string, string>,
    windowClosedCodes: [63016, 63024],
    llmConfigured: true,
    llmCalls: [] as Record<string, unknown>[],
    llmResult: { success: true, text: "{}" } as { success: boolean; text?: string },
    llmThrows: null as unknown,
    draftBotCalls: [] as unknown[][],
    draftBotResult: { id: "d1", created: false } as { id: string; created: boolean } | null,
    nonPatient: null as null | { id: string; reason: string; markedAt: string },
    singleDraftCalls: [] as unknown[][],
    singleDraft: null as unknown,
    menuCalls: [] as Record<string, unknown>[],
    menuResult: { success: true } as { success: boolean; error?: string; errorCode?: number },
    interessadoCalls: [] as unknown[],
    interessadoResult: { success: true, patientId: "p1" } as { success: boolean; patientId?: string; error?: string },
    download: (async () => null) as (url: string) => Promise<{ buffer: Buffer; mime: string } | null>,
    downloadCalls: [] as string[],
    processCalls: [] as unknown[],
    processThrows: null as unknown,
    onProcess: null as null | (() => void),
    extractionCalls: [] as unknown[][],
    extractionResult: { success: false } as { success: boolean; result?: unknown },
    extractionThrows: null as unknown,
  };
}

export const am = fresh();

export function resetAtendimentoMocks() {
  Object.assign(am, fresh());
}

/** Registra todos os mocks. Chamar antes de importar app/recepcao/atendimento/actions. */
export function installAtendimentoMocks() {
  installCommonMocks();
  mock.module("@/lib/twilio", {
    namedExports: {
      buildMessagePreview: (body: string | null | undefined, hasMedia = false) => {
        const trimmed = (body ?? "").replace(/\s+/g, " ").trim();
        if (!trimmed) return hasMedia ? "[mídia]" : "";
        return trimmed.length > 120 ? `${trimmed.slice(0, 120)}…` : trimmed;
      },
    },
  });
  mock.module("@/lib/whatsapp", {
    namedExports: {
      sendWhatsApp: async (args: Record<string, unknown>) => {
        am.sendCalls.push(args);
        return am.sendResult;
      },
      getWhatsAppTemplateForCategory: (category: string) => am.templates[category] ?? null,
      isWhatsAppWindowClosedError: (code: number | undefined) => code !== undefined && am.windowClosedCodes.includes(code),
    },
  });
  mock.module("@/lib/chat-llm", {
    namedExports: {
      isChatAiConfigured: () => am.llmConfigured,
      generateChatResponse: async (args: Record<string, unknown>) => {
        am.llmCalls.push(args);
        if (am.llmThrows) throw am.llmThrows;
        return am.llmResult;
      },
    },
  });
  mock.module("@/lib/registration-drafts-bot", {
    namedExports: {
      findOrCreateOpenWhatsappDraft: async (...a: unknown[]) => {
        am.draftBotCalls.push(a.slice(1));
        return am.draftBotResult;
      },
    },
  });
  mock.module("@/lib/non-patient-contacts", { namedExports: { getNonPatientMark: async () => am.nonPatient } });
  mock.module("@/lib/reception-queue", {
    namedExports: {
      getSingleRegistrationDraft: async (...a: unknown[]) => {
        am.singleDraftCalls.push(a.slice(1));
        return am.singleDraft;
      },
    },
  });
  mock.module("@/lib/welcome-menu", {
    namedExports: {
      sendMainMenuNow: async (args: Record<string, unknown>) => {
        am.menuCalls.push(args);
        return am.menuResult;
      },
    },
  });
  mock.module("@/app/recepcao/actions", {
    namedExports: {
      createInteressadoAction: async (input: unknown) => {
        am.interessadoCalls.push(input);
        return am.interessadoResult;
      },
    },
  });
  mock.module("@/lib/registration-drafts-ingest", {
    namedExports: {
      downloadTwilioMedia: async (url: string) => {
        am.downloadCalls.push(url);
        return am.download(url);
      },
      extensionFor: (mime: string) => (mime === "application/pdf" ? "pdf" : mime === "image/png" ? "png" : "jpg"),
    },
  });
  mock.module("@/lib/registration-drafts-process", {
    namedExports: {
      claimAndProcessDrafts: async (opts: unknown) => {
        am.processCalls.push(opts);
        am.onProcess?.();
        if (am.processThrows) throw am.processThrows;
      },
    },
  });
  mock.module("@/lib/document-extraction", {
    namedExports: {
      extractRegistrationFromFiles: async (...a: unknown[]) => {
        am.extractionCalls.push(a);
        if (am.extractionThrows) throw am.extractionThrows;
        return am.extractionResult;
      },
    },
  });
}
