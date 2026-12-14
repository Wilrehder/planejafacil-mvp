import React, { useState, useEffect, useRef } from 'react';
import { 
  SlidersHorizontal, 
  CreditCard, 
  Landmark, 
  Percent, 
  Plus, 
  Trash2, 
  Check, 
  AlertCircle, 
  Loader2, 
  Pencil, 
  ShieldCheck, 
  HelpCircle,
  X,
  FileText,
  Building2,
  Calendar,
  Save,
  Upload,
  Image as ImageIcon,
  ChevronUp,
  ChevronDown,
  Sparkles
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { 
  fetchStoreCommercialSettings, 
  saveStoreCommercialSettings, 
  StoreCommercialSettings,
  DEFAULT_INSTALLMENT_TAX_TABLE,
  DEFAULT_COMMISSION_TIERS,
} from '../../lib/expenseService';
import { 
  fetchFinancialPartners, 
  saveFinancialPartner, 
  deleteFinancialPartner, 
  FinancialPartner 
} from '../../lib/conventionalFurnitureService';
import {
  fetchStoreContractTemplate,
  saveStoreContractTemplate,
  uploadStoreContractLogo,
  createEmptyContractClause,
  renumberContractClauses,
  DEFAULT_CONTRACT_CLAUSES
} from '../../lib/customerContractService';
import { StoreContractTemplate, ContractClause, CommissionMode, CommissionBase, CommissionTier, InstallmentTaxTable } from '../../types';
import { getRolePermissions } from '../../lib/permissions';

interface MerchantSettingsViewProps {
  tenantId: string;
}

export const MerchantSettingsView: React.FC<MerchantSettingsViewProps> = ({ tenantId }) => {
  const { currentUser } = useApp();
  const perms = getRolePermissions(currentUser?.role);
  const isOwnerOrManager = perms.canEditCommercialSettings;

  // Configurações da Maquininha e Desconto Comercial
  const [commercialSettings, setCommercialSettings] = useState<StoreCommercialSettings>({
    tenant_id: tenantId,
    max_discount_percentage: 10.0,
    card_tax_percentage: 3.5,
    installment_tax_percentage: 8.0,
  });

  const [cardAtSight, setCardAtSight] = useState<string>('3.5');
  const [cardInstallment, setCardInstallment] = useState<string>('8.0');
  const [maxDiscount, setMaxDiscount] = useState<string>('10.0');
  const [installmentTaxTable, setInstallmentTaxTable] = useState<InstallmentTaxTable>({ ...DEFAULT_INSTALLMENT_TAX_TABLE });
  const [showInstallmentTable, setShowInstallmentTable] = useState<boolean>(false);

  // Regras e Tabela de Comissão da Loja
  const [commissionMode, setCommissionMode] = useState<CommissionMode>('tiered');
  const [commissionBase, setCommissionBase] = useState<CommissionBase>('net');
  const [commissionTiers, setCommissionTiers] = useState<CommissionTier[]>(DEFAULT_COMMISSION_TIERS.map(t => ({ ...t })));
  const [useCustomManagerTiers, setUseCustomManagerTiers] = useState<boolean>(false);
  const [managerCommissionTiers, setManagerCommissionTiers] = useState<CommissionTier[]>([
    { min: 0, max: 199999.99, rate: 0.5 },
    { min: 200000, max: 299999.99, rate: 1.0 },
    { min: 300000, max: null, rate: 1.5 },
  ]);
  const [isSavingCommissionRules, setIsSavingCommissionRules] = useState(false);

  // Financeiras e Acréscimos Percentuais
  const [partners, setPartners] = useState<FinancialPartner[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingCardSettings, setIsSavingCardSettings] = useState(false);

  // Modal Nova / Editar Financeira
  const [isPartnerModalOpen, setIsPartnerModalOpen] = useState(false);
  const [editingPartner, setEditingPartner] = useState<FinancialPartner | null>(null);
  const [partnerName, setPartnerName] = useState('');
  const [partnerRetention, setPartnerRetention] = useState('10.0');
  const [partnerMaxInstallments, setPartnerMaxInstallments] = useState(24);
  const [isSavingPartner, setIsSavingPartner] = useState(false);

  // Feedback Toast
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modelo de Contrato Comercial da Loja (inicia em branco para personalização livre)
  const [contractTemplate, setContractTemplate] = useState<StoreContractTemplate>({
    tenantId,
    companyName: '',
    tradeName: '',
    cnpj: '',
    address: '',
    phone: '',
    email: '',
    logoUrl: '',
    defaultDeliveryDays: 45,
    clauses: []
  });
  const [isSavingContractTemplate, setIsSavingContractTemplate] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const logoFileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 3500);
  };

  const loadAllSettings = async () => {
    if (!tenantId) return;
    setIsLoading(true);
    try {
      const [settings, partnersList, template] = await Promise.all([
        fetchStoreCommercialSettings(tenantId),
        fetchFinancialPartners(tenantId),
        fetchStoreContractTemplate(tenantId)
      ]);

      setCommercialSettings(settings);
      setCardAtSight(String(settings.card_tax_percentage ?? 3.5));
      setCardInstallment(String(settings.installment_tax_percentage ?? 8.0));
      setMaxDiscount(String(settings.max_discount_percentage ?? 10.0));
      setInstallmentTaxTable(settings.installment_tax_table ? { ...DEFAULT_INSTALLMENT_TAX_TABLE, ...settings.installment_tax_table } : { ...DEFAULT_INSTALLMENT_TAX_TABLE });
      setCommissionMode(settings.commission_mode === 'fixed' ? 'fixed' : 'tiered');
      setCommissionBase(settings.commission_base === 'gross' ? 'gross' : 'net');
      setCommissionTiers(settings.commission_tiers && settings.commission_tiers.length > 0 ? settings.commission_tiers.map(t => ({ ...t })) : DEFAULT_COMMISSION_TIERS.map(t => ({ ...t })));
      if (settings.manager_commission_tiers && settings.manager_commission_tiers.length > 0) {
        setUseCustomManagerTiers(true);
        setManagerCommissionTiers(settings.manager_commission_tiers.map(t => ({ ...t })));
      } else {
        setUseCustomManagerTiers(false);
      }
      setPartners(partnersList);
      setContractTemplate(template);
    } catch (err: any) {
      showToast('Erro ao carregar configurações da loja.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isOwnerOrManager) {
      showToast('Apenas a gerência ou proprietário pode alterar a foto da loja.', 'error');
      return;
    }

    setIsUploadingLogo(true);
    try {
      const uploadRes = await uploadStoreContractLogo(tenantId, file);
      if (!uploadRes.success || !uploadRes.url) {
        throw new Error(uploadRes.error || 'Não foi possível enviar a foto da loja.');
      }

      const updatedTemplate: StoreContractTemplate = {
        ...contractTemplate,
        tenantId,
        logoUrl: uploadRes.url,
      };
      setContractTemplate(updatedTemplate);

      // Persiste imediatamente a URL no banco para não perder a imagem
      const saveRes = await saveStoreContractTemplate(updatedTemplate);
      if (!saveRes.success) {
        showToast('Foto enviada! Clique em "Salvar Modelo de Contrato" para confirmar.', 'success');
      } else {
        showToast('Foto da loja adicionada ao contrato com sucesso!');
      }
    } catch (err: any) {
      showToast(err.message || 'Erro ao enviar foto da loja.', 'error');
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    if (!isOwnerOrManager) return;
    const updatedTemplate: StoreContractTemplate = {
      ...contractTemplate,
      tenantId,
      logoUrl: '',
    };
    setContractTemplate(updatedTemplate);
    await saveStoreContractTemplate(updatedTemplate);
    showToast('Foto da loja removida do contrato.');
  };

  const handleAddClause = () => {
    if (!isOwnerOrManager) return;
    setContractTemplate(prev => {
      const current = prev.clauses || [];
      const next = [...current, createEmptyContractClause(current.length + 1)];
      return { ...prev, clauses: renumberContractClauses(next) };
    });
  };

  const handleRemoveClause = (idx: number) => {
    if (!isOwnerOrManager) return;
    setContractTemplate(prev => {
      const filtered = (prev.clauses || []).filter((_, i) => i !== idx);
      return { ...prev, clauses: renumberContractClauses(filtered) };
    });
  };

  const handleMoveClause = (idx: number, direction: 'up' | 'down') => {
    if (!isOwnerOrManager) return;
    setContractTemplate(prev => {
      const list = [...(prev.clauses || [])];
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= list.length) return prev;
      const temp = list[idx];
      list[idx] = list[targetIdx];
      list[targetIdx] = temp;
      return { ...prev, clauses: renumberContractClauses(list) };
    });
  };

  const handleSaveContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwnerOrManager) {
      showToast('Apenas a gerência ou proprietário pode personalizar o contrato.', 'error');
      return;
    }

    setIsSavingContractTemplate(true);
    try {
      const cleanedClauses = renumberContractClauses(
        (contractTemplate.clauses || []).filter(
          (c) => (c.title || '').trim().length > 0 || (c.text || '').trim().length > 0
        )
      );
      const res = await saveStoreContractTemplate({
        ...contractTemplate,
        clauses: cleanedClauses,
        tenantId
      });

      if (!res.success) throw new Error(res.error || 'Erro ao salvar modelo.');
      setContractTemplate(prev => ({ ...prev, clauses: cleanedClauses }));
      showToast('Modelo de contrato do cliente salvo com sucesso!');
    } catch (err: any) {
      showToast(err.message || 'Falha ao salvar modelo de contrato.', 'error');
    } finally {
      setIsSavingContractTemplate(false);
    }
  };

  useEffect(() => {
    loadAllSettings();
  }, [tenantId]);

  // Salvar Taxas da Maquininha e Desconto
  const handleSaveCardSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwnerOrManager) {
      showToast('Apenas a gerência ou proprietário pode alterar taxas comerciais.', 'error');
      return;
    }

    setIsSavingCardSettings(true);
    try {
      const parsedAtSight = Math.max(0, parseFloat(cardAtSight.replace(',', '.')) || 0);
      const parsedInstallment = Math.max(0, parseFloat(cardInstallment.replace(',', '.')) || 0);
      const parsedDiscount = Math.max(0, parseFloat(maxDiscount.replace(',', '.')) || 0);

      const payload: StoreCommercialSettings = {
        tenant_id: tenantId,
        card_tax_percentage: parsedAtSight,
        installment_tax_percentage: parsedInstallment,
        max_discount_percentage: parsedDiscount,
        installment_tax_table: installmentTaxTable,
        commission_mode: commissionMode,
        commission_base: commissionBase,
        commission_tiers: commissionTiers,
      };

      const res = await saveStoreCommercialSettings(payload);
      if (!res.success) throw new Error(res.error || 'Falha ao salvar taxas.');

      setCommercialSettings(payload);
      showToast('Taxas do cartão, parcelas e desconto atualizadas com sucesso!');
    } catch (err: any) {
      showToast(err.message || 'Erro ao salvar configurações.', 'error');
    } finally {
      setIsSavingCardSettings(false);
    }
  };

  // Salvar Regras de Comissionamento (Escalonada por Faixas ou Fixa Individual)
  const handleSaveCommissionRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwnerOrManager) {
      showToast('Apenas a gerência ou proprietário pode alterar regras de comissão.', 'error');
      return;
    }

    setIsSavingCommissionRules(true);
    try {
      const normalizedTiers = [...commissionTiers]
        .map((t) => ({
          min: Math.max(0, Number(t.min) || 0),
          max: t.max === null || t.max === undefined || Number.isNaN(Number(t.max)) ? null : Math.max(0, Number(t.max)),
          rate: Math.max(0, Number(t.rate) || 0),
        }))
        .sort((a, b) => a.min - b.min);

      const normalizedManagerTiers = useCustomManagerTiers
        ? [...managerCommissionTiers]
            .map((t) => ({
              min: Math.max(0, Number(t.min) || 0),
              max: t.max === null || t.max === undefined || Number.isNaN(Number(t.max)) ? null : Math.max(0, Number(t.max)),
              rate: Math.max(0, Number(t.rate) || 0),
            }))
            .sort((a, b) => a.min - b.min)
        : null;

      const payload: StoreCommercialSettings = {
        ...commercialSettings,
        tenant_id: tenantId,
        commission_mode: commissionMode,
        commission_base: commissionBase,
        commission_tiers: normalizedTiers,
        manager_commission_tiers: normalizedManagerTiers,
      };

      const res = await saveStoreCommercialSettings(payload);
      if (!res.success) throw new Error(res.error || 'Falha ao salvar regras de comissão.');

      setCommercialSettings(payload);
      setCommissionTiers(normalizedTiers);
      if (normalizedManagerTiers) setManagerCommissionTiers(normalizedManagerTiers);
      showToast('Regras e faixas de comissão salvas com sucesso!');
    } catch (err: any) {
      showToast(err.message || 'Erro ao salvar regras de comissão.', 'error');
    } finally {
      setIsSavingCommissionRules(false);
    }
  };

  // Abrir Modal para Nova Financeira
  const handleOpenNewPartner = () => {
    setEditingPartner(null);
    setPartnerName('');
    setPartnerRetention('10.0');
    setPartnerMaxInstallments(24);
    setIsPartnerModalOpen(true);
  };

  // Abrir Modal para Editar Financeira
  const handleOpenEditPartner = (p: FinancialPartner) => {
    setEditingPartner(p);
    setPartnerName(p.name);
    setPartnerRetention(String(p.retentionPercentage));
    setPartnerMaxInstallments(p.maxInstallments || 24);
    setIsPartnerModalOpen(true);
  };

  // Salvar Financeira / Acréscimo
  const handleSavePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partnerName.trim()) return;
    if (!isOwnerOrManager) {
      showToast('Permissão restrita à gerência.', 'error');
      return;
    }

    setIsSavingPartner(true);
    try {
      const retention = Math.max(0, parseFloat(partnerRetention.replace(',', '.')) || 0);
      const res = await saveFinancialPartner({
        id: editingPartner?.id,
        tenantId,
        name: partnerName.trim(),
        retentionPercentage: retention,
        maxInstallments: partnerMaxInstallments,
      });

      if (!res.success) throw new Error(res.error || 'Erro ao salvar financeira.');

      showToast(`Financeira "${partnerName}" salva com sucesso!`);
      setIsPartnerModalOpen(false);
      setEditingPartner(null);
      await loadAllSettings();
    } catch (err: any) {
      showToast(err.message || 'Erro ao processar financeira.', 'error');
    } finally {
      setIsSavingPartner(false);
    }
  };

  // Excluir Financeira
  const handleDeletePartner = async (id: string, name: string) => {
    if (!isOwnerOrManager) {
      showToast('Permissão restrita à gerência.', 'error');
      return;
    }

    if (!window.confirm(`Deseja realmente remover a financeira "${name}"?`)) return;

    try {
      const ok = await deleteFinancialPartner(id);
      if (ok) {
        showToast(`Financeira "${name}" removida.`);
        await loadAllSettings();
      } else {
        throw new Error('Não foi possível excluir.');
      }
    } catch (err: any) {
      showToast(err.message || 'Erro ao remover parceiro financeiro.', 'error');
    }
  };

  return (
    <div className="space-y-6 text-left font-sans max-w-6xl mx-auto">
      
      {/* Toast Feedback */}
      {feedback && (
        <div className={`fixed bottom-6 right-6 z-50 px-5 py-3.5 rounded-2xl shadow-xl border flex items-center gap-2.5 text-xs font-black animate-in fade-in slide-in-from-bottom-2 ${
          feedback.type === 'success' 
            ? 'bg-emerald-950 text-emerald-200 border-emerald-800' 
            : 'bg-rose-950 text-rose-200 border-rose-800'
        }`}>
          {feedback.type === 'success' ? <Check className="w-4 h-4 text-emerald-400" /> : <AlertCircle className="w-4 h-4 text-rose-400" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Top Banner Clean */}
      <div className="bg-white p-6 sm:p-7 rounded-3xl border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2 text-xs font-black text-[#439346] uppercase tracking-wider mb-1">
            <SlidersHorizontal className="w-4 h-4" />
            <span>Configurações Comerciais & Taxas da Loja</span>
          </div>
          <h2 className="text-2xl font-black text-slate-900 tracking-tight">
            Taxas de Cartão, Descontos & Financeiras
          </h2>
          <p className="text-xs text-slate-500 font-medium mt-1">
            Defina os percentuais que a sua loja pratica na maquininha de cartão, limites de desconto comercial e parceiros bancários de financiamento.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start md:self-auto">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold border border-slate-200">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            {isOwnerOrManager ? 'Modo Gerência / Proprietário' : 'Visualização (Vendedor)'}
          </span>
        </div>
      </div>

      {isLoading ? (
        <div className="bg-white p-12 rounded-3xl border border-slate-200 text-center space-y-3">
          <Loader2 className="w-7 h-7 text-[#439346] animate-spin mx-auto" />
          <p className="text-xs font-bold text-slate-500">Carregando parâmetros comerciais da loja...</p>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          {/* CARD 1: TAXAS DA MAQUININHA & DESCONTO (Lado Esquerdo - 5 colunas) */}
          <div className="lg:col-span-5 bg-white p-6 sm:p-7 rounded-3xl border border-slate-200 shadow-sm space-y-5 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center font-black">
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900">Maquininha & Desconto</h3>
                    <p className="text-[11px] text-slate-400 font-medium">Percentuais padrão da loja</p>
                  </div>
                </div>
              </div>

              <form onSubmit={handleSaveCardSettings} className="space-y-4 pt-1">
                {/* Taxa Cartão à Vista */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-black uppercase text-slate-700">
                    Taxa Cartão à Vista / Débito (%)
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      disabled={!isOwnerOrManager || isSavingCardSettings}
                      value={cardAtSight}
                      onChange={(e) => setCardAtSight(e.target.value)}
                      placeholder="3.5"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-black text-sm text-slate-800 outline-none focus:border-[#439346] focus:ring-2 focus:ring-[#439346]/20 bg-slate-50/50 disabled:opacity-60 transition-all pr-8"
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-bold text-slate-400 text-xs">%</span>
                  </div>
                  <p className="text-[10px] text-slate-400 font-medium">
                    Aplicada automaticamente na opção "Cartão à Vista" na negociação do CRM.
                  </p>
                </div>

                {/* Taxa Cartão Parcelado */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-black uppercase text-slate-700">
                    Taxa Cartão Parcelado (%)
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      disabled={!isOwnerOrManager || isSavingCardSettings}
                      value={cardInstallment}
                      onChange={(e) => setCardInstallment(e.target.value)}
                      placeholder="8.0"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-black text-sm text-slate-800 outline-none focus:border-[#439346] focus:ring-2 focus:ring-[#439346]/20 bg-slate-50/50 disabled:opacity-60 transition-all pr-8"
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-bold text-slate-400 text-xs">%</span>
                  </div>
                  <p className="text-[10px] text-slate-400 font-medium">
                    Taxa estimada da operadora para vendas parceladas na maquininha da loja.
                  </p>
                </div>

                {/* Teto de Desconto Comercial */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-black uppercase text-slate-700">
                    Teto Máximo de Desconto Permitido (%)
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      disabled={!isOwnerOrManager || isSavingCardSettings}
                      value={maxDiscount}
                      onChange={(e) => setMaxDiscount(e.target.value)}
                      placeholder="10.0"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-black text-sm text-slate-800 outline-none focus:border-[#439346] focus:ring-2 focus:ring-[#439346]/20 bg-slate-50/50 disabled:opacity-60 transition-all pr-8"
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-bold text-slate-400 text-xs">%</span>
                  </div>
                  <p className="text-[10px] text-slate-400 font-medium">
                    Bloqueia descontos superiores no formulário comercial do CRM.
                  </p>
                </div>

                {/* Tabela Individual de Taxa por Parcela (1x a 24x) */}
                <div className="pt-2 border-t border-slate-100 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase text-slate-700">
                      Taxa por Parcela (1x a 24x)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowInstallmentTable(prev => !prev)}
                      className="text-[11px] font-bold text-[#439346] hover:underline cursor-pointer"
                    >
                      {showInstallmentTable ? 'Ocultar grade' : 'Editar 1x a 24x'}
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-400 font-medium">
                    Define a taxa exata aplicada conforme o número de parcelas escolhido (ex.: 21x = {installmentTaxTable['21'] ?? 15.5}%).
                  </p>

                  {showInstallmentTable && (
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase text-slate-500">Parcelas (1x – 24x)</span>
                        {isOwnerOrManager && (
                          <button
                            type="button"
                            onClick={() => setInstallmentTaxTable({ ...DEFAULT_INSTALLMENT_TAX_TABLE })}
                            className="text-[10px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                          >
                            Restaurar curva padrão
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-56 overflow-y-auto pr-1">
                        {Array.from({ length: 24 }, (_, idx) => String(idx + 1)).map((pKey) => (
                          <div key={pKey} className="bg-white rounded-xl border border-slate-200 px-2 py-1.5 flex items-center justify-between gap-1">
                            <span className="text-[11px] font-black text-slate-600">{pKey}x</span>
                            <div className="flex items-center">
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                max="99"
                                disabled={!isOwnerOrManager || isSavingCardSettings}
                                value={installmentTaxTable[pKey] ?? 0}
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value);
                                  setInstallmentTaxTable(prev => ({
                                    ...prev,
                                    [pKey]: Number.isFinite(val) ? val : 0,
                                  }));
                                }}
                                className="w-12 text-right text-xs font-bold text-slate-900 outline-none bg-transparent"
                              />
                              <span className="text-[10px] text-slate-400 font-bold ml-0.5">%</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {isOwnerOrManager && (
                  <button
                    type="submit"
                    disabled={isSavingCardSettings}
                    className="w-full mt-2 px-4 py-2.5 rounded-xl bg-[#439346] hover:bg-[#387F3B] disabled:opacity-60 text-white font-extrabold text-xs transition-all shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {isSavingCardSettings ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Salvando alterações...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" />
                        <span>Salvar Taxas do Cartão</span>
                      </>
                    )}
                  </button>
                )}
              </form>
            </div>

            <div className="p-3.5 bg-blue-50/70 border border-blue-200/80 rounded-2xl text-[11px] text-blue-900 space-y-1">
              <span className="font-black flex items-center gap-1">
                <HelpCircle className="w-3.5 h-3.5 text-blue-600" />
                Como as taxas são utilizadas?
              </span>
              <p className="text-blue-800/90 leading-relaxed">
                Esses percentuais são carregados automaticamente quando qualquer vendedor da sua loja orçar propostas comerciais no CRM ou gerar pedidos no ERP.
              </p>
            </div>
          </div>

          {/* CARD 2: FINANCEIRAS & LINHAS DE CRÉDITO (Lado Direito - 7 colunas) */}
          <div className="lg:col-span-7 bg-white p-6 sm:p-7 rounded-3xl border border-slate-200 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center font-black">
                  <Landmark className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Financeiras & Acréscimos</h3>
                  <p className="text-[11px] text-slate-400 font-medium">Bancos parceiros e acréscimos percentuais</p>
                </div>
              </div>

              {isOwnerOrManager && (
                <button
                  type="button"
                  onClick={handleOpenNewPartner}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs transition-all shadow-xs flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nova Financeira</span>
                </button>
              )}
            </div>

            {/* Lista das Financeiras */}
            {partners.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border-2 border-dashed border-slate-200 space-y-2">
                <Landmark className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs font-bold text-slate-600">Nenhuma financeira ou linha de acréscimo cadastrada.</p>
                <p className="text-[11px] text-slate-400 max-w-sm mx-auto">
                  Cadastre parceiros como Losango, Santander Financiamentos ou BV para que seus vendedores possam selecionar e parcelar nos orçamentos.
                </p>
                {isOwnerOrManager && (
                  <button
                    type="button"
                    onClick={handleOpenNewPartner}
                    className="mt-2 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-800 hover:bg-slate-200 text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Cadastrar Primeira Financeira</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {partners.map((partner) => (
                  <div
                    key={partner.id}
                    className="p-4 rounded-2xl border border-slate-200 bg-slate-50/40 hover:bg-white hover:shadow-sm transition-all flex flex-col justify-between space-y-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center font-black">
                          <Landmark className="w-4 h-4" />
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-black uppercase">
                          Até {partner.maxInstallments}x
                        </span>
                      </div>

                      <div>
                        <h4 className="text-sm font-black text-slate-900">{partner.name}</h4>
                        <div className="text-xs text-slate-500 mt-1 flex items-center justify-between">
                          <span>Taxa de Retenção:</span>
                          <strong className="text-slate-900 font-black">{partner.retentionPercentage}%</strong>
                        </div>
                        <div className="text-xs text-slate-500 flex items-center justify-between mt-0.5">
                          <span>Limite de Parcelas:</span>
                          <span className="font-bold text-slate-800">{partner.maxInstallments} parcelas</span>
                        </div>
                      </div>
                    </div>

                    {isOwnerOrManager && (
                      <div className="pt-2 border-t border-slate-200/80 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEditPartner(partner)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                          title="Editar"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePartner(partner.id, partner.name)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Excluir"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-[11px] text-slate-700 space-y-1">
              <span className="font-black flex items-center gap-1 text-slate-900">
                <Percent className="w-3.5 h-3.5 text-slate-700" />
                Dica de Uso:
              </span>
              <p className="text-slate-600 leading-relaxed">
                Você pode cadastrar tanto bancos oficiais (ex: Santander, BV) quanto regras de crediário próprio ou acréscimos percentuais especiais praticados pela sua loja.
              </p>
            </div>
          </div>

        </div>

        {/* CARD 2.5: REGRAS E FAIXAS DE COMISSIONAMENTO DA LOJA */}
        <form onSubmit={handleSaveCommissionRules} className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-black">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Regras de Comissionamento da Loja</h3>
                <p className="text-xs text-slate-500">
                  Escolha entre tabela escalonada por metas ou percentual fixo individual, e se o cálculo incide sobre o valor líquido (pós-taxas) ou bruto.
                </p>
              </div>
            </div>
            {isOwnerOrManager && commissionMode === 'tiered' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCommissionTiers(DEFAULT_COMMISSION_TIERS.map(t => ({ ...t })))}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Restaurar Tabela Padrão
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const last = commissionTiers[commissionTiers.length - 1];
                    const nextMin = last ? (last.max !== null && last.max !== undefined ? Math.ceil(last.max + 0.01) : last.min + 20000) : 0;
                    setCommissionTiers(prev => [...prev, { min: nextMin, max: null, rate: last ? last.rate + 0.5 : 3.0 }]);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1 hover:bg-slate-800 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar Faixa</span>
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-black uppercase text-slate-700">Modelo de Cálculo</label>
              <select
                disabled={!isOwnerOrManager || isSavingCommissionRules}
                value={commissionMode}
                onChange={(e) => setCommissionMode(e.target.value as CommissionMode)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-800 bg-slate-50/50 outline-none focus:border-[#439346]"
              >
                <option value="tiered">Tabela Escalonada por Faixas de Venda</option>
                <option value="fixed">Percentual Fixo Individual (cadastro do colaborador)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-black uppercase text-slate-700">Base de Cálculo da Comissão</label>
              <select
                disabled={!isOwnerOrManager || isSavingCommissionRules}
                value={commissionBase}
                onChange={(e) => setCommissionBase(e.target.value as CommissionBase)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-800 bg-slate-50/50 outline-none focus:border-[#439346]"
              >
                <option value="net">Valor Líquido da Venda (descontando taxas/retencões)</option>
                <option value="gross">Valor Bruto do Contrato</option>
              </select>
            </div>
          </div>

          {commissionMode === 'tiered' && (
            <div className="space-y-2">
              <div className="grid grid-cols-12 gap-2 px-3 text-[10px] font-black uppercase text-slate-400">
                <div className="col-span-4">De (R$)</div>
                <div className="col-span-4">Até (R$ ou vazio = acima)</div>
                <div className="col-span-3">Comissão (%)</div>
                <div className="col-span-1 text-right">Ação</div>
              </div>
              {commissionTiers.map((tier, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  <div className="col-span-4">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={!isOwnerOrManager || isSavingCommissionRules}
                      value={tier.min}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setCommissionTiers(prev => prev.map((it, i) => i === idx ? { ...it, min: val } : it));
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800"
                    />
                  </div>
                  <div className="col-span-4">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Sem limite"
                      disabled={!isOwnerOrManager || isSavingCommissionRules}
                      value={tier.max === null || tier.max === undefined ? '' : tier.max}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        const val = raw === '' ? null : (parseFloat(raw) || 0);
                        setCommissionTiers(prev => prev.map((it, i) => i === idx ? { ...it, max: val } : it));
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800"
                    />
                  </div>
                  <div className="col-span-3 relative">
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      disabled={!isOwnerOrManager || isSavingCommissionRules}
                      value={tier.rate}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setCommissionTiers(prev => prev.map((it, i) => i === idx ? { ...it, rate: val } : it));
                      }}
                      className="w-full px-2.5 py-1.5 pr-6 rounded-lg border border-slate-300 bg-white text-xs font-black text-emerald-700"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">%</span>
                  </div>
                  <div className="col-span-1 flex justify-end">
                    {isOwnerOrManager && commissionTiers.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setCommissionTiers(prev => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Remover faixa"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {commissionMode === 'tiered' && (
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-black uppercase text-slate-800 block">
                    Tabela de Faixas do Gerente (sobre o Total da Loja)
                  </span>
                  <p className="text-[11px] text-slate-500">
                    Opcional: defina faixas próprias para o Gerente sobre o faturamento total da loja (caso seja diferente da tabela dos vendedores).
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    disabled={!isOwnerOrManager || isSavingCommissionRules}
                    checked={useCustomManagerTiers}
                    onChange={(e) => setUseCustomManagerTiers(e.target.checked)}
                    className="w-4 h-4 accent-[#439346] rounded cursor-pointer"
                  />
                  <span>Usar tabela específica para Gerente</span>
                </label>
              </div>

              {useCustomManagerTiers && (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase text-slate-500">
                      Faixas de Faturamento Total da Loja (Gerente)
                    </span>
                    {isOwnerOrManager && (
                      <button
                        type="button"
                        onClick={() => {
                          const last = managerCommissionTiers[managerCommissionTiers.length - 1];
                          const nextMin = last ? (last.max !== null && last.max !== undefined ? Math.ceil(last.max + 0.01) : last.min + 50000) : 0;
                          setManagerCommissionTiers(prev => [...prev, { min: nextMin, max: null, rate: last ? Number((last.rate + 0.5).toFixed(2)) : 1.0 }]);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold flex items-center gap-1 hover:bg-slate-800 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Nova Faixa Gerente</span>
                      </button>
                    )}
                  </div>

                  {managerCommissionTiers.map((tier, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-white p-2 rounded-xl border border-slate-200">
                      <div className="col-span-4">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          disabled={!isOwnerOrManager || isSavingCommissionRules}
                          value={tier.min}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            setManagerCommissionTiers(prev => prev.map((it, i) => i === idx ? { ...it, min: val } : it));
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800"
                        />
                      </div>
                      <div className="col-span-4">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Sem limite"
                          disabled={!isOwnerOrManager || isSavingCommissionRules}
                          value={tier.max === null || tier.max === undefined ? '' : tier.max}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            const val = raw === '' ? null : (parseFloat(raw) || 0);
                            setManagerCommissionTiers(prev => prev.map((it, i) => i === idx ? { ...it, max: val } : it));
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800"
                        />
                      </div>
                      <div className="col-span-3 relative">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="100"
                          disabled={!isOwnerOrManager || isSavingCommissionRules}
                          value={tier.rate}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            setManagerCommissionTiers(prev => prev.map((it, i) => i === idx ? { ...it, rate: val } : it));
                          }}
                          className="w-full px-2.5 py-1.5 pr-6 rounded-lg border border-slate-300 bg-white text-xs font-black text-emerald-700"
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">%</span>
                      </div>
                      <div className="col-span-1 flex justify-end">
                        {isOwnerOrManager && managerCommissionTiers.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setManagerCommissionTiers(prev => prev.filter((_, i) => i !== idx))}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Remover faixa do gerente"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {isOwnerOrManager && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={isSavingCommissionRules}
                className="px-5 py-2.5 rounded-xl bg-[#439346] hover:bg-[#387F3B] disabled:opacity-60 text-white font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                {isSavingCommissionRules ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>Salvar Regras de Comissão</span>
              </button>
            </div>
          )}
        </form>

        {/* CARD 3: MODELO E CLÁUSULAS CONTRATUAIS DO CLIENTE */}
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm space-y-7">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-100 pb-5 gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#1B2B48] to-slate-800 text-emerald-400 flex items-center justify-center shadow-sm">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-black text-slate-900 tracking-tight">
                  Personalização do Contrato do Cliente
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Configure a identidade visual da sua loja e monte as cláusulas do seu jeito para os contratos enviados após a venda.
                </p>
              </div>
            </div>

            {isOwnerOrManager && (
              <div className="flex items-center gap-2 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => {
                    if (
                      (contractTemplate.clauses?.length || 0) === 0 ||
                      window.confirm('Deseja preencher com o rascunho base de 12 cláusulas? Você poderá editar ou excluir qualquer uma depois.')
                    ) {
                      setContractTemplate(prev => ({
                        ...prev,
                        clauses: renumberContractClauses(DEFAULT_CONTRACT_CLAUSES.map(c => ({ ...c })))
                      }));
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Usar Rascunho Sugerido</span>
                </button>
              </div>
            )}
          </div>

          <form onSubmit={handleSaveContract} className="space-y-7">
            {/* 1. Identidade Visual (Foto / Logo da Loja do Dispositivo) */}
            <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 via-white to-emerald-50/30 p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-black uppercase tracking-wider text-[#1B2B48] flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-emerald-600" />
                    <span>1. Foto / Logotipo da Loja no Contrato</span>
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Envie uma foto ou logotipo direto do seu dispositivo (PNG, JPG ou WEBP, até 5 MB). Ela aparecerá no cabeçalho do contrato digital e do PDF.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
                <div className="w-32 h-24 rounded-2xl border-2 border-dashed border-slate-300 bg-white flex items-center justify-center overflow-hidden p-2 shrink-0 shadow-xs">
                  {contractTemplate.logoUrl ? (
                    <img
                      src={contractTemplate.logoUrl}
                      alt="Logotipo da loja"
                      className="max-w-full max-h-full object-contain"
                    />
                  ) : (
                    <div className="text-center space-y-1">
                      <ImageIcon className="w-6 h-6 text-slate-300 mx-auto" />
                      <span className="text-[10px] font-bold text-slate-400 block">Sem foto</span>
                    </div>
                  )}
                </div>

                <div className="space-y-2.5 flex-1">
                  <input
                    ref={logoFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogoFileChange}
                    className="hidden"
                  />

                  <div className="flex flex-wrap items-center gap-2.5">
                    {isOwnerOrManager && (
                      <button
                        type="button"
                        disabled={isUploadingLogo}
                        onClick={() => logoFileInputRef.current?.click()}
                        className="px-4 py-2.5 rounded-xl bg-[#1B2B48] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-extrabold flex items-center gap-2 shadow-sm transition-colors cursor-pointer"
                      >
                        {isUploadingLogo ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Enviando foto...</span>
                          </>
                        ) : (
                          <>
                            <Upload className="w-4 h-4 text-emerald-400" />
                            <span>{contractTemplate.logoUrl ? 'Trocar Foto do Dispositivo' : 'Adicionar Foto do Dispositivo'}</span>
                          </>
                        )}
                      </button>
                    )}

                    {isOwnerOrManager && contractTemplate.logoUrl && (
                      <button
                        type="button"
                        disabled={isUploadingLogo}
                        onClick={handleRemoveLogo}
                        className="px-3.5 py-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remover Foto</span>
                      </button>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-400">
                    Dica: imagens horizontais ou quadradas com fundo transparente ou branco ficam ainda mais elegantes no cabeçalho do contrato.
                  </p>
                </div>
              </div>
            </div>

            {/* 2. Dados Empresariais */}
            <div className="space-y-3.5">
              <span className="text-xs font-black uppercase tracking-wider text-[#1B2B48] flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-emerald-600" />
                <span>2. Identificação da Loja no Contrato</span>
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Razão Social</label>
                  <input
                    type="text"
                    disabled={!isOwnerOrManager}
                    value={contractTemplate.companyName || ''}
                    onChange={(e) => setContractTemplate(prev => ({ ...prev, companyName: e.target.value }))}
                    placeholder="Ex: Marcenaria Arte Moderna Ltda"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 bg-slate-50/40 focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none transition-all disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Nome Fantasia</label>
                  <input
                    type="text"
                    disabled={!isOwnerOrManager}
                    value={contractTemplate.tradeName || ''}
                    onChange={(e) => setContractTemplate(prev => ({ ...prev, tradeName: e.target.value }))}
                    placeholder="Ex: Arte Moderna Planejados"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 bg-slate-50/40 focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none transition-all disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">CNPJ</label>
                  <input
                    type="text"
                    disabled={!isOwnerOrManager}
                    value={contractTemplate.cnpj || ''}
                    onChange={(e) => setContractTemplate(prev => ({ ...prev, cnpj: e.target.value }))}
                    placeholder="00.000.000/0001-00"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 bg-slate-50/40 focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none transition-all disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Telefone Comercial</label>
                  <input
                    type="text"
                    disabled={!isOwnerOrManager}
                    value={contractTemplate.phone || ''}
                    onChange={(e) => setContractTemplate(prev => ({ ...prev, phone: e.target.value }))}
                    placeholder="(11) 99999-9999"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 bg-slate-50/40 focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none transition-all disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">E-mail Comercial</label>
                  <input
                    type="email"
                    disabled={!isOwnerOrManager}
                    value={contractTemplate.email || ''}
                    onChange={(e) => setContractTemplate(prev => ({ ...prev, email: e.target.value }))}
                    placeholder="contato@sualoja.com.br"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 bg-slate-50/40 focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none transition-all disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Prazo Padrão de Entrega (Dias Úteis)</label>
                  <input
                    type="number"
                    min="1"
                    max="180"
                    disabled={!isOwnerOrManager}
                    value={contractTemplate.defaultDeliveryDays || 45}
                    onChange={(e) => setContractTemplate(prev => ({ ...prev, defaultDeliveryDays: parseInt(e.target.value) || 45 }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 bg-slate-50/40 focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none transition-all disabled:opacity-60"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Endereço Comercial Completo</label>
                  <input
                    type="text"
                    disabled={!isOwnerOrManager}
                    value={contractTemplate.address || ''}
                    onChange={(e) => setContractTemplate(prev => ({ ...prev, address: e.target.value }))}
                    placeholder="Rua, número, complemento, bairro, cidade - UF, CEP"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 bg-slate-50/40 focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none transition-all disabled:opacity-60"
                  />
                </div>
              </div>
            </div>

            {/* 3. Cláusulas Personalizadas da Loja */}
            <div className="space-y-4 pt-5 border-t border-slate-100">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-black uppercase tracking-wider text-[#1B2B48] flex items-center gap-2">
                    <span>3. Cláusulas Personalizadas do Contrato</span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-black border border-slate-200">
                      {(contractTemplate.clauses || []).length} {(contractTemplate.clauses || []).length === 1 ? 'cláusula' : 'cláusulas'}
                    </span>
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Crie, edite o título e o conteúdo, reordene ou remova cláusulas livremente conforme a política jurídica da sua loja.
                  </p>
                </div>

                {isOwnerOrManager && (
                  <button
                    type="button"
                    onClick={handleAddClause}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer self-start sm:self-auto"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Adicionar Cláusula</span>
                  </button>
                )}
              </div>

              {(contractTemplate.clauses || []).length === 0 ? (
                <div className="p-8 sm:p-10 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/60 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-center justify-center mx-auto text-slate-400">
                    <FileText className="w-6 h-6" />
                  </div>
                  <div className="space-y-1 max-w-md mx-auto">
                    <h4 className="text-sm font-black text-slate-800">Nenhuma cláusula cadastrada ainda</h4>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      O contrato da sua loja começa em branco para que você monte exatamente os termos que deseja apresentar aos seus clientes, com título e conteúdo livres.
                    </p>
                  </div>
                  {isOwnerOrManager && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={handleAddClause}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#1B2B48] hover:bg-slate-800 text-white text-xs font-extrabold shadow-sm transition-colors cursor-pointer"
                      >
                        <Plus className="w-4 h-4 text-emerald-400" />
                        <span>Adicionar Primeira Cláusula</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3.5">
                  {(contractTemplate.clauses || []).map((clause, idx) => (
                    <div
                      key={clause.id || idx}
                      className="p-4 sm:p-5 rounded-2xl bg-slate-50/70 border border-slate-200 hover:border-slate-300 transition-colors space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-1">
                          <span className="px-2.5 py-1 rounded-lg bg-[#1B2B48] text-white text-[10px] font-black uppercase tracking-wider shrink-0">
                            {clause.number || `CLÁUSULA ${idx + 1}ª`}
                          </span>
                          <input
                            type="text"
                            disabled={!isOwnerOrManager}
                            value={clause.title || ''}
                            onChange={(e) => {
                              const updated = [...(contractTemplate.clauses || [])];
                              updated[idx] = { ...updated[idx], title: e.target.value };
                              setContractTemplate(prev => ({ ...prev, clauses: updated }));
                            }}
                            placeholder="Título da cláusula (ex: Do Objeto e Projeto Técnico)"
                            className="flex-1 px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none disabled:opacity-60"
                          />
                        </div>

                        {isOwnerOrManager && (
                          <div className="flex items-center gap-1 self-end sm:self-auto">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMoveClause(idx, 'up')}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 disabled:opacity-30 transition-colors cursor-pointer"
                              title="Mover para cima"
                            >
                              <ChevronUp className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === (contractTemplate.clauses || []).length - 1}
                              onClick={() => handleMoveClause(idx, 'down')}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 disabled:opacity-30 transition-colors cursor-pointer"
                              title="Mover para baixo"
                            >
                              <ChevronDown className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveClause(idx)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              title="Remover cláusula"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>

                      <textarea
                        rows={3}
                        disabled={!isOwnerOrManager}
                        value={clause.text || ''}
                        onChange={(e) => {
                          const updated = [...(contractTemplate.clauses || [])];
                          updated[idx] = { ...updated[idx], text: e.target.value };
                          setContractTemplate(prev => ({ ...prev, clauses: updated }));
                        }}
                        placeholder="Digite o conteúdo completo desta cláusula..."
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs leading-relaxed font-normal text-slate-800 bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none disabled:opacity-60"
                      />
                    </div>
                  ))}

                  {isOwnerOrManager && (
                    <button
                      type="button"
                      onClick={handleAddClause}
                      className="w-full py-3 rounded-2xl border-2 border-dashed border-slate-300 hover:border-emerald-500 hover:bg-emerald-50/40 text-slate-600 hover:text-emerald-700 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Adicionar Nova Cláusula</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {isOwnerOrManager && (
              <div className="flex justify-end pt-4 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={isSavingContractTemplate}
                  className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-black flex items-center space-x-2 shadow-md shadow-emerald-700/20 transition-colors cursor-pointer"
                >
                  {isSavingContractTemplate ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Salvando Modelo...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>Salvar Modelo de Contrato</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </form>
        </div>
      </div>
      )}

      {/* MODAL NOVA / EDITAR FINANCEIRA */}
      {isPartnerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  {editingPartner ? 'Editar Financeira' : 'Adicionar Financeira / Acréscimo'}
                </h3>
                <p className="text-[11px] text-slate-400 font-medium">
                  Configure o banco conveniado e sua taxa de retenção
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPartnerModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePartner} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-black uppercase text-slate-700">
                  Nome da Financeira ou Acréscimo *
                </label>
                <input
                  type="text"
                  required
                  value={partnerName}
                  onChange={(e) => setPartnerName(e.target.value)}
                  placeholder="Ex: Santander Financiamentos, BV Financeira, Losango"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-black text-xs text-slate-800 outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/15"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-black uppercase text-slate-700">
                    Retenção (%) *
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      value={partnerRetention}
                      onChange={(e) => setPartnerRetention(e.target.value)}
                      placeholder="10.0"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-black text-xs text-slate-800 outline-none focus:border-slate-900 pr-8"
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-bold text-slate-400 text-xs">%</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-black uppercase text-slate-700">
                    Máximo Parcelas *
                  </label>
                  <select
                    value={partnerMaxInstallments}
                    onChange={(e) => setPartnerMaxInstallments(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-black text-xs text-slate-800 outline-none focus:border-slate-900 bg-white"
                  >
                    {[6, 10, 12, 18, 24, 30, 36, 48].map((n) => (
                      <option key={n} value={n}>{n}x</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsPartnerModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:text-slate-900 font-bold text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingPartner}
                  className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-extrabold text-xs shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  {isSavingPartner ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Salvando...</span>
                    </>
                  ) : (
                    <span>Salvar Financeira</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};

