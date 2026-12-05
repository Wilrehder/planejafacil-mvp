import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const GRAPH_VERSION = "v21.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function verifyTenantAccess(
  adminClient: ReturnType<typeof createClient>,
  userId: string,
  tenantId: string
): Promise<boolean> {
  const { data: userRow } = await adminClient
    .from("users")
    .select("role, tenant_id")
    .eq("id", userId)
    .maybeSingle();

  if (userRow?.role === "platform_admin") return true;
  if (
    userRow?.tenant_id === tenantId &&
    ["store_owner", "store_manager"].includes(userRow?.role || "")
  ) {
    return true;
  }

  const { data: memberRow } = await adminClient
    .from("store_members")
    .select("role")
    .eq("user_id", userId)
    .eq("tenant_id", tenantId)
    .eq("is_active", true)
    .maybeSingle();

  return ["store_owner", "store_manager"].includes(memberRow?.role || "");
}

async function subscribePageWebhook(
  pageId: string,
  pageAccessToken: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const url = `${GRAPH_BASE}/${encodeURIComponent(pageId)}/subscribed_apps`;
    const body = new URLSearchParams({
      subscribed_fields: "feed,messages,messaging_postbacks",
      access_token: pageAccessToken,
    });
    const res = await fetch(url, { method: "POST", body });
    const data = await res.json();
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error?.message || "Falha ao inscrever webhook na página." };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Erro de rede ao inscrever webhook." };
  }
}

async function connectSelectedPage(
  adminClient: ReturnType<typeof createClient>,
  tenantId: string,
  metaAppId: string,
  metaUserId: string | null,
  metaUserName: string | null,
  userAccessToken: string,
  tokenExpiresAt: string | null,
  page: {
    id: string;
    name: string;
    access_token: string;
    instagram_business_account?: { id: string; username?: string };
  },
  whatsappPhoneNumber?: string
) {
  const igId = page.instagram_business_account?.id || null;
  const igUsername = page.instagram_business_account?.username
    ? `@${page.instagram_business_account.username.replace(/^@/, "")}`
    : null;

  const subRes = await subscribePageWebhook(page.id, page.access_token);

  // Salvar credenciais na tabela segura service_role-only
  const { error: credErr } = await adminClient.from("store_meta_credentials").upsert(
    {
      tenant_id: tenantId,
      meta_user_id: metaUserId,
      user_access_token: userAccessToken,
      page_access_token: page.access_token,
      fb_page_id: page.id,
      instagram_account_id: igId,
      token_expires_at: tokenExpiresAt,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "tenant_id" }
  );
  if (credErr) throw new Error(`Erro ao salvar credenciais Meta: ${credErr.message}`);

  // Salvar metadados públicos em store_meta_integrations
  const { error: intErr } = await adminClient.from("store_meta_integrations").upsert(
    {
      tenant_id: tenantId,
      is_connected: true,
      meta_app_id: metaAppId,
      meta_user_name: metaUserName,
      fb_page_id: page.id,
      fb_page_name: page.name,
      instagram_account_id: igId,
      instagram_username: igUsername,
      whatsapp_phone_number: whatsappPhoneNumber || null,
      webhook_subscribed: subRes.ok,
      webhook_verified_at: subRes.ok ? new Date().toISOString() : null,
      token_expires_at: tokenExpiresAt,
      last_webhook_error: subRes.ok ? null : subRes.error || null,
      last_sync_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "tenant_id" }
  );
  if (intErr) throw new Error(`Erro ao salvar integração Meta: ${intErr.message}`);

  return {
    fbPageId: page.id,
    fbPageName: page.name,
    instagramAccountId: igId,
    instagramUsername: igUsername,
    webhookSubscribed: subRes.ok,
    webhookWarning: subRes.ok ? null : subRes.error,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const metaAppId = Deno.env.get("META_APP_ID") || "1113302228332124";
    const metaAppSecret = Deno.env.get("META_APP_SECRET") || "";

    const authHeader = req.headers.get("Authorization") || "";
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: authData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !authData?.user) {
      return jsonResponse({ success: false, error: "Usuário não autenticado." }, 401);
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);
    const body = await req.json();
    const { action, tenantId } = body || {};

    if (!tenantId) {
      return jsonResponse({ success: false, error: "tenantId é obrigatório." }, 400);
    }

    const allowed = await verifyTenantAccess(adminClient, authData.user.id, tenantId);
    if (!allowed) {
      return jsonResponse({ success: false, error: "Acesso negado para gerenciar integração Meta desta loja." }, 403);
    }

    // 1. Trocar authorization code da Meta por Long-Lived Token e listar páginas
    if (action === "exchange_code") {
      const { code, redirectUri } = body;
      if (!code || !redirectUri) {
        return jsonResponse({ success: false, error: "code e redirectUri são obrigatórios." }, 400);
      }
      if (!metaAppSecret) {
        return jsonResponse({ success: false, error: "META_APP_SECRET não configurado no servidor." }, 500);
      }

      // 1a. Short-lived token
      const tokenUrl = new URL(`${GRAPH_BASE}/oauth/access_token`);
      tokenUrl.searchParams.set("client_id", metaAppId);
      tokenUrl.searchParams.set("client_secret", metaAppSecret);
      tokenUrl.searchParams.set("redirect_uri", redirectUri);
      tokenUrl.searchParams.set("code", code);

      const tokenRes = await fetch(tokenUrl.toString());
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData?.access_token) {
        return jsonResponse({
          success: false,
          error: tokenData?.error?.message || "Falha ao autenticar código OAuth na Meta.",
        }, 400);
      }

      // 1b. Long-lived token (~60 dias)
      let userAccessToken: string = tokenData.access_token;
      let expiresIn: number = tokenData.expires_in || 5184000;
      try {
        const longUrl = new URL(`${GRAPH_BASE}/oauth/access_token`);
        longUrl.searchParams.set("grant_type", "fb_exchange_token");
        longUrl.searchParams.set("client_id", metaAppId);
        longUrl.searchParams.set("client_secret", metaAppSecret);
        longUrl.searchParams.set("fb_exchange_token", userAccessToken);
        const longRes = await fetch(longUrl.toString());
        const longData = await longRes.json();
        if (longRes.ok && longData?.access_token) {
          userAccessToken = longData.access_token;
          if (longData.expires_in) expiresIn = longData.expires_in;
        }
      } catch {
        // mantém short-lived se exchange falhar
      }

      const tokenExpiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

      // 1c. Buscar dados do usuário e páginas gerenciadas + Instagram Business vinculado
      const meRes = await fetch(
        `${GRAPH_BASE}/me?fields=id,name&access_token=${encodeURIComponent(userAccessToken)}`
      );
      const meData = await meRes.json();

      const pagesRes = await fetch(
        `${GRAPH_BASE}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&access_token=${encodeURIComponent(userAccessToken)}`
      );
      const pagesData = await pagesRes.json();
      if (!pagesRes.ok) {
        return jsonResponse({
          success: false,
          error: pagesData?.error?.message || "Não foi possível listar as páginas do Facebook.",
        }, 400);
      }

      const pages = Array.isArray(pagesData?.data) ? pagesData.data : [];
      if (pages.length === 0) {
        return jsonResponse({
          success: false,
          error: "Nenhuma Página do Facebook encontrada nesta conta. Verifique se sua conta do Instagram está vinculada a uma Página do Facebook.",
        }, 400);
      }

      // Salva o user_access_token temporariamente para a etapa select_page
      await adminClient.from("store_meta_credentials").upsert(
        {
          tenant_id: tenantId,
          meta_user_id: meData?.id || null,
          user_access_token: userAccessToken,
          token_expires_at: tokenExpiresAt,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "tenant_id" }
      );

      const safePages = pages.map((p: any) => ({
        id: p.id,
        name: p.name,
        instagramAccountId: p.instagram_business_account?.id || null,
        instagramUsername: p.instagram_business_account?.username
          ? `@${p.instagram_business_account.username}`
          : null,
      }));

      // Se houver apenas 1 página, já conecta automaticamente!
      if (pages.length === 1) {
        const connected = await connectSelectedPage(
          adminClient,
          tenantId,
          metaAppId,
          meData?.id || null,
          meData?.name || null,
          userAccessToken,
          tokenExpiresAt,
          pages[0]
        );
        return jsonResponse({
          success: true,
          autoConnected: true,
          connectedPage: connected,
          pages: safePages,
        });
      }

      return jsonResponse({
        success: true,
        autoConnected: false,
        metaUserName: meData?.name || null,
        pages: safePages,
      });
    }

    // 2. Selecionar página específica quando o lojista gerencia várias páginas
    if (action === "select_page") {
      const { fbPageId, whatsappPhoneNumber } = body;
      if (!fbPageId) {
        return jsonResponse({ success: false, error: "fbPageId é obrigatório." }, 400);
      }

      const { data: cred } = await adminClient
        .from("store_meta_credentials")
        .select("*")
        .eq("tenant_id", tenantId)
        .maybeSingle();

      if (!cred?.user_access_token) {
        return jsonResponse({
          success: false,
          error: "Sessão OAuth expirada. Clique em 'Conectar com Facebook & Instagram' novamente.",
        }, 400);
      }

      const pagesRes = await fetch(
        `${GRAPH_BASE}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&access_token=${encodeURIComponent(cred.user_access_token)}`
      );
      const pagesData = await pagesRes.json();
      const targetPage = (pagesData?.data || []).find((p: any) => p.id === fbPageId);

      if (!targetPage) {
        return jsonResponse({ success: false, error: "Página selecionada não encontrada na conta Meta." }, 404);
      }

      const connected = await connectSelectedPage(
        adminClient,
        tenantId,
        metaAppId,
        cred.meta_user_id || null,
        null,
        cred.user_access_token,
        cred.token_expires_at || null,
        targetPage,
        whatsappPhoneNumber
      );

      return jsonResponse({
        success: true,
        connectedPage: connected,
      });
    }

    // 3. Desconectar integração
    if (action === "disconnect") {
      await adminClient.from("store_meta_credentials").delete().eq("tenant_id", tenantId);
      await adminClient
        .from("store_meta_integrations")
        .update({
          is_connected: false,
          webhook_subscribed: false,
          updated_at: new Date().toISOString(),
        })
        .eq("tenant_id", tenantId);

      return jsonResponse({ success: true, message: "Integração Meta desconectada." });
    }

    return jsonResponse({ success: false, error: "Ação inválida." }, 400);
  } catch (err: any) {
    console.error("[meta-oauth] erro:", err);
    return jsonResponse({ success: false, error: err?.message || "Erro interno no OAuth Meta." }, 500);
  }
});

