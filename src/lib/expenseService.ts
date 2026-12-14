import { supabase } from './supabase';
import type { CommissionBase, CommissionMode, CommissionTier, InstallmentTaxTable } from '../types';

export const DEFAULT_INSTALLMENT_TAX_TABLE: InstallmentTaxTable = {
  '1': 3.5, '2': 4.5, '3': 5.2, '4': 5.9, '5': 6.6, '6': 7.3,
  '7': 8.0, '8': 8.7, '9': 9.4, '10': 10.1, '11': 10.8, '12': 11.5,
  '13': 12.0, '14': 12.5, '15': 13.0, '16': 13.5, '17': 14.0, '18': 14.5,
  '19': 14.8, '20': 15.2, '21': 15.5, '22': 16.0, '23': 16.5, '24': 17.0,
};

export const DEFAULT_COMMISSION_TIERS: CommissionTier[] = [
  { min: 0, max: 79999.99, rate: 3.0 },
  { min: 80000, max: 89999.99, rate: 3.5 },
  { min: 90000, max: 99999.99, rate: 4.0 },
  { min: 100000, max: 119999.99, rate: 5.0 },
  { min: 120000, max: null, rate: 5.5 },
];

export interface StoreExpense {
  id: string;
  tenant_id: string;
  description: string;
  category: 'aluguel' | 'salarios' | 'comissao' | 'materia_prima' | 'energia_consumo' | 'marketing' | 'geral' | 'outros';
  amount: number;
  expense_type: 'fixo' | 'variavel';
  reference_month: string; // 'YYYY-MM'
  paid_at: string;
  due_date?: string;
  status?: 'pendente' | 'pago' | 'atrasado';
  is_recurring?: boolean;
  supplier_name?: string;
  created_at: string;
}

export interface StoreCommercialSettings {
  tenant_id: string;
  max_discount_percentage: number;
  card_tax_percentage: number;
  installment_tax_percentage: number;
  installment_tax_table?: InstallmentTaxTable;
  commission_mode?: CommissionMode;
  commission_base?: CommissionBase;
  commission_tiers?: CommissionTier[];
  manager_commission_tiers?: CommissionTier[] | null;
}

export const CATEGORY_LABELS: Record<string, string> = {
  aluguel: 'Aluguel do Galpão / Ponto',
  salarios: 'Folha & Salários',
  comissao: 'Comissões de Venda',
  materia_prima: 'MDF & Ferragens',
  energia_consumo: 'Energia / Água / Internet',
  marketing: 'Marketing & Anúncios',
  geral: 'Despesas Administrativas',
  outros: 'Outros Custos',
};

export async function fetchStoreExpenses(tenantId: string, month?: string): Promise<{ success: boolean; expenses: StoreExpense[] }> {
  try {
    let query = supabase
      .from('store_expenses')
      .select('*')
      .order('paid_at', { ascending: false });

    if (tenantId && tenantId !== 'all') {
      query = query.eq('tenant_id', tenantId);
    }
    if (month) {
      query = query.eq('reference_month', month);
    }

    const { data, error } = await query;
    if (error) throw error;

    return {
      success: true,
      expenses: (data || []).map((e: any) => ({
        ...e,
        amount: Number(e.amount) || 0,
      })),
    };
  } catch (err: any) {
    console.error('Erro ao buscar despesas da loja:', err);
    return { success: false, expenses: [] };
  }
}

export async function createStoreExpense(expense: Omit<StoreExpense, 'id' | 'created_at'>): Promise<{ success: boolean; error?: string; expense?: StoreExpense }> {
  try {
    const { data, error } = await supabase
      .from('store_expenses')
      .insert({
        tenant_id: expense.tenant_id,
        description: expense.description.trim(),
        category: expense.category,
        amount: expense.amount,
        expense_type: expense.expense_type,
        reference_month: expense.reference_month,
        paid_at: expense.paid_at || expense.due_date || new Date().toISOString().split('T')[0],
        due_date: expense.due_date || expense.paid_at || new Date().toISOString().split('T')[0],
        status: expense.status || 'pendente',
        is_recurring: expense.is_recurring ?? (expense.expense_type === 'fixo'),
        supplier_name: expense.supplier_name?.trim() || null,
      })
      .select()
      .single();

    if (error) throw error;
    return { success: true, expense: data };
  } catch (err: any) {
    console.error('Erro ao salvar despesa:', err);
    return { success: false, error: err?.message || 'Falha ao salvar despesa.' };
  }
}

export async function toggleStoreExpenseStatus(
  expenseId: string,
  newStatus: 'pendente' | 'pago'
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from('store_expenses')
      .update({
        status: newStatus,
        paid_at: newStatus === 'pago' ? new Date().toISOString().split('T')[0] : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', expenseId);

    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Falha ao atualizar status da conta.' };
  }
}

export async function updateStoreExpenseDueDate(
  expenseId: string,
  dueDate: string,
  referenceMonth?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const cleanDate = dueDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      return { success: false, error: 'Data de vencimento inválida.' };
    }
    const { error } = await supabase
      .from('store_expenses')
      .update({
        due_date: cleanDate,
        paid_at: cleanDate,
        reference_month: referenceMonth || cleanDate.slice(0, 7),
        updated_at: new Date().toISOString(),
      })
      .eq('id', expenseId);

    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Falha ao atualizar vencimento da conta.' };
  }
}

export async function deleteStoreExpense(expenseId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from('store_expenses')
      .delete()
      .eq('id', expenseId);

    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    console.error('Erro ao excluir despesa:', err);
    return { success: false, error: err?.message || 'Falha ao excluir despesa.' };
  }
}

export async function fetchStoreCommercialSettings(tenantId: string): Promise<StoreCommercialSettings> {
  const defaultSettings: StoreCommercialSettings = {
    tenant_id: tenantId,
    max_discount_percentage: 10.0,
    card_tax_percentage: 3.5,
    installment_tax_percentage: 8.0,
    installment_tax_table: { ...DEFAULT_INSTALLMENT_TAX_TABLE },
    commission_mode: 'tiered',
    commission_base: 'net',
    commission_tiers: DEFAULT_COMMISSION_TIERS.map((t) => ({ ...t })),
  };

  if (!tenantId || tenantId === 'all') return defaultSettings;

  try {
    const { data, error } = await supabase
      .from('store_commercial_settings')
      .select('*')
      .eq('tenant_id', tenantId)
      .maybeSingle();

    if (error || !data) return defaultSettings;

    const rawTable = data.installment_tax_table && typeof data.installment_tax_table === 'object'
      ? data.installment_tax_table
      : {};
    const mergedTable: InstallmentTaxTable = { ...DEFAULT_INSTALLMENT_TAX_TABLE };
    for (const [k, v] of Object.entries(rawTable)) {
      const parsed = Number(v);
      if (Number.isFinite(parsed) && parsed >= 0) {
        mergedTable[k] = parsed;
      }
    }

    const tiersRaw = Array.isArray(data.commission_tiers) && data.commission_tiers.length > 0
      ? data.commission_tiers
      : DEFAULT_COMMISSION_TIERS;

    return {
      tenant_id: data.tenant_id,
      max_discount_percentage: Number(data.max_discount_percentage) || 10.0,
      card_tax_percentage: Number(data.card_tax_percentage) || 3.5,
      installment_tax_percentage: Number(data.installment_tax_percentage) || 8.0,
      installment_tax_table: mergedTable,
      commission_mode: data.commission_mode === 'fixed' ? 'fixed' : 'tiered',
      commission_base: data.commission_base === 'gross' ? 'gross' : 'net',
      commission_tiers: tiersRaw.map((t: any) => ({
        min: Number(t.min) || 0,
        max: t.max === null || t.max === undefined || t.max === '' ? null : Number(t.max),
        rate: Number(t.rate) || 0,
      })),
      manager_commission_tiers: Array.isArray(data.manager_commission_tiers) && data.manager_commission_tiers.length > 0
        ? data.manager_commission_tiers.map((t: any) => ({
            min: Number(t.min) || 0,
            max: t.max === null || t.max === undefined || t.max === '' ? null : Number(t.max),
            rate: Number(t.rate) || 0,
          }))
        : null,
    };
  } catch {
    return defaultSettings;
  }
}

export async function saveStoreCommercialSettings(settings: StoreCommercialSettings): Promise<{ success: boolean; error?: string }> {
  try {
    const payload: Record<string, any> = {
      tenant_id: settings.tenant_id,
      max_discount_percentage: settings.max_discount_percentage,
      card_tax_percentage: settings.card_tax_percentage,
      installment_tax_percentage: settings.installment_tax_percentage,
      updated_at: new Date().toISOString(),
    };
    if (settings.installment_tax_table !== undefined) {
      payload.installment_tax_table = settings.installment_tax_table;
    }
    if (settings.commission_mode !== undefined) {
      payload.commission_mode = settings.commission_mode;
    }
    if (settings.commission_base !== undefined) {
      payload.commission_base = settings.commission_base;
    }
    if (settings.commission_tiers !== undefined) {
      payload.commission_tiers = settings.commission_tiers;
    }
    if (settings.manager_commission_tiers !== undefined) {
      payload.manager_commission_tiers = settings.manager_commission_tiers;
    }

    const { error } = await supabase
      .from('store_commercial_settings')
      .upsert(payload, { onConflict: 'tenant_id' });

    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    console.error('Erro ao salvar regras comerciais da loja:', err);
    return { success: false, error: err?.message || 'Falha ao salvar regras.' };
  }
}

