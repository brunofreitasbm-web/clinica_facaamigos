"use server";

import * as message from "./message-service";
import * as conversation from "./conversation-service";
import * as quickResponse from "./quick-response-service";
import * as leadRegister from "./lead-register-service";
import * as leadExtraction from "./lead-extraction-service";

export type { ExtractedLeadInfo, LeadDraftInfo } from "./lead-types";

export async function sendManualMessage(...args: Parameters<typeof message.sendManualMessage>) {
  return message.sendManualMessage(...args);
}
export async function sendTemplateMessage(...args: Parameters<typeof message.sendTemplateMessage>) {
  return message.sendTemplateMessage(...args);
}
export async function sendMenuToLead(...args: Parameters<typeof message.sendMenuToLead>) {
  return message.sendMenuToLead(...args);
}

export async function toggleBotActive(...args: Parameters<typeof conversation.toggleBotActive>) {
  return conversation.toggleBotActive(...args);
}
export async function assignConversation(...args: Parameters<typeof conversation.assignConversation>) {
  return conversation.assignConversation(...args);
}
export async function setConversationClosed(...args: Parameters<typeof conversation.setConversationClosed>) {
  return conversation.setConversationClosed(...args);
}
export async function updateConversationContactName(
  ...args: Parameters<typeof conversation.updateConversationContactName>
) {
  return conversation.updateConversationContactName(...args);
}
export async function saveConversationNote(...args: Parameters<typeof conversation.saveConversationNote>) {
  return conversation.saveConversationNote(...args);
}
export async function markConversationRead(...args: Parameters<typeof conversation.markConversationRead>) {
  return conversation.markConversationRead(...args);
}

export async function createQuickResponse(...args: Parameters<typeof quickResponse.createQuickResponse>) {
  return quickResponse.createQuickResponse(...args);
}
export async function updateQuickResponse(...args: Parameters<typeof quickResponse.updateQuickResponse>) {
  return quickResponse.updateQuickResponse(...args);
}
export async function deleteQuickResponse(...args: Parameters<typeof quickResponse.deleteQuickResponse>) {
  return quickResponse.deleteQuickResponse(...args);
}

export async function registerLeadAsInteressado(...args: Parameters<typeof leadRegister.registerLeadAsInteressado>) {
  return leadRegister.registerLeadAsInteressado(...args);
}

export async function extractLeadInfoFromChat(...args: Parameters<typeof leadExtraction.extractLeadInfoFromChat>) {
  return leadExtraction.extractLeadInfoFromChat(...args);
}
export async function openLeadPendency(...args: Parameters<typeof leadExtraction.openLeadPendency>) {
  return leadExtraction.openLeadPendency(...args);
}
export async function getLeadDraftByConversationId(
  ...args: Parameters<typeof leadExtraction.getLeadDraftByConversationId>
) {
  return leadExtraction.getLeadDraftByConversationId(...args);
}
