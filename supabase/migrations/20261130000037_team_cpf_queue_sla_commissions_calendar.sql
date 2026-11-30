-- ============================================================================
-- MIGRATION 37: GESTÃO COMERCIAL COMPLETA, LOGIN POR CPF, PERFIS, FILA DA VEZ,
-- SLA 1H (09H-17H), EM ACOMPANHAMENTO, METAS/COMISSÕES, AUDITORIA E CALENDÁRIO
-- 100% ADITIVA E NÃO-DESTRUTIVA (PRESERVA TODOS OS 7 CONTRATOS DO AGENTS.MD)
-- ============================================================================

-- 1. IDENTIDADE, CPF E PERFIS (users + store_members)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS cpf VARCHAR(14);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_cpf_digits_unique
  ON public.users (regexp_replace(cpf, '[^0-9]', '', 'g'))
  WHERE cpf IS NOT NULL AND length(regexp_replace(cpf, '[^0-9]', '', 'g')) = 11;

ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.users ADD CONSTRAINT users_role_check
  CHECK ((role)::text = ANY (ARRAY[
    'platform_admin',
    'store_owner',
    'store_manager',
    'store_operator',
    'store_assembler',
    'consumer'
  ]::text[]));

ALTER TABLE public.store_members DROP CONSTRAINT IF EXISTS store_members_role_check;
ALTER TABLE public.store_members ADD CONSTRAINT store_members_role_check
  CHECK ((role)::text = ANY (ARRAY[
    'platform_admin',
    'store_owner',
    'store_manager',
    'store_operator',
    'store_assembler'
  ]::text[]));

ALTER TABLE public.store_members
  ADD COLUMN IF NOT EXISTS monthly_goal NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS commission_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS queue_position INTEGER,
  ADD COLUMN IF NOT EXISTS is_in_lead_queue BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_lead_assigned_at TIMESTAMPTZ;

-- 2. AUDITORIA GERAL DA LOJA (QUEM CRIOU, EDITOU, REMOVEU OU TRANSFERIU)
CREATE TABLE IF NOT EXISTS public.store_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  user_name TEXT NOT NULL DEFAULT 'Sistema',
  user_role TEXT NOT NULL DEFAULT 'system',
  action_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  description TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_store_activity_logs_tenant_created
  ON public.store_activity_logs (tenant_id, created_at DESC);

ALTER TABLE public.store_activity_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "store_activity_logs_select_policy" ON public.store_activity_logs;
CREATE POLICY "store_activity_logs_select_policy"
  ON public.store_activity_logs
  FOR SELECT
  USING (
    public.is_platform_admin()
    OR tenant_id = public.current_tenant_id()
    OR tenant_id IN (
      SELECT sm.tenant_id FROM public.store_members sm
      WHERE sm.user_id = auth.uid() AND sm.is_active = true
    )
    OR tenant_id IN (
      SELECT t.id FROM public.tenants t
      WHERE t.owner_id = auth.uid()
         OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
         OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', ''))
    )
  );

DROP POLICY IF EXISTS "store_activity_logs_insert_policy" ON public.store_activity_logs;
CREATE POLICY "store_activity_logs_insert_policy"
  ON public.store_activity_logs
  FOR INSERT
  WITH CHECK (
    public.is_platform_admin()
    OR tenant_id = public.current_tenant_id()
    OR tenant_id IN (
      SELECT sm.tenant_id FROM public.store_members sm
      WHERE sm.user_id = auth.uid() AND sm.is_active = true
    )
  );

-- 3. VÍNCULO DE VENDEDOR, SLA 1H (09H-17H) E STATUS "EM ACOMPANHAMENTO"
ALTER TABLE public.lead_assignments
  ADD COLUMN IF NOT EXISTS assigned_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_user_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS first_contact_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sla_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reassignment_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS follow_up_notes TEXT;

CREATE INDEX IF NOT EXISTS idx_lead_assignments_assigned_user
  ON public.lead_assignments (tenant_id, assigned_user_id);

CREATE INDEX IF NOT EXISTS idx_lead_assignments_sla_pending
  ON public.lead_assignments (tenant_id, sla_expires_at)
  WHERE status = 'novo' AND first_contact_at IS NULL AND assigned_user_id IS NOT NULL;

ALTER TABLE public.lead_assignments DROP CONSTRAINT IF EXISTS lead_assignments_status_check;
ALTER TABLE public.lead_assignments ADD CONSTRAINT lead_assignments_status_check
  CHECK ((status)::text = ANY (ARRAY[
    'novo',
    'em_atendimento',
    'orcado',
    'em_acompanhamento',
    'convertido',
    'perdido'
  ]::text[]));

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS seller_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_orders_seller_user
  ON public.orders (tenant_id, seller_user_id);

-- Configurações comerciais da loja: SLA, horário comercial (09h-17h) e janela de ranking
ALTER TABLE public.store_commercial_settings
  ADD COLUMN IF NOT EXISTS sla_minutes INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS business_hours_start TIME NOT NULL DEFAULT '09:00',
  ADD COLUMN IF NOT EXISTS business_hours_end TIME NOT NULL DEFAULT '17:00',
  ADD COLUMN IF NOT EXISTS ranking_visible_to_sellers BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS ranking_visible_day_start INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS ranking_visible_day_end INTEGER NOT NULL DEFAULT 31;

-- 4. CALENDÁRIO DE CONTAS A PAGAR (evolução de store_expenses)
ALTER TABLE public.store_expenses
  ADD COLUMN IF NOT EXISTS due_date DATE,
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'pago',
  ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS supplier_name TEXT;

UPDATE public.store_expenses
SET due_date = COALESCE(paid_at, created_at::date)
WHERE due_date IS NULL;

-- 5. FUNÇÃO DE CÁLCULO DE SLA EM HORÁRIO COMERCIAL (09h00 - 17h00 America/Sao_Paulo)
CREATE OR REPLACE FUNCTION public.calculate_business_sla_deadline(
  p_start TIMESTAMPTZ DEFAULT now(),
  p_sla_minutes INTEGER DEFAULT 60,
  p_start_hour TIME DEFAULT '09:00'::time,
  p_end_hour TIME DEFAULT '17:00'::time
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_local TIMESTAMP;
  v_day DATE;
  v_time TIME;
  v_remaining INTEGER;
  v_avail_today INTEGER;
  v_guard INTEGER := 0;
BEGIN
  v_remaining := GREATEST(COALESCE(p_sla_minutes, 60), 1);
  v_local := p_start AT TIME ZONE 'America/Sao_Paulo';

  WHILE v_remaining > 0 AND v_guard < 30 LOOP
    v_guard := v_guard + 1;
    v_day := v_local::date;
    v_time := v_local::time;

    -- Pula domingo (dow = 0)
    IF EXTRACT(DOW FROM v_day) = 0 THEN
      v_local := ((v_day + 1)::timestamp + p_start_hour);
      CONTINUE;
    END IF;

    -- Antes do horário comercial -> começa na abertura do mesmo dia
    IF v_time < p_start_hour THEN
      v_local := (v_day::timestamp + p_start_hour);
      v_time := p_start_hour;
    END IF;

    -- Depois do horário comercial -> vai para abertura do próximo dia
    IF v_time >= p_end_hour THEN
      v_local := ((v_day + 1)::timestamp + p_start_hour);
      CONTINUE;
    END IF;

    -- Minutos disponíveis hoje até p_end_hour
    v_avail_today := FLOOR(EXTRACT(EPOCH FROM (p_end_hour - v_time)) / 60.0)::INTEGER;
    IF v_avail_today >= v_remaining THEN
      v_local := v_local + make_interval(mins => v_remaining);
      v_remaining := 0;
    ELSE
      v_remaining := v_remaining - v_avail_today;
      v_local := ((v_day + 1)::timestamp + p_start_hour);
    END IF;
  END LOOP;

  RETURN v_local AT TIME ZONE 'America/Sao_Paulo';
END;
$$;

-- 6. RPC: RESOLVER E-MAIL PARA LOGIN POR CPF (SEGURA, SEM EXPOR LISTA DE USUÁRIOS)
CREATE OR REPLACE FUNCTION public.resolve_login_email_by_cpf(p_cpf TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_digits TEXT;
  v_email TEXT;
  v_active BOOLEAN;
BEGIN
  v_digits := regexp_replace(COALESCE(p_cpf, ''), '[^0-9]', '', 'g');
  IF length(v_digits) <> 11 THEN
    RETURN jsonb_build_object('found', false, 'error', 'CPF inválido. Informe 11 dígitos.');
  END IF;

  SELECT u.email, u.is_active
  INTO v_email, v_active
  FROM public.users u
  WHERE regexp_replace(COALESCE(u.cpf, ''), '[^0-9]', '', 'g') = v_digits
  LIMIT 1;

  IF v_email IS NULL THEN
    RETURN jsonb_build_object('found', false, 'error', 'CPF não encontrado. Verifique com o gerente da loja.');
  END IF;

  IF COALESCE(v_active, false) = false THEN
    RETURN jsonb_build_object('found', false, 'error', 'Este usuário está desativado. Procure o gerente ou dono da loja.');
  END IF;

  RETURN jsonb_build_object('found', true, 'email', v_email);
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_login_email_by_cpf(TEXT) TO anon, authenticated, service_role;

-- 7. RPC: REGISTRAR E CONSULTAR AUDITORIA DA LOJA
CREATE OR REPLACE FUNCTION public.log_store_activity(
  p_tenant_id TEXT,
  p_action_type TEXT,
  p_entity_type TEXT,
  p_entity_id TEXT,
  p_description TEXT,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_uuid UUID;
  v_uid UUID;
  v_uname TEXT;
  v_urole TEXT;
BEGIN
  IF p_tenant_id IS NULL OR p_tenant_id !~ '^[0-9a-fA-F-]{36}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Tenant inválido');
  END IF;
  v_tenant_uuid := p_tenant_id::UUID;
  v_uid := auth.uid();

  SELECT COALESCE(full_name, email, 'Operador'), COALESCE(role, 'store_operator')
  INTO v_uname, v_urole
  FROM public.users
  WHERE id = v_uid;

  INSERT INTO public.store_activity_logs (
    tenant_id, user_id, user_name, user_role, action_type, entity_type, entity_id, description, metadata
  ) VALUES (
    v_tenant_uuid, v_uid, COALESCE(v_uname, 'Sistema'), COALESCE(v_urole, 'system'),
    p_action_type, p_entity_type, p_entity_id, p_description, COALESCE(p_metadata, '{}'::jsonb)
  );

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.log_store_activity(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_store_activity_logs(
  p_tenant_id TEXT,
  p_limit INTEGER DEFAULT 50
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_uuid UUID;
  v_logs JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'logs', '[]'::jsonb);
  END IF;
  IF p_tenant_id IS NULL OR p_tenant_id !~ '^[0-9a-fA-F-]{36}$' THEN
    RETURN jsonb_build_object('success', false, 'logs', '[]'::jsonb);
  END IF;
  v_tenant_uuid := p_tenant_id::UUID;

  SELECT COALESCE(jsonb_agg(sub), '[]'::jsonb)
  INTO v_logs
  FROM (
    SELECT id, user_id AS "userId", user_name AS "userName", user_role AS "userRole",
           action_type AS "actionType", entity_type AS "entityType", entity_id AS "entityId",
           description, metadata, created_at AS "createdAt"
    FROM public.store_activity_logs
    WHERE tenant_id = v_tenant_uuid
    ORDER BY created_at DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
  ) sub;

  RETURN jsonb_build_object('success', true, 'logs', v_logs);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_store_activity_logs(TEXT, INTEGER) TO authenticated, service_role;

-- 8. RPCs DE GESTÃO DE EQUIPE DA LOJA (DONO / GERENTE / ADMIN)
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

GRANT EXECUTE ON FUNCTION public.store_list_team_members(TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.store_upsert_team_member(
  p_tenant_id TEXT,
  p_user_id UUID DEFAULT NULL,
  p_full_name TEXT DEFAULT NULL,
  p_cpf TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL,
  p_role TEXT DEFAULT 'store_operator',
  p_temp_password TEXT DEFAULT NULL,
  p_monthly_goal NUMERIC DEFAULT 0,
  p_commission_pct NUMERIC DEFAULT 0,
  p_is_active BOOLEAN DEFAULT true,
  p_is_in_lead_queue BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
  v_tenant_uuid UUID;
  v_caller_role TEXT;
  v_is_admin BOOLEAN;
  v_cpf_digits TEXT;
  v_final_email TEXT;
  v_target_uid UUID;
  v_hashed_password TEXT;
  v_next_queue_pos INTEGER;
  v_caller_name TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Sessão não autenticada.');
  END IF;
  IF p_tenant_id IS NULL OR p_tenant_id !~ '^[0-9a-fA-F-]{36}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Loja inválida.');
  END IF;
  v_tenant_uuid := p_tenant_id::UUID;
  v_is_admin := public.is_platform_admin();

  SELECT COALESCE(sm.role, u.role), COALESCE(u.full_name, u.email, 'Gestor')
  INTO v_caller_role, v_caller_name
  FROM public.users u
  LEFT JOIN public.store_members sm ON sm.user_id = u.id AND sm.tenant_id = v_tenant_uuid
  WHERE u.id = auth.uid();

  IF NOT v_is_admin AND v_caller_role NOT IN ('store_owner', 'store_manager') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Apenas o Dono ou Gerente pode gerenciar a equipe.');
  END IF;

  IF v_caller_role = 'store_manager' AND p_role IN ('store_owner', 'store_manager') AND NOT v_is_admin THEN
    RETURN jsonb_build_object('success', false, 'error', 'Apenas o Dono da loja pode criar ou editar Donos e Gerentes.');
  END IF;

  IF p_role NOT IN ('store_owner', 'store_manager', 'store_operator', 'store_assembler') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Papel inválido.');
  END IF;

  v_cpf_digits := NULLIF(regexp_replace(COALESCE(p_cpf, ''), '[^0-9]', '', 'g'), '');
  IF v_cpf_digits IS NOT NULL AND length(v_cpf_digits) <> 11 THEN
    RETURN jsonb_build_object('success', false, 'error', 'CPF deve conter exatamente 11 dígitos.');
  END IF;

  -- Verifica duplicidade de CPF em outro usuário
  IF v_cpf_digits IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.users u
    WHERE regexp_replace(COALESCE(u.cpf, ''), '[^0-9]', '', 'g') = v_cpf_digits
      AND (p_user_id IS NULL OR u.id <> p_user_id)
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Este CPF já está cadastrado para outro usuário.');
  END IF;

  IF p_user_id IS NOT NULL THEN
    -- ATUALIZAÇÃO DE MEMBRO EXISTENTE
    v_target_uid := p_user_id;

    UPDATE public.users
    SET full_name = COALESCE(NULLIF(trim(p_full_name), ''), full_name),
        cpf = COALESCE(v_cpf_digits, cpf),
        role = p_role,
        is_active = COALESCE(p_is_active, is_active),
        updated_at = now()
    WHERE id = v_target_uid;

    IF p_temp_password IS NOT NULL AND length(trim(p_temp_password)) >= 6 THEN
      v_hashed_password := extensions.crypt(trim(p_temp_password), extensions.gen_salt('bf'));
      UPDATE auth.users
      SET encrypted_password = v_hashed_password,
          updated_at = now()
      WHERE id = v_target_uid;
    END IF;

    INSERT INTO public.store_members (
      tenant_id, user_id, role, is_active, monthly_goal, commission_pct, is_in_lead_queue, updated_at
    ) VALUES (
      v_tenant_uuid, v_target_uid, p_role, COALESCE(p_is_active, true),
      COALESCE(p_monthly_goal, 0), COALESCE(p_commission_pct, 0),
      COALESCE(p_is_in_lead_queue, false), now()
    )
    ON CONFLICT (tenant_id, user_id) DO UPDATE SET
      role = EXCLUDED.role,
      is_active = EXCLUDED.is_active,
      monthly_goal = EXCLUDED.monthly_goal,
      commission_pct = EXCLUDED.commission_pct,
      is_in_lead_queue = EXCLUDED.is_in_lead_queue,
      updated_at = now();

    INSERT INTO public.store_activity_logs (
      tenant_id, user_id, user_name, user_role, action_type, entity_type, entity_id, description
    ) VALUES (
      v_tenant_uuid, auth.uid(), v_caller_name, COALESCE(v_caller_role, 'store_owner'),
      'team_member_updated', 'user', v_target_uid::text,
      'Atualizou cadastro de ' || COALESCE(p_full_name, 'membro') || ' (Papel: ' || p_role || ', Meta: R$ ' || COALESCE(p_monthly_goal, 0) || ', Comissão: ' || COALESCE(p_commission_pct, 0) || '%).'
    );

    RETURN jsonb_build_object('success', true, 'userId', v_target_uid, 'mode', 'updated');
  ELSE
    -- CRIAÇÃO DE NOVO MEMBRO
    IF NULLIF(trim(COALESCE(p_full_name, '')), '') IS NULL THEN
      RETURN jsonb_build_object('success', false, 'error', 'Informe o nome completo.');
    END IF;

    v_final_email := lower(NULLIF(trim(COALESCE(p_email, '')), ''));
    IF v_final_email IS NULL THEN
      IF v_cpf_digits IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Informe o CPF ou o E-mail para criar o acesso.');
      END IF;
      v_final_email := 'cpf.' || v_cpf_digits || '@acesso.planejafacil.local';
    END IF;

    -- Verifica se já existe no auth.users
    SELECT id INTO v_target_uid FROM auth.users WHERE lower(email) = v_final_email LIMIT 1;

    IF v_target_uid IS NULL THEN
      v_target_uid := gen_random_uuid();
      v_hashed_password := extensions.crypt(COALESCE(NULLIF(trim(p_temp_password), ''), 'PlanejaFacil2026!'), extensions.gen_salt('bf'));

      INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
        created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
      ) VALUES (
        '00000000-0000-0000-0000-000000000000',
        v_target_uid, 'authenticated', 'authenticated', v_final_email, v_hashed_password,
        now(),
        jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', p_role, 'store_id', v_tenant_uuid),
        jsonb_build_object('full_name', trim(p_full_name)),
        now(), now(), '', '', '', ''
      );

      INSERT INTO auth.identities (
        id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
      ) VALUES (
        gen_random_uuid(), v_target_uid,
        jsonb_build_object('sub', v_target_uid::text, 'email', v_final_email),
        'email', v_target_uid::text, now(), now(), now()
      );
    END IF;

    INSERT INTO public.users (
      id, tenant_id, full_name, email, cpf, role, is_active, must_change_password, created_at, updated_at
    ) VALUES (
      v_target_uid, v_tenant_uuid, trim(p_full_name), v_final_email, v_cpf_digits,
      p_role, COALESCE(p_is_active, true), false, now(), now()
    )
    ON CONFLICT (id) DO UPDATE SET
      tenant_id = v_tenant_uuid,
      full_name = EXCLUDED.full_name,
      cpf = COALESCE(EXCLUDED.cpf, public.users.cpf),
      role = EXCLUDED.role,
      is_active = EXCLUDED.is_active,
      updated_at = now();

    SELECT COALESCE(MAX(queue_position), 0) + 1 INTO v_next_queue_pos
    FROM public.store_members
    WHERE tenant_id = v_tenant_uuid;

    INSERT INTO public.store_members (
      tenant_id, user_id, role, is_active, monthly_goal, commission_pct, queue_position, is_in_lead_queue, created_at, updated_at
    ) VALUES (
      v_tenant_uuid, v_target_uid, p_role, COALESCE(p_is_active, true),
      COALESCE(p_monthly_goal, 0), COALESCE(p_commission_pct, 0),
      CASE WHEN p_role = 'store_operator' THEN v_next_queue_pos ELSE NULL END,
      COALESCE(p_is_in_lead_queue, p_role = 'store_operator'),
      now(), now()
    )
    ON CONFLICT (tenant_id, user_id) DO UPDATE SET
      role = EXCLUDED.role,
      is_active = EXCLUDED.is_active,
      monthly_goal = EXCLUDED.monthly_goal,
      commission_pct = EXCLUDED.commission_pct,
      is_in_lead_queue = EXCLUDED.is_in_lead_queue,
      updated_at = now();

    INSERT INTO public.store_activity_logs (
      tenant_id, user_id, user_name, user_role, action_type, entity_type, entity_id, description
    ) VALUES (
      v_tenant_uuid, auth.uid(), v_caller_name, COALESCE(v_caller_role, 'store_owner'),
      'team_member_created', 'user', v_target_uid::text,
      'Cadastrou ' || trim(p_full_name) || ' como ' || p_role || CASE WHEN v_cpf_digits IS NOT NULL THEN ' (CPF vinculado)' ELSE '' END || '.'
    );

    RETURN jsonb_build_object('success', true, 'userId', v_target_uid, 'email', v_final_email, 'mode', 'created');
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.store_upsert_team_member(TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, BOOLEAN, BOOLEAN) TO authenticated, service_role;

-- 9. FILA DA VEZ (DISTRIBUIÇÃO AUTOMÁTICA + MANUAL) E SLA 1H (09h-17h)
CREATE OR REPLACE FUNCTION public.store_save_lead_queue(
  p_tenant_id TEXT,
  p_user_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_uuid UUID;
  v_idx INTEGER := 1;
  v_uid UUID;
  v_caller_name TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Não autenticado.');
  END IF;
  IF p_tenant_id IS NULL OR p_tenant_id !~ '^[0-9a-fA-F-]{36}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Loja inválida.');
  END IF;
  v_tenant_uuid := p_tenant_id::UUID;

  -- Reseta fila atual da loja
  UPDATE public.store_members
  SET is_in_lead_queue = false,
      queue_position = NULL,
      updated_at = now()
  WHERE tenant_id = v_tenant_uuid;

  -- Aplica nova ordem
  IF p_user_ids IS NOT NULL THEN
    FOREACH v_uid IN ARRAY p_user_ids LOOP
      UPDATE public.store_members
      SET is_in_lead_queue = true,
          queue_position = v_idx,
          updated_at = now()
      WHERE tenant_id = v_tenant_uuid AND user_id = v_uid AND is_active = true;
      v_idx := v_idx + 1;
    END LOOP;
  END IF;

  SELECT COALESCE(full_name, email, 'Gestor') INTO v_caller_name FROM public.users WHERE id = auth.uid();
  INSERT INTO public.store_activity_logs (
    tenant_id, user_id, user_name, user_role, action_type, entity_type, description
  ) VALUES (
    v_tenant_uuid, auth.uid(), COALESCE(v_caller_name, 'Gestor'), 'store_manager',
    'lead_queue_updated', 'queue',
    'Atualizou a ordem da Fila da Vez (' || COALESCE(array_length(p_user_ids, 1), 0) || ' vendedores ativos na fila).'
  );

  RETURN jsonb_build_object('success', true, 'count', COALESCE(array_length(p_user_ids, 1), 0));
END;
$$;

GRANT EXECUTE ON FUNCTION public.store_save_lead_queue(TEXT, UUID[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.reassign_lead_to_seller(
  p_assignment_id UUID,
  p_target_user_id UUID,
  p_reason TEXT DEFAULT 'Redistribuição manual pelo gestor'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_assignment RECORD;
  v_target_name TEXT;
  v_caller_name TEXT;
  v_sla_minutes INTEGER := 60;
  v_start_hour TIME := '09:00'::time;
  v_end_hour TIME := '17:00'::time;
  v_new_sla TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_assignment FROM public.lead_assignments WHERE id = p_assignment_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Lead não encontrado.');
  END IF;

  SELECT full_name INTO v_target_name FROM public.users WHERE id = p_target_user_id;
  IF v_target_name IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Vendedor de destino não encontrado.');
  END IF;

  SELECT COALESCE(sla_minutes, 60), COALESCE(business_hours_start, '09:00'::time), COALESCE(business_hours_end, '17:00'::time)
  INTO v_sla_minutes, v_start_hour, v_end_hour
  FROM public.store_commercial_settings
  WHERE tenant_id = v_assignment.tenant_id;

  v_new_sla := public.calculate_business_sla_deadline(now(), v_sla_minutes, v_start_hour, v_end_hour);

  UPDATE public.lead_assignments
  SET assigned_user_id = p_target_user_id,
      assigned_user_at = now(),
      sla_expires_at = CASE WHEN status = 'novo' AND first_contact_at IS NULL THEN v_new_sla ELSE sla_expires_at END,
      reassignment_count = reassignment_count + 1,
      updated_at = now()
  WHERE id = p_assignment_id;

  -- Atualiza pedido vinculado se já existir
  UPDATE public.orders
  SET seller_user_id = p_target_user_id,
      seller_name = v_target_name,
      updated_at = now()
  WHERE lead_assignment_id = p_assignment_id;

  UPDATE public.store_members
  SET last_lead_assigned_at = now()
  WHERE tenant_id = v_assignment.tenant_id AND user_id = p_target_user_id;

  SELECT COALESCE(full_name, email, 'Gestor') INTO v_caller_name FROM public.users WHERE id = auth.uid();

  INSERT INTO public.lead_notes (assignment_id, tenant_id, author_id, author_name, note_text, created_at)
  VALUES (
    p_assignment_id, v_assignment.tenant_id, auth.uid(), COALESCE(v_caller_name, 'Gestor'),
    'Lead direcionado para ' || v_target_name || '. Motivo: ' || COALESCE(NULLIF(trim(p_reason), ''), 'Distribuição manual') || '.',
    now()
  );

  INSERT INTO public.store_activity_logs (
    tenant_id, user_id, user_name, user_role, action_type, entity_type, entity_id, description
  ) VALUES (
    v_assignment.tenant_id, auth.uid(), COALESCE(v_caller_name, 'Gestor'), 'store_manager',
    'lead_reassigned', 'lead_assignment', p_assignment_id::text,
    'Direcionou lead para ' || v_target_name || ' (' || COALESCE(NULLIF(trim(p_reason), ''), 'Manual') || ').'
  );

  RETURN jsonb_build_object(
    'success', true,
    'assignedUserId', p_target_user_id,
    'assignedUserName', v_target_name,
    'slaExpiresAt', v_new_sla
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.reassign_lead_to_seller(UUID, UUID, TEXT) TO authenticated, service_role;

-- Processa SLAs expirados (1h em horário comercial 09h-17h) e passa para o próximo vendedor da fila
CREATE OR REPLACE FUNCTION public.process_expired_lead_slas(p_tenant_id TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_uuid UUID;
  v_rec RECORD;
  v_next_seller RECORD;
  v_reassigned INTEGER := 0;
  v_sla_minutes INTEGER;
  v_start_hour TIME;
  v_end_hour TIME;
  v_new_sla TIMESTAMPTZ;
BEGIN
  IF p_tenant_id IS NOT NULL AND p_tenant_id ~ '^[0-9a-fA-F-]{36}$' THEN
    v_tenant_uuid := p_tenant_id::UUID;
  END IF;

  FOR v_rec IN
    SELECT la.id, la.tenant_id, la.assigned_user_id, la.sla_expires_at,
           u_prev.full_name AS prev_seller_name
    FROM public.lead_assignments la
    LEFT JOIN public.users u_prev ON u_prev.id = la.assigned_user_id
    WHERE la.status = 'novo'
      AND la.first_contact_at IS NULL
      AND la.assigned_user_id IS NOT NULL
      AND la.sla_expires_at IS NOT NULL
      AND la.sla_expires_at <= now()
      AND (v_tenant_uuid IS NULL OR la.tenant_id = v_tenant_uuid)
    ORDER BY la.sla_expires_at ASC
    LIMIT 50
  LOOP
    -- Busca próximo vendedor ativo na fila diferente do atual
    SELECT sm.user_id, u.full_name
    INTO v_next_seller
    FROM public.store_members sm
    JOIN public.users u ON u.id = sm.user_id
    WHERE sm.tenant_id = v_rec.tenant_id
      AND sm.is_active = true
      AND sm.is_in_lead_queue = true
      AND sm.user_id <> v_rec.assigned_user_id
    ORDER BY sm.last_lead_assigned_at ASC NULLS FIRST, sm.queue_position ASC NULLS LAST
    LIMIT 1;

    IF v_next_seller.user_id IS NOT NULL THEN
      SELECT COALESCE(sla_minutes, 60), COALESCE(business_hours_start, '09:00'::time), COALESCE(business_hours_end, '17:00'::time)
      INTO v_sla_minutes, v_start_hour, v_end_hour
      FROM public.store_commercial_settings
      WHERE tenant_id = v_rec.tenant_id;

      v_sla_minutes := COALESCE(v_sla_minutes, 60);
      v_start_hour := COALESCE(v_start_hour, '09:00'::time);
      v_end_hour := COALESCE(v_end_hour, '17:00'::time);
      v_new_sla := public.calculate_business_sla_deadline(now(), v_sla_minutes, v_start_hour, v_end_hour);

      UPDATE public.lead_assignments
      SET assigned_user_id = v_next_seller.user_id,
          assigned_user_at = now(),
          sla_expires_at = v_new_sla,
          reassignment_count = reassignment_count + 1,
          updated_at = now()
      WHERE id = v_rec.id;

      UPDATE public.store_members
      SET last_lead_assigned_at = now()
      WHERE tenant_id = v_rec.tenant_id AND user_id = v_next_seller.user_id;

      INSERT INTO public.lead_notes (assignment_id, tenant_id, author_name, note_text, created_at)
      VALUES (
        v_rec.id, v_rec.tenant_id, 'Fila da Vez (SLA 1h)',
        'SLA de 1h sem primeiro contato expirou com ' || COALESCE(v_rec.prev_seller_name, 'vendedor anterior') || '. Lead passado automaticamente para ' || v_next_seller.full_name || '.',
        now()
      );

      INSERT INTO public.store_activity_logs (
        tenant_id, user_name, user_role, action_type, entity_type, entity_id, description
      ) VALUES (
        v_rec.tenant_id, 'Fila da Vez (SLA 1h)', 'system',
        'sla_auto_reassigned', 'lead_assignment', v_rec.id::text,
        'Lead reatribuído automaticamente por SLA (1h) de ' || COALESCE(v_rec.prev_seller_name, 'anterior') || ' para ' || v_next_seller.full_name || '.'
      );

      v_reassigned := v_reassigned + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('success', true, 'reassignedCount', v_reassigned);
END;
$$;

GRANT EXECUTE ON FUNCTION public.process_expired_lead_slas(TEXT) TO authenticated, service_role;

-- Trigger BEFORE INSERT em lead_assignments para distribuir automaticamente pela Fila da Vez
CREATE OR REPLACE FUNCTION public.trg_auto_assign_lead_seller()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_next_user_id UUID;
  v_sla_minutes INTEGER := 60;
  v_start_hour TIME := '09:00'::time;
  v_end_hour TIME := '17:00'::time;
BEGIN
  IF NEW.assigned_user_id IS NULL THEN
    SELECT sm.user_id INTO v_next_user_id
    FROM public.store_members sm
    WHERE sm.tenant_id = NEW.tenant_id
      AND sm.is_active = true
      AND sm.is_in_lead_queue = true
    ORDER BY sm.last_lead_assigned_at ASC NULLS FIRST, sm.queue_position ASC NULLS LAST
    LIMIT 1;

    IF v_next_user_id IS NOT NULL THEN
      SELECT COALESCE(sla_minutes, 60), COALESCE(business_hours_start, '09:00'::time), COALESCE(business_hours_end, '17:00'::time)
      INTO v_sla_minutes, v_start_hour, v_end_hour
      FROM public.store_commercial_settings
      WHERE tenant_id = NEW.tenant_id;

      NEW.assigned_user_id := v_next_user_id;
      NEW.assigned_user_at := now();
      NEW.sla_expires_at := public.calculate_business_sla_deadline(now(), COALESCE(v_sla_minutes, 60), COALESCE(v_start_hour, '09:00'::time), COALESCE(v_end_hour, '17:00'::time));

      UPDATE public.store_members
      SET last_lead_assigned_at = now()
      WHERE tenant_id = NEW.tenant_id AND user_id = v_next_user_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_lead_assignments_auto_seller ON public.lead_assignments;
CREATE TRIGGER trg_lead_assignments_auto_seller
  BEFORE INSERT ON public.lead_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_auto_assign_lead_seller();

-- 10. ATUALIZAR get_store_leads(TEXT) — ISOLAMENTO POR VENDEDOR + CAMPOS DE FILA/SLA
CREATE OR REPLACE FUNCTION public.get_store_leads(p_tenant_id TEXT DEFAULT NULL::TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_user_tenant_id UUID;
    v_is_admin BOOLEAN;
    v_is_member_or_owner BOOLEAN;
    v_effective_tenant_ids UUID[];
    v_leads JSONB;
    v_target_uuid UUID;
    v_caller_role TEXT;
BEGIN
    v_user_tenant_id := public.current_tenant_id();
    v_is_admin := public.is_platform_admin();

    IF p_tenant_id IS NOT NULL AND p_tenant_id <> 'all' AND p_tenant_id ~ '^[0-9a-fA-F-]{36}$' THEN
        v_target_uuid := p_tenant_id::UUID;
    END IF;

    IF auth.uid() IS NOT NULL AND NOT v_is_admin THEN
        SELECT COALESCE(sm.role, u.role)
        INTO v_caller_role
        FROM public.users u
        LEFT JOIN public.store_members sm
          ON sm.user_id = u.id AND (v_target_uuid IS NULL OR sm.tenant_id = v_target_uuid)
        WHERE u.id = auth.uid()
        LIMIT 1;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.tenants 
        WHERE (v_target_uuid IS NULL OR id = v_target_uuid)
          AND (
            owner_id = auth.uid() 
            OR lower(owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
            OR lower(email) = lower(COALESCE(auth.jwt()->>'email', ''))
            OR id IN (SELECT tenant_id FROM public.store_members WHERE user_id = auth.uid() AND is_active = true)
          )
    ) INTO v_is_member_or_owner;

    IF v_is_admin THEN
        IF v_target_uuid IS NOT NULL THEN
            v_effective_tenant_ids := ARRAY[v_target_uuid];
        ELSE
            SELECT COALESCE(array_agg(id), '{}') INTO v_effective_tenant_ids FROM public.tenants;
        END IF;
    ELSE
        IF v_target_uuid IS NOT NULL THEN
            IF v_is_member_or_owner OR v_target_uuid = v_user_tenant_id THEN
                v_effective_tenant_ids := ARRAY[v_target_uuid];
            ELSE
                SELECT COALESCE(array_agg(t.id), '{}') INTO v_effective_tenant_ids
                FROM public.tenants t
                WHERE t.owner_id = auth.uid()
                   OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
                   OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', ''))
                   OR t.id IN (SELECT sm.tenant_id FROM public.store_members sm WHERE sm.user_id = auth.uid() AND sm.is_active = true);
                
                IF NOT (v_target_uuid = ANY(v_effective_tenant_ids)) THEN
                    v_effective_tenant_ids := ARRAY[v_target_uuid];
                END IF;
            END IF;
        ELSE
            SELECT COALESCE(array_agg(t.id), '{}') INTO v_effective_tenant_ids
            FROM public.tenants t
            WHERE t.owner_id = auth.uid()
               OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
               OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', ''))
               OR t.id IN (SELECT sm.tenant_id FROM public.store_members sm WHERE sm.user_id = auth.uid() AND sm.is_active = true);

            IF (v_effective_tenant_ids IS NULL OR array_length(v_effective_tenant_ids, 1) = 0) AND v_user_tenant_id IS NOT NULL THEN
                v_effective_tenant_ids := ARRAY[v_user_tenant_id];
            END IF;
        END IF;
    END IF;

    IF auth.uid() IS NULL THEN
        IF v_target_uuid IS NOT NULL THEN
            v_effective_tenant_ids := ARRAY[v_target_uuid];
        ELSE
            SELECT COALESCE(array_agg(id), '{}') INTO v_effective_tenant_ids FROM public.tenants;
        END IF;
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
            OR auth.uid() IS NULL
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
$function$;

-- 11. ATUALIZAR update_lead_stage PARA ACEITAR 'em_acompanhamento' + MARCAR 1º CONTATO (SLA)
CREATE OR REPLACE FUNCTION public.update_lead_stage(
  p_assignment_id UUID,
  p_new_status TEXT,
  p_loss_reason TEXT DEFAULT NULL::TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
    v_user_tenant_id UUID;
    v_is_admin BOOLEAN;
    v_assignment RECORD;
    v_user_name TEXT;
    v_author_id UUID;
    v_note_text TEXT;
    v_can_manage BOOLEAN;
BEGIN
    v_user_tenant_id := public.current_tenant_id();
    v_is_admin := public.is_platform_admin();
    v_author_id := auth.uid();

    SELECT * INTO v_assignment 
    FROM lead_assignments 
    WHERE id = p_assignment_id 
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Atribuição de lead não encontrada.');
    END IF;

    v_can_manage := v_is_admin 
        OR (v_user_tenant_id IS NOT NULL AND v_assignment.tenant_id = v_user_tenant_id)
        OR EXISTS (
            SELECT 1 FROM public.tenants 
            WHERE id = v_assignment.tenant_id 
              AND (owner_id = auth.uid() OR lower(owner_email) = lower(COALESCE(auth.jwt()->>'email', '')) OR lower(email) = lower(COALESCE(auth.jwt()->>'email', '')))
        )
        OR EXISTS (
            SELECT 1 FROM public.store_members sm
            WHERE sm.tenant_id = v_assignment.tenant_id AND sm.user_id = auth.uid() AND sm.is_active = true
        );

    IF NOT v_can_manage THEN
        RAISE EXCEPTION 'Acesso negado: Este lead pertence a outro lojista.' USING ERRCODE = '42501';
    END IF;

    IF p_new_status NOT IN ('novo', 'em_atendimento', 'orcado', 'em_acompanhamento', 'convertido', 'perdido') THEN
        RAISE EXCEPTION 'Status comercial inválido.' USING ERRCODE = '22023';
    END IF;

    SELECT full_name INTO v_user_name FROM users WHERE id = v_author_id;
    IF v_user_name IS NULL THEN
        v_user_name := 'Consultor Lojista';
    END IF;

    UPDATE lead_assignments
    SET status = p_new_status,
        loss_reason = CASE WHEN p_new_status IN ('perdido', 'em_acompanhamento') THEN COALESCE(p_loss_reason, loss_reason) ELSE loss_reason END,
        follow_up_notes = CASE WHEN p_new_status = 'em_acompanhamento' THEN COALESCE(p_loss_reason, follow_up_notes) ELSE follow_up_notes END,
        first_contact_at = CASE WHEN p_new_status <> 'novo' AND first_contact_at IS NULL THEN now() ELSE first_contact_at END,
        assigned_user_id = COALESCE(assigned_user_id, v_author_id),
        updated_at = now()
    WHERE id = p_assignment_id;

    IF p_new_status = 'orcado' THEN
        IF v_assignment.attachment_name IS NOT NULL THEN
            v_note_text := 'Estágio comercial alterado para "Orçado" com proposta técnica anexada (' || v_assignment.attachment_name || ').';
        ELSE
            v_note_text := 'Estágio comercial alterado para "Orçado".';
        END IF;
    ELSIF p_new_status = 'em_acompanhamento' THEN
        v_note_text := 'Movido para "Em Acompanhamento (Follow-up)".' || CASE WHEN p_loss_reason IS NOT NULL THEN ' Motivo/Retorno: ' || p_loss_reason ELSE '' END;
    ELSIF p_new_status = 'convertido' THEN
        v_note_text := 'Venda Fechada! Lead marcado como convertido e pronto para encaminhamento ao ERP.';
    ELSIF p_new_status = 'perdido' THEN
        v_note_text := 'Negociação encerrada como Perdida.' || CASE WHEN p_loss_reason IS NOT NULL THEN ' Motivo: ' || p_loss_reason ELSE '' END;
    ELSE
        v_note_text := 'Estágio comercial alterado de "' || v_assignment.status || '" para "' || p_new_status || '".';
    END IF;

    INSERT INTO lead_notes (
        assignment_id, tenant_id, author_id, author_name, note_text, created_at
    ) VALUES (
        p_assignment_id, v_assignment.tenant_id, v_author_id, v_user_name, v_note_text, now()
    );

    INSERT INTO public.store_activity_logs (
        tenant_id, user_id, user_name, user_role, action_type, entity_type, entity_id, description
    ) VALUES (
        v_assignment.tenant_id, v_author_id, v_user_name, 'store_operator',
        'lead_stage_changed', 'lead_assignment', p_assignment_id::text, v_note_text
    );

    RETURN jsonb_build_object(
        'success', true,
        'assignment_id', p_assignment_id,
        'previous_status', v_assignment.status,
        'new_status', p_new_status,
        'has_attachment', (v_assignment.attachment_name IS NOT NULL)
    );
END;
$function$;

-- 12. RPC PARA RANKING, METAS, COMISSÕES E RELATÓRIO MENSAL (CONSOLIDADO DIRETO DO BANCO REAL)
CREATE OR REPLACE FUNCTION public.get_store_sales_performance(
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
    'rankingVisibleDayEnd', COALESCE(ranking_visible_day_end, 31)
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
      'rankingVisibleDayEnd', 31
    );
  END IF;

  SELECT COALESCE(jsonb_agg(row_data ORDER BY (row_data->>'closedValue')::numeric DESC, (row_data->>'quotedValue')::numeric DESC), '[]'::jsonb)
  INTO v_sellers
  FROM (
    SELECT jsonb_build_object(
      'userId', u.id,
      'fullName', u.full_name,
      'role', COALESCE(sm.role, u.role),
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
          AND (o.seller_user_id = u.id OR (o.seller_user_id IS NULL AND lower(COALESCE(o.seller_name, '')) = lower(u.full_name)))
          AND o.created_at >= v_month_start AND o.created_at < v_month_end
      ),
      'closedValue', COALESCE((
        SELECT sum(COALESCE(o.contracted_value, o.total_value, 0))
        FROM public.orders o
        WHERE o.tenant_id = v_tenant_uuid
          AND (o.seller_user_id = u.id OR (o.seller_user_id IS NULL AND lower(COALESCE(o.seller_name, '')) = lower(u.full_name)))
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

NOTIFY pgrst, 'reload schema';
