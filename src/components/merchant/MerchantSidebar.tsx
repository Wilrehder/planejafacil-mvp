import React, { useMemo, useState } from 'react';
import {
  Users,
  Package,
  Calendar,
  Armchair,
  BarChart2,
  SlidersHorizontal,
  CreditCard,
  FileText,
  ListOrdered,
  Wrench,
  UserCheck,
  Search,
  ChevronLeft,
  ChevronRight,
  X,
  TrendingUp,
  Share2,
  Factory,
} from 'lucide-react';
import type { MerchantTab } from '../../types';
import { Logo } from '../common/Logo';
import { getRolePermissions, STORE_ROLE_META } from '../../lib/permissions';

export interface SidebarNavItem {
  id: string;
  label: string;
  keywords: string;
  tab?: MerchantTab;
  action?: 'b2b_invoices' | 'b2b_contract';
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

export interface SidebarDepartment {
  id: string;
  title: string;
  items: SidebarNavItem[];
}

export function getAuthorizedDepartmentsForRole(
  role?: string | null,
  contractSigned?: boolean
): SidebarDepartment[] {
  const perms = getRolePermissions(role);

  const departments: SidebarDepartment[] = [
    {
      id: 'comercial',
      title: 'Comercial',
      items: [
        ...(perms.canViewCrm
          ? [
              {
                id: 'crm',
                label: 'CRM',
                keywords: 'crm leads funil vendas clientes orcamento',
                tab: 'dashboard' as MerchantTab,
                icon: Users,
              },
            ]
          : []),
        ...(perms.canManageLeadQueue
          ? [
              {
                id: 'fila',
                label: 'Fila da Vez & SLA',
                keywords: 'fila da vez sla rodizio distribuicao vendedores',
                tab: 'fila' as MerchantTab,
                icon: ListOrdered,
              },
            ]
          : []),
        ...(perms.canViewCommercialSettings || perms.canManageLeadQueue
          ? [
              {
                id: 'meta',
                label: 'Redes Sociais (Meta)',
                keywords: 'meta facebook instagram direct comentario leads redes sociais integracao',
                tab: 'meta' as MerchantTab,
                icon: Share2,
              },
            ]
          : []),
        ...(perms.canViewConventionalFurniture
          ? [
              {
                id: 'moveis_convencionais',
                label: 'Móveis Convencionais',
                keywords: 'moveis convencionais catalogo produtos precos',
                tab: 'moveis_convencionais' as MerchantTab,
                icon: Armchair,
              },
            ]
          : []),
      ],
    },
    {
      id: 'operacao',
      title: 'Operação & Projetos',
      items: [
        ...(perms.canViewErp
          ? [
              {
                id: 'erp',
                label: 'ERP',
                keywords: 'erp pedidos producao contrato medicao projeto executivo liberacao',
                tab: 'erp' as MerchantTab,
                icon: Package,
              },
            ]
          : []),
        ...(perms.canViewPurchasing
          ? [
              {
                id: 'compras',
                label: 'Compras & Fábrica',
                keywords: 'compras fabrica fornecedor ordem compra implantacao custo pedido fabrica',
                tab: 'compras' as MerchantTab,
                icon: Factory,
              },
            ]
          : []),
      ],
    },
    {
      id: 'pos_venda',
      title: 'Pós-Venda & Agenda',
      items: [
        ...(perms.canViewAgenda
          ? [
              {
                id: 'agenda',
                label: 'Agenda',
                keywords: 'agenda calendario visitas entregas montagens aniversarios',
                tab: 'agenda' as MerchantTab,
                icon: Calendar,
              },
            ]
          : []),
        ...(perms.canManageTechnicalAssistance
          ? [
              {
                id: 'assistencia',
                label: 'Assistência Técnica (SAC)',
                keywords: 'assistencia tecnica sac pos venda garantia reparo montador',
                tab: 'assistencia' as MerchantTab,
                icon: Wrench,
              },
            ]
          : []),
      ],
    },
    {
      id: 'equipe_rh',
      title: 'Equipe & RH',
      items: [
        ...(perms.canViewTeam
          ? [
              {
                id: 'equipe',
                label: 'Funcionários & RH',
                keywords: 'funcionarios rh equipe cadastro colaboradores cpf ficha',
                tab: 'equipe' as MerchantTab,
                icon: UserCheck,
              },
            ]
          : []),
        ...(perms.canViewCommissionsPanel
          ? [
              {
                id: 'comissoes',
                label: role === 'store_operator' ? 'Metas & Comissão' : 'Comissões & Fechamento',
                keywords: 'comissoes metas fechamento ranking vendas equipe',
                tab: 'comissoes' as MerchantTab,
                icon: TrendingUp,
              },
            ]
          : []),
      ],
    },
    {
      id: 'financeiro',
      title: 'Financeiro',
      items: [
        ...(perms.canViewFinancialDre
          ? [
              {
                id: 'analytics',
                label: 'Financeiro & DRE',
                keywords: 'financeiro dre lucro despesas contas pagar faturamento',
                tab: 'analytics' as MerchantTab,
                icon: BarChart2,
              },
            ]
          : []),
        ...(perms.canViewB2BBilling
          ? [
              {
                id: 'b2b_invoices',
                label: 'Faturas B2B',
                keywords: 'faturas b2b assinatura mensalidade boleto pix plataforma',
                action: 'b2b_invoices' as const,
                icon: CreditCard,
              },
              {
                id: 'b2b_contract',
                label: 'Contrato B2B',
                keywords: 'contrato b2b termo parceria assinatura',
                action: 'b2b_contract' as const,
                icon: FileText,
                badge: contractSigned ? undefined : 'Pendente',
              },
            ]
          : []),
      ],
    },
    {
      id: 'configuracoes',
      title: 'Configurações',
      items: [
        ...(perms.canViewCommercialSettings
          ? [
              {
                id: 'settings',
                label: 'Taxas, Descontos & Contrato',
                keywords: 'configuracoes taxas cartao desconto maximo financeiras contrato cliente',
                tab: 'settings' as MerchantTab,
                icon: SlidersHorizontal,
              },
            ]
          : []),
      ],
    },
  ];

  return departments.filter((dept) => dept.items.length > 0);
}

interface MerchantSidebarProps {
  activeTab: MerchantTab;
  onSelectTab: (tab: MerchantTab) => void;
  onOpenB2BInvoices: () => void;
  onOpenB2BContract: () => void;
  userRole?: string | null;
  storeName: string;
  contractSigned?: boolean;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
}

export const MerchantSidebar: React.FC<MerchantSidebarProps> = ({
  activeTab,
  onSelectTab,
  onOpenB2BInvoices,
  onOpenB2BContract,
  userRole,
  storeName,
  contractSigned,
  isMobileOpen,
  onCloseMobile,
}) => {
  const [search, setSearch] = useState('');
  const [isCollapsed, setIsCollapsed] = useState(false);

  const departments = useMemo(
    () => getAuthorizedDepartmentsForRole(userRole, contractSigned),
    [userRole, contractSigned]
  );

  const filteredDepartments = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return departments;
    return departments
      .map((dept) => ({
        ...dept,
        items: dept.items.filter(
          (item) =>
            item.label.toLowerCase().includes(q) ||
            item.keywords.toLowerCase().includes(q) ||
            dept.title.toLowerCase().includes(q)
        ),
      }))
      .filter((dept) => dept.items.length > 0);
  }, [departments, search]);

  const roleMeta = userRole && userRole !== 'platform_admin'
    ? STORE_ROLE_META[userRole as keyof typeof STORE_ROLE_META]
    : null;

  const handleItemClick = (item: SidebarNavItem) => {
    if (item.tab) {
      onSelectTab(item.tab);
    } else if (item.action === 'b2b_invoices') {
      onOpenB2BInvoices();
    } else if (item.action === 'b2b_contract') {
      onOpenB2BContract();
    }
    onCloseMobile();
  };

  const renderSidebarBody = (mobile: boolean) => (
    <div className="flex flex-col h-full bg-slate-900 text-slate-200 select-none">
      {/* Cabeçalho com Marca + Loja + Botão Recolher */}
      <div className="p-3.5 border-b border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          {(!isCollapsed || mobile) && <Logo variant="dark" size="sm" showSubtitle={false} />}
          {mobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer ml-auto"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsCollapsed((prev) => !prev)}
              title={isCollapsed ? 'Expandir menu' : 'Recolher menu'}
              className={`p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0 ${isCollapsed ? 'mx-auto' : ''}`}
            >
              {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          )}
        </div>
        {(!isCollapsed || mobile) && (
          <div className="px-2.5 py-2 rounded-xl bg-slate-800/70 border border-slate-800 flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-white truncate">{storeName}</span>
            <span className="text-[9px] font-extrabold text-emerald-400 uppercase tracking-wider shrink-0">
              {roleMeta?.shortLabel || (userRole === 'platform_admin' ? 'Admin' : 'Loja')}
            </span>
          </div>
        )}
      </div>

      {/* Busca Rápida de Tela */}
      {(!isCollapsed || mobile) && (
        <div className="p-3 border-b border-slate-800/80">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar tela..."
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-800/90 border border-slate-700/80 text-xs font-semibold text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>
      )}

      {/* Departamentos & Itens */}
      <nav className="flex-1 overflow-y-auto p-3 space-y-5">
        {filteredDepartments.length === 0 ? (
          <div className="text-center py-6 text-xs text-slate-500">
            Nenhuma tela encontrada para "{search}".
          </div>
        ) : (
          filteredDepartments.map((dept) => (
            <div key={dept.id} className="space-y-1.5">
              {(!isCollapsed || mobile) && (
                <div className="px-2.5 text-[10px] font-black uppercase tracking-wider text-slate-400">
                  {dept.title}
                </div>
              )}
              <div className="space-y-1">
                {dept.items.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    !!item.tab &&
                    (activeTab === item.tab || (item.tab === 'dashboard' && activeTab === 'leads'));
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleItemClick(item)}
                      title={isCollapsed && !mobile ? item.label : undefined}
                      className={`w-full flex items-center ${
                        isCollapsed && !mobile ? 'justify-center px-2' : 'justify-between px-3'
                      } py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        isActive
                          ? 'bg-[#439346] text-white shadow-sm'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                        {(!isCollapsed || mobile) && <span className="truncate">{item.label}</span>}
                      </div>
                      {(!isCollapsed || mobile) && item.badge && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-black uppercase">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </nav>

      {/* Rodapé discreto */}
      {(!isCollapsed || mobile) && (
        <div className="p-3.5 border-t border-slate-800 text-[11px] text-slate-500">
          <div className="font-bold text-slate-400">PlanejaFácil Gestão</div>
          <div>Acesso isolado por perfil</div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-slate-800 transition-all duration-200 ${
          isCollapsed ? 'w-16' : 'w-64'
        }`}
      >
        {renderSidebarBody(false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs" onClick={onCloseMobile} />
          <div className="relative w-72 max-w-[85vw] h-full z-10 shadow-2xl">
            {renderSidebarBody(true)}
          </div>
        </div>
      )}
    </>
  );
};

