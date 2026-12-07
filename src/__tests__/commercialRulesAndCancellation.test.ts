import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMMISSION_TIERS,
  DEFAULT_INSTALLMENT_TAX_TABLE,
} from '../lib/expenseService';
import {
  calculateAllocationNetValue,
  calculateRequiredSalesForCommission,
  calculateTieredCommission,
  computeMemberCommissionSummary,
  resolveCommissionTier,
} from '../lib/teamService';
import type { CommissionTier } from '../types';

describe('PLANEJAFÁCIL — Regras Comerciais Multi-Tenant (Faixas Líquidas, Taxas 1x-24x e Ranking)', () => {
  it('1. Calcula exatamente o cenário real de venda de R$ 100.000 em 21x com taxa de 15,50% absorvida pela loja', () => {
    const netValue = calculateAllocationNetValue(
      [
        {
          baseAmount: 100000,
          feePercentage: DEFAULT_INSTALLMENT_TAX_TABLE['21'], // 15.5%
          surchargePct: 15.5,
        },
      ],
      false // loja absorve a taxa (parcelamento sem juros ao cliente)
    );

    expect(netValue).toBe(84500);

    const tierResult = calculateTieredCommission(netValue, DEFAULT_COMMISSION_TIERS);
    expect(tierResult.rate).toBe(3.5); // Faixa 80.000 a 89.999,99 -> 3,5%
    expect(tierResult.commission).toBe(2957.5); // 84.500 * 3,5%
    expect(tierResult.nextTier?.rate).toBe(4.0);
    expect(tierResult.remainingToNextTier).toBe(5500); // 90.000 - 84.500
  });

  it('2. Valida todas as 5 faixas escalonadas de comissão sobre o valor líquido', () => {
    expect(resolveCommissionTier(79999.99).rate).toBe(3.0);
    expect(resolveCommissionTier(80000).rate).toBe(3.5);
    expect(resolveCommissionTier(89999.99).rate).toBe(3.5);
    expect(resolveCommissionTier(90000).rate).toBe(4.0);
    expect(resolveCommissionTier(99999.99).rate).toBe(4.0);
    expect(resolveCommissionTier(100000).rate).toBe(5.0);
    expect(resolveCommissionTier(119999.99).rate).toBe(5.0);
    expect(resolveCommissionTier(120000).rate).toBe(5.5);
    expect(resolveCommissionTier(250000).rate).toBe(5.5);
  });

  it('3. Em pagamento misto (Pix + Crediário Próprio / Cheque / Cartão), juros incidem apenas sobre a fatia a prazo e nunca sobre Pix', () => {
    const netWhenAbsorbed = calculateAllocationNetValue(
      [
        { baseAmount: 30000, feePercentage: 0, surchargePct: 0 }, // Pix sem taxa
        { baseAmount: 50000, feePercentage: 10, surchargePct: 10 }, // Crediário Próprio / Cheque 10%
      ],
      false
    );
    expect(netWhenAbsorbed).toBe(75000); // 30.000 + (50.000 - 5.000)

    const netWhenPassedToClient = calculateAllocationNetValue(
      [
        { baseAmount: 30000, feePercentage: 0, surchargePct: 0 },
        { baseAmount: 50000, feePercentage: 10, surchargePct: 10 },
      ],
      true
    );
    expect(netWhenPassedToClient).toBe(80000);
  });

  it('4. Suporta tabela customizada por loja e alternância entre Faixas vs Fixo Individual e Líquido vs Bruto', () => {
    const customTiers: CommissionTier[] = [
      { min: 0, max: 49999.99, rate: 2.0 },
      { min: 50000, max: null, rate: 4.5 },
    ];

    const tieredNet = computeMemberCommissionSummary(
      { closedValue: 100000, closedNetValue: 84500, commissionPct: 6 },
      { commissionMode: 'tiered', commissionBase: 'net', commissionTiers: customTiers }
    );
    expect(tieredNet.baseValue).toBe(84500);
    expect(tieredNet.effectiveRate).toBe(4.5);
    expect(tieredNet.commission).toBe(3802.5);

    const fixedGross = computeMemberCommissionSummary(
      { closedValue: 100000, closedNetValue: 84500, commissionPct: 6 },
      { commissionMode: 'fixed', commissionBase: 'gross', commissionTiers: customTiers }
    );
    expect(fixedGross.baseValue).toBe(100000);
    expect(fixedGross.effectiveRate).toBe(6);
    expect(fixedGross.commission).toBe(6000);
  });

  it('5. Calcula corretamente quanto falta vender no simulador de ganho mensal para gerente e vendedor', () => {
    // Deseja ganhar R$ 5.000 (na faixa 5% = R$ 100.000 líquido) tendo R$ 84.500 líquido
    const needed = calculateRequiredSalesForCommission(5000, 84500, 'tiered', DEFAULT_COMMISSION_TIERS, 3);
    expect(needed).toBe(15500);
  });
});

