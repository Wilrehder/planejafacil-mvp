-- Migration 41: Blindagem Multi-Tenant, Limpeza de Overloads e Alinhamento de Escopo por Usuário
-- 1. Corrige bypass e acesso anônimo em public.get_store_leads(TEXT)
-- 2. Atribui vendedor automaticamente ao criar lead externo em public.create_external_lead
-- 3. Alinha public.get_erp_metrics(TEXT) ao filtro de store_operator (mantendo Contrato 5: formalizacao_contratual visível)
-- 4. Fecha RLS aberto (USING true) nas 4 tabelas comerciais/financeiras da loja
-- 5. Remove os 4 overloads duplicados de RPCs legadas

-- ============================================================================
-- 1. BLINDAGEM ESTRITA DE public.get_store_leads(TEXT)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_store_leads(p_tenant_id TEXT DEFAULT NULL::TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_tenant_id UUID;
    v_is_admin BOOLEAN;
    v_allowed_tenant_ids UUID[] := '{}';
    v_effective_tenant_ids UUID[] := '{}';
    v_leads JSONB;
    v_target_uuid UUID;
    v_caller_role TEXT;
BEGIN
    v_is_admin := public.is_platform_admin();

    -- Bloqueio absoluto para chamadas anônimas
    IF auth.uid() IS NULL AND NOT v_is_admin THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'UNAUTHORIZED',
            'error', 'Autenticação obrigatória para consultar leads.',
            'leads', '[]'::jsonb
        );
    END IF;

    v_user_tenant_id := public.current_tenant_id();

    IF p_tenant_id IS NOT NULL AND p_tenant_id <> 'all' AND p_tenant_id ~ '^[0-9a-fA-F-]{36}$' THEN
        v_target_uuid := p_tenant_id::UUID;
    END IF;

    IF v_is_admin THEN
        IF v_target_uuid IS NOT NULL THEN
            v_effective_tenant_ids := ARRAY[v_target_uuid];
        ELSE
            SELECT COALESCE(array_agg(id), '{}') INTO v_effective_tenant_ids FROM public.tenants;
        END IF;
    ELSE
        -- Calcula estritamente todas as lojas autorizadas para o usuário logado
        SELECT COALESCE(array_agg(DISTINCT t_id), '{}') INTO v_allowed_tenant_ids
        FROM (
            SELECT sm.tenant_id AS t_id FROM public.store_members sm WHERE sm.user_id = auth.uid() AND sm.is_active = true
            UNION
            SELECT u.tenant_id AS t_id FROM public.users u WHERE u.id = auth.uid() AND u.is_active = true AND u.tenant_id IS NOT NULL
            UNION
            SELECT t.id AS t_id FROM public.tenants t
            WHERE t.owner_id = auth.uid()
               OR (t.owner_email IS NOT NULL AND lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', '')))
               OR (t.email IS NOT NULL AND lower(t.email) = lower(COALESCE(auth.jwt()->>'email', '')))
            UNION
            SELECT v_user_tenant_id AS t_id WHERE v_user_tenant_id IS NOT NULL
        ) sub
        WHERE t_id IS NOT NULL;

        IF cardinality(v_allowed_tenant_ids) = 0 THEN
            RETURN jsonb_build_object(
                'success', false,
                'code', 'FORBIDDEN',
                'error', 'Usuário sem loja vinculada.',
                'leads', '[]'::jsonb
            );
        END IF;

        IF v_target_uuid IS NOT NULL THEN
            IF NOT (v_target_uuid = ANY(v_allowed_tenant_ids)) THEN
                RETURN jsonb_build_object(
                    'success', false,
                    'code', 'FORBIDDEN',
                    'error', 'Acesso negado à loja solicitada.',
                    'leads', '[]'::jsonb
                );
            END IF;
            v_effective_tenant_ids := ARRAY[v_target_uuid];
        ELSE
            v_effective_tenant_ids := v_allowed_tenant_ids;
        END IF;

        SELECT COALESCE(sm.role, u.role)
        INTO v_caller_role
        FROM public.users u
        LEFT JOIN public.store_members sm
          ON sm.user_id = u.id AND sm.tenant_id = ANY(v_effective_tenant_ids) AND sm.is_active = true
        WHERE u.id = auth.uid()
        LIMIT 1;
    END IF;

    IF v_effective_tenant_ids IS NULL OR array_length(v_effective_tenant_ids, 1) = 0 THEN
        RETURN jsonb_build_object('success', true, 'leads', '[]'::jsonb);
    END IF;

    SELECT COALESCE(jsonb_agg(sub), '[]'::jsonb)
    INTO v_leads
    FROM (
        SELECT
            l.id,
            la.id AS "assignmentId",
            l.name,
            l.phone,
            l.whatsapp,
            l.email,
            l.cpf,
            l.rg,
            l.birth_date AS "birthDate",
            l.billing_address AS "billingAddress",
            l.installation_address AS "installationAddress",
            l.desired_deadline AS "desiredDeadline",
            l.city_name AS city,
            l.state_uf AS state,
            l.cep,
            l.environment_summary AS environment,
            l.estimated_min AS "estimatedMin",
            l.estimated_max AS "estimatedMax",
            l.distribution_status,
            la.status,
            la.assignment_reason,
            la.assigned_at AS "createdAt",
            la.attachment_name AS "attachmentName",
            la.attachment_url AS "attachmentUrl",
            la.loss_reason AS "lossReason",
            la.assigned_user_id AS "assignedUserId",
            u_seller.full_name AS "assignedUserName",
            la.assigned_user_at AS "assignedUserAt",
            la.first_contact_at AS "firstContactAt",
            la.sla_expires_at AS "slaExpiresAt",
            la.reassignment_count AS "reassignmentCount",
            la.follow_up_notes AS "followUpNotes",
            COALESCE(la.conventional_items, '[]'::jsonb) AS "conventionalItems",
            la.commercial_proposal AS "commercialProposal",
            t.id AS "assignedStoreId",
            t.name AS "assignedStoreName",
            l.is_external AS "isExternal",
            l.source,
            ord.id AS "orderId",
            ord.order_number AS "orderNumber",
            ord.contract_status AS "contractStatus",
            ord.contract_token AS "contractToken",
            ord.contract_signed_at AS "contractSignedAt",
            (
                SELECT COALESCE(jsonb_agg(jsonb_build_object(
                    'id', se.id,
                    'typeId', se.environment_type_id,
                    'name', se.name,
                    'areaM2', se.area_m2,
                    'ceilingHeight', se.ceiling_height,
                    'wallCount', se.wall_count
                )), '[]'::jsonb)
                FROM simulation_environments se
                WHERE se.simulation_id = l.simulation_id
            ) AS "environmentsData",
            (
                SELECT COALESCE(jsonb_agg(jsonb_build_object(
                    'id', ln.id,
                    'author', COALESCE(ln.author_name, u.full_name, 'Consultor Comercial'),
                    'text', ln.note_text,
                    'createdAt', ln.created_at
                ) ORDER BY ln.created_at DESC), '[]'::jsonb)
                FROM lead_notes ln
                LEFT JOIN users u ON u.id = ln.author_id
                WHERE ln.assignment_id = la.id
            ) AS "notesList",
            COALESCE((
                SELECT jsonb_agg(jsonb_build_object(
                    'id', d.id,
                    'stage', d.stage,
                    'docType', d.doc_type,
                    'fileName', d.file_name,
                    'filePath', d.file_path,
                    'fileSizeBytes', d.file_size_bytes,
                    'mimeType', d.mime_type,
                    'authorName', d.author_name,
                    'createdAt', d.created_at
                ) ORDER BY d.created_at DESC)
                FROM order_documents d
                WHERE d.order_id = ord.id
            ), '[]'::jsonb) AS "orderDocuments"
        FROM lead_assignments la
        JOIN leads l ON l.id = la.lead_id
        JOIN tenants t ON t.id = la.tenant_id
        LEFT JOIN users u_seller ON u_seller.id = la.assigned_user_id
        LEFT JOIN orders ord ON ord.lead_assignment_id = la.id
        WHERE la.tenant_id = ANY(v_effective_tenant_ids)
          AND (
            v_is_admin
            OR COALESCE(v_caller_role, 'store_owner') <> 'store_operator'
            OR la.assigned_user_id = auth.uid()
          )
        ORDER BY la.assigned_at DESC
    ) sub;

    RETURN jsonb_build_object(
        'success', true,
        'tenant_ids', v_effective_tenant_ids,
        'leads', v_leads
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_store_leads(TEXT) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_store_leads(TEXT) TO authenticated, service_role;

-- ============================================================================
-- 2. VENDEDOR QUE CADASTRA LEAD EXTERNO JÁ FICA VINCULADO À SUA CARTEIRA
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_external_lead(
    p_name TEXT,
    p_phone TEXT,
    p_environment TEXT,
    p_source VARCHAR,
    p_city TEXT DEFAULT NULL::TEXT,
    p_state_uf VARCHAR DEFAULT 'SP'::VARCHAR,
    p_estimated_min NUMERIC DEFAULT 15000,
    p_estimated_max NUMERIC DEFAULT 25000,
    p_email TEXT DEFAULT NULL::TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_tenant_id UUID;
    v_tenant RECORD;
    v_lead_id UUID;
    v_assignment_id UUID;
    v_clean_phone TEXT;
    v_city_ibge VARCHAR(7);
BEGIN
    v_user_tenant_id := public.current_tenant_id();

    IF v_user_tenant_id IS NULL THEN
        RAISE EXCEPTION 'Acesso negado: Autenticação de lojista obrigatória.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_tenant FROM tenants WHERE id = v_user_tenant_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Loja parceira não encontrada.' USING ERRCODE = 'P0002';
    END IF;

    -- Gating de Plano: Apenas Plano Pro pode cadastrar leads externos
    IF v_tenant.plan_tier <> 'pro' THEN
        RAISE EXCEPTION 'O cadastro manual de leads externos é uma funcionalidade exclusiva do Plano Pro.' USING ERRCODE = '42501';
    END IF;

    v_clean_phone := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
    IF length(v_clean_phone) < 10 THEN
        RAISE EXCEPTION 'Telefone deve conter DDD e ao menos 10 dígitos.' USING ERRCODE = '22023';
    END IF;

    IF p_source NOT IN ('instagram', 'google', 'indicacao', 'balcao') THEN
        RAISE EXCEPTION 'Canal de origem externa inválido.' USING ERRCODE = '22023';
    END IF;

    v_city_ibge := v_tenant.city_ibge_code;

    INSERT INTO leads (
        name,
        phone,
        whatsapp,
        email,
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
        distribution_status
    ) VALUES (
        trim(p_name),
        v_clean_phone,
        v_clean_phone,
        nullif(trim(COALESCE(p_email, '')), ''),
        '00000-000',
        v_city_ibge,
        COALESCE(nullif(trim(p_city), ''), v_tenant.city_name),
        COALESCE(nullif(trim(p_state_uf), ''), v_tenant.state_uf),
        trim(p_environment),
        p_estimated_min,
        p_estimated_max,
        p_source,
        true,
        v_user_tenant_id,
        'atribuido'
    ) RETURNING id INTO v_lead_id;

    INSERT INTO lead_assignments (
        lead_id,
        tenant_id,
        assignment_reason,
        status,
        assigned_user_id,
        assigned_user_at,
        assigned_at,
        updated_at
    ) VALUES (
        v_lead_id,
        v_user_tenant_id,
        'admin_manual_assignment',
        'novo',
        auth.uid(),
        now(),
        now(),
        now()
    ) RETURNING id INTO v_assignment_id;

    UPDATE tenants
    SET leads_count_cache = leads_count_cache + 1,
        updated_at = now()
    WHERE id = v_user_tenant_id;

    RETURN jsonb_build_object(
        'success', true,
        'lead_id', v_lead_id,
        'assignment_id', v_assignment_id,
        'message', 'Lead externo cadastrado com sucesso no Plano Pro.'
    );
END;
$$;

-- ============================================================================
-- 3. ALINHAR public.get_erp_metrics(TEXT) AO ESCOPO DO VENDEDOR (store_operator)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_erp_metrics(p_tenant_id TEXT DEFAULT NULL::TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_target_uuid UUID := NULL;
    v_user_tenant_id UUID;
    v_is_admin BOOLEAN := false;
    v_effective_tenant_ids UUID[] := '{}';
    v_allowed_tenant_ids UUID[] := '{}';
    v_caller_role TEXT := NULL;
    v_active_count INTEGER := 0;
    v_completed_count INTEGER := 0;
    v_delayed_count INTEGER := 0;
    v_total_contracted NUMERIC(12,2) := 0.00;
    v_by_stage JSONB := '{}'::jsonb;
BEGIN
    v_user_tenant_id := public.current_tenant_id();
    v_is_admin := public.is_platform_admin();

    -- 1. Resolver p_tenant_id para UUID
    IF p_tenant_id IS NOT NULL AND trim(p_tenant_id) <> '' AND trim(p_tenant_id) <> 'all' THEN
        IF p_tenant_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            v_target_uuid := p_tenant_id::uuid;
        ELSE
            SELECT id INTO v_target_uuid FROM public.tenants
            WHERE lower(name) = lower(p_tenant_id) OR lower(email) = lower(p_tenant_id)
            LIMIT 1;
        END IF;
    END IF;

    -- 2. Proteção contra chamadas anônimas desautorizadas
    IF auth.uid() IS NULL AND NOT v_is_admin THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Acesso não autorizado: autenticação obrigatória para acessar o ERP.',
            'code', 'UNAUTHORIZED',
            'active_orders', 0,
            'completed_orders', 0,
            'delayed_orders', 0,
            'total_contracted_value', 0.00,
            'by_stage', '{}'::jsonb
        );
    END IF;

    -- 3. Determinar lojas autorizadas para o solicitante
    IF v_is_admin THEN
        IF v_target_uuid IS NOT NULL THEN
            v_effective_tenant_ids := ARRAY[v_target_uuid];
        ELSE
            SELECT COALESCE(array_agg(id), '{}') INTO v_effective_tenant_ids FROM public.tenants;
        END IF;
    ELSE
        SELECT COALESCE(array_agg(DISTINCT t_id), '{}') INTO v_allowed_tenant_ids
        FROM (
            SELECT tenant_id AS t_id FROM public.store_members WHERE user_id = auth.uid() AND is_active = true
            UNION
            SELECT tenant_id AS t_id FROM public.users WHERE id = auth.uid() AND is_active = true AND tenant_id IS NOT NULL
            UNION
            SELECT id AS t_id FROM public.tenants
            WHERE owner_id = auth.uid()
               OR (owner_email IS NOT NULL AND lower(owner_email) = lower(COALESCE(auth.jwt()->>'email', '')))
               OR (email IS NOT NULL AND lower(email) = lower(COALESCE(auth.jwt()->>'email', '')))
            UNION
            SELECT public.current_tenant_id() AS t_id WHERE public.current_tenant_id() IS NOT NULL
        ) sub WHERE t_id IS NOT NULL;

        IF cardinality(v_allowed_tenant_ids) = 0 THEN
            RETURN jsonb_build_object(
                'success', false,
                'error', 'Acesso negado: você não possui vínculo com nenhuma loja autorizada.',
                'code', 'FORBIDDEN',
                'active_orders', 0,
                'completed_orders', 0,
                'delayed_orders', 0,
                'total_contracted_value', 0.00,
                'by_stage', '{}'::jsonb
            );
        END IF;

        IF v_target_uuid IS NOT NULL THEN
            IF NOT (v_target_uuid = ANY(v_allowed_tenant_ids)) THEN
                RETURN jsonb_build_object(
                    'success', false,
                    'error', 'Acesso negado: loja solicitada não autorizada para o seu usuário.',
                    'code', 'FORBIDDEN',
                    'active_orders', 0,
                    'completed_orders', 0,
                    'delayed_orders', 0,
                    'total_contracted_value', 0.00,
                    'by_stage', '{}'::jsonb
                );
            END IF;
            v_effective_tenant_ids := ARRAY[v_target_uuid];
        ELSE
            v_effective_tenant_ids := v_allowed_tenant_ids;
        END IF;

        SELECT COALESCE(sm.role, u.role)
        INTO v_caller_role
        FROM public.users u
        LEFT JOIN public.store_members sm
          ON sm.user_id = u.id AND sm.tenant_id = ANY(v_effective_tenant_ids) AND sm.is_active = true
        WHERE u.id = auth.uid()
        LIMIT 1;
    END IF;

    -- 4. Métricas considerando escopo do perfil (Contrato 5: formalizacao_contratual sempre visível)
    SELECT
        COUNT(*) FILTER (WHERE o.current_stage <> 'concluido'),
        COUNT(*) FILTER (WHERE o.current_stage = 'concluido'),
        COUNT(*) FILTER (WHERE o.target_delivery_date < CURRENT_DATE AND o.current_stage <> 'concluido'),
        COALESCE(SUM(o.contracted_value), 0)
    INTO
        v_active_count,
        v_completed_count,
        v_delayed_count,
        v_total_contracted
    FROM public.orders o
    WHERE o.tenant_id = ANY(v_effective_tenant_ids)
      AND (
        v_is_admin
        OR COALESCE(v_caller_role, 'store_owner') <> 'store_operator'
        OR EXISTS (
          SELECT 1 FROM public.lead_assignments la
          WHERE la.id = o.lead_assignment_id AND la.assigned_user_id = auth.uid()
        )
      );

    SELECT COALESCE(jsonb_object_agg(stage, count), '{}'::jsonb)
    INTO v_by_stage
    FROM (
        SELECT o.current_stage AS stage, count(*) AS count
        FROM public.orders o
        WHERE o.tenant_id = ANY(v_effective_tenant_ids)
          AND (
            v_is_admin
            OR COALESCE(v_caller_role, 'store_owner') <> 'store_operator'
            OR EXISTS (
              SELECT 1 FROM public.lead_assignments la
              WHERE la.id = o.lead_assignment_id AND la.assigned_user_id = auth.uid()
            )
          )
        GROUP BY o.current_stage
    ) s;

    RETURN jsonb_build_object(
        'success', true,
        'active_orders', COALESCE(v_active_count, 0),
        'completed_orders', COALESCE(v_completed_count, 0),
        'delayed_orders', COALESCE(v_delayed_count, 0),
        'total_contracted_value', COALESCE(v_total_contracted, 0.00),
        'by_stage', COALESCE(v_by_stage, '{}'::jsonb)
    );
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object(
        'success', false,
        'error', SQLERRM,
        'active_orders', 0,
        'completed_orders', 0,
        'delayed_orders', 0,
        'total_contracted_value', 0.00,
        'by_stage', '{}'::jsonb
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_erp_metrics(TEXT) TO anon, authenticated, service_role;

-- ============================================================================
-- 4. BLINDAGEM RLS NAS 4 TABELAS ANTES ABERTAS (USING true -> MULTI-TENANT)
-- ============================================================================
ALTER TABLE public.store_expenses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Lojistas gerenciam despesas do seu tenant" ON public.store_expenses;
DROP POLICY IF EXISTS "store_expenses_tenant_isolation" ON public.store_expenses;
CREATE POLICY "store_expenses_tenant_isolation"
ON public.store_expenses
FOR ALL
TO authenticated
USING (
    public.is_platform_admin()
    OR tenant_id = public.current_tenant_id()
    OR tenant_id IN (SELECT sm.tenant_id FROM public.store_members sm WHERE sm.user_id = auth.uid() AND sm.is_active = true)
    OR tenant_id IN (
        SELECT t.id FROM public.tenants t
        WHERE t.owner_id = auth.uid()
           OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
           OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', ''))
    )
)
WITH CHECK (
    public.is_platform_admin()
    OR tenant_id = public.current_tenant_id()
    OR tenant_id IN (SELECT sm.tenant_id FROM public.store_members sm WHERE sm.user_id = auth.uid() AND sm.is_active = true)
    OR tenant_id IN (
        SELECT t.id FROM public.tenants t
        WHERE t.owner_id = auth.uid()
           OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
           OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', ''))
    )
);

ALTER TABLE public.store_commercial_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Lojistas gerenciam suas regras comerciais" ON public.store_commercial_settings;
DROP POLICY IF EXISTS "store_commercial_settings_tenant_isolation" ON public.store_commercial_settings;
CREATE POLICY "store_commercial_settings_tenant_isolation"
ON public.store_commercial_settings
FOR ALL
TO authenticated
USING (
    public.is_platform_admin()
    OR tenant_id = public.current_tenant_id()
    OR tenant_id IN (SELECT sm.tenant_id FROM public.store_members sm WHERE sm.user_id = auth.uid() AND sm.is_active = true)
    OR tenant_id IN (
        SELECT t.id FROM public.tenants t
        WHERE t.owner_id = auth.uid()
           OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
           OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', ''))
    )
)
WITH CHECK (
    public.is_platform_admin()
    OR tenant_id = public.current_tenant_id()
    OR tenant_id IN (SELECT sm.tenant_id FROM public.store_members sm WHERE sm.user_id = auth.uid() AND sm.is_active = true)
    OR tenant_id IN (
        SELECT t.id FROM public.tenants t
        WHERE t.owner_id = auth.uid()
           OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
           OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', ''))
    )
);

ALTER TABLE public.store_conventional_furniture ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "store_conventional_furniture_access" ON public.store_conventional_furniture;
DROP POLICY IF EXISTS "store_conventional_furniture_tenant_isolation" ON public.store_conventional_furniture;
CREATE POLICY "store_conventional_furniture_tenant_isolation"
ON public.store_conventional_furniture
FOR ALL
TO authenticated
USING (
    public.is_platform_admin()
    OR tenant_id = public.current_tenant_id()
    OR tenant_id IN (SELECT sm.tenant_id FROM public.store_members sm WHERE sm.user_id = auth.uid() AND sm.is_active = true)
    OR tenant_id IN (
        SELECT t.id FROM public.tenants t
        WHERE t.owner_id = auth.uid()
           OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
           OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', ''))
    )
)
WITH CHECK (
    public.is_platform_admin()
    OR tenant_id = public.current_tenant_id()
    OR tenant_id IN (SELECT sm.tenant_id FROM public.store_members sm WHERE sm.user_id = auth.uid() AND sm.is_active = true)
    OR tenant_id IN (
        SELECT t.id FROM public.tenants t
        WHERE t.owner_id = auth.uid()
           OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
           OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', ''))
    )
);

ALTER TABLE public.store_financial_partners ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "store_financial_partners_access" ON public.store_financial_partners;
DROP POLICY IF EXISTS "store_financial_partners_tenant_isolation" ON public.store_financial_partners;
CREATE POLICY "store_financial_partners_tenant_isolation"
ON public.store_financial_partners
FOR ALL
TO authenticated
USING (
    public.is_platform_admin()
    OR tenant_id = public.current_tenant_id()
    OR tenant_id IN (SELECT sm.tenant_id FROM public.store_members sm WHERE sm.user_id = auth.uid() AND sm.is_active = true)
    OR tenant_id IN (
        SELECT t.id FROM public.tenants t
        WHERE t.owner_id = auth.uid()
           OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
           OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', ''))
    )
)
WITH CHECK (
    public.is_platform_admin()
    OR tenant_id = public.current_tenant_id()
    OR tenant_id IN (SELECT sm.tenant_id FROM public.store_members sm WHERE sm.user_id = auth.uid() AND sm.is_active = true)
    OR tenant_id IN (
        SELECT t.id FROM public.tenants t
        WHERE t.owner_id = auth.uid()
           OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
           OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', ''))
    )
);

-- ============================================================================
-- 5. REMOÇÃO DOS 4 OVERLOADS DUPLICADOS DE RPCs LEGADAS
-- ============================================================================
DROP FUNCTION IF EXISTS public.admin_save_store_and_subscription(uuid, text, character varying, text, character varying, text, character varying, character varying, character varying, text, character varying, numeric, integer, boolean, character varying[]);
DROP FUNCTION IF EXISTS public.admin_update_saas_plans(numeric, numeric, numeric, jsonb, jsonb);
DROP FUNCTION IF EXISTS public.provision_store_and_user_v2(text, text, text, text, text, text, text, text, text, text, numeric, integer, boolean, text[], text, text, text, boolean);
DROP FUNCTION IF EXISTS public.update_lead_registration_data(uuid, text, text, text, text, text);

