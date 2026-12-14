-- Migration 49: Filtrar apenas leads B2C em get_all_leads_sync (Admin SaaS)
CREATE OR REPLACE FUNCTION public.get_all_leads_sync()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_leads JSONB;
BEGIN
    SELECT COALESCE(jsonb_agg(row_to_json(l)), '[]'::jsonb)
    INTO v_leads
    FROM (
        SELECT
            ld.id::text AS id,
            la.id::text AS "assignmentId",
            ld.name,
            ld.phone,
            COALESCE(ld.whatsapp, ld.phone) AS whatsapp,
            COALESCE(ld.email, '') AS email,
            ld.city_name AS city,
            ld.state_uf AS state,
            ld.cep,
            ld.environment_summary AS environment,
            'MDF Alto Padrão' AS "finishPattern",
            'Dobradiças Soft-Close' AS "hardwareTier",
            ROUND((ld.estimated_max / 1200.0)::numeric, 1) AS "linearMeters",
            ld.estimated_min::numeric AS "estimatedMin",
            ld.estimated_max::numeric AS "estimatedMax",
            COALESCE(t.id::text, '') AS "assignedStoreId",
            COALESCE(t.name, CASE WHEN ld.distribution_status = 'sem_cobertura' THEN 'Fila Sem Cobertura' ELSE 'Aguardando Atribuição' END) AS "assignedStoreName",
            COALESCE(la.status, 'novo') AS status,
            COALESCE(ld.source, 'plataforma') AS source,
            COALESCE(ld.is_external, false) AS "isExternal",
            ld.created_at AS "createdAt"
        FROM public.leads ld
        LEFT JOIN public.lead_assignments la ON la.lead_id = ld.id
        LEFT JOIN public.tenants t ON t.id = la.tenant_id
        WHERE COALESCE(ld.is_external, false) = false
          AND ld.owner_tenant_id IS NULL
          AND ld.deleted_at IS NULL
        ORDER BY ld.created_at DESC
    ) l;

    RETURN jsonb_build_object('success', true, 'leads', v_leads);
END;
$function$;

