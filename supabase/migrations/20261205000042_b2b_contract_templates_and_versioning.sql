-- ============================================================================
-- MIGRATION 42: GESTÃO COMPLETA DE CONTRATO B2B (MODELO GLOBAL EDITÁVEL,
--               E-MAIL DA LOJA NO CONTRATO, PERSONALIZAÇÃO POR LOJA E
--               HISTÓRICO VERSIONADO COM REENVIO PARA ASSINATURA)
-- ============================================================================

-- 1. Colunas incrementais em public.tenants (100% não-destrutivo)
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS contract_email TEXT,
  ADD COLUMN IF NOT EXISTS contract_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS contract_reissue_required BOOLEAN NOT NULL DEFAULT FALSE;

-- Preencher contract_email inicial com o e-mail já cadastrado quando vazio
UPDATE public.tenants
SET contract_email = COALESCE(NULLIF(trim(contract_email), ''), NULLIF(trim(email), ''), NULLIF(trim(owner_email), ''))
WHERE contract_email IS NULL;

-- 2. Tabela de Modelo Padrão Global do Contrato B2B (editável pelo Dono do SaaS)
CREATE TABLE IF NOT EXISTS public.saas_b2b_contract_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version INTEGER NOT NULL,
  title TEXT NOT NULL DEFAULT 'Contrato de Licenciamento SaaS e Distribuição de Leads B2B',
  body_template TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saas_b2b_contract_templates_active
  ON public.saas_b2b_contract_templates (is_active, version DESC);

-- Seed inicial (Versão 1) caso ainda não exista nenhum modelo
INSERT INTO public.saas_b2b_contract_templates (version, title, body_template, is_active)
SELECT
  1,
  'Contrato de Licenciamento SaaS e Distribuição de Leads B2B',
  E'CONTRATO DE LICENCIAMENTO DE PLATAFORMA SAAS E DISTRIBUIÇÃO DE LEADS B2B\n\n' ||
  E'CONTRATADA: PLANEJAFÁCIL TECNOLOGIA LTDA, plataforma de intermediação comercial, CRM e gestão de produção para marcenarias e lojas de móveis planejados.\n' ||
  E'CONTRATANTE / LOJA PARCEIRA: {{NOME_LOJA}}\n' ||
  E'CNPJ: {{CNPJ}} | Responsável: {{RESPONSAVEL}}\n' ||
  E'Cidade/UF: {{CIDADE_UF}} | E-mail Oficial: {{EMAIL_LOJA}} | Tel: {{TELEFONE}}\n\n' ||
  E'1. OBJETO\n' ||
  E'1.1. O presente instrumento tem por objeto o licenciamento de uso não exclusivo do software PlanejaFácil, compreendendo o ecossistema de captação de clientes finais, simulador de orçamentos em 3D/parâmetros, distribuição inteligente de leads qualificados por geolocalização e sistema ERP de acompanhamento de pedidos e montagens.\n\n' ||
  E'2. PLANO E VALORES CONTRATADOS\n' ||
  E'2.1. Plano Escolhido: {{PLANO}}.\n' ||
  E'2.2. Valor da Mensalidade Fixa: {{MENSALIDADE}} (cobrada mensalmente para manutenção do acesso, servidores e ferramentas de gestão).\n' ||
  E'2.3. Custo por Lead Distribuído: {{PRECO_LEAD}} por oportunidade entregue exclusivamente à LOJA PARCEIRA na sua respectiva região de cobertura.\n' ||
  E'2.4. Vencimento: Todo dia {{DIA_VENCIMENTO}} do mês subsequente via Pix Cobrança ou Boleto Bancário oficial.\n' ||
  E'2.5. Acessos Simultâneos: O plano contratado dá direito a {{USUARIOS_INCLUSOS}} usuário(s) ativo(s). A criação de acessos adicionais (vendedores ou montadores extras) terá acréscimo de {{PRECO_USUARIO_EXTRA}}/mês por usuário extra na fatura mensal.\n\n' ||
  E'3. OBRIGAÇÕES DAS PARTES\n' ||
  E'3.1. DA CONTRATADA: Manter a plataforma disponível 24/7 com uptime mínimo de 99%, fornecer suporte técnico ao lojista e encaminhar leads de clientes finais com dados verificados de contato e projeto.\n' ||
  E'3.2. DA CONTRATANTE: Realizar o atendimento ágil dos leads recebidos, atualizar o status das negociações no CRM/ERP e efetuar o pagamento das faturas na data aprazada.\n' ||
  E'3.3. O inadimplemento superior a 5 (cinco) dias após o vencimento autoriza a suspensão temporária do encaminhamento de novos leads até a regularização.\n\n' ||
  E'{{CLAUSULA_FIDELIDADE}}\n\n' ||
  E'5. DISPOSIÇÕES GERAIS E ASSINATURA ELETRÔNICA\n' ||
  E'5.1. As partes reconhecem a plena validade jurídica da assinatura eletrônica deste instrumento nos termos da Lei Federal nº 14.063/2020 e da Medida Provisória nº 2.200-2/2001, com autenticação por login, carimbo de data/hora (timestamp) e endereço de IP do signatário.\n' ||
  E'5.2. Fica eleito o Foro da Comarca de domicílio da CONTRATADA para dirimir quaisquer dúvidas oriundas deste contrato.',
  TRUE
WHERE NOT EXISTS (SELECT 1 FROM public.saas_b2b_contract_templates);

-- 3. Tabela de Histórico Versionado de Contratos B2B por Loja
CREATE TABLE IF NOT EXISTS public.store_b2b_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1,
  template_id UUID REFERENCES public.saas_b2b_contract_templates(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'assinado', 'substituido')),
  store_email TEXT,
  contract_text TEXT NOT NULL,
  notes TEXT,
  issued_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  signed_at TIMESTAMPTZ,
  signed_by_name TEXT,
  signed_by_cpf VARCHAR(20),
  signature_ip TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_store_b2b_contracts_tenant_version
  ON public.store_b2b_contracts (tenant_id, version DESC);

-- Backfill não-destrutivo: preservar assinaturas já existentes em tenants
INSERT INTO public.store_b2b_contracts (
  tenant_id,
  version,
  status,
  store_email,
  contract_text,
  issued_at,
  signed_at,
  signed_by_name,
  signed_by_cpf,
  signature_ip,
  notes
)
SELECT
  t.id,
  COALESCE(t.contract_version, 1),
  'assinado',
  COALESCE(NULLIF(trim(t.contract_email), ''), NULLIF(trim(t.email), '')),
  COALESCE(t.contract_terms_text, 'Contrato B2B assinado anteriormente pela loja ' || t.name),
  COALESCE(t.contract_signed_at, t.created_at),
  t.contract_signed_at,
  t.contract_signed_by_name,
  t.contract_signed_by_cpf,
  t.contract_signature_ip,
  'Registro histórico importado automaticamente na ativação do versionamento B2B.'
FROM public.tenants t
WHERE t.contract_signed_at IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.store_b2b_contracts c WHERE c.tenant_id = t.id
  );

-- 4. RLS Estrito (Multi-Tenant + Platform Admin)
ALTER TABLE public.saas_b2b_contract_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_b2b_contracts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "b2b_templates_select_auth" ON public.saas_b2b_contract_templates;
CREATE POLICY "b2b_templates_select_auth"
  ON public.saas_b2b_contract_templates
  FOR SELECT
  TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "b2b_templates_admin_all" ON public.saas_b2b_contract_templates;
CREATE POLICY "b2b_templates_admin_all"
  ON public.saas_b2b_contract_templates
  FOR ALL
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS "store_b2b_contracts_select_scoped" ON public.store_b2b_contracts;
CREATE POLICY "store_b2b_contracts_select_scoped"
  ON public.store_b2b_contracts
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.tenant_id = store_b2b_contracts.tenant_id
    )
    OR EXISTS (
      SELECT 1 FROM public.store_members sm
      WHERE sm.user_id = auth.uid() AND sm.tenant_id = store_b2b_contracts.tenant_id AND sm.is_active = TRUE
    )
  );

DROP POLICY IF EXISTS "store_b2b_contracts_admin_all" ON public.store_b2b_contracts;
CREATE POLICY "store_b2b_contracts_admin_all"
  ON public.store_b2b_contracts
  FOR ALL
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- 5. RPC: Ler modelo padrão ativo do Contrato B2B
CREATE OR REPLACE FUNCTION public.get_active_b2b_contract_template()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_tpl RECORD;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'error', 'Autenticação obrigatória.');
  END IF;

  SELECT id, version, title, body_template, updated_at, created_at
  INTO v_tpl
  FROM public.saas_b2b_contract_templates
  WHERE is_active = TRUE
  ORDER BY version DESC, created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', true, 'template', NULL);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'template', jsonb_build_object(
      'id', v_tpl.id,
      'version', v_tpl.version,
      'title', v_tpl.title,
      'bodyTemplate', v_tpl.body_template,
      'updatedAt', v_tpl.updated_at,
      'createdAt', v_tpl.created_at
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_active_b2b_contract_template() TO authenticated, service_role;

-- 6. RPC: Salvar nova versão do Modelo Padrão Global (Somente Super Admin)
CREATE OR REPLACE FUNCTION public.save_b2b_contract_template(
  p_title TEXT,
  p_body_template TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_next_version INTEGER;
  v_new_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'error', 'Autenticação obrigatória.');
  END IF;

  IF NOT public.is_platform_admin() THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', 'Apenas o Dono do SaaS pode editar o modelo padrão de contrato B2B.');
  END IF;

  IF p_body_template IS NULL OR length(trim(p_body_template)) < 50 THEN
    RETURN jsonb_build_object('success', false, 'error', 'O texto do contrato B2B deve conter ao menos 50 caracteres.');
  END IF;

  SELECT COALESCE(MAX(version), 0) + 1 INTO v_next_version
  FROM public.saas_b2b_contract_templates;

  UPDATE public.saas_b2b_contract_templates
  SET is_active = FALSE, updated_at = now()
  WHERE is_active = TRUE;

  INSERT INTO public.saas_b2b_contract_templates (
    version,
    title,
    body_template,
    is_active,
    updated_by
  )
  VALUES (
    v_next_version,
    COALESCE(NULLIF(trim(p_title), ''), 'Contrato de Licenciamento SaaS e Distribuição de Leads B2B'),
    p_body_template,
    TRUE,
    auth.uid()
  )
  RETURNING id INTO v_new_id;

  RETURN jsonb_build_object(
    'success', true,
    'id', v_new_id,
    'version', v_next_version,
    'message', 'Modelo padrão de contrato B2B salvo (Versão ' || v_next_version || ').'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_b2b_contract_template(TEXT, TEXT) TO authenticated, service_role;

-- 7. RPC: Emitir ou Reenviar Contrato B2B para uma Loja Específica (Somente Super Admin)
CREATE OR REPLACE FUNCTION public.issue_store_b2b_contract(
  p_tenant_id UUID,
  p_store_email TEXT,
  p_contract_text TEXT,
  p_require_resign BOOLEAN DEFAULT TRUE,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_tenant RECORD;
  v_active_tpl_id UUID;
  v_next_version INTEGER;
  v_clean_email TEXT;
  v_contract_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'error', 'Autenticação obrigatória.');
  END IF;

  IF NOT public.is_platform_admin() THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', 'Apenas o Dono do SaaS pode emitir ou reenviar contratos B2B.');
  END IF;

  IF p_contract_text IS NULL OR length(trim(p_contract_text)) < 50 THEN
    RETURN jsonb_build_object('success', false, 'error', 'O texto do contrato da loja está muito curto.');
  END IF;

  SELECT * INTO v_tenant FROM public.tenants WHERE id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Loja não encontrada.');
  END IF;

  v_clean_email := NULLIF(lower(trim(COALESCE(p_store_email, ''))), '');
  IF v_clean_email IS NULL OR position('@' IN v_clean_email) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Informe um e-mail válido da loja para constar no contrato.');
  END IF;

  SELECT id INTO v_active_tpl_id
  FROM public.saas_b2b_contract_templates
  WHERE is_active = TRUE
  ORDER BY version DESC
  LIMIT 1;

  SELECT COALESCE(MAX(version), 0) + 1 INTO v_next_version
  FROM public.store_b2b_contracts
  WHERE tenant_id = p_tenant_id;

  -- Preserva contratos já assinados; marca apenas pendentes antigos como substituídos
  UPDATE public.store_b2b_contracts
  SET status = 'substituido'
  WHERE tenant_id = p_tenant_id
    AND status = 'pendente';

  IF p_require_resign OR v_tenant.contract_signed_at IS NULL THEN
    INSERT INTO public.store_b2b_contracts (
      tenant_id,
      version,
      template_id,
      status,
      store_email,
      contract_text,
      notes,
      issued_by,
      issued_at
    )
    VALUES (
      p_tenant_id,
      v_next_version,
      v_active_tpl_id,
      'pendente',
      v_clean_email,
      p_contract_text,
      NULLIF(trim(COALESCE(p_notes, '')), ''),
      auth.uid(),
      now()
    )
    RETURNING id INTO v_contract_id;

    UPDATE public.tenants
    SET contract_email = v_clean_email,
        email = CASE
          WHEN email IS NULL OR trim(email) = '' OR lower(trim(email)) = 'loja@planejafacil.com.br' THEN v_clean_email
          ELSE email
        END,
        contract_terms_text = p_contract_text,
        contract_version = v_next_version,
        contract_reissue_required = TRUE,
        contract_signed_at = NULL,
        contract_signed_by_name = NULL,
        contract_signed_by_cpf = NULL,
        contract_signature_ip = NULL,
        updated_at = now()
    WHERE id = p_tenant_id;
  ELSE
    -- Apenas atualiza dados/e-mail sem invalidar assinatura vigente
    UPDATE public.tenants
    SET contract_email = v_clean_email,
        contract_terms_text = p_contract_text,
        updated_at = now()
    WHERE id = p_tenant_id;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'contract_id', v_contract_id,
    'version', v_next_version,
    'store_email', v_clean_email,
    'require_resign', (p_require_resign OR v_tenant.contract_signed_at IS NULL),
    'message', CASE
      WHEN p_require_resign OR v_tenant.contract_signed_at IS NULL
        THEN 'Contrato v' || v_next_version || ' emitido com sucesso! Ele aparecerá automaticamente para assinatura no painel da loja.'
      ELSE 'Dados do contrato atualizados com sucesso.'
    END
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.issue_store_b2b_contract(UUID, TEXT, TEXT, BOOLEAN, TEXT) TO authenticated, service_role;

-- 8. RPC: Histórico de Contratos B2B de uma Loja (Admin ou Lojista da própria loja)
CREATE OR REPLACE FUNCTION public.get_store_b2b_contract_history(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_allowed BOOLEAN := FALSE;
  v_items JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'error', 'Autenticação obrigatória.', 'contracts', '[]'::jsonb);
  END IF;

  IF public.is_platform_admin() THEN
    v_allowed := TRUE;
  ELSIF EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.tenant_id = p_tenant_id
  ) OR EXISTS (
    SELECT 1 FROM public.store_members sm WHERE sm.user_id = auth.uid() AND sm.tenant_id = p_tenant_id AND sm.is_active = TRUE
  ) THEN
    v_allowed := TRUE;
  END IF;

  IF NOT v_allowed THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', 'Acesso negado ao histórico contratual desta loja.', 'contracts', '[]'::jsonb);
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(c) ORDER BY c.version DESC, c."issuedAt" DESC), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT
      sc.id::text AS id,
      sc.tenant_id::text AS "tenantId",
      sc.version,
      sc.status,
      COALESCE(sc.store_email, '') AS "storeEmail",
      sc.contract_text AS "contractText",
      sc.notes,
      to_char(sc.issued_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "issuedAt",
      to_char(sc.signed_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "signedAt",
      sc.signed_by_name AS "signedByName",
      sc.signed_by_cpf AS "signedByCpf",
      sc.signature_ip AS "signatureIp"
    FROM public.store_b2b_contracts sc
    WHERE sc.tenant_id = p_tenant_id
  ) c;

  RETURN jsonb_build_object('success', true, 'contracts', v_items);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_store_b2b_contract_history(UUID) TO authenticated, service_role;

-- 9. Atualizar sign_store_contract mantendo 100% da assinatura original e gravando no histórico versionado
CREATE OR REPLACE FUNCTION public.sign_store_contract(
  p_tenant_id UUID,
  p_signer_name TEXT,
  p_signer_cpf VARCHAR,
  p_signature_ip TEXT DEFAULT NULL,
  p_contract_terms TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_tenant RECORD;
  v_pending_id UUID;
  v_now TIMESTAMPTZ := now();
  v_clean_cpf VARCHAR(20);
  v_final_terms TEXT;
  v_next_version INTEGER;
BEGIN
  -- Permite Super Admin ou dono/gerente vinculado à loja
  IF NOT public.is_platform_admin() THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.users
      WHERE id = auth.uid() AND tenant_id = p_tenant_id AND role IN ('store_owner', 'store_manager')
    ) AND NOT EXISTS (
      SELECT 1 FROM public.store_members
      WHERE user_id = auth.uid() AND tenant_id = p_tenant_id AND role IN ('store_owner', 'store_manager') AND is_active = TRUE
    ) THEN
      RAISE EXCEPTION 'Acesso negado: apenas o Gerente/Dono da loja ou o Super Admin podem assinar o contrato.' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT * INTO v_tenant FROM public.tenants WHERE id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Loja não encontrada.');
  END IF;

  v_clean_cpf := regexp_replace(COALESCE(p_signer_cpf, ''), '[^0-9]', '', 'g');
  v_final_terms := COALESCE(NULLIF(trim(COALESCE(p_contract_terms, '')), ''), v_tenant.contract_terms_text);

  UPDATE public.tenants
  SET contract_signed_at = v_now,
      contract_signed_by_name = trim(p_signer_name),
      contract_signed_by_cpf = v_clean_cpf,
      contract_signature_ip = COALESCE(p_signature_ip, 'Registrado via Web'),
      contract_terms_text = v_final_terms,
      contract_reissue_required = FALSE,
      updated_at = v_now
  WHERE id = p_tenant_id;

  -- Atualiza contrato pendente na tabela versionada, ou cria registro assinado
  SELECT id INTO v_pending_id
  FROM public.store_b2b_contracts
  WHERE tenant_id = p_tenant_id AND status = 'pendente'
  ORDER BY version DESC
  LIMIT 1;

  IF v_pending_id IS NOT NULL THEN
    UPDATE public.store_b2b_contracts
    SET status = 'assinado',
        contract_text = COALESCE(v_final_terms, contract_text),
        signed_at = v_now,
        signed_by_name = trim(p_signer_name),
        signed_by_cpf = v_clean_cpf,
        signature_ip = COALESCE(p_signature_ip, 'Registrado via Web')
    WHERE id = v_pending_id;
  ELSE
    SELECT COALESCE(MAX(version), 0) + 1 INTO v_next_version
    FROM public.store_b2b_contracts
    WHERE tenant_id = p_tenant_id;

    INSERT INTO public.store_b2b_contracts (
      tenant_id,
      version,
      status,
      store_email,
      contract_text,
      issued_at,
      signed_at,
      signed_by_name,
      signed_by_cpf,
      signature_ip
    )
    VALUES (
      p_tenant_id,
      v_next_version,
      'assinado',
      COALESCE(NULLIF(trim(v_tenant.contract_email), ''), NULLIF(trim(v_tenant.email), '')),
      COALESCE(v_final_terms, ''),
      v_now,
      v_now,
      trim(p_signer_name),
      v_clean_cpf,
      COALESCE(p_signature_ip, 'Registrado via Web')
    );

    UPDATE public.tenants
    SET contract_version = v_next_version
    WHERE id = p_tenant_id;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'tenant_id', p_tenant_id,
    'signed_at', v_now,
    'signed_by', trim(p_signer_name),
    'message', 'Contrato assinado digitalmente com sucesso.'
  );
END;
$$;

-- 10. Atualizar get_all_stores_sync mantendo 100% dos campos + adicionando contractEmail, contractVersion, contractReissueRequired
CREATE OR REPLACE FUNCTION public.get_all_stores_sync()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_stores JSONB;
BEGIN
    SELECT COALESCE(jsonb_agg(row_to_json(s)), '[]'::jsonb)
    INTO v_stores
    FROM (
        SELECT
            t.id::text AS id,
            t.name,
            COALESCE(t.cnpj, '') AS cnpj,
            COALESCE(t.responsible_name, t.name) AS "responsibleName",
            t.city_name AS city,
            t.state_uf AS state,
            CASE WHEN lower(t.plan_tier) = 'pro' THEN 'Pro' ELSE 'Basic' END AS plan,
            t.city_name || ' e Região (' || t.state_uf || ')' AS "regionServed",
            (SELECT COUNT(*)::int FROM public.lead_assignments la WHERE la.tenant_id = t.id) AS "leadsCount",
            CASE
                WHEN t.status = 'ativa' THEN 'Ativa'
                WHEN t.status = 'pendente' THEN 'Pendente'
                ELSE 'Inativa'
            END AS status,
            COALESCE(t.phone, '') AS phone,
            COALESCE(t.whatsapp, t.phone, '') AS whatsapp,
            COALESCE(t.email, '') AS email,
            COALESCE(
                (SELECT ss.contracted_monthly_price FROM public.store_subscriptions ss WHERE ss.tenant_id = t.id ORDER BY ss.created_at DESC LIMIT 1),
                CASE WHEN lower(t.plan_tier) = 'pro' THEN 219.90 ELSE 119.90 END
            ) AS "monthlyRevenue",
            COALESCE(
                (SELECT ss.billing_due_day FROM public.store_subscriptions ss WHERE ss.tenant_id = t.id ORDER BY ss.created_at DESC LIMIT 1),
                10
            ) AS "billingDueDay",
            to_char(t.created_at, 'YYYY-MM-DD') AS "contractDate",
            t.is_routing_enabled AS "routingEnabled",
            -- Campos de Contrato B2B
            COALESCE(t.has_retention_clause, false) AS "hasRetentionClause",
            COALESCE(t.retention_months, 6) AS "retentionMonths",
            to_char(t.contract_signed_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "contractSignedAt",
            t.contract_signed_by_name AS "contractSignedByName",
            t.contract_signed_by_cpf AS "contractSignedByCpf",
            t.contract_signature_ip AS "contractSignatureIp",
            t.contract_terms_text AS "contractTermsText",
            COALESCE(NULLIF(trim(t.contract_email), ''), NULLIF(trim(t.email), ''), NULLIF(trim(t.owner_email), ''), '') AS "contractEmail",
            COALESCE(t.contract_version, 1) AS "contractVersion",
            COALESCE(t.contract_reissue_required, false) AS "contractReissueRequired"
        FROM public.tenants t
        ORDER BY t.created_at DESC
    ) s;

    RETURN jsonb_build_object('success', true, 'stores', v_stores);
END;
$$;

