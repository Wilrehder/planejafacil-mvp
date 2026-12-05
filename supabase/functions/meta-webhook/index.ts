import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const GRAPH_BASE = "https://graph.facebook.com/v21.0";

async function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string
): Promise<boolean> {
  if (!appSecret || !signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }
  const expectedHex = signatureHeader.slice("sha256=".length).trim().toLowerCase();
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody));
  const computedHex = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  if (computedHex.length !== expectedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < computedHex.length; i++) {
    diff |= computedHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  return diff === 0;
}

async function resolveSenderProfile(
  senderId: string,
  pageAccessToken: string | null,
  isInstagram: boolean
): Promise<{ name: string; contact: string }> {
  if (!pageAccessToken || !senderId) {
    return {
      name: isInstagram ? `Cliente Instagram (${senderId.slice(-4)})` : `Cliente Facebook (${senderId.slice(-4)})`,
      contact: isInstagram ? `IG ID: ${senderId}` : `FB ID: ${senderId}`,
    };
  }
  try {
    const fields = isInstagram ? "name,username" : "first_name,last_name,name";
    const res = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(senderId)}?fields=${fields}&access_token=${encodeURIComponent(pageAccessToken)}`
    );
    if (res.ok) {
      const data = await res.json();
      const fullName =
        data.name ||
        [data.first_name, data.last_name].filter(Boolean).join(" ") ||
        (data.username ? `@${data.username}` : "");
      if (fullName) {
        return {
          name: fullName,
          contact: data.username ? `@${data.username}` : `Via ${isInstagram ? "Instagram" : "Facebook"}`,
        };
      }
    }
  } catch {
    // fallback silencioso
  }
  return {
    name: isInstagram ? `Cliente Instagram (${senderId.slice(-4)})` : `Cliente Facebook (${senderId.slice(-4)})`,
    contact: isInstagram ? `IG ID: ${senderId}` : `FB ID: ${senderId}`,
  };
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);

  // 1. Verificação oficial da Meta (GET Webhook Verification Challenge)
  if (req.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    const verifyToken = Deno.env.get("META_WEBHOOK_VERIFY_TOKEN") || "planejafacil_meta_webhook_2026";

    if (mode === "subscribe" && token === verifyToken && challenge) {
      return new Response(challenge, {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      });
    }
    return new Response("Forbidden", { status: 403 });
  }

  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  try {
    const rawBody = await req.text();
    const appSecret = Deno.env.get("META_APP_SECRET") || "";
    const sigHeader = req.headers.get("x-hub-signature-256");

    const validSig = await verifyMetaSignature(rawBody, sigHeader, appSecret);
    if (!validSig) {
      console.warn("[meta-webhook] Assinatura X-Hub-Signature-256 inválida.");
      return new Response("Invalid signature", { status: 401 });
    }

    const payload = JSON.parse(rawBody);
    const objectType: string = payload?.object || "";
    const entries: any[] = Array.isArray(payload?.entry) ? payload.entry : [];

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    for (const entry of entries) {
      const targetAccountId = String(entry?.id || "").trim();
      if (!targetAccountId) continue;

      // Localizar loja dona da Página do Facebook ou Conta Instagram Business
      const { data: integration } = await adminClient
        .from("store_meta_integrations")
        .select("*")
        .eq("is_connected", true)
        .or(`fb_page_id.eq.${targetAccountId},instagram_account_id.eq.${targetAccountId}`)
        .limit(1)
        .maybeSingle();

      if (!integration) {
        console.log(`[meta-webhook] Nenhuma loja ativa vinculada ao account_id=${targetAccountId}`);
        continue;
      }

      const { data: cred } = await adminClient
        .from("store_meta_credentials")
        .select("page_access_token")
        .eq("tenant_id", integration.tenant_id)
        .maybeSingle();
      const pageAccessToken = cred?.page_access_token || null;

      // A) Mensagens Diretas (Instagram Direct ou Facebook Messenger)
      if (Array.isArray(entry.messaging)) {
        const isIg = objectType === "instagram" || integration.instagram_account_id === targetAccountId;
        const channel = isIg ? "instagram_direct" : "facebook_message";
        const isEnabled = isIg
          ? integration.capture_instagram_directs !== false
          : integration.capture_facebook_messages !== false;

        if (isEnabled) {
          for (const msgEvent of entry.messaging) {
            if (msgEvent?.message?.is_echo) continue;
            const text = msgEvent?.message?.text?.trim();
            if (!text) continue;

            const senderId = String(msgEvent?.sender?.id || "");
            if (!senderId || senderId === targetAccountId) continue;

            const eventId = msgEvent?.message?.mid || `${channel}_${senderId}_${msgEvent?.timestamp || Date.now()}`;
            const profile = await resolveSenderProfile(senderId, pageAccessToken, isIg);

            const { data: rpcRes } = await adminClient.rpc("process_meta_webhook_lead", {
              p_tenant_id: integration.tenant_id,
              p_channel: channel,
              p_author_name: profile.name,
              p_author_contact: profile.contact,
              p_message_content: text,
              p_post_reference: isIg ? "Instagram Direct" : "Facebook Messenger",
              p_external_event_id: eventId,
            });

            await adminClient.from("webhook_events").insert({
              gateway_provider: "meta",
              event_id: eventId,
              event_type: channel,
              payload: msgEvent,
              status: rpcRes?.success ? "processed" : "error",
              processed_at: new Date().toISOString(),
              error_message: rpcRes?.success ? null : rpcRes?.error || null,
            });
          }
        }
      }

      // B) Comentários em Posts (Instagram Comments & Facebook Feed Comments)
      if (Array.isArray(entry.changes)) {
        for (const change of entry.changes) {
          const field = change?.field;
          const val = change?.value || {};

          // Instagram Comment
          if (field === "comments" && integration.capture_instagram_comments !== false) {
            const text = String(val?.text || "").trim();
            if (!text) continue;
            const fromUsername = val?.from?.username ? `@${val.from.username}` : "";
            const fromId = String(val?.from?.id || "");
            if (fromId && fromId === integration.instagram_account_id) continue; // ignora resposta da própria loja

            const eventId = `ig_comment_${val?.id || Date.now()}`;
            const authorName = fromUsername || `Cliente Instagram (${fromId.slice(-4) || "post"})`;

            const { data: rpcRes } = await adminClient.rpc("process_meta_webhook_lead", {
              p_tenant_id: integration.tenant_id,
              p_channel: "instagram_comment",
              p_author_name: authorName,
              p_author_contact: fromUsername || `IG ID: ${fromId}`,
              p_message_content: text,
              p_post_reference: val?.media?.id ? `Post IG ${val.media.id}` : "Comentário Instagram",
              p_external_event_id: eventId,
            });

            await adminClient.from("webhook_events").insert({
              gateway_provider: "meta",
              event_id: eventId,
              event_type: "instagram_comment",
              payload: change,
              status: rpcRes?.success ? "processed" : "error",
              processed_at: new Date().toISOString(),
              error_message: rpcRes?.success ? null : rpcRes?.error || null,
            });
          }

          // Facebook Page Feed Comment
          if (
            field === "feed" &&
            val?.item === "comment" &&
            val?.verb === "add" &&
            integration.capture_facebook_comments !== false
          ) {
            const text = String(val?.message || "").trim();
            if (!text) continue;
            const fromId = String(val?.from?.id || "");
            if (fromId && fromId === integration.fb_page_id) continue; // ignora comentário da própria página

            const eventId = `fb_comment_${val?.comment_id || Date.now()}`;
            const authorName = val?.from?.name || `Cliente Facebook (${fromId.slice(-4) || "post"})`;

            const { data: rpcRes } = await adminClient.rpc("process_meta_webhook_lead", {
              p_tenant_id: integration.tenant_id,
              p_channel: "facebook_comment",
              p_author_name: authorName,
              p_author_contact: `FB ID: ${fromId || "comentário"}`,
              p_message_content: text,
              p_post_reference: val?.post_id ? `Post FB ${val.post_id}` : "Comentário Facebook",
              p_external_event_id: eventId,
            });

            await adminClient.from("webhook_events").insert({
              gateway_provider: "meta",
              event_id: eventId,
              event_type: "facebook_comment",
              payload: change,
              status: rpcRes?.success ? "processed" : "error",
              processed_at: new Date().toISOString(),
              error_message: rpcRes?.success ? null : rpcRes?.error || null,
            });
          }
        }
      }
    }

    return new Response("EVENT_RECEIVED", { status: 200 });
  } catch (err: any) {
    console.error("[meta-webhook] erro:", err);
    return new Response("EVENT_RECEIVED", { status: 200 });
  }
});

