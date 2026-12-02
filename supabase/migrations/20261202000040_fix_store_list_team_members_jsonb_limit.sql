-- Migration 40: Corrige erro PostgreSQL 54023 (cannot pass more than 100 arguments to a function)
-- em public.store_list_team_members ao dividir o jsonb_build_object do perfil em dois blocos concatenados.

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
      CASE WHEN sep.user_id IS NOT NULL THEN (
        jsonb_build_object(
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
          'personalEmail', sep.personal_email
        ) || jsonb_build_object(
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
        )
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

REVOKE ALL ON FUNCTION public.store_list_team_members(TEXT) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.store_list_team_members(TEXT) TO authenticated, service_role;

