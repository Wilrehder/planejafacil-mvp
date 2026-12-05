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
  StoreCommercialSettings 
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
import { StoreContractTemplate, ContractClause } from '../../types';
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
      };

      const res = await saveStoreCommercialSettings(payload);
      if (!res.success) throw new Error(res.error || 'Falha ao salvar taxas.');

      setCommercialSettings(payload);
      showToast('Taxas do cartão e desconto atualizadas com sucesso!');
    } catch (err: any) {
      showToast(err.message || 'Erro ao salvar configurações.', 'error');
    } finally {
      setIsSavingCardSettings(false);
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

