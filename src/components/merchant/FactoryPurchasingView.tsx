import React, { useState, useEffect, useMemo } from 'react';
import {
  Factory,
  Search,
  CheckCircle2,
  Clock,
  Plus,
  Trash2,
  Printer,
  Package,
  X,
  Loader2,
  AlertCircle,
  FileText,
  DollarSign,
} from 'lucide-react';
import { FactoryPurchaseOrder, FactorySubOrder, StoreOrder } from '../../types';
import { fetchStoreOrders } from '../../lib/erpService';
import {
  fetchFactoryPurchaseOrders,
  createFactoryPurchaseOrder,
  updateFactoryPurchaseOrderStatus,
  deleteFactoryPurchaseOrder,
  extractOrderEnvironments,
  calculateSubOrdersTotal,
} from '../../lib/purchasingService';
import { formatCurrency } from '../../lib/formatters';

interface FactoryPurchasingViewProps {
  tenantId: string;
  storeName: string;
  userName?: string;
}

const SUPPLIER_PRESETS = ['Realizze', 'Inusittá', 'Luzitá', 'Italínea', 'Todeschini', 'Outra Fábrica'];
const PAYMENT_METHODS = ['PIX', 'Boleto', 'Boleto Crediário', 'Cartão de Crédito', 'Transferência / TED', 'Depósito', 'Cheque'];

const STATUS_BADGE: Record<FactoryPurchaseOrder['status'], { label: string; cls: string }> = {
  implantado: { label: 'Implantado', cls: 'bg-blue-50 text-blue-800 border-blue-200' },
  faturado: { label: 'Faturado (NF)', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  recebido: { label: 'Recebido', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  cancelado: { label: 'Cancelado', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
};

export const FactoryPurchasingView: React.FC<FactoryPurchasingViewProps> = ({
  tenantId,
  storeName,
  userName,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'implantar' | 'ordens'>('implantar');
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<FactoryPurchaseOrder[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Busca aba Implantar
  const [orderSearch, setOrderSearch] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  // Filtros aba Ordens Implantadas
  const [filterQuery, setFilterQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('todos');

  // Modal de Implantação de Ambiente na Fábrica
  const [implantTarget, setImplantTarget] = useState<{
    order: StoreOrder;
    environmentName: string;
  } | null>(null);
  const [supplierName, setSupplierName] = useState('Realizze');
  const [customSupplier, setCustomSupplier] = useState('');
  const [factoryOrderNumber, setFactoryOrderNumber] = useState('');
  const [factoryCostInput, setFactoryCostInput] = useState('');
  const [subOrders, setSubOrders] = useState<FactorySubOrder[]>([]);
  const [paymentMethod, setPaymentMethod] = useState('PIX');
  const [paymentInstitution, setPaymentInstitution] = useState('');
  const [paymentTermDays, setPaymentTermDays] = useState('0');
  const [deliveryTermDays, setDeliveryTermDays] = useState('30');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState(`Unidade ${storeName}`);
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const loadAll = async () => {
    if (!tenantId || tenantId === 'all') return;
    setIsLoading(true);
    const [ordRes, poRes] = await Promise.all([
      fetchStoreOrders(tenantId),
      fetchFactoryPurchaseOrders(tenantId),
    ]);
    if (ordRes.success) {
      const validOrders = ordRes.orders.filter(
        (o) => !o.cancelledAt && o.contractStatus !== 'cancelado'
      );
      setOrders(validOrders);
      if (!selectedOrderId && validOrders.length > 0) {
        setSelectedOrderId(validOrders[0].uuid || validOrders[0].id);
      }
    }
    if (poRes.success) {
      setPurchaseOrders(poRes.orders);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    loadAll();
  }, [tenantId]);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4000);
  };

  const openImplantModal = (order: StoreOrder, environmentName: string) => {
    setImplantTarget({ order, environmentName });
    setSupplierName('Realizze');
    setCustomSupplier('');
    setFactoryOrderNumber('');
    setFactoryCostInput('');
    setSubOrders([]);
    setPaymentMethod('PIX');
    setPaymentInstitution('');
    setPaymentTermDays('0');
    setDeliveryTermDays('30');
    const defaultDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    setExpectedDeliveryDate(defaultDate);
    setDeliveryAddress(`Endereço da unidade (${storeName})`);
    setNotes('');
  };

  const handleAddSubOrder = () => {
    setSubOrders((prev) => [
      ...prev,
      {
        id: `sub-${Date.now()}-${prev.length}`,
        supplierName: supplierName === 'Outra Fábrica' ? customSupplier || 'Fornecedor' : supplierName,
        factoryOrderNumber: '',
        amount: 0,
      },
    ]);
  };

  const subOrdersTotal = useMemo(() => calculateSubOrdersTotal(subOrders), [subOrders]);

  const effectiveFactoryCost =
    subOrders.length > 0 ? subOrdersTotal : Math.max(0, parseFloat(factoryCostInput.replace(',', '.')) || 0);

  const handleSubmitImplant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!implantTarget) return;

    const resolvedSupplier =
      supplierName === 'Outra Fábrica' ? customSupplier.trim() : supplierName;
    if (!resolvedSupplier) {
      showToast('Informe o nome da fábrica/fornecedor.', 'error');
      return;
    }
    if (!factoryOrderNumber.trim()) {
      showToast('Informe o Nº do Pedido gerado na fábrica.', 'error');
      return;
    }
    if (effectiveFactoryCost <= 0) {
      showToast('Informe o valor de custo real na fábrica.', 'error');
      return;
    }

    const orderUuid = implantTarget.order.uuid || implantTarget.order.id;
    let compiledNotes = notes.trim();
    if (subOrders.length > 0 && !compiledNotes) {
      const lines = subOrders
        .filter((s) => s.factoryOrderNumber.trim())
        .map((s) => `${formatCurrency(s.amount)} - Ped. Fábrica ${s.factoryOrderNumber} (${s.supplierName})`);
      if (lines.length > 0) {
        compiledNotes = `GEROU ${lines.length} FORNECEDORES:\n${lines.join('\n')}\nTOTAL ${formatCurrency(effectiveFactoryCost)}`;
      }
    }

    setIsSaving(true);
    const res = await createFactoryPurchaseOrder({
      tenantId,
      orderId: orderUuid,
      orderNumber: implantTarget.order.orderNumber || implantTarget.order.id,
      environmentName: implantTarget.environmentName,
      supplierName: resolvedSupplier,
      factoryOrderNumber: factoryOrderNumber.trim(),
      subOrders,
      factoryCost: effectiveFactoryCost,
      paymentMethod,
      paymentInstitution,
      paymentTermDays: parseInt(paymentTermDays, 10) || 0,
      expectedDeliveryDate,
      deliveryTermDays: parseInt(deliveryTermDays, 10) || 30,
      deliveryAddress,
      notes: compiledNotes,
      createdByName: userName || 'Gerente de Compras',
    });
    setIsSaving(false);

    if (!res.success) {
      showToast(res.error || 'Falha ao gravar ordem de compra.', 'error');
      return;
    }

    setImplantTarget(null);
    showToast(`Ambiente "${implantTarget.environmentName}" implantado na fábrica (#${factoryOrderNumber.trim()})!`);
    await loadAll();
  };

  const handlePrintPurchaseOrder = (po: FactoryPurchaseOrder) => {
    const win = window.open('', '_blank', 'width=860,height=720');
    if (!win) return;

    const subRows =
      po.subOrders.length > 0
        ? `
      <h3 style="margin:18px 0 8px;font-size:13px;text-transform:uppercase;color:#334155;">Detalhamento de Sub-Fornecedores / Rateio</h3>
      <table style="width:100%;border-collapse:collapse;font-size:12px;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">Fornecedor</th>
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">Nº Pedido Fábrica</th>
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:right;">Valor</th>
          </tr>
        </thead>
        <tbody>
          ${po.subOrders
            .map(
              (s) => `
            <tr>
              <td style="padding:8px;border:1px solid #cbd5e1;">${s.supplierName}</td>
              <td style="padding:8px;border:1px solid #cbd5e1;font-family:monospace;font-weight:bold;">${s.factoryOrderNumber}</td>
              <td style="padding:8px;border:1px solid #cbd5e1;text-align:right;">${formatCurrency(s.amount)}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>`
        : '';

    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Ordem de Compra - Pedido Fábrica ${po.factoryOrderNumber}</title>
          <style>
            body { font-family: Arial, sans-serif; color: #0f172a; padding: 28px; max-width: 820px; margin: auto; }
            .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 18px; }
            .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; font-size: 12px; margin-bottom: 16px; }
            .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; }
            .notes { background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 12px; font-size: 12px; white-space: pre-wrap; margin-top: 14px; }
            @media print { .no-print { display: none; } }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <div style="font-size:18px;font-weight:900;">${storeName}</div>
              <div style="font-size:12px;color:#475569;">Ordem de Compra / Implantação na Fábrica</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:14px;font-weight:900;">Ped. Fábrica: #${po.factoryOrderNumber}</div>
              <div style="font-size:12px;color:#475569;">Ped. Loja: ${po.orderNumber || po.orderId}</div>
            </div>
          </div>

          <div class="grid">
            <div class="box"><strong>Ambiente Implantado:</strong><br/>${po.environmentName}</div>
            <div class="box"><strong>Fábrica / Fornecedor:</strong><br/>${po.supplierName}</div>
            <div class="box"><strong>Pagamento:</strong><br/>${po.paymentMethod || 'PIX'} ${po.paymentInstitution ? `· ${po.paymentInstitution}` : ''} (${po.paymentTermDays} dias)</div>
            <div class="box"><strong>Previsão de Entrega:</strong><br/>${po.expectedDeliveryDate ? po.expectedDeliveryDate.split('-').reverse().join('/') : '—'} (${po.deliveryTermDays} dias)</div>
            <div class="box"><strong>Endereço de Entrega:</strong><br/>${po.deliveryAddress || storeName}</div>
            <div class="box"><strong>Custo Total Fábrica:</strong><br/><span style="font-size:16px;font-weight:900;color:#15803d;">${formatCurrency(po.factoryCost)}</span></div>
          </div>

          ${subRows}

          ${
            po.notes
              ? `<div class="notes"><strong>Observações para Faturamento / Nota Fiscal:</strong><br/>${po.notes}</div>`
              : ''
          }

          <div style="margin-top:24px;font-size:11px;color:#64748b;display:flex;justify-content:space-between;">
            <span>Emitido por: ${po.createdByName || 'Gerente de Compras'}</span>
            <span>Data: ${new Date(po.createdAt).toLocaleString('pt-BR')}</span>
          </div>

          <div class="no-print" style="margin-top:24px;text-align:center;">
            <button onclick="window.print()" style="padding:10px 22px;background:#1B2B48;color:#fff;border:none;border-radius:8px;font-weight:bold;cursor:pointer;">
              Imprimir / Salvar PDF
            </button>
          </div>
        </body>
      </html>
    `);
    win.document.close();
  };

  const filteredOrders = orders.filter((o) => {
    const q = orderSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (o.orderNumber || o.id).toLowerCase().includes(q) ||
      (o.clientName || '').toLowerCase().includes(q) ||
      (o.environment || '').toLowerCase().includes(q)
    );
  });

  const selectedOrder =
    orders.find((o) => (o.uuid || o.id) === selectedOrderId) || filteredOrders[0] || null;

  const filteredPurchaseOrders = purchaseOrders.filter((po) => {
    const q = filterQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (po.orderNumber || '').toLowerCase().includes(q) ||
      po.factoryOrderNumber.toLowerCase().includes(q) ||
      po.supplierName.toLowerCase().includes(q) ||
      po.environmentName.toLowerCase().includes(q) ||
      po.subOrders.some((s) => s.factoryOrderNumber.toLowerCase().includes(q));
    const matchesStatus = filterStatus === 'todos' || po.status === filterStatus;
    return matchesSearch && matchesStatus;
  });

  const totalImplantedCost = filteredPurchaseOrders
    .filter((po) => po.status !== 'cancelado')
    .reduce((acc, po) => acc + po.factoryCost, 0);

  return (
    <div className="space-y-5 text-left">
      {/* Cabeçalho */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center justify-center shrink-0">
            <Factory className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-black text-[#1B2B48]">
              Compras &amp; Implantação na Fábrica
            </h2>
            <p className="text-xs text-slate-500">
              Vincule cada ambiente dos pedidos da loja aos números de pedido da fábrica, rateio de fornecedores e custo real.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl self-start md:self-auto">
          <button
            type="button"
            onClick={() => setActiveSubTab('implantar')}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              activeSubTab === 'implantar'
                ? 'bg-white text-[#1B2B48] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Implantar por Pedido
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('ordens')}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              activeSubTab === 'ordens'
                ? 'bg-white text-[#1B2B48] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Ordens Implantadas ({purchaseOrders.length})
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {isLoading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 flex items-center justify-center gap-2 text-xs font-bold text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" /> Carregando pedidos e ordens de compra...
        </div>
      ) : activeSubTab === 'implantar' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Coluna Esquerda: Lista de Pedidos da Loja */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Buscar Nº Pedido Loja ou Cliente..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold outline-none focus:border-indigo-500"
              />
            </div>

            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {filteredOrders.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">
                  Nenhum pedido ativo encontrado.
                </div>
              ) : (
                filteredOrders.map((ord) => {
                  const ordKey = ord.uuid || ord.id;
                  const envs = extractOrderEnvironments(ord);
                  const linkedPos = purchaseOrders.filter(
                    (po) => po.orderId === ordKey && po.status !== 'cancelado'
                  );
                  const implantedNames = new Set(linkedPos.map((p) => p.environmentName.toLowerCase()));
                  const doneCount = envs.filter((e) => implantedNames.has(e.toLowerCase())).length;
                  const isSelected = selectedOrder && (selectedOrder.uuid || selectedOrder.id) === ordKey;

                  return (
                    <button
                      key={ordKey}
                      type="button"
                      onClick={() => setSelectedOrderId(ordKey)}
                      className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                        isSelected
                          ? 'bg-indigo-50/70 border-indigo-400 shadow-2xs'
                          : 'bg-slate-50/50 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-black text-indigo-700">
                          {ord.orderNumber || ord.id}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                            doneCount >= envs.length && envs.length > 0
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {doneCount}/{envs.length} ambientes
                        </span>
                      </div>
                      <div className="text-xs font-bold text-slate-900 truncate">{ord.clientName}</div>
                      <div className="text-[11px] text-slate-500 truncate">{ord.environment}</div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Coluna Direita: Ambientes do Pedido Selecionado */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            {!selectedOrder ? (
              <div className="text-center py-12 text-xs text-slate-400">
                Selecione um pedido ao lado para implantar os ambientes na fábrica.
              </div>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-black px-2 py-0.5 rounded bg-indigo-100 text-indigo-800">
                        {selectedOrder.orderNumber || selectedOrder.id}
                      </span>
                      <h3 className="text-base font-black text-slate-900">{selectedOrder.clientName}</h3>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Venda Contratada: <strong>{formatCurrency(selectedOrder.contractedValue || selectedOrder.totalValue)}</strong> ·{' '}
                      Etapa ERP: <strong>{selectedOrder.currentStage}</strong>
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase text-slate-500">
                      Ambientes deste Pedido para Implantação
                    </span>
                    <button
                      type="button"
                      onClick={() => openImplantModal(selectedOrder, 'Ambiente Adicional / Complemento')}
                      className="text-xs font-bold text-indigo-700 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Implantar ambiente avulso
                    </button>
                  </div>

                  {extractOrderEnvironments(selectedOrder).map((envName) => {
                    const ordKey = selectedOrder.uuid || selectedOrder.id;
                    const envOrders = purchaseOrders.filter(
                      (po) =>
                        po.orderId === ordKey &&
                        po.status !== 'cancelado' &&
                        po.environmentName.toLowerCase() === envName.toLowerCase()
                    );
                    const isImplanted = envOrders.length > 0;

                    return (
                      <div
                        key={envName}
                        className={`p-4 rounded-2xl border space-y-2.5 ${
                          isImplanted ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50/70 border-slate-200'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Package className={`w-4 h-4 ${isImplanted ? 'text-emerald-600' : 'text-slate-400'}`} />
                            <span className="text-sm font-black text-slate-900">{envName}</span>
                            {isImplanted ? (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                ✓ Implantado ({envOrders.length})
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black">
                                Pendente na Fábrica
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => openImplantModal(selectedOrder, envName)}
                            className="px-3.5 py-2 rounded-xl bg-[#1B2B48] hover:bg-slate-800 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
                          >
                            <Factory className="w-3.5 h-3.5 text-emerald-400" />
                            <span>{isImplanted ? 'Nova O.C. neste ambiente' : 'Implantar na Fábrica'}</span>
                          </button>
                        </div>

                        {envOrders.map((po) => (
                          <div
                            key={po.id}
                            className="bg-white rounded-xl border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <div className="space-y-0.5">
                              <div className="font-bold text-slate-900">
                                {po.supplierName} · Pedido Fábrica <span className="font-mono text-indigo-700">#{po.factoryOrderNumber}</span>
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Custo: <strong className="text-slate-800">{formatCurrency(po.factoryCost)}</strong> ·{' '}
                                {po.paymentMethod || 'PIX'} · Prev. Entrega:{' '}
                                {po.expectedDeliveryDate ? po.expectedDeliveryDate.split('-').reverse().join('/') : '—'}
                              </div>
                              {po.subOrders.length > 0 && (
                                <div className="text-[10px] text-indigo-700 font-semibold">
                                  Sub-fornecedores: {po.subOrders.map((s) => `#${s.factoryOrderNumber} (${formatCurrency(s.amount)})`).join(' + ')}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handlePrintPurchaseOrder(po)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer self-start sm:self-auto"
                            >
                              <Printer className="w-3.5 h-3.5" /> Imprimir O.C.
                            </button>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        /* ABA 2: ORDENS IMPLANTADAS (BUSCA POR Nº LOJA OU Nº FÁBRICA + IMPRESSÃO PARA FATURAMENTO/NF) */
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400">Custo Total Fábrica</span>
                <div className="text-xl font-black text-[#1B2B48] mt-0.5">{formatCurrency(totalImplantedCost)}</div>
              </div>
              <DollarSign className="w-5 h-5 text-indigo-600" />
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400">Ordens Implantadas</span>
                <div className="text-xl font-black text-slate-900 mt-0.5">{filteredPurchaseOrders.length}</div>
              </div>
              <FileText className="w-5 h-5 text-emerald-600" />
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400">Aguardando NF / Recebimento</span>
                <div className="text-xl font-black text-amber-700 mt-0.5">
                  {filteredPurchaseOrders.filter((p) => p.status === 'implantado').length}
                </div>
              </div>
              <Clock className="w-5 h-5 text-amber-500" />
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder="Buscar por Nº Pedido Fábrica, Nº Pedido Loja, Fornecedor ou Ambiente..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold outline-none focus:border-indigo-500"
                />
              </div>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white outline-none"
              >
                <option value="todos">Todos os Status</option>
                <option value="implantado">Implantado</option>
                <option value="faturado">Faturado (NF)</option>
                <option value="recebido">Recebido</option>
                <option value="cancelado">Cancelado</option>
              </select>
            </div>

            {filteredPurchaseOrders.length === 0 ? (
              <div className="text-center py-10 text-xs text-slate-400">
                Nenhuma ordem de compra encontrada com os filtros atuais.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 text-[10px] font-black uppercase text-slate-400">
                      <th className="py-2.5 px-3">Ped. Fábrica</th>
                      <th className="py-2.5 px-3">Ped. Loja</th>
                      <th className="py-2.5 px-3">Ambiente</th>
                      <th className="py-2.5 px-3">Fornecedor</th>
                      <th className="py-2.5 px-3">Previsão</th>
                      <th className="py-2.5 px-3 text-right">Custo Fábrica</th>
                      <th className="py-2.5 px-3 text-center">Status</th>
                      <th className="py-2.5 px-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPurchaseOrders.map((po) => {
                      const badge = STATUS_BADGE[po.status] || STATUS_BADGE.implantado;
                      return (
                        <tr key={po.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-3 font-mono font-black text-indigo-700">
                            #{po.factoryOrderNumber}
                            {po.subOrders.length > 0 && (
                              <div className="text-[10px] font-normal text-slate-500">
                                +{po.subOrders.length} sub-pedido(s)
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 font-mono font-bold text-slate-700">
                            {po.orderNumber || po.orderId}
                          </td>
                          <td className="py-3 px-3 font-bold text-slate-900">
                            {po.environmentName}
                            {po.notes && (
                              <div className="text-[10px] font-normal text-slate-500 max-w-xs truncate" title={po.notes}>
                                {po.notes}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-slate-700">{po.supplierName}</td>
                          <td className="py-3 px-3 text-slate-500">
                            {po.expectedDeliveryDate ? po.expectedDeliveryDate.split('-').reverse().join('/') : '—'}
                          </td>
                          <td className="py-3 px-3 text-right font-black text-slate-900">
                            {formatCurrency(po.factoryCost)}
                          </td>
                          <td className="py-3 px-3 text-center">
                            <select
                              value={po.status}
                              onChange={async (e) => {
                                const next = e.target.value as FactoryPurchaseOrder['status'];
                                const r = await updateFactoryPurchaseOrderStatus(po.id, next);
                                if (r.success) {
                                  setPurchaseOrders((prev) =>
                                    prev.map((item) => (item.id === po.id ? { ...item, status: next } : item))
                                  );
                                }
                              }}
                              className={`px-2 py-1 rounded-lg border text-[10px] font-black outline-none cursor-pointer ${badge.cls}`}
                            >
                              <option value="implantado">Implantado</option>
                              <option value="faturado">Faturado (NF)</option>
                              <option value="recebido">Recebido</option>
                              <option value="cancelado">Cancelado</option>
                            </select>
                          </td>
                          <td className="py-3 px-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handlePrintPurchaseOrder(po)}
                                className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                                title="Imprimir Ordem de Compra / PDF"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!window.confirm(`Remover ordem de compra #${po.factoryOrderNumber}?`)) return;
                                  const r = await deleteFactoryPurchaseOrder(po.id);
                                  if (r.success) {
                                    setPurchaseOrders((prev) => prev.filter((item) => item.id !== po.id));
                                  }
                                }}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Excluir O.C."
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Implantar Ambiente na Fábrica */}
      {implantTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-6 py-4 bg-[#1B2B48] text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black">
                  Implantar na Fábrica — {implantTarget.environmentName}
                </h3>
                <p className="text-[11px] text-slate-300">
                  Pedido Loja: {implantTarget.order.orderNumber || implantTarget.order.id} · Cliente: {implantTarget.order.clientName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImplantTarget(null)}
                className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitImplant} className="p-6 space-y-4 overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                    Fábrica / Fornecedor *
                  </label>
                  <select
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-bold bg-white outline-none focus:border-indigo-500"
                  >
                    {SUPPLIER_PRESETS.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>

                {supplierName === 'Outra Fábrica' ? (
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                      Nome da Fábrica *
                    </label>
                    <input
                      type="text"
                      required
                      value={customSupplier}
                      onChange={(e) => setCustomSupplier(e.target.value)}
                      placeholder="Digite o nome da fábrica..."
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-bold bg-white outline-none focus:border-indigo-500"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                      Nº Pedido na Fábrica (Principal) *
                    </label>
                    <input
                      type="text"
                      required
                      value={factoryOrderNumber}
                      onChange={(e) => setFactoryOrderNumber(e.target.value)}
                      placeholder="Ex: 712016"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-mono font-black bg-white outline-none focus:border-indigo-500"
                    />
                  </div>
                )}
              </div>

              {supplierName === 'Outra Fábrica' && (
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                    Nº Pedido na Fábrica (Principal) *
                  </label>
                  <input
                    type="text"
                    required
                    value={factoryOrderNumber}
                    onChange={(e) => setFactoryOrderNumber(e.target.value)}
                    placeholder="Ex: 712016"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-mono font-black bg-white outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {/* Sub-fornecedores / Rateio (quando 1 ambiente gera 2+ fornecedores no Manager) */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-black uppercase text-slate-800 block">
                      Rateio por Sub-Fornecedores (Opcional)
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Se a fábrica dividiu este ambiente em vários pedidos/notas (ex: Inusittá + Ateliê), adicione cada um abaixo para somar automático.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddSubOrder}
                    className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Sub-pedido
                  </button>
                </div>

                {subOrders.map((sub, idx) => (
                  <div key={sub.id} className="grid grid-cols-12 gap-2 items-center bg-white p-2 rounded-xl border border-slate-200">
                    <div className="col-span-4">
                      <input
                        type="text"
                        value={sub.supplierName}
                        onChange={(e) =>
                          setSubOrders((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, supplierName: e.target.value } : it))
                          )
                        }
                        placeholder="Fornecedor"
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold"
                      />
                    </div>
                    <div className="col-span-4">
                      <input
                        type="text"
                        value={sub.factoryOrderNumber}
                        onChange={(e) =>
                          setSubOrders((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, factoryOrderNumber: e.target.value } : it))
                          )
                        }
                        placeholder="Nº Ped. Fábrica"
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-mono font-bold"
                      />
                    </div>
                    <div className="col-span-3">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={sub.amount || ''}
                        onChange={(e) =>
                          setSubOrders((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, amount: parseFloat(e.target.value) || 0 } : it))
                          )
                        }
                        placeholder="Valor R$"
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-black"
                      />
                    </div>
                    <div className="col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setSubOrders((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}

                <div className="pt-1">
                  <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                    Valor Total Pago na Fábrica (R$) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    disabled={subOrders.length > 0}
                    value={subOrders.length > 0 ? subOrdersTotal : factoryCostInput}
                    onChange={(e) => setFactoryCostInput(e.target.value)}
                    placeholder="Ex: 19209.31"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-black text-emerald-800 bg-white outline-none focus:border-indigo-500 disabled:bg-emerald-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                    Forma de Pagamento
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold bg-white"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>{pm}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                    Instituição / CNPJ Conta
                  </label>
                  <input
                    type="text"
                    value={paymentInstitution}
                    onChange={(e) => setPaymentInstitution(e.target.value)}
                    placeholder="Ex: 60.760.028/0001-58 (1x)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                    Prazo Pagto (dias)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={paymentTermDays}
                    onChange={(e) => setPaymentTermDays(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                    Previsão Entrega
                  </label>
                  <input
                    type="date"
                    value={expectedDeliveryDate}
                    onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                    Prazo Entrega (dias)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={deliveryTermDays}
                    onChange={(e) => setDeliveryTermDays(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                    Endereço Entrega
                  </label>
                  <input
                    type="text"
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-medium"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                  Observações para Faturamento / Nota Fiscal
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex: Gerou 2 fornecedores (R$ 989,42 - Ped. 712013 | R$ 18.219,89 - Ped. 712016) - Total R$ 19.209,31"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setImplantTarget(null)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2.5 rounded-xl bg-[#439346] hover:bg-[#387F3B] disabled:opacity-50 text-white font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>Gerar Ordem de Compra</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

