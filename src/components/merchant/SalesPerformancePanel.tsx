import React, { useState, useEffect, useCallback } from 'react';
import {
  Rocket,
  Trophy,
  DollarSign,
  Printer,
  Loader2,
  AlertCircle,
  Calendar,
  Users,
  Eye,
  EyeOff,
  Check,
  TrendingUp,
} from 'lucide-react';
import {
  StoreSalesPerformance,
  fetchStoreSalesPerformance,
  calculateGoalProgress,
  isRankingVisibleToSeller,
  computeMemberCommissionSummary,
  calculateRequiredSalesForCommission,
  computeStoreManagerCommissionSummary,
  toggleRankingParticipant,
  STORE_ROLE_LABELS,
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
  const isManager = userRole === 'store_manager';
  const isOwner = userRole === 'store_owner' || userRole === 'platform_admin';
  const showPersonalProjection = isSeller || isManager;
  const canManageRanking = isOwner;

  const [data, setData] = useState<StoreSalesPerformance | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [desiredCommission, setDesiredCommission] = useState<string>('');
  const [showParticipantsPanel, setShowParticipantsPanel] = useState(false);
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);

  const loadPerformance = useCallback(async () => {
    if (!tenantId || tenantId === 'all') return;
    setIsLoading(true);
    try {
      const res = await fetchStoreSalesPerformance(tenantId, month);
      if (res.success && res.performance) {
        setData(res.performance);
      }
    } finally {
      setIsLoading(false);
    }
  }, [tenantId, month]);

  useEffect(() => {
    loadPerformance();
  }, [loadPerformance]);

  const handleToggleParticipant = async (targetUserId: string, currentVal: boolean) => {
    setTogglingUserId(targetUserId);
    const res = await toggleRankingParticipant(tenantId, targetUserId, !currentVal);
    setTogglingUserId(null);
    if (res.success) {
      setData((prev) =>
        prev
          ? {
              ...prev,
              sellers: prev.sellers.map((s) =>
                s.userId === targetUserId ? { ...s, participatesInRanking: !currentVal } : s
              ),
            }
          : prev
      );
    }
  };

  if (isLoading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 flex items-center justify-center gap-2 text-xs font-bold text-slate-400">
        <Loader2 className="w-4 h-4 animate-spin" /> Carregando desempenho comercial...
      </div>
    );
  }

  if (!data) return null;

  const rankingSellers = data.sellers.filter((s) => s.participatesInRanking !== false);
  const myRow = data.sellers.find((s) => s.userId === userId);
  const todayDay = new Date().getDate();
  const canSellerSeeRanking = isRankingVisibleToSeller(todayDay, data.settings);

  const commissionMode = data.settings.commissionMode || 'tiered';
  const commissionBase = data.settings.commissionBase || 'net';
  const commissionTiers = data.settings.commissionTiers || [];

  const totalQuoted = rankingSellers.reduce((acc, s) => acc + s.quotedValue, 0);
  const totalClosedGross = rankingSellers.reduce((acc, s) => acc + s.closedValue, 0);
  const totalClosedNet = rankingSellers.reduce((acc, s) => acc + (s.closedNetValue ?? s.closedValue), 0);
  const totalLost = rankingSellers.reduce((acc, s) => acc + s.lostValue, 0);
  const totalFollowUp = rankingSellers.reduce((acc, s) => acc + s.followUpCount, 0);

  // Dados pessoais (para Vendedor) ou consolidados da loja (para Gerente)
  const personalGoal = myRow?.monthlyGoal || 0;
  const personalFixedPct = myRow?.commissionPct || 0;

  const managerSummary = computeStoreManagerCommissionSummary(
    data.sellers,
    personalFixedPct,
    data.settings
  );

  const personalClosedGross = isManager ? managerSummary.storeClosedGross : (myRow?.closedValue || 0);
  const personalClosedNet = isManager ? managerSummary.storeClosedNet : (myRow?.closedNetValue ?? personalClosedGross);
  const personalFollowUp = isManager ? totalFollowUp : (myRow?.followUpCount || 0);
  const personalLost = isManager ? totalLost : (myRow?.lostValue || 0);
  const activePersonalTiers = isManager ? managerSummary.activeTiers : commissionTiers;

  const personalSummary = isManager
    ? managerSummary
    : computeMemberCommissionSummary(
        {
          closedValue: personalClosedGross,
          closedNetValue: personalClosedNet,
          commissionPct: personalFixedPct,
        },
        data.settings
      );

  const { pct: goalPct, remaining: goalRemaining } = calculateGoalProgress(
    commissionBase === 'gross' ? personalClosedGross : personalClosedNet,
    personalGoal
  );

  const desiredNum = parseFloat(desiredCommission) || 0;
  const neededSalesForDesired = calculateRequiredSalesForCommission(
    desiredNum,
    personalSummary.baseValue,
    commissionMode,
    activePersonalTiers,
    personalFixedPct
  );

  return (
    <div className="space-y-6 text-left">
      {/* Topo com título e seletor de mês */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-[#1B2B48]">
            {isSeller
              ? 'Meu Desempenho & Comissão'
              : isManager
              ? 'Minha Projeção, Comissões & Ranking da Equipe'
              : 'Comissões, Fechamento & Ranking'}
          </h2>
          <p className="text-xs text-slate-500">
            Regra ativa da loja:{' '}
            <strong>
              {commissionMode === 'tiered'
                ? 'Tabela Escalonada por Faixas'
                : 'Percentual Fixo Individual'}
            </strong>{' '}
            sobre{' '}
            <strong>
              {commissionBase === 'gross' ? 'Valor Bruto' : 'Valor Líquido (pós-taxas)'}
            </strong>
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {canManageRanking && (
            <button
              type="button"
              onClick={() => setShowParticipantsPanel((prev) => !prev)}
              className={`px-3.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                showParticipantsPanel
                  ? 'bg-[#1B2B48] text-white border-[#1B2B48]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>
                Participantes do Ranking ({rankingSellers.length}/{data.sellers.length})
              </span>
            </button>
          )}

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
      </div>

      {/* Painel de Seleção de Participantes do Ranking (Incluir/Retirar qualquer pessoa) */}
      {canManageRanking && showParticipantsPanel && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <div>
              <h3 className="text-sm font-black text-slate-900">
                Gerenciar Participantes do Ranking de Vendas
              </h3>
              <p className="text-[11px] text-slate-500">
                Inclua ou remova individualmente diretores, gerentes ou consultores que devem ou não aparecer no ranking comparativo da loja.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowParticipantsPanel(false)}
              className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Fechar
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {data.sellers.map((member) => {
              const activeInRanking = member.participatesInRanking !== false;
              const isBusy = togglingUserId === member.userId;
              return (
                <button
                  key={member.userId}
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleToggleParticipant(member.userId, activeInRanking)}
                  className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                    activeInRanking
                      ? 'bg-emerald-50/50 border-emerald-200'
                      : 'bg-slate-50 border-slate-200 opacity-75'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-black text-slate-900 truncate">
                      {member.fullName}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500">
                      {STORE_ROLE_LABELS[member.role] || member.role}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase flex items-center gap-1 shrink-0 ${
                      activeInRanking
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-300 text-slate-700'
                    }`}
                  >
                    {isBusy ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : activeInRanking ? (
                      <Eye className="w-3 h-3" />
                    ) : (
                      <EyeOff className="w-3 h-3" />
                    )}
                    <span>{activeInRanking ? 'No Ranking' : 'Oculto'}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* BLOCO PESSOAL (Projeção de Vendas + Meta Gamificada + Calculadora)    */}
      {/* Exibido para VENDEDOR (store_operator) e GERENTE (store_manager)      */}
      {/* ===================================================================== */}
      {showPersonalProjection && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Card Meta Gamificada (Foguete) */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase text-slate-400">
                  {isManager ? 'Meta da Loja — Gerente' : 'Meta do Mês'} (Base{' '}
                  {commissionBase === 'gross' ? 'Bruta' : 'Líquida'})
                </div>
                <div className="text-2xl font-black text-[#1B2B48] mt-0.5">
                  {formatCurrency(personalSummary.baseValue)}
                  {personalGoal > 0 && (
                    <span className="text-sm font-semibold text-slate-400">
                      {' '}
                      / {formatCurrency(personalGoal)}
                    </span>
                  )}
                </div>
                {commissionBase === 'net' && personalClosedGross > personalClosedNet && (
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Valor bruto fechado: <strong>{formatCurrency(personalClosedGross)}</strong> (descontadas taxas de parcelamento)
                  </div>
                )}
              </div>
              <div className="text-right shrink-0">
                <span className="text-2xl font-black text-[#439346]">{goalPct.toFixed(0)}%</span>
                {goalRemaining > 0 && (
                  <div className="text-[11px] font-semibold text-slate-500">
                    Faltam {formatCurrency(goalRemaining)}
                  </div>
                )}
              </div>
            </div>

            {/* Trilha do foguete */}
            <div className="relative pt-5 pb-1">
              <div className="h-4 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#1B2B48] to-[#439346] rounded-full transition-all duration-700"
                  style={{ width: `${Math.max(goalPct, 3)}%` }}
                />
              </div>
              <div
                className="absolute top-0 -translate-x-1/2 transition-all duration-700 flex flex-col items-center"
                style={{ left: `${Math.min(Math.max(goalPct, 4), 96)}%` }}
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

            {/* Tabela de Faixas Escalonadas (quando ativa) */}
            {commissionMode === 'tiered' && activePersonalTiers.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-black uppercase text-slate-500 flex items-center gap-1">
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
                    Tabela de Faixas {isManager ? 'do Gerente ' : ''}({commissionBase === 'gross' ? 'Bruto' : 'Líquido'})
                  </span>
                  {personalSummary.nextTier && (
                    <span className="font-bold text-emerald-700">
                      Faltam {formatCurrency(personalSummary.remainingToNextTier)} para faixa de{' '}
                      {personalSummary.nextTier.rate}%
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                  {activePersonalTiers.map((tier, idx) => {
                    const isCurrent =
                      personalSummary.effectiveRate === tier.rate &&
                      personalSummary.baseValue >= tier.min &&
                      (tier.max === null || personalSummary.baseValue <= tier.max);
                    return (
                      <div
                        key={idx}
                        className={`p-2 rounded-xl border text-[10px] ${
                          isCurrent
                            ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-bold'
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-black text-xs">{tier.rate}%</span>
                          {isCurrent && <Check className="w-3 h-3 text-emerald-600" />}
                        </div>
                        <div className="mt-0.5 leading-tight">
                          {tier.max === null
                            ? `Acima ${formatCurrency(tier.min).replace(',00', '')}`
                            : `${formatCurrency(tier.min).replace(',00', '')} – ${formatCurrency(tier.max).replace(',00', '')}`}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Resumo do funil */}
            <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-100 text-xs">
              <div>
                <span className="text-slate-400 font-semibold">
                  {commissionBase === 'gross' ? 'Vendido (Bruto)' : 'Vendido (Líquido)'}
                </span>
                <div className="font-black text-emerald-700 mt-0.5">
                  {formatCurrency(commissionBase === 'gross' ? personalClosedGross : personalClosedNet)}
                </div>
              </div>
              <div>
                <span className="text-slate-400 font-semibold">Acompanhamento</span>
                <div className="font-black text-sky-700 mt-0.5">{personalFollowUp} clientes</div>
              </div>
              <div>
                <span className="text-slate-400 font-semibold">Perdido</span>
                <div className="font-black text-slate-500 mt-0.5">{formatCurrency(personalLost)}</div>
              </div>
            </div>
          </div>

          {/* Card Comissão Prevista + Simulador */}
          <div className="bg-[#1B2B48] text-white rounded-2xl p-6 shadow-sm flex flex-col justify-between space-y-4">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase text-slate-300">
                  Comissão Prevista
                </span>
                <DollarSign className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="text-3xl font-black text-emerald-400 mt-1">
                {formatCurrency(personalSummary.commission)}
              </div>
              <div className="text-[11px] text-slate-300 mt-1">
                {commissionMode === 'tiered'
                  ? `Faixa atual: ${personalSummary.effectiveRate}% sobre ${formatCurrency(personalSummary.baseValue)} (${commissionBase === 'gross' ? 'bruto' : 'líquido'})`
                  : `Taxa fixa: ${personalFixedPct}% sobre ${formatCurrency(personalSummary.baseValue)}`}
              </div>
            </div>

            <div className="pt-3 border-t border-white/10 space-y-2">
              <label className="block text-[11px] font-semibold text-slate-300">
                Projeção: Quanto quer ganhar no mês? (R$)
              </label>
              <input
                type="number"
                min={0}
                step={500}
                value={desiredCommission}
                onChange={(e) => setDesiredCommission(e.target.value)}
                placeholder="Ex: 5000"
                className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs font-bold text-white placeholder:text-slate-400 outline-none focus:border-emerald-400"
              />
              {desiredNum > 0 && (
                <div className="text-xs font-bold text-emerald-300">
                  {neededSalesForDesired > 0
                    ? `Falta vender ${formatCurrency(neededSalesForDesired)} (${commissionBase === 'gross' ? 'bruto' : 'líquido'})`
                    : 'Objetivo de comissão atingido!'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* RANKING RESUMIDO PARA O VENDEDOR (se visível na janela configurada)   */}
      {/* ===================================================================== */}
      {isSeller && canSellerSeeRanking && rankingSellers.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-500" />
            <h3 className="text-sm font-black text-slate-900">Ranking de Vendas do Mês</h3>
          </div>
          <div className="space-y-2">
            {rankingSellers.map((s, idx) => {
              const isMe = s.userId === userId;
              const val = commissionBase === 'gross' ? s.closedValue : s.closedNetValue;
              const maxVal = Math.max(
                ...rankingSellers.map((x) => (commissionBase === 'gross' ? x.closedValue : x.closedNetValue)),
                1
              );
              const barW = Math.round((val / maxVal) * 100);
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
                    <span className="font-black text-[#1B2B48]">{formatCurrency(val)}</span>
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

      {/* ===================================================================== */}
      {/* VISÃO DO DONO E GERENTE (Ranking Completo + Relatório Mensal)         */}
      {/* ===================================================================== */}
      {!isSeller && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                <Trophy className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Ranking da Equipe & Relatório Mensal
                </h3>
                <p className="text-xs text-slate-500">
                  Em Orçamento: <strong>{formatCurrency(totalQuoted)}</strong> · Bruto:{' '}
                  <strong>{formatCurrency(totalClosedGross)}</strong> · Líquido:{' '}
                  <strong className="text-emerald-700">{formatCurrency(totalClosedNet)}</strong> · Acompanhamento:{' '}
                  <strong>{totalFollowUp}</strong> · Perdido: <strong>{formatCurrency(totalLost)}</strong>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5 print:hidden cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Imprimir para Reunião
            </button>
          </div>

          {/* Tabela Ranking da Equipe */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-bold uppercase text-slate-400">
                  <th className="py-3 px-4">Participante</th>
                  <th className="py-3 px-4 text-right">Em Orçamento</th>
                  <th className="py-3 px-4 text-right">Fechado Bruto</th>
                  <th className="py-3 px-4 text-right">Fechado Líquido</th>
                  <th className="py-3 px-4 text-center">Faixa</th>
                  <th className="py-3 px-4 text-center">Acomp.</th>
                  <th className="py-3 px-4 text-right">Perdido</th>
                  <th className="py-3 px-4 text-right">Meta</th>
                  <th className="py-3 px-4 text-right">Comissão</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {rankingSellers.map((s, idx) => {
                  const summary = computeMemberCommissionSummary(s, data.settings);
                  const { pct } = calculateGoalProgress(summary.baseValue, s.monthlyGoal);
                  return (
                    <tr key={s.userId} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-bold text-slate-900">
                        <span className="text-slate-400 mr-2">#{idx + 1}</span>
                        <span>{s.fullName}</span>
                        {s.userId === userId && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-black">
                            Você
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-slate-600">
                        {formatCurrency(s.quotedValue)}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-slate-700">
                        {formatCurrency(s.closedValue)}
                      </td>
                      <td className="py-3 px-4 text-right font-black text-emerald-700">
                        {formatCurrency(s.closedNetValue)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-black">
                          {summary.effectiveRate}%
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center font-bold text-sky-700">
                        {s.followUpCount}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-slate-500">
                        {formatCurrency(s.lostValue)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {s.monthlyGoal > 0 ? (
                          <span
                            className={`font-black ${
                              pct >= 100 ? 'text-emerald-600' : 'text-slate-700'
                            }`}
                          >
                            {pct.toFixed(0)}%
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-black text-[#1B2B48]">
                        {formatCurrency(summary.commission)}
                      </td>
                    </tr>
                  );
                })}
                {rankingSellers.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-6 text-center text-slate-400">
                      Nenhum participante habilitado no ranking. Use &quot;Participantes do Ranking&quot; acima para selecionar quem deve aparecer.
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
                  <div
                    key={i}
                    className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-800">{r.reason}</div>
                      <div className="text-[11px] text-slate-400">
                        {r.status === 'em_acompanhamento' ? 'Acompanhamento' : 'Perdido'} · {r.count}x
                      </div>
                    </div>
                    <span className="font-black text-slate-700 shrink-0">
                      {formatCurrency(r.totalValue)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
