import React, { useState, useEffect, useMemo } from 'react';
import {
  Wrench,
  Plus,
  Search,
  Calendar,
  User,
  DollarSign,
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  X,
  Check,
  FileText,
  Pencil,
  ArrowLeft,
} from 'lucide-react';
import { StoreOrder, TechnicalAssistance } from '../../types';
import { listTechnicalAssistances, upsertTechnicalAssistance } from '../../lib/afterSalesService';
import { listStoreTeamMembers, StoreTeamMember } from '../../lib/teamService';
import { fetchStoreOrders } from '../../lib/erpService';
import { formatCurrency } from '../../lib/formatters';

interface AfterSalesViewProps {
  tenantId: string;
  orders?: StoreOrder[];
  fixedOrderId?: string;
  fixedOrderNumber?: string;
  canManage?: boolean;
  onAssistanceSaved?: () => void;
}

const STATUS_META: Record<string, { label: string; badge: string }> = {
  aberta: { label: 'Aberta', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
  agendada: { label: 'Agendada', badge: 'bg-orange-100 text-orange-800 border-orange-200' },
  concluida: { label: 'Concluída', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  cancelada: { label: 'Cancelada', badge: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export const AfterSalesView: React.FC<AfterSalesViewProps> = ({
  tenantId,
  orders: propOrders,
  fixedOrderId,
  fixedOrderNumber,
  canManage = true,
  onAssistanceSaved,
}) => {
  const [items, setItems] = useState<TechnicalAssistance[]>([]);
  const [orders, setOrders] = useState<StoreOrder[]>(propOrders || []);
  const [assemblers, setAssemblers] = useState<StoreTeamMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'aberta' | 'agendada' | 'concluida'>('todos');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modal state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<TechnicalAssistance | null>(null);
  const [selectedOrderUuid, setSelectedOrderUuid] = useState(fixedOrderId || '');
  const [complaintDate, setComplaintDate] = useState(new Date().toISOString().split('T')[0]);
  const [scheduledDate, setScheduledDate] = useState('');
  const [assemblerUserId, setAssemblerUserId] = useState('');
  const [assemblerName, setAssemblerName] = useState('');
  const [assemblerCost, setAssemblerCost] = useState('0');
  const [problemDescription, setProblemDescription] = useState('');
  const [serviceNotes, setServiceNotes] = useState('');
  const [status, setStatus] = useState<'aberta' | 'agendada' | 'concluida' | 'cancelada'>('aberta');
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4500);
  };

  const loadData = async () => {
    if (!tenantId || tenantId === 'all') return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const [sacRes, teamRes, ordersRes] = await Promise.all([
        listTechnicalAssistances(tenantId, fixedOrderId),
        listStoreTeamMembers(tenantId),
        propOrders && propOrders.length > 0 ? Promise.resolve(null) : fetchStoreOrders(tenantId),
      ]);
      if (sacRes.success) {
        setItems(sacRes.items);
      } else {
        setLoadError('Não foi possível carregar os chamados de Assistência Técnica.');
      }
      if (teamRes.success) {
        setAssemblers(teamRes.members.filter((m) => m.isActive));
      }
      if (ordersRes && ordersRes.success) {
        setOrders(ordersRes.orders);
      }
    } catch {
      setLoadError('Falha de conexão ao carregar a Assistência Técnica.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [tenantId, fixedOrderId]);

  useEffect(() => {
    if (propOrders && propOrders.length > 0) {
      setOrders(propOrders);
    }
  }, [propOrders]);

  const openCreateForm = () => {
    setEditingItem(null);
    setSelectedOrderUuid(fixedOrderId || orders[0]?.uuid || '');
    setComplaintDate(new Date().toISOString().split('T')[0]);
    setScheduledDate('');
    setAssemblerUserId('');
    setAssemblerName('');
    setAssemblerCost('0');
    setProblemDescription('');
    setServiceNotes('');
    setStatus('aberta');
    setIsFormOpen(true);
  };

  const openEditForm = (item: TechnicalAssistance) => {
    setEditingItem(item);
    setSelectedOrderUuid(item.orderId);
    setComplaintDate(item.complaintDate || new Date().toISOString().split('T')[0]);
    setScheduledDate(item.scheduledDate || '');
    setAssemblerUserId(item.assemblerUserId || '');
    setAssemblerName(item.assemblerName || '');
    setAssemblerCost(String(item.assemblerCost || 0));
    setProblemDescription(item.problemDescription || '');
    setServiceNotes(item.serviceNotes || '');
    setStatus(item.status || 'aberta');
    setIsFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrderUuid) {
      showToast('Selecione um pedido para vincular a assistência técnica.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      const numericCost = Math.max(0, parseFloat(assemblerCost.replace(',', '.')) || 0);
      const selectedAssembler = assemblers.find((a) => a.userId === assemblerUserId);
      const resolvedStatus =
        status === 'aberta' && scheduledDate ? 'agendada' : status;

      const res = await upsertTechnicalAssistance({
        tenantId,
        orderId: selectedOrderUuid,
        complaintDate,
        problemDescription,
        scheduledDate: scheduledDate || null,
        assemblerUserId: assemblerUserId || null,
        assemblerName: selectedAssembler?.fullName || assemblerName || null,
        assemblerCost: numericCost,
        serviceNotes,
        status: resolvedStatus,
        assistanceId: editingItem?.id || null,
      });

      if (!res.success) {
        showToast(res.error || 'Erro ao salvar assistência.', 'error');
      } else {
        setIsFormOpen(false);
        showToast(
          res.expenseCreated
            ? 'Assistência salva! Agendamento sincronizado na Agenda e custo lançado em Contas a Pagar.'
            : 'Assistência técnica salva e sincronizada na Agenda.'
        );
        await loadData();
        onAssistanceSaved?.();
      }
    } finally {
      setIsSaving(false);
    }
  };

  const filteredItems = useMemo(() => {
    return items.filter((it) => {
      const matchesStatus = statusFilter === 'todos' || it.status === statusFilter;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        it.clientName.toLowerCase().includes(q) ||
        it.orderNumber.toLowerCase().includes(q) ||
        it.problemDescription.toLowerCase().includes(q) ||
        (it.assemblerName || '').toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [items, statusFilter, search]);

  const counts = useMemo(() => {
    return {
      total: items.length,
      abertas: items.filter((i) => i.status === 'aberta' || i.status === 'agendada').length,
      concluidas: items.filter((i) => i.status === 'concluida').length,
      custoTotal: items.reduce((acc, i) => acc + (i.assemblerCost || 0), 0),
    };
  }, [items]);

  return (
    <div className="space-y-4 text-left">
      {!isFormOpen && (
        <>
          {/* Cabeçalho Compacto */}
      <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            <Wrench className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-black text-slate-900">
              {fixedOrderNumber ? `SAC — ${fixedOrderNumber}` : 'Chamados de Pós-Venda & Assistência'}
            </h3>
            <p className="text-[11px] text-slate-500">
              {items.length} {items.length === 1 ? 'registro' : 'registros'} • Integrado à Agenda e Contas a Pagar
            </p>
          </div>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openCreateForm}
            className="px-3.5 py-2 rounded-xl bg-[#439346] hover:bg-[#387F3B] text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" /> Nova Assistência Técnica
          </button>
        )}
      </div>

      {/* KPIs */}
      {!fixedOrderId && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400">Chamados em Aberto / Agendados</div>
              <div className="text-xl font-black text-orange-700 mt-0.5">{counts.abertas}</div>
            </div>
            <Clock className="w-5 h-5 text-orange-400" />
          </div>
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400">Assistências Concluídas</div>
              <div className="text-xl font-black text-emerald-700 mt-0.5">{counts.concluidas}</div>
            </div>
            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
          </div>
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400">Custo Total de Montadores</div>
              <div className="text-xl font-black text-slate-900 mt-0.5">{formatCurrency(counts.custoTotal)}</div>
            </div>
            <DollarSign className="w-5 h-5 text-slate-400" />
          </div>
        </div>
      )}

      {loadError && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl p-3.5 text-xs font-bold flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{loadError}</span>
          </span>
          <button
            type="button"
            onClick={loadData}
            className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer shrink-0"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl text-xs font-bold flex items-center justify-between border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Filtros & Busca */}
      {!fixedOrderId && (
        <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por pedido, cliente, problema ou montador..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
            />
          </div>
          <div className="flex items-center gap-1.5">
            {(['todos', 'aberta', 'agendada', 'concluida'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize cursor-pointer ${
                  statusFilter === st ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {st === 'todos' ? 'Todos' : STATUS_META[st].label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Lista de Assistências */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-xs font-bold text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Carregando histórico de assistência técnica...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Wrench className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-xs font-bold text-slate-600">Nenhuma assistência técnica registrada.</div>
            <p className="text-[11px] text-slate-400">
              Registre aqui qualquer solicitação de ajuste, reparo ou garantia do cliente.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredItems.map((it) => {
              const stMeta = STATUS_META[it.status] || STATUS_META.aberta;
              return (
                <div key={it.id} className="p-4 sm:p-5 hover:bg-slate-50/60 transition-colors space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-lg bg-slate-900 text-white text-[11px] font-black">
                        {it.orderNumber}
                      </span>
                      <span className="text-sm font-black text-slate-900">{it.clientName}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${stMeta.badge}`}>
                        {stMeta.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {it.assemblerCost > 0 && (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-black">
                          Custo Montador: {formatCurrency(it.assemblerCost)}
                        </span>
                      )}
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => openEditForm(it)}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                          title="Editar assistência"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-slate-700 font-medium leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-100">
                    <strong className="text-slate-900">Relato do Cliente:</strong> {it.problemDescription}
                  </p>

                  {it.serviceNotes && (
                    <p className="text-xs text-emerald-900 font-medium leading-relaxed bg-emerald-50/60 p-3 rounded-xl border border-emerald-100">
                      <strong>Detalhes / Observações do Serviço:</strong> {it.serviceNotes}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 pt-1">
                    <span className="flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
                      Reclamação: <strong>{new Date(`${it.complaintDate}T12:00:00`).toLocaleDateString('pt-BR')}</strong>
                    </span>
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-orange-500" />
                      Atendimento: <strong>{it.scheduledDate ? new Date(`${it.scheduledDate}T12:00:00`).toLocaleDateString('pt-BR') : 'A agendar'}</strong>
                    </span>
                    <span className="flex items-center gap-1">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      Montador: <strong>{it.assemblerName || 'Não definido'}</strong>
                    </span>
                    {it.expenseId && (
                      <span className="flex items-center gap-1 text-emerald-700 font-bold">
                        <FileText className="w-3.5 h-3.5" /> Lançado em Contas a Pagar
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
        </>
      )}

      {/* Tela Completa Inline de Cadastro / Edição */}
      {isFormOpen && (
        <form
          onSubmit={handleSave}
          className="bg-white rounded-2xl shadow-xs border border-slate-200 w-full p-6 sm:p-8 space-y-5 text-left animate-in fade-in duration-150"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Voltar
              </button>
              <div>
                <h4 className="text-base sm:text-lg font-black text-slate-900">
                  {editingItem ? 'Atualizar Assistência Técnica (SAC)' : 'Registrar Assistência Técnica'}
                </h4>
              </div>
            </div>
          </div>

            <div className="space-y-3 text-xs">
              {!fixedOrderId && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Pedido Vinculado *</label>
                  <select
                    required
                    value={selectedOrderUuid}
                    onChange={(e) => setSelectedOrderUuid(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"
                  >
                    <option value="">-- Selecione o pedido --</option>
                    {orders.map((o) => (
                      <option key={o.uuid || o.id} value={o.uuid || o.id}>
                        {o.orderNumber || o.id} — {o.clientName} ({o.environment})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Data da Reclamação *</label>
                  <input
                    type="date"
                    required
                    value={complaintDate}
                    onChange={(e) => setComplaintDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Data Agendada (Agenda)</label>
                  <input
                    type="date"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                  >
                    <option value="aberta">Aberta</option>
                    <option value="agendada">Agendada</option>
                    <option value="concluida">Concluída</option>
                    <option value="cancelada">Cancelada</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Descrição da Reclamação / Problema *</label>
                <textarea
                  required
                  rows={2}
                  value={problemDescription}
                  onChange={(e) => setProblemDescription(e.target.value)}
                  placeholder="Ex: Porta do armário da cozinha com dobradiça emperrada..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 font-semibold"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Montador Responsável</label>
                  <select
                    value={assemblerUserId}
                    onChange={(e) => {
                      const uid = e.target.value;
                      setAssemblerUserId(uid);
                      const found = assemblers.find((a) => a.userId === uid);
                      if (found) setAssemblerName(found.fullName);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                  >
                    <option value="">-- Selecione ou digite abaixo --</option>
                    {assemblers.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.fullName}
                      </option>
                    ))}
                  </select>
                  {!assemblerUserId && (
                    <input
                      type="text"
                      value={assemblerName}
                      onChange={(e) => setAssemblerName(e.target.value)}
                      placeholder="Nome do montador externo (opcional)"
                      className="mt-1.5 w-full px-3 py-1.5 rounded-lg border border-slate-200 text-[11px] font-semibold"
                    />
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Valor Cobrado pelo Montador (R$)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={assemblerCost}
                    onChange={(e) => setAssemblerCost(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 font-bold"
                  />
                  <span className="text-[10px] text-amber-700 font-semibold block mt-1">
                    Se maior que R$ 0,00, lança automaticamente em Despesas / Contas a Pagar.
                  </span>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Observações & Detalhes do Serviço Executado</label>
                <textarea
                  rows={3}
                  value={serviceNotes}
                  onChange={(e) => setServiceNotes(e.target.value)}
                  placeholder="Descreva peças trocadas, regulagens realizadas e observações do atendimento..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 font-semibold"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 rounded-xl bg-[#439346] hover:bg-[#387F3B] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                Salvar Assistência
              </button>
            </div>
          </form>
      )}
    </div>
  );
};

