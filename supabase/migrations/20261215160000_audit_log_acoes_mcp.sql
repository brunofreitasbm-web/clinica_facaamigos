-- MCP da clínica: libera no audit_log as ações gravadas pelas ferramentas de escrita e de envio.
-- Sem isto, o CHECK audit_log_action_check recusa o registro e as ferramentas (que gravam o log ANTES, falha fechada)
-- respondem "não consegui gravar". Mantém todas as ações que já existiam e acrescenta as 4 do MCP.
-- NÃO aplicada em produção: aplicar é ação separada pedida pelo dono do projeto.

alter table public.audit_log drop constraint if exists audit_log_action_check;

alter table public.audit_log add constraint audit_log_action_check check (
  action = any (array[
    'INSERT', 'UPDATE', 'DELETE', 'download',
    'draft_validated', 'draft_rejected', 'draft_extracted',
    'intake_batch_uploaded', 'intake_batch_extracted', 'intake_lead_approved', 'intake_contact_sent',
    'intake_docs_approved', 'intake_docs_rejected', 'intake_lead_scheduled', 'intake_lead_cancelled',
    'grupoib_sync_access_email_sent', 'grupoib_sync_access_email_failed', 'grupoib_sync_role_pending_review',
    'staff_password_reset', 'staff_signature_pin_reset',
    'google_calendar_event_created', 'google_calendar_event_updated', 'google_calendar_event_cancelled',
    'google_calendar_sync_failed', 'google_calendar_token_refresh_failed',
    'receipt_generated', 'receipt_sent',
    'patient_auto_discharged', 'patient_reactivated',
    'acolhimento_status_changed', 'lead_registered', 'lead_enriched', 'MERGE',
    -- MCP (fases 2 e 3)
    'mcp_registrar_interessado', 'mcp_atualizar_interessado', 'mcp_confirmar_presenca', 'mcp_cobrar_documento_whatsapp'
  ]::text[])
);
