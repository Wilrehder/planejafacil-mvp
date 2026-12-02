import { supabase } from './supabase';
import type { EmployeeProfile, StoreUserRole } from '../types';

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
  monthlyGoal: number;
  commissionPct: number;
  leadsCount: number;
  quotedCount: number;
  quotedValue: number;
  closedCount: number;
  closedValue: number;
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
        settings: data.settings,
        sellers: (data.sellers || []).map((s: any) => ({
          ...s,
          monthlyGoal: Number(s.monthlyGoal) || 0,
          commissionPct: Number(s.commissionPct) || 0,
          leadsCount: Number(s.leadsCount) || 0,
          quotedCount: Number(s.quotedCount) || 0,
          quotedValue: Number(s.quotedValue) || 0,
          closedCount: Number(s.closedCount) || 0,
          closedValue: Number(s.closedValue) || 0,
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

