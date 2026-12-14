import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  canAccessMerchantTab,
  getDefaultMerchantTab,
  getRolePermissions,
  isMerchantRole,
} from '../lib/permissions';
import { computeStoreManagerCommissionSummary } from '../lib/teamService';
import { calculateSubOrdersTotal, extractOrderEnvironments } from '../lib/purchasingService';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase/migrations');

function readMigration(prefix: string): string {
  const file = fs.readdirSync(MIGRATIONS_DIR).find((f) => f.startsWith(prefix));
  if (!file) {
    throw new Error(`Migration com prefixo ${prefix} não encontrada em ${MIGRATIONS_DIR}`);
  }
  return fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf-8');
}

describe('PLANEJAFÁCIL — Módulo Gerente de Compras, Correções Comerciais & Integridade', () => {
  it('1. Perfil store_purchasing possui acesso dedicado a Compras & Fábrica e ERP em modo consulta', () => {
    expect(isMerchantRole('store_purchasing')).toBe(true);
    expect(getDefaultMerchantTab('store_purchasing')).toBe('compras');

    const perms = getRolePermissions('store_purchasing');
    expect(perms.canViewPurchasing).toBe(true);
    expect(perms.canManagePurchasing).toBe(true);
    expect(perms.canViewErp).toBe(true);
    expect(perms.canViewAllStoreOrders).toBe(true);
    expect(perms.canAdvanceOrderStages).toBe(false);
    expect(perms.canViewCrm).toBe(false);
    expect(perms.canViewFinancialDre).toBe(false);

    expect(canAccessMerchantTab('store_purchasing', 'compras')).toBe(true);
    expect(canAccessMerchantTab('store_purchasing', 'erp')).toBe(true);
    expect(canAccessMerchantTab('store_purchasing', 'agenda')).toBe(false);
    expect(canAccessMerchantTab('store_purchasing', 'leads')).toBe(false);
    expect(canAccessMerchantTab('store_purchasing', 'analytics')).toBe(false);
  });

  it('2. Comissão do Gerente da Loja calcula sobre a soma total dos vendedores e respeita faixas próprias do gerente', () => {
    const sellers = [
      { closedValue: 60000, closedNetValue: 55000 },
      { closedValue: 70000, closedNetValue: 65000 },
    ];

    // Total líquido da loja = 120.000 -> faixa >= 120.000 (5.5% nas faixas padrão)
    const defaultResult = computeStoreManagerCommissionSummary(sellers, 1.5, {
      commissionMode: 'tiered',
      commissionBase: 'net',
    });

    expect(defaultResult.storeClosedGross).toBe(130000);
    expect(defaultResult.storeClosedNet).toBe(120000);
    expect(defaultResult.effectiveRate).toBe(5.5);
    expect(defaultResult.commission).toBeCloseTo(6600, 2);

    // Quando a loja configura faixas específicas do gerente (ex: 1.5% acima de 100k)
    const customResult = computeStoreManagerCommissionSummary(sellers, 1.0, {
      commissionMode: 'tiered',
      commissionBase: 'net',
      managerCommissionTiers: [
        { min: 0, max: 99999.99, rate: 1.0 },
        { min: 100000, max: null, rate: 1.5 },
      ],
    });

    expect(customResult.effectiveRate).toBe(1.5);
    expect(customResult.commission).toBeCloseTo(1800, 2);
  });

  it('3. Implantação na Fábrica fraciona ambientes corretamente e soma múltiplos sub-pedidos de fábrica por ambiente', () => {
    const fromProposal = extractOrderEnvironments({
      environment: 'Cozinha, Dormitório Casal',
      commercialProposal: {
        promobEnvironments: [
          { name: 'Cozinha Gourmet', fileName: 'cozinha.xml', budgetValue: 22000, factoryCost: 9000 },
          { name: 'Suíte Master', fileName: 'suite.xml', budgetValue: 18000, factoryCost: 7500 },
        ],
      } as any,
    });
    expect(fromProposal).toEqual(['Cozinha Gourmet', 'Suíte Master']);

    const fromText = extractOrderEnvironments({
      environment: 'Cozinha, Lavanderia / Closet',
      commercialProposal: undefined,
    });
    expect(fromText).toEqual(['Cozinha', 'Lavanderia', 'Closet']);

    const totalCost = calculateSubOrdersTotal([
      { amount: 8450.55 },
      { amount: 1299.45 },
      { amount: -50 },
    ]);
    expect(totalCost).toBe(9750);
  });

  it('4. Migrations 46-50 preservam RLS multi-tenant, isolam CRM B2C e mantêm Contrato 5 no ERP', () => {
    const m46 = readMigration('20261214000046');
    const m47 = readMigration('20261214000047');
    const m48 = readMigration('20261214000048');
    const m49 = readMigration('20261214000049');
    const m50 = readMigration('20261214000050');

    // RLS e store_purchasing
    expect(m46).toContain('CREATE TABLE IF NOT EXISTS public.factory_purchase_orders');
    expect(m46).toContain('ENABLE ROW LEVEL SECURITY');
    expect(m46).toContain('store_purchasing');
    expect(m50).toContain('CREATE OR REPLACE FUNCTION public.admin_create_store_user');
    expect(m50).toContain("'store_purchasing'");

    // Bloqueio do store_manager para gerenciar ranking
    expect(m47).toContain('CREATE OR REPLACE FUNCTION public.store_toggle_ranking_participant');
    expect(m47).not.toMatch(/store_toggle_ranking_participant[\s\S]*?'store_manager'/);

    // Roteamento B2C admin exclui leads externos e arquivados
    expect(m47).toContain('COALESCE(l.is_external, FALSE) = FALSE');
    expect(m47).toContain('l.owner_tenant_id IS NULL');
    expect(m49).toContain('COALESCE(ld.is_external, false) = false');
    expect(m49).toContain('ld.owner_tenant_id IS NULL');
    expect(m49).toContain('ld.deleted_at IS NULL');

    // Contrato 5: pedidos em formalização não podem ser filtrados
    expect(m48).toContain('o.deleted_at IS NULL');
    expect(m48).not.toMatch(/contract_status\s*=\s*'assinado'\s+OR\s+current_stage\s*<>\s*'formalizacao_contratual'/i);
  });
});
