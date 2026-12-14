-- Migration 50: Atualiza admin_create_store_user para aceitar o perfil store_purchasing (Gerente de Compras)

CREATE OR REPLACE FUNCTION public.admin_create_store_user(
  p_tenant_id UUID,
  p_email TEXT,
  p_full_name TEXT,
  p_role TEXT DEFAULT 'store_operator',
  p_temp_password TEXT DEFAULT 'PlanejaFacil2026!',
  p_must_change_password BOOLEAN DEFAULT true,
  p_allow_extra BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
  v_tenant RECORD;
  v_active_users_count INT;
  v_max_users INT := 10;
  v_user_id UUID;
  v_is_admin BOOLEAN;
  v_caller_role TEXT;
  v_existing_user RECORD;
BEGIN
  v_is_admin := public.is_platform_admin();

  IF NOT v_is_admin THEN
    SELECT COALESCE(sm.role, u.role) INTO v_caller_role
    FROM public.users u
    LEFT JOIN public.store_members sm ON sm.user_id = u.id AND sm.tenant_id = p_tenant_id
    WHERE u.id = auth.uid() AND (u.tenant_id = p_tenant_id OR sm.tenant_id = p_tenant_id)
    LIMIT 1;

    IF v_caller_role NOT IN ('store_owner', 'store_hr') THEN
      RAISE EXCEPTION 'Acesso negado: apenas o Dono do App, Dono da Loja ou RH podem criar acessos.' USING ERRCODE = '42501';
    END IF;
    IF v_caller_role = 'store_hr' AND p_role = 'store_owner' THEN
      RAISE EXCEPTION 'Acesso negado: o Gerente de RH não pode criar Dono da Loja.' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT * INTO v_tenant FROM public.tenants WHERE id = p_tenant_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Loja não encontrada.');
  END IF;

  IF p_role NOT IN (
    'store_owner', 'store_manager', 'store_operator',
    'store_after_sales', 'store_hr', 'store_projects', 'store_purchasing', 'store_assembler'
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Perfil de acesso inválido.');
  END IF;

  SELECT COUNT(DISTINCT u_id)::INT INTO v_active_users_count
  FROM (
    SELECT id AS u_id FROM public.users WHERE tenant_id = p_tenant_id AND is_active = true
    UNION
    SELECT user_id AS u_id FROM public.store_members WHERE tenant_id = p_tenant_id AND is_active = true
  ) active_members;

  IF v_active_users_count >= v_max_users AND NOT v_is_admin THEN
    RETURN jsonb_build_object(
      'success', false,
      'quota_exceeded', true,
      'error', 'Limite de 10 usuários ativos atingido. A partir de 10 usuários, apenas o Dono do App pode cadastrar novos acessos.'
    );
  END IF;

  SELECT id, full_name, email, role INTO v_existing_user
  FROM public.users
  WHERE lower(email) = lower(trim(p_email));

  IF FOUND THEN
    v_user_id := v_existing_user.id;

    IF EXISTS (
      SELECT 1 FROM public.store_members WHERE tenant_id = p_tenant_id AND user_id = v_user_id
    ) OR EXISTS (
      SELECT 1 FROM public.users WHERE id = v_user_id AND tenant_id = p_tenant_id
    ) THEN
      RETURN jsonb_build_object('success', false, 'error', 'Este usuário já está vinculado a esta loja.');
    END IF;

    INSERT INTO public.store_members (
      tenant_id, user_id, role, is_active, created_at, updated_at
    ) VALUES (
      p_tenant_id, v_user_id, p_role, true, now(), now()
    ) ON CONFLICT (tenant_id, user_id) DO UPDATE SET
      role = EXCLUDED.role,
      is_active = true,
      updated_at = now();

    RETURN jsonb_build_object(
      'success', true,
      'user_id', v_user_id,
      'is_existing', true,
      'is_extra', false,
      'email', lower(trim(p_email)),
      'role', p_role,
      'message', 'Usuário existente vinculado à loja com sucesso!'
    );
  END IF;

  v_user_id := gen_random_uuid();

  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, confirmation_token, recovery_token, email_change_token_new, email_change,
    raw_app_meta_data, raw_user_meta_data, is_sso_user, created_at, updated_at
  ) VALUES (
    v_user_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    lower(trim(p_email)),
    extensions.crypt(COALESCE(NULLIF(p_temp_password, ''), 'PlanejaFacil2026!'), extensions.gen_salt('bf')),
    now(), '', '', '', '',
    jsonb_build_object('provider', 'email', 'providers', array['email'], 'role', p_role, 'store_id', p_tenant_id, 'must_change_password', COALESCE(p_must_change_password, true)),
    jsonb_build_object('name', trim(p_full_name)),
    false, now(), now()
  );

  INSERT INTO auth.identities (
    id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) VALUES (
    v_user_id, v_user_id, lower(trim(p_email)),
    jsonb_build_object('sub', v_user_id, 'email', lower(trim(p_email))),
    'email', now(), now(), now()
  );

  INSERT INTO public.users (
    id, tenant_id, full_name, email, role, must_change_password, is_active, created_at, updated_at
  ) VALUES (
    v_user_id, p_tenant_id, trim(p_full_name), lower(trim(p_email)), p_role,
    COALESCE(p_must_change_password, true), true, now(), now()
  );

  INSERT INTO public.store_members (
    tenant_id, user_id, role, is_active, is_in_lead_queue, created_at, updated_at
  ) VALUES (
    p_tenant_id, v_user_id, p_role, true, (p_role = 'store_operator'), now(), now()
  ) ON CONFLICT (tenant_id, user_id) DO NOTHING;

  RETURN jsonb_build_object(
    'success', true,
    'user_id', v_user_id,
    'is_extra', false,
    'email', lower(trim(p_email)),
    'role', p_role,
    'message', 'Usuário criado com sucesso!'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_create_store_user(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
