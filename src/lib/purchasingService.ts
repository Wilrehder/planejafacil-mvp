import { supabase } from './supabase';
import type { FactoryPurchaseOrder, FactorySubOrder, StoreOrder } from '../types';

/**
 * Extrai a lista individualizada de ambientes de um pedido para implantação fracionada na fábrica.
 */
export function extractOrderEnvironments(order: Pick<StoreOrder, 'environment' | 'commercialProposal'>): string[] {
  const promobEnvs = order.commercialProposal?.promobEnvironments;
  if (Array.isArray(promobEnvs) && promobEnvs.length > 0) {
    const names = promobEnvs
      .map((e) => (e.name || '').trim())
      .filter((n) => n.length > 0);
    if (names.length > 0) {
      return Array.from(new Set(names));
    }
  }

  const raw = (order.environment || '').trim();
  if (!raw) return ['Projeto Completo'];

  const parts = raw
    .split(/[,+/|;&]+/g)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  return parts.length > 0 ? Array.from(new Set(parts)) : [raw];
}

/**
 * Soma os valores de múltiplos sub-fornecedores/pedidos dentro de um mesmo ambiente.
 */
export function calculateSubOrdersTotal(subOrders: Pick<FactorySubOrder, 'amount'>[]): number {
  if (!Array.isArray(subOrders) || subOrders.length === 0) return 0;
  const total = subOrders.reduce((acc, item) => acc + Math.max(0, Number(item.amount) || 0), 0);
  return Math.round(total * 100) / 100;
}

function mapPurchaseOrderRow(raw: any): FactoryPurchaseOrder {
  const subOrdersRaw = Array.isArray(raw.sub_orders) ? raw.sub_orders : [];
  return {
    id: raw.id,
    tenantId: raw.tenant_id,
    orderId: raw.order_id,
    orderNumber: raw.order_number || undefined,
    environmentName: raw.environment_name,
    supplierName: raw.supplier_name,
    factoryOrderNumber: raw.factory_order_number,
    subOrders: subOrdersRaw.map((s: any, idx: number) => ({
      id: s.id || `sub-${idx}`,
      supplierName: s.supplierName || s.supplier_name || raw.supplier_name,
      factoryOrderNumber: s.factoryOrderNumber || s.factory_order_number || '',
      amount: Number(s.amount) || 0,
    })),
    factoryCost: Number(raw.factory_cost) || 0,
    paymentMethod: raw.payment_method || undefined,
    paymentInstitution: raw.payment_institution || undefined,
    paymentTermDays: Number(raw.payment_term_days) || 0,
    expectedDeliveryDate: raw.expected_delivery_date || undefined,
    deliveryTermDays: Number(raw.delivery_term_days) || 30,
    deliveryAddress: raw.delivery_address || undefined,
    notes: raw.notes || undefined,
    status: (raw.status || 'implantado') as FactoryPurchaseOrder['status'],
    createdBy: raw.created_by || undefined,
    createdByName: raw.created_by_name || undefined,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at || undefined,
  };
}

export async function fetchFactoryPurchaseOrders(
  tenantId: string,
  orderId?: string
): Promise<{ success: boolean; orders: FactoryPurchaseOrder[]; error?: string }> {
  try {
    let query = supabase
      .from('factory_purchase_orders')
      .select('*')
      .order('created_at', { ascending: false });

    if (tenantId && tenantId !== 'all') {
      query = query.eq('tenant_id', tenantId);
    }
    if (orderId) {
      query = query.eq('order_id', orderId);
    }

    const { data, error } = await query;
    if (error) throw error;

    return {
      success: true,
      orders: (data || []).map(mapPurchaseOrderRow),
    };
  } catch (err: any) {
    console.error('[purchasingService] Erro ao carregar ordens de compra da fábrica:', err);
    return { success: false, orders: [], error: err?.message || 'Erro ao carregar ordens de compra.' };
  }
}

export async function createFactoryPurchaseOrder(payload: {
  tenantId: string;
  orderId: string;
  orderNumber?: string;
  environmentName: string;
  supplierName: string;
  factoryOrderNumber: string;
  subOrders?: FactorySubOrder[];
  factoryCost: number;
  paymentMethod?: string;
  paymentInstitution?: string;
  paymentTermDays?: number;
  expectedDeliveryDate?: string;
  deliveryTermDays?: number;
  deliveryAddress?: string;
  notes?: string;
  createdByName?: string;
}): Promise<{ success: boolean; purchaseOrder?: FactoryPurchaseOrder; error?: string }> {
  try {
    const { data: userRes } = await supabase.auth.getUser();
    const uid = userRes?.user?.id || null;

    const cleanSubs = (payload.subOrders || []).filter(
      (s) => s.factoryOrderNumber.trim().length > 0 || Number(s.amount) > 0
    );
    const effectiveCost =
      cleanSubs.length > 0 ? calculateSubOrdersTotal(cleanSubs) : Math.max(0, Number(payload.factoryCost) || 0);

    const { data, error } = await supabase
      .from('factory_purchase_orders')
      .insert({
        tenant_id: payload.tenantId,
        order_id: payload.orderId,
        order_number: payload.orderNumber || null,
        environment_name: payload.environmentName.trim(),
        supplier_name: payload.supplierName.trim(),
        factory_order_number: payload.factoryOrderNumber.trim(),
        sub_orders: cleanSubs,
        factory_cost: effectiveCost,
        payment_method: payload.paymentMethod || 'PIX',
        payment_institution: payload.paymentInstitution?.trim() || null,
        payment_term_days: Number(payload.paymentTermDays) || 0,
        expected_delivery_date: payload.expectedDeliveryDate || null,
        delivery_term_days: Number(payload.deliveryTermDays) || 30,
        delivery_address: payload.deliveryAddress?.trim() || null,
        notes: payload.notes?.trim() || null,
        status: 'implantado',
        created_by: uid,
        created_by_name: payload.createdByName || 'Gerente de Compras',
      })
      .select()
      .single();

    if (error) throw error;

    await supabase.from('order_audit_logs').insert({
      order_id: payload.orderId,
      tenant_id: payload.tenantId,
      user_id: uid,
      user_name: payload.createdByName || 'Gerente de Compras',
      user_role: 'store_purchasing',
      action_message: `Ordem de Compra implantada na fábrica (${payload.supplierName.trim()}) — Ambiente: ${payload.environmentName.trim()} | Pedido Fábrica: #${payload.factoryOrderNumber.trim()} | Custo: R$ ${effectiveCost.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
    });

    return { success: true, purchaseOrder: mapPurchaseOrderRow(data) };
  } catch (err: any) {
    console.error('[purchasingService] Erro ao implantar ordem de compra:', err);
    return { success: false, error: err?.message || 'Erro ao salvar ordem de compra da fábrica.' };
  }
}

export async function updateFactoryPurchaseOrderStatus(
  id: string,
  status: FactoryPurchaseOrder['status']
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from('factory_purchase_orders')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', id);

    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro ao atualizar status da ordem de compra.' };
  }
}

export async function deleteFactoryPurchaseOrder(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from('factory_purchase_orders')
      .delete()
      .eq('id', id);

    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro ao excluir ordem de compra.' };
  }
}

