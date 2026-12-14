import React, { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Clock, Plus } from 'lucide-react';
import { StoreExpense, toggleStoreExpenseStatus, updateStoreExpenseDueDate } from '../../lib/expenseService';
import { formatCurrency } from '../../lib/formatters';

interface PayablesCalendarPanelProps {
  month: string; // 'YYYY-MM'
  expenses: StoreExpense[];
  onRefresh: () => void;
  onAddNew: () => void;
}

export const PayablesCalendarPanel: React.FC<PayablesCalendarPanelProps> = ({
  month,
  expenses,
  onRefresh,
  onAddNew,
}) => {
  const [yearNum, monthNum] = month.split('-').map(Number);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [editingDateVal, setEditingDateVal] = useState<string>('');
  const daysInMonth = useMemo(() => new Date(yearNum, monthNum, 0).getDate(), [yearNum, monthNum]);
  const firstWeekday = useMemo(() => new Date(yearNum, monthNum - 1, 1).getDay(), [yearNum, monthNum]);

  const byDay = useMemo(() => {
    const map: Record<number, StoreExpense[]> = {};
    for (const exp of expenses) {
      const dateStr = exp.due_date || exp.paid_at;
      if (!dateStr) continue;
      const day = Number(dateStr.split('-')[2]);
      if (!day) continue;
      if (!map[day]) map[day] = [];
      map[day].push(exp);
    }
    return map;
  }, [expenses]);

  const fixedTotal = expenses
    .filter((e) => e.expense_type === 'fixo')
    .reduce((acc, e) => acc + e.amount, 0);

  const pendingTotal = expenses
    .filter((e) => e.status === 'pendente')
    .reduce((acc, e) => acc + e.amount, 0);

  const handleToggleStatus = async (exp: StoreExpense) => {
    const next = exp.status === 'pago' ? 'pendente' : 'pago';
    const res = await toggleStoreExpenseStatus(exp.id, next);
    if (res.success) onRefresh();
  };

  const handleSaveDueDate = async (expenseId: string) => {
    if (!editingDateVal) return;
    const res = await updateStoreExpenseDueDate(expenseId, editingDateVal);
    if (res.success) {
      setEditingExpenseId(null);
      onRefresh();
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden text-left">
      <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-slate-100 text-[#1B2B48] flex items-center justify-center">
            <Calendar className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-black text-slate-900">Calendário de Contas & Custos Fixos</h3>
            <p className="text-xs text-slate-500">
              Custos Fixos: <strong>{formatCurrency(fixedTotal)}</strong> · A Pagar: <strong className="text-amber-700">{formatCurrency(pendingTotal)}</strong>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onAddNew}
          className="px-3.5 py-2 rounded-xl bg-[#1B2B48] hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" /> Nova Conta
        </button>
      </div>

      <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Grade do Mês */}
        <div>
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase text-slate-400 mb-2">
            {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: firstWeekday }).map((_, i) => (
              <div key={`empty-${i}`} className="h-12" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const items = byDay[day] || [];
              const hasPending = items.some((x) => x.status === 'pendente');
              const hasPaid = items.some((x) => x.status === 'pago' || !x.status);
              return (
                <div
                  key={day}
                  className={`h-12 rounded-xl border p-1.5 flex flex-col justify-between ${
                    items.length > 0
                      ? hasPending
                        ? 'bg-amber-50/70 border-amber-200'
                        : 'bg-emerald-50/60 border-emerald-200'
                      : 'bg-slate-50/40 border-slate-100'
                  }`}
                >
                  <span className="text-[11px] font-bold text-slate-700">{day}</span>
                  {items.length > 0 && (
                    <div className="flex items-center gap-1">
                      {hasPending && <span className="w-2 h-2 rounded-full bg-amber-500" />}
                      {hasPaid && <span className="w-2 h-2 rounded-full bg-emerald-500" />}
                      <span className="text-[9px] font-black text-slate-600">{items.length}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Lista de Vencimentos do Mês */}
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {expenses.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-8">
              Nenhuma conta cadastrada para este mês.
            </p>
          ) : (
            expenses.map((exp) => {
              const isPaid = exp.status !== 'pendente';
              const dateLabel = (exp.due_date || exp.paid_at || '').split('-').reverse().join('/');
              return (
                <div
                  key={exp.id}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900">{exp.description}</div>
                    {editingExpenseId === exp.id ? (
                      <div className="flex items-center gap-1.5 mt-1">
                        <input
                          type="date"
                          value={editingDateVal}
                          onChange={(e) => setEditingDateVal(e.target.value)}
                          className="px-2 py-0.5 rounded border border-slate-300 text-[11px] font-bold bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveDueDate(exp.id)}
                          className="px-2 py-0.5 rounded bg-[#439346] text-white text-[10px] font-bold cursor-pointer"
                        >
                          Salvar
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingExpenseId(null)}
                          className="text-[10px] text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingExpenseId(exp.id);
                          setEditingDateVal(exp.due_date || exp.paid_at || `${month}-01`);
                        }}
                        className="text-[11px] text-slate-500 hover:text-[#1B2B48] hover:underline cursor-pointer text-left"
                        title="Alterar dia de vencimento"
                      >
                        Venc.: {dateLabel || '—'} · {exp.expense_type === 'fixo' ? 'Custo Fixo' : 'Variável'} (alterar)
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-black text-slate-800">{formatCurrency(exp.amount)}</span>
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(exp)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all ${
                        isPaid
                          ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                          : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                      }`}
                    >
                      {isPaid ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                      {isPaid ? 'Pago' : 'Pendente'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

