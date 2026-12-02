import React, { useState, useEffect } from 'react';
import {
  Users,
  Plus,
  Pencil,
  Check,
  X,
  ArrowUp,
  ArrowDown,
  Clock,
  History,
  ListOrdered,
  Loader2,
  Shield,
  Trophy,
} from 'lucide-react';
import {
  StoreTeamMember,
  StoreActivityLogEntry,
  STORE_ROLE_LABELS,
  listStoreTeamMembers,
  saveStoreLeadQueue,
  fetchStoreActivityLogs,
  fetchStoreSalesPerformance,
  saveStoreQueueAndRankingSettings,
} from '../../lib/teamService';
import { formatCurrency } from '../../lib/formatters';
import { getRolePermissions, STORE_ROLE_META } from '../../lib/permissions';
import { EmployeeFormModal } from './EmployeeFormModal';

interface MerchantTeamSectionProps {
  tenantId: string;
  userRole: string;
  mode?: 'equipe' | 'fila';
}

function formatCpfDisplay(cpf?: string | null): string {
  if (!cpf) return '—';
  const d = cpf.replace(/\D/g, '');
  if (d.length !== 11) return cpf;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

function maskCpfInput(val: string): string {
  const d = val.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

export const MerchantTeamSection: React.FC<MerchantTeamSectionProps> = ({ tenantId, userRole, mode = 'equipe' }) => {
  const perms = getRolePermissions(userRole);
  const isPlatformAdmin = userRole === 'platform_admin';
  const [subTab, setSubTab] = useState<'equipe' | 'fila' | 'auditoria'>(mode === 'fila' ? 'fila' : 'equipe');
  const [members, setMembers] = useState<StoreTeamMember[]>([]);
  const [maxUsers, setMaxUsers] = useState(10);
  const [activeUsersCount, setActiveUsersCount] = useState(0);
  const [logs, setLogs] = useState<StoreActivityLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modal de cadastro/edição completo
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<StoreTeamMember | null>(null);

  // Fila da vez & regras
  const [queueOrder, setQueueOrder] = useState<string[]>([]);
  const [slaMinutes, setSlaMinutes] = useState(60);
  const [businessStart, setBusinessStart] = useState('09:00');
  const [businessEnd, setBusinessEnd] = useState('17:00');
  const [rankingVisible, setRankingVisible] = useState(true);
  const [rankingDayStart, setRankingDayStart] = useState(1);
  const [rankingDayEnd, setRankingDayEnd] = useState(31);
  const [isSavingQueue, setIsSavingQueue] = useState(false);

  const showFeedback = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4500);
  };

  useEffect(() => {
    setSubTab(mode === 'fila' ? 'fila' : 'equipe');
  }, [mode]);

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [teamRes, perfRes, logsRes] = await Promise.all([
        listStoreTeamMembers(tenantId),
        fetchStoreSalesPerformance(tenantId),
        fetchStoreActivityLogs(tenantId, 40),
      ]);
      if (teamRes.success) {
        setMembers(teamRes.members);
        setMaxUsers(teamRes.maxUsers || 10);
        setActiveUsersCount(
          teamRes.activeUsersCount ?? teamRes.members.filter((m) => m.isActive).length
        );
        const activeQueue = teamRes.members
          .filter((m) => m.isActive && m.isInLeadQueue)
          .sort((a, b) => (a.queuePosition ?? 999) - (b.queuePosition ?? 999))
          .map((m) => m.userId);
        setQueueOrder(activeQueue);
      }
      if (perfRes.success && perfRes.performance?.settings) {
        const s = perfRes.performance.settings;
        setSlaMinutes(s.slaMinutes || 60);
        setBusinessStart(s.businessHoursStart || '09:00');
        setBusinessEnd(s.businessHoursEnd || '17:00');
        setRankingVisible(s.rankingVisibleToSellers);
        setRankingDayStart(s.rankingVisibleDayStart || 1);
        setRankingDayEnd(s.rankingVisibleDayEnd || 31);
      }
      if (logsRes.success) {
        setLogs(logsRes.logs);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (tenantId) loadData();
  }, [tenantId]);

  const openCreateForm = () => {
    if (!isPlatformAdmin && activeUsersCount >= maxUsers) {
      showFeedback(
        'error',
        `Limite de ${maxUsers} usuários ativos atingido. A partir de ${maxUsers} usuários, apenas o Dono do App pode cadastrar novos acessos.`
      );
      return;
    }
    setEditingMember(null);
    setIsFormOpen(true);
  };

  const openEditForm = (m: StoreTeamMember) => {
    if (!perms.canManageOwners && m.role === 'store_owner') {
      showFeedback('error', 'O Gerente de RH não pode alterar o cadastro do Dono da Loja.');
      return;
    }
    setEditingMember(m);
    setIsFormOpen(true);
  };

  const toggleInQueue = (userId: string) => {
    setQueueOrder((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const moveQueueItem = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= queueOrder.length) return;
    const copy = [...queueOrder];
    [copy[index], copy[target]] = [copy[target], copy[index]];
    setQueueOrder(copy);
  };

  const handleSaveQueueAndRules = async () => {
    setIsSavingQueue(true);
    try {
      const [qRes, sRes] = await Promise.all([
        saveStoreLeadQueue(tenantId, queueOrder),
        saveStoreQueueAndRankingSettings(tenantId, {
          slaMinutes,
          businessHoursStart: businessStart,
          businessHoursEnd: businessEnd,
          rankingVisibleToSellers: rankingVisible,
          rankingVisibleDayStart: rankingDayStart,
          rankingVisibleDayEnd: rankingDayEnd,
        }),
      ]);
      if (qRes.success && sRes.success) {
        showFeedback('success', 'Fila da Vez e regras salvas.');
        await loadData();
      } else {
        showFeedback('error', qRes.error || sRes.error || 'Erro ao salvar fila.');
      }
    } finally {
      setIsSavingQueue(false);
    }
  };

  const eligibleSellers = members.filter(
    (m) => m.isActive && ['store_operator', 'store_manager', 'store_owner'].includes(m.role)
  );

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-left">
      {/* Header limpo com sub-navegação */}
      <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#1B2B48] text-white flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-black text-slate-900">
              {mode === 'fila' ? 'Fila da Vez & Regras de SLA' : 'Funcionários, Ficha Cadastral & Auditoria'}
            </h3>
            <p className="text-xs text-slate-500">
              {mode === 'fila'
                ? 'Ordem de distribuição automática de leads, horário comercial e visibilidade do ranking'
                : `Gestão de equipe com ficha completa (até ${maxUsers} usuários ativos pela loja)`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
          {perms.canViewTeam && mode !== 'fila' && (
            <button
              type="button"
              onClick={() => setSubTab('equipe')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                subTab === 'equipe' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Funcionários ({members.length})
            </button>
          )}
          {perms.canManageLeadQueue && (
            <button
              type="button"
              onClick={() => setSubTab('fila')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                subTab === 'fila' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ListOrdered className="w-3.5 h-3.5" /> Fila da Vez
            </button>
          )}
          {perms.canViewTeam && mode !== 'fila' && (
            <button
              type="button"
              onClick={() => setSubTab('auditoria')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                subTab === 'auditoria' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="w-3.5 h-3.5" /> Histórico
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`mx-6 mt-4 px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {isLoading ? (
        <div className="p-10 flex items-center justify-center text-slate-400 gap-2 text-xs font-semibold">
          <Loader2 className="w-4 h-4 animate-spin" /> Carregando...
        </div>
      ) : subTab === 'equipe' ? (
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
            <div className="text-xs">
              <span className="font-black text-slate-800">
                Usuários Ativos: {activeUsersCount} de {maxUsers}
              </span>
              {!isPlatformAdmin && activeUsersCount >= maxUsers && (
                <span className="block text-[11px] font-bold text-amber-800 mt-0.5">
                  Limite de 10 usuários atingido. A partir de 10 usuários, apenas o Dono do App pode cadastrar novos acessos.
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={openCreateForm}
              disabled={!isPlatformAdmin && activeUsersCount >= maxUsers}
              className="px-4 py-2 rounded-xl bg-[#439346] hover:bg-[#387F3B] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" /> Novo Funcionário
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-bold uppercase text-slate-400">
                  <th className="py-2.5 px-3">Colaborador</th>
                  <th className="py-2.5 px-3">CPF</th>
                  <th className="py-2.5 px-3">Perfil</th>
                  <th className="py-2.5 px-3 text-right">Meta Mensal</th>
                  <th className="py-2.5 px-3 text-right">Comissão</th>
                  <th className="py-2.5 px-3 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {members.map((m) => (
                  <tr key={m.userId} className="hover:bg-slate-50/70">
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-900 flex items-center gap-2">
                        <span>{m.fullName}</span>
                        {!m.isActive && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-bold">Inativo</span>
                        )}
                      </div>
                      {!m.email.endsWith('@acesso.planejafacil.local') && (
                        <div className="text-[11px] text-slate-400">{m.email}</div>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-600">{formatCpfDisplay(m.cpf)}</td>
                    <td className="py-3 px-3">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                        STORE_ROLE_META[m.role as keyof typeof STORE_ROLE_META]?.badgeClass || 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}>
                        <Shield className="w-3 h-3" />
                        {STORE_ROLE_LABELS[m.role] || m.role}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-semibold text-slate-700">
                      {m.monthlyGoal > 0 ? formatCurrency(m.monthlyGoal) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-emerald-700">
                      {m.commissionPct > 0 ? `${m.commissionPct}%` : '—'}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => openEditForm(m)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                        title="Editar"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : subTab === 'fila' ? (
        <div className="p-5 sm:p-6 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Ordem da Fila da Vez */}
            <div className="space-y-3">
              <h4 className="text-xs font-black uppercase text-slate-700">Ordem da Fila Automática</h4>
              <div className="space-y-2">
                {queueOrder.map((uid, idx) => {
                  const m = members.find((x) => x.userId === uid);
                  if (!m) return null;
                  return (
                    <div
                      key={uid}
                      className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-6 h-6 rounded-full bg-[#1B2B48] text-white text-xs font-black flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <div>
                          <div className="text-xs font-bold text-slate-900">{m.fullName}</div>
                          <div className="text-[11px] text-slate-500">{STORE_ROLE_LABELS[m.role] || m.role}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveQueueItem(idx, -1)}
                          disabled={idx === 0}
                          className="p-1.5 rounded-lg hover:bg-white disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveQueueItem(idx, 1)}
                          disabled={idx === queueOrder.length - 1}
                          className="p-1.5 rounded-lg hover:bg-white disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleInQueue(uid)}
                          className="p-1.5 rounded-lg text-red-500 hover:bg-red-50"
                          title="Remover da fila"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {queueOrder.length === 0 && (
                  <p className="text-xs text-slate-400 py-3">Nenhum vendedor na fila ainda. Adicione abaixo.</p>
                )}
              </div>

              {/* Vendedores disponíveis fora da fila */}
              {eligibleSellers.filter((m) => !queueOrder.includes(m.userId)).length > 0 && (
                <div className="pt-2 space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-500">Adicionar à fila:</div>
                  <div className="flex flex-wrap gap-2">
                    {eligibleSellers
                      .filter((m) => !queueOrder.includes(m.userId))
                      .map((m) => (
                        <button
                          key={m.userId}
                          type="button"
                          onClick={() => toggleInQueue(m.userId)}
                          className="px-3 py-1.5 rounded-lg border border-dashed border-slate-300 text-xs font-bold text-slate-700 hover:border-[#439346] hover:text-[#439346] flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" /> {m.fullName}
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>

            {/* Regras de SLA e Ranking */}
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center gap-2 text-xs font-black text-slate-800">
                  <Clock className="w-4 h-4 text-[#439346]" /> Regra de SLA (Passar a Vez)
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Tempo (min)</label>
                    <input
                      type="number"
                      min={10}
                      max={480}
                      value={slaMinutes}
                      onChange={(e) => setSlaMinutes(Number(e.target.value) || 60)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Início</label>
                    <input
                      type="time"
                      value={businessStart}
                      onChange={(e) => setBusinessStart(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Fim</label>
                    <input
                      type="time"
                      value={businessEnd}
                      onChange={(e) => setBusinessEnd(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-bold"
                    />
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-black text-slate-800">
                    <Trophy className="w-4 h-4 text-amber-500" /> Ranking para Vendedores
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rankingVisible}
                      onChange={(e) => setRankingVisible(e.target.checked)}
                      className="rounded text-[#439346]"
                    />
                    Ativo
                  </label>
                </div>
                {rankingVisible && (
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">Do dia</label>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={rankingDayStart}
                        onChange={(e) => setRankingDayStart(Number(e.target.value) || 1)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">Até o dia</label>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={rankingDayEnd}
                        onChange={(e) => setRankingDayEnd(Number(e.target.value) || 31)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-bold"
                      />
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleSaveQueueAndRules}
                disabled={isSavingQueue}
                className="w-full py-2.5 rounded-xl bg-[#1B2B48] hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-50"
              >
                {isSavingQueue ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                Salvar Fila e Regras
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-5 sm:p-6">
          {logs.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-6">Nenhuma movimentação registrada ainda.</p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {logs.map((log) => (
                <div key={log.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-800">{log.userName}</div>
                    <div className="text-xs text-slate-600 mt-0.5">{log.description}</div>
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">
                    {new Date(log.createdAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal Completo de Ficha Cadastral de Funcionário */}
      <EmployeeFormModal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        tenantId={tenantId}
        userRole={userRole}
        editingMember={editingMember}
        existingMembers={members}
        onSaved={(msg) => {
          showFeedback('success', msg);
          loadData();
        }}
        onError={(msg) => showFeedback('error', msg)}
      />
    </div>
  );
};

