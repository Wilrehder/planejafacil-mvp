-- ============================================================================
-- MIGRATION 38: AGENDA UNIFICADA (VISITAS, ENTREGAS/MONTAGENS, ANIVERSÁRIOS
-- DE CLIENTES E EQUIPE + CONTAS A PAGAR DO DONO) — 100% ADITIVA
-- ============================================================================

-- 1. Data de nascimento dos colaboradores (para aniversários da equipe na Agenda)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS birth_date DATE;

-- 2. Agendamento confirmado de Entrega e Início de Montagem em orders
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivery_scheduled_at DATE,
  ADD COLUMN IF NOT EXISTS delivery_period VARCHAR(20),
  ADD COLUMN IF NOT EXISTS assembly_scheduled_at DATE,
  ADD COLUMN IF NOT EXISTS assembly_period VARCHAR(20);

-- 3. Tabela de eventos manuais da Agenda (visitas/reuniões/lembretes)
CREATE TABLE IF NOT EXISTS public.store_calendar_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  event_type VARCHAR(30) NOT NULL DEFAULT 'visita',
  title TEXT NOT NULL,
  client_name TEXT,
  event_date DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  period VARCHAR(20),
  notes TEXT,
  assigned_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  lead_assignment_id UUID REFERENCES public.lead_assignments(id) ON DELETE SET NULL,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_store_calendar_events_tenant_date
  ON public.store_calendar_events (tenant_id, event_date);

ALTER TABLE public.store_calendar_events ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "store_calendar_events_tenant_policy"
    ON public.store_calendar_events
    FOR ALL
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
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 4. Atualizar store_list_team_members para incluir birthDate
CREATE OR REPLACE FUNCTION public.store_list_team_members(p_tenant_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_uuid UUID;
  v_members JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'members', '[]'::jsonb);
  END IF;
  IF p_tenant_id IS NULL OR p_tenant_id !~ '^[0-9a-fA-F-]{36}$' THEN
    RETURN jsonb_build_object('success', false, 'members', '[]'::jsonb);
  END IF;
  v_tenant_uuid := p_tenant_id::UUID;

  SELECT COALESCE(jsonb_agg(sub ORDER BY sub."queuePosition" NULLS LAST, sub."fullName" ASC), '[]'::jsonb)
  INTO v_members
  FROM (
    SELECT DISTINCT ON (u.id)
      u.id AS "userId",
      u.full_name AS "fullName",
      u.email,
      u.cpf,
      u.birth_date AS "birthDate",
      COALESCE(sm.role, u.role) AS role,
      COALESCE(sm.is_active, u.is_active, true) AS "isActive",
      COALESCE(sm.monthly_goal, 0) AS "monthlyGoal",
      COALESCE(sm.commission_pct, 0) AS "commissionPct",
      sm.queue_position AS "queuePosition",
      COALESCE(sm.is_in_lead_queue, false) AS "isInLeadQueue",
      sm.last_lead_assigned_at AS "lastLeadAssignedAt",
      u.last_sign_in_at AS "lastSignInAt",
      u.must_change_password AS "mustChangePassword"
    FROM public.users u
    LEFT JOIN public.store_members sm
      ON sm.user_id = u.id AND sm.tenant_id = v_tenant_uuid
    WHERE u.tenant_id = v_tenant_uuid
       OR sm.tenant_id = v_tenant_uuid
  ) sub;

  RETURN jsonb_build_object('success', true, 'members', v_members);
END;
$$;

-- 5. RPC para atualizar birth_date do colaborador sem criar overload em store_upsert_team_member
CREATE OR REPLACE FUNCTION public.store_update_member_birth_date(
  p_user_id UUID,
  p_birth_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Não autenticado.');
  END IF;
  UPDATE public.users
  SET birth_date = p_birth_date,
      updated_at = now()
  WHERE id = p_user_id;
  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.store_update_member_birth_date(UUID, DATE) TO authenticated, service_role;

-- 6. RPC: Agendar Entrega e/ou Início de Montagem em um Pedido do ERP
CREATE OR REPLACE FUNCTION public.schedule_order_logistics(
  p_order_id UUID,
  p_delivery_date DATE DEFAULT NULL,
  p_delivery_period TEXT DEFAULT NULL,
  p_assembly_date DATE DEFAULT NULL,
  p_assembly_period TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order RECORD;
  v_caller_name TEXT;
  v_desc TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Não autenticado.');
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Pedido não encontrado.');
  END IF;

  UPDATE public.orders
  SET delivery_scheduled_at = COALESCE(p_delivery_date, delivery_scheduled_at),
      delivery_period = COALESCE(NULLIF(trim(p_delivery_period), ''), delivery_period),
      assembly_scheduled_at = COALESCE(p_assembly_date, assembly_scheduled_at),
      assembly_period = COALESCE(NULLIF(trim(p_assembly_period), ''), assembly_period),
      updated_at = now()
  WHERE id = p_order_id;

  SELECT COALESCE(full_name, email, 'Equipe') INTO v_caller_name FROM public.users WHERE id = auth.uid();

  v_desc := 'Agendamento atualizado no pedido ' || v_order.order_number || ' (' || v_order.client_name || '):'
    || CASE WHEN p_delivery_date IS NOT NULL THEN ' Entrega em ' || to_char(p_delivery_date, 'DD/MM/YYYY') || COALESCE(' (' || p_delivery_period || ')', '') ELSE '' END
    || CASE WHEN p_assembly_date IS NOT NULL THEN ' | Montagem em ' || to_char(p_assembly_date, 'DD/MM/YYYY') || COALESCE(' (' || p_assembly_period || ')', '') ELSE '' END;

  INSERT INTO public.order_audit_logs (order_id, tenant_id, user_id, user_name, user_role, action_message, created_at)
  VALUES (p_order_id, v_order.tenant_id, auth.uid(), v_caller_name, 'store_operator', v_desc, now());

  INSERT INTO public.store_activity_logs (tenant_id, user_id, user_name, user_role, action_type, entity_type, entity_id, description)
  VALUES (v_order.tenant_id, auth.uid(), v_caller_name, 'store_operator', 'order_logistics_scheduled', 'order', p_order_id::text, v_desc);

  RETURN jsonb_build_object('success', true, 'orderNumber', v_order.order_number);
END;
$$;

GRANT EXECUTE ON FUNCTION public.schedule_order_logistics(UUID, DATE, TEXT, DATE, TEXT) TO authenticated, service_role;

-- 7. RPC ÚNICA DO CALENDÁRIO UNIFICADO (RESPEITANDO ISOLAMENTO POR PERFIL)
CREATE OR REPLACE FUNCTION public.get_store_calendar_feed(
  p_tenant_id TEXT,
  p_month TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_uuid UUID;
  v_month TEXT;
  v_year_num INT;
  v_month_num INT;
  v_month_start DATE;
  v_month_end DATE;
  v_is_admin BOOLEAN;
  v_caller_role TEXT;
  v_caller_name TEXT;
  v_visits JSONB;
  v_logistics JSONB;
  v_client_birthdays JSONB;
  v_team_birthdays JSONB;
  v_payables JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED');
  END IF;
  IF p_tenant_id IS NULL OR p_tenant_id !~ '^[0-9a-fA-F-]{36}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Loja inválida');
  END IF;

  v_tenant_uuid := p_tenant_id::UUID;
  v_is_admin := public.is_platform_admin();
  v_month := COALESCE(NULLIF(trim(p_month), ''), to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM'));
  v_year_num := split_part(v_month, '-', 1)::INT;
  v_month_num := split_part(v_month, '-', 2)::INT;
  v_month_start := make_date(v_year_num, v_month_num, 1);
  v_month_end := (v_month_start + INTERVAL '1 month' - INTERVAL '1 day')::DATE;

  SELECT COALESCE(sm.role, u.role), u.full_name
  INTO v_caller_role, v_caller_name
  FROM public.users u
  LEFT JOIN public.store_members sm ON sm.user_id = u.id AND sm.tenant_id = v_tenant_uuid
  WHERE u.id = auth.uid()
  LIMIT 1;

  -- A) Visitas / Agendamentos Manuais (vendedor vê só os seus; gerente/dono veem todos)
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', e.id,
    'kind', 'visita',
    'title', e.title,
    'clientName', e.client_name,
    'date', to_char(e.event_date, 'YYYY-MM-DD'),
    'startTime', to_char(e.start_time, 'HH24:MI'),
    'endTime', to_char(e.end_time, 'HH24:MI'),
    'period', e.period,
    'notes', e.notes,
    'assignedUserId', e.assigned_user_id,
    'assignedUserName', COALESCE(u.full_name, 'Equipe'),
    'orderId', e.order_id,
    'leadAssignmentId', e.lead_assignment_id
  ) ORDER BY e.event_date ASC, e.start_time ASC NULLS LAST), '[]'::jsonb)
  INTO v_visits
  FROM public.store_calendar_events e
  LEFT JOIN public.users u ON u.id = e.assigned_user_id
  WHERE e.tenant_id = v_tenant_uuid
    AND e.event_date BETWEEN v_month_start AND v_month_end
    AND (
      v_is_admin
      OR COALESCE(v_caller_role, 'store_owner') <> 'store_operator'
      OR e.assigned_user_id = auth.uid()
      OR e.created_by = auth.uid()
    );

  -- B) Entregas e Montagens agendadas nos Pedidos do ERP
  -- Vendedor vê apenas dos seus pedidos; Gerente, Dono e Montador veem todos
  SELECT COALESCE(jsonb_agg(item ORDER BY item->>'date' ASC), '[]'::jsonb)
  INTO v_logistics
  FROM (
    SELECT jsonb_build_object(
      'id', 'del-' || o.id::text,
      'kind', 'entrega',
      'orderId', o.id,
      'orderNumber', o.order_number,
      'title', 'Entrega ' || o.order_number || ' — ' || o.client_name,
      'clientName', o.client_name,
      'date', to_char(o.delivery_scheduled_at, 'YYYY-MM-DD'),
      'period', COALESCE(o.delivery_period, 'comercial'),
      'assignedUserId', o.seller_user_id,
      'assignedUserName', COALESCE(o.seller_name, 'Consultor')
    ) AS item
    FROM public.orders o
    WHERE o.tenant_id = v_tenant_uuid
      AND o.delivery_scheduled_at BETWEEN v_month_start AND v_month_end
      AND (
        v_is_admin
        OR COALESCE(v_caller_role, 'store_owner') <> 'store_operator'
        OR o.seller_user_id = auth.uid()
        OR (o.seller_user_id IS NULL AND v_caller_name IS NOT NULL AND lower(COALESCE(o.seller_name, '')) = lower(v_caller_name))
      )
    UNION ALL
    SELECT jsonb_build_object(
      'id', 'asm-' || o.id::text,
      'kind', 'montagem',
      'orderId', o.id,
      'orderNumber', o.order_number,
      'title', 'Montagem ' || o.order_number || ' — ' || o.client_name,
      'clientName', o.client_name,
      'date', to_char(o.assembly_scheduled_at, 'YYYY-MM-DD'),
      'period', COALESCE(o.assembly_period, 'comercial'),
      'assignedUserId', o.seller_user_id,
      'assignedUserName', COALESCE(o.seller_name, 'Consultor')
    ) AS item
    FROM public.orders o
    WHERE o.tenant_id = v_tenant_uuid
      AND o.assembly_scheduled_at BETWEEN v_month_start AND v_month_end
      AND (
        v_is_admin
        OR COALESCE(v_caller_role, 'store_owner') <> 'store_operator'
        OR o.seller_user_id = auth.uid()
        OR (o.seller_user_id IS NULL AND v_caller_name IS NOT NULL AND lower(COALESCE(o.seller_name, '')) = lower(v_caller_name))
      )
  ) sub;

  -- C) Aniversários de Clientes (somente clientes reais com birth_date preenchido)
  SELECT COALESCE(jsonb_agg(item ORDER BY item->>'date' ASC), '[]'::jsonb)
  INTO v_client_birthdays
  FROM (
    SELECT DISTINCT ON (l.id)
      jsonb_build_object(
        'id', 'bday-cli-' || l.id::text,
        'kind', 'aniversario_cliente',
        'title', 'Aniversário: ' || l.name,
        'clientName', l.name,
        'phone', COALESCE(NULLIF(trim(l.whatsapp), ''), l.phone),
        'date', to_char(
          make_date(
            v_year_num,
            v_month_num,
            LEAST(
              EXTRACT(DAY FROM (
                CASE
                  WHEN l.birth_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN l.birth_date::date
                  WHEN l.birth_date ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}$' THEN to_date(l.birth_date, 'DD/MM/YYYY')
                  ELSE NULL
                END
              ))::INT,
              EXTRACT(DAY FROM v_month_end)::INT
            )
          ),
          'YYYY-MM-DD'
        ),
        'assignedUserId', COALESCE(o.seller_user_id, la.assigned_user_id),
        'assignedUserName', COALESCE(u_sel.full_name, o.seller_name, 'Consultor'),
        'orderNumber', o.order_number
      ) AS item
    FROM public.lead_assignments la
    JOIN public.leads l ON l.id = la.lead_id
    LEFT JOIN public.orders o ON o.lead_assignment_id = la.id
    LEFT JOIN public.users u_sel ON u_sel.id = COALESCE(o.seller_user_id, la.assigned_user_id)
    WHERE la.tenant_id = v_tenant_uuid
      AND l.birth_date IS NOT NULL
      AND (
        (l.birth_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND EXTRACT(MONTH FROM l.birth_date::date) = v_month_num)
        OR
        (l.birth_date ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}$' AND EXTRACT(MONTH FROM to_date(l.birth_date, 'DD/MM/YYYY')) = v_month_num)
      )
      AND (
        v_is_admin
        OR COALESCE(v_caller_role, 'store_owner') <> 'store_operator'
        OR COALESCE(o.seller_user_id, la.assigned_user_id) = auth.uid()
      )
  ) sub;

  -- D) Aniversários da Equipe (visível para TODA a equipe da loja)
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', 'bday-team-' || u.id::text,
    'kind', 'aniversario_equipe',
    'title', 'Aniversário na Equipe: ' || u.full_name,
    'clientName', u.full_name,
    'date', to_char(
      make_date(v_year_num, v_month_num, LEAST(EXTRACT(DAY FROM u.birth_date)::INT, EXTRACT(DAY FROM v_month_end)::INT)),
      'YYYY-MM-DD'
    ),
    'assignedUserId', u.id,
    'assignedUserName', u.full_name
  ) ORDER BY EXTRACT(DAY FROM u.birth_date) ASC), '[]'::jsonb)
  INTO v_team_birthdays
  FROM public.users u
  LEFT JOIN public.store_members sm ON sm.user_id = u.id AND sm.tenant_id = v_tenant_uuid
  WHERE (u.tenant_id = v_tenant_uuid OR sm.tenant_id = v_tenant_uuid)
    AND COALESCE(sm.is_active, u.is_active, true) = true
    AND u.birth_date IS NOT NULL
    AND EXTRACT(MONTH FROM u.birth_date) = v_month_num;

  -- E) Contas a Pagar (SOMENTE Dono / Admin)
  IF v_is_admin OR COALESCE(v_caller_role, 'store_owner') = 'store_owner' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', exp.id,
      'kind', 'conta_pagar',
      'title', exp.description,
      'amount', exp.amount,
      'expenseType', exp.expense_type,
      'status', COALESCE(exp.status, 'pago'),
      'date', to_char(COALESCE(exp.due_date, exp.paid_at, exp.created_at::date), 'YYYY-MM-DD')
    ) ORDER BY COALESCE(exp.due_date, exp.paid_at) ASC), '[]'::jsonb)
    INTO v_payables
    FROM public.store_expenses exp
    WHERE exp.tenant_id = v_tenant_uuid
      AND (
        exp.reference_month = v_month
        OR COALESCE(exp.due_date, exp.paid_at) BETWEEN v_month_start AND v_month_end
      );
  ELSE
    v_payables := '[]'::jsonb;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'month', v_month,
    'events', COALESCE(v_visits, '[]'::jsonb)
      || COALESCE(v_logistics, '[]'::jsonb)
      || COALESCE(v_client_birthdays, '[]'::jsonb)
      || COALESCE(v_team_birthdays, '[]'::jsonb)
      || COALESCE(v_payables, '[]'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_store_calendar_feed(TEXT, TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
