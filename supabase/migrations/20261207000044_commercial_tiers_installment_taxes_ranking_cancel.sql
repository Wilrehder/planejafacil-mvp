-- ============================================================================
-- MIGRATION 44: EVOLUÇÃO COMERCIAL SAAS MULTI-TENANT
--   1. Participação individual no Ranking (store_members.participates_in_ranking)
--   2. Tabela de Taxa por Parcela 1x-24x (store_commercial_settings.installment_tax_table)
--   3. Regras de Comissão configuráveis por loja (commission_mode, commission_base, commission_tiers)
--   4. Cancelamento auditado de Contratos/Pedidos (orders + cancel_store_order + ERP/CRM/Ranking)
-- ============================================================================

-- 1. Participação individual no ranking
ALTER TABLE public.store_members
  ADD COLUMN IF NOT EXISTS participates_in_ranking BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. Regras comerciais e de comissão configuráveis por loja
ALTER TABLE public.store_commercial_settings
  ADD COLUMN IF NOT EXISTS installment_tax_table JSONB NOT NULL DEFAULT '{"1":3.5,"2":4.5,"3":5.2,"4":5.9,"5":6.6,"6":7.3,"7":8.0,"8":8.7,"9":9.4,"10":10.1,"11":10.8,"12":11.5,"13":12.0,"14":12.5,"15":13.0,"16":13.5,"17":14.0,"18":14.5,"19":14.8,"20":15.2,"21":15.5,"22":16.0,"23":16.5,"24":17.0}'::jsonb,
  ADD COLUMN IF NOT EXISTS commission_mode TEXT NOT NULL DEFAULT 'tiered',
  ADD COLUMN IF NOT EXISTS commission_base TEXT NOT NULL DEFAULT 'net',
  ADD COLUMN IF NOT EXISTS commission_tiers JSONB NOT NULL DEFAULT '[{"min":0,"max":79999.99,"rate":3.0},{"min":80000,"max":89999.99,"rate":3.5},{"min":90000,"max":99999.99,"rate":4.0},{"min":100000,"max":119999.99,"rate":5.0},{"min":120000,"max":null,"rate":5.5}]'::jsonb;

-- 3. Colunas de cancelamento lógico auditado em orders
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
  ADD COLUMN IF NOT EXISTS cancelled_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_orders_cancelled_at
  ON public.orders (tenant_id, cancelled_at);

-- 4. RPC: Incluir ou remover qualquer colaborador do ranking da loja
CREATE OR REPLACE FUNCTION public.store_toggle_ranking_participant(
  p_tenant_id TEXT,
  p_user_id UUID,
  p_participates BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_tenant_uuid UUID;
  v_user_role TEXT;
  v_allowed BOOLEAN := FALSE;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'error', 'Autenticação obrigatória.');
  END IF;

  IF p_tenant_id IS NULL OR p_tenant_id !~ '^[0-9a-fA-F-]{36}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Loja inválida.');
  END IF;
  v_tenant_uuid := p_tenant_id::UUID;

  IF public.is_platform_admin() THEN
    v_allowed := TRUE;
  ELSIF EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = auth.uid() AND u.tenant_id = v_tenant_uuid AND u.role IN ('store_owner', 'store_manager') AND u.is_active = TRUE
  ) OR EXISTS (
    SELECT 1 FROM public.store_members sm
    WHERE sm.user_id = auth.uid() AND sm.tenant_id = v_tenant_uuid AND sm.role IN ('store_owner', 'store_manager') AND sm.is_active = TRUE
  ) THEN
    v_allowed := TRUE;
  END IF;

  IF NOT v_allowed THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', 'Apenas o Dono ou Gerente da loja pode alterar participantes do ranking.');
  END IF;

  SELECT COALESCE(u.role, 'store_operator') INTO v_user_role
  FROM public.users u
  WHERE u.id = p_user_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Colaborador não encontrado.');
  END IF;

  INSERT INTO public.store_members (tenant_id, user_id, role, is_active, participates_in_ranking)
  VALUES (v_tenant_uuid, p_user_id, v_user_role, TRUE, p_participates)
  ON CONFLICT (tenant_id, user_id)
  DO UPDATE SET
    participates_in_ranking = EXCLUDED.participates_in_ranking,
    updated_at = now();

  RETURN jsonb_build_object(
    'success', true,
    'user_id', p_user_id,
    'participates_in_ranking', p_participates
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.store_toggle_ranking_participant(TEXT, UUID, BOOLEAN) TO authenticated, service_role;

-- 5. RPC: Cancelamento auditado de contrato / pedido (preserva histórico, atualiza ERP, CRM e Ranking)
CREATE OR REPLACE FUNCTION public.cancel_store_order(
  p_order_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_order RECORD;
  v_allowed BOOLEAN := FALSE;
  v_user_name TEXT := 'Gestor da Loja';
  v_user_role TEXT := 'store_owner';
  v_clean_reason TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'error', 'Autenticação obrigatória.');
  END IF;

  v_clean_reason := trim(COALESCE(p_reason, ''));
  IF length(v_clean_reason) < 5 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Informe o motivo do cancelamento (mínimo de 5 caracteres).');
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Pedido/contrato não encontrado.');
  END IF;

  IF v_order.cancelled_at IS NOT NULL OR COALESCE(v_order.contract_status, '') = 'cancelado' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Este contrato já foi cancelado anteriormente.');
  END IF;

  SELECT COALESCE(u.full_name, 'Gestor da Loja'), COALESCE(sm.role, u.role, 'store_owner')
  INTO v_user_name, v_user_role
  FROM public.users u
  LEFT JOIN public.store_members sm ON sm.user_id = u.id AND sm.tenant_id = v_order.tenant_id AND sm.is_active = TRUE
  WHERE u.id = auth.uid();

  IF public.is_platform_admin() THEN
    v_allowed := TRUE;
  ELSIF EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = auth.uid() AND u.tenant_id = v_order.tenant_id AND u.role IN ('store_owner', 'store_manager') AND u.is_active = TRUE
  ) OR EXISTS (
    SELECT 1 FROM public.store_members sm
    WHERE sm.user_id = auth.uid() AND sm.tenant_id = v_order.tenant_id AND sm.role IN ('store_owner', 'store_manager') AND sm.is_active = TRUE
  ) THEN
    v_allowed := TRUE;
  END IF;

  IF NOT v_allowed THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', 'Apenas o Dono/Diretor ou Gerente da loja pode cancelar um contrato.');
  END IF;

  UPDATE public.orders
  SET contract_status = 'cancelado',
      cancelled_at = now(),
      cancellation_reason = v_clean_reason,
      cancelled_by = auth.uid(),
      stage_notes = trim(concat_ws(E'\n', stage_notes, '[CONTRATO CANCELADO]: ' || v_clean_reason)),
      updated_at = now()
  WHERE id = p_order_id;

  INSERT INTO public.order_audit_logs (
    order_id,
    tenant_id,
    user_id,
    user_name,
    user_role,
    action_message,
    stage_from,
    stage_to,
    created_at
  ) VALUES (
    p_order_id,
    v_order.tenant_id,
    auth.uid(),
    v_user_name,
    v_user_role,
    'Contrato cancelado: ' || v_clean_reason,
    v_order.current_stage,
    'cancelado',
    now()
  );

  IF v_order.lead_assignment_id IS NOT NULL THEN
    UPDATE public.lead_assignments
    SET status = 'perdido',
        loss_reason = 'Contrato Cancelado: ' || v_clean_reason,
        updated_at = now()
    WHERE id = v_order.lead_assignment_id;

    INSERT INTO public.lead_notes (
      assignment_id,
      tenant_id,
      author_id,
      author_name,
      note_text,
      created_at
    ) VALUES (
      v_order.lead_assignment_id,
      v_order.tenant_id,
      auth.uid(),
      v_user_name,
      'Contrato #' || COALESCE(v_order.order_number, p_order_id::text) || ' cancelado. Motivo: ' || v_clean_reason,
      now()
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'order_number', v_order.order_number,
    'cancelled_at', now(),
    'message', 'Contrato cancelado com sucesso e registrado na auditoria.'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.cancel_store_order(UUID, TEXT) TO authenticated, service_role;

-- 6. Atualizar get_store_sales_performance com participantes do ranking, valor líquido e exclusão de cancelados
CREATE OR REPLACE FUNCTION public.get_store_sales_performance(p_tenant_id TEXT, p_month TEXT DEFAULT NULL::TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_tenant_uuid UUID;
  v_month TEXT;
  v_month_start TIMESTAMPTZ;
  v_month_end TIMESTAMPTZ;
  v_sellers JSONB;
  v_loss_reasons JSONB;
  v_settings JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED');
  END IF;
  IF p_tenant_id IS NULL OR p_tenant_id !~ '^[0-9a-fA-F-]{36}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Loja inválida');
  END IF;

  v_tenant_uuid := p_tenant_id::UUID;
  v_month := COALESCE(NULLIF(trim(p_month), ''), to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM'));
  v_month_start := ((v_month || '-01')::date::timestamp AT TIME ZONE 'America/Sao_Paulo');
  v_month_end := (((v_month || '-01')::date + INTERVAL '1 month')::timestamp AT TIME ZONE 'America/Sao_Paulo');

  SELECT jsonb_build_object(
    'slaMinutes', COALESCE(sla_minutes, 60),
    'businessHoursStart', COALESCE(to_char(business_hours_start, 'HH24:MI'), '09:00'),
    'businessHoursEnd', COALESCE(to_char(business_hours_end, 'HH24:MI'), '17:00'),
    'rankingVisibleToSellers', COALESCE(ranking_visible_to_sellers, true),
    'rankingVisibleDayStart', COALESCE(ranking_visible_day_start, 1),
    'rankingVisibleDayEnd', COALESCE(ranking_visible_day_end, 31),
    'commissionMode', COALESCE(NULLIF(trim(commission_mode), ''), 'tiered'),
    'commissionBase', COALESCE(NULLIF(trim(commission_base), ''), 'net'),
    'commissionTiers', COALESCE(commission_tiers, '[{"min":0,"max":79999.99,"rate":3.0},{"min":80000,"max":89999.99,"rate":3.5},{"min":90000,"max":99999.99,"rate":4.0},{"min":100000,"max":119999.99,"rate":5.0},{"min":120000,"max":null,"rate":5.5}]'::jsonb)
  ) INTO v_settings
  FROM public.store_commercial_settings
  WHERE tenant_id = v_tenant_uuid;

  IF v_settings IS NULL THEN
    v_settings := jsonb_build_object(
      'slaMinutes', 60,
      'businessHoursStart', '09:00',
      'businessHoursEnd', '17:00',
      'rankingVisibleToSellers', true,
      'rankingVisibleDayStart', 1,
      'rankingVisibleDayEnd', 31,
      'commissionMode', 'tiered',
      'commissionBase', 'net',
      'commissionTiers', '[{"min":0,"max":79999.99,"rate":3.0},{"min":80000,"max":89999.99,"rate":3.5},{"min":90000,"max":99999.99,"rate":4.0},{"min":100000,"max":119999.99,"rate":5.0},{"min":120000,"max":null,"rate":5.5}]'::jsonb
    );
  END IF;

  SELECT COALESCE(jsonb_agg(row_data ORDER BY (row_data->>'closedNetValue')::numeric DESC, (row_data->>'closedValue')::numeric DESC, (row_data->>'quotedValue')::numeric DESC), '[]'::jsonb)
  INTO v_sellers
  FROM (
    SELECT jsonb_build_object(
      'userId', u.id,
      'fullName', u.full_name,
      'role', COALESCE(sm.role, u.role),
      'participatesInRanking', COALESCE(sm.participates_in_ranking, true),
      'monthlyGoal', COALESCE(sm.monthly_goal, 0),
      'commissionPct', COALESCE(sm.commission_pct, 0),
      'leadsCount', (
        SELECT count(*) FROM public.lead_assignments la
        WHERE la.tenant_id = v_tenant_uuid
          AND la.assigned_user_id = u.id
          AND la.assigned_at >= v_month_start AND la.assigned_at < v_month_end
      ),
      'quotedCount', (
        SELECT count(*) FROM public.lead_assignments la
        WHERE la.tenant_id = v_tenant_uuid
          AND la.assigned_user_id = u.id
          AND la.status IN ('orcado', 'em_acompanhamento', 'convertido', 'perdido')
          AND (la.commercial_proposal IS NOT NULL OR la.attachment_name IS NOT NULL)
          AND la.assigned_at >= v_month_start AND la.assigned_at < v_month_end
      ),
      'quotedValue', COALESCE((
        SELECT sum(COALESCE((la.commercial_proposal->>'finalOrderTotal')::numeric, l.estimated_max, 0))
        FROM public.lead_assignments la
        JOIN public.leads l ON l.id = la.lead_id
        WHERE la.tenant_id = v_tenant_uuid
          AND la.assigned_user_id = u.id
          AND la.status IN ('orcado', 'em_acompanhamento', 'convertido', 'perdido')
          AND la.assigned_at >= v_month_start AND la.assigned_at < v_month_end
      ), 0),
      'closedCount', (
        SELECT count(*) FROM public.orders o
        WHERE o.tenant_id = v_tenant_uuid
          AND o.cancelled_at IS NULL
          AND COALESCE(o.contract_status, '') <> 'cancelado'
          AND (
            o.seller_user_id = u.id
            OR (o.seller_user_id IS NULL AND (
              lower(COALESCE(o.seller_name, '')) = lower(u.full_name)
              OR EXISTS (SELECT 1 FROM public.lead_assignments la WHERE la.id = o.lead_assignment_id AND la.assigned_user_id = u.id)
            ))
          )
          AND o.created_at >= v_month_start AND o.created_at < v_month_end
      ),
      'closedValue', COALESCE((
        SELECT sum(COALESCE(o.contracted_value, o.total_value, 0))
        FROM public.orders o
        WHERE o.tenant_id = v_tenant_uuid
          AND o.cancelled_at IS NULL
          AND COALESCE(o.contract_status, '') <> 'cancelado'
          AND (
            o.seller_user_id = u.id
            OR (o.seller_user_id IS NULL AND (
              lower(COALESCE(o.seller_name, '')) = lower(u.full_name)
              OR EXISTS (SELECT 1 FROM public.lead_assignments la WHERE la.id = o.lead_assignment_id AND la.assigned_user_id = u.id)
            ))
          )
          AND o.created_at >= v_month_start AND o.created_at < v_month_end
      ), 0),
      'closedNetValue', COALESCE((
        SELECT sum(
          COALESCE(
            NULLIF((o.commercial_proposal->>'netStoreValue')::numeric, 0),
            o.contracted_value,
            o.total_value,
            0
          )
        )
        FROM public.orders o
        WHERE o.tenant_id = v_tenant_uuid
          AND o.cancelled_at IS NULL
          AND COALESCE(o.contract_status, '') <> 'cancelado'
          AND (
            o.seller_user_id = u.id
            OR (o.seller_user_id IS NULL AND (
              lower(COALESCE(o.seller_name, '')) = lower(u.full_name)
              OR EXISTS (SELECT 1 FROM public.lead_assignments la WHERE la.id = o.lead_assignment_id AND la.assigned_user_id = u.id)
            ))
          )
          AND o.created_at >= v_month_start AND o.created_at < v_month_end
      ), 0),
      'followUpCount', (
        SELECT count(*) FROM public.lead_assignments la
        WHERE la.tenant_id = v_tenant_uuid
          AND la.assigned_user_id = u.id
          AND la.status = 'em_acompanhamento'
          AND la.assigned_at >= v_month_start AND la.assigned_at < v_month_end
      ),
      'lostCount', (
        SELECT count(*) FROM public.lead_assignments la
        WHERE la.tenant_id = v_tenant_uuid
          AND la.assigned_user_id = u.id
          AND la.status = 'perdido'
          AND la.assigned_at >= v_month_start AND la.assigned_at < v_month_end
      ),
      'lostValue', COALESCE((
        SELECT sum(COALESCE((la.commercial_proposal->>'finalOrderTotal')::numeric, l.estimated_max, 0))
        FROM public.lead_assignments la
        JOIN public.leads l ON l.id = la.lead_id
        WHERE la.tenant_id = v_tenant_uuid
          AND la.assigned_user_id = u.id
          AND la.status = 'perdido'
          AND la.assigned_at >= v_month_start AND la.assigned_at < v_month_end
      ), 0)
    ) AS row_data
    FROM public.users u
    LEFT JOIN public.store_members sm ON sm.user_id = u.id AND sm.tenant_id = v_tenant_uuid
    WHERE (u.tenant_id = v_tenant_uuid OR sm.tenant_id = v_tenant_uuid)
      AND COALESCE(sm.is_active, u.is_active, true) = true
      AND COALESCE(sm.role, u.role) IN ('store_owner', 'store_manager', 'store_operator')
  ) t;

  SELECT COALESCE(jsonb_agg(lr ORDER BY (lr->>'count')::integer DESC), '[]'::jsonb)
  INTO v_loss_reasons
  FROM (
    SELECT jsonb_build_object(
      'reason', COALESCE(NULLIF(trim(la.loss_reason), ''), 'Sem motivo informado'),
      'status', la.status,
      'count', count(*),
      'totalValue', COALESCE(sum(COALESCE((la.commercial_proposal->>'finalOrderTotal')::numeric, l.estimated_max, 0)), 0)
    ) AS lr
    FROM public.lead_assignments la
    JOIN public.leads l ON l.id = la.lead_id
    WHERE la.tenant_id = v_tenant_uuid
      AND la.status IN ('perdido', 'em_acompanhamento')
      AND la.assigned_at >= v_month_start AND la.assigned_at < v_month_end
    GROUP BY COALESCE(NULLIF(trim(la.loss_reason), ''), 'Sem motivo informado'), la.status
  ) r;

  RETURN jsonb_build_object(
    'success', true,
    'month', v_month,
    'settings', v_settings,
    'sellers', v_sellers,
    'lossReasons', v_loss_reasons
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_store_sales_performance(TEXT, TEXT) TO authenticated, service_role;

-- 7. Atualizar get_erp_metrics desconsiderando contratos cancelados dos KPIs ativos (Contrato 5 e 7 intactos)
CREATE OR REPLACE FUNCTION public.get_erp_metrics(p_tenant_id text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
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

    -- 4. Métricas considerando escopo do perfil (Contrato 5: formalizacao_contratual sempre visível; exclui cancelados)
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
      AND o.cancelled_at IS NULL
      AND COALESCE(o.contract_status, '') <> 'cancelado'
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
          AND o.cancelled_at IS NULL
          AND COALESCE(o.contract_status, '') <> 'cancelado'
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
$function$;

GRANT EXECUTE ON FUNCTION public.get_erp_metrics(TEXT) TO anon, authenticated, service_role;

-- 8. Atualizar get_store_orders expondo cancelledAt e cancellationReason
CREATE OR REPLACE FUNCTION public.get_store_orders(p_tenant_id text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_target_uuid UUID := NULL;
    v_user_tenant_id UUID;
    v_is_admin BOOLEAN := false;
    v_user_id UUID;
    v_user_email TEXT;
    v_caller_role TEXT := NULL;
    v_effective_tenant_ids UUID[] := '{}';
    v_orders JSONB := '[]'::jsonb;
BEGIN
    v_user_id := auth.uid();
    v_user_email := lower(COALESCE(auth.jwt()->>'email', ''));
    v_user_tenant_id := public.current_tenant_id();
    v_is_admin := public.is_platform_admin();

    IF p_tenant_id IS NOT NULL AND trim(p_tenant_id) <> '' AND trim(p_tenant_id) <> 'all' THEN
        IF p_tenant_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            v_target_uuid := p_tenant_id::uuid;
        ELSE
            SELECT id INTO v_target_uuid FROM public.tenants 
            WHERE lower(name) = lower(p_tenant_id) 
               OR lower(email) = lower(p_tenant_id)
            LIMIT 1;
        END IF;
    END IF;

    IF v_user_id IS NULL AND NOT v_is_admin THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Acesso não autorizado: autenticação obrigatória para acessar o ERP.',
            'code', 'UNAUTHORIZED',
            'orders', '[]'::jsonb,
            'total', 0
        );
    END IF;

    IF v_is_admin THEN
        IF v_target_uuid IS NOT NULL THEN
            v_effective_tenant_ids := ARRAY[v_target_uuid];
        ELSE
            SELECT array_agg(id) INTO v_effective_tenant_ids FROM public.tenants;
        END IF;
    ELSE
        SELECT array_agg(DISTINCT t_id) INTO v_effective_tenant_ids
        FROM (
            SELECT id AS t_id FROM public.tenants 
            WHERE owner_id = v_user_id 
               OR (v_user_email <> '' AND (lower(owner_email) = v_user_email OR lower(email) = v_user_email))
            UNION
            SELECT tenant_id AS t_id FROM public.store_members 
            WHERE user_id = v_user_id AND is_active = true
            UNION
            SELECT tenant_id AS t_id FROM public.users 
            WHERE id = v_user_id AND is_active = true
            UNION
            SELECT v_user_tenant_id AS t_id WHERE v_user_tenant_id IS NOT NULL
        ) sub 
        WHERE t_id IS NOT NULL;

        IF v_effective_tenant_ids IS NULL OR array_length(v_effective_tenant_ids, 1) IS NULL OR array_length(v_effective_tenant_ids, 1) = 0 THEN
            RETURN jsonb_build_object(
                'success', false,
                'error', 'Acesso negado: o usuário não está vinculado a uma loja autorizada.',
                'code', 'FORBIDDEN',
                'orders', '[]'::jsonb,
                'total', 0
            );
        END IF;

        IF v_target_uuid IS NOT NULL THEN
            IF v_target_uuid = ANY(v_effective_tenant_ids) THEN
                v_effective_tenant_ids := ARRAY[v_target_uuid];
            ELSE
                RETURN jsonb_build_object(
                    'success', false,
                    'error', 'Acesso negado: a loja solicitada não pertence à sua conta.',
                    'code', 'FORBIDDEN',
                    'orders', '[]'::jsonb,
                    'total', 0
                );
            END IF;
        END IF;

        SELECT COALESCE(sm.role, u.role) INTO v_caller_role
        FROM public.users u
        LEFT JOIN public.store_members sm
          ON sm.user_id = u.id
         AND sm.tenant_id = ANY(v_effective_tenant_ids)
         AND sm.is_active = true
        WHERE u.id = v_user_id
        LIMIT 1;
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', o.order_number,
                'uuid', o.id,
                'orderNumber', o.order_number,
                'tenantId', o.tenant_id,
                'storeId', o.tenant_id,
                'leadId', a.lead_id,
                'assignmentId', o.lead_assignment_id,
                'sellerUserId', COALESCE(o.seller_user_id, a.assigned_user_id),
                'clientName', o.client_name,
                'phone', COALESCE(NULLIF(trim(o.client_phone), ''), l.whatsapp, l.phone),
                'clientEmail', COALESCE(NULLIF(trim(o.client_email), ''), l.email),
                'clientCpf', COALESCE(NULLIF(trim(o.client_cpf), ''), l.cpf),
                'clientRg', COALESCE(NULLIF(trim(o.client_rg), ''), l.rg),
                'clientCep', COALESCE(NULLIF(trim(o.client_cep), ''), l.cep),
                'sellerName', COALESCE(NULLIF(trim(o.seller_name), ''), 'Consultor Comercial'),
                'address', o.delivery_address,
                'billingAddress', COALESCE(NULLIF(trim(o.billing_address), ''), l.billing_address),
                'installationAddress', COALESCE(NULLIF(trim(o.installation_address), ''), l.installation_address, o.billing_address),
                'desiredDeadline', COALESCE(NULLIF(trim(o.desired_deadline), ''), l.desired_deadline),
                'city', COALESCE(NULLIF(trim(o.client_city), ''), l.city_name, split_part(o.delivery_address, ' / ', 1)),
                'state', COALESCE(NULLIF(trim(o.client_state), ''), l.state_uf, split_part(o.delivery_address, ' / ', 2)),
                'environment', o.environment_description,
                'totalValue', o.total_value,
                'contractedValue', COALESCE(o.contracted_value, o.total_value),
                'estimatedBudget', COALESCE(o.estimated_budget, o.total_value),
                'targetDeliveryDate', o.target_delivery_date,
                'completedAt', o.completed_at,
                'currentStage', o.current_stage,
                'stageNotes', o.stage_notes,
                'hasPendingIssues', o.has_pending_issues,
                'pendingNotes', o.pending_notes,
                'medicaoDone', o.medicao_done,
                'projectApproved', o.project_approved,
                'producaoDone', o.producao_done,
                'montagemDone', o.montagem_done,
                'clientConfirmedAceite', o.client_confirmed_aceite,
                'paymentAllocations', o.payment_allocations,
                'commercialProposal', o.commercial_proposal,
                'orderNotes', o.order_notes
            ) ||
            jsonb_build_object(
                'contractStatus', o.contract_status,
                'contractToken', o.contract_token,
                'contractVersion', COALESCE(o.contract_version, 1),
                'contractSnapshot', o.contract_snapshot,
                'contractSignedAt', o.contract_signed_at,
                'contractSignedByName', o.contract_signed_by_name,
                'contractSignedByCpf', o.contract_signed_by_cpf,
                'contractSignatureIp', o.contract_signature_ip,
                'contractSignatureImage', o.contract_signature_image,
                'contractPdfUrl', o.contract_pdf_url,
                'cancelledAt', o.cancelled_at,
                'cancellationReason', o.cancellation_reason,
                'createdAt', o.created_at,
                'updatedAt', o.updated_at,
                'documents', (
                    SELECT COALESCE(
                        jsonb_agg(
                            jsonb_build_object(
                                'id', d.id,
                                'stage', d.stage,
                                'docType', d.doc_type,
                                'fileName', d.file_name,
                                'filePath', d.file_path,
                                'fileSizeBytes', d.file_size_bytes,
                                'mimeType', d.mime_type,
                                'authorName', d.author_name,
                                'createdAt', d.created_at
                            ) ORDER BY d.created_at DESC
                        ), '[]'::jsonb
                    )
                    FROM order_documents d
                    WHERE d.order_id = o.id
                ),
                'timeline', (
                    SELECT COALESCE(
                        jsonb_agg(
                            jsonb_build_object(
                                'id', t.id,
                                'user', t.user_name,
                                'userRole', t.user_role,
                                'action', t.action_message,
                                'timestamp', t.created_at
                            ) ORDER BY t.created_at ASC
                        ), '[]'::jsonb
                    )
                    FROM order_audit_logs t
                    WHERE t.order_id = o.id
                )
            )
            ORDER BY o.created_at DESC
        ),
        '[]'::jsonb
    ) INTO v_orders
    FROM orders o
    LEFT JOIN leads l ON l.id = o.lead_assignment_id OR l.id = (SELECT lead_id FROM lead_assignments WHERE id = o.lead_assignment_id)
    LEFT JOIN lead_assignments a ON a.id = o.lead_assignment_id
    WHERE o.tenant_id = ANY(v_effective_tenant_ids)
      AND (
        v_is_admin
        OR COALESCE(v_caller_role, 'store_owner') <> 'store_operator'
        OR o.seller_user_id = v_user_id
        OR a.assigned_user_id = v_user_id
      );

    RETURN jsonb_build_object(
        'success', true,
        'orders', v_orders,
        'total', jsonb_array_length(v_orders),
        'tenant_ids', v_effective_tenant_ids
    );
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object(
        'success', false,
        'error', SQLERRM,
        'code', 'DATABASE_ERROR',
        'orders', '[]'::jsonb,
        'total', 0
    );
END;
$function$;
