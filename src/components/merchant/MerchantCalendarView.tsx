import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
  Clock,
  Truck,
  Cake,
  Receipt,
  MessageCircle,
  CheckCircle2,
  Trash2,
  Loader2,
  Users,
  AlertCircle,
} from 'lucide-react';
import {
  UnifiedCalendarEvent,
  CalendarEventKind,
  LogisticsPeriod,
  PERIOD_LABELS,
  fetchStoreCalendarFeed,
  createCalendarVisitEvent,
  deleteCalendarVisitEvent,
  scheduleOrderLogistics,
  buildBirthdayWhatsAppUrl,
} from '../../lib/calendarService';
import { listStoreTeamMembers, StoreTeamMember } from '../../lib/teamService';
import { createStoreExpense, toggleStoreExpenseStatus } from '../../lib/expenseService';
import { fetchStoreOrders } from '../../lib/erpService';
import { formatCurrency } from '../../lib/formatters';
import { StoreOrder } from '../../types';
import { getRolePermissions } from '../../lib/permissions';

interface MerchantCalendarViewProps {
  tenantId: string;
  storeName: string;
  userId?: string;
  userRole: string;
}

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getKindStyle(kind: CalendarEventKind): { bg: string; text: string; dot: string; label: string } {
  switch (kind) {
    case 'visita':
      return { bg: 'bg-blue-50 border-blue-200', text: 'text-blue-800', dot: 'bg-blue-500', label: 'Visita' };
    case 'entrega':
      return { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-800', dot: 'bg-emerald-500', label: 'Entrega' };
    case 'montagem':
      return { bg: 'bg-teal-50 border-teal-200', text: 'text-teal-800', dot: 'bg-teal-500', label: 'Montagem' };
    case 'assistencia':
      return { bg: 'bg-orange-50 border-orange-200', text: 'text-orange-900', dot: 'bg-orange-500', label: 'Assistência (SAC)' };
    case 'aniversario_cliente':
      return { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-800', dot: 'bg-amber-500', label: 'Aniversário' };
    case 'aniversario_equipe':
      return { bg: 'bg-slate-100 border-slate-300', text: 'text-slate-800', dot: 'bg-slate-600', label: 'Equipe' };
    case 'conta_pagar':
      return { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-900', dot: 'bg-amber-500', label: 'Conta' };
  }
}

export const MerchantCalendarView: React.FC<MerchantCalendarViewProps> = ({
  tenantId,
  storeName,
  userId,
  userRole,
}) => {
  const perms = getRolePermissions(userRole);
  const isOwner = perms.canViewPayablesInAgenda;
  const isManagerOrOwner = perms.canCreateLogisticsSchedule || perms.canReassignLeads;

  const today = new Date();
  const todayStr = toYmd(today);

  const [viewMode, setViewMode] = useState<'week' | 'month'>('month');
  const [cursorDate, setCursorDate] = useState<Date>(new Date(today.getFullYear(), today.getMonth(), today.getDate()));
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);

  const [events, setEvents] = useState<UnifiedCalendarEvent[]>([]);
  const [team, setTeam] = useState<StoreTeamMember[]>([]);
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filtros limpos
  const [activeFilters, setActiveFilters] = useState<{
    visitas: boolean;
    logistica: boolean;
    assistencia: boolean;
    aniversarios: boolean;
    contas: boolean;
  }>({
    visitas: true,
    logistica: true,
    assistencia: true,
    aniversarios: true,
    contas: isOwner,
  });
  const [sellerFilter, setSellerFilter] = useState<string>('all');

  // Modal + Agendar
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'visita' | 'logistica' | 'conta'>('visita');
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Form Visita
  const [visitClient, setVisitClient] = useState('');
  const [visitDate, setVisitDate] = useState(todayStr);
  const [visitTime, setVisitTime] = useState('10:00');
  const [visitSellerId, setVisitSellerId] = useState(userId || '');
  const [visitNotes, setVisitNotes] = useState('');

  // Form Logística (Entrega / Montagem vinculada a Pedido real)
  const [selectedOrderUuid, setSelectedOrderUuid] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [deliveryPeriod, setDeliveryPeriod] = useState<LogisticsPeriod>('comercial');
  const [assemblyDate, setAssemblyDate] = useState('');
  const [assemblyPeriod, setAssemblyPeriod] = useState<LogisticsPeriod>('manha');

  // Form Conta a Pagar (somente Dono)
  const [billDesc, setBillDesc] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [billDate, setBillDate] = useState(todayStr);
  const [billType, setBillType] = useState<'fixo' | 'variavel'>('fixo');

  const activeMonth = `${cursorDate.getFullYear()}-${String(cursorDate.getMonth() + 1).padStart(2, '0')}`;

  const showToast = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3500);
  };

  const loadCalendar = async () => {
    if (!tenantId || tenantId === 'all') return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const [feedRes, teamRes, ordersRes] = await Promise.all([
        fetchStoreCalendarFeed(tenantId, activeMonth),
        isManagerOrOwner ? listStoreTeamMembers(tenantId) : Promise.resolve({ success: true, members: [] as StoreTeamMember[] }),
        fetchStoreOrders(tenantId),
      ]);
      if (feedRes.success) {
        setEvents(feedRes.events);
      } else {
        setLoadError('Não foi possível carregar os compromissos da Agenda.');
      }
      if (teamRes.success) setTeam(teamRes.members.filter((m) => m.isActive));
      if (ordersRes.success) setOrders(ordersRes.orders);
    } catch {
      setLoadError('Falha ao conectar com o servidor ao carregar a Agenda.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadCalendar();
  }, [tenantId, activeMonth]);

  // Filtragem de eventos
  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (ev.kind === 'visita' && !activeFilters.visitas) return false;
      if ((ev.kind === 'entrega' || ev.kind === 'montagem') && !activeFilters.logistica) return false;
      if (ev.kind === 'assistencia' && !activeFilters.assistencia) return false;
      if ((ev.kind === 'aniversario_cliente' || ev.kind === 'aniversario_equipe') && !activeFilters.aniversarios) return false;
      if (ev.kind === 'conta_pagar' && (!isOwner || !activeFilters.contas)) return false;

      if (sellerFilter !== 'all' && ev.kind !== 'aniversario_equipe' && ev.kind !== 'conta_pagar') {
        if (ev.assignedUserId && ev.assignedUserId !== sellerFilter) return false;
      }
      return true;
    });
  }, [events, activeFilters, sellerFilter, isOwner]);

  const eventsByDate = useMemo(() => {
    const map: Record<string, UnifiedCalendarEvent[]> = {};
    for (const ev of filteredEvents) {
      if (!map[ev.date]) map[ev.date] = [];
      map[ev.date].push(ev);
    }
    return map;
  }, [filteredEvents]);

  // Dias da grade (Mês ou Semana)
  const calendarDays = useMemo(() => {
    if (viewMode === 'week') {
      const start = new Date(cursorDate);
      start.setDate(cursorDate.getDate() - cursorDate.getDay());
      return Array.from({ length: 7 }).map((_, i) => {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        return { date: d, dateStr: toYmd(d), inMonth: d.getMonth() === cursorDate.getMonth() };
      });
    }

    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const startOffset = firstDay.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

    return Array.from({ length: totalCells }).map((_, idx) => {
      const d = new Date(year, month, 1 - startOffset + idx);
      return { date: d, dateStr: toYmd(d), inMonth: d.getMonth() === month };
    });
  }, [cursorDate, viewMode]);

  const navigate = (dir: -1 | 1) => {
    const next = new Date(cursorDate);
    if (viewMode === 'week') {
      next.setDate(next.getDate() + dir * 7);
    } else {
      next.setMonth(next.getMonth() + dir);
    }
    setCursorDate(next);
  };

  const openModalForDate = (dateStr: string) => {
    setVisitDate(dateStr);
    setDeliveryDate(dateStr);
    setAssemblyDate('');
    setBillDate(dateStr);
    setVisitClient('');
    setVisitNotes('');
    setBillDesc('');
    setBillAmount('');
    setModalMode('visita');
    setIsModalOpen(true);
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      if (modalMode === 'visita') {
        const res = await createCalendarVisitEvent({
          tenantId,
          title: `Atendimento: ${visitClient.trim()}`,
          clientName: visitClient.trim(),
          eventDate: visitDate,
          startTime: visitTime,
          notes: visitNotes,
          assignedUserId: visitSellerId || userId,
        });
        if (res.success) {
          setIsModalOpen(false);
          showToast('Agendamento salvo.');
          await loadCalendar();
        }
      } else if (modalMode === 'logistica') {
        if (!selectedOrderUuid) return;
        const res = await scheduleOrderLogistics({
          orderId: selectedOrderUuid,
          deliveryDate: deliveryDate || null,
          deliveryPeriod: deliveryDate ? deliveryPeriod : null,
          assemblyDate: assemblyDate || null,
          assemblyPeriod: assemblyDate ? assemblyPeriod : null,
        });
        if (res.success) {
          setIsModalOpen(false);
          showToast(`Entrega/Montagem agendada (${res.orderNumber}).`);
          await loadCalendar();
        }
      } else if (modalMode === 'conta' && isOwner) {
        const res = await createStoreExpense({
          tenant_id: tenantId,
          description: billDesc.trim(),
          category: 'geral',
          expense_type: billType,
          amount: parseFloat(billAmount) || 0,
          reference_month: billDate.slice(0, 7),
          paid_at: billDate,
          due_date: billDate,
          status: 'pendente',
        });
        if (res.success) {
          setIsModalOpen(false);
          showToast('Conta adicionada à Agenda.');
          await loadCalendar();
        }
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteVisit = async (id: string) => {
    const res = await deleteCalendarVisitEvent(id);
    if (res.success) {
      showToast('Agendamento removido.');
      await loadCalendar();
    }
  };

  const handleToggleBill = async (ev: UnifiedCalendarEvent) => {
    const next = ev.status === 'pago' ? 'pendente' : 'pago';
    const res = await toggleStoreExpenseStatus(ev.id, next);
    if (res.success) await loadCalendar();
  };

  const selectedDayEvents = eventsByDate[selectedDate] || [];

  return (
    <div className="space-y-4 text-left">
      {/* Barra superior limpa */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              const now = new Date();
              setCursorDate(now);
              setSelectedDate(toYmd(now));
            }}
            className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700"
          >
            Hoje
          </button>
          <div className="flex items-center">
            <button type="button" onClick={() => navigate(-1)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => navigate(1)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <h2 className="text-base font-black text-[#1B2B48] ml-1">
            {MONTH_NAMES[cursorDate.getMonth()]} {cursorDate.getFullYear()}
          </h2>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Filtro por vendedor (apenas Dono/Gerente) */}
          {isManagerOrOwner && team.length > 1 && (
            <select
              value={sellerFilter}
              onChange={(e) => setSellerFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700"
            >
              <option value="all">Toda a equipe</option>
              {team.map((m) => (
                <option key={m.userId} value={m.userId}>{m.fullName}</option>
              ))}
            </select>
          )}

          {/* Semana / Mês */}
          <div className="flex bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                viewMode === 'week' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Semana
            </button>
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                viewMode === 'month' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Mês
            </button>
          </div>

          <button
            type="button"
            onClick={() => openModalForDate(selectedDate)}
            className="px-4 py-2 rounded-xl bg-[#439346] hover:bg-[#387F3B] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs"
          >
            <Plus className="w-4 h-4" /> Agendar
          </button>
        </div>
      </div>

      {/* Filtros de categoria (discretos, 1 linha) */}
      <div className="flex items-center gap-2 flex-wrap px-1">
        {[
          { key: 'visitas', label: 'Visitas', dot: 'bg-blue-500' },
          { key: 'logistica', label: 'Entregas & Montagens', dot: 'bg-emerald-500' },
          { key: 'assistencia', label: 'Assistência Técnica', dot: 'bg-orange-500' },
          { key: 'aniversarios', label: 'Aniversários', dot: 'bg-amber-500' },
          ...(isOwner ? [{ key: 'contas', label: 'Contas a Pagar', dot: 'bg-amber-500' }] : []),
        ].map((f) => {
          const active = activeFilters[f.key as keyof typeof activeFilters];
          return (
            <button
              key={f.key}
              type="button"
              onClick={() =>
                setActiveFilters((prev) => ({ ...prev, [f.key]: !prev[f.key as keyof typeof prev] }))
              }
              className={`px-3 py-1 rounded-full text-xs font-bold border transition-all flex items-center gap-1.5 ${
                active
                  ? 'bg-white border-slate-300 text-slate-800 shadow-2xs'
                  : 'bg-slate-100 border-transparent text-slate-400'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${f.dot} ${active ? '' : 'opacity-40'}`} />
              {f.label}
            </button>
          );
        })}

        {feedback && (
          <span className="ml-auto text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200">
            {feedback}
          </span>
        )}
      </div>

      {/* Grade Principal + Detalhe do Dia */}
      {loadError && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl p-3.5 text-xs font-bold flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{loadError}</span>
          </span>
          <button
            type="button"
            onClick={loadCalendar}
            className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer shrink-0"
          >
            Tentar novamente
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          {isLoading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-xs font-bold text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin" /> Carregando agenda...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase text-slate-400 pb-2">
                {WEEKDAYS.map((w) => (
                  <div key={w}>{w}</div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1">
                {calendarDays.map((cell) => {
                  const dayEvents = eventsByDate[cell.dateStr] || [];
                  const isToday = cell.dateStr === todayStr;
                  const isSelected = cell.dateStr === selectedDate;
                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      onClick={() => setSelectedDate(cell.dateStr)}
                      className={`text-left rounded-xl border p-2 transition-all flex flex-col gap-1 ${
                        viewMode === 'week' ? 'min-h-[160px]' : 'min-h-[92px]'
                      } ${
                        isSelected
                          ? 'border-[#1B2B48] bg-slate-50 ring-1 ring-[#1B2B48]'
                          : 'border-slate-100 hover:border-slate-300 bg-white'
                      } ${!cell.inMonth && viewMode === 'month' ? 'opacity-40' : ''}`}
                    >
                      <span
                        className={`text-xs font-black w-6 h-6 rounded-full flex items-center justify-center ${
                          isToday ? 'bg-[#439346] text-white' : 'text-slate-700'
                        }`}
                      >
                        {cell.date.getDate()}
                      </span>

                      <div className="space-y-1 w-full overflow-hidden">
                        {dayEvents.slice(0, viewMode === 'week' ? 6 : 3).map((ev) => {
                          const st = getKindStyle(ev.kind);
                          return (
                            <div
                              key={ev.id}
                              className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold truncate ${st.bg} ${st.text}`}
                            >
                              {ev.startTime ? `${ev.startTime} ` : ''}
                              {ev.title}
                            </div>
                          );
                        })}
                        {dayEvents.length > (viewMode === 'week' ? 6 : 3) && (
                          <div className="text-[10px] font-bold text-slate-400 px-1">
                            +{dayEvents.length - (viewMode === 'week' ? 6 : 3)} mais
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Painel do Dia Selecionado */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3 h-fit">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div>
              <div className="text-[11px] font-bold uppercase text-slate-400">Compromissos do dia</div>
              <div className="text-sm font-black text-[#1B2B48]">
                {selectedDate.split('-').reverse().join('/')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => openModalForDate(selectedDate)}
              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
              title="Agendar neste dia"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {selectedDayEvents.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">Nenhum compromisso neste dia.</p>
          ) : (
            <div className="space-y-2.5">
              {selectedDayEvents.map((ev) => {
                const st = getKindStyle(ev.kind);
                return (
                  <div key={ev.id} className={`p-3 rounded-xl border space-y-1.5 ${st.bg}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className={`text-xs font-black ${st.text}`}>{ev.title}</div>
                      {ev.kind === 'visita' && (
                        <button
                          type="button"
                          onClick={() => handleDeleteVisit(ev.id)}
                          className="text-slate-400 hover:text-red-600 shrink-0"
                          title="Excluir"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="text-[11px] text-slate-600 space-y-0.5">
                      {ev.startTime && (
                        <div className="flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {ev.startTime}
                        </div>
                      )}
                      {ev.period && (
                        <div className="flex items-center gap-1">
                          <Truck className="w-3 h-3" /> Turno: {PERIOD_LABELS[ev.period] || ev.period}
                        </div>
                      )}
                      {ev.assignedUserName && ev.kind !== 'aniversario_equipe' && ev.kind !== 'conta_pagar' && (
                        <div className="flex items-center gap-1">
                          <Users className="w-3 h-3" /> {ev.assignedUserName}
                        </div>
                      )}
                      {ev.notes && <div className="italic">{ev.notes}</div>}
                    </div>

                    {/* Ação real: Parabenizar aniversariante no WhatsApp */}
                    {ev.kind === 'aniversario_cliente' && ev.phone && (
                      <a
                        href={buildBirthdayWhatsAppUrl(ev.phone, ev.clientName || ev.title, storeName)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#20BD5A] text-white text-[11px] font-bold"
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> Parabenizar no WhatsApp
                      </a>
                    )}

                    {/* Ação real: Marcar conta paga/pendente (Dono) */}
                    {ev.kind === 'conta_pagar' && isOwner && (
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-xs font-black text-slate-900">
                          {formatCurrency(ev.amount || 0)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleBill(ev)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 ${
                            ev.status === 'pago'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-white border border-amber-300 text-amber-900'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          {ev.status === 'pago' ? 'Pago' : 'Marcar Pago'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Modal Limpo de Agendamento */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitModal}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4 text-left"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black text-[#1B2B48] flex items-center gap-2">
                <CalendarIcon className="w-4 h-4 text-[#439346]" /> Novo Agendamento
              </h4>
              <button type="button" onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Seletor de tipo (apenas opções reais e utilizáveis pelo perfil) */}
            <div className="flex gap-1 bg-slate-100 p-1 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setModalMode('visita')}
                className={`flex-1 py-1.5 rounded-lg transition-all ${
                  modalMode === 'visita' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                }`}
              >
                Visita
              </button>
              <button
                type="button"
                onClick={() => setModalMode('logistica')}
                className={`flex-1 py-1.5 rounded-lg transition-all ${
                  modalMode === 'logistica' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                }`}
              >
                Entrega / Montagem
              </button>
              {isOwner && (
                <button
                  type="button"
                  onClick={() => setModalMode('conta')}
                  className={`flex-1 py-1.5 rounded-lg transition-all ${
                    modalMode === 'conta' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  Conta
                </button>
              )}
            </div>

            {modalMode === 'visita' && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nome do Cliente *</label>
                  <input
                    type="text"
                    required
                    value={visitClient}
                    onChange={(e) => setVisitClient(e.target.value)}
                    placeholder="Ex: Maria Clara — Apresentação Cozinha"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Data *</label>
                    <input
                      type="date"
                      required
                      value={visitDate}
                      onChange={(e) => setVisitDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Horário *</label>
                    <input
                      type="time"
                      required
                      value={visitTime}
                      onChange={(e) => setVisitTime(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                    />
                  </div>
                </div>
                {isManagerOrOwner && team.length > 0 && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Projetista / Vendedor</label>
                    <select
                      value={visitSellerId}
                      onChange={(e) => setVisitSellerId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"
                    >
                      {team.map((m) => (
                        <option key={m.userId} value={m.userId}>{m.fullName}</option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Observação (opcional)</label>
                  <input
                    type="text"
                    value={visitNotes}
                    onChange={(e) => setVisitNotes(e.target.value)}
                    placeholder="Ex: Trazer planta baixa"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
              </div>
            )}

            {modalMode === 'logistica' && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Pedido do ERP *</label>
                  <select
                    required
                    value={selectedOrderUuid}
                    onChange={(e) => setSelectedOrderUuid(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"
                  >
                    <option value="">Selecione o pedido...</option>
                    {orders.map((o) => (
                      <option key={o.uuid || o.id} value={o.uuid || o.id}>
                        {o.orderNumber || o.id} — {o.clientName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Data da Entrega</label>
                    <input
                      type="date"
                      value={deliveryDate}
                      onChange={(e) => setDeliveryDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Turno Entrega</label>
                    <select
                      value={deliveryPeriod}
                      onChange={(e) => setDeliveryPeriod(e.target.value as LogisticsPeriod)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                    >
                      <option value="manha">Manhã</option>
                      <option value="tarde">Tarde</option>
                      <option value="comercial">Comercial</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Início da Montagem</label>
                    <input
                      type="date"
                      value={assemblyDate}
                      onChange={(e) => setAssemblyDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Turno Montagem</label>
                    <select
                      value={assemblyPeriod}
                      onChange={(e) => setAssemblyPeriod(e.target.value as LogisticsPeriod)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                    >
                      <option value="manha">Manhã</option>
                      <option value="tarde">Tarde</option>
                      <option value="comercial">Comercial</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {modalMode === 'conta' && isOwner && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Descrição da Conta *</label>
                  <input
                    type="text"
                    required
                    value={billDesc}
                    onChange={(e) => setBillDesc(e.target.value)}
                    placeholder="Ex: Fornecedor MDF, Entregador, Internet"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Valor (R$) *</label>
                    <input
                      type="number"
                      required
                      min={1}
                      step="0.01"
                      value={billAmount}
                      onChange={(e) => setBillAmount(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Vencimento *</label>
                    <input
                      type="date"
                      required
                      value={billDate}
                      onChange={(e) => setBillDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tipo</label>
                  <select
                    value={billType}
                    onChange={(e) => setBillType(e.target.value as 'fixo' | 'variavel')}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"
                  >
                    <option value="fixo">Custo Fixo Mensal</option>
                    <option value="variavel">Custo Variável</option>
                  </select>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 rounded-xl bg-[#439346] hover:bg-[#387F3B] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

