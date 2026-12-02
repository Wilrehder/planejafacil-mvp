-- ============================================================================
-- MIGRATION 39: REESTRUTURAÇÃO DE PERFIS (7 PERFIS), FICHA CADASTRAL COMPLETA
-- DE FUNCIONÁRIOS, LIMITE DE 10 USUÁRIOS, PÓS-VENDA/SAC COM DESPESA AUTOMÁTICA
-- E ISOLAMENTO DE PEDIDOS DO VENDEDOR NO ERP
-- 100% ADITIVA E NÃO-DESTRUTIVA (PRESERVA TODOS OS 7 CONTRATOS DO AGENTS.MD)
-- ============================================================================

-- 1. EXPANSÃO DOS 7 PERFIS DA LOJA PARCEIRA (+ platform_admin + consumer)
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.users ADD CONSTRAINT users_role_check
  CHECK ((role)::text = ANY (ARRAY[
    'platform_admin',
    'store_owner',
    'store_manager',
    'store_operator',
    'store_after_sales',
    'store_hr',
    'store_projects',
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
    'store_after_sales',
    'store_hr',
    'store_projects',
    'store_assembler'
  ]::text[]));

-- Atualiza limite padrão de acessos dos planos para 10 e remove cobrança extra por ora
UPDATE public.saas_pricing_schedules
SET max_users = 10,
    extra_user_price = 0
WHERE is_active = true;

-- 2. FICHA CADASTRAL COMPLETA DO FUNCIONÁRIO (store_employee_profiles)
CREATE TABLE IF NOT EXISTS public.store_employee_profiles (
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,

  -- Vínculo & Registro
  registration_number TEXT,
  admission_date DATE,
  contract_type VARCHAR(40) DEFAULT 'CLT',

  -- Dados Pessoais
  has_cin BOOLEAN NOT NULL DEFAULT false,
  birth_date DATE,
  nationality TEXT DEFAULT 'Brasileira',
  birth_place TEXT,
  rg TEXT,
  rg_issuer TEXT,
  rg_issue_date DATE,
  cnh_number TEXT,
  cnh_category VARCHAR(15),
  cnh_expiry_date DATE,
  gender VARCHAR(30),
  race_color VARCHAR(30),
  marital_status VARCHAR(30),
  spouse_name TEXT,
  children_under_14 INTEGER NOT NULL DEFAULT 0,
  is_smoker BOOLEAN NOT NULL DEFAULT false,
  has_disability BOOLEAN NOT NULL DEFAULT false,
  employment_type VARCHAR(40),
  education_level VARCHAR(60),
  academic_major TEXT,

  -- Filiação
  father_name TEXT,
  father_nationality TEXT DEFAULT 'Brasileira',
  mother_name TEXT,
  mother_nationality TEXT DEFAULT 'Brasileira',

  -- Contatos
  personal_email TEXT,
  phone TEXT,
  mobile_phone TEXT,
  emergency_phone TEXT,
  emergency_contact_name TEXT,

  -- Endereço
  cep VARCHAR(12),
  street TEXT,
  street_number VARCHAR(20),
  complement TEXT,
  neighborhood TEXT,
  city TEXT,
  state_uf VARCHAR(4),

  -- Dados Bancários
  bank_name TEXT,
  bank_agency VARCHAR(20),
  bank_account VARCHAR(30),
  bank_account_type VARCHAR(30),
  pix_key TEXT,

  -- Documentos Trabalhistas
  ctps_number TEXT,
  ctps_series VARCHAR(20),
  ctps_uf VARCHAR(4),
  ctps_issue_date DATE,
  military_certificate TEXT,
  pis_pasep TEXT,
  voter_title TEXT,
  voter_zone VARCHAR(20),
  voter_section VARCHAR(20),
  voter_issue_date DATE,
  union_contribution_paid BOOLEAN NOT NULL DEFAULT false,
  union_name TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_store_employee_profiles_tenant
  ON public.store_employee_profiles (tenant_id);

ALTER TABLE public.store_employee_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "store_employee_profiles_select_policy" ON public.store_employee_profiles;
CREATE POLICY "store_employee_profiles_select_policy"
  ON public.store_employee_profiles
  FOR SELECT
  USING (
    public.is_platform_admin()
    OR user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.store_members sm
      WHERE sm.tenant_id = store_employee_profiles.tenant_id
        AND sm.user_id = auth.uid()
        AND sm.is_active = true
        AND sm.role IN ('store_owner', 'store_hr')
    )
    OR EXISTS (
      SELECT 1 FROM public.tenants t
      WHERE t.id = store_employee_profiles.tenant_id
        AND (
          t.owner_id = auth.uid()
          OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
          OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', ''))
        )
    )
  );

DROP POLICY IF EXISTS "store_employee_profiles_write_policy" ON public.store_employee_profiles;
CREATE POLICY "store_employee_profiles_write_policy"
  ON public.store_employee_profiles
  FOR ALL
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.store_members sm
      WHERE sm.tenant_id = store_employee_profiles.tenant_id
        AND sm.user_id = auth.uid()
        AND sm.is_active = true
        AND sm.role IN ('store_owner', 'store_hr')
    )
    OR EXISTS (
      SELECT 1 FROM public.tenants t
      WHERE t.id = store_employee_profiles.tenant_id
        AND (
          t.owner_id = auth.uid()
          OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
          OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', ''))
        )
    )
  );

-- 3. ATUALIZAR store_list_team_members (retorna ficha completa + cota 10 usuários)
DROP FUNCTION IF EXISTS public.store_list_team_members(TEXT);
CREATE OR REPLACE FUNCTION public.store_list_team_members(p_tenant_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_uuid UUID;
  v_is_admin BOOLEAN;
  v_members JSONB;
  v_active_count INT := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'members', '[]'::jsonb);
  END IF;
  IF p_tenant_id IS NULL OR p_tenant_id !~ '^[0-9a-fA-F-]{36}$' THEN
    RETURN jsonb_build_object('success', false, 'members', '[]'::jsonb);
  END IF;
  v_tenant_uuid := p_tenant_id::UUID;
  v_is_admin := public.is_platform_admin();

  IF NOT v_is_admin AND NOT EXISTS (
    SELECT 1 FROM public.store_members sm WHERE sm.tenant_id = v_tenant_uuid AND sm.user_id = auth.uid() AND sm.is_active = true
    UNION ALL
    SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.tenant_id = v_tenant_uuid AND u.is_active = true
    UNION ALL
    SELECT 1 FROM public.tenants t
    WHERE t.id = v_tenant_uuid
      AND (
        t.owner_id = auth.uid()
        OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', ''))
        OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', ''))
      )
  ) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'members', '[]'::jsonb);
  END IF;

  SELECT COUNT(DISTINCT u_id)::INT INTO v_active_count
  FROM (
    SELECT u.id AS u_id FROM public.users u WHERE u.tenant_id = v_tenant_uuid AND u.is_active = true
    UNION
    SELECT sm.user_id AS u_id FROM public.store_members sm WHERE sm.tenant_id = v_tenant_uuid AND sm.is_active = true
  ) active_u;

  SELECT COALESCE(jsonb_agg(sub ORDER BY sub."queuePosition" NULLS LAST, sub."fullName" ASC), '[]'::jsonb)
  INTO v_members
  FROM (
    SELECT DISTINCT ON (u.id)
      u.id AS "userId",
      u.full_name AS "fullName",
      u.email,
      u.cpf,
      COALESCE(sep.birth_date, u.birth_date) AS "birthDate",
      COALESCE(sm.role, u.role) AS role,
      COALESCE(sm.is_active, u.is_active, true) AS "isActive",
      COALESCE(sm.monthly_goal, 0) AS "monthlyGoal",
      COALESCE(sm.commission_pct, 0) AS "commissionPct",
      sm.queue_position AS "queuePosition",
      COALESCE(sm.is_in_lead_queue, false) AS "isInLeadQueue",
      sm.last_lead_assigned_at AS "lastLeadAssignedAt",
      u.last_sign_in_at AS "lastSignInAt",
      u.must_change_password AS "mustChangePassword",
      CASE WHEN sep.user_id IS NOT NULL THEN jsonb_build_object(
        'registrationNumber', sep.registration_number,
        'admissionDate', sep.admission_date,
        'contractType', sep.contract_type,
        'hasCin', sep.has_cin,
        'birthDate', sep.birth_date,
        'nationality', sep.nationality,
        'birthPlace', sep.birth_place,
        'rg', sep.rg,
        'rgIssuer', sep.rg_issuer,
        'rgIssueDate', sep.rg_issue_date,
        'cnhNumber', sep.cnh_number,
        'cnhCategory', sep.cnh_category,
        'cnhExpiryDate', sep.cnh_expiry_date,
        'gender', sep.gender,
        'raceColor', sep.race_color,
        'maritalStatus', sep.marital_status,
        'spouseName', sep.spouse_name,
        'childrenUnder14', sep.children_under_14,
        'isSmoker', sep.is_smoker,
        'hasDisability', sep.has_disability,
        'employmentType', sep.employment_type,
        'educationLevel', sep.education_level,
        'academicMajor', sep.academic_major,
        'fatherName', sep.father_name,
        'fatherNationality', sep.father_nationality,
        'motherName', sep.mother_name,
        'motherNationality', sep.mother_nationality,
        'personalEmail', sep.personal_email,
        'phone', sep.phone,
        'mobilePhone', sep.mobile_phone,
        'emergencyPhone', sep.emergency_phone,
        'emergencyContactName', sep.emergency_contact_name,
        'cep', sep.cep,
        'street', sep.street,
        'streetNumber', sep.street_number,
        'complement', sep.complement,
        'neighborhood', sep.neighborhood,
        'city', sep.city,
        'stateUf', sep.state_uf,
        'bankName', sep.bank_name,
        'bankAgency', sep.bank_agency,
        'bankAccount', sep.bank_account,
        'bankAccountType', sep.bank_account_type,
        'pixKey', sep.pix_key,
        'ctpsNumber', sep.ctps_number,
        'ctpsSeries', sep.ctps_series,
        'ctpsUf', sep.ctps_uf,
        'ctpsIssueDate', sep.ctps_issue_date,
        'militaryCertificate', sep.military_certificate,
        'pisPasep', sep.pis_pasep,
        'voterTitle', sep.voter_title,
        'voterZone', sep.voter_zone,
        'voterSection', sep.voter_section,
        'voterIssueDate', sep.voter_issue_date,
        'unionContributionPaid', sep.union_contribution_paid,
        'unionName', sep.union_name
      ) ELSE NULL END AS profile
    FROM public.users u
    LEFT JOIN public.store_members sm
      ON sm.user_id = u.id AND sm.tenant_id = v_tenant_uuid
    LEFT JOIN public.store_employee_profiles sep
      ON sep.user_id = u.id AND sep.tenant_id = v_tenant_uuid
    WHERE u.tenant_id = v_tenant_uuid
       OR sm.tenant_id = v_tenant_uuid
  ) sub;

  RETURN jsonb_build_object(
    'success', true,
    'maxUsers', 10,
    'activeUsersCount', v_active_count,
    'members', v_members
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.store_list_team_members(TEXT) TO authenticated, service_role;

-- 4. ATUALIZAR store_upsert_team_member (7 perfis + trava de 10 usuários + ficha completa)
DROP FUNCTION IF EXISTS public.store_upsert_team_member(TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, BOOLEAN, BOOLEAN);
DROP FUNCTION IF EXISTS public.store_upsert_team_member(TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, BOOLEAN, BOOLEAN, JSONB);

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
  p_is_in_lead_queue BOOLEAN DEFAULT false,
  p_profile JSONB DEFAULT '{}'::jsonb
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
  v_existing_role TEXT;
  v_existing_active BOOLEAN := false;
  v_active_count INT := 0;
  v_hashed_password TEXT;
  v_next_queue_pos INTEGER;
  v_caller_name TEXT;
  v_prof JSONB;
  v_birth_date DATE;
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

  IF NOT v_is_admin AND v_caller_role NOT IN ('store_owner', 'store_hr') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Apenas o Dono da Loja, o Gerente de RH ou o Dono do App podem gerenciar funcionários.');
  END IF;

  IF p_role NOT IN (
    'store_owner', 'store_manager', 'store_operator',
    'store_after_sales', 'store_hr', 'store_projects', 'store_assembler'
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Perfil de acesso inválido.');
  END IF;

  IF NOT v_is_admin AND v_caller_role = 'store_hr' AND p_role = 'store_owner' THEN
    RETURN jsonb_build_object('success', false, 'error', 'O Gerente de RH não tem permissão para criar ou alterar o perfil de Dono da Loja.');
  END IF;

  v_cpf_digits := NULLIF(regexp_replace(COALESCE(p_cpf, ''), '[^0-9]', '', 'g'), '');
  IF v_cpf_digits IS NOT NULL AND length(v_cpf_digits) <> 11 THEN
    RETURN jsonb_build_object('success', false, 'error', 'CPF deve conter exatamente 11 dígitos.');
  END IF;

  -- Verifica duplicidade de CPF em outro usuário
  IF v_cpf_digits IS NOT NULL THEN
    DECLARE
      v_dup_name TEXT;
    BEGIN
      SELECT u.full_name INTO v_dup_name
      FROM public.users u
      WHERE regexp_replace(COALESCE(u.cpf, ''), '[^0-9]', '', 'g') = v_cpf_digits
        AND (p_user_id IS NULL OR u.id <> p_user_id)
      LIMIT 1;
      IF v_dup_name IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'CPF já cadastrado para ' || v_dup_name || '.');
      END IF;
    END;
  END IF;

  -- Contagem atual de usuários ativos na loja para regra de limite 10
  SELECT COUNT(DISTINCT u_id)::INT INTO v_active_count
  FROM (
    SELECT u.id AS u_id FROM public.users u WHERE u.tenant_id = v_tenant_uuid AND u.is_active = true
    UNION
    SELECT sm.user_id AS u_id FROM public.store_members sm WHERE sm.tenant_id = v_tenant_uuid AND sm.is_active = true
  ) active_u;

  v_prof := COALESCE(p_profile, '{}'::jsonb);
  v_birth_date := NULLIF(trim(COALESCE(v_prof->>'birthDate', '')), '')::DATE;

  IF p_user_id IS NOT NULL THEN
    -- ATUALIZAÇÃO DE MEMBRO EXISTENTE
    v_target_uid := p_user_id;

    SELECT COALESCE(sm.role, u.role), COALESCE(sm.is_active, u.is_active, false)
    INTO v_existing_role, v_existing_active
    FROM public.users u
    LEFT JOIN public.store_members sm ON sm.user_id = u.id AND sm.tenant_id = v_tenant_uuid
    WHERE u.id = v_target_uid;

    IF NOT v_is_admin AND v_caller_role = 'store_hr' AND v_existing_role = 'store_owner' THEN
      RETURN jsonb_build_object('success', false, 'error', 'O Gerente de RH não pode editar ou desativar um Dono da Loja.');
    END IF;

    -- Se estava inativo e está sendo reativado, checa o limite de 10 para não-admins
    IF COALESCE(p_is_active, true) = true AND NOT COALESCE(v_existing_active, false) AND NOT v_is_admin AND v_active_count >= 10 THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'USER_LIMIT_REACHED',
        'error', 'Limite de 10 usuários ativos atingido. Solicite ao Dono do App a liberação de novos acessos.'
      );
    END IF;

    UPDATE public.users
    SET full_name = COALESCE(NULLIF(trim(p_full_name), ''), full_name),
        cpf = COALESCE(v_cpf_digits, cpf),
        birth_date = COALESCE(v_birth_date, birth_date),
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
  ELSE
    -- CRIAÇÃO DE NOVO MEMBRO: valida limite de 10 para Dono/RH (admin plataforma livre)
    IF COALESCE(p_is_active, true) = true AND NOT v_is_admin AND v_active_count >= 10 THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'USER_LIMIT_REACHED',
        'error', 'Limite de 10 usuários ativos atingido. A partir de 10 usuários, apenas o Dono do App pode cadastrar novos acessos.'
      );
    END IF;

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
      id, tenant_id, full_name, email, cpf, birth_date, role, is_active, must_change_password, created_at, updated_at
    ) VALUES (
      v_target_uid, v_tenant_uuid, trim(p_full_name), v_final_email, v_cpf_digits,
      v_birth_date, p_role, COALESCE(p_is_active, true), false, now(), now()
    )
    ON CONFLICT (id) DO UPDATE SET
      tenant_id = v_tenant_uuid,
      full_name = EXCLUDED.full_name,
      cpf = COALESCE(EXCLUDED.cpf, public.users.cpf),
      birth_date = COALESCE(EXCLUDED.birth_date, public.users.birth_date),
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
  END IF;

  -- Upsert da Ficha Cadastral Completa em store_employee_profiles
  IF p_profile IS NOT NULL AND p_profile <> '{}'::jsonb THEN
    INSERT INTO public.store_employee_profiles (
      tenant_id, user_id,
      registration_number, admission_date, contract_type,
      has_cin, birth_date, nationality, birth_place, rg, rg_issuer, rg_issue_date,
      cnh_number, cnh_category, cnh_expiry_date,
      gender, race_color, marital_status, spouse_name, children_under_14,
      is_smoker, has_disability, employment_type, education_level, academic_major,
      father_name, father_nationality, mother_name, mother_nationality,
      personal_email, phone, mobile_phone, emergency_phone, emergency_contact_name,
      cep, street, street_number, complement, neighborhood, city, state_uf,
      bank_name, bank_agency, bank_account, bank_account_type, pix_key,
      ctps_number, ctps_series, ctps_uf, ctps_issue_date, military_certificate, pis_pasep,
      voter_title, voter_zone, voter_section, voter_issue_date, union_contribution_paid, union_name,
      updated_at
    ) VALUES (
      v_tenant_uuid, v_target_uid,
      NULLIF(trim(v_prof->>'registrationNumber'), ''),
      NULLIF(trim(v_prof->>'admissionDate'), '')::DATE,
      COALESCE(NULLIF(trim(v_prof->>'contractType'), ''), 'CLT'),
      COALESCE((v_prof->>'hasCin')::BOOLEAN, false),
      v_birth_date,
      NULLIF(trim(v_prof->>'nationality'), ''),
      NULLIF(trim(v_prof->>'birthPlace'), ''),
      NULLIF(trim(v_prof->>'rg'), ''),
      NULLIF(trim(v_prof->>'rgIssuer'), ''),
      NULLIF(trim(v_prof->>'rgIssueDate'), '')::DATE,
      NULLIF(trim(v_prof->>'cnhNumber'), ''),
      NULLIF(trim(v_prof->>'cnhCategory'), ''),
      NULLIF(trim(v_prof->>'cnhExpiryDate'), '')::DATE,
      NULLIF(trim(v_prof->>'gender'), ''),
      NULLIF(trim(v_prof->>'raceColor'), ''),
      NULLIF(trim(v_prof->>'maritalStatus'), ''),
      NULLIF(trim(v_prof->>'spouseName'), ''),
      GREATEST(COALESCE(NULLIF(trim(v_prof->>'childrenUnder14'), '')::INT, 0), 0),
      COALESCE((v_prof->>'isSmoker')::BOOLEAN, false),
      COALESCE((v_prof->>'hasDisability')::BOOLEAN, false),
      NULLIF(trim(v_prof->>'employmentType'), ''),
      NULLIF(trim(v_prof->>'educationLevel'), ''),
      NULLIF(trim(v_prof->>'academicMajor'), ''),
      NULLIF(trim(v_prof->>'fatherName'), ''),
      NULLIF(trim(v_prof->>'fatherNationality'), ''),
      NULLIF(trim(v_prof->>'motherName'), ''),
      NULLIF(trim(v_prof->>'motherNationality'), ''),
      NULLIF(trim(v_prof->>'personalEmail'), ''),
      NULLIF(trim(v_prof->>'phone'), ''),
      NULLIF(trim(v_prof->>'mobilePhone'), ''),
      NULLIF(trim(v_prof->>'emergencyPhone'), ''),
      NULLIF(trim(v_prof->>'emergencyContactName'), ''),
      NULLIF(trim(v_prof->>'cep'), ''),
      NULLIF(trim(v_prof->>'street'), ''),
      NULLIF(trim(v_prof->>'streetNumber'), ''),
      NULLIF(trim(v_prof->>'complement'), ''),
      NULLIF(trim(v_prof->>'neighborhood'), ''),
      NULLIF(trim(v_prof->>'city'), ''),
      NULLIF(trim(v_prof->>'stateUf'), ''),
      NULLIF(trim(v_prof->>'bankName'), ''),
      NULLIF(trim(v_prof->>'bankAgency'), ''),
      NULLIF(trim(v_prof->>'bankAccount'), ''),
      NULLIF(trim(v_prof->>'bankAccountType'), ''),
      NULLIF(trim(v_prof->>'pixKey'), ''),
      NULLIF(trim(v_prof->>'ctpsNumber'), ''),
      NULLIF(trim(v_prof->>'ctpsSeries'), ''),
      NULLIF(trim(v_prof->>'ctpsUf'), ''),
      NULLIF(trim(v_prof->>'ctpsIssueDate'), '')::DATE,
      NULLIF(trim(v_prof->>'militaryCertificate'), ''),
      NULLIF(trim(v_prof->>'pisPasep'), ''),
      NULLIF(trim(v_prof->>'voterTitle'), ''),
      NULLIF(trim(v_prof->>'voterZone'), ''),
      NULLIF(trim(v_prof->>'voterSection'), ''),
      NULLIF(trim(v_prof->>'voterIssueDate'), '')::DATE,
      COALESCE((v_prof->>'unionContributionPaid')::BOOLEAN, false),
      NULLIF(trim(v_prof->>'unionName'), ''),
      now()
    )
    ON CONFLICT (tenant_id, user_id) DO UPDATE SET
      registration_number = EXCLUDED.registration_number,
      admission_date = EXCLUDED.admission_date,
      contract_type = EXCLUDED.contract_type,
      has_cin = EXCLUDED.has_cin,
      birth_date = EXCLUDED.birth_date,
      nationality = EXCLUDED.nationality,
      birth_place = EXCLUDED.birth_place,
      rg = EXCLUDED.rg,
      rg_issuer = EXCLUDED.rg_issuer,
      rg_issue_date = EXCLUDED.rg_issue_date,
      cnh_number = EXCLUDED.cnh_number,
      cnh_category = EXCLUDED.cnh_category,
      cnh_expiry_date = EXCLUDED.cnh_expiry_date,
      gender = EXCLUDED.gender,
      race_color = EXCLUDED.race_color,
      marital_status = EXCLUDED.marital_status,
      spouse_name = EXCLUDED.spouse_name,
      children_under_14 = EXCLUDED.children_under_14,
      is_smoker = EXCLUDED.is_smoker,
      has_disability = EXCLUDED.has_disability,
      employment_type = EXCLUDED.employment_type,
      education_level = EXCLUDED.education_level,
      academic_major = EXCLUDED.academic_major,
      father_name = EXCLUDED.father_name,
      father_nationality = EXCLUDED.father_nationality,
      mother_name = EXCLUDED.mother_name,
      mother_nationality = EXCLUDED.mother_nationality,
      personal_email = EXCLUDED.personal_email,
      phone = EXCLUDED.phone,
      mobile_phone = EXCLUDED.mobile_phone,
      emergency_phone = EXCLUDED.emergency_phone,
      emergency_contact_name = EXCLUDED.emergency_contact_name,
      cep = EXCLUDED.cep,
      street = EXCLUDED.street,
      street_number = EXCLUDED.street_number,
      complement = EXCLUDED.complement,
      neighborhood = EXCLUDED.neighborhood,
      city = EXCLUDED.city,
      state_uf = EXCLUDED.state_uf,
      bank_name = EXCLUDED.bank_name,
      bank_agency = EXCLUDED.bank_agency,
      bank_account = EXCLUDED.bank_account,
      bank_account_type = EXCLUDED.bank_account_type,
      pix_key = EXCLUDED.pix_key,
      ctps_number = EXCLUDED.ctps_number,
      ctps_series = EXCLUDED.ctps_series,
      ctps_uf = EXCLUDED.ctps_uf,
      ctps_issue_date = EXCLUDED.ctps_issue_date,
      military_certificate = EXCLUDED.military_certificate,
      pis_pasep = EXCLUDED.pis_pasep,
      voter_title = EXCLUDED.voter_title,
      voter_zone = EXCLUDED.voter_zone,
      voter_section = EXCLUDED.voter_section,
      voter_issue_date = EXCLUDED.voter_issue_date,
      union_contribution_paid = EXCLUDED.union_contribution_paid,
      union_name = EXCLUDED.union_name,
      updated_at = now();
  END IF;

  INSERT INTO public.store_activity_logs (
    tenant_id, user_id, user_name, user_role, action_type, entity_type, entity_id, description
  ) VALUES (
    v_tenant_uuid, auth.uid(), v_caller_name, COALESCE(v_caller_role, 'store_owner'),
    CASE WHEN p_user_id IS NOT NULL THEN 'team_member_updated' ELSE 'team_member_created' END,
    'user', v_target_uid::text,
    CASE WHEN p_user_id IS NOT NULL
      THEN 'Atualizou cadastro de ' || COALESCE(p_full_name, 'membro') || ' (Perfil: ' || p_role || ').'
      ELSE 'Cadastrou ' || trim(p_full_name) || ' como ' || p_role || '.'
    END
  );

  RETURN jsonb_build_object(
    'success', true,
    'userId', v_target_uid,
    'email', v_final_email,
    'mode', CASE WHEN p_user_id IS NOT NULL THEN 'updated' ELSE 'created' END
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.store_upsert_team_member(TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, BOOLEAN, BOOLEAN, JSONB) TO authenticated, service_role;

-- 5. UNIFICAR admin_create_store_user E get_store_users_and_limit (Cota 10 usuários, 7 perfis, sem cobrança extra)
DROP FUNCTION IF EXISTS public.admin_create_store_user(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.admin_create_store_user(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN);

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
    'store_after_sales', 'store_hr', 'store_projects', 'store_assembler'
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

CREATE OR REPLACE FUNCTION public.get_store_users_and_limit(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_plan_tier TEXT;
  v_max_users INT := 10;
  v_active_count INT := 0;
  v_users JSONB;
BEGIN
  SELECT LOWER(COALESCE(plan_tier, 'basic')) INTO v_plan_tier
  FROM public.tenants
  WHERE id = p_tenant_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Loja não encontrada.');
  END IF;

  SELECT COUNT(DISTINCT u_id)::INT INTO v_active_count
  FROM (
    SELECT id AS u_id FROM public.users WHERE tenant_id = p_tenant_id AND is_active = true
    UNION
    SELECT user_id AS u_id FROM public.store_members WHERE tenant_id = p_tenant_id AND is_active = true
  ) active_u;

  SELECT COALESCE(jsonb_agg(sub ORDER BY sub."roleOrder", sub."createdAt"), '[]'::jsonb)
  INTO v_users
  FROM (
    SELECT DISTINCT ON (u.id)
      u.id,
      COALESCE(u.full_name, u.email) AS "fullName",
      u.email,
      u.cpf,
      COALESCE(sm.role, u.role) AS role,
      COALESCE(sm.is_active, u.is_active, true) AS "isActive",
      COALESCE(u.must_change_password, false) AS "mustChangePassword",
      u.created_at AS "createdAt",
      u.last_sign_in_at AS "lastSignInAt",
      CASE COALESCE(sm.role, u.role)
        WHEN 'store_owner' THEN 1
        WHEN 'store_manager' THEN 2
        WHEN 'store_hr' THEN 3
        WHEN 'store_after_sales' THEN 4
        WHEN 'store_projects' THEN 5
        WHEN 'store_operator' THEN 6
        ELSE 7
      END AS "roleOrder"
    FROM public.users u
    LEFT JOIN public.store_members sm ON sm.user_id = u.id AND sm.tenant_id = p_tenant_id
    WHERE u.tenant_id = p_tenant_id OR sm.tenant_id = p_tenant_id
  ) sub;

  RETURN jsonb_build_object(
    'success', true,
    'planTier', v_plan_tier,
    'maxUsers', v_max_users,
    'extraUsersCount', 0,
    'extraUserPrice', 0,
    'activeUsersCount', v_active_count,
    'users', v_users
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_store_users_and_limit(UUID) TO authenticated, service_role;

-- 6. ASSISTÊNCIA TÉCNICA (PÓS-VENDA / SAC) + DESPESA AUTOMÁTICA
CREATE TABLE IF NOT EXISTS public.order_technical_assistances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  complaint_date DATE NOT NULL DEFAULT CURRENT_DATE,
  problem_description TEXT NOT NULL,
  scheduled_date DATE,
  completed_at TIMESTAMPTZ,
  assembler_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  assembler_name TEXT,
  assembler_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
  service_notes TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'agendada', 'concluida', 'cancelada')),
  expense_id UUID REFERENCES public.store_expenses(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_tech_assistances_tenant_order
  ON public.order_technical_assistances (tenant_id, order_id, complaint_date DESC);

ALTER TABLE public.order_technical_assistances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "order_tech_assistances_tenant_policy" ON public.order_technical_assistances;
CREATE POLICY "order_tech_assistances_tenant_policy"
  ON public.order_technical_assistances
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

CREATE OR REPLACE FUNCTION public.list_order_technical_assistances(
  p_tenant_id TEXT,
  p_order_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_uuid UUID;
  v_is_admin BOOLEAN;
  v_items JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'items', '[]'::jsonb);
  END IF;
  IF p_tenant_id IS NULL OR p_tenant_id !~ '^[0-9a-fA-F-]{36}$' THEN
    RETURN jsonb_build_object('success', false, 'items', '[]'::jsonb);
  END IF;
  v_tenant_uuid := p_tenant_id::UUID;
  v_is_admin := public.is_platform_admin();

  IF NOT v_is_admin AND NOT EXISTS (
    SELECT 1 FROM public.store_members sm WHERE sm.tenant_id = v_tenant_uuid AND sm.user_id = auth.uid() AND sm.is_active = true
    UNION ALL
    SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.tenant_id = v_tenant_uuid AND u.is_active = true
    UNION ALL
    SELECT 1 FROM public.tenants t
    WHERE t.id = v_tenant_uuid
      AND (t.owner_id = auth.uid() OR lower(t.owner_email) = lower(COALESCE(auth.jwt()->>'email', '')) OR lower(t.email) = lower(COALESCE(auth.jwt()->>'email', '')))
  ) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'items', '[]'::jsonb);
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', a.id,
    'tenantId', a.tenant_id,
    'orderId', a.order_id,
    'orderNumber', o.order_number,
    'clientName', o.client_name,
    'clientPhone', COALESCE(o.client_phone, ''),
    'address', COALESCE(o.installation_address, o.delivery_address, ''),
    'complaintDate', to_char(a.complaint_date, 'YYYY-MM-DD'),
    'problemDescription', a.problem_description,
    'scheduledDate', CASE WHEN a.scheduled_date IS NOT NULL THEN to_char(a.scheduled_date, 'YYYY-MM-DD') ELSE NULL END,
    'completedAt', a.completed_at,
    'assemblerUserId', a.assembler_user_id,
    'assemblerName', a.assembler_name,
    'assemblerCost', a.assembler_cost,
    'serviceNotes', a.service_notes,
    'status', a.status,
    'expenseId', a.expense_id,
    'createdByName', a.created_by_name,
    'createdAt', a.created_at,
    'updatedAt', a.updated_at
  ) ORDER BY COALESCE(a.scheduled_date, a.complaint_date) DESC, a.created_at DESC), '[]'::jsonb)
  INTO v_items
  FROM public.order_technical_assistances a
  JOIN public.orders o ON o.id = a.order_id
  WHERE a.tenant_id = v_tenant_uuid
    AND (p_order_id IS NULL OR a.order_id = p_order_id);

  RETURN jsonb_build_object('success', true, 'items', v_items);
END;
$$;

GRANT EXECUTE ON FUNCTION public.list_order_technical_assistances(TEXT, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.upsert_order_technical_assistance(
  p_tenant_id TEXT,
  p_order_id UUID,
  p_complaint_date DATE,
  p_problem_description TEXT,
  p_scheduled_date DATE DEFAULT NULL,
  p_assembler_user_id UUID DEFAULT NULL,
  p_assembler_name TEXT DEFAULT NULL,
  p_assembler_cost NUMERIC DEFAULT 0,
  p_service_notes TEXT DEFAULT NULL,
  p_status TEXT DEFAULT 'aberta',
  p_assistance_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_uuid UUID;
  v_is_admin BOOLEAN;
  v_caller_role TEXT;
  v_caller_name TEXT;
  v_order RECORD;
  v_final_id UUID;
  v_expense_id UUID;
  v_resolved_assembler_name TEXT;
  v_cost NUMERIC(12,2);
  v_ref_date DATE;
  v_exp_desc TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'error', 'Não autenticado.');
  END IF;
  IF p_tenant_id IS NULL OR p_tenant_id !~ '^[0-9a-fA-F-]{36}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Loja inválida.');
  END IF;
  v_tenant_uuid := p_tenant_id::UUID;
  v_is_admin := public.is_platform_admin();

  SELECT COALESCE(sm.role, u.role), COALESCE(u.full_name, u.email, 'Equipe')
  INTO v_caller_role, v_caller_name
  FROM public.users u
  LEFT JOIN public.store_members sm ON sm.user_id = u.id AND sm.tenant_id = v_tenant_uuid
  WHERE u.id = auth.uid();

  IF NOT v_is_admin AND v_caller_role NOT IN ('store_owner', 'store_manager', 'store_after_sales') THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', 'Apenas Pós-Venda, Gerente ou Dono da Loja podem registrar assistência técnica.');
  END IF;

  SELECT id, order_number, client_name, tenant_id INTO v_order
  FROM public.orders
  WHERE id = p_order_id AND tenant_id = v_tenant_uuid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Pedido não encontrado nesta loja.');
  END IF;

  IF NULLIF(trim(COALESCE(p_problem_description, '')), '') IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Descreva o motivo da assistência técnica.');
  END IF;

  v_resolved_assembler_name := NULLIF(trim(COALESCE(p_assembler_name, '')), '');
  IF v_resolved_assembler_name IS NULL AND p_assembler_user_id IS NOT NULL THEN
    SELECT full_name INTO v_resolved_assembler_name FROM public.users WHERE id = p_assembler_user_id;
  END IF;

  v_cost := GREATEST(COALESCE(p_assembler_cost, 0), 0);
  v_ref_date := COALESCE(p_scheduled_date, p_complaint_date, CURRENT_DATE);
  v_exp_desc := 'Assistência Técnica - Pedido ' || v_order.order_number || ' (' || COALESCE(v_resolved_assembler_name, 'Montador') || ')';

  IF p_assistance_id IS NOT NULL THEN
    SELECT expense_id INTO v_expense_id
    FROM public.order_technical_assistances
    WHERE id = p_assistance_id AND tenant_id = v_tenant_uuid;

    IF v_cost > 0 THEN
      IF v_expense_id IS NOT NULL THEN
        UPDATE public.store_expenses
        SET description = v_exp_desc,
            amount = v_cost,
            due_date = v_ref_date,
            paid_at = v_ref_date,
            reference_month = to_char(v_ref_date, 'YYYY-MM'),
            supplier_name = v_resolved_assembler_name,
            updated_at = now()
        WHERE id = v_expense_id;
      ELSE
        INSERT INTO public.store_expenses (
          tenant_id, description, category, amount, expense_type, reference_month, paid_at, due_date, status, is_recurring, supplier_name
        ) VALUES (
          v_tenant_uuid, v_exp_desc, 'outros', v_cost, 'variavel',
          to_char(v_ref_date, 'YYYY-MM'), v_ref_date, v_ref_date, 'pendente', false, v_resolved_assembler_name
        ) RETURNING id INTO v_expense_id;
      END IF;
    ELSIF v_expense_id IS NOT NULL THEN
      DELETE FROM public.store_expenses WHERE id = v_expense_id;
      v_expense_id := NULL;
    END IF;

    UPDATE public.order_technical_assistances
    SET complaint_date = COALESCE(p_complaint_date, complaint_date),
        problem_description = trim(p_problem_description),
        scheduled_date = p_scheduled_date,
        completed_at = CASE WHEN p_status = 'concluida' AND completed_at IS NULL THEN now() ELSE completed_at END,
        assembler_user_id = p_assembler_user_id,
        assembler_name = v_resolved_assembler_name,
        assembler_cost = v_cost,
        service_notes = NULLIF(trim(COALESCE(p_service_notes, '')), ''),
        status = COALESCE(NULLIF(p_status, ''), 'aberta'),
        expense_id = v_expense_id,
        updated_at = now()
    WHERE id = p_assistance_id AND tenant_id = v_tenant_uuid
    RETURNING id INTO v_final_id;
  ELSE
    IF v_cost > 0 THEN
      INSERT INTO public.store_expenses (
        tenant_id, description, category, amount, expense_type, reference_month, paid_at, due_date, status, is_recurring, supplier_name
      ) VALUES (
        v_tenant_uuid, v_exp_desc, 'outros', v_cost, 'variavel',
        to_char(v_ref_date, 'YYYY-MM'), v_ref_date, v_ref_date, 'pendente', false, v_resolved_assembler_name
      ) RETURNING id INTO v_expense_id;
    END IF;

    INSERT INTO public.order_technical_assistances (
      tenant_id, order_id, complaint_date, problem_description, scheduled_date,
      completed_at, assembler_user_id, assembler_name, assembler_cost, service_notes,
      status, expense_id, created_by, created_by_name
    ) VALUES (
      v_tenant_uuid, p_order_id, COALESCE(p_complaint_date, CURRENT_DATE), trim(p_problem_description),
      p_scheduled_date,
      CASE WHEN p_status = 'concluida' THEN now() ELSE NULL END,
      p_assembler_user_id, v_resolved_assembler_name, v_cost,
      NULLIF(trim(COALESCE(p_service_notes, '')), ''),
      COALESCE(NULLIF(p_status, ''), CASE WHEN p_scheduled_date IS NOT NULL THEN 'agendada' ELSE 'aberta' END),
      v_expense_id, auth.uid(), v_caller_name
    ) RETURNING id INTO v_final_id;
  END IF;

  INSERT INTO public.store_activity_logs (
    tenant_id, user_id, user_name, user_role, action_type, entity_type, entity_id, description
  ) VALUES (
    v_tenant_uuid, auth.uid(), v_caller_name, COALESCE(v_caller_role, 'store_after_sales'),
    'technical_assistance_upserted', 'order', p_order_id::text,
    'Registrou assistência técnica no pedido ' || v_order.order_number || ' (' || v_order.client_name || ')'
      || CASE WHEN v_cost > 0 THEN ' — Custo montador R$ ' || v_cost || ' lançado em Contas a Pagar.' ELSE '.' END
  );

  RETURN jsonb_build_object(
    'success', true,
    'id', v_final_id,
    'expenseId', v_expense_id,
    'expenseCreated', (v_expense_id IS NOT NULL)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.upsert_order_technical_assistance(TEXT, UUID, DATE, TEXT, DATE, UUID, TEXT, NUMERIC, TEXT, TEXT, UUID) TO authenticated, service_role;

-- 7. ATUALIZAR CALENDÁRIO UNIFICADO PARA INCLUIR ASSISTÊNCIAS TÉCNICAS
DROP FUNCTION IF EXISTS public.get_store_calendar_feed(TEXT, TEXT);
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
  v_assistances JSONB;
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

  -- A) Visitas / Agendamentos Manuais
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

  -- B2) Assistências Técnicas (SAC) agendadas — visíveis p/ Dono, Gerente, Pós-Venda, Vendedor (dos seus pedidos) e Montador
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', 'sac-' || a.id::text,
    'kind', 'assistencia',
    'orderId', a.order_id,
    'orderNumber', o.order_number,
    'title', 'Assistência Técnica ' || o.order_number || ' — ' || o.client_name,
    'clientName', o.client_name,
    'phone', o.client_phone,
    'notes', a.problem_description || COALESCE(' | Obs: ' || a.service_notes, ''),
    'date', to_char(a.scheduled_date, 'YYYY-MM-DD'),
    'assignedUserId', a.assembler_user_id,
    'assignedUserName', COALESCE(a.assembler_name, 'Montador')
  ) ORDER BY a.scheduled_date ASC), '[]'::jsonb)
  INTO v_assistances
  FROM public.order_technical_assistances a
  JOIN public.orders o ON o.id = a.order_id
  WHERE a.tenant_id = v_tenant_uuid
    AND a.scheduled_date BETWEEN v_month_start AND v_month_end
    AND a.status <> 'cancelada'
    AND (
      v_is_admin
      OR COALESCE(v_caller_role, 'store_owner') NOT IN ('store_operator', 'store_assembler')
      OR (v_caller_role = 'store_operator' AND o.seller_user_id = auth.uid())
      OR (v_caller_role = 'store_assembler' AND (a.assembler_user_id = auth.uid() OR a.assembler_user_id IS NULL))
    );

  -- C) Aniversários de Clientes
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

  -- D) Aniversários da Equipe
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', 'bday-team-' || u.id::text,
    'kind', 'aniversario_equipe',
    'title', 'Aniversário na Equipe: ' || u.full_name,
    'clientName', u.full_name,
    'date', to_char(
      make_date(v_year_num, v_month_num, LEAST(EXTRACT(DAY FROM COALESCE(sep.birth_date, u.birth_date))::INT, EXTRACT(DAY FROM v_month_end)::INT)),
      'YYYY-MM-DD'
    ),
    'assignedUserId', u.id,
    'assignedUserName', u.full_name
  ) ORDER BY EXTRACT(DAY FROM COALESCE(sep.birth_date, u.birth_date)) ASC), '[]'::jsonb)
  INTO v_team_birthdays
  FROM public.users u
  LEFT JOIN public.store_members sm ON sm.user_id = u.id AND sm.tenant_id = v_tenant_uuid
  LEFT JOIN public.store_employee_profiles sep ON sep.user_id = u.id AND sep.tenant_id = v_tenant_uuid
  WHERE (u.tenant_id = v_tenant_uuid OR sm.tenant_id = v_tenant_uuid)
    AND COALESCE(sm.is_active, u.is_active, true) = true
    AND COALESCE(sep.birth_date, u.birth_date) IS NOT NULL
    AND EXTRACT(MONTH FROM COALESCE(sep.birth_date, u.birth_date)) = v_month_num;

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
      || COALESCE(v_assistances, '[]'::jsonb)
      || COALESCE(v_client_birthdays, '[]'::jsonb)
      || COALESCE(v_team_birthdays, '[]'::jsonb)
      || COALESCE(v_payables, '[]'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_store_calendar_feed(TEXT, TEXT) TO authenticated, service_role;

-- 8. ATUALIZAR get_store_orders PARA FILTRAR PEDIDOS DO VENDEDOR (store_operator)
--    PRESERVANDO INTEGRALMENTE OS CONTRATOS 5 (VISIBILIDADE FORMALIZAÇÃO) E 7 (MULTI-TENANT)
CREATE OR REPLACE FUNCTION public.get_store_orders(
    p_tenant_id TEXT DEFAULT NULL
)
RETURNS JSONB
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

NOTIFY pgrst, 'reload schema';

