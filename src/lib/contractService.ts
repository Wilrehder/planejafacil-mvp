import { supabase } from './supabase';
import { B2BContractTemplate, Store, StoreB2BContractRecord } from '../types';

export interface GenerateContractParams {
  storeName: string;
  cnpj?: string;
  responsibleName?: string;
  email?: string;
  phone?: string;
  city?: string;
  state?: string;
  plan: 'Basic' | 'Pro' | string;
  monthlyPrice: number;
  leadPrice: number;
  billingDueDay: number;
  hasRetentionClause: boolean;
  retentionMonths: number;
  extraUserPrice?: number;
}

export const B2B_CONTRACT_VARIABLES: { token: string; label: string }[] = [
  { token: '{{NOME_LOJA}}', label: 'Nome da Loja' },
  { token: '{{CNPJ}}', label: 'CNPJ' },
  { token: '{{RESPONSAVEL}}', label: 'Responsável Legal' },
  { token: '{{EMAIL_LOJA}}', label: 'E-mail da Loja' },
  { token: '{{TELEFONE}}', label: 'Telefone / WhatsApp' },
  { token: '{{CIDADE_UF}}', label: 'Cidade - UF' },
  { token: '{{PLANO}}', label: 'Nome do Plano' },
  { token: '{{MENSALIDADE}}', label: 'Valor Mensalidade' },
  { token: '{{PRECO_LEAD}}', label: 'Preço por Lead' },
  { token: '{{DIA_VENCIMENTO}}', label: 'Dia de Vencimento' },
  { token: '{{USUARIOS_INCLUSOS}}', label: 'Usuários Inclusos' },
  { token: '{{PRECO_USUARIO_EXTRA}}', label: 'Usuário Extra' },
  { token: '{{CLAUSULA_FIDELIDADE}}', label: 'Cláusula Fidelidade' },
];

export const DEFAULT_B2B_CONTRACT_TEMPLATE = `CONTRATO DE LICENCIAMENTO DE PLATAFORMA SAAS E DISTRIBUIÇÃO DE LEADS B2B

CONTRATADA: PLANEJAFÁCIL TECNOLOGIA LTDA, plataforma de intermediação comercial, CRM e gestão de produção para marcenarias e lojas de móveis planejados.
CONTRATANTE / LOJA PARCEIRA: {{NOME_LOJA}}
CNPJ: {{CNPJ}} | Responsável: {{RESPONSAVEL}}
Cidade/UF: {{CIDADE_UF}} | E-mail Oficial: {{EMAIL_LOJA}} | Tel: {{TELEFONE}}

1. OBJETO
1.1. O presente instrumento tem por objeto o licenciamento de uso não exclusivo do software PlanejaFácil, compreendendo o ecossistema de captação de clientes finais, simulador de orçamentos em 3D/parâmetros, distribuição inteligente de leads qualificados por geolocalização e sistema ERP de acompanhamento de pedidos e montagens.

2. PLANO E VALORES CONTRATADOS
2.1. Plano Escolhido: {{PLANO}}.
2.2. Valor da Mensalidade Fixa: {{MENSALIDADE}} (cobrada mensalmente para manutenção do acesso, servidores e ferramentas de gestão).
2.3. Custo por Lead Distribuído: {{PRECO_LEAD}} por oportunidade entregue exclusivamente à LOJA PARCEIRA na sua respectiva região de cobertura.
2.4. Vencimento: Todo dia {{DIA_VENCIMENTO}} do mês subsequente via Pix Cobrança ou Boleto Bancário oficial.
2.5. Acessos Simultâneos: O plano contratado dá direito a {{USUARIOS_INCLUSOS}} usuário(s) ativo(s). A criação de acessos adicionais (vendedores ou montadores extras) terá acréscimo de {{PRECO_USUARIO_EXTRA}}/mês por usuário extra na fatura mensal.

3. OBRIGAÇÕES DAS PARTES
3.1. DA CONTRATADA: Manter a plataforma disponível 24/7 com uptime mínimo de 99%, fornecer suporte técnico ao lojista e encaminhar leads de clientes finais com dados verificados de contato e projeto.
3.2. DA CONTRATANTE: Realizar o atendimento ágil dos leads recebidos, atualizar o status das negociações no CRM/ERP e efetuar o pagamento das faturas na data aprazada.
3.3. O inadimplemento superior a 5 (cinco) dias após o vencimento autoriza a suspensão temporária do encaminhamento de novos leads até a regularização.

{{CLAUSULA_FIDELIDADE}}

5. DISPOSIÇÕES GERAIS E ASSINATURA ELETRÔNICA
5.1. As partes reconhecem a plena validade jurídica da assinatura eletrônica deste instrumento nos termos da Lei Federal nº 14.063/2020 e da Medida Provisória nº 2.200-2/2001, com autenticação por login, carimbo de data/hora (timestamp) e endereço de IP do signatário.
5.2. Fica eleito o Foro da Comarca de domicílio da CONTRATADA para dirimir quaisquer dúvidas oriundas deste contrato.`;

export function resolveStoreContractEmail(store: Pick<Store, 'contractEmail' | 'email'>): string {
  const custom = (store.contractEmail || '').trim();
  if (custom) return custom;
  return (store.email || '').trim();
}

export function buildStoreContractParams(
  store: Store,
  overrides?: Partial<GenerateContractParams>
): GenerateContractParams {
  return {
    storeName: store.name,
    cnpj: store.cnpj,
    responsibleName: store.responsibleName,
    email: resolveStoreContractEmail(store),
    phone: store.phone,
    city: store.city,
    state: store.state,
    plan: store.plan,
    monthlyPrice: Number(store.monthlyRevenue || (store.plan === 'Pro' ? 219.9 : 119.9)),
    leadPrice: 50.0,
    billingDueDay: store.billingDueDay || 10,
    hasRetentionClause: !!store.hasRetentionClause,
    retentionMonths: store.retentionMonths || 6,
    extraUserPrice: 39.9,
    ...overrides,
  };
}

export function renderB2BContractTemplate(
  templateText: string,
  params: GenerateContractParams
): string {
  const planName = params.plan === 'Pro' ? 'Plano Pro Avançado' : 'Plano Básico Essencial';
  const formattedMonthly = Number(params.monthlyPrice || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
  const formattedLeadPrice = Number(params.leadPrice || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
  const formattedExtraUser = Number(params.extraUserPrice || 39.9).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
  const maxPlanUsers = params.plan === 'Pro' ? 3 : 1;

  const retentionSection = params.hasRetentionClause
    ? `4. CLÁUSULA DE PERMANÊNCIA MÍNIMA (FIDELIDADE)
4.1. Este contrato possui prazo de permanência mínima de ${params.retentionMonths || 6} meses a contar da data de adesão.
4.2. Em caso de cancelamento imotivado antecipado antes do término do período de permanência, será aplicada multa rescisória compensatória equivalente a 30% (trinta por cento) do somatório das mensalidades restantes até o término do período contratado.`
    : `4. VIGÊNCIA E RESCISÃO SEM MULTA
4.1. Este contrato vige por prazo indeterminado, sem fidelidade mínima ou carência obrigatória.
4.2. A LOJA PARCEIRA poderá solicitar o cancelamento a qualquer momento, mediante aviso formal prévio de 30 (trinta) dias, sem qualquer penalidade ou multa rescisória, quitando apenas os leads recebidos e a mensalidade vigente do período.`;

  const replacements: Record<string, string> = {
    '{{NOME_LOJA}}': (params.storeName || 'LOJA PARCEIRA').toUpperCase(),
    '{{CNPJ}}': params.cnpj?.trim() || 'Sob cadastro',
    '{{RESPONSAVEL}}': params.responsibleName?.trim() || 'Representante Legal',
    '{{EMAIL_LOJA}}': params.email?.trim() || 'Não informado',
    '{{TELEFONE}}': params.phone?.trim() || 'Não informado',
    '{{CIDADE_UF}}': `${params.city?.trim() || 'São Paulo'} - ${params.state?.trim() || 'SP'}`,
    '{{PLANO}}': planName,
    '{{MENSALIDADE}}': formattedMonthly,
    '{{PRECO_LEAD}}': formattedLeadPrice,
    '{{DIA_VENCIMENTO}}': String(params.billingDueDay || 10),
    '{{USUARIOS_INCLUSOS}}': String(maxPlanUsers),
    '{{PRECO_USUARIO_EXTRA}}': formattedExtraUser,
    '{{CLAUSULA_FIDELIDADE}}': retentionSection,
  };

  let rendered = templateText || DEFAULT_B2B_CONTRACT_TEMPLATE;
  for (const [token, value] of Object.entries(replacements)) {
    rendered = rendered.split(token).join(value);
  }
  return rendered;
}

export function generateB2BContractText(
  params: GenerateContractParams,
  customTemplate?: string | null
): string {
  return renderB2BContractTemplate(customTemplate || DEFAULT_B2B_CONTRACT_TEMPLATE, params);
}

export async function fetchActiveB2BContractTemplate(): Promise<{
  success: boolean;
  template?: B2BContractTemplate | null;
  error?: string;
}> {
  try {
    const { data, error } = await supabase.rpc('get_active_b2b_contract_template');
    if (error) throw error;
    if (data && !data.success) {
      return { success: false, error: data.error || 'Erro ao carregar modelo de contrato B2B.' };
    }
    return { success: true, template: data?.template || null };
  } catch (err: any) {
    console.error('Erro ao buscar template B2B:', err);
    return { success: false, error: err.message || 'Erro ao carregar modelo de contrato B2B.' };
  }
}

export async function saveB2BContractTemplate(
  title: string,
  bodyTemplate: string
): Promise<{ success: boolean; version?: number; message?: string; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('save_b2b_contract_template', {
      p_title: title.trim(),
      p_body_template: bodyTemplate,
    });
    if (error) throw error;
    if (data && !data.success) {
      return { success: false, error: data.error || 'Falha ao salvar modelo de contrato B2B.' };
    }
    return {
      success: true,
      version: data?.version,
      message: data?.message || 'Modelo padrão de contrato B2B salvo com sucesso.',
    };
  } catch (err: any) {
    console.error('Erro ao salvar template B2B:', err);
    return { success: false, error: err.message || 'Erro ao salvar modelo padrão de contrato B2B.' };
  }
}

export async function issueStoreB2BContract(params: {
  tenantId: string;
  storeEmail: string;
  contractText: string;
  requireResign: boolean;
  notes?: string;
}): Promise<{ success: boolean; version?: number; message?: string; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('issue_store_b2b_contract', {
      p_tenant_id: params.tenantId,
      p_store_email: params.storeEmail.trim().toLowerCase(),
      p_contract_text: params.contractText,
      p_require_resign: params.requireResign,
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    if (data && !data.success) {
      return { success: false, error: data.error || 'Falha ao emitir contrato B2B para a loja.' };
    }
    return {
      success: true,
      version: data?.version,
      message: data?.message || 'Contrato emitido com sucesso.',
    };
  } catch (err: any) {
    console.error('Erro ao emitir contrato B2B da loja:', err);
    return { success: false, error: err.message || 'Erro ao emitir contrato B2B da loja.' };
  }
}

export async function fetchStoreB2BContractHistory(tenantId: string): Promise<{
  success: boolean;
  contracts: StoreB2BContractRecord[];
  error?: string;
}> {
  try {
    const { data, error } = await supabase.rpc('get_store_b2b_contract_history', {
      p_tenant_id: tenantId,
    });
    if (error) throw error;
    if (data && !data.success) {
      return { success: false, contracts: [], error: data.error || 'Erro ao carregar histórico contratual.' };
    }
    return { success: true, contracts: Array.isArray(data?.contracts) ? data.contracts : [] };
  } catch (err: any) {
    console.error('Erro ao carregar histórico B2B:', err);
    return { success: false, contracts: [], error: err.message || 'Erro ao carregar histórico contratual.' };
  }
}

export async function signStoreContractRemote(
  tenantId: string,
  signerName: string,
  signerCpf: string,
  contractText: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('sign_store_contract', {
      p_tenant_id: tenantId,
      p_signer_name: signerName.trim(),
      p_signer_cpf: signerCpf.replace(/\D/g, ''),
      p_signature_ip: 'Web Client ' + (window.location.hostname || 'App'),
      p_contract_terms: contractText,
    });

    if (error) throw error;
    if (data && !data.success) throw new Error(data.error || 'Falha ao assinar contrato.');

    return { success: true, message: data?.message || 'Contrato assinado com sucesso.' };
  } catch (err: any) {
    console.error('Erro ao assinar contrato:', err);
    return { success: false, error: err.message || 'Erro ao registrar assinatura do contrato.' };
  }
}
