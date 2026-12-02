import React from 'react';
import { 
  DollarSign, 
  MapPin, 
  Store, 
  Radar,
  Settings,
  LogOut
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { AdminTab } from '../../types';
import { Logo } from '../common/Logo';
import { FinancialView } from './FinancialView';
import { LeadsTable } from './LeadsTable';
import { StoresManager } from './StoresManager';
import { AdminRoutingQueue } from './AdminRoutingQueue';
import { SettingsView } from './SettingsView';

export const AdminDashboard: React.FC = () => {
  const { adminTab, setAdminTab, logout, currentUser, isHomologationMode, setRole } = useApp();

  const adminPageTitle: Record<AdminTab, string> = {
    finance: 'Financeiro',
    routing: 'Fila de Distribuição de Leads',
    stores: 'Lojas Parceiras',
    radar: 'Auditoria de Leads',
    settings: 'Configurações & Precificação do M²',
  };

  const menuItems: { id: AdminTab; label: string; icon: React.ComponentType<any> }[] = [
    { id: 'finance', label: 'Financeiro', icon: DollarSign },
    { id: 'routing', label: 'Fila de Distribuição', icon: MapPin },
    { id: 'stores', label: 'Lojas Parceiras', icon: Store },
    { id: 'radar', label: 'Leads Recebidos', icon: Radar },
    { id: 'settings', label: 'Configurações & M²', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-surface-bg flex flex-col md:flex-row pb-20 md:pb-0">
      
      {/* SIDEBAR NAVIGATION */}
      <aside className="w-full md:w-64 bg-slate-900 text-slate-300 flex flex-col justify-between border-r border-slate-800 shrink-0">
        <div>
          <div className="p-4 border-b border-slate-800 flex items-center justify-between">
            <Logo variant="dark" size="sm" showSubtitle={false} />
          </div>

          <nav className="p-4 space-y-1.5">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const isActive = adminTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setAdminTab(item.id)}
                  className={`w-full flex items-center space-x-3 px-4 py-3 rounded-2xl text-xs font-bold transition-all duration-200 text-left ${
                    isActive
                      ? 'bg-brand-600 text-white shadow-blue-glow'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

        </div>

        <div className="p-4 border-t border-slate-800 text-[11px] text-slate-500 space-y-0.5">
          <div className="font-semibold text-slate-300">Central do SaaS</div>
          <div>PlanejaFácil • Admin</div>
        </div>

      </aside>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Topbar Única Limpa (48px) */}
        <header className="h-12 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate">
              {adminPageTitle[adminTab]}
            </h1>
            <span className="hidden sm:inline-flex items-center space-x-1.5 px-2.5 py-0.5 bg-emerald-50 text-emerald-700 text-[11px] font-bold rounded-full border border-emerald-200 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>Distribuição Ativa</span>
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isHomologationMode && (
              <select
                value="admin"
                onChange={(e) => setRole(e.target.value as any)}
                className="px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
                title="Alternar modo em homologação"
              >
                <option value="admin">Modo: Admin</option>
                <option value="merchant">Modo: Lojista</option>
                <option value="consumer">Modo: Consumidor</option>
              </select>
            )}
            <span className="hidden md:inline text-xs font-semibold text-slate-600 truncate max-w-[160px]">
              {currentUser?.fullName || 'Administrador'}
            </span>
            <button
              type="button"
              onClick={logout}
              title="Encerrar sessão"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-red-50 hover:text-red-600 border border-slate-200 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 space-y-5 overflow-y-auto">

        {/* FINANCIAL TAB */}
        {adminTab === 'finance' && <FinancialView />}

        {/* ROUTING TAB */}
        {adminTab === 'routing' && <AdminRoutingQueue />}

        {/* STORES TAB */}
        {adminTab === 'stores' && <StoresManager />}

        {/* RADAR TAB */}
        {adminTab === 'radar' && <LeadsTable />}

        {/* SETTINGS TAB */}
        {adminTab === 'settings' && <SettingsView />}

        </main>
      </div>

    </div>
  );
};
