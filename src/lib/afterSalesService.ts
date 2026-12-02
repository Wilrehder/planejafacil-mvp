import { supabase } from './supabase';
import { TechnicalAssistance } from '../types';

export async function listTechnicalAssistances(
  tenantId: string,
  orderId?: string
): Promise<{ success: boolean; items: TechnicalAssistance[]; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('list_order_technical_assistances', {
      p_tenant_id: tenantId,
      p_order_id: orderId || null,
    });
    if (error) throw error;
    if (!data?.success) {
      return { success: false, items: [], error: data?.error || 'Erro ao carregar assistências.' };
    }
    return {
      success: true,
      items: (data.items || []).map((item: any) => ({
        ...item,
        assemblerCost: Number(item.assemblerCost) || 0,
      })),
    };
  } catch (err: any) {
    console.warn('[afterSalesService] Erro ao listar assistências técnicas:', err);
    return { success: false, items: [], error: err?.message };
  }
}

export async function upsertTechnicalAssistance(params: {
  tenantId: string;
  orderId: string;
  complaintDate: string;
  problemDescription: string;
  scheduledDate?: string | null;
  assemblerUserId?: string | null;
  assemblerName?: string | null;
  assemblerCost?: number;
  serviceNotes?: string | null;
  status?: 'aberta' | 'agendada' | 'concluida' | 'cancelada';
  assistanceId?: string | null;
}): Promise<{ success: boolean; id?: string; expenseCreated?: boolean; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('upsert_order_technical_assistance', {
      p_tenant_id: params.tenantId,
      p_order_id: params.orderId,
      p_complaint_date: params.complaintDate,
      p_problem_description: params.problemDescription.trim(),
      p_scheduled_date: params.scheduledDate || null,
      p_assembler_user_id: params.assemblerUserId || null,
      p_assembler_name: params.assemblerName?.trim() || null,
      p_assembler_cost: Number(params.assemblerCost) || 0,
      p_service_notes: params.serviceNotes?.trim() || null,
      p_status: params.status || (params.scheduledDate ? 'agendada' : 'aberta'),
      p_assistance_id: params.assistanceId || null,
    });
    if (error) throw error;
    if (!data?.success) {
      return { success: false, error: data?.error || 'Não foi possível salvar a assistência.' };
    }
    return {
      success: true,
      id: data.id,
      expenseCreated: !!data.expenseCreated,
    };
  } catch (err: any) {
    console.error('[afterSalesService] Erro ao salvar assistência técnica:', err);
    return { success: false, error: err?.message || 'Erro ao salvar assistência técnica.' };
  }
}

