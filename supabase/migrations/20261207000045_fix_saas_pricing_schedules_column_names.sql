-- MIGRATION 45: CORRIGIR NOMES REAIS DAS COLUNAS DE saas_pricing_schedules (monthly_price e lead_price)
CREATE OR REPLACE FUNCTION public.get_saas_plans_config()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_plans jsonb;
  v_extra_user_price NUMERIC(10,2) := 39.90;
BEGIN
  SELECT extra_user_price INTO v_extra_user_price
  FROM public.saas_pricing_schedules
  WHERE is_active = true
  ORDER BY effective_from DESC
  LIMIT 1;

  SELECT jsonb_agg(
    jsonb_build_object(
      'id', id,
      'planTier', plan_tier,
      'monthlyPrice', monthly_price,
      'leadPrice', lead_price,
      'maxUsers', max_users,
      'extraUserPrice', COALESCE(extra_user_price, v_extra_user_price, 39.90),
      'modules', modules,
      'version', version,
      'effectiveFrom', effective_from
    )
    ORDER BY CASE WHEN plan_tier = 'basic' THEN 1 ELSE 2 END
  )
  INTO v_plans
  FROM (
    SELECT DISTINCT ON (plan_tier)
      id,
      plan_tier,
      monthly_price,
      lead_price,
      max_users,
      extra_user_price,
      modules,
      version,
      effective_from
    FROM public.saas_pricing_schedules
    WHERE is_active = true
    ORDER BY plan_tier, effective_from DESC
  ) sub;

  RETURN jsonb_build_object(
    'success', true,
    'plans', COALESCE(v_plans, '[]'::jsonb),
    'extraUserPrice', COALESCE(v_extra_user_price, 39.90)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_saas_plans(p_basic_price numeric, p_pro_price numeric, p_lead_price numeric, p_basic_modules jsonb, p_pro_modules jsonb, p_extra_user_price numeric DEFAULT 39.90)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_next_version INT;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Apenas o Super Admin pode alterar a precificação dos planos SaaS.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(MAX(version), 0) + 1 INTO v_next_version FROM public.saas_pricing_schedules;

  UPDATE public.saas_pricing_schedules
  SET is_active = false
  WHERE is_active = true;

  -- Versão do Plano Básico (1 Acesso)
  INSERT INTO public.saas_pricing_schedules (
    plan_tier,
    monthly_price,
    lead_price,
    max_users,
    extra_user_price,
    modules,
    version,
    effective_from,
    is_active
  ) VALUES (
    'basic',
    p_basic_price,
    p_lead_price,
    1,
    p_extra_user_price,
    p_basic_modules,
    v_next_version,
    now(),
    true
  );

  -- Versão do Plano Pro (3 Acessos)
  INSERT INTO public.saas_pricing_schedules (
    plan_tier,
    monthly_price,
    lead_price,
    max_users,
    extra_user_price,
    modules,
    version,
    effective_from,
    is_active
  ) VALUES (
    'pro',
    p_pro_price,
    p_lead_price,
    3,
    p_extra_user_price,
    p_pro_modules,
    v_next_version,
    now(),
    true
  );

  RETURN jsonb_build_object(
    'success', true,
    'version', v_next_version,
    'message', 'Novas tabelas de planos e taxa de usuário extra gravadas com versionamento ativo.'
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_save_store_and_subscription(p_store_id uuid DEFAULT NULL::uuid, p_name text DEFAULT NULL::text, p_cnpj text DEFAULT NULL::text, p_responsible_name text DEFAULT NULL::text, p_city_ibge_code character varying DEFAULT NULL::character varying, p_city_name text DEFAULT NULL::text, p_state_uf character varying DEFAULT 'SP'::character varying, p_phone text DEFAULT NULL::text, p_whatsapp text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_plan_tier text DEFAULT 'pro'::text, p_contracted_price numeric DEFAULT NULL::numeric, p_billing_due_day integer DEFAULT 10, p_is_routing_enabled boolean DEFAULT true, p_covered_cities text[] DEFAULT NULL::text[], p_has_retention_clause boolean DEFAULT false, p_retention_months integer DEFAULT 6)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_tenant_id UUID;
    v_sub_id UUID;
    v_price NUMERIC(10,2);
    v_city_code VARCHAR(7);
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Acesso negado: apenas o administrador do SaaS pode gerenciar lojas.' USING ERRCODE = '42501';
    END IF;

    IF p_contracted_price IS NULL OR p_contracted_price <= 0 THEN
        SELECT monthly_price INTO v_price
        FROM public.saas_pricing_schedules
        WHERE plan_tier = p_plan_tier AND is_active = true
        ORDER BY version DESC LIMIT 1;
        
        IF v_price IS NULL THEN
            v_price := CASE WHEN p_plan_tier = 'pro' THEN 219.90 ELSE 119.90 END;
        END IF;
    ELSE
        v_price := p_contracted_price;
    END IF;

    IF p_store_id IS NULL THEN
        -- Nova loja
        INSERT INTO public.tenants (
            name,
            cnpj,
            responsible_name,
            city_ibge_code,
            city_name,
            state_uf,
            phone,
            whatsapp,
            email,
            plan_tier,
            status,
            is_routing_enabled,
            leads_count_cache,
            has_retention_clause,
            retention_months,
            created_at,
            updated_at
        ) VALUES (
            p_name,
            p_cnpj,
            p_responsible_name,
            COALESCE(p_city_ibge_code, '3552502'),
            COALESCE(p_city_name, 'Suzano'),
            COALESCE(p_state_uf, 'SP'),
            p_phone,
            p_whatsapp,
            p_email,
            p_plan_tier,
            'ativa',
            p_is_routing_enabled,
            0,
            COALESCE(p_has_retention_clause, false),
            COALESCE(p_retention_months, 6),
            now(),
            now()
        ) RETURNING id INTO v_tenant_id;

        -- Criar assinatura inicial
        INSERT INTO public.store_subscriptions (
            tenant_id,
            plan_tier,
            contracted_monthly_price,
            contracted_lead_price,
            status,
            started_at,
            current_period_start,
            current_period_end,
            next_billing_date,
            billing_due_day,
            created_at,
            updated_at
        ) VALUES (
            v_tenant_id,
            p_plan_tier,
            v_price,
            18.00,
            'active',
            now(),
            now(),
            (now() + INTERVAL '30 days'),
            (CURRENT_DATE + INTERVAL '30 days')::date,
            COALESCE(p_billing_due_day, 10),
            now(),
            now()
        ) RETURNING id INTO v_sub_id;

        INSERT INTO public.subscription_history (
            subscription_id,
            tenant_id,
            action,
            new_plan,
            new_price,
            notes,
            performed_by
        ) VALUES (
            v_sub_id,
            v_tenant_id,
            'created',
            p_plan_tier,
            v_price,
            'Cadastro inicial da loja com plano ' || p_plan_tier,
            auth.uid()
        );
    ELSE
        -- Atualizar loja existente
        v_tenant_id := p_store_id;

        UPDATE public.tenants
        SET name = COALESCE(p_name, name),
            cnpj = COALESCE(p_cnpj, cnpj),
            responsible_name = COALESCE(p_responsible_name, responsible_name),
            city_ibge_code = COALESCE(p_city_ibge_code, city_ibge_code),
            city_name = COALESCE(p_city_name, city_name),
            state_uf = COALESCE(p_state_uf, state_uf),
            phone = COALESCE(p_phone, phone),
            whatsapp = COALESCE(p_whatsapp, whatsapp),
            email = COALESCE(p_email, email),
            plan_tier = p_plan_tier,
            is_routing_enabled = p_is_routing_enabled,
            has_retention_clause = COALESCE(p_has_retention_clause, has_retention_clause),
            retention_months = COALESCE(p_retention_months, retention_months),
            updated_at = now()
        WHERE id = v_tenant_id;

        -- Atualizar assinatura
        INSERT INTO public.store_subscriptions (
            tenant_id,
            plan_tier,
            contracted_monthly_price,
            contracted_lead_price,
            status,
            billing_due_day,
            created_at,
            updated_at
        ) VALUES (
            v_tenant_id,
            p_plan_tier,
            v_price,
            18.00,
            'active',
            COALESCE(p_billing_due_day, 10),
            now(),
            now()
        )
        ON CONFLICT (tenant_id) DO UPDATE
        SET plan_tier = p_plan_tier,
            contracted_monthly_price = v_price,
            billing_due_day = COALESCE(p_billing_due_day, store_subscriptions.billing_due_day),
            updated_at = now()
        RETURNING id INTO v_sub_id;

        INSERT INTO public.subscription_history (
            subscription_id,
            tenant_id,
            action,
            new_plan,
            new_price,
            notes,
            performed_by
        ) VALUES (
            v_sub_id,
            v_tenant_id,
            'plan_change',
            p_plan_tier,
            v_price,
            'Atualização cadastral e contratual da loja',
            auth.uid()
        );
    END IF;

    -- Cobertura regional
    IF p_covered_cities IS NOT NULL AND array_length(p_covered_cities, 1) > 0 THEN
        DELETE FROM public.store_coverage WHERE tenant_id = v_tenant_id;
        FOREACH v_city_code IN ARRAY p_covered_cities
        LOOP
            INSERT INTO public.store_coverage (
                tenant_id,
                city_ibge_code,
                priority_level,
                is_authorized,
                created_at
            ) VALUES (
                v_tenant_id,
                v_city_code,
                2,
                true,
                now()
            )
            ON CONFLICT DO NOTHING;
        END LOOP;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'store_id', v_tenant_id,
        'name', p_name,
        'plan_tier', p_plan_tier,
        'contracted_price', v_price
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.provision_store_and_user_v2(p_name text, p_cnpj text DEFAULT NULL::text, p_responsible_name text DEFAULT NULL::text, p_city_ibge_code character varying DEFAULT NULL::character varying, p_city_name text DEFAULT NULL::text, p_state_uf character varying DEFAULT 'SP'::character varying, p_phone text DEFAULT NULL::text, p_whatsapp text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_plan_tier text DEFAULT 'pro'::text, p_contracted_price numeric DEFAULT NULL::numeric, p_billing_due_day integer DEFAULT 10, p_is_routing_enabled boolean DEFAULT true, p_covered_cities text[] DEFAULT NULL::text[], p_owner_email text DEFAULT NULL::text, p_owner_name text DEFAULT NULL::text, p_temp_password text DEFAULT 'PlanejaFacil2026!'::text, p_must_change_password boolean DEFAULT true, p_has_retention_clause boolean DEFAULT false, p_retention_months integer DEFAULT 6)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'extensions', 'pg_temp'
AS $function$
DECLARE
    v_tenant_id UUID;
    v_user_id UUID;
    v_subscription_id UUID;
    v_price NUMERIC(10,2);
    v_hashed_password TEXT;
    v_existing_user_id UUID;
    v_existing_user RECORD;
    v_due_day INT;
    v_resolved_ibge VARCHAR(7);
    v_clean_city TEXT := trim(COALESCE(NULLIF(trim(p_city_name), ''), 'São Paulo'));
    v_clean_uf VARCHAR(2) := upper(trim(COALESCE(NULLIF(trim(p_state_uf), ''), 'SP')));
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Acesso negado: apenas o administrador do SaaS pode provisionar lojas e usuários.' USING ERRCODE = '42501';
    END IF;

    v_resolved_ibge := public.resolve_or_create_ibge_city(v_clean_city, v_clean_uf, p_city_ibge_code);
    v_due_day := LEAST(GREATEST(COALESCE(p_billing_due_day, 10), 1), 31);
    
    IF p_contracted_price IS NULL OR p_contracted_price <= 0 THEN
        SELECT monthly_price INTO v_price
        FROM public.saas_pricing_schedules
        WHERE plan_tier = lower(p_plan_tier) AND is_active = true
        ORDER BY version DESC LIMIT 1;
        
        IF v_price IS NULL THEN
            v_price := CASE WHEN lower(p_plan_tier) = 'pro' THEN 219.90 ELSE 119.90 END;
        END IF;
    ELSE
        v_price := p_contracted_price;
    END IF;

    INSERT INTO public.tenants (
        name,
        cnpj,
        responsible_name,
        city_ibge_code,
        city_name,
        state_uf,
        phone,
        whatsapp,
        email,
        plan_tier,
        status,
        is_routing_enabled,
        leads_count_cache,
        has_retention_clause,
        retention_months,
        created_at,
        updated_at
    ) VALUES (
        p_name,
        p_cnpj,
        COALESCE(NULLIF(trim(p_responsible_name), ''), NULLIF(trim(p_owner_name), ''), p_name),
        v_resolved_ibge,
        v_clean_city,
        v_clean_uf,
        COALESCE(NULLIF(trim(p_phone), ''), '11999990000'),
        COALESCE(NULLIF(trim(p_whatsapp), ''), NULLIF(trim(p_phone), ''), '11999990000'),
        COALESCE(NULLIF(trim(p_email), ''), NULLIF(trim(p_owner_email), ''), 'loja@planejafacil.com.br'),
        lower(p_plan_tier),
        'ativa',
        p_is_routing_enabled,
        0,
        COALESCE(p_has_retention_clause, false),
        COALESCE(p_retention_months, 6),
        now(),
        now()
    ) RETURNING id INTO v_tenant_id;

    INSERT INTO public.store_subscriptions (
        tenant_id,
        plan_tier,
        contracted_monthly_price,
        billing_due_day,
        status,
        started_at,
        created_at,
        updated_at
    ) VALUES (
        v_tenant_id,
        lower(p_plan_tier),
        v_price,
        v_due_day,
        'active',
        now(),
        now(),
        now()
    ) RETURNING id INTO v_subscription_id;

    INSERT INTO public.subscription_history (
        subscription_id,
        tenant_id,
        action,
        new_plan,
        new_price,
        new_status,
        performed_by,
        notes
    ) VALUES (
        v_subscription_id,
        v_tenant_id,
        'created',
        lower(p_plan_tier),
        v_price,
        'active',
        auth.uid(),
        format('Provisionamento de loja com plano %s, valor R$ %s, vencimento dia %s.', lower(p_plan_tier), v_price, v_due_day)
    );

    INSERT INTO public.store_coverage (
        tenant_id,
        city_ibge_code,
        priority_level,
        is_authorized,
        created_at
    ) VALUES (
        v_tenant_id,
        v_resolved_ibge,
        1,
        true,
        now()
    ) ON CONFLICT DO NOTHING;

    IF p_owner_email IS NOT NULL AND trim(p_owner_email) <> '' THEN
        SELECT id, email, role INTO v_existing_user
        FROM public.users
        WHERE lower(email) = lower(trim(p_owner_email));

        IF v_existing_user.id IS NOT NULL THEN
            v_user_id := v_existing_user.id;
            
            -- Atualiza public.users preservando o role platform_admin
            UPDATE public.users SET
                tenant_id = COALESCE(public.users.tenant_id, v_tenant_id),
                role = CASE WHEN public.users.role = 'platform_admin' THEN 'platform_admin' ELSE 'store_owner' END,
                is_active = true,
                updated_at = now()
            WHERE id = v_user_id;

            -- Registra associação na tabela store_members
            INSERT INTO public.store_members (
                tenant_id,
                user_id,
                role,
                is_active,
                created_at,
                updated_at
            ) VALUES (
                v_tenant_id,
                v_user_id,
                'store_owner',
                true,
                now(),
                now()
            ) ON CONFLICT (tenant_id, user_id) DO UPDATE SET
                is_active = true,
                updated_at = now();

        ELSE
            v_user_id := gen_random_uuid();
            v_hashed_password := extensions.crypt(COALESCE(NULLIF(p_temp_password, ''), 'PlanejaFacil2026!'), extensions.gen_salt('bf'));

            INSERT INTO auth.users (
                id,
                instance_id,
                aud,
                role,
                email,
                encrypted_password,
                email_confirmed_at,
                confirmation_token,
                recovery_token,
                email_change_token_new,
                email_change,
                raw_app_meta_data,
                raw_user_meta_data,
                is_sso_user,
                created_at,
                updated_at
            ) VALUES (
                v_user_id,
                '00000000-0000-0000-0000-000000000000',
                'authenticated',
                'authenticated',
                lower(trim(p_owner_email)),
                v_hashed_password,
                now(),
                '',
                '',
                '',
                '',
                jsonb_build_object(
                    'provider', 'email',
                    'providers', array['email'],
                    'role', 'store_owner',
                    'store_id', v_tenant_id,
                    'must_change_password', p_must_change_password
                ),
                jsonb_build_object(
                    'name', COALESCE(NULLIF(trim(p_owner_name), ''), NULLIF(trim(p_responsible_name), ''), p_name)
                ),
                false,
                now(),
                now()
            );

            INSERT INTO auth.identities (
                id,
                user_id,
                provider_id,
                identity_data,
                provider,
                last_sign_in_at,
                created_at,
                updated_at
            ) VALUES (
                v_user_id,
                v_user_id,
                lower(trim(p_owner_email)),
                jsonb_build_object('sub', v_user_id, 'email', lower(trim(p_owner_email))),
                'email',
                now(),
                now(),
                now()
            ) ON CONFLICT (provider, provider_id) DO NOTHING;

            INSERT INTO public.users (
                id,
                tenant_id,
                full_name,
                email,
                role,
                must_change_password,
                is_active,
                created_at,
                updated_at
            ) VALUES (
                v_user_id,
                v_tenant_id,
                COALESCE(NULLIF(trim(p_owner_name), ''), NULLIF(trim(p_responsible_name), ''), p_name),
                lower(trim(p_owner_email)),
                'store_owner',
                p_must_change_password,
                true,
                now(),
                now()
            );

            INSERT INTO public.store_members (
                tenant_id,
                user_id,
                role,
                is_active,
                created_at,
                updated_at
            ) VALUES (
                v_tenant_id,
                v_user_id,
                'store_owner',
                true,
                now(),
                now()
            ) ON CONFLICT (tenant_id, user_id) DO NOTHING;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'tenant_id', v_tenant_id,
        'user_id', v_user_id,
        'email', lower(trim(p_owner_email)),
        'must_change_password', p_must_change_password,
        'message', 'Loja parceira, assinatura e acesso do lojista provisionados com sucesso com preservação de credenciais.'
    );
END;
$function$;

