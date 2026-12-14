import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  STORE_ROLES,
  STORE_ROLE_META,
  getRolePermissions,
  canAccessMerchantTab,
  getDefaultMerchantTab,
  isMerchantRole,
} from '../lib/permissions';
import { STORE_ROLE_LABELS } from '../lib/teamService';
import { getAuthorizedDepartmentsForRole } from '../components/merchant/MerchantSidebar';

describe('PLANEJAFÁCIL — Matriz dos 8 Perfis, Navegação Departamental & Governança', () => {
  it('1. Deve definir exatamente os 8 perfis da loja parceira e mapeá-los como perfis de lojista', () => {
    expect(STORE_ROLES).toEqual([
      'store_owner',
      'store_manager',
      'store_operator',
      'store_after_sales',
      'store_hr',
      'store_projects',
      'store_purchasing',
      'store_assembler',
    ]);

    for (const r of STORE_ROLES) {
      expect(isMerchantRole(r)).toBe(true);
      expect(STORE_ROLE_META[r]).toBeDefined();
      expect(STORE_ROLE_LABELS[r]).toBeTruthy();
    }
    expect(isMerchantRole('consumer')).toBe(false);
    expect(isMerchantRole('platform_admin')).toBe(false);
  });

  it('2. Dono da Loja (store_owner) tem acesso irrestrito a todos os módulos e configurações', () => {
    const p = getRolePermissions('store_owner');
    expect(p.canViewCrm).toBe(true);
    expect(p.canManageLeadQueue).toBe(true);
    expect(p.canViewAllStoreOrders).toBe(true);
    expect(p.canManageTechnicalAssistance).toBe(true);
    expect(p.canManageTeam).toBe(true);
    expect(p.canManageOwners).toBe(true);
    expect(p.canViewFinancialDre).toBe(true);
    expect(p.canEditCommercialSettings).toBe(true);
    expect(p.canViewB2BBilling).toBe(true);
    expect(p.canViewPayablesInAgenda).toBe(true);
    expect(getDefaultMerchantTab('store_owner')).toBe('dashboard');
  });

  it('3. Gerente (store_manager) acessa CRM, Fila da Vez e ERP, mas NÃO acessa RH, Taxas/Contrato nem Financeiro/DRE', () => {
    const p = getRolePermissions('store_manager');
    expect(p.canViewCrm).toBe(true);
    expect(p.canManageLeadQueue).toBe(true);
    expect(p.canViewAllStoreOrders).toBe(true);
    expect(p.canViewCommissionsPanel).toBe(true);

    // Bloqueios obrigatórios
    expect(p.canViewTeam).toBe(false);
    expect(p.canManageTeam).toBe(false);
    expect(p.canViewCommercialSettings).toBe(false);
    expect(p.canEditCommercialSettings).toBe(false);
    expect(p.canViewFinancialDre).toBe(false);
    expect(p.canViewPayablesInAgenda).toBe(false);
    expect(p.canViewB2BBilling).toBe(false);

    expect(canAccessMerchantTab('store_manager', 'fila')).toBe(true);
    expect(canAccessMerchantTab('store_manager', 'equipe')).toBe(false);
    expect(canAccessMerchantTab('store_manager', 'settings')).toBe(false);
    expect(canAccessMerchantTab('store_manager', 'analytics')).toBe(false);
  });

  it('4. Vendedor (store_operator) vê apenas seus próprios pedidos no ERP e não acessa RH, Fila nem Taxas/DRE', () => {
    const p = getRolePermissions('store_operator');
    expect(p.canViewCrm).toBe(true);
    expect(p.canViewErp).toBe(true);
    expect(p.canViewAllStoreOrders).toBe(false);
    expect(p.canViewCommissionsPanel).toBe(true);
    expect(p.canManageLeadQueue).toBe(false);
    expect(p.canViewTeam).toBe(false);
    expect(p.canViewCommercialSettings).toBe(false);
    expect(p.canViewFinancialDre).toBe(false);
    expect(canAccessMerchantTab('store_operator', 'settings')).toBe(false);
  });

  it('5. Gerente de Pós-Venda (store_after_sales) NÃO acessa CRM/Vendas, mas acessa ERP, Agenda e Assistência Técnica', () => {
    const p = getRolePermissions('store_after_sales');
    expect(p.canViewCrm).toBe(false);
    expect(p.canCreateOrEditLeads).toBe(false);
    expect(p.canViewErp).toBe(true);
    expect(p.canViewAllStoreOrders).toBe(true);
    expect(p.canViewAgenda).toBe(true);
    expect(p.canManageTechnicalAssistance).toBe(true);
    expect(p.canViewFinancialDre).toBe(false);
    expect(p.canViewTeam).toBe(false);

    expect(getDefaultMerchantTab('store_after_sales')).toBe('erp');
    expect(canAccessMerchantTab('store_after_sales', 'dashboard')).toBe(false);
    expect(canAccessMerchantTab('store_after_sales', 'assistencia')).toBe(true);
  });

  it('6. Gerente de RH (store_hr) acessa apenas Funcionários/RH e Comissões/Fechamento (sem DRE, Contas, CRM ou ERP)', () => {
    const p = getRolePermissions('store_hr');
    expect(p.canViewTeam).toBe(true);
    expect(p.canManageTeam).toBe(true);
    expect(p.canManageOwners).toBe(false);
    expect(p.canViewCommissionsPanel).toBe(true);

    // Bloqueios obrigatórios
    expect(p.canViewCrm).toBe(false);
    expect(p.canViewErp).toBe(false);
    expect(p.canViewFinancialDre).toBe(false);
    expect(p.canViewPayablesInAgenda).toBe(false);
    expect(p.canViewB2BBilling).toBe(false);
    expect(p.canViewCommercialSettings).toBe(false);

    expect(getDefaultMerchantTab('store_hr')).toBe('equipe');
    expect(canAccessMerchantTab('store_hr', 'equipe')).toBe(true);
    expect(canAccessMerchantTab('store_hr', 'comissoes')).toBe(true);
    expect(canAccessMerchantTab('store_hr', 'analytics')).toBe(false);
  });

  it('7. Gerente de Projetos / Liberador (store_projects) NÃO gera vendas, acessa ERP e pode anexar Projeto Executivo', () => {
    const p = getRolePermissions('store_projects');
    expect(p.canViewCrm).toBe(false);
    expect(p.canViewErp).toBe(true);
    expect(p.canViewAllStoreOrders).toBe(true);
    expect(p.canUploadExecutiveProject).toBe(true);
    expect(p.canViewTeam).toBe(false);
    expect(p.canViewFinancialDre).toBe(false);
    expect(getDefaultMerchantTab('store_projects')).toBe('erp');
  });

  it('8. Montador (store_assembler) abre em modo mobile dedicado com acesso de consulta/download aos pedidos da loja', () => {
    const p = getRolePermissions('store_assembler');
    expect(p.isMobileAssemblerOnly).toBe(true);
    expect(p.canViewErp).toBe(true);
    expect(p.canViewAllStoreOrders).toBe(true);
    expect(p.canViewCrm).toBe(false);
  });

  it('9. Navegação departamental preserva os nomes exatos "CRM" e "ERP" e remove "Meta Omni-Channel"', () => {
    const ownerDepts = getAuthorizedDepartmentsForRole('store_owner', true);
    const allLabels = ownerDepts.flatMap((d) => d.items.map((i) => i.label));
    expect(allLabels).toContain('CRM');
    expect(allLabels).toContain('ERP');
    expect(allLabels.some((l) => l.toLowerCase().includes('meta omni'))).toBe(false);

    const hrDepts = getAuthorizedDepartmentsForRole('store_hr', true);
    const hrLabels = hrDepts.flatMap((d) => d.items.map((i) => i.label));
    expect(hrLabels).toEqual(['Funcionários & RH', 'Comissões & Fechamento']);
  });

  it('10. RPCs existentes respondem sem erro de ambiguidade PGRST203 no PostgREST', async () => {
    const { supabase } = await import('../lib/supabase');
    const [teamRes, calRes, erpRes] = await Promise.all([
      supabase.rpc('store_list_team_members', { p_tenant_id: '202bb2d5-00d4-426b-a72a-aacfe776977a' }),
      supabase.rpc('get_store_calendar_feed', { p_tenant_id: '202bb2d5-00d4-426b-a72a-aacfe776977a', p_month: '2026-12' }),
      supabase.rpc('get_store_orders', { p_tenant_id: '202bb2d5-00d4-426b-a72a-aacfe776977a' }),
    ]);
    expect(teamRes.error?.code).not.toBe('PGRST203');
    expect(calRes.error?.code).not.toBe('PGRST203');
    expect(erpRes.error?.code).not.toBe('PGRST203');
  });

  it('11. Migration 41 garante blindagem multi-tenant em get_store_leads, get_erp_metrics, RLS das 4 tabelas e remoção de overloads', () => {
    const migPath = path.resolve(
      process.cwd(),
      'supabase/migrations/20261202000041_security_rls_overload_cleanup_and_user_scoping.sql'
    );
    const sql = fs.readFileSync(migPath, 'utf-8');

    // Bloqueio anônimo e cross-tenant em get_store_leads
    expect(sql).toContain("'UNAUTHORIZED'");
    expect(sql).toContain("'FORBIDDEN'");
    expect(sql).toContain('NOT (v_target_uuid = ANY(v_allowed_tenant_ids))');

    // Alinhamento de get_erp_metrics ao filtro de vendedor (mantendo Contrato 5)
    expect(sql).toContain("COALESCE(v_caller_role, 'store_owner') <> 'store_operator'");
    expect(sql).toContain("o.current_stage <> 'concluido'");

    // Remoção de RLS aberto nas 4 tabelas financeiras/comerciais da loja
    expect(sql).toContain('CREATE POLICY "store_expenses_tenant_isolation"');
    expect(sql).toContain('CREATE POLICY "store_commercial_settings_tenant_isolation"');
    expect(sql).toContain('CREATE POLICY "store_conventional_furniture_tenant_isolation"');
    expect(sql).toContain('CREATE POLICY "store_financial_partners_tenant_isolation"');

    // Remoção dos 4 overloads duplicados
    expect(sql).toContain('DROP FUNCTION IF EXISTS public.admin_save_store_and_subscription');
    expect(sql).toContain('DROP FUNCTION IF EXISTS public.admin_update_saas_plans');
    expect(sql).toContain('DROP FUNCTION IF EXISTS public.provision_store_and_user_v2');
    expect(sql).toContain('DROP FUNCTION IF EXISTS public.update_lead_registration_data');
  });
});

