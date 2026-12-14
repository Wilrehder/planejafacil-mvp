-- Migration 47: Restrição do ranking ao Dono, isolamento Admin B2C, ficha estendida e soft-delete auditado
CREATE OR REPLACE FUNCTION public.store_toggle_ranking_participant(
  p_tenant_id text,
  p_user_id uuid,
  p_participates boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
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
    WHERE u.id = auth.uid() AND u.tenant_id = v_tenant_uuid AND u.role = 'store_owner' AND u.is_active = TRUE
  ) OR EXISTS (
    SELECT 1 FROM public.store_members sm
    WHERE sm.user_id = auth.uid() AND sm.tenant_id = v_tenant_uuid AND sm.role = 'store_owner' AND sm.is_active = TRUE
  ) OR EXISTS (
    SELECT 1 FROM public.tenants t
    WHERE t.id = v_tenant_uuid AND (
      t.owner_id = auth.uid()
      OR (t.owner_email IS NOT NULL AND lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', '')))
      OR (t.email IS NOT NULL AND lower(t.email) = lower(COALESCE(auth.jwt()->>'email', '')))
    )
  ) THEN
    v_allowed := TRUE;
  END IF;

  IF NOT v_allowed THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', 'Apenas o Dono da Loja / Diretor pode alterar participantes do ranking.');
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
$function$;

CREATE OR REPLACE FUNCTION public.get_admin_routing_overview()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_recent_leads JSONB;
    v_stores JSONB;
    v_uncovered_count INT;
    v_assigned_count INT;
    v_total_leads INT;
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Acesso restrito ao administrador da plataforma.' USING ERRCODE = '42501';
    END IF;

    SELECT count(*) INTO v_total_leads
    FROM leads l
    WHERE COALESCE(l.is_external, FALSE) = FALSE
      AND l.owner_tenant_id IS NULL
      AND l.deleted_at IS NULL;

    SELECT count(*) INTO v_assigned_count
    FROM leads l
    WHERE l.distribution_status = 'atribuido'
      AND COALESCE(l.is_external, FALSE) = FALSE
      AND l.owner_tenant_id IS NULL
      AND l.deleted_at IS NULL;

    SELECT count(*) INTO v_uncovered_count
    FROM leads l
    WHERE l.distribution_status = 'sem_cobertura'
      AND COALESCE(l.is_external, FALSE) = FALSE
      AND l.owner_tenant_id IS NULL
      AND l.deleted_at IS NULL;

    SELECT COALESCE(jsonb_agg(sub), '[]'::jsonb)
    INTO v_recent_leads
    FROM (
        SELECT
            l.id,
            l.name,
            l.phone,
            l.city_name,
            l.state_uf,
            l.environment_summary,
            l.estimated_min,
            l.estimated_max,
            l.distribution_status,
            l.created_at,
            la.assigned_at,
            la.assignment_reason,
            t.name AS assigned_store_name,
            t.id AS assigned_store_id
        FROM leads l
        LEFT JOIN lead_assignments la ON la.lead_id = l.id
        LEFT JOIN tenants t ON t.id = la.tenant_id
        WHERE COALESCE(l.is_external, FALSE) = FALSE
          AND l.owner_tenant_id IS NULL
          AND l.deleted_at IS NULL
        ORDER BY l.created_at DESC
        LIMIT 50
    ) sub;

    SELECT COALESCE(jsonb_agg(sub_store), '[]'::jsonb)
    INTO v_stores
    FROM (
        SELECT
            t.id,
            t.name,
            t.city_name,
            t.state_uf,
            t.status,
            t.is_routing_enabled,
            (
              SELECT COUNT(*)::int
              FROM public.lead_assignments la
              JOIN public.leads l ON l.id = la.lead_id
              WHERE la.tenant_id = t.id
                AND COALESCE(l.is_external, FALSE) = FALSE
                AND l.owner_tenant_id IS NULL
                AND l.deleted_at IS NULL
            ) AS leads_count_cache,
            t.last_assigned_at,
            t.plan_tier
        FROM tenants t
        ORDER BY t.city_name ASC, t.last_assigned_at ASC NULLS FIRST
    ) sub_store;

    RETURN jsonb_build_object(
        'success', true,
        'total_leads', v_total_leads,
        'assigned_count', v_assigned_count,
        'uncovered_count', v_uncovered_count,
        'recent_leads', v_recent_leads,
        'stores', v_stores
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_lead_extended_profile(
  p_assignment_id uuid,
  p_secondary_phone text DEFAULT NULL::text,
  p_profession text DEFAULT NULL::text,
  p_spouse_name text DEFAULT NULL::text,
  p_spouse_birth_date text DEFAULT NULL::text,
  p_address_reference text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_assignment RECORD;
  v_spouse_bdate DATE := NULL;
  v_clean_sec_phone TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'error', 'Autenticação obrigatória.');
  END IF;

  SELECT * INTO v_assignment FROM public.lead_assignments WHERE id = p_assignment_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Atribuição de lead não encontrada.');
  END IF;

  IF NOT public.is_platform_admin() AND NOT EXISTS (
    SELECT 1 FROM public.store_members sm
    WHERE sm.user_id = auth.uid() AND sm.tenant_id = v_assignment.tenant_id AND sm.is_active = TRUE
  ) AND NOT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = auth.uid() AND u.tenant_id = v_assignment.tenant_id AND u.is_active = TRUE
  ) AND NOT EXISTS (
    SELECT 1 FROM public.tenants t
    WHERE t.id = v_assignment.tenant_id AND (t.owner_id = auth.uid() OR lower(COALESCE(t.owner_email, '')) = lower(COALESCE(auth.jwt()->>'email', '')))
  ) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', 'Acesso negado ao cliente de outra loja.');
  END IF;

  IF p_spouse_birth_date IS NOT NULL AND trim(p_spouse_birth_date) <> '' THEN
    IF trim(p_spouse_birth_date) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
      v_spouse_bdate := trim(p_spouse_birth_date)::DATE;
    ELSIF trim(p_spouse_birth_date) ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}$' THEN
      v_spouse_bdate := to_date(trim(p_spouse_birth_date), 'DD/MM/YYYY');
    END IF;
  END IF;

  v_clean_sec_phone := NULLIF(regexp_replace(COALESCE(p_secondary_phone, ''), '[^0-9]', '', 'g'), '');

  UPDATE public.leads
  SET secondary_phone = v_clean_sec_phone,
      profession = NULLIF(trim(COALESCE(p_profession, '')), ''),
      spouse_name = NULLIF(trim(COALESCE(p_spouse_name, '')), ''),
      spouse_birth_date = v_spouse_bdate,
      address_reference = NULLIF(trim(COALESCE(p_address_reference, '')), ''),
      updated_at = now()
  WHERE id = v_assignment.lead_id;

  RETURN jsonb_build_object('success', true);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.update_lead_extended_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.archive_store_lead(
  p_assignment_id uuid,
  p_reason text DEFAULT 'Removido pelo proprietário da loja'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_assignment RECORD;
  v_allowed BOOLEAN := FALSE;
  v_caller_name TEXT := 'Proprietário';
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'error', 'Autenticação obrigatória.');
  END IF;

  SELECT la.*, l.name AS lead_name
  INTO v_assignment
  FROM public.lead_assignments la
  JOIN public.leads l ON l.id = la.lead_id
  WHERE la.id = p_assignment_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Registro não encontrado.');
  END IF;

  IF public.is_platform_admin() THEN
    v_allowed := TRUE;
  ELSIF EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = auth.uid() AND u.tenant_id = v_assignment.tenant_id AND u.role = 'store_owner' AND u.is_active = TRUE
  ) OR EXISTS (
    SELECT 1 FROM public.store_members sm
    WHERE sm.user_id = auth.uid() AND sm.tenant_id = v_assignment.tenant_id AND sm.role = 'store_owner' AND sm.is_active = TRUE
  ) OR EXISTS (
    SELECT 1 FROM public.tenants t
    WHERE t.id = v_assignment.tenant_id AND (
      t.owner_id = auth.uid()
      OR lower(COALESCE(t.owner_email, '')) = lower(COALESCE(auth.jwt()->>'email', ''))
    )
  ) THEN
    v_allowed := TRUE;
  END IF;

  IF NOT v_allowed THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', 'Apenas o Dono da Loja / Diretor pode excluir ou arquivar registros.');
  END IF;

  SELECT COALESCE(full_name, email, 'Proprietário') INTO v_caller_name FROM public.users WHERE id = auth.uid();

  UPDATE public.leads
  SET deleted_at = now(),
      deleted_by = auth.uid(),
      updated_at = now()
  WHERE id = v_assignment.lead_id;

  UPDATE public.orders
  SET deleted_at = now(),
      deleted_by = auth.uid(),
      updated_at = now()
  WHERE lead_assignment_id = p_assignment_id
    AND deleted_at IS NULL;

  INSERT INTO public.store_activity_logs (
    tenant_id, user_id, user_name, user_role, action_type, entity_type, entity_id, description
  ) VALUES (
    v_assignment.tenant_id, auth.uid(), v_caller_name, 'store_owner',
    'lead_archived', 'lead', v_assignment.lead_id::text,
    'Arquivou/removeu o lead "' || COALESCE(v_assignment.lead_name, 'Cliente') || '". Motivo: ' || COALESCE(NULLIF(trim(p_reason), ''), 'Removido pelo proprietário')
  );

  RETURN jsonb_build_object('success', true);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.archive_store_lead(UUID, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.archive_store_order(
  p_order_id uuid,
  p_reason text DEFAULT 'Removido pelo proprietário da loja'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_order RECORD;
  v_allowed BOOLEAN := FALSE;
  v_caller_name TEXT := 'Proprietário';
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'error', 'Autenticação obrigatória.');
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Pedido não encontrado.');
  END IF;

  IF public.is_platform_admin() THEN
    v_allowed := TRUE;
  ELSIF EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = auth.uid() AND u.tenant_id = v_order.tenant_id AND u.role = 'store_owner' AND u.is_active = TRUE
  ) OR EXISTS (
    SELECT 1 FROM public.store_members sm
    WHERE sm.user_id = auth.uid() AND sm.tenant_id = v_order.tenant_id AND sm.role = 'store_owner' AND sm.is_active = TRUE
  ) OR EXISTS (
    SELECT 1 FROM public.tenants t
    WHERE t.id = v_order.tenant_id AND (
      t.owner_id = auth.uid()
      OR lower(COALESCE(t.owner_email, '')) = lower(COALESCE(auth.jwt()->>'email', ''))
    )
  ) THEN
    v_allowed := TRUE;
  END IF;

  IF NOT v_allowed THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', 'Apenas o Dono da Loja / Diretor pode excluir ou arquivar pedidos.');
  END IF;

  SELECT COALESCE(full_name, email, 'Proprietário') INTO v_caller_name FROM public.users WHERE id = auth.uid();

  UPDATE public.orders
  SET deleted_at = now(),
      deleted_by = auth.uid(),
      updated_at = now()
  WHERE id = p_order_id;

  INSERT INTO public.order_audit_logs (
    order_id, tenant_id, user_id, user_name, user_role, action_message, created_at
  ) VALUES (
    p_order_id, v_order.tenant_id, auth.uid(), v_caller_name, 'store_owner',
    'Pedido arquivado/removido pelo proprietário. Motivo: ' || COALESCE(NULLIF(trim(p_reason), ''), 'Registro de teste ou erro de lançamento'),
    now()
  );

  INSERT INTO public.store_activity_logs (
    tenant_id, user_id, user_name, user_role, action_type, entity_type, entity_id, description
  ) VALUES (
    v_order.tenant_id, auth.uid(), v_caller_name, 'store_owner',
    'order_archived', 'order', p_order_id::text,
    'Arquivou/removeu o pedido ' || COALESCE(v_order.order_number, p_order_id::text) || ' (' || COALESCE(v_order.client_name, '') || ').'
  );

  RETURN jsonb_build_object('success', true);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.archive_store_order(UUID, TEXT) TO authenticated, service_role;

