import { supabase } from './supabase';

export interface StoreMetaIntegration {
  id?: string;
  tenantId: string;
  isConnected: boolean;
  metaAppId: string;
  metaUserName?: string | null;
  fbPageId?: string | null;
  fbPageName?: string | null;
  instagramAccountId?: string | null;
  instagramUsername?: string | null;
  whatsappPhoneNumber?: string | null;
  captureInstagramComments: boolean;
  captureInstagramDirects: boolean;
  captureFacebookComments: boolean;
  captureFacebookMessages: boolean;
  captureWhatsappMessages: boolean;
  webhookSubscribed?: boolean;
  webhookVerifiedAt?: string | null;
  tokenExpiresAt?: string | null;
  lastWebhookError?: string | null;
  lastSyncAt?: string | null;
  leadsGeneratedCount: number;
}

export interface MetaAvailablePage {
  id: string;
  name: string;
  instagramAccountId?: string | null;
  instagramUsername?: string | null;
}

// Credenciais públicas de OAuth (APP_SECRET fica exclusivamente nos Secrets do servidor Supabase)
export const META_CONFIG = {
  APP_ID: '1698100808353020',
  GRAPH_VERSION: 'v21.0',
  WEBHOOK_URL: 'https://inqgxjdvuizsdtolrwfb.supabase.co/functions/v1/meta-webhook',
  WEBHOOK_VERIFY_TOKEN: 'planejafacil_meta_webhook_2026',
  REQUIRED_PERMISSIONS: [
    'pages_show_list',
    'pages_read_engagement',
    'pages_messaging',
    'instagram_basic',
    'instagram_manage_comments',
    'instagram_manage_messages',
  ],
};

export function getMetaOAuthRedirectUri(): string {
  if (typeof window === 'undefined') return 'https://www.useplanejafacil.com/';
  return `${window.location.origin}/`;
}

export function buildMetaOAuthUrl(tenantId: string): string {
  const redirectUri = getMetaOAuthRedirectUri();
  const statePayload = btoa(JSON.stringify({ source: 'planejafacil_meta', tenantId }));
  const url = new URL(`https://www.facebook.com/${META_CONFIG.GRAPH_VERSION}/dialog/oauth`);
  url.searchParams.set('client_id', META_CONFIG.APP_ID);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('state', statePayload);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', META_CONFIG.REQUIRED_PERMISSIONS.join(','));
  return url.toString();
}

export function parseMetaOAuthCallbackFromUrl(): {
  code: string;
  tenantId: string;
  error?: string;
} | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const stateRaw = params.get('state');
  if (!stateRaw) return null;

  try {
    const parsed = JSON.parse(atob(stateRaw));
    if (parsed?.source !== 'planejafacil_meta' || !parsed?.tenantId) {
      return null;
    }
    const err = params.get('error_description') || params.get('error') || undefined;
    const code = params.get('code') || '';
    if (!code && !err) return null;
    return { code, tenantId: String(parsed.tenantId), error: err };
  } catch {
    return null;
  }
}

export async function getStoreMetaIntegration(tenantId: string): Promise<StoreMetaIntegration> {
  const defaultIntegration: StoreMetaIntegration = {
    tenantId,
    isConnected: false,
    metaAppId: META_CONFIG.APP_ID,
    captureInstagramComments: true,
    captureInstagramDirects: true,
    captureFacebookComments: true,
    captureFacebookMessages: true,
    captureWhatsappMessages: true,
    webhookSubscribed: false,
    leadsGeneratedCount: 0,
  };

  try {
    const { data, error } = await supabase
      .from('store_meta_integrations')
      .select('*')
      .eq('tenant_id', tenantId)
      .maybeSingle();

    if (error || !data) {
      return defaultIntegration;
    }

    return {
      id: data.id,
      tenantId: data.tenant_id,
      isConnected: !!data.is_connected,
      metaAppId: data.meta_app_id || META_CONFIG.APP_ID,
      metaUserName: data.meta_user_name,
      fbPageId: data.fb_page_id,
      fbPageName: data.fb_page_name,
      instagramAccountId: data.instagram_account_id,
      instagramUsername: data.instagram_username,
      whatsappPhoneNumber: data.whatsapp_phone_number,
      captureInstagramComments: data.capture_instagram_comments ?? true,
      captureInstagramDirects: data.capture_instagram_directs ?? true,
      captureFacebookComments: data.capture_facebook_comments ?? true,
      captureFacebookMessages: data.capture_facebook_messages ?? true,
      captureWhatsappMessages: data.capture_whatsapp_messages ?? true,
      webhookSubscribed: !!data.webhook_subscribed,
      webhookVerifiedAt: data.webhook_verified_at,
      tokenExpiresAt: data.token_expires_at,
      lastWebhookError: data.last_webhook_error,
      lastSyncAt: data.last_sync_at,
      leadsGeneratedCount: data.leads_generated_count || 0,
    };
  } catch {
    return defaultIntegration;
  }
}

export async function saveStoreMetaIntegration(
  integration: StoreMetaIntegration
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from('store_meta_integrations')
      .upsert(
        {
          tenant_id: integration.tenantId,
          is_connected: integration.isConnected,
          meta_app_id: META_CONFIG.APP_ID,
          fb_page_id: integration.fbPageId,
          fb_page_name: integration.fbPageName,
          instagram_account_id: integration.instagramAccountId,
          instagram_username: integration.instagramUsername,
          whatsapp_phone_number: integration.whatsappPhoneNumber,
          capture_instagram_comments: integration.captureInstagramComments,
          capture_instagram_directs: integration.captureInstagramDirects,
          capture_facebook_comments: integration.captureFacebookComments,
          capture_facebook_messages: integration.captureFacebookMessages,
          capture_whatsapp_messages: integration.captureWhatsappMessages,
          last_sync_at: integration.isConnected ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'tenant_id' }
      );

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro ao salvar integração.' };
  }
}

export async function exchangeMetaOAuthCode(
  tenantId: string,
  code: string,
  redirectUri: string
): Promise<{
  success: boolean;
  autoConnected?: boolean;
  pages?: MetaAvailablePage[];
  connectedPage?: {
    fbPageId: string;
    fbPageName: string;
    instagramAccountId?: string | null;
    instagramUsername?: string | null;
    webhookSubscribed: boolean;
    webhookWarning?: string | null;
  };
  error?: string;
}> {
  try {
    const { data, error } = await supabase.functions.invoke('meta-oauth', {
      body: {
        action: 'exchange_code',
        tenantId,
        code,
        redirectUri,
      },
    });
    if (error) {
      return { success: false, error: error.message || 'Falha ao conectar com a Meta.' };
    }
    if (!data?.success) {
      return { success: false, error: data?.error || 'Não foi possível concluir a autenticação Meta.' };
    }
    return data;
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro ao comunicar com o servidor OAuth Meta.' };
  }
}

export async function selectMetaPage(
  tenantId: string,
  fbPageId: string,
  whatsappPhoneNumber?: string
): Promise<{
  success: boolean;
  connectedPage?: {
    fbPageId: string;
    fbPageName: string;
    instagramAccountId?: string | null;
    instagramUsername?: string | null;
    webhookSubscribed: boolean;
    webhookWarning?: string | null;
  };
  error?: string;
}> {
  try {
    const { data, error } = await supabase.functions.invoke('meta-oauth', {
      body: {
        action: 'select_page',
        tenantId,
        fbPageId,
        whatsappPhoneNumber,
      },
    });
    if (error) {
      return { success: false, error: error.message || 'Falha ao vincular página.' };
    }
    if (!data?.success) {
      return { success: false, error: data?.error || 'Falha ao vincular página selecionada.' };
    }
    return data;
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro ao vincular página Meta.' };
  }
}

export async function disconnectMetaIntegration(
  tenantId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { data, error } = await supabase.functions.invoke('meta-oauth', {
      body: {
        action: 'disconnect',
        tenantId,
      },
    });
    if (error) return { success: false, error: error.message };
    return { success: !!data?.success, error: data?.error };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro ao desconectar integração Meta.' };
  }
}

export async function simulateMetaLeadCapture(params: {
  tenantId: string;
  channel: 'instagram_comment' | 'instagram_direct' | 'facebook_comment' | 'facebook_message' | 'whatsapp';
  authorName: string;
  authorContact?: string;
  messageContent: string;
  postReference?: string;
}): Promise<{ success: boolean; leadId?: string; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('process_meta_webhook_lead', {
      p_tenant_id: params.tenantId,
      p_channel: params.channel,
      p_author_name: params.authorName,
      p_author_contact: params.authorContact || '',
      p_message_content: params.messageContent,
      p_post_reference: params.postReference || null,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: data?.success || false, leadId: data?.lead_id, error: data?.error };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro ao processar simulação.' };
  }
}
