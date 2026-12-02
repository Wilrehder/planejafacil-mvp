import { supabase } from './supabase';

export type CalendarEventKind =
  | 'visita'
  | 'entrega'
  | 'montagem'
  | 'assistencia'
  | 'aniversario_cliente'
  | 'aniversario_equipe'
  | 'conta_pagar';

export type LogisticsPeriod = 'manha' | 'tarde' | 'comercial';

export const PERIOD_LABELS: Record<string, string> = {
  manha: 'Manhã',
  tarde: 'Tarde',
  comercial: 'Horário Comercial',
};

export interface UnifiedCalendarEvent {
  id: string;
  kind: CalendarEventKind;
  title: string;
  date: string; // 'YYYY-MM-DD'
  startTime?: string | null;
  endTime?: string | null;
  period?: string | null;
  clientName?: string | null;
  phone?: string | null;
  notes?: string | null;
  assignedUserId?: string | null;
  assignedUserName?: string | null;
  orderId?: string | null;
  orderNumber?: string | null;
  leadAssignmentId?: string | null;
  amount?: number;
  expenseType?: 'fixo' | 'variavel';
  status?: 'pendente' | 'pago' | 'atrasado';
}

/**
 * Monta link funcional do WhatsApp com mensagem personalizada de aniversário
 */
export function buildBirthdayWhatsAppUrl(
  phone: string,
  clientName: string,
  storeName: string = 'nossa equipe'
): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '';
  const withCountry = digits.startsWith('55') ? digits : `55${digits}`;
  const firstName = (clientName || 'Cliente').trim().split(' ')[0];
  const message = `Olá ${firstName}! 🎉 A equipe da ${storeName} deseja um feliz aniversário, com muita saúde e realizações! Conte sempre conosco.`;
  return `https://wa.me/${withCountry}?text=${encodeURIComponent(message)}`;
}

export async function fetchStoreCalendarFeed(
  tenantId: string,
  month: string
): Promise<{ success: boolean; events: UnifiedCalendarEvent[]; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('get_store_calendar_feed', {
      p_tenant_id: tenantId,
      p_month: month,
    });
    if (error) throw error;
    if (!data?.success) {
      return { success: false, events: [], error: data?.error || 'Erro ao carregar agenda.' };
    }
    return {
      success: true,
      events: (data.events || []).map((e: any) => ({
        ...e,
        amount: e.amount !== undefined ? Number(e.amount) : undefined,
      })),
    };
  } catch (err: any) {
    console.error('[calendarService] Erro ao carregar feed da agenda:', err);
    return { success: false, events: [], error: err.message };
  }
}

export async function createCalendarVisitEvent(params: {
  tenantId: string;
  title: string;
  clientName?: string;
  eventDate: string;
  startTime?: string;
  notes?: string;
  assignedUserId?: string;
  leadAssignmentId?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const { data: userRes } = await supabase.auth.getUser();
    const uid = userRes?.user?.id || null;

    const { error } = await supabase.from('store_calendar_events').insert({
      tenant_id: params.tenantId,
      event_type: 'visita',
      title: params.title.trim(),
      client_name: params.clientName?.trim() || null,
      event_date: params.eventDate,
      start_time: params.startTime || null,
      notes: params.notes?.trim() || null,
      assigned_user_id: params.assignedUserId || uid,
      lead_assignment_id: params.leadAssignmentId || null,
      created_by: uid,
    });
    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    console.error('[calendarService] Erro ao criar agendamento:', err);
    return { success: false, error: err.message };
  }
}

export async function deleteCalendarVisitEvent(eventId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from('store_calendar_events')
      .delete()
      .eq('id', eventId);
    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function scheduleOrderLogistics(params: {
  orderId: string;
  deliveryDate?: string | null;
  deliveryPeriod?: LogisticsPeriod | null;
  assemblyDate?: string | null;
  assemblyPeriod?: LogisticsPeriod | null;
}): Promise<{ success: boolean; orderNumber?: string; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('schedule_order_logistics', {
      p_order_id: params.orderId,
      p_delivery_date: params.deliveryDate || null,
      p_delivery_period: params.deliveryPeriod || null,
      p_assembly_date: params.assemblyDate || null,
      p_assembly_period: params.assemblyPeriod || null,
    });
    if (error) throw error;
    if (!data?.success) {
      return { success: false, error: data?.error || 'Não foi possível salvar agendamento.' };
    }
    return { success: true, orderNumber: data.orderNumber };
  } catch (err: any) {
    console.error('[calendarService] Erro ao agendar entrega/montagem:', err);
    return { success: false, error: err.message };
  }
}

