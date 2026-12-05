import React, { useState, useEffect } from 'react';
import { 
  X, 
  FileText, 
  Printer, 
  Download, 
  QrCode, 
  Copy, 
  Check, 
  ExternalLink, 
  CheckCircle2, 
  Clock, 
  ShieldCheck, 
  Loader2, 
  Edit3, 
  Save, 
  AlertCircle,
  Building2,
  Calendar,
  DollarSign,
  AlertTriangle,
  Layers,
  CreditCard,
  MapPin,
  Phone,
  Mail,
  User,
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  Upload,
  Image as ImageIcon,
  MessageSquare
} from 'lucide-react';
import { Order, StoreContractTemplate, ContractClause, PaymentAllocation } from '../../types';
import { 
  fetchStoreContractTemplate, 
  generateContractPdfBlob, 
  downloadContractPdf, 
  getContractSigningUrl, 
  generateContractQrCodeDataUrl,
  saveOrderContractVersion,
  uploadStoreContractLogo,
  createEmptyContractClause,
  renumberContractClauses,
  formatBusinessDays
} from '../../lib/customerContractService';
import { STORE_ID_TO_TENANT_UUID } from '../../lib/crmService';

interface CustomerContractModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: Partial<Order>;
  lead?: any;
  onContractIssued?: () => void;
}

export const CustomerContractModal: React.FC<CustomerContractModalProps> = ({
  isOpen,
  onClose,
  order,
  lead,
  onContractIssued
}) => {
  const [activeTab, setActiveTab] = useState<'preview' | 'sign_digital' | 'edit_clauses'>('preview');
  const [template, setTemplate] = useState<StoreContractTemplate | null>(null);
  const [editableClauses, setEditableClauses] = useState<ContractClause[]>([]);
  const [loading, setLoading] = useState(true);
  const [qrCodeUrl, setQrCodeUrl] = useState<string>('');
  const [signingUrl, setSigningUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);

  // Campos editáveis de dados da loja e do pedido para revisão
  const [storeCompanyName, setStoreCompanyName] = useState('');
  const [storeTradeName, setStoreTradeName] = useState('');
  const [storeCnpj, setStoreCnpj] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [storePhone, setStorePhone] = useState('');
  const [storeEmail, setStoreEmail] = useState('');
  const [storeLogoUrl, setStoreLogoUrl] = useState('');
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [storeDeliveryDays, setStoreDeliveryDays] = useState(45);
  const [orderNotes, setOrderNotes] = useState('');
  const [isSavingVersion, setIsSavingVersion] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [saveErrorMsg, setSaveErrorMsg] = useState<string | null>(null);

  const tenantId = order.storeId ? (STORE_ID_TO_TENANT_UUID[order.storeId] || order.storeId) : 'b1010000-0000-0000-0000-000000000001';
  const orderId = (order as any)?.uuid || order.id;
  const contractToken = order.contractToken || (order as any)?.contract_token || `ctk_${orderId || Date.now()}`;
  const isAlreadySigned = order.contractStatus === 'assinado' || (order as any)?.contract_status === 'assinado';

  useEffect(() => {
    if (isOpen) {
      setLoading(true);
      fetchStoreContractTemplate(tenantId).then(async (tpl) => {
        const currentSnap = (order as any)?.contract_snapshot || (order as any)?.contractSnapshot;
        const resolvedClauses = Array.isArray(currentSnap?.clauses) && currentSnap.clauses.length > 0
          ? currentSnap.clauses
          : (Array.isArray(tpl.clauses) ? tpl.clauses : []);

        setTemplate(tpl);
        setEditableClauses(resolvedClauses);

        // Preenche campos de edição
        setStoreCompanyName(tpl.companyName || currentSnap?.contractor?.companyName || '');
        setStoreTradeName(tpl.tradeName || tpl.companyName || currentSnap?.contractor?.tradeName || '');
        setStoreCnpj(tpl.cnpj || currentSnap?.contractor?.cnpj || '');
        setStoreAddress(tpl.address || currentSnap?.contractor?.address || '');
        setStorePhone(tpl.phone || currentSnap?.contractor?.phone || '');
        setStoreEmail(tpl.email || currentSnap?.contractor?.email || '');
        setStoreLogoUrl(tpl.logoUrl || currentSnap?.contractor?.logoUrl || '');
        setStoreDeliveryDays(tpl.defaultDeliveryDays || 45);
        setOrderNotes(
          currentSnap?.delivery?.observations ||
          (order as any)?.orderNotes ||
          (order as any)?.order_notes ||
          (order as any)?.commercialProposal?.observations ||
          ''
        );

        const url = getContractSigningUrl(contractToken);
        setSigningUrl(url);

        const qr = await generateContractQrCodeDataUrl(url);
        setQrCodeUrl(qr);

        setLoading(false);
      });
    } else {
      if (previewPdfUrl) {
        URL.revokeObjectURL(previewPdfUrl);
        setPreviewPdfUrl(null);
      }
    }
  }, [isOpen, tenantId, contractToken]);

  if (!isOpen) return null;

  // Snapshot ou dados mapeados
  const snapshot = (order as any)?.contract_snapshot || (order as any)?.contractSnapshot;
  const clientName = snapshot?.customer?.name || lead?.name || order.clientName || 'Cliente';
  const clientCpf = snapshot?.customer?.cpf || lead?.cpf || order.clientCpf || 'Não informado';
  const clientRg = snapshot?.customer?.rg || lead?.rg || (order as any)?.clientRg || 'Não informado';
  const clientPhone = snapshot?.customer?.phone || lead?.phone || order.phone || 'Não informado';
  const clientEmail = snapshot?.customer?.email || lead?.email || (order as any)?.clientEmail || 'Não informado';
  const billingAddr = snapshot?.customer?.billingAddress || lead?.billingAddress || order.billingAddress || 'Não informado';
  const installAddr = snapshot?.customer?.installationAddress || lead?.installationAddress || order.installationAddress || billingAddr;
  const sellerName = snapshot?.contractor?.sellerName || (order as any)?.sellerName || (order as any)?.seller_name || 'Consultor Comercial';

  const orderNum = order.orderNumber || (order as any)?.order_number || '#PED-1000';
  const totalValue = snapshot?.financials?.finalContractedValue || order.contractedValue || order.totalValue || (order as any)?.commercialProposal?.finalOrderTotal || 0;
  const grossSubtotal = snapshot?.financials?.subtotalGross || (order as any)?.commercialProposal?.subtotalGross || totalValue;
  const discountAmount = snapshot?.financials?.discountAmount || (order as any)?.commercialProposal?.discountAmount || 0;
  const discountPct = snapshot?.financials?.discountPct || (order as any)?.commercialProposal?.discountPct || 0;
  const subtotalAfterDiscount = snapshot?.financials?.subtotalAfterDiscount || (grossSubtotal - discountAmount);
  const paymentFeeAmount = snapshot?.financials?.paymentFeeAmount || (order as any)?.commercialProposal?.paymentFeeAmount || 0;
  const paymentAllocations: PaymentAllocation[] = snapshot?.financials?.paymentAllocations || (order as any)?.paymentAllocations || (order as any)?.commercialProposal?.paymentAllocations || [];

  const promobProjectName = snapshot?.products?.promobProjectName || (order as any)?.commercialProposal?.promobProjectName || order.environment || 'Projeto Planejado Sob Medida';
  const promobFileName = snapshot?.products?.promobFileName || (order as any)?.commercialProposal?.promobFileName || '';
  const promobValue = snapshot?.products?.promobValue ?? ((order as any)?.commercialProposal?.promobValue || (totalValue - (snapshot?.products?.conventionalTotal || 0)));
  const conventionalItems = snapshot?.products?.conventionalItems || (order as any)?.commercialProposal?.conventionalItems || [];
  const simulationEnvironments = snapshot?.products?.simulationEnvironments || [];
  const rawDeliveryDays = snapshot?.delivery?.deliveryDays || lead?.desiredDeadline || (template?.defaultDeliveryDays ? `${template.defaultDeliveryDays} dias úteis` : '45 dias úteis');
  const deliveryDays = formatBusinessDays(rawDeliveryDays);

  const hasMissingStoreData = !storeCnpj.trim() || !storeAddress.trim();

  const formatBRL = (val: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 }).format(val || 0);
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(signingUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const buildEffectiveTemplate = (): StoreContractTemplate => ({
    tenantId,
    companyName: storeCompanyName || template?.companyName || '',
    tradeName: storeTradeName || storeCompanyName || template?.tradeName || '',
    cnpj: storeCnpj || template?.cnpj || '',
    address: storeAddress || template?.address || '',
    phone: storePhone || template?.phone || '',
    email: storeEmail || template?.email || '',
    logoUrl: storeLogoUrl || template?.logoUrl || '',
    defaultDeliveryDays: Number(storeDeliveryDays) || template?.defaultDeliveryDays || 45,
    clauses: renumberContractClauses(editableClauses),
  });

  const handleDownloadPdf = async () => {
    try {
      setIsExporting(true);
      await downloadContractPdf({
        order: { ...order, orderNotes: orderNotes.trim() } as any,
        template: buildEffectiveTemplate(),
        lead,
        signingUrl,
        qrCodeDataUrl: qrCodeUrl
      }, `CONTRATO_${orderNum}.pdf`);
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrint = async () => {
    try {
      setIsExporting(true);
      const blob = await generateContractPdfBlob({
        order: { ...order, orderNotes: orderNotes.trim() } as any,
        template: buildEffectiveTemplate(),
        lead,
        signingUrl,
        qrCodeDataUrl: qrCodeUrl
      });
      const url = URL.createObjectURL(blob);
      const win = window.open(url, '_blank');
      if (win) {
        win.focus();
        setTimeout(() => win.print(), 1000);
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleModalLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsUploadingLogo(true);
    setSaveErrorMsg(null);
    const res = await uploadStoreContractLogo(tenantId, file);
    setIsUploadingLogo(false);
    if (!res.success || !res.url) {
      setSaveErrorMsg(res.error || 'Erro ao enviar foto da loja.');
      return;
    }
    setStoreLogoUrl(res.url);
    setTemplate((prev) => prev ? { ...prev, logoUrl: res.url } : null);
  };

  const handleAddModalClause = () => {
    setEditableClauses((prev) => renumberContractClauses([...prev, createEmptyContractClause(prev.length + 1)]));
  };

  const handleRemoveModalClause = (idx: number) => {
    setEditableClauses((prev) => renumberContractClauses(prev.filter((_, i) => i !== idx)));
  };

  const handleMoveModalClause = (idx: number, direction: 'up' | 'down') => {
    setEditableClauses((prev) => {
      const list = [...prev];
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= list.length) return prev;
      const temp = list[idx];
      list[idx] = list[targetIdx];
      list[targetIdx] = temp;
      return renumberContractClauses(list);
    });
  };

  const handleSaveContractVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderId) {
      setSaveErrorMsg('Identificador do pedido ausente.');
      return;
    }

    setIsSavingVersion(true);
    setSaveSuccessMsg(null);
    setSaveErrorMsg(null);

    const normalizedClauses = renumberContractClauses(
      editableClauses.filter((c) => (c.title || '').trim().length > 0 || (c.text || '').trim().length > 0)
    );

    const res = await saveOrderContractVersion(orderId, {
      clauses: normalizedClauses,
      storeData: {
        companyName: storeCompanyName.trim() || template?.companyName,
        tradeName: storeTradeName.trim() || storeCompanyName.trim() || template?.tradeName,
        cnpj: storeCnpj.trim(),
        address: storeAddress.trim(),
        phone: storePhone.trim(),
        email: storeEmail.trim(),
        logoUrl: storeLogoUrl.trim(),
        defaultDeliveryDays: Number(storeDeliveryDays) || 45
      },
      orderNotes: orderNotes.trim()
    });

    setIsSavingVersion(false);

    if (!res.success) {
      setSaveErrorMsg(res.error || 'Erro ao consolidar versão contratual.');
    } else {
      setEditableClauses(normalizedClauses);
      setSaveSuccessMsg(`Versão v${res.contractVersion || 1} consolidada com sucesso no Supabase!`);
      // Atualizar template local
      setTemplate((prev) => prev ? ({
        ...prev,
        companyName: storeCompanyName,
        tradeName: storeTradeName,
        cnpj: storeCnpj,
        address: storeAddress,
        phone: storePhone,
        email: storeEmail,
        logoUrl: storeLogoUrl,
        defaultDeliveryDays: Number(storeDeliveryDays) || 45,
        clauses: normalizedClauses
      }) : null);

      if (onContractIssued) {
        onContractIssued();
      }
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col max-h-[92vh] animate-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="p-5 bg-[#1B2B48] text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center font-bold">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="font-extrabold text-base text-white">Contrato Comercial Definitivo</h3>
                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                  isAlreadySigned 
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                    : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                }`}>
                  {isAlreadySigned ? '✓ Assinado Digitalmente' : 'Pendente de Assinatura'}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Pedido <span className="font-bold text-white">{orderNum}</span> • Cliente: <span className="font-semibold text-white">{clientName}</span> • Total: <span className="text-emerald-400 font-bold">{formatBRL(totalValue)}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Abas Superiores */}
        <div className="flex items-center bg-slate-100 border-b border-slate-200 text-xs font-semibold px-4 pt-2">
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            className={`px-4 py-2.5 rounded-t-xl transition-colors cursor-pointer flex items-center space-x-2 ${
              activeTab === 'preview' 
                ? 'bg-white text-slate-900 font-bold border-t border-x border-slate-200' 
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="w-4 h-4 text-emerald-600" />
            <span>Visualizar Contrato Completo</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('sign_digital')}
            className={`px-4 py-2.5 rounded-t-xl transition-colors cursor-pointer flex items-center space-x-2 ${
              activeTab === 'sign_digital' 
                ? 'bg-white text-slate-900 font-bold border-t border-x border-slate-200' 
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <QrCode className="w-4 h-4 text-slate-700" />
            <span>Assinatura Digital (Link / QR Code)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('edit_clauses')}
            className={`px-4 py-2.5 rounded-t-xl transition-colors cursor-pointer flex items-center space-x-2 ${
              activeTab === 'edit_clauses' 
                ? 'bg-white text-slate-900 font-bold border-t border-x border-slate-200' 
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Edit3 className="w-4 h-4 text-blue-600" />
            <span>Revisar Dados da Loja & Cláusulas</span>
          </button>
        </div>

        {/* Conteúdo da Aba */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5 text-xs text-slate-800">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 space-y-3">
              <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
              <p className="text-slate-500 font-semibold">Carregando dados e modelo do contrato...</p>
            </div>
          ) : (
            <>
              {/* ABA 1: PREVIEW DO CONTRATO */}
              {activeTab === 'preview' && (
                <div className="space-y-5">
                  {/* Alerta de Pendência de Cadastro da Loja */}
                  {hasMissingStoreData && (
                    <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-300 flex items-start justify-between text-amber-950 text-xs">
                      <div className="flex items-start space-x-3">
                        <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                        <div>
                          <strong className="font-extrabold text-amber-900 block">Dados da Loja Incompletos no Contrato</strong>
                          <p className="text-amber-800 leading-relaxed mt-0.5">
                            O CNPJ ou Endereço Comercial da sua loja ainda não foram completamente preenchidos. Para garantir validade jurídica plena ao documento assinado pelo cliente, complete essas informações na aba <strong>"Revisar Dados da Loja & Cláusulas"</strong>.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('edit_clauses')}
                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold flex-shrink-0 cursor-pointer text-xs ml-3"
                      >
                        Completar Agora
                      </button>
                    </div>
                  )}

                  {/* Banner de Status */}
                  {isAlreadySigned ? (
                    <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center space-x-3 text-emerald-900">
                      <CheckCircle2 className="w-6 h-6 text-emerald-600 flex-shrink-0" />
                      <div>
                        <h4 className="font-extrabold text-xs">Contrato Comercial Assinado com Sucesso</h4>
                        <p className="text-[11px] text-emerald-700">
                          Assinado por <strong>{order.contractSignedByName || clientName}</strong> (CPF {order.contractSignedByCpf || clientCpf}) em {new Date(order.contractSignedAt || Date.now()).toLocaleString('pt-BR')}.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between text-slate-800">
                      <div className="flex items-center space-x-3">
                        <Clock className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                        <div>
                          <h4 className="font-extrabold text-xs">Documento Oficial Pronto para Coleta de Assinatura</h4>
                          <p className="text-[11px] text-slate-500">
                            Versão definitiva consolidada para envio digital ou impressão.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('sign_digital')}
                        className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex items-center space-x-1 cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>Ver Opção Digital</span>
                      </button>
                    </div>
                  )}

                  {/* Espelho Integral do Contrato Comercial */}
                  <div className="border border-slate-300 rounded-2xl bg-white p-6 sm:p-8 shadow-xs space-y-6 max-w-3xl mx-auto">
                    {/* Header com Logo da Loja e espaçamento limpo */}
                    <div className="border-b-2 border-slate-200 pb-5 flex flex-col sm:flex-row sm:justify-between sm:items-start gap-4">
                      <div className="flex items-start gap-4 min-w-0 flex-1">
                        {(storeLogoUrl || template?.logoUrl) && (
                          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border border-slate-200 bg-slate-50 p-1.5 flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                            <img
                              src={storeLogoUrl || template?.logoUrl}
                              alt="Logo da loja"
                              className="max-w-full max-h-full object-contain"
                            />
                          </div>
                        )}
                        <div className="min-w-0 space-y-1">
                          <h2 className="text-base font-black text-[#1B2B48] uppercase tracking-wide break-words">
                            {storeTradeName || storeCompanyName || template?.tradeName || template?.companyName || 'Móveis Planejados'}
                          </h2>
                          <p className="text-[11px] text-slate-500 break-words leading-relaxed">
                            CNPJ: {storeCnpj || template?.cnpj || 'Não informado'} • {storeAddress || template?.address || 'Endereço da loja'}
                          </p>
                          <p className="text-[11px] text-slate-500 break-words">
                            {[storePhone || template?.phone, storeEmail || template?.email].filter(Boolean).join(' • ') || 'Contato não informado'} • Vendedor: <strong className="text-slate-700">{sellerName}</strong>
                          </p>
                        </div>
                      </div>
                      <div className="sm:text-right shrink-0 bg-slate-50 sm:bg-transparent p-3 sm:p-0 rounded-xl border sm:border-0 border-slate-200">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Contrato Pedido</span>
                        <span className="text-sm font-black text-[#1B2B48] block">{orderNum}</span>
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          Emissão: {new Date().toLocaleDateString('pt-BR')}
                        </span>
                      </div>
                    </div>

                    {/* Contratante */}
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2">
                      <h4 className="text-xs font-black uppercase text-[#1B2B48]">1. Dados do(a) Contratante</h4>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div><span className="text-slate-500">Nome: </span><strong className="text-slate-800">{clientName}</strong></div>
                        <div><span className="text-slate-500">CPF: </span><strong className="text-slate-800">{clientCpf}</strong></div>
                        <div><span className="text-slate-500">Telefone: </span><strong className="text-slate-800">{clientPhone}</strong></div>
                        <div><span className="text-slate-500">E-mail: </span><strong className="text-slate-800">{clientEmail}</strong></div>
                        <div className="col-span-2"><span className="text-slate-500">Cobrança: </span><strong className="text-slate-800">{billingAddr}</strong></div>
                        <div className="col-span-2"><span className="text-slate-500">Instalação: </span><strong className="text-slate-800">{installAddr}</strong></div>
                      </div>
                    </div>

                    {/* Produtos e Ambientes */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-black uppercase text-[#1B2B48]">2. Ambientes e Produtos Contratados</h4>
                      <div className="border border-slate-200 rounded-xl overflow-hidden">
                        <div className="bg-slate-100 px-3 py-2 text-[11px] font-bold text-slate-700 flex justify-between">
                          <span>Descrição / Ambiente</span>
                          <span>Tipo</span>
                          <span>Valor Comercial</span>
                        </div>
                        <div className="p-3 border-t border-slate-200 flex justify-between items-center text-xs">
                          <div>
                            <span className="font-bold text-slate-800 block">{promobProjectName}</span>
                            <span className="text-[11px] text-slate-500">Móveis Planejados Sob Medida {promobFileName ? `(${promobFileName})` : ''}</span>
                          </div>
                          <span className="text-[11px] text-slate-600 font-medium">1 conjunto</span>
                          <span className="font-bold text-slate-900">{formatBRL(promobValue > 0 ? promobValue : totalValue)}</span>
                        </div>
                        {simulationEnvironments.map((env: any, idx: number) => (
                          <div key={idx} className="p-2.5 bg-slate-50/70 border-t border-slate-100 flex justify-between text-[11px]">
                            <span>• {env.name} ({env.areaM2}m²)</span>
                            <span className="text-slate-500">Planejado</span>
                            <span className="text-emerald-700 font-semibold">Incluso</span>
                          </div>
                        ))}
                        {conventionalItems.map((item: any, idx: number) => (
                          <div key={idx} className="p-3 border-t border-slate-100 flex justify-between text-xs">
                            <div>
                              <span className="font-bold text-slate-800 block">{item.name}</span>
                              <span className="text-[11px] text-slate-500">{item.category || 'Convencional'}</span>
                            </div>
                            <span className="text-[11px] text-slate-600">{item.quantity} un</span>
                            <span className="font-bold text-slate-900">{formatBRL(item.total || (item.salePrice * item.quantity))}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Pagamentos */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-black uppercase text-[#1B2B48]">3. Condições Comerciais e Pagamento</h4>
                      <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-slate-500">Subtotal Bruto:</span>
                          <strong>{formatBRL(grossSubtotal)}</strong>
                        </div>
                        {discountAmount > 0 && (
                          <div className="flex justify-between items-center text-xs text-emerald-700">
                            <span>Desconto Concedido ({discountPct}%):</span>
                            <strong>-{formatBRL(discountAmount)}</strong>
                          </div>
                        )}
                        {paymentFeeAmount > 0 && (
                          <div className="flex justify-between items-center text-xs text-slate-600">
                            <span>Taxas de Parcelamento:</span>
                            <strong>+{formatBRL(paymentFeeAmount)}</strong>
                          </div>
                        )}
                        <div className="flex justify-between items-center pt-2 border-t border-slate-200 text-sm font-black text-[#1B2B48]">
                          <span>Total Contratado:</span>
                          <span className="text-emerald-600 text-base">{formatBRL(totalValue)}</span>
                        </div>
                      </div>

                      {/* Quadro de Formas */}
                      {paymentAllocations.length > 0 && (
                        <div className="border border-slate-200 rounded-xl overflow-hidden mt-2">
                          <div className="bg-slate-100 px-3 py-1.5 text-[10px] font-bold text-slate-700 flex justify-between">
                            <span>Forma Negociada</span>
                            <span>Parcelamento</span>
                            <span>Total</span>
                          </div>
                          {paymentAllocations.map((alloc: PaymentAllocation, idx: number) => (
                            <div key={idx} className="p-2.5 bg-white border-t border-slate-100 flex justify-between text-xs">
                              <span className="font-semibold text-slate-800">{alloc.methodLabel}</span>
                              <span className="text-slate-600">{alloc.installments > 1 ? `${alloc.installments}x de ${formatBRL(alloc.installmentValue)}` : 'À Vista'}</span>
                              <strong className="text-slate-900">{formatBRL(alloc.totalAmount || alloc.totalAmountWithFee || 0)}</strong>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Prazo e Observações */}
                    <div className="p-3.5 bg-emerald-50/70 rounded-xl border border-emerald-200 text-xs text-emerald-950 space-y-2">
                      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 font-medium">
                        <span>Prazo Estimado de Entrega e Montagem:</span>
                        <strong className="text-emerald-900 font-bold">
                          {deliveryDays.toUpperCase()}
                        </strong>
                      </div>
                      <p className="text-[11px] text-emerald-800 leading-relaxed">
                        Contados expressamente em dias úteis a partir da conclusão da medição fina e aprovação técnica do projeto executivo.
                      </p>
                      {orderNotes && orderNotes.trim().length > 0 && (
                        <div className="pt-2 border-t border-emerald-200/80 text-[11px] text-emerald-900">
                          <span className="font-bold block mb-0.5">Observações Comerciais do Pedido:</span>
                          <p className="whitespace-pre-wrap leading-relaxed text-emerald-950/90">{orderNotes.trim()}</p>
                        </div>
                      )}
                    </div>

                    {/* Cláusulas Preview */}
                    <div className="space-y-3 pt-2">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-black uppercase text-[#1B2B48]">
                          4. Cláusulas Contratuais ({editableClauses.length})
                        </h4>
                        {!isAlreadySigned && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('edit_clauses')}
                            className="text-[11px] font-bold text-emerald-700 hover:text-emerald-800 underline cursor-pointer"
                          >
                            Editar / Adicionar Cláusulas
                          </button>
                        )}
                      </div>

                      {editableClauses.length === 0 ? (
                        <div className="p-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center space-y-1.5">
                          <p className="text-xs font-bold text-slate-700">
                            Nenhuma cláusula adicional cadastrada neste contrato.
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Você pode adicionar cláusulas personalizadas para sua loja nas Configurações ou para este pedido na aba "Revisar Dados da Loja & Cláusulas".
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-3 text-[11px] text-slate-700 border border-slate-200 p-4 rounded-xl bg-slate-50 divide-y divide-slate-200/80">
                          {editableClauses.map((c, i) => (
                            <div key={c.id || i} className={`space-y-1 ${i > 0 ? 'pt-3' : ''}`}>
                              <span className="font-extrabold text-slate-900 block break-words">
                                {c.number || `CLÁUSULA ${i + 1}ª`}{c.title ? ` — ${c.title}` : ''}
                              </span>
                              <p className="text-justify leading-relaxed whitespace-pre-line break-words text-slate-600">{c.text}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* ABA 2: ASSINATURA DIGITAL (LINK / QR CODE) */}
              {activeTab === 'sign_digital' && (
                <div className="space-y-6 max-w-2xl mx-auto py-2">
                  <div className="text-center space-y-1">
                    <h3 className="text-base font-extrabold text-[#1B2B48]">Assinatura Eletrônica do Cliente</h3>
                    <p className="text-xs text-slate-500">
                      O cliente pode ler e assinar este contrato diretamente pelo smartphone ou computador com validade jurídica.
                    </p>
                  </div>

                  {/* Card com QR Code */}
                  <div className="bg-slate-50 border border-slate-200 rounded-3xl p-6 flex flex-col items-center justify-center space-y-4 text-center">
                    {qrCodeUrl ? (
                      <div className="p-3 bg-white rounded-2xl shadow-md border border-slate-200">
                        <img src={qrCodeUrl} alt="QR Code Assinatura" className="w-48 h-48 rounded-lg" />
                      </div>
                    ) : (
                      <div className="w-48 h-48 bg-slate-200 rounded-2xl animate-pulse" />
                    )}

                    <div className="space-y-1">
                      <span className="text-xs font-black uppercase tracking-wider text-slate-800 block">
                        Aponte a Câmera do Smartphone
                      </span>
                      <p className="text-[11px] text-slate-500 max-w-sm">
                        O QR Code abre o contrato completo para leitura e confirmação da assinatura digital pelo cliente.
                      </p>
                    </div>
                  </div>

                  {/* Card com Link para Enviar via WhatsApp */}
                  <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2">
                    <label className="text-xs font-black uppercase text-[#1B2B48] block">
                      Link Seguro de Assinatura (Enviar por WhatsApp ou E-mail)
                    </label>
                    <div className="flex items-center space-x-2">
                      <input
                        type="text"
                        readOnly
                        value={signingUrl}
                        className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-mono bg-slate-50 text-slate-700 select-all"
                      />
                      <button
                        type="button"
                        onClick={handleCopyLink}
                        className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold flex items-center space-x-1.5 transition-colors cursor-pointer"
                      >
                        {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                        <span>{copiedLink ? 'Copiado!' : 'Copiar Link'}</span>
                      </button>
                      <a
                        href={signingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2.5 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-100 transition-colors"
                        title="Abrir página de assinatura em nova aba"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    </div>
                    {clientPhone && (
                      <div className="pt-1">
                        <a
                          href={`https://wa.me/55${clientPhone.replace(/\D/g, '')}?text=${encodeURIComponent(`Olá ${clientName}, segue o link seguro para visualização e assinatura digital do seu contrato de móveis planejados: ${signingUrl}`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold transition-colors"
                        >
                          <span>💬 Enviar Link para WhatsApp do Cliente ({clientPhone})</span>
                        </a>
                      </div>
                    )}
                  </div>

                  {/* Fluxo Operacional Automático */}
                  <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs flex items-start space-x-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 flex-shrink-0 mt-0.5" />
                    <div className="space-y-1 text-[11px] leading-relaxed">
                      <span className="font-bold text-emerald-900 block">Avanço Operacional Automático:</span>
                      Assim que o cliente assinar eletronicamente pelo link ou QR Code, o contrato é marcado como <strong>Assinado</strong> e o pedido avança <strong>automaticamente para a etapa de Medição Fina</strong> no ERP da loja.
                    </div>
                  </div>

                  {/* Informações de Validade Jurídica */}
                  <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-start space-x-3">
                    <ShieldCheck className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
                    <div className="space-y-1 text-[11px] leading-relaxed">
                      <span className="font-bold text-blue-950 block">Conformidade e Evidências Auditáveis:</span>
                      Ao assinar digitalmente, o sistema registra data/hora exata (timestamp), endereço IP do dispositivo e confirmação de identidade com CPF e aceite expresso, em conformidade com a MP nº 2.200-2/2001 e Lei Federal nº 14.063/2020.
                    </div>
                  </div>
                </div>
              )}

              {/* ABA 3: REVISAR / AJUSTAR DADOS DA LOJA & CLÁUSULAS */}
              {activeTab === 'edit_clauses' && (
                <form onSubmit={handleSaveContractVersion} className="space-y-6 max-w-3xl mx-auto">
                  {saveSuccessMsg && (
                    <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-2xl text-emerald-950 flex items-center space-x-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                      <span className="font-bold">{saveSuccessMsg}</span>
                    </div>
                  )}

                  {saveErrorMsg && (
                    <div className="p-4 bg-rose-50 border border-rose-300 rounded-2xl text-rose-950 flex items-center space-x-2">
                      <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0" />
                      <span>{saveErrorMsg}</span>
                    </div>
                  )}

                  {/* Seção 1: Dados Oficiais da Loja (Contratada) */}
                  <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-4">
                    <div className="flex items-center space-x-2 text-[#1B2B48]">
                      <Building2 className="w-4 h-4 text-emerald-600" />
                      <h4 className="text-xs font-black uppercase">Dados Cadastrais da Loja no Contrato</h4>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-3.5 rounded-xl bg-white border border-slate-200">
                      <div className="w-20 h-16 rounded-xl border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center p-1.5 overflow-hidden shrink-0">
                        {storeLogoUrl ? (
                          <img src={storeLogoUrl} alt="Logo" className="max-w-full max-h-full object-contain" />
                        ) : (
                          <ImageIcon className="w-5 h-5 text-slate-300" />
                        )}
                      </div>
                      <div className="flex-1 space-y-1.5">
                        <span className="text-[10px] font-bold uppercase text-slate-600 block">Foto / Logotipo da Loja no Contrato</span>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="px-3 py-1.5 rounded-lg bg-[#1B2B48] hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                            {isUploadingLogo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 text-emerald-400" />}
                            <span>{isUploadingLogo ? 'Enviando...' : (storeLogoUrl ? 'Trocar Foto do Dispositivo' : 'Escolher Foto do Dispositivo')}</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              onChange={handleModalLogoUpload}
                              className="hidden"
                              disabled={isUploadingLogo}
                            />
                          </label>
                          {storeLogoUrl && (
                            <button
                              type="button"
                              onClick={() => setStoreLogoUrl('')}
                              className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold cursor-pointer"
                            >
                              Remover
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Razão Social *</label>
                        <input
                          type="text"
                          required
                          value={storeCompanyName}
                          onChange={(e) => setStoreCompanyName(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Nome Fantasia *</label>
                        <input
                          type="text"
                          required
                          value={storeTradeName}
                          onChange={(e) => setStoreTradeName(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">CNPJ da Loja *</label>
                        <input
                          type="text"
                          required
                          value={storeCnpj}
                          onChange={(e) => setStoreCnpj(e.target.value)}
                          placeholder="00.000.000/0000-00"
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Telefone / WhatsApp *</label>
                        <input
                          type="text"
                          value={storePhone}
                          onChange={(e) => setStorePhone(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Endereço Comercial Completo *</label>
                        <input
                          type="text"
                          required
                          value={storeAddress}
                          onChange={(e) => setStoreAddress(e.target.value)}
                          placeholder="Rua, Número, Bairro, Cidade - UF, CEP"
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">E-mail Comercial</label>
                        <input
                          type="email"
                          value={storeEmail}
                          onChange={(e) => setStoreEmail(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Prazo Padrão (Dias Úteis)</label>
                        <input
                          type="number"
                          value={storeDeliveryDays}
                          onChange={(e) => setStoreDeliveryDays(Number(e.target.value))}
                          placeholder="Ex: 45"
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Seção 2: Observações do Pedido */}
                  <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-2">
                    <label className="text-xs font-black uppercase text-[#1B2B48] block">
                      Observações e Condições Particulares deste Pedido (Exibidas no Contrato)
                    </label>
                    <textarea
                      rows={2}
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder="Ex: Pagamento da entrada via Pix e saldo restante no cartão de crédito na montagem..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800"
                    />
                  </div>

                  {/* Seção 3: Cláusulas Livres */}
                  <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2">
                      <div>
                        <h3 className="text-sm font-black text-[#1B2B48]">
                          Cláusulas do Contrato deste Pedido ({editableClauses.length})
                        </h3>
                        <p className="text-xs text-slate-500">
                          Adicione novas cláusulas, edite o título e o conteúdo ou remova cláusulas livremente.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddModalClause}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Adicionar Cláusula</span>
                      </button>
                    </div>

                    {editableClauses.length === 0 ? (
                      <div className="p-6 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 text-center space-y-2">
                        <p className="text-xs font-bold text-slate-700">Nenhuma cláusula adicionada neste contrato.</p>
                        <button
                          type="button"
                          onClick={handleAddModalClause}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B2B48] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Adicionar Primeira Cláusula</span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {editableClauses.map((clause, idx) => (
                          <div key={clause.id || idx} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="flex items-center gap-2 flex-1">
                                <span className="px-2 py-0.5 rounded-md bg-[#1B2B48] text-white text-[10px] font-black uppercase shrink-0">
                                  {clause.number || `CLÁUSULA ${idx + 1}ª`}
                                </span>
                                <input
                                  type="text"
                                  value={clause.title || ''}
                                  onChange={(e) => {
                                    const updated = [...editableClauses];
                                    updated[idx] = { ...updated[idx], title: e.target.value };
                                    setEditableClauses(updated);
                                  }}
                                  placeholder="Título da cláusula..."
                                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                />
                              </div>
                              <div className="flex items-center gap-1 self-end sm:self-auto">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveModalClause(idx, 'up')}
                                  className="p-1 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white disabled:opacity-30 cursor-pointer"
                                  title="Mover para cima"
                                >
                                  <ChevronUp className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === editableClauses.length - 1}
                                  onClick={() => handleMoveModalClause(idx, 'down')}
                                  className="p-1 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white disabled:opacity-30 cursor-pointer"
                                  title="Mover para baixo"
                                >
                                  <ChevronDown className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveModalClause(idx)}
                                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="Remover cláusula"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                            <textarea
                              rows={3}
                              value={clause.text || ''}
                              onChange={(e) => {
                                const updated = [...editableClauses];
                                updated[idx] = { ...updated[idx], text: e.target.value };
                                setEditableClauses(updated);
                              }}
                              placeholder="Conteúdo da cláusula..."
                              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Botão de Salvar Snapshot */}
                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={isSavingVersion}
                      className="w-full py-3.5 px-6 rounded-2xl bg-[#1B2B48] hover:bg-slate-800 disabled:opacity-50 text-white font-black text-xs shadow-lg transition-colors flex items-center justify-center space-x-2 cursor-pointer"
                    >
                      {isSavingVersion ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Consolidando Nova Versão do Contrato...</span>
                        </>
                      ) : (
                        <>
                          <Save className="w-4 h-4 text-emerald-400" />
                          <span>Salvar e Consolidar Versão Definitiva do Contrato</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>

        {/* Footer com Ações de Emissão e Impressão */}
        <div className="p-4 sm:p-5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 transition-colors cursor-pointer text-xs"
          >
            Fechar
          </button>

          <div className="flex items-center space-x-2">
            {/* Opção A: Imprimir ou Exportar PDF */}
            <button
              type="button"
              onClick={handlePrint}
              disabled={isExporting}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-800 font-bold hover:bg-slate-100 transition-colors cursor-pointer flex items-center space-x-1.5 text-xs"
            >
              <Printer className="w-4 h-4 text-slate-600" />
              <span>Imprimir</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExporting}
              className="px-4 py-2.5 bg-[#1B2B48] hover:bg-slate-800 text-white rounded-xl font-bold transition-colors cursor-pointer flex items-center space-x-1.5 text-xs"
            >
              {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              <span>Baixar PDF (Opção A)</span>
            </button>

            {/* Opção B: Assinatura Digital */}
            <button
              type="button"
              onClick={() => setActiveTab('sign_digital')}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black shadow-lg shadow-emerald-600/20 transition-colors cursor-pointer flex items-center space-x-1.5 text-xs"
            >
              <QrCode className="w-4 h-4" />
              <span>Assinatura Digital (Opção B)</span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
