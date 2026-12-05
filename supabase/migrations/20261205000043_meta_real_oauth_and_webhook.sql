-- ============================================================================
-- MIGRATION 43: INTEGRAÇÃO REAL META (FACEBOOK / INSTAGRAM / WHATSAPP)
--   - Credenciais OAuth isoladas em tabela service_role-only
--   - Status de assinatura de Webhook em store_meta_integrations
--   - Deduplicação de eventos e auto-distribuição em process_meta_webhook_lead
-- ============================================================================

-- 1. Colunas incrementais em store_meta_integrations
ALTER TABLE public.store_meta_integrations
  ADD COLUMN IF NOT EXISTS webhook_subscribed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS webhook_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS token_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS meta_user_name TEXT,
  ADD COLUMN IF NOT EXISTS last_webhook_error TEXT;

CREATE INDEX IF NOT EXISTS idx_store_meta_integrations_fb_page
  ON public.store_meta_integrations (fb_page_id)
  WHERE fb_page_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_store_meta_integrations_ig_account
  ON public.store_meta_integrations (instagram_account_id)
  WHERE instagram_account_id IS NOT NULL;

-- 2. Tabela segura de credenciais OAuth (somente service_role / Edge Functions)
CREATE TABLE IF NOT EXISTS public.store_meta_credentials (
  tenant_id UUID PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  meta_user_id TEXT,
  user_access_token TEXT,
  page_access_token TEXT,
  fb_page_id TEXT,
  instagram_account_id TEXT,
  token_expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.store_meta_credentials ENABLE ROW LEVEL SECURITY;

-- Nenhuma policy para anon ou authenticated: apenas service_role acessa tokens OAuth
REVOKE ALL ON public.store_meta_credentials FROM anon, authenticated;

-- 3. RLS seguro em store_meta_integrations para que o dono/gerente da loja gerencie sua própria integração
ALTER TABLE public.store_meta_integrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "store_meta_select_own" ON public.store_meta_integrations;
CREATE POLICY "store_meta_select_own"
  ON public.store_meta_integrations
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.tenant_id = store_meta_integrations.tenant_id
    )
    OR EXISTS (
      SELECT 1 FROM public.store_members sm
      WHERE sm.user_id = auth.uid() AND sm.tenant_id = store_meta_integrations.tenant_id AND sm.is_active = TRUE
    )
  );

DROP POLICY IF EXISTS "store_meta_manage_own" ON public.store_meta_integrations;
CREATE POLICY "store_meta_manage_own"
  ON public.store_meta_integrations
  FOR ALL
  TO authenticated
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.tenant_id = store_meta_integrations.tenant_id AND u.role IN ('store_owner', 'store_manager')
    )
    OR EXISTS (
      SELECT 1 FROM public.store_members sm
      WHERE sm.user_id = auth.uid() AND sm.tenant_id = store_meta_integrations.tenant_id AND sm.role IN ('store_owner', 'store_manager') AND sm.is_active = TRUE
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.tenant_id = store_meta_integrations.tenant_id AND u.role IN ('store_owner', 'store_manager')
    )
    OR EXISTS (
      SELECT 1 FROM public.store_members sm
      WHERE sm.user_id = auth.uid() AND sm.tenant_id = store_meta_integrations.tenant_id AND sm.role IN ('store_owner', 'store_manager') AND sm.is_active = TRUE
    )
  );

-- 4. Atualizar process_meta_webhook_lead mantendo 100% compatibilidade com 6 argumentos
--    e adicionando p_external_event_id opcional para deduplicação + auto-atribuição de vendedor
DROP FUNCTION IF EXISTS public.process_meta_webhook_lead(uuid, text, text, text, text, text);

CREATE OR REPLACE FUNCTION public.process_meta_webhook_lead(
  p_tenant_id UUID,
  p_channel TEXT,
  p_author_name TEXT,
  p_author_contact TEXT,
  p_message_content TEXT,
  p_post_reference TEXT DEFAULT NULL,
  p_external_event_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_store RECORD;
    v_lead_id UUID;
    v_assignment_id UUID;
    v_summary TEXT;
    v_source_label TEXT;
    v_contact TEXT;
    v_clean_author TEXT;
    v_seller_id UUID;
BEGIN
    SELECT * INTO v_store FROM public.tenants WHERE id = p_tenant_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Loja parceira não encontrada.');
    END IF;

    -- Deduplicação por evento externo (evita lead duplicado em retries do webhook da Meta)
    IF p_external_event_id IS NOT NULL AND trim(p_external_event_id) <> '' THEN
      IF EXISTS (
        SELECT 1 FROM public.webhook_events
        WHERE gateway_provider = 'meta'
          AND event_id = trim(p_external_event_id)
          AND status = 'processed'
      ) THEN
        RETURN jsonb_build_object(
          'success', true,
          'duplicate', true,
          'message', 'Evento Meta já processado anteriormente.'
        );
      END IF;
    END IF;

    v_source_label := CASE
        WHEN p_channel ILIKE '%instagram%' THEN 'instagram'
        WHEN p_channel ILIKE '%facebook%' THEN 'facebook'
        WHEN p_channel ILIKE '%whatsapp%' THEN 'whatsapp'
        ELSE 'instagram'
    END;

    v_clean_author := COALESCE(NULLIF(trim(p_author_name), ''), 'Cliente via ' || initcap(v_source_label));
    v_contact := COALESCE(NULLIF(trim(p_author_contact), ''), 'Via ' || initcap(v_source_label));

    v_summary := format(
        'Interesse via Meta (%s): "%s"%s',
        p_channel,
        left(COALESCE(NULLIF(trim(p_message_content), ''), 'Contato recebido pelas redes sociais'), 500),
        CASE WHEN p_post_reference IS NOT NULL AND trim(p_post_reference) <> '' THEN ' | Ref: ' || trim(p_post_reference) ELSE '' END
    );

    -- 1. Inserir na tabela de leads
    INSERT INTO public.leads (
        name,
        email,
        phone,
        whatsapp,
        cep,
        city_ibge_code,
        city_name,
        state_uf,
        environment_summary,
        estimated_min,
        estimated_max,
        source,
        is_external,
        owner_tenant_id,
        distribution_status,
        created_at,
        updated_at
    ) VALUES (
        v_clean_author,
        'lead.meta@' || v_source_label || '.com',
        v_contact,
        v_contact,
        '00000-000',
        v_store.city_ibge_code,
        v_store.city_name,
        v_store.state_uf,
        v_summary,
        15000.00,
        28000.00,
        v_source_label,
        true,
        p_tenant_id,
        'atribuido',
        now(),
        now()
    ) RETURNING id INTO v_lead_id;

    -- 2. Buscar próximo vendedor ativo na fila round-robin da loja (se existir)
    SELECT sm.user_id INTO v_seller_id
    FROM public.store_members sm
    WHERE sm.tenant_id = p_tenant_id
      AND sm.is_active = TRUE
      AND sm.role IN ('store_operator', 'store_manager', 'store_owner')
    ORDER BY
      CASE WHEN sm.role = 'store_operator' THEN 0 WHEN sm.role = 'store_manager' THEN 1 ELSE 2 END,
      sm.last_lead_assigned_at ASC NULLS FIRST,
      sm.created_at ASC
    LIMIT 1;

    -- 3. Atribuir diretamente para a loja (e vendedor da vez)
    INSERT INTO public.lead_assignments (
        lead_id,
        tenant_id,
        assigned_seller_id,
        assignment_reason,
        status,
        assigned_at,
        updated_at
    ) VALUES (
        v_lead_id,
        p_tenant_id,
        v_seller_id,
        'meta_omnichannel_sync',
        'novo',
        now(),
        now()
    ) RETURNING id INTO v_assignment_id;

    IF v_seller_id IS NOT NULL THEN
      UPDATE public.store_members
      SET last_lead_assigned_at = now()
      WHERE tenant_id = p_tenant_id AND user_id = v_seller_id;
    END IF;

    -- 4. Registrar nota descritiva inicial
    INSERT INTO public.lead_notes (
        assignment_id,
        tenant_id,
        author_id,
        author_name,
        note_text,
        created_at
    ) VALUES (
        v_assignment_id,
        p_tenant_id,
        NULL,
        'Meta Omni-Channel',
        format('Lead capturado automaticamente via %s. Mensagem: "%s"', p_channel, COALESCE(p_message_content, '')),
        now()
    );

    -- 5. Atualizar métricas na integração
    UPDATE public.store_meta_integrations
    SET leads_generated_count = COALESCE(leads_generated_count, 0) + 1,
        last_sync_at = now(),
        last_webhook_error = NULL,
        updated_at = now()
    WHERE tenant_id = p_tenant_id;

    -- 6. Atualizar contador da loja
    UPDATE public.tenants
    SET leads_count_cache = COALESCE(leads_count_cache, 0) + 1,
        last_assigned_at = now(),
        updated_at = now()
    WHERE id = p_tenant_id;

    RETURN jsonb_build_object(
        'success', true,
        'lead_id', v_lead_id,
        'assignment_id', v_assignment_id,
        'assigned_seller_id', v_seller_id,
        'channel', p_channel,
        'author', v_clean_author,
        'summary', v_summary
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.process_meta_webhook_lead(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

