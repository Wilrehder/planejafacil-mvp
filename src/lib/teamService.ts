import { supabase } from './supabase';
import type { CommissionBase, CommissionMode, CommissionTier, EmployeeProfile, PaymentAllocation, StoreUserRole } from '../types';
import { DEFAULT_COMMISSION_TIERS } from './expenseService';

export type StoreRole = StoreUserRole;

export interface StoreTeamMember {
  userId: string;
  fullName: string;
  email: string;
  cpf?: string | null;
  birthDate?: string | null;
  role: StoreRole | string;
  isActive: boolean;
  monthlyGoal: number;
  commissionPct: number;
  queuePosition?: number | null;
  isInLeadQueue: boolean;
  lastLeadAssignedAt?: string | null;
  lastSignInAt?: string | null;
  mustChangePassword?: boolean;
  profile?: EmployeeProfile | null;
}

export interface SellerPerformanceRow {
  userId: string;
  fullName: string;
  role: string;
  participatesInRanking: boolean;
  monthlyGoal: number;
  commissionPct: number;
  leadsCount: number;
  quotedCount: number;
  quotedValue: number;
  closedCount: number;
  closedValue: number;
  closedNetValue: number;
  followUpCount: number;
  lostCount: number;
  lostValue: number;
}

export interface LossReasonSummary {
  reason: string;
  status: 'perdido' | 'em_acompanhamento';
  count: number;
  totalValue: number;
}

export interface StorePerformanceSettings {
  slaMinutes: number;
  businessHoursStart: string;
  businessHoursEnd: string;
  rankingVisibleToSellers: boolean;
  rankingVisibleDayStart: number;
  rankingVisibleDayEnd: number;
  commissionMode: CommissionMode;
  commissionBase: CommissionBase;
  commissionTiers: CommissionTier[];
  managerCommissionTiers?: CommissionTier[] | null;
}

export interface StoreSalesPerformance {
  month: string;
  settings: StorePerformanceSettings;
  sellers: SellerPerformanceRow[];
  lossReasons: LossReasonSummary[];
}

export interface StoreActivityLogEntry {
  id: string;
  userId?: string | null;
  userName: string;
  userRole: string;
  actionType: string;
  entityType: string;
  entityId?: string | null;
  description: string;
  createdAt: string;
}

export const STORE_ROLE_LABELS: Record<string, string> = {
  store_owner: 'Dono da Loja / Diretor',
  store_manager: 'Gerente',
  store_operator: 'Vendedor',
  store_after_sales: 'Gerente de Pós-Venda',
  store_hr: 'Gerente de RH',
  store_projects: 'Gerente de Projetos (Liberador)',
  store_purchasing: 'Gerente de Compras',
  store_assembler: 'Montador',
  platform_admin: 'Admin Plataforma',
};

export const LOSS_REASON_PRESETS = [
  'Comprou em outra loja',
  'Não vai fechar agora (desistiu)',
  'Preço acima do orçamento',
  'Prazo de entrega',
  'Sem retorno após tentativas',
];

export const FOLLOW_UP_REASON_PRESETS = [
  'Aguardando reforma / obra',
  'Vai retomar no próximo mês',
  'Aguardando aprovação de crédito',
  'Decidindo com cônjuge / família',
  'Pediu novo orçamento / ajuste de projeto',
];

/**
 * Saudação automática por horário local (Bom dia / Boa tarde / Boa noite)
 */
export function getTimeGreeting(date: Date = new Date()): 'Bom dia' | 'Boa tarde' | 'Boa noite' {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'Bom dia';
  if (hour >= 12 && hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

/**
 * Calcula a comissão fixa prevista para o vendedor sobre o volume fechado
 */
export function calculateSellerCommission(closedValue: number, commissionPct: number): number {
  const safeValue = Math.max(0, Number(closedValue) || 0);
  const safePct = Math.max(0, Number(commissionPct) || 0);
  return Math.round(safeValue * (safePct / 100) * 100) / 100;
}

/**
 * Calcula o valor líquido recebido pela loja a partir das fatias de pagamento.
 * Padrão varejo Brasil:
 * - Quando a loja absorve os juros/taxa (passFeeToClient = false), o líquido desconta a taxa % sobre a fatia.
 * - Quando os juros são repassados ao cliente (passFeeToClient = true), a loja recebe 100% do baseAmount.
 */
export function calculateAllocationNetValue(
  allocations: Pick<PaymentAllocation, 'baseAmount' | 'feePercentage' | 'surchargePct' | 'netAmount'>[],
  passFeeToClient: boolean
): number {
  if (!Array.isArray(allocations) || allocations.length === 0) return 0;
  const sum = allocations.reduce((acc, alloc) => {
    if (typeof alloc.netAmount === 'number' && Number.isFinite(alloc.netAmount)) {
      return acc + Math.max(0, alloc.netAmount);
    }
    const base = Math.max(0, Number(alloc.baseAmount) || 0);
    const pct = Math.max(0, Number(alloc.feePercentage ?? alloc.surchargePct) || 0);
    if (passFeeToClient) {
      return acc + base;
    }
    const netSlice = base - (base * pct) / 100;
    return acc + Math.max(0, netSlice);
  }, 0);
  return Math.round(sum * 100) / 100;
}

/**
 * Resolve qual faixa de comissão escalonada corresponde ao valor base (líquido ou bruto)
 */
export function resolveCommissionTier(
  baseValue: number,
  tiers: CommissionTier[] = DEFAULT_COMMISSION_TIERS
): {
  rate: number;
  currentTier: CommissionTier | null;
  nextTier: CommissionTier | null;
  remainingToNextTier: number;
} {
  const safeVal = Math.max(0, Number(baseValue) || 0);
  const sorted = [...(tiers.length > 0 ? tiers : DEFAULT_COMMISSION_TIERS)].sort((a, b) => a.min - b.min);
  if (sorted.length === 0) {
    return { rate: 0, currentTier: null, nextTier: null, remainingToNextTier: 0 };
  }

  let matchedIndex = 0;
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i];
    const aboveMin = safeVal >= t.min;
    const belowMax = t.max === null || t.max === undefined || safeVal <= t.max;
    if (aboveMin && belowMax) {
      matchedIndex = i;
      break;
    }
    if (aboveMin) {
      matchedIndex = i;
    }
  }

  const currentTier = sorted[matchedIndex];
  const nextTier = matchedIndex + 1 < sorted.length ? sorted[matchedIndex + 1] : null;
  const remainingToNextTier = nextTier ? Math.max(0, Math.round((nextTier.min - safeVal) * 100) / 100) : 0;

  return {
    rate: Number(currentTier.rate) || 0,
    currentTier,
    nextTier,
    remainingToNextTier,
  };
}

/**
 * Calcula a comissão escalonada aplicando a % da faixa atingida sobre todo o volume base do mês
 */
export function calculateTieredCommission(
  baseValue: number,
  tiers: CommissionTier[] = DEFAULT_COMMISSION_TIERS
): {
  commission: number;
  rate: number;
  currentTier: CommissionTier | null;
  nextTier: CommissionTier | null;
  remainingToNextTier: number;
} {
  const safeVal = Math.max(0, Number(baseValue) || 0);
  const resolved = resolveCommissionTier(safeVal, tiers);
  const commission = Math.round(safeVal * (resolved.rate / 100) * 100) / 100;
  return {
    commission,
    ...resolved,
  };
}

/**
 * Calcula a comissão efetiva do colaborador segundo a configuração da loja (Faixas vs Fixa, Líquido vs Bruto)
 */
export function computeMemberCommissionSummary(
  row: Pick<SellerPerformanceRow, 'closedValue' | 'closedNetValue' | 'commissionPct'>,
  settings?: Partial<Pick<StorePerformanceSettings, 'commissionMode' | 'commissionBase' | 'commissionTiers'>>
): {
  baseValue: number;
  commission: number;
  effectiveRate: number;
  nextTier: CommissionTier | null;
  remainingToNextTier: number;
} {
  const mode: CommissionMode = settings?.commissionMode === 'fixed' ? 'fixed' : 'tiered';
  const baseType: CommissionBase = settings?.commissionBase === 'gross' ? 'gross' : 'net';
  const baseValue = baseType === 'gross' ? Math.max(0, row.closedValue || 0) : Math.max(0, row.closedNetValue || 0);

  if (mode === 'fixed') {
    const rate = Math.max(0, Number(row.commissionPct) || 0);
    return {
      baseValue,
      commission: calculateSellerCommission(baseValue, rate),
      effectiveRate: rate,
      nextTier: null,
      remainingToNextTier: 0,
    };
  }

  const tiers = settings?.commissionTiers && settings.commissionTiers.length > 0
    ? settings.commissionTiers
    : DEFAULT_COMMISSION_TIERS;
  const tiered = calculateTieredCommission(baseValue, tiers);
  return {
    baseValue,
    commission: tiered.commission,
    effectiveRate: tiered.rate,
    nextTier: tiered.nextTier,
    remainingToNextTier: tiered.remainingToNextTier,
  };
}

/**
 * Calcula a meta e comissão do Gerente sobre o faturamento total da loja no mês,
 * utilizando a tabela de faixas própria do Gerente quando configurada.
 */
export function computeStoreManagerCommissionSummary(
  sellers: Array<Pick<SellerPerformanceRow, 'closedValue' | 'closedNetValue'>>,
  managerCommissionPct: number,
  settings?: Partial<Pick<StorePerformanceSettings, 'commissionMode' | 'commissionBase' | 'commissionTiers' | 'managerCommissionTiers'>>
): {
  storeClosedGross: number;
  storeClosedNet: number;
  activeTiers: CommissionTier[];
  baseValue: number;
  commission: number;
  effectiveRate: number;
  nextTier: CommissionTier | null;
  remainingToNextTier: number;
} {
  const storeClosedGross = sellers.reduce((acc, s) => acc + Math.max(0, Number(s.closedValue) || 0), 0);
  const storeClosedNet = sellers.reduce((acc, s) => acc + Math.max(0, Number(s.closedNetValue ?? s.closedValue) || 0), 0);
  const hasCustomManagerTiers = Array.isArray(settings?.managerCommissionTiers) && settings.managerCommissionTiers.length > 0;
  const activeTiers = hasCustomManagerTiers
    ? settings!.managerCommissionTiers!
    : (settings?.commissionTiers && settings.commissionTiers.length > 0 ? settings.commissionTiers : DEFAULT_COMMISSION_TIERS);

  const summary = computeMemberCommissionSummary(
    {
      closedValue: storeClosedGross,
      closedNetValue: storeClosedNet,
      commissionPct: managerCommissionPct,
    },
    {
      commissionMode: settings?.commissionMode,
      commissionBase: settings?.commissionBase,
      commissionTiers: activeTiers,
    }
  );

  return {
    storeClosedGross,
    storeClosedNet,
    activeTiers,
    ...summary,
  };
}

/**
 * Calcula quanto ainda precisa vender (em valor base) para atingir o ganho de comissão desejado no mês
 */
export function calculateRequiredSalesForCommission(
  desiredCommission: number,
  currentBaseValue: number,
  mode: CommissionMode,
  tiers: CommissionTier[],
  fixedPct: number
): number {
  const target = Math.max(0, Number(desiredCommission) || 0);
  const curBase = Math.max(0, Number(currentBaseValue) || 0);
  if (target <= 0) return 0;

  if (mode === 'fixed') {
    if (fixedPct <= 0) return 0;
    const neededTotal = target / (fixedPct / 100);
    return neededTotal > curBase ? Math.ceil(neededTotal - curBase) : 0;
  }

  const sorted = [...(tiers.length > 0 ? tiers : DEFAULT_COMMISSION_TIERS)].sort((a, b) => a.min - b.min);
  for (const tier of sorted) {
    if (tier.rate <= 0) continue;
    const neededAtTier = target / (tier.rate / 100);
    const fitsMin = neededAtTier >= tier.min;
    const fitsMax = tier.max === null || tier.max === undefined || neededAtTier <= tier.max;
    if (fitsMin && fitsMax) {
      return neededAtTier > curBase ? Math.ceil(neededAtTier - curBase) : 0;
    }
    if (!fitsMin && tier.min * (tier.rate / 100) >= target) {
      return tier.min > curBase ? Math.ceil(tier.min - curBase) : 0;
    }
  }
  const top = sorted[sorted.length - 1];
  if (!top || top.rate <= 0) return 0;
  const fallbackTotal = target / (top.rate / 100);
  return fallbackTotal > curBase ? Math.ceil(fallbackTotal - curBase) : 0;
}

/**
 * Calcula progresso percentual da meta mensal e quanto falta vender
 */
export function calculateGoalProgress(closedValue: number, monthlyGoal: number): { pct: number; remaining: number } {
  const safeClosed = Math.max(0, Number(closedValue) || 0);
  const safeGoal = Math.max(0, Number(monthlyGoal) || 0);
  if (safeGoal <= 0) return { pct: 0, remaining: 0 };
  const pct = Math.min(100, Math.round((safeClosed / safeGoal) * 1000) / 10);
  const remaining = Math.max(0, Math.round((safeGoal - safeClosed) * 100) / 100);
  return { pct, remaining };
}

/**
 * Calcula o prazo de SLA de 1h estritamente em horário comercial (padrão 09h às 17h, seg–sáb)
 */
export function calculateBusinessSlaDeadline(
  startDate: Date,
  slaMinutes: number = 60,
  startHour: number = 9,
  endHour: number = 17
): Date {
  let remaining = Math.max(1, Math.floor(slaMinutes));
  const cur = new Date(startDate.getTime());
  let guard = 0;

  while (remaining > 0 && guard < 30) {
    guard++;
    // Pula domingo (0)
    if (cur.getDay() === 0) {
      cur.setDate(cur.getDate() + 1);
      cur.setHours(startHour, 0, 0, 0);
      continue;
    }

    const minutesNow = cur.getHours() * 60 + cur.getMinutes();
    const startMins = startHour * 60;
    const endMins = endHour * 60;

    if (minutesNow < startMins) {
      cur.setHours(startHour, 0, 0, 0);
    } else if (minutesNow >= endMins) {
      cur.setDate(cur.getDate() + 1);
      cur.setHours(startHour, 0, 0, 0);
      continue;
    }

    const availToday = endMins - (cur.getHours() * 60 + cur.getMinutes());
    if (availToday >= remaining) {
      cur.setMinutes(cur.getMinutes() + remaining);
      remaining = 0;
    } else {
      remaining -= availToday;
      cur.setDate(cur.getDate() + 1);
      cur.setHours(startHour, 0, 0, 0);
    }
  }

  return cur;
}

/**
 * Verifica se o ranking comparativo está liberado para vendedores no dia atual
 */
export function isRankingVisibleToSeller(
  dayOfMonth: number,
  settings: Pick<StorePerformanceSettings, 'rankingVisibleToSellers' | 'rankingVisibleDayStart' | 'rankingVisibleDayEnd'>
): boolean {
  if (!settings.rankingVisibleToSellers) return false;
  return dayOfMonth >= settings.rankingVisibleDayStart && dayOfMonth <= settings.rankingVisibleDayEnd;
}

export async function listStoreTeamMembers(
  tenantId: string
): Promise<{ success: boolean; members: StoreTeamMember[]; maxUsers?: number; activeUsersCount?: number; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('store_list_team_members', {
      p_tenant_id: tenantId,
    });
    if (error) throw error;
    return {
      success: !!data?.success,
      maxUsers: Number(data?.maxUsers) || 10,
      activeUsersCount: Number(data?.activeUsersCount) || 0,
      members: (data?.members || []).map((m: any) => ({
        ...m,
        monthlyGoal: Number(m.monthlyGoal) || 0,
        commissionPct: Number(m.commissionPct) || 0,
      })),
    };
  } catch (err: any) {
    console.error('[teamService] Erro ao listar equipe:', err);
    return { success: false, members: [], error: err.message };
  }
}

export async function upsertStoreTeamMember(params: {
  tenantId: string;
  userId?: string | null;
  fullName: string;
  cpf?: string;
  email?: string;
  role: StoreRole;
  tempPassword?: string;
  monthlyGoal?: number;
  commissionPct?: number;
  isActive?: boolean;
  isInLeadQueue?: boolean;
  profile?: EmployeeProfile;
}): Promise<{ success: boolean; userId?: string; email?: string; code?: string; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('store_upsert_team_member', {
      p_tenant_id: params.tenantId,
      p_user_id: params.userId || null,
      p_full_name: params.fullName.trim(),
      p_cpf: params.cpf ? params.cpf.replace(/\D/g, '') : null,
      p_email: params.email?.trim() || null,
      p_role: params.role,
      p_temp_password: params.tempPassword?.trim() || null,
      p_monthly_goal: params.monthlyGoal ?? 0,
      p_commission_pct: params.commissionPct ?? 0,
      p_is_active: params.isActive ?? true,
      p_is_in_lead_queue: params.isInLeadQueue ?? (params.role === 'store_operator'),
      p_profile: params.profile || {},
    });
    if (error) throw error;
    if (!data?.success) {
      return { success: false, code: data?.code, error: data?.error || 'Não foi possível salvar o membro.' };
    }
    return { success: true, userId: data.userId, email: data.email };
  } catch (err: any) {
    console.error('[teamService] Erro ao salvar membro:', err);
    return { success: false, error: err.message };
  }
}

export async function updateTeamMemberBirthDate(
  userId: string,
  birthDate?: string | null
): Promise<{ success: boolean; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('store_update_member_birth_date', {
      p_user_id: userId,
      p_birth_date: birthDate || null,
    });
    if (error) throw error;
    return { success: !!data?.success, error: data?.error };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function saveStoreLeadQueue(tenantId: string, userIds: string[]): Promise<{ success: boolean; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('store_save_lead_queue', {
      p_tenant_id: tenantId,
      p_user_ids: userIds,
    });
    if (error) throw error;
    return { success: !!data?.success, error: data?.error };
  } catch (err: any) {
    console.error('[teamService] Erro ao salvar fila da vez:', err);
    return { success: false, error: err.message };
  }
}

export async function reassignLeadToSeller(
  assignmentId: string,
  targetUserId: string,
  reason: string = 'Distribuição manual pelo gestor'
): Promise<{ success: boolean; assignedUserName?: string; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('reassign_lead_to_seller', {
      p_assignment_id: assignmentId,
      p_target_user_id: targetUserId,
      p_reason: reason,
    });
    if (error) throw error;
    return {
      success: !!data?.success,
      assignedUserName: data?.assignedUserName,
      error: data?.error,
    };
  } catch (err: any) {
    console.error('[teamService] Erro ao redistribuir lead:', err);
    return { success: false, error: err.message };
  }
}

export async function processExpiredLeadSlas(tenantId: string): Promise<{ success: boolean; reassignedCount: number }> {
  try {
    const { data, error } = await supabase.rpc('process_expired_lead_slas', {
      p_tenant_id: tenantId,
    });
    if (error) throw error;
    return { success: !!data?.success, reassignedCount: Number(data?.reassignedCount) || 0 };
  } catch (err) {
    console.warn('[teamService] Aviso ao checar SLAs expirados:', err);
    return { success: false, reassignedCount: 0 };
  }
}

export async function fetchStoreSalesPerformance(
  tenantId: string,
  month?: string
): Promise<{ success: boolean; performance?: StoreSalesPerformance; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('get_store_sales_performance', {
      p_tenant_id: tenantId,
      p_month: month || null,
    });
    if (error) throw error;
    if (!data?.success) {
      return { success: false, error: data?.error || 'Erro ao carregar desempenho.' };
    }
    return {
      success: true,
      performance: {
        month: data.month,
        settings: {
          slaMinutes: Number(data.settings?.slaMinutes) || 60,
          businessHoursStart: data.settings?.businessHoursStart || '09:00',
          businessHoursEnd: data.settings?.businessHoursEnd || '17:00',
          rankingVisibleToSellers: data.settings?.rankingVisibleToSellers ?? true,
          rankingVisibleDayStart: Number(data.settings?.rankingVisibleDayStart) || 1,
          rankingVisibleDayEnd: Number(data.settings?.rankingVisibleDayEnd) || 31,
          commissionMode: data.settings?.commissionMode === 'fixed' ? 'fixed' : 'tiered',
          commissionBase: data.settings?.commissionBase === 'gross' ? 'gross' : 'net',
          commissionTiers: Array.isArray(data.settings?.commissionTiers) && data.settings.commissionTiers.length > 0
            ? data.settings.commissionTiers.map((t: any) => ({
                min: Number(t.min) || 0,
                max: t.max === null || t.max === undefined ? null : Number(t.max),
                rate: Number(t.rate) || 0,
              }))
            : DEFAULT_COMMISSION_TIERS,
          managerCommissionTiers: Array.isArray(data.settings?.managerCommissionTiers) && data.settings.managerCommissionTiers.length > 0
            ? data.settings.managerCommissionTiers.map((t: any) => ({
                min: Number(t.min) || 0,
                max: t.max === null || t.max === undefined ? null : Number(t.max),
                rate: Number(t.rate) || 0,
              }))
            : null,
        },
        sellers: (data.sellers || []).map((s: any) => ({
          ...s,
          participatesInRanking: s.participatesInRanking !== false,
          monthlyGoal: Number(s.monthlyGoal) || 0,
          commissionPct: Number(s.commissionPct) || 0,
          leadsCount: Number(s.leadsCount) || 0,
          quotedCount: Number(s.quotedCount) || 0,
          quotedValue: Number(s.quotedValue) || 0,
          closedCount: Number(s.closedCount) || 0,
          closedValue: Number(s.closedValue) || 0,
          closedNetValue: Number(s.closedNetValue ?? s.closedValue) || 0,
          followUpCount: Number(s.followUpCount) || 0,
          lostCount: Number(s.lostCount) || 0,
          lostValue: Number(s.lostValue) || 0,
        })),
        lossReasons: (data.lossReasons || []).map((r: any) => ({
          ...r,
          count: Number(r.count) || 0,
          totalValue: Number(r.totalValue) || 0,
        })),
      },
    };
  } catch (err: any) {
    console.error('[teamService] Erro ao buscar performance:', err);
    return { success: false, error: err.message };
  }
}

export async function fetchStoreActivityLogs(
  tenantId: string,
  limit: number = 50
): Promise<{ success: boolean; logs: StoreActivityLogEntry[] }> {
  try {
    const { data, error } = await supabase.rpc('get_store_activity_logs', {
      p_tenant_id: tenantId,
      p_limit: limit,
    });
    if (error) throw error;
    return { success: !!data?.success, logs: data?.logs || [] };
  } catch (err) {
    console.warn('[teamService] Erro ao carregar auditoria:', err);
    return { success: false, logs: [] };
  }
}

export async function saveStoreQueueAndRankingSettings(
  tenantId: string,
  settings: Partial<StorePerformanceSettings>
): Promise<{ success: boolean; error?: string }> {
  try {
    const payload: Record<string, any> = {
      tenant_id: tenantId,
      updated_at: new Date().toISOString(),
    };
    if (settings.slaMinutes !== undefined) payload.sla_minutes = settings.slaMinutes;
    if (settings.businessHoursStart !== undefined) payload.business_hours_start = settings.businessHoursStart;
    if (settings.businessHoursEnd !== undefined) payload.business_hours_end = settings.businessHoursEnd;
    if (settings.rankingVisibleToSellers !== undefined) payload.ranking_visible_to_sellers = settings.rankingVisibleToSellers;
    if (settings.rankingVisibleDayStart !== undefined) payload.ranking_visible_day_start = settings.rankingVisibleDayStart;
    if (settings.rankingVisibleDayEnd !== undefined) payload.ranking_visible_day_end = settings.rankingVisibleDayEnd;

    const { error } = await supabase
      .from('store_commercial_settings')
      .upsert(payload, { onConflict: 'tenant_id' });
    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function toggleRankingParticipant(
  tenantId: string,
  userId: string,
  participates: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('store_toggle_ranking_participant', {
      p_tenant_id: tenantId,
      p_user_id: userId,
      p_participates: participates,
    });
    if (error) throw error;
    if (!data?.success) {
      return { success: false, error: data?.error || 'Não foi possível atualizar o participante.' };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

