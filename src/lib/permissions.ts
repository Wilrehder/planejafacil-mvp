import type { MerchantTab, StoreUserRole } from '../types';

export type AnyStoreRole = StoreUserRole | 'platform_admin';

export interface RoleMeta {
  role: StoreUserRole;
  label: string;
  shortLabel: string;
  group: 'Diretoria & Comercial' | 'Admin & Operacional';
  description: string;
  badgeClass: string;
  defaultTab: MerchantTab;
}

export const STORE_ROLES: StoreUserRole[] = [
  'store_owner',
  'store_manager',
  'store_operator',
  'store_after_sales',
  'store_hr',
  'store_projects',
  'store_purchasing',
  'store_assembler',
];

export const STORE_ROLE_META: Record<StoreUserRole, RoleMeta> = {
  store_owner: {
    role: 'store_owner',
    label: 'Dono da Loja / Diretor',
    shortLabel: 'Dono / Diretor',
    group: 'Diretoria & Comercial',
    description: 'Acesso total: CRM, ERP, Financeiro/DRE, Equipe/RH, Configurações e B2B.',
    badgeClass: 'bg-slate-900 text-white border-slate-900',
    defaultTab: 'dashboard',
  },
  store_manager: {
    role: 'store_manager',
    label: 'Gerente',
    shortLabel: 'Gerente',
    group: 'Diretoria & Comercial',
    description: 'CRM completo, Fila da Vez, ERP e Metas da equipe (sem RH, Taxas ou DRE).',
    badgeClass: 'bg-slate-200 text-slate-900 border-slate-300',
    defaultTab: 'dashboard',
  },
  store_operator: {
    role: 'store_operator',
    label: 'Vendedor',
    shortLabel: 'Vendedor',
    group: 'Diretoria & Comercial',
    description: 'CRM (seus leads), ERP (seus pedidos), Agenda, Catálogo e suas Metas/Comissões.',
    badgeClass: 'bg-emerald-50 text-emerald-900 border-emerald-200',
    defaultTab: 'dashboard',
  },
  store_after_sales: {
    role: 'store_after_sales',
    label: 'Gerente de Pós-Venda',
    shortLabel: 'Pós-Venda / SAC',
    group: 'Admin & Operacional',
    description: 'ERP completo, Agenda de Entregas/Montagens e Assistência Técnica (SAC).',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
    defaultTab: 'erp',
  },
  store_hr: {
    role: 'store_hr',
    label: 'Gerente de RH',
    shortLabel: 'Gerente de RH',
    group: 'Admin & Operacional',
    description: 'Cadastro completo de funcionários (até 10 ativos), histórico e relatório de comissões.',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
    defaultTab: 'equipe',
  },
  store_projects: {
    role: 'store_projects',
    label: 'Gerente de Projetos (Liberador)',
    shortLabel: 'Projetos / Liberador',
    group: 'Admin & Operacional',
    description: 'ERP para consulta de pedidos e upload do PDF do Projeto Executivo.',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
    defaultTab: 'erp',
  },
  store_purchasing: {
    role: 'store_purchasing',
    label: 'Gerente de Compras',
    shortLabel: 'Compras / Fábrica',
    group: 'Admin & Operacional',
    description: 'Implantação de ambientes na fábrica, vínculo de nº do pedido fábrica e ordens de compra.',
    badgeClass: 'bg-indigo-50 text-indigo-900 border-indigo-200',
    defaultTab: 'compras',
  },
  store_assembler: {
    role: 'store_assembler',
    label: 'Montador',
    shortLabel: 'Montador',
    group: 'Admin & Operacional',
    description: 'Visão mobile com montagens/assistências atribuídas e download de PDFs do projeto.',
    badgeClass: 'bg-stone-100 text-stone-800 border-stone-300',
    defaultTab: 'erp',
  },
};

export interface RolePermissions {
  canViewCrm: boolean;
  canCreateOrEditLeads: boolean;
  canReassignLeads: boolean;
  canManageLeadQueue: boolean;
  canViewErp: boolean;
  canViewAllStoreOrders: boolean;
  canAdvanceOrderStages: boolean;
  canUploadExecutiveProject: boolean;
  canViewPurchasing: boolean;
  canManagePurchasing: boolean;
  canManageTechnicalAssistance: boolean;
  canViewTechnicalAssistance: boolean;
  canViewAgenda: boolean;
  canCreateLogisticsSchedule: boolean;
  canViewPayablesInAgenda: boolean;
  canViewConventionalFurniture: boolean;
  canEditConventionalFurniture: boolean;
  canViewPromobCosts: boolean;
  canViewTeam: boolean;
  canManageTeam: boolean;
  canManageOwners: boolean;
  canViewCommissionsPanel: boolean;
  canViewFinancialDre: boolean;
  canEditCommercialSettings: boolean;
  canViewCommercialSettings: boolean;
  canViewB2BBilling: boolean;
  isMobileAssemblerOnly: boolean;
}

export function getRolePermissions(role?: string | null): RolePermissions {
  const r = (role || 'store_owner') as AnyStoreRole;

  if (r === 'platform_admin' || r === 'store_owner') {
    return {
      canViewCrm: true,
      canCreateOrEditLeads: true,
      canReassignLeads: true,
      canManageLeadQueue: true,
      canViewErp: true,
      canViewAllStoreOrders: true,
      canAdvanceOrderStages: true,
      canUploadExecutiveProject: true,
      canViewPurchasing: true,
      canManagePurchasing: true,
      canManageTechnicalAssistance: true,
      canViewTechnicalAssistance: true,
      canViewAgenda: true,
      canCreateLogisticsSchedule: true,
      canViewPayablesInAgenda: true,
      canViewConventionalFurniture: true,
      canEditConventionalFurniture: true,
      canViewPromobCosts: true,
      canViewTeam: true,
      canManageTeam: true,
      canManageOwners: true,
      canViewCommissionsPanel: true,
      canViewFinancialDre: true,
      canEditCommercialSettings: true,
      canViewCommercialSettings: true,
      canViewB2BBilling: true,
      isMobileAssemblerOnly: false,
    };
  }

  switch (r) {
    case 'store_manager':
      return {
        canViewCrm: true,
        canCreateOrEditLeads: true,
        canReassignLeads: true,
        canManageLeadQueue: true,
        canViewErp: true,
        canViewAllStoreOrders: true,
        canAdvanceOrderStages: true,
        canUploadExecutiveProject: true,
        canViewPurchasing: false,
        canManagePurchasing: false,
        canManageTechnicalAssistance: true,
        canViewTechnicalAssistance: true,
        canViewAgenda: true,
        canCreateLogisticsSchedule: true,
        canViewPayablesInAgenda: false,
        canViewConventionalFurniture: true,
        canEditConventionalFurniture: false,
        canViewPromobCosts: false,
        canViewTeam: false,
        canManageTeam: false,
        canManageOwners: false,
        canViewCommissionsPanel: true,
        canViewFinancialDre: false,
        canEditCommercialSettings: false,
        canViewCommercialSettings: false,
        canViewB2BBilling: false,
        isMobileAssemblerOnly: false,
      };

    case 'store_operator':
      return {
        canViewCrm: true,
        canCreateOrEditLeads: true,
        canReassignLeads: false,
        canManageLeadQueue: false,
        canViewErp: true,
        canViewAllStoreOrders: false, // Vendedor vê apenas os pedidos de suas vendas
        canAdvanceOrderStages: false,
        canUploadExecutiveProject: false,
        canViewPurchasing: false,
        canManagePurchasing: false,
        canManageTechnicalAssistance: false,
        canViewTechnicalAssistance: true,
        canViewAgenda: true,
        canCreateLogisticsSchedule: false,
        canViewPayablesInAgenda: false,
        canViewConventionalFurniture: true,
        canEditConventionalFurniture: false,
        canViewPromobCosts: false,
        canViewTeam: false,
        canManageTeam: false,
        canManageOwners: false,
        canViewCommissionsPanel: true,
        canViewFinancialDre: false,
        canEditCommercialSettings: false,
        canViewCommercialSettings: false,
        canViewB2BBilling: false,
        isMobileAssemblerOnly: false,
      };

    case 'store_after_sales':
      return {
        canViewCrm: false,
        canCreateOrEditLeads: false,
        canReassignLeads: false,
        canManageLeadQueue: false,
        canViewErp: true,
        canViewAllStoreOrders: true,
        canAdvanceOrderStages: true,
        canUploadExecutiveProject: false,
        canViewPurchasing: false,
        canManagePurchasing: false,
        canManageTechnicalAssistance: true,
        canViewTechnicalAssistance: true,
        canViewAgenda: true,
        canCreateLogisticsSchedule: true,
        canViewPayablesInAgenda: false,
        canViewConventionalFurniture: false,
        canEditConventionalFurniture: false,
        canViewPromobCosts: false,
        canViewTeam: false,
        canManageTeam: false,
        canManageOwners: false,
        canViewCommissionsPanel: false,
        canViewFinancialDre: false,
        canEditCommercialSettings: false,
        canViewCommercialSettings: false,
        canViewB2BBilling: false,
        isMobileAssemblerOnly: false,
      };

    case 'store_hr':
      return {
        canViewCrm: false,
        canCreateOrEditLeads: false,
        canReassignLeads: false,
        canManageLeadQueue: false,
        canViewErp: false,
        canViewAllStoreOrders: false,
        canAdvanceOrderStages: false,
        canUploadExecutiveProject: false,
        canViewPurchasing: false,
        canManagePurchasing: false,
        canManageTechnicalAssistance: false,
        canViewTechnicalAssistance: false,
        canViewAgenda: false,
        canCreateLogisticsSchedule: false,
        canViewPayablesInAgenda: false,
        canViewConventionalFurniture: false,
        canEditConventionalFurniture: false,
        canViewPromobCosts: false,
        canViewTeam: true,
        canManageTeam: true,
        canManageOwners: false, // RH não cria nem edita Dono da Loja
        canViewCommissionsPanel: true, // Comissões, fechamentos e ranking
        canViewFinancialDre: false,
        canEditCommercialSettings: false,
        canViewCommercialSettings: false,
        canViewB2BBilling: false,
        isMobileAssemblerOnly: false,
      };

    case 'store_projects':
      return {
        canViewCrm: false,
        canCreateOrEditLeads: false,
        canReassignLeads: false,
        canManageLeadQueue: false,
        canViewErp: true,
        canViewAllStoreOrders: true,
        canAdvanceOrderStages: true,
        canUploadExecutiveProject: true,
        canViewPurchasing: false,
        canManagePurchasing: false,
        canManageTechnicalAssistance: false,
        canViewTechnicalAssistance: true,
        canViewAgenda: false,
        canCreateLogisticsSchedule: false,
        canViewPayablesInAgenda: false,
        canViewConventionalFurniture: false,
        canEditConventionalFurniture: false,
        canViewPromobCosts: false,
        canViewTeam: false,
        canManageTeam: false,
        canManageOwners: false,
        canViewCommissionsPanel: false,
        canViewFinancialDre: false,
        canEditCommercialSettings: false,
        canViewCommercialSettings: false,
        canViewB2BBilling: false,
        isMobileAssemblerOnly: false,
      };

    case 'store_purchasing':
      return {
        canViewCrm: false,
        canCreateOrEditLeads: false,
        canReassignLeads: false,
        canManageLeadQueue: false,
        canViewErp: true,
        canViewAllStoreOrders: true,
        canAdvanceOrderStages: false,
        canUploadExecutiveProject: false,
        canViewPurchasing: true,
        canManagePurchasing: true,
        canManageTechnicalAssistance: false,
        canViewTechnicalAssistance: false,
        canViewAgenda: false,
        canCreateLogisticsSchedule: false,
        canViewPayablesInAgenda: false,
        canViewConventionalFurniture: false,
        canEditConventionalFurniture: false,
        canViewPromobCosts: true,
        canViewTeam: false,
        canManageTeam: false,
        canManageOwners: false,
        canViewCommissionsPanel: false,
        canViewFinancialDre: false,
        canEditCommercialSettings: false,
        canViewCommercialSettings: false,
        canViewB2BBilling: false,
        isMobileAssemblerOnly: false,
      };

    case 'store_assembler':
      return {
        canViewCrm: false,
        canCreateOrEditLeads: false,
        canReassignLeads: false,
        canManageLeadQueue: false,
        canViewErp: true,
        canViewAllStoreOrders: true, // Pode pesquisar pedidos da loja e baixar PDF do projeto
        canAdvanceOrderStages: true,
        canUploadExecutiveProject: false,
        canViewPurchasing: false,
        canManagePurchasing: false,
        canManageTechnicalAssistance: false,
        canViewTechnicalAssistance: true,
        canViewAgenda: false,
        canCreateLogisticsSchedule: false,
        canViewPayablesInAgenda: false,
        canViewConventionalFurniture: false,
        canEditConventionalFurniture: false,
        canViewPromobCosts: false,
        canViewTeam: false,
        canManageTeam: false,
        canManageOwners: false,
        canViewCommissionsPanel: false,
        canViewFinancialDre: false,
        canEditCommercialSettings: false,
        canViewCommercialSettings: false,
        canViewB2BBilling: false,
        isMobileAssemblerOnly: true,
      };

    default:
      return getRolePermissions('store_operator');
  }
}

export function canAccessMerchantTab(role: string | null | undefined, tab: MerchantTab): boolean {
  const p = getRolePermissions(role);
  switch (tab) {
    case 'dashboard':
    case 'leads':
      return p.canViewCrm;
    case 'fila':
      return p.canManageLeadQueue;
    case 'moveis_convencionais':
      return p.canViewConventionalFurniture;
    case 'erp':
      return p.canViewErp;
    case 'compras':
      return p.canViewPurchasing;
    case 'agenda':
      return p.canViewAgenda;
    case 'assistencia':
      return p.canManageTechnicalAssistance;
    case 'equipe':
      return p.canViewTeam;
    case 'comissoes':
      return p.canViewCommissionsPanel;
    case 'analytics':
      return p.canViewFinancialDre;
    case 'settings':
      return p.canViewCommercialSettings;
    case 'meta':
      return p.canViewCommercialSettings || p.canManageLeadQueue;
    default:
      return false;
  }
}

export function getDefaultMerchantTab(role?: string | null): MerchantTab {
  if (!role || role === 'platform_admin') return 'dashboard';
  const meta = STORE_ROLE_META[role as StoreUserRole];
  return meta ? meta.defaultTab : 'dashboard';
}

export const STORE_MERCHANT_ROLES: string[] = [...STORE_ROLES];

export function isMerchantRole(role?: string | null): boolean {
  return !!role && STORE_MERCHANT_ROLES.includes(role);
}

