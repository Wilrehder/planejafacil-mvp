-- ============================================================================
-- MIGRATION: 20261205000044_custom_contract_clauses_and_store_logo.sql
-- Objetivo:
--   1. Criar bucket público "store-logos" no Supabase Storage para foto/logo
--      da loja parceira no contrato do cliente.
--   2. Permitir cláusulas 100% personalizadas por loja (iniciando em branco
--      para novas lojas, sem forçar fallback das 12 cláusulas pré-moldadas).
--   3. Garantir propagação de logoUrl, cláusulas livres e observações do ERP
--      no snapshot do contrato e na página pública de assinatura do cliente.
-- ============================================================================

-- 1. Bucket público para logos/fotos das lojas parceiras
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'store-logos',
    'store-logos',
    true,
    5242880,
    ARRAY['image/png', 'image/jpeg', 'image/jpg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = true,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];

-- Políticas RLS para storage.objects no bucket store-logos
DROP POLICY IF EXISTS "store_logos_public_read" ON storage.objects;
CREATE POLICY "store_logos_public_read"
ON storage.objects FOR SELECT
USING (bucket_id = 'store-logos');

DROP POLICY IF EXISTS "store_logos_auth_insert" ON storage.objects;
CREATE POLICY "store_logos_auth_insert"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'store-logos');

DROP POLICY IF EXISTS "store_logos_auth_update" ON storage.objects;
CREATE POLICY "store_logos_auth_update"
ON storage.objects FOR UPDATE
TO authenticated
USING (bucket_id = 'store-logos')
WITH CHECK (bucket_id = 'store-logos');

DROP POLICY IF EXISTS "store_logos_auth_delete" ON storage.objects;
CREATE POLICY "store_logos_auth_delete"
ON storage.objects FOR DELETE
TO authenticated
USING (bucket_id = 'store-logos');

-- 2. Atualizar build_order_contract_snapshot para respeitar cláusulas livres e logoUrl
CREATE OR REPLACE FUNCTION public.build_order_contract_snapshot(
    p_order_id uuid,
    p_custom_clauses jsonb DEFAULT NULL::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_order RECORD;
    v_tenant RECORD;
    v_template RECORD;
    v_lead RECORD;
    v_clauses JSONB;
    v_sim_environments JSONB := '[]'::jsonb;
    v_proposal JSONB;
    v_allocations JSONB;
    v_conv_items JSONB;
    v_promob_items JSONB;
    v_promob_val NUMERIC(12,2);
    v_conv_total NUMERIC(12,2);
    v_gross_subtotal NUMERIC(12,2);
    v_discount_pct NUMERIC(8,2);
    v_discount_amount NUMERIC(12,2);
    v_after_discount NUMERIC(12,2);
    v_fee_amount NUMERIC(12,2);
    v_final_total NUMERIC(12,2);
    v_snapshot JSONB;
    v_store_address TEXT;
    v_delivery_days TEXT;
BEGIN
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    -- Se o contrato já foi assinado e já possui snapshot gravado, preserva imutabilidade
    IF v_order.contract_status IN ('assinado', 'assinado_eletronico', 'assinado_externo')
       AND v_order.contract_snapshot IS NOT NULL
       AND jsonb_typeof(v_order.contract_snapshot) = 'object' THEN
        RETURN v_order.contract_snapshot;
    END IF;

    SELECT * INTO v_tenant FROM public.tenants WHERE id = v_order.tenant_id;
    SELECT * INTO v_template FROM public.store_contract_templates WHERE tenant_id = v_order.tenant_id;

    IF v_order.lead_assignment_id IS NOT NULL THEN
        SELECT l.* INTO v_lead
        FROM public.lead_assignments la
        JOIN public.leads l ON l.id = la.lead_id
        WHERE la.id = v_order.lead_assignment_id;

        IF v_lead.simulation_id IS NOT NULL THEN
            SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'id', se.id,
                'typeId', se.environment_type_id,
                'name', se.name,
                'areaM2', se.area_m2,
                'ceilingHeight', se.ceiling_height,
                'wallCount', se.wall_count
            )), '[]'::jsonb)
            INTO v_sim_environments
            FROM public.simulation_environments se
            WHERE se.simulation_id = v_lead.simulation_id;
        END IF;
    END IF;

    -- Cláusulas livres da loja: customizadas do pedido > snapshot anterior > template da loja > lista vazia []
    IF p_custom_clauses IS NOT NULL AND jsonb_typeof(p_custom_clauses) = 'array' THEN
        v_clauses := p_custom_clauses;
    ELSIF v_order.contract_snapshot IS NOT NULL
          AND v_order.contract_snapshot->'clauses' IS NOT NULL
          AND jsonb_typeof(v_order.contract_snapshot->'clauses') = 'array'
          AND jsonb_array_length(v_order.contract_snapshot->'clauses') > 0 THEN
        v_clauses := v_order.contract_snapshot->'clauses';
    ELSIF v_template.clauses IS NOT NULL AND jsonb_typeof(v_template.clauses) = 'array' THEN
        v_clauses := v_template.clauses;
    ELSE
        v_clauses := '[]'::jsonb;
    END IF;

    v_proposal := COALESCE(v_order.commercial_proposal, '{}'::jsonb);
    v_allocations := COALESCE(v_order.payment_allocations, v_proposal->'paymentAllocations', '[]'::jsonb);
    v_conv_items := COALESCE(v_proposal->'conventionalItems', '[]'::jsonb);
    v_promob_items := COALESCE(v_proposal->'promobItems', '[]'::jsonb);

    v_final_total := COALESCE(v_order.contracted_value, v_order.total_value, NULLIF(v_proposal->>'finalOrderTotal', '')::NUMERIC, 0);
    v_promob_val := COALESCE(NULLIF(v_proposal->>'promobValue', '')::NUMERIC, v_final_total);
    v_conv_total := COALESCE(NULLIF(v_proposal->>'conventionalTotal', '')::NUMERIC, 0);
    v_gross_subtotal := COALESCE(NULLIF(v_proposal->>'subtotalGross', '')::NUMERIC, NULLIF(v_proposal->>'subtotal', '')::NUMERIC, (v_promob_val + v_conv_total));
    v_discount_pct := COALESCE(NULLIF(v_proposal->>'discountPct', '')::NUMERIC, NULLIF(v_proposal->>'discountPercentage', '')::NUMERIC, 0);
    v_discount_amount := COALESCE(NULLIF(v_proposal->>'discountAmount', '')::NUMERIC, NULLIF(v_proposal->>'discountValue', '')::NUMERIC, 0);
    v_after_discount := COALESCE(NULLIF(v_proposal->>'subtotalAfterDiscount', '')::NUMERIC, NULLIF(v_proposal->>'priceAfterDiscount', '')::NUMERIC, (v_gross_subtotal - v_discount_amount));
    v_fee_amount := COALESCE(NULLIF(v_proposal->>'paymentFeeAmount', '')::NUMERIC, NULLIF(v_proposal->>'transactionFeeAmount', '')::NUMERIC, GREATEST(0, v_final_total - v_after_discount));

    v_store_address := COALESCE(
        NULLIF(trim(v_template.address), ''),
        NULLIF(trim(v_tenant.address), ''),
        NULLIF(trim(COALESCE(v_tenant.city_name, '') || CASE WHEN v_tenant.state_uf IS NOT NULL THEN ' - ' || v_tenant.state_uf ELSE '' END), ''),
        ''
    );

    v_delivery_days := COALESCE(
        NULLIF(trim(v_order.desired_deadline), ''),
        NULLIF(trim(v_lead.desired_deadline), ''),
        CASE WHEN v_template.default_delivery_days IS NOT NULL THEN v_template.default_delivery_days || ' dias úteis' ELSE '45 dias úteis' END
    );

    v_snapshot := jsonb_build_object(
        'version', COALESCE(v_order.contract_version, 1),
        'issuedAt', COALESCE(v_order.updated_at, v_order.created_at, now()),
        'orderId', v_order.id,
        'orderNumber', v_order.order_number,
        'orderDate', v_order.created_at,
        'contractor', jsonb_build_object(
            'tenantId', v_order.tenant_id,
            'companyName', COALESCE(NULLIF(trim(v_template.company_name), ''), NULLIF(trim(v_tenant.name), ''), 'Loja Parceira'),
            'tradeName', COALESCE(NULLIF(trim(v_template.trade_name), ''), NULLIF(trim(v_tenant.name), ''), 'Loja Parceira'),
            'cnpj', COALESCE(NULLIF(trim(v_template.cnpj), ''), NULLIF(trim(v_tenant.cnpj), ''), ''),
            'address', v_store_address,
            'city', COALESCE(v_tenant.city_name, ''),
            'state', COALESCE(v_tenant.state_uf, ''),
            'phone', COALESCE(NULLIF(trim(v_template.phone), ''), NULLIF(trim(v_tenant.phone), ''), NULLIF(trim(v_tenant.whatsapp), ''), ''),
            'email', COALESCE(NULLIF(trim(v_template.email), ''), NULLIF(trim(v_tenant.email), ''), NULLIF(trim(v_tenant.owner_email), ''), ''),
            'sellerName', COALESCE(NULLIF(trim(v_order.seller_name), ''), NULLIF(trim(v_tenant.responsible_name), ''), 'Consultor Comercial'),
            'logoUrl', COALESCE(NULLIF(trim(v_template.logo_url), ''), '')
        ),
        'customer', jsonb_build_object(
            'name', COALESCE(NULLIF(trim(v_order.client_name), ''), v_lead.name, ''),
            'cpf', COALESCE(NULLIF(trim(v_order.client_cpf), ''), v_lead.cpf, ''),
            'rg', COALESCE(NULLIF(trim(v_order.client_rg), ''), v_lead.rg, ''),
            'phone', COALESCE(NULLIF(trim(v_order.client_phone), ''), NULLIF(trim(v_lead.whatsapp), ''), NULLIF(trim(v_lead.phone), ''), ''),
            'email', COALESCE(NULLIF(trim(v_order.client_email), ''), NULLIF(trim(v_lead.email), ''), ''),
            'cep', COALESCE(NULLIF(trim(v_order.client_cep), ''), NULLIF(trim(v_lead.cep), ''), ''),
            'city', COALESCE(NULLIF(trim(v_order.client_city), ''), NULLIF(trim(v_lead.city_name), ''), ''),
            'state', COALESCE(NULLIF(trim(v_order.client_state), ''), NULLIF(trim(v_lead.state_uf), ''), ''),
            'billingAddress', COALESCE(NULLIF(trim(v_order.billing_address), ''), NULLIF(trim(v_lead.billing_address), ''), NULLIF(trim(v_order.delivery_address), ''), ''),
            'installationAddress', COALESCE(NULLIF(trim(v_order.installation_address), ''), NULLIF(trim(v_lead.installation_address), ''), NULLIF(trim(v_order.billing_address), ''), NULLIF(trim(v_order.delivery_address), ''), '')
        ),
        'products', jsonb_build_object(
            'environmentSummary', COALESCE(NULLIF(trim(v_order.environment_description), ''), NULLIF(trim(v_lead.environment_summary), ''), 'Ambiente Planejado'),
            'promobProjectName', COALESCE(NULLIF(trim(v_proposal->>'promobProjectName'), ''), NULLIF(trim(v_order.environment_description), ''), 'Projeto Planejado Sob Medida'),
            'promobFileName', COALESCE(v_proposal->>'promobFileName', ''),
            'promobValue', v_promob_val,
            'promobItems', v_promob_items,
            'simulationEnvironments', v_sim_environments,
            'conventionalItems', v_conv_items,
            'conventionalTotal', v_conv_total
        ),
        'financials', jsonb_build_object(
            'subtotalGross', v_gross_subtotal,
            'discountPct', v_discount_pct,
            'discountAmount', v_discount_amount,
            'subtotalAfterDiscount', v_after_discount,
            'paymentFeeAmount', v_fee_amount,
            'paymentFeePct', COALESCE(NULLIF(v_proposal->>'paymentFeePct', '')::NUMERIC, 0),
            'finalContractedValue', v_final_total,
            'paymentMethodLabel', COALESCE(v_proposal->>'paymentMethodLabel', 'Condições Acordadas'),
            'paymentAllocations', v_allocations
        ),
        'delivery', jsonb_build_object(
            'deliveryDays', v_delivery_days,
            'deliveryReference', 'Contados em dias úteis a partir da realização da Medição Fina e assinatura do Projeto Executivo Final pelo(a) CONTRATANTE.',
            'targetDeliveryDate', v_order.target_delivery_date,
            'installationAddress', COALESCE(NULLIF(trim(v_order.installation_address), ''), NULLIF(trim(v_lead.installation_address), ''), NULLIF(trim(v_order.billing_address), ''), ''),
            'observations', COALESCE(NULLIF(trim(v_order.order_notes), ''), NULLIF(trim(v_proposal->>'observations'), ''), NULLIF(trim(v_proposal->>'notes'), ''), '')
        ),
        'clauses', v_clauses
    );

    UPDATE public.orders
    SET contract_snapshot = v_snapshot,
        contract_version = COALESCE(contract_version, 1)
    WHERE id = p_order_id;

    RETURN v_snapshot;
END;
$function$;

-- 3. Atualizar get_contract_for_signing para respeitar cláusulas livres e logoUrl
CREATE OR REPLACE FUNCTION public.get_contract_for_signing(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_order RECORD;
    v_tenant RECORD;
    v_template RECORD;
    v_lead RECORD;
    v_snapshot JSONB;
    v_clauses JSONB;
    v_lead_id_str TEXT;
    v_asgn_id UUID;
    v_store_address TEXT;
    v_order_json JSONB;
BEGIN
    IF p_token IS NULL OR trim(p_token) = '' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Token de contrato não fornecido.');
    END IF;

    SELECT * INTO v_order
    FROM orders
    WHERE contract_token = p_token;

    -- Fallback de resiliência se o token veio com prefixo de lead (ctk_ord_<lead_id>)
    IF NOT FOUND AND (p_token LIKE 'ctk_ord_%' OR p_token LIKE 'ctk_%') THEN
        v_lead_id_str := replace(p_token, 'ctk_ord_', '');
        v_lead_id_str := replace(v_lead_id_str, 'ctk_', '');

        IF v_lead_id_str ~ '^[0-9a-fA-F-]{36}$' THEN
            SELECT id INTO v_asgn_id FROM lead_assignments WHERE lead_id = v_lead_id_str::UUID LIMIT 1;
            IF v_asgn_id IS NOT NULL THEN
                SELECT * INTO v_order FROM orders WHERE lead_assignment_id = v_asgn_id LIMIT 1;
                IF NOT FOUND THEN
                    PERFORM public.convert_lead_to_order(v_asgn_id);
                    SELECT * INTO v_order FROM orders WHERE lead_assignment_id = v_asgn_id LIMIT 1;
                END IF;
            END IF;
        END IF;
    END IF;

    IF v_order.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Contrato não encontrado ou link expirado.');
    END IF;

    IF v_order.lead_assignment_id IS NOT NULL THEN
        SELECT l.* INTO v_lead
        FROM lead_assignments la
        JOIN leads l ON l.id = la.lead_id
        WHERE la.id = v_order.lead_assignment_id;
    END IF;

    SELECT * INTO v_tenant FROM tenants WHERE id = v_order.tenant_id;
    SELECT * INTO v_template FROM store_contract_templates WHERE tenant_id = v_order.tenant_id;

    -- Construir ou recuperar snapshot oficial
    v_snapshot := public.build_order_contract_snapshot(v_order.id);

    -- Recarregar order após build_order_contract_snapshot
    SELECT * INTO v_order FROM orders WHERE id = v_order.id;

    v_clauses := COALESCE(
        CASE WHEN v_snapshot->'clauses' IS NOT NULL AND jsonb_typeof(v_snapshot->'clauses') = 'array' THEN v_snapshot->'clauses' ELSE NULL END,
        CASE WHEN v_template.clauses IS NOT NULL AND jsonb_typeof(v_template.clauses) = 'array' THEN v_template.clauses ELSE NULL END,
        '[]'::jsonb
    );

    v_store_address := COALESCE(
        NULLIF(trim(v_template.address), ''),
        NULLIF(trim(v_tenant.address), ''),
        NULLIF(trim(COALESCE(v_tenant.city_name, '') || CASE WHEN v_tenant.state_uf IS NOT NULL THEN ' - ' || v_tenant.state_uf ELSE '' END), ''),
        ''
    );

    v_order_json := jsonb_build_object(
        'id', v_order.id,
        'orderNumber', v_order.order_number,
        'order_number', v_order.order_number,
        'createdAt', v_order.created_at,
        'created_at', v_order.created_at,
        'clientName', COALESCE(NULLIF(trim(v_order.client_name), ''), v_lead.name),
        'client_name', COALESCE(NULLIF(trim(v_order.client_name), ''), v_lead.name),
        'clientCpf', COALESCE(NULLIF(trim(v_order.client_cpf), ''), v_lead.cpf),
        'client_cpf', COALESCE(NULLIF(trim(v_order.client_cpf), ''), v_lead.cpf),
        'clientRg', COALESCE(NULLIF(trim(v_order.client_rg), ''), v_lead.rg),
        'client_rg', COALESCE(NULLIF(trim(v_order.client_rg), ''), v_lead.rg),
        'phone', COALESCE(NULLIF(trim(v_order.client_phone), ''), v_lead.whatsapp, v_lead.phone),
        'client_phone', COALESCE(NULLIF(trim(v_order.client_phone), ''), v_lead.whatsapp, v_lead.phone),
        'clientEmail', COALESCE(NULLIF(trim(v_order.client_email), ''), v_lead.email),
        'client_email', COALESCE(NULLIF(trim(v_order.client_email), ''), v_lead.email),
        'clientCep', COALESCE(NULLIF(trim(v_order.client_cep), ''), v_lead.cep),
        'client_cep', COALESCE(NULLIF(trim(v_order.client_cep), ''), v_lead.cep),
        'clientCity', COALESCE(NULLIF(trim(v_order.client_city), ''), v_lead.city_name),
        'client_city', COALESCE(NULLIF(trim(v_order.client_city), ''), v_lead.city_name),
        'clientState', COALESCE(NULLIF(trim(v_order.client_state), ''), v_lead.state_uf),
        'client_state', COALESCE(NULLIF(trim(v_order.client_state), ''), v_lead.state_uf),
        'sellerName', COALESCE(NULLIF(trim(v_order.seller_name), ''), v_tenant.responsible_name, 'Consultor Comercial'),
        'seller_name', COALESCE(NULLIF(trim(v_order.seller_name), ''), v_tenant.responsible_name, 'Consultor Comercial'),
        'billingAddress', COALESCE(NULLIF(trim(v_order.billing_address), ''), v_lead.billing_address),
        'billing_address', COALESCE(NULLIF(trim(v_order.billing_address), ''), v_lead.billing_address),
        'installationAddress', COALESCE(NULLIF(trim(v_order.installation_address), ''), v_lead.installation_address, v_order.billing_address, v_lead.billing_address),
        'installation_address', COALESCE(NULLIF(trim(v_order.installation_address), ''), v_lead.installation_address, v_order.billing_address, v_lead.billing_address),
        'delivery_address', v_order.delivery_address
    ) || jsonb_build_object(
        'environment', v_order.environment_description,
        'environment_description', v_order.environment_description,
        'totalValue', v_order.total_value,
        'total_value', v_order.total_value,
        'contractedValue', COALESCE(v_order.contracted_value, v_order.total_value),
        'contracted_value', COALESCE(v_order.contracted_value, v_order.total_value),
        'target_delivery_date', v_order.target_delivery_date,
        'desiredDeadline', COALESCE(NULLIF(trim(v_order.desired_deadline), ''), v_lead.desired_deadline),
        'desired_deadline', COALESCE(NULLIF(trim(v_order.desired_deadline), ''), v_lead.desired_deadline),
        'current_stage', v_order.current_stage,
        'contract_status', v_order.contract_status,
        'contract_version', COALESCE(v_order.contract_version, 1),
        'contract_signed_at', v_order.contract_signed_at,
        'contract_signed_by_name', v_order.contract_signed_by_name,
        'contract_signed_by_cpf', v_order.contract_signed_by_cpf,
        'contract_signature_ip', v_order.contract_signature_ip,
        'contract_signature_image', v_order.contract_signature_image,
        'paymentAllocations', v_order.payment_allocations,
        'payment_allocations', v_order.payment_allocations,
        'commercialProposal', v_order.commercial_proposal,
        'commercial_proposal', v_order.commercial_proposal,
        'orderNotes', v_order.order_notes,
        'order_notes', v_order.order_notes,
        'contractSnapshot', v_snapshot,
        'contract_snapshot', v_snapshot
    );

    RETURN jsonb_build_object(
        'success', true,
        'order', v_order_json,
        'template', jsonb_build_object(
            'tenantId', v_order.tenant_id,
            'companyName', COALESCE(NULLIF(trim(v_template.company_name), ''), NULLIF(trim(v_tenant.name), ''), 'Loja Parceira'),
            'tradeName', COALESCE(NULLIF(trim(v_template.trade_name), ''), NULLIF(trim(v_tenant.name), ''), 'Loja Parceira'),
            'cnpj', COALESCE(NULLIF(trim(v_template.cnpj), ''), NULLIF(trim(v_tenant.cnpj), ''), ''),
            'address', v_store_address,
            'city', COALESCE(v_tenant.city_name, ''),
            'state', COALESCE(v_tenant.state_uf, ''),
            'phone', COALESCE(NULLIF(trim(v_template.phone), ''), NULLIF(trim(v_tenant.phone), ''), NULLIF(trim(v_tenant.whatsapp), ''), ''),
            'email', COALESCE(NULLIF(trim(v_template.email), ''), NULLIF(trim(v_tenant.email), ''), NULLIF(trim(v_tenant.owner_email), ''), ''),
            'sellerName', COALESCE(NULLIF(trim(v_order.seller_name), ''), NULLIF(trim(v_tenant.responsible_name), ''), 'Consultor Comercial'),
            'logoUrl', COALESCE(NULLIF(trim(v_template.logo_url), ''), ''),
            'defaultDeliveryDays', COALESCE(v_template.default_delivery_days, 45),
            'clauses', v_clauses,
            'generalConditions', COALESCE(v_template.general_conditions, '')
        ),
        'snapshot', v_snapshot,
        'alreadySigned', (v_order.contract_status IN ('assinado', 'assinado_eletronico', 'assinado_externo')),
        'signedInfo', CASE
            WHEN v_order.contract_status IN ('assinado', 'assinado_eletronico', 'assinado_externo') THEN
                jsonb_build_object(
                    'signedAt', v_order.contract_signed_at,
                    'signedByName', v_order.contract_signed_by_name,
                    'signedByCpf', v_order.contract_signed_by_cpf,
                    'signatureIp', v_order.contract_signature_ip,
                    'signatureImage', v_order.contract_signature_image,
                    'contractVersion', COALESCE(v_order.contract_version, 1)
                )
            ELSE NULL
        END
    );
END;
$function$;

-- 4. Atualizar save_order_contract_version para preservar cláusulas livres e logoUrl
CREATE OR REPLACE FUNCTION public.save_order_contract_version(
    p_order_id uuid,
    p_clauses jsonb DEFAULT NULL::jsonb,
    p_store_data jsonb DEFAULT NULL::jsonb,
    p_order_notes text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_order RECORD;
    v_new_version INTEGER;
    v_snapshot JSONB;
BEGIN
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Pedido não encontrado.');
    END IF;

    IF v_order.contract_status IN ('assinado', 'assinado_eletronico', 'assinado_externo') THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Este contrato já foi assinado e encontra-se bloqueado contra alterações retroativas.'
        );
    END IF;

    IF p_store_data IS NOT NULL AND jsonb_typeof(p_store_data) = 'object' THEN
        INSERT INTO public.store_contract_templates (
            tenant_id,
            company_name,
            trade_name,
            cnpj,
            address,
            phone,
            email,
            logo_url,
            default_delivery_days,
            clauses,
            updated_at
        ) VALUES (
            v_order.tenant_id,
            COALESCE(p_store_data->>'companyName', ''),
            COALESCE(p_store_data->>'tradeName', p_store_data->>'companyName', ''),
            COALESCE(p_store_data->>'cnpj', ''),
            COALESCE(p_store_data->>'address', ''),
            COALESCE(p_store_data->>'phone', ''),
            COALESCE(p_store_data->>'email', ''),
            COALESCE(p_store_data->>'logoUrl', ''),
            COALESCE((p_store_data->>'defaultDeliveryDays')::INTEGER, 45),
            COALESCE(p_clauses, '[]'::jsonb),
            now()
        )
        ON CONFLICT (tenant_id) DO UPDATE
        SET company_name = COALESCE(NULLIF(trim(EXCLUDED.company_name), ''), store_contract_templates.company_name),
            trade_name = COALESCE(NULLIF(trim(EXCLUDED.trade_name), ''), store_contract_templates.trade_name),
            cnpj = COALESCE(NULLIF(trim(EXCLUDED.cnpj), ''), store_contract_templates.cnpj),
            address = COALESCE(NULLIF(trim(EXCLUDED.address), ''), store_contract_templates.address),
            phone = COALESCE(NULLIF(trim(EXCLUDED.phone), ''), store_contract_templates.phone),
            email = COALESCE(NULLIF(trim(EXCLUDED.email), ''), store_contract_templates.email),
            logo_url = CASE WHEN p_store_data ? 'logoUrl' THEN COALESCE(p_store_data->>'logoUrl', '') ELSE store_contract_templates.logo_url END,
            default_delivery_days = COALESCE(EXCLUDED.default_delivery_days, store_contract_templates.default_delivery_days),
            clauses = COALESCE(p_clauses, store_contract_templates.clauses),
            updated_at = now();
    ELSIF p_clauses IS NOT NULL AND jsonb_typeof(p_clauses) = 'array' THEN
        UPDATE public.store_contract_templates
        SET clauses = p_clauses,
            updated_at = now()
        WHERE tenant_id = v_order.tenant_id;
    END IF;

    v_new_version := COALESCE(v_order.contract_version, 1) + 1;

    UPDATE public.orders
    SET contract_version = v_new_version,
        order_notes = COALESCE(p_order_notes, order_notes),
        updated_at = now()
    WHERE id = p_order_id;

    v_snapshot := public.build_order_contract_snapshot(p_order_id, p_clauses);

    RETURN jsonb_build_object(
        'success', true,
        'order_id', p_order_id,
        'contract_version', v_new_version,
        'contract_snapshot', v_snapshot
    );
END;
$function$;
