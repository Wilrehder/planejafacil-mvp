import { describe, expect, it } from 'vitest';
import {
  DEFAULT_B2B_CONTRACT_TEMPLATE,
  buildStoreContractParams,
  generateB2BContractText,
  renderB2BContractTemplate,
  resolveStoreContractEmail,
} from '../lib/contractService';
import { Store } from '../types';

const mockStore: Store = {
  id: '361f4886-5734-4610-86be-33ce52acb40d',
  name: 'Smart House Planejados - Arujá',
  cnpj: '12.345.678/0001-99',
  responsibleName: 'Samara Nepomuceno',
  city: 'Arujá',
  state: 'SP',
  plan: 'Pro',
  regionServed: 'Arujá e Região (SP)',
  status: 'Ativa',
  leadsCount: 0,
  phone: '(11) 99888-7766',
  email: 'loja@planejafacil.com.br',
  contractEmail: 'contrato@smarthousearuja.com.br',
  monthlyRevenue: 219.9,
  billingDueDay: 15,
  hasRetentionClause: true,
  retentionMonths: 12,
  contractVersion: 2,
  contractReissueRequired: true,
};

describe('PLANEJAFÁCIL — Gestão de Contrato B2B (Template Editável, E-mail e Versionamento)', () => {
  it('1. Prioriza contractEmail editado pelo Dono do SaaS sobre o e-mail genérico da loja', () => {
    expect(resolveStoreContractEmail(mockStore)).toBe('contrato@smarthousearuja.com.br');
    expect(
      resolveStoreContractEmail({
        email: 'padrao@loja.com.br',
        contractEmail: '',
      })
    ).toBe('padrao@loja.com.br');
  });

  it('2. Renderiza o modelo padrão sem deixar nenhum placeholder {{...}} pendente e inclui o e-mail da loja', () => {
    const params = buildStoreContractParams(mockStore);
    const rendered = renderB2BContractTemplate(DEFAULT_B2B_CONTRACT_TEMPLATE, params);

    expect(rendered).toContain('SMART HOUSE PLANEJADOS - ARUJÁ');
    expect(rendered).toContain('contrato@smarthousearuja.com.br');
    expect(rendered).toContain('12.345.678/0001-99');
    expect(rendered).toContain('Plano Pro Avançado');
    expect(rendered).toContain('12 meses');
    expect(rendered).not.toMatch(/\{\{[A-Z0-9_]+\}\}/);
  });

  it('3. Suporta texto customizado editado pelo Dono do SaaS com variáveis dinâmicas', () => {
    const customTemplate =
      'ADITIVO B2B ESPECIAL\nLoja: {{NOME_LOJA}}\nE-mail oficial: {{EMAIL_LOJA}}\nMensalidade: {{MENSALIDADE}}\n{{CLAUSULA_FIDELIDADE}}';

    const rendered = generateB2BContractText(
      buildStoreContractParams({ ...mockStore, hasRetentionClause: false }),
      customTemplate
    );

    expect(rendered).toContain('ADITIVO B2B ESPECIAL');
    expect(rendered).toContain('E-mail oficial: contrato@smarthousearuja.com.br');
    expect(rendered).toContain('VIGÊNCIA E RESCISÃO SEM MULTA');
    expect(rendered).not.toContain('{{EMAIL_LOJA}}');
  });
});

