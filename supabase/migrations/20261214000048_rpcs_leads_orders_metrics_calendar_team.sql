-- Migration 48: Atualização das RPCs get_store_sales_performance, get_store_leads, get_store_orders, get_erp_metrics, get_store_calendar_feed e store_upsert_team_member
CREATE OR REPLACE FUNCTION public.store_upsert_team_member(
  p_tenant_id text,
  p_user_id uuid DEFAULT NULL::uuid,
  p_full_name text DEFAULT NULL::text,
  p_cpf text DEFAULT NULL::text,
  p_email text DEFAULT NULL::text,
  p_role text DEFAULT 'store_operator'::text,
  p_temp_password text DEFAULT NULL::text,
  p_monthly_goal numeric DEFAULT 0,
  p_commission_pct numeric DEFAULT 0,
  p_is_active boolean DEFAULT true,
  p_is_in_lead_queue boolean DEFAULT false,
  p_profile jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'extensions', 'pg_temp'
AS $function$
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
    'store_after_sales', 'store_hr', 'store_projects', 'store_purchasing', 'store_assembler'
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

  SELECT COUNT(DISTINCT u_id)::INT INTO v_active_count
  FROM (
    SELECT u.id AS u_id FROM public.users u WHERE u.tenant_id = v_tenant_uuid AND u.is_active = true
    UNION
    SELECT sm.user_id AS u_id FROM public.store_members sm WHERE sm.tenant_id = v_tenant_uuid AND sm.is_active = true
  ) active_u;

  v_prof := COALESCE(p_profile, '{}'::jsonb);
  v_birth_date := NULLIF(trim(COALESCE(v_prof->>'birthDate', '')), '')::DATE;

  IF p_user_id IS NOT NULL THEN
    v_target_uid := p_user_id;

    SELECT COALESCE(sm.role, u.role), COALESCE(sm.is_active, u.is_active, false)
    INTO v_existing_role, v_existing_active
    FROM public.users u
    LEFT JOIN public.store_members sm ON sm.user_id = u.id AND sm.tenant_id = v_tenant_uuid
    WHERE u.id = v_target_uid;

    IF NOT v_is_admin AND v_caller_role = 'store_hr' AND v_existing_role = 'store_owner' THEN
      RETURN jsonb_build_object('success', false, 'error', 'O Gerente de RH não pode editar ou desativar um Dono da Loja.');
    END IF;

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
$function$;

CREATE OR REPLACE FUNCTION public.get_store_sales_performance(
  p_tenant_id text,
  p_month text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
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
    'commissionTiers', COALESCE(commission_tiers, '[{"min":0,"max":79999.99,"rate":3.0},{"min":80000,"max":89999.99,"rate":3.5},{"min":90000,"max":99999.99,"rate":4.0},{"min":100000,"max":119999.99,"rate":5.0},{"min":120000,"max":null,"rate":5.5}]'::jsonb),
    'managerCommissionTiers', manager_commission_tiers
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
      'commissionTiers', '[{"min":0,"max":79999.99,"rate":3.0},{"min":80000,"max":89999.99,"rate":3.5},{"min":90000,"max":99999.99,"rate":4.0},{"min":100000,"max":119999.99,"rate":5.0},{"min":120000,"max":null,"rate":5.5}]'::jsonb,
      'managerCommissionTiers', null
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
        JOIN public.leads l ON l.id = la.lead_id
        WHERE la.tenant_id = v_tenant_uuid
          AND l.deleted_at IS NULL
          AND la.assigned_user_id = u.id
          AND la.assigned_at >= v_month_start AND la.assigned_at < v_month_end
      ),
      'quotedCount', (
        SELECT count(*) FROM public.lead_assignments la
        JOIN public.leads l ON l.id = la.lead_id
        WHERE la.tenant_id = v_tenant_uuid
          AND l.deleted_at IS NULL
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
          AND l.deleted_at IS NULL
          AND la.assigned_user_id = u.id
          AND la.status IN ('orcado', 'em_acompanhamento', 'convertido', 'perdido')
          AND la.assigned_at >= v_month_start AND la.assigned_at < v_month_end
      ), 0),
      'closedCount', (
        SELECT count(*) FROM public.orders o
        WHERE o.tenant_id = v_tenant_uuid
          AND o.deleted_at IS NULL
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
          AND o.deleted_at IS NULL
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
          AND o.deleted_at IS NULL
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
        JOIN public.leads l ON l.id = la.lead_id
        WHERE la.tenant_id = v_tenant_uuid
          AND l.deleted_at IS NULL
          AND la.assigned_user_id = u.id
          AND la.status = 'em_acompanhamento'
          AND la.assigned_at >= v_month_start AND la.assigned_at < v_month_end
      ),
      'lostCount', (
        SELECT count(*) FROM public.lead_assignments la
        JOIN public.leads l ON l.id = la.lead_id
        WHERE la.tenant_id = v_tenant_uuid
          AND l.deleted_at IS NULL
          AND la.assigned_user_id = u.id
          AND la.status = 'perdido'
          AND la.assigned_at >= v_month_start AND la.assigned_at < v_month_end
      ),
      'lostValue', COALESCE((
        SELECT sum(COALESCE((la.commercial_proposal->>'finalOrderTotal')::numeric, l.estimated_max, 0))
        FROM public.lead_assignments la
        JOIN public.leads l ON l.id = la.lead_id
        WHERE la.tenant_id = v_tenant_uuid
          AND l.deleted_at IS NULL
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
      AND l.deleted_at IS NULL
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
$function$;

CREATE OR REPLACE FUNCTION public.get_store_leads(p_tenant_id text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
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
            l.secondary_phone AS "secondaryPhone",
            l.whatsapp,
            l.email,
            l.cpf,
            l.rg,
            l.birth_date AS "birthDate",
            l.profession,
            l.spouse_name AS "spouseName",
            to_char(l.spouse_birth_date, 'YYYY-MM-DD') AS "spouseBirthDate",
            l.address_reference AS "addressReference",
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
        LEFT JOIN orders ord ON ord.lead_assignment_id = la.id AND ord.deleted_at IS NULL
        WHERE la.tenant_id = ANY(v_effective_tenant_ids)
          AND l.deleted_at IS NULL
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
$function$;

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
      AND o.deleted_at IS NULL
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

    IF p_tenant_id IS NOT NULL AND trim(p_tenant_id) <> '' AND trim(p_tenant_id) <> 'all' THEN
        IF p_tenant_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            v_target_uuid := p_tenant_id::uuid;
        ELSE
            SELECT id INTO v_target_uuid FROM public.tenants
            WHERE lower(name) = lower(p_tenant_id) OR lower(email) = lower(p_tenant_id)
            LIMIT 1;
        END IF;
    END IF;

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
      AND o.deleted_at IS NULL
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
          AND o.deleted_at IS NULL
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

CREATE OR REPLACE FUNCTION public.get_store_calendar_feed(
  p_tenant_id text,
  p_month text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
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
      AND o.deleted_at IS NULL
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
      AND o.deleted_at IS NULL
      AND o.assembly_scheduled_at BETWEEN v_month_start AND v_month_end
      AND (
        v_is_admin
        OR COALESCE(v_caller_role, 'store_owner') <> 'store_operator'
        OR o.seller_user_id = auth.uid()
        OR (o.seller_user_id IS NULL AND v_caller_name IS NOT NULL AND lower(COALESCE(o.seller_name, '')) = lower(v_caller_name))
      )
  ) sub;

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
    AND o.deleted_at IS NULL
    AND a.scheduled_date BETWEEN v_month_start AND v_month_end
    AND a.status <> 'cancelada'
    AND (
      v_is_admin
      OR COALESCE(v_caller_role, 'store_owner') NOT IN ('store_operator', 'store_assembler')
      OR (v_caller_role = 'store_operator' AND o.seller_user_id = auth.uid())
      OR (v_caller_role = 'store_assembler' AND (a.assembler_user_id = auth.uid() OR a.assembler_user_id IS NULL))
    );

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
    LEFT JOIN public.orders o ON o.lead_assignment_id = la.id AND o.deleted_at IS NULL
    LEFT JOIN public.users u_sel ON u_sel.id = COALESCE(o.seller_user_id, la.assigned_user_id)
    WHERE la.tenant_id = v_tenant_uuid
      AND l.deleted_at IS NULL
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
    UNION ALL
    SELECT DISTINCT ON (l.id)
      jsonb_build_object(
        'id', 'bday-spouse-' || l.id::text,
        'kind', 'aniversario_cliente',
        'title', 'Aniversário Cônjuge: ' || COALESCE(NULLIF(trim(l.spouse_name), ''), 'Cônjuge') || ' (cônjuge de ' || l.name || ')',
        'clientName', COALESCE(NULLIF(trim(l.spouse_name), ''), l.name),
        'phone', COALESCE(NULLIF(trim(l.secondary_phone), ''), NULLIF(trim(l.whatsapp), ''), l.phone),
        'notes', CASE WHEN o.order_number IS NOT NULL THEN 'Pedido ' || o.order_number || ' — Cliente: ' || l.name ELSE 'Cliente: ' || l.name END,
        'date', to_char(
          make_date(
            v_year_num,
            v_month_num,
            LEAST(EXTRACT(DAY FROM l.spouse_birth_date)::INT, EXTRACT(DAY FROM v_month_end)::INT)
          ),
          'YYYY-MM-DD'
        ),
        'assignedUserId', COALESCE(o.seller_user_id, la.assigned_user_id),
        'assignedUserName', COALESCE(u_sel.full_name, o.seller_name, 'Consultor'),
        'orderNumber', o.order_number
      ) AS item
    FROM public.lead_assignments la
    JOIN public.leads l ON l.id = la.lead_id
    LEFT JOIN public.orders o ON o.lead_assignment_id = la.id AND o.deleted_at IS NULL
    LEFT JOIN public.users u_sel ON u_sel.id = COALESCE(o.seller_user_id, la.assigned_user_id)
    WHERE la.tenant_id = v_tenant_uuid
      AND l.deleted_at IS NULL
      AND l.spouse_birth_date IS NOT NULL
      AND EXTRACT(MONTH FROM l.spouse_birth_date) = v_month_num
      AND (
        v_is_admin
        OR COALESCE(v_caller_role, 'store_owner') <> 'store_operator'
        OR COALESCE(o.seller_user_id, la.assigned_user_id) = auth.uid()
      )
  ) sub;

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
$function$;

