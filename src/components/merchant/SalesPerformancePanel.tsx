import React, { useState, useEffect } from 'react';
import {
  Rocket,
  Trophy,
  DollarSign,
  Printer,
  TrendingUp,
  Loader2,
  AlertCircle,
  Calendar,
} from 'lucide-react';
import {
  StoreSalesPerformance,
  fetchStoreSalesPerformance,
  calculateSellerCommission,
  calculateGoalProgress,
  isRankingVisibleToSeller,
} from '../../lib/teamService';
import { formatCurrency } from '../../lib/formatters';

interface SalesPerformancePanelProps {
  tenantId: string;
  month: string;
  onMonthChange?: (month: string) => void;
  userId?: string;
  userRole: string;
}

export const SalesPerformancePanel: React.FC<SalesPerformancePanelProps> = ({
  tenantId,
  month,
  onMonthChange,
  userId,
  userRole,
}) => {
  const isSeller = userRole === 'store_operator';
  const [data, setData] = useState<StoreSalesPerformance | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [desiredCommission, setDesiredCommission] = useState<string>('');

  useEffect(() => {
    if (!tenantId || tenantId === 'all') return;
    setIsLoading(true);
    fetchStoreSalesPerformance(tenantId, month)
      .then((res) => {
        if (res.success && res.performance) {
          setData(res.performance);
        }
      })
      .finally(() => setIsLoading(false));
  }, [tenantId, month]);

  if (isLoading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 flex items-center justify-center gap-2 text-xs font-bold text-slate-400">
        <Loader2 className="w-4 h-4 animate-spin" /> Carregando desempenho comercial...
      </div>
    );
  }

  if (!data) return null;

  const myRow = data.sellers.find((s) => s.userId === userId);
  const todayDay = new Date().getDate();
  const canSellerSeeRanking = isRankingVisibleToSeller(todayDay, data.settings);

  const totalQuoted = data.sellers.reduce((acc, s) => acc + s.quotedValue, 0);
  const totalClosed = data.sellers.reduce((acc, s) => acc + s.closedValue, 0);
  const totalLost = data.sellers.reduce((acc, s) => acc + s.lostValue, 0);
  const totalFollowUp = data.sellers.reduce((acc, s) => acc + s.followUpCount, 0);

  // =========================================================================
  // VISÃO DO VENDEDOR (Meta gamificada + Comissão + Ranking resumido)
  // =========================================================================
  if (isSeller) {
    const closed = myRow?.closedValue || 0;
    const quoted = myRow?.quotedValue || 0;
    const lost = myRow?.lostValue || 0;
    const followUp = myRow?.followUpCount || 0;
    const goal = myRow?.monthlyGoal || 0;
    const commPct = myRow?.commissionPct || 0;
    const commission = calculateSellerCommission(closed, commPct);
    const { pct, remaining } = calculateGoalProgress(closed, goal);

    const desiredNum = parseFloat(desiredCommission) || 0;
    const neededSalesForDesired =
      desiredNum > commission && commPct > 0
        ? Math.ceil((desiredNum - commission) / (commPct / 100))
        : 0;

    return (
      <div className="space-y-6 text-left">
        {/* Topo com seletor de mês */}
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black text-[#1B2B48]">Meu Desempenho & Comissão</h2>
          {onMonthChange && (
            <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-slate-200">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <input
                type="month"
                value={month}
                onChange={(e) => onMonthChange(e.target.value)}
                className="text-xs font-bold text-slate-700 bg-transparent outline-none"
              />
            </div>
          )}
        </div>

        {/* Progresso Gamificado da Meta + Comissão Prevista */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Card Meta Gamificada (Foguete) */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase text-slate-400">Meta do Mês</div>
                <div className="text-2xl font-black text-[#1B2B48] mt-0.5">
                  {formatCurrency(closed)}
                  {goal > 0 && (
                    <span className="text-sm font-semibold text-slate-400"> / {formatCurrency(goal)}</span>
                  )}
                </div>
              </div>
              <div className="text-right">
                <span className="text-2xl font-black text-[#439346]">{pct.toFixed(0)}%</span>
                {remaining > 0 && (
                  <div className="text-[11px] font-semibold text-slate-500">
                    Faltam {formatCurrency(remaining)}
                  </div>
                )}
              </div>
            </div>

            {/* Trilha do foguete */}
            <div className="relative pt-5 pb-1">
              <div className="h-4 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#1B2B48] to-[#439346] rounded-full transition-all duration-700"
                  style={{ width: `${Math.max(pct, 3)}%` }}
                />
              </div>
              <div
                className="absolute top-0 -translate-x-1/2 transition-all duration-700 flex flex-col items-center"
                style={{ left: `${Math.min(Math.max(pct, 4), 96)}%` }}
              >
                <div className="w-7 h-7 rounded-full bg-[#439346] text-white shadow-md flex items-center justify-center">
                  <Rocket className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="flex justify-between text-[10px] font-bold text-slate-400 mt-1.5">
                <span>0%</span>
                <span>50%</span>
                <span>100%</span>
              </div>
            </div>

            {/* Resumo pessoal do funil */}
            <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-100 text-xs">
              <div>
                <span className="text-slate-400 font-semibold">Orçado</span>
                <div className="font-black text-slate-800 mt-0.5">{formatCurrency(quoted)}</div>
              </div>
              <div>
                <span className="text-slate-400 font-semibold">Acompanhamento</span>
                <div className="font-black text-sky-700 mt-0.5">{followUp} clientes</div>
              </div>
              <div>
                <span className="text-slate-400 font-semibold">Perdido</span>
                <div className="font-black text-slate-500 mt-0.5">{formatCurrency(lost)}</div>
              </div>
            </div>
          </div>

          {/* Card Comissão Prevista + Simulador */}
          <div className="bg-[#1B2B48] text-white rounded-2xl p-6 shadow-sm flex flex-col justify-between space-y-4">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase text-slate-300">Comissão Prevista</span>
                <DollarSign className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="text-3xl font-black text-emerald-400 mt-1">
                {formatCurrency(commission)}
              </div>
              <div className="text-[11px] text-slate-300 mt-0.5">
                Taxa fixa: {commPct}% sobre vendas fechadas
              </div>
            </div>

            {commPct > 0 && (
              <div className="pt-3 border-t border-white/10 space-y-2">
                <label className="block text-[11px] font-semibold text-slate-300">
                  Quanto quer ganhar no mês? (R$)
                </label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={desiredCommission}
                  onChange={(e) => setDesiredCommission(e.target.value)}
                  placeholder="Ex: 15000"
                  className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs font-bold text-white placeholder:text-slate-400 outline-none focus:border-emerald-400"
                />
                {desiredNum > 0 && (
                  <div className="text-xs font-bold text-emerald-300">
                    {neededSalesForDesired > 0
                      ? `Falta vender ${formatCurrency(neededSalesForDesired)}`
                      : 'Objetivo de comissão atingido!'}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Ranking Comparativo Resumido (somente totais, se liberado na janela) */}
        {canSellerSeeRanking && data.sellers.length > 1 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-500" />
              <h3 className="text-sm font-black text-slate-900">Ranking de Vendas do Mês</h3>
            </div>
            <div className="space-y-2">
              {data.sellers.map((s, idx) => {
                const isMe = s.userId === userId;
                const maxVal = Math.max(...data.sellers.map((x) => x.closedValue), 1);
                const barW = Math.round((s.closedValue / maxVal) * 100);
                return (
                  <div
                    key={s.userId}
                    className={`p-3 rounded-xl border ${
                      isMe ? 'bg-emerald-50/70 border-emerald-200' : 'bg-slate-50/70 border-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-black text-slate-800">
                        #{idx + 1} {s.fullName} {isMe ? '(Você)' : ''}
                      </span>
                      <span className="font-black text-[#1B2B48]">{formatCurrency(s.closedValue)}</span>
                    </div>
                    <div className="h-2 bg-slate-200/70 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${isMe ? 'bg-[#439346]' : 'bg-[#1B2B48]/70'}`}
                        style={{ width: `${Math.max(barW, 2)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VISÃO DO DONO E GERENTE (Ranking Completo + Relatório Mensal de Reunião)
  // =========================================================================
  return (
    <div className="space-y-6 text-left">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">Ranking da Equipe & Relatório Mensal</h3>
              <p className="text-xs text-slate-500">
                Orçado: <strong>{formatCurrency(totalQuoted)}</strong> · Fechado: <strong className="text-emerald-700">{formatCurrency(totalClosed)}</strong> · Acompanhamento: <strong>{totalFollowUp}</strong> · Perdido: <strong>{formatCurrency(totalLost)}</strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5 print:hidden"
          >
            <Printer className="w-3.5 h-3.5" /> Imprimir para Reunião
          </button>
        </div>

        {/* Tabela Ranking da Equipe */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 text-[11px] font-bold uppercase text-slate-400">
                <th className="py-3 px-4">Vendedor</th>
                <th className="py-3 px-4 text-right">Orçado</th>
                <th className="py-3 px-4 text-right">Fechado</th>
                <th className="py-3 px-4 text-center">Acomp.</th>
                <th className="py-3 px-4 text-right">Perdido</th>
                <th className="py-3 px-4 text-right">Meta</th>
                <th className="py-3 px-4 text-right">Comissão</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {data.sellers.map((s, idx) => {
                const { pct } = calculateGoalProgress(s.closedValue, s.monthlyGoal);
                const comm = calculateSellerCommission(s.closedValue, s.commissionPct);
                return (
                  <tr key={s.userId} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-bold text-slate-900">
                      <span className="text-slate-400 mr-2">#{idx + 1}</span>
                      {s.fullName}
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-slate-600">{formatCurrency(s.quotedValue)}</td>
                    <td className="py-3 px-4 text-right font-black text-emerald-700">{formatCurrency(s.closedValue)}</td>
                    <td className="py-3 px-4 text-center font-bold text-sky-700">{s.followUpCount}</td>
                    <td className="py-3 px-4 text-right font-semibold text-slate-500">{formatCurrency(s.lostValue)}</td>
                    <td className="py-3 px-4 text-right">
                      {s.monthlyGoal > 0 ? (
                        <span className={`font-black ${pct >= 100 ? 'text-emerald-600' : 'text-slate-700'}`}>
                          {pct.toFixed(0)}%
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-[#1B2B48]">
                      {s.commissionPct > 0 ? formatCurrency(comm) : '—'}
                    </td>
                  </tr>
                );
              })}
              {data.sellers.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-400">
                    Nenhum vendedor ativo encontrado neste mês.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Motivos de Perda e Acompanhamento (para Reunião Mensal) */}
        {data.lossReasons.length > 0 && (
          <div className="p-5 sm:p-6 border-t border-slate-100 bg-slate-50/50 space-y-3">
            <div className="flex items-center gap-2 text-xs font-black text-slate-800">
              <AlertCircle className="w-4 h-4 text-slate-500" /> Motivos de Perda e Acompanhamento ({month})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {data.lossReasons.map((r, i) => (
                <div key={i} className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-slate-800">{r.reason}</div>
                    <div className="text-[11px] text-slate-400">
                      {r.status === 'em_acompanhamento' ? 'Acompanhamento' : 'Perdido'} · {r.count}x
                    </div>
                  </div>
                  <span className="font-black text-slate-700 shrink-0">{formatCurrency(r.totalValue)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
