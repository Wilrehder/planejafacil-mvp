import React, { useState, useEffect, useMemo } from 'react';
import { 
  Download, 
  Search, 
  Store as StoreIcon, 
  Plus, 
  MessageCircle, 
  Sparkles, 
  Lock,
  X,
  RefreshCw,
  LogOut,
  FileText,
  AlertTriangle,
  Ban,
  ChevronDown,
  Upload,
  Trash2,
  Package,
  ClipboardList,
  UserPlus
} from 'lucide-react';
import { cancelStoreOrder } from '../../lib/erpService';
import {
  saveLeadCommercialProposal,
  updateLeadStageOnServer,
  updateLeadRegistrationData,
  convertLeadToOrderOnServer,
  uploadAndAttachProposal,
} from '../../lib/crmService';
import { parsePromobXML } from '../../lib/promobParser';
import { formatBusinessDays } from '../../lib/customerContractService';
import { FactoryPurchasingView } from './FactoryPurchasingView';
import { useApp } from '../../context/AppContext';
import { LeadStatus, Lead } from '../../types';
import { LeadDetailDrawer } from './LeadDetailDrawer';
import { MerchantERP } from './MerchantERP';
import { MerchantAnalytics } from './MerchantAnalytics';
import { OrderFolderModal } from './OrderFolderModal';
import { MerchantFinancialModal } from './MerchantFinancialModal';
import { MerchantMetaIntegration } from './MerchantMetaIntegration';
import { parseMetaOAuthCallbackFromUrl } from '../../lib/metaService';
import { AssemblerMobileView } from './AssemblerMobileView';
import { SignContractModal } from './SignContractModal';
import { StoreContractModal } from '../admin/StoreContractModal';
import { ConventionalFurnitureView } from './ConventionalFurnitureView';
import { MerchantSettingsView } from './MerchantSettingsView';
import { MerchantCalendarView } from './MerchantCalendarView';
import { MerchantSidebar } from './MerchantSidebar';
import { MerchantTeamSection } from './MerchantTeamSection';
import { AfterSalesView } from './AfterSalesView';
import { SalesPerformancePanel } from './SalesPerformancePanel';
import { Menu } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { switchDevelopmentStoreSession } from '../../lib/authService';
import { processExpiredLeadSlas } from '../../lib/teamService';
import { canAccessMerchantTab, getDefaultMerchantTab, getRolePermissions, STORE_ROLE_META } from '../../lib/permissions';

const STORE_ID_TO_TENANT_UUID: Record<string, string> = {
  'store-mogi': 'b1010000-0000-0000-0000-000000000001',
  'store-suzano': '202bb2d5-00d4-426b-a72a-aacfe776977a',
  'store-guarulhos': 'b1030000-0000-0000-0000-000000000003',
  'store-sjc': 'b1040000-0000-0000-0000-000000000004',
  'store-arujah': 'b1050000-0000-0000-0000-000000000005',
  'store-sorocaba': 'b1060000-0000-0000-0000-000000000006',
};

export const MerchantDashboard: React.FC = () => {
  const { 
    leads, 
    setSelectedLeadForDetail, 
    stores, 
    updateLeadStatus, 
    addLead,
    merchantTab,
    setMerchantTab,
    selectedOrderForFolder,
    setSelectedOrderForFolder,
    currentUser,
    orders,
    refreshStores,
    logout,
    isHomologationMode,
    setRole,
  } = useApp();
  const [selectedStoreId, setSelectedStoreId] = useState<string>(
    currentUser?.tenantId || currentUser?.storeId || ''
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [activeStatusTab, setActiveStatusTab] = useState<string>('todos');
  const [sourceFilter, setSourceFilter] = useState<'todos' | 'plataforma' | 'externo'>('todos');
  const [sellerFilter, setSellerFilter] = useState<string>('todos');
  const [leadsLoadError, setLeadsLoadError] = useState<string | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [commissionsMonth, setCommissionsMonth] = useState(() => new Date().toISOString().slice(0, 7));

  // Modal States
  const [isCreateMenuOpen, setIsCreateMenuOpen] = useState(false);
  const [createMode, setCreateMode] = useState<'lead' | 'orcamento' | 'pedido'>('lead');
  const [isAddLeadModalOpen, setIsAddLeadModalOpen] = useState(false);
  const [quickXmlEnvs, setQuickXmlEnvs] = useState<Array<{
    id: string;
    name: string;
    file: File;
    budgetValue: number;
    factoryCost: number;
  }>>([]);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);
  const [isFinancialModalOpen, setIsFinancialModalOpen] = useState(false);
  const [isViewContractModalOpen, setIsViewContractModalOpen] = useState(false);
  const [isSignContractModalOpen, setIsSignContractModalOpen] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [cancelTargetLead, setCancelTargetLead] = useState<Lead | null>(null);
  const [cancelReasonText, setCancelReasonText] = useState('');
  const [isCancellingFromTable, setIsCancellingFromTable] = useState(false);

  // New Lead / Quote / Quick Order Form State
  const [newLeadForm, setNewLeadForm] = useState({
    name: '',
    phone: '',
    email: '',
    cpf: '',
    address: '',
    desiredDays: '45',
    city: '',
    state: 'SP',
    environment: 'Cozinha & Dormitório',
    source: 'balcao' as 'instagram' | 'google' | 'indicacao' | 'balcao',
    estimatedMin: 15000,
    estimatedMax: 22000,
    totalOrderValue: 0,
  });

  // Sincronizar tenant da loja logada (nunca fazer fallback para loja de outro cliente)
  useEffect(() => {
    if (currentUser?.tenantId && selectedStoreId !== currentUser.tenantId) {
      setSelectedStoreId(currentUser.tenantId);
    } else if (!currentUser?.tenantId && currentUser?.role !== 'platform_admin') {
      setSelectedStoreId('');
    }
  }, [currentUser?.tenantId, currentUser?.role]);

  // Loja parceira autenticada (garante isolamento do lojista com base na sua conta)
  const fallbackStore = {
    id: currentUser?.tenantId || '',
    name: currentUser?.fullName || 'Minha Loja Parceira',
    city: 'São Paulo',
    state: 'SP',
    plan: 'Pro' as const,
    regionServed: 'SP',
    leadsCount: 0,
    status: 'Ativa' as const,
    phone: '',
    email: currentUser?.email || '',
  };
  
  // Identifica todas as lojas pertencentes ao mesmo proprietário
  const userEmail = currentUser?.email?.toLowerCase().trim();
  const ownedStores = stores.filter((s) => {
    if (currentUser?.tenantId && s.id === currentUser.tenantId) return true;
    if (userEmail && s.email && s.email.toLowerCase().trim() === userEmail) return true;
    return false;
  });
  const isMultiStoreOwner = ownedStores.length > 1;

  const currentStore = 
    ownedStores.find((s) => s.id === selectedStoreId) ||
    stores.find((s) => (currentUser?.tenantId && s.id === currentUser.tenantId) || (currentUser?.storeId && s.id === currentUser.storeId)) ||
    ownedStores[0] ||
    (currentUser?.role === 'platform_admin' ? stores[0] : undefined) ||
    fallbackStore;

  // Plano real oficial da loja (sem sobreposição manual)
  const activePlan = currentStore.plan;
  const isProPlan = activePlan === 'Pro';

  const perms = getRolePermissions(currentUser?.role);
  const isStoreOwner = perms.canViewB2BBilling;
  const isStoreAssembler = perms.isMobileAssemblerOnly;

  // Detectar retorno do OAuth Meta (Facebook/Instagram) e abrir automaticamente a aba Redes Sociais
  useEffect(() => {
    const callback = parseMetaOAuthCallbackFromUrl();
    if (callback && !isStoreAssembler && canAccessMerchantTab(currentUser?.role, 'meta')) {
      setMerchantTab('meta');
    }
  }, [currentUser?.role, isStoreAssembler]);

  // Redirecionar para aba inicial permitida caso a aba atual não pertença ao perfil
  useEffect(() => {
    if (currentUser?.role && !isStoreAssembler && !canAccessMerchantTab(currentUser.role, merchantTab)) {
      setMerchantTab(getDefaultMerchantTab(currentUser.role));
    }
  }, [currentUser?.role, merchantTab, isStoreAssembler]);

  const isContractSignedAndCurrent = !!currentStore?.contractSignedAt && !currentStore?.contractReissueRequired;

  useEffect(() => {
    if (isStoreOwner && currentStore && currentStore.id && !isContractSignedAndCurrent) {
      setIsSignContractModalOpen(true);
    }
  }, [isContractSignedAndCurrent, isStoreOwner, currentStore?.id]);

  const [realDbLeads, setRealDbLeads] = useState<Lead[]>([]);
  const [loadingRealLeads, setLoadingRealLeads] = useState<boolean>(false);

  // Autenticação correspondente à loja selecionada para garantir isolamento Multi-Tenant
  const syncStoreAuthAndFetch = async () => {
    const activeTenantId = selectedStoreId === 'all'
      ? 'all'
      : (selectedStoreId || currentUser?.tenantId || currentStore.id);

    if (!activeTenantId) {
      setRealDbLeads([]);
      return;
    }

    setLoadingRealLeads(true);
    setServerError(null);
    setLeadsLoadError(null);

    try {
      if (!currentUser && selectedStoreId !== 'all') {
        await switchDevelopmentStoreSession(selectedStoreId);
      }

      if (activeTenantId && activeTenantId !== 'all') {
        await processExpiredLeadSlas(activeTenantId);
      }

      const res = await supabase.rpc('get_store_leads', {
        p_tenant_id: activeTenantId,
      });

      if (!res.error && res.data && res.data.success && Array.isArray(res.data.leads)) {
        const mapped = res.data.leads.map((l: any) => ({
          ...l,
          assignedStoreId: l.assignedStoreId || activeTenantId,
          assignedStoreName: l.assignedStoreName || currentStore.name,
          environmentsData: l.environmentsData || [],
          notesList: l.notesList || [],
        }));

        // Deduplica leads por assignmentId ou id para prevenir duplicatas no CRM
        const seenIds = new Set<string>();
        const uniqueLeads: Lead[] = [];
        for (const l of mapped) {
          const key = l.assignmentId || l.id;
          if (!seenIds.has(key)) {
            seenIds.add(key);
            uniqueLeads.push(l);
          }
        }
        setRealDbLeads(uniqueLeads);
      } else {
        setLeadsLoadError(res.error?.message || res.data?.error || 'Não foi possível carregar os leads do CRM.');
      }
    } catch (err: any) {
      console.warn('Erro ao consultar leads da loja no PostgreSQL:', err);
      setLeadsLoadError('Falha de comunicação ao carregar os leads do CRM.');
    } finally {
      setLoadingRealLeads(false);
    }
  };

  useEffect(() => {
    syncStoreAuthAndFetch();
  }, [selectedStoreId, currentUser?.tenantId]);

  const handleStageChange = async (lead: Lead, targetStatus: LeadStatus) => {
    setServerError(null);
    if ((targetStatus === 'orcado' || targetStatus === 'convertido' || targetStatus === 'perdido') && !lead.attachmentName) {
      setServerError(`⚠️ Ação Obrigatória: Para mover para "${targetStatus === 'orcado' ? 'Orçado' : targetStatus}", anexe o projeto ou arquivo do Promob.`);
      setSelectedLeadForDetail(lead);
      return;
    }

    const assignmentId = lead.assignmentId || lead.id;

    // Atualização otimista imediata no Kanban para resposta instantânea na interface
    setRealDbLeads((prev) =>
      prev.map((l) => (l.id === lead.id || (lead.assignmentId && l.assignmentId === lead.assignmentId) ? { ...l, status: targetStatus } : l))
    );

    try {
      const { data, error } = await supabase.rpc('update_lead_stage', {
        p_assignment_id: assignmentId,
        p_new_status: targetStatus,
      });

      if (error || !data?.success) {
        const msg = error?.message || data?.error || 'Erro ao atualizar estágio do lead no servidor.';
        setServerError(msg);
        // Em caso de erro, reverte recarregando os dados oficiais do servidor
        await syncStoreAuthAndFetch();
        return;
      }

      if (targetStatus === 'convertido') {
        await supabase.rpc('convert_lead_to_order', {
          p_assignment_id: assignmentId,
        });
      }

      updateLeadStatus(lead.id, targetStatus);
      await syncStoreAuthAndFetch();
    } catch (err: any) {
      setServerError(err?.message || 'Erro inesperado.');
      await syncStoreAuthAndFetch();
    }
  };

  // Leads reais da loja autenticada no PostgreSQL
  const storeLeads = realDbLeads;

  // Time and Financial calculations
  const platformLeadsCount = storeLeads.filter(l => !l.isExternal && l.source !== 'instagram' && l.source !== 'google' && l.source !== 'indicacao' && l.source !== 'balcao').length;
  const payPerLeadCostTotal = platformLeadsCount * 50;

  const crmSellers = useMemo(() => {
    const map = new Map<string, string>();
    storeLeads.forEach((l) => {
      if (l.assignedUserId) {
        map.set(l.assignedUserId, l.assignedUserName || 'Vendedor');
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [storeLeads]);

  // Base filtrada por busca, origem e responsável (usada nos contadores do Pipeline Executivo)
  const baseFilteredLeads = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return storeLeads.filter((lead) => {
      const matchesSearch =
        lead.name.toLowerCase().includes(q) ||
        (lead.phone || '').toLowerCase().includes(q) ||
        lead.city.toLowerCase().includes(q) ||
        lead.environment.toLowerCase().includes(q);
      const isExt =
        lead.isExternal ||
        lead.source === 'instagram' ||
        lead.source === 'google' ||
        lead.source === 'indicacao' ||
        lead.source === 'balcao';
      const matchesSource =
        sourceFilter === 'todos' ||
        (sourceFilter === 'plataforma' && !isExt) ||
        (sourceFilter === 'externo' && isExt);
      const matchesSeller =
        !perms.canReassignLeads ||
        sellerFilter === 'todos' ||
        lead.assignedUserId === sellerFilter;
      return matchesSearch && matchesSource && matchesSeller;
    });
  }, [storeLeads, searchQuery, sourceFilter, sellerFilter, perms.canReassignLeads]);

  const filteredLeads = useMemo(() => {
    if (activeStatusTab === 'todos') return baseFilteredLeads;
    return baseFilteredLeads.filter((lead) => lead.status === activeStatusTab);
  }, [baseFilteredLeads, activeStatusTab]);

  const pipelineStats = useMemo(() => {
    const stages: { id: string; label: string }[] = [
      { id: 'todos', label: 'Todos' },
      { id: 'novo', label: 'Novos' },
      { id: 'em_atendimento', label: 'Em Atendimento' },
      { id: 'orcado', label: 'Orçados' },
      { id: 'em_acompanhamento', label: 'Acompanhamento' },
      { id: 'convertido', label: 'Fechados' },
      { id: 'perdido', label: 'Perdidos' },
    ];
    return stages.map((st) => {
      const slice =
        st.id === 'todos'
          ? baseFilteredLeads
          : baseFilteredLeads.filter((l) => l.status === st.id);
      const totalValue = slice.reduce(
        (acc, l) => acc + (l.commercialProposal?.finalOrderTotal || l.estimatedMin || 0),
        0
      );
      return { ...st, count: slice.length, totalValue };
    });
  }, [baseFilteredLeads]);

  const handleOpenCreateModal = (mode: 'lead' | 'orcamento' | 'pedido') => {
    setIsCreateMenuOpen(false);
    if (!isProPlan) {
      setIsUpgradeModalOpen(true);
      return;
    }
    setCreateMode(mode);
    setQuickXmlEnvs([]);
    setNewLeadForm({
      name: '',
      phone: '',
      email: '',
      cpf: '',
      address: '',
      desiredDays: '45',
      city: currentStore.city || '',
      state: currentStore.state || 'SP',
      environment: mode === 'lead' ? 'Cozinha & Dormitório' : '',
      source: mode === 'lead' ? 'instagram' : 'balcao',
      estimatedMin: 15000,
      estimatedMax: 22000,
      totalOrderValue: 0,
    });
    setIsAddLeadModalOpen(true);
  };

  const handleQuickXmlUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const remaining = Math.max(0, 10 - quickXmlEnvs.length);
    const chosen = files.slice(0, remaining);
    const parsedList: typeof quickXmlEnvs = [];
    for (let i = 0; i < chosen.length; i++) {
      const file = chosen[i];
      try {
        const xmlText = await file.text();
        const parsed = parsePromobXML(xmlText);
        const cleanFileName = file.name.replace(/\.xml$/i, '').replace(/[_-]+/g, ' ').trim();
        parsedList.push({
          id: `qxml-${Date.now()}-${i}`,
          name: parsed?.projectName || cleanFileName || `Ambiente ${quickXmlEnvs.length + i + 1}`,
          file,
          budgetValue: parsed?.budgetValue || 0,
          factoryCost: parsed?.factoryOrderCost || 0,
        });
      } catch {
        const cleanFileName = file.name.replace(/\.xml$/i, '').replace(/[_-]+/g, ' ').trim();
        parsedList.push({
          id: `qxml-${Date.now()}-${i}`,
          name: cleanFileName || `Ambiente ${quickXmlEnvs.length + i + 1}`,
          file,
          budgetValue: 0,
          factoryCost: 0,
        });
      }
    }
    const next = [...quickXmlEnvs, ...parsedList];
    setQuickXmlEnvs(next);
    const totalBudget = next.reduce((acc, item) => acc + item.budgetValue, 0);
    const envSummary = next.map((item) => item.name.trim()).filter(Boolean).join(', ');
    setNewLeadForm((prev) => ({
      ...prev,
      environment: envSummary || prev.environment,
      estimatedMax: totalBudget > 0 ? totalBudget : prev.estimatedMax,
      totalOrderValue: totalBudget > 0 ? totalBudget : prev.totalOrderValue,
    }));
  };

  const handleCreateExternalLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);

    if (!isProPlan) {
      setIsAddLeadModalOpen(false);
      setIsUpgradeModalOpen(true);
      return;
    }

    setIsSubmittingCreate(true);
    try {
      const envTitle =
        newLeadForm.environment.trim() ||
        quickXmlEnvs.map((q) => q.name.trim()).filter(Boolean).join(', ') ||
        'Mobiliário sob medida';
      const xmlTotal = quickXmlEnvs.reduce((acc, q) => acc + (Number(q.budgetValue) || 0), 0);
      const xmlCost = quickXmlEnvs.reduce((acc, q) => acc + (Number(q.factoryCost) || 0), 0);
      const effectiveOrderTotal =
        createMode === 'pedido'
          ? (Number(newLeadForm.totalOrderValue) || xmlTotal || Number(newLeadForm.estimatedMax) || 15000)
          : (xmlTotal || Number(newLeadForm.estimatedMax) || 22000);
      const effectiveMin = xmlCost > 0 ? xmlCost : Number(newLeadForm.estimatedMin) || effectiveOrderTotal;

      const { data, error } = await supabase.rpc('create_external_lead', {
        p_name: newLeadForm.name,
        p_phone: newLeadForm.phone,
        p_environment: envTitle,
        p_source: newLeadForm.source,
        p_city: newLeadForm.city || currentStore.city,
        p_state_uf: newLeadForm.state || 'SP',
        p_estimated_min: effectiveMin,
        p_estimated_max: effectiveOrderTotal,
        p_email: newLeadForm.email || null,
      });

      if (error || !data?.success) {
        const errMsg = error?.message || data?.error || 'Erro ao cadastrar registro no servidor.';
        setServerError(errMsg);
        if (errMsg.includes('Plano Pro')) {
          setIsAddLeadModalOpen(false);
          setIsUpgradeModalOpen(true);
        }
        return;
      }

      const assignmentId = data.assignment_id as string | undefined;

      if (assignmentId && (createMode === 'orcamento' || createMode === 'pedido')) {
        if (newLeadForm.cpf.trim() || newLeadForm.address.trim() || newLeadForm.desiredDays.trim()) {
          await updateLeadRegistrationData(assignmentId, {
            name: newLeadForm.name.trim(),
            phone: newLeadForm.phone.trim(),
            email: newLeadForm.email.trim(),
            cpf: newLeadForm.cpf.trim(),
            billingAddress: newLeadForm.address.trim(),
            installationAddress: newLeadForm.address.trim(),
            desiredDeadline: newLeadForm.desiredDays.trim()
              ? formatBusinessDays(newLeadForm.desiredDays.trim())
              : undefined,
          });
        }

        const firstXml = quickXmlEnvs[0]?.file;
        if (firstXml) {
          await uploadAndAttachProposal(assignmentId, firstXml, activeTenantUuid);
        }

        if (quickXmlEnvs.length > 0 || createMode === 'pedido' || effectiveOrderTotal > 0) {
          const proposalPayload = {
            promobValue: effectiveOrderTotal,
            promobCost: xmlCost,
            promobFileName: quickXmlEnvs.map((q) => q.file.name).join(', ') || 'Cadastro Direto',
            promobProjectName: envTitle,
            promobEnvironments:
              quickXmlEnvs.length > 0
                ? quickXmlEnvs.map((q) => ({
                    id: q.id,
                    name: q.name,
                    fileName: q.file.name,
                    budgetValue: q.budgetValue,
                    factoryCost: q.factoryCost,
                  }))
                : undefined,
            conventionalTotal: 0,
            subtotal: effectiveOrderTotal,
            discountPct: 0,
            discountAmount: 0,
            subtotalAfterDiscount: effectiveOrderTotal,
            paymentMethod: 'pix',
            paymentMethodLabel: 'A definir / Pix',
            installments: 1,
            installmentValue: effectiveOrderTotal,
            paymentFeePct: 0,
            paymentFeeAmount: 0,
            passFeeToClient: false,
            finalOrderTotal: effectiveOrderTotal,
            netStoreReceives: effectiveOrderTotal,
            netStoreValue: effectiveOrderTotal,
            estimatedCost: xmlCost,
            estimatedProfit: effectiveOrderTotal - xmlCost,
          };
          await saveLeadCommercialProposal(assignmentId, proposalPayload);
          await updateLeadStageOnServer(assignmentId, 'orcado');
        }

        if (createMode === 'pedido') {
          await updateLeadStageOnServer(assignmentId, 'convertido');
          const convRes = await convertLeadToOrderOnServer(assignmentId, effectiveOrderTotal);
          setIsAddLeadModalOpen(false);
          setQuickXmlEnvs([]);
          await syncStoreAuthAndFetch();
          if (convRes.success) {
            setMerchantTab('erp');
          }
          return;
        }
      }

      setIsAddLeadModalOpen(false);
      setQuickXmlEnvs([]);
      await syncStoreAuthAndFetch();
    } catch (err: any) {
      setServerError(err?.message || 'Falha ao conectar com o banco.');
    } finally {
      setIsSubmittingCreate(false);
    }
  };

  const handleExportCSV = () => {
    const headers = ['ID', 'Cliente', 'Telefone', 'Cidade', 'Ambiente', 'Origem', 'Min Estimado (R$)', 'Max Estimado (R$)', 'Status', 'Data'];
    const rows = filteredLeads.map((l) => [
      l.id,
      `"${l.name}"`,
      `"${l.phone}"`,
      `"${l.city}"`,
      `"${l.environment}"`,
      `"${l.source || 'Plataforma'}"`,
      l.estimatedMin,
      l.estimatedMax,
      l.status,
      new Date(l.createdAt).toLocaleDateString('pt-BR'),
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `leads_${currentStore.name.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(val);
  };

  const openWhatsApp = (phone: string, clientName: string, envName: string) => {
    const cleanPhone = phone.replace(/\D/g, '');
    const phoneWithCountry = cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`;
    const text = encodeURIComponent(`Olá ${clientName}, tudo bem? Sou da loja ${currentStore.name}. Vi sua simulação de móveis para ${envName} e gostaria de apresentar uma condição especial para o seu projeto!`);
    window.open(`https://wa.me/${phoneWithCountry}?text=${text}`, '_blank');
  };

  const formatLeadAge = (createdAt: string) => {
    const ms = Date.now() - new Date(createdAt).getTime();
    const days = Math.floor(ms / (1000 * 60 * 60 * 24));
    if (isNaN(days) || days <= 0) return 'Hoje';
    if (days < 7) return `${days}d`;
    return new Date(createdAt).toLocaleDateString('pt-BR');
  };

  // SE FOR MONTADOR: Carregar direto a Interface 100% Mobile
  if (isStoreAssembler) {
    return <AssemblerMobileView orders={orders} onRefreshOrders={syncStoreAuthAndFetch} />;
  }

  // Conta órfã (sem tenant_id e sem loja vinculada)
  const isOrphanAuthenticatedAccount = Boolean(
    currentUser &&
    !currentUser.tenantId &&
    currentUser.role !== 'platform_admin' &&
    ownedStores.length === 0
  );

  if (isOrphanAuthenticatedAccount) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 max-w-md w-full text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-black text-slate-900">Conta sem loja vinculada</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Seu usuário (<strong>{currentUser?.email}</strong>) ainda não está associado a nenhuma loja parceira ativa. Solicite ao administrador do SaaS que realize o vínculo na aba de Lojas Parceiras.
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sair da Conta</span>
          </button>
        </div>
      </div>
    );
  }

  const activeTenantUuid =
    selectedStoreId === 'all'
      ? (currentUser?.tenantId || currentStore.id)
      : (STORE_ID_TO_TENANT_UUID[selectedStoreId] || selectedStoreId || currentStore.id);

  const activeRoleMeta =
    currentUser?.role && currentUser.role !== 'platform_admin'
      ? STORE_ROLE_META[currentUser.role as keyof typeof STORE_ROLE_META]
      : null;

  const merchantPageTitle: Record<string, string> = {
    dashboard: 'CRM Comercial',
    erp: 'ERP & Produção',
    agenda: 'Agenda',
    assistencia: 'Assistência Técnica (SAC)',
    equipe: 'Funcionários',
    fila: 'Fila da Vez & SLA',
    comissoes: currentUser?.role === 'store_operator' ? 'Metas & Comissão' : 'Comissões & Fechamento',
    moveis_convencionais: 'Móveis Convencionais',
    meta: 'Redes Sociais (Meta)',
    analytics: 'Financeiro & DRE',
    settings: 'Configurações',
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <MerchantSidebar
        activeTab={merchantTab}
        onSelectTab={setMerchantTab}
        onOpenB2BInvoices={() => setIsFinancialModalOpen(true)}
        onOpenB2BContract={() => setIsViewContractModalOpen(true)}
        userRole={currentUser?.role}
        storeName={currentStore.name}
        contractSigned={isContractSignedAndCurrent}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col font-sans">
        {/* TOPBAR ÚNICA ENXUTA (48px) */}
        <header className="h-12 bg-white border-b border-slate-200 px-3 sm:px-5 flex items-center justify-between gap-3 sticky top-0 z-30 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="lg:hidden p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer shrink-0"
              aria-label="Abrir menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate">
              {merchantPageTitle[merchantTab] || 'Painel da Loja'}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isMultiStoreOwner ? (
              <div className="hidden sm:flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1">
                <StoreIcon className="w-3.5 h-3.5 text-emerald-600" />
                <select
                  value={selectedStoreId}
                  onChange={(e) => setSelectedStoreId(e.target.value)}
                  className="text-xs font-bold text-slate-800 bg-transparent outline-none cursor-pointer"
                >
                  <option value="all">Todas as Unidades</option>
                  {ownedStores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.city})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="hidden sm:flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs">
                <StoreIcon className="w-3.5 h-3.5 text-emerald-600" />
                <span className="font-bold text-slate-900">{currentStore.name}</span>
                <span className={`text-[10px] font-extrabold px-1.5 py-0.2 rounded ${
                  isProPlan ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-700'
                }`}>
                  {isProPlan ? 'Pro' : 'Básico'}
                </span>
              </div>
            )}

            <button
              onClick={syncStoreAuthAndFetch}
              disabled={loadingRealLeads}
              title="Sincronizar dados em tempo real"
              className="p-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-600 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRealLeads ? 'animate-spin text-emerald-600' : ''}`} />
            </button>

            {isHomologationMode && (
              <select
                value="merchant"
                onChange={(e) => setRole(e.target.value as any)}
                className="hidden md:block px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
                title="Alternar modo em homologação"
              >
                <option value="merchant">Modo: Lojista</option>
                <option value="admin">Modo: Admin</option>
                <option value="consumer">Modo: Consumidor</option>
              </select>
            )}

            {currentUser?.fullName && (
              <div className="hidden md:flex items-center gap-1.5 pl-1 border-l border-slate-200">
                <span className="text-xs font-bold text-slate-800 truncate max-w-[130px]">
                  {currentUser.fullName.split(' ')[0]}
                </span>
                {activeRoleMeta && (
                  <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded border ${activeRoleMeta.badgeClass}`}>
                    {activeRoleMeta.shortLabel}
                  </span>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={logout}
              title="Encerrar sessão"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-red-50 hover:text-red-600 border border-slate-200 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </header>

        <div className="flex-1 p-3 sm:p-5 space-y-4">

      {merchantTab === 'settings' && perms.canViewCommercialSettings ? (
        <MerchantSettingsView tenantId={activeTenantUuid} />
      ) : merchantTab === 'equipe' && perms.canViewTeam ? (
        <MerchantTeamSection
          tenantId={activeTenantUuid}
          userRole={currentUser?.role || 'store_owner'}
          mode="equipe"
        />
      ) : merchantTab === 'fila' && perms.canManageLeadQueue ? (
        <MerchantTeamSection
          tenantId={activeTenantUuid}
          userRole={currentUser?.role || 'store_owner'}
          mode="fila"
        />
      ) : merchantTab === 'assistencia' && perms.canManageTechnicalAssistance ? (
        <AfterSalesView
          tenantId={activeTenantUuid}
          orders={orders}
          canManage={perms.canManageTechnicalAssistance}
          onAssistanceSaved={syncStoreAuthAndFetch}
        />
      ) : merchantTab === 'comissoes' && perms.canViewCommissionsPanel ? (
        <SalesPerformancePanel
          tenantId={activeTenantUuid}
          month={commissionsMonth}
          onMonthChange={setCommissionsMonth}
          userId={currentUser?.userId}
          userRole={currentUser?.role || 'store_owner'}
        />
      ) : merchantTab === 'meta' && (perms.canViewCommercialSettings || perms.canManageLeadQueue) ? (
        <MerchantMetaIntegration
          storeId={activeTenantUuid}
          storeName={currentStore.name}
          storePlan={activePlan}
        />
      ) : merchantTab === 'moveis_convencionais' && perms.canViewConventionalFurniture ? (
        <ConventionalFurnitureView tenantId={activeTenantUuid} />
      ) : merchantTab === 'erp' && perms.canViewErp ? (
        <MerchantERP merchantPlan={activePlan} storeId={selectedStoreId === 'all' ? 'all' : activeTenantUuid} />
      ) : merchantTab === 'compras' && perms.canViewPurchasing ? (
        <FactoryPurchasingView
          tenantId={activeTenantUuid}
          storeName={currentStore.name}
          userName={currentUser?.fullName}
        />
      ) : merchantTab === 'agenda' && perms.canViewAgenda ? (
        <MerchantCalendarView
          tenantId={activeTenantUuid}
          storeName={currentStore.name}
          userId={currentUser?.userId}
          userRole={currentUser?.role || 'store_owner'}
        />
      ) : merchantTab === 'analytics' && perms.canViewFinancialDre ? (
        isProPlan ? <MerchantAnalytics storeId={selectedStoreId === 'all' ? 'all' : activeTenantUuid} /> : (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-3xl mx-auto my-8 shadow-sm">
            <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-amber-200">
              <Lock className="w-8 h-8" />
            </div>
            
            <span className="inline-block bg-amber-100 text-amber-800 text-xs font-bold px-3 py-1 rounded-full mb-3 uppercase tracking-wider">
              Recurso Exclusivo do Plano Pro
            </span>

            <h2 className="text-2xl font-extrabold text-slate-900 mb-2">
              Dashboard de Analytics Avançado
            </h2>

            <p className="text-sm text-slate-600 leading-relaxed max-w-xl mx-auto mb-6">
              O módulo de Analytics exige o <strong>Plano Pro</strong> para acessar inteligência de vendas, ticket médio, comparativo mês a mês e indicadores do ERP operacional.
            </p>
          </div>
        )
      ) : perms.canViewCrm ? (
        <div className="space-y-3.5">
          {/* FAIXA INTERATIVA DE PIPELINE EXECUTIVO */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {pipelineStats.map((st) => {
              const active = activeStatusTab === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setActiveStatusTab(st.id)}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                      : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-200'
                  }`}
                >
                  <div className={`text-[10px] font-bold uppercase truncate ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                    {st.label}
                  </div>
                  <div className="flex items-baseline justify-between gap-1 mt-1">
                    <span className="text-base font-black leading-none">{st.count}</span>
                    <span className={`text-[10px] font-bold tabular-nums truncate ${active ? 'text-emerald-300' : 'text-emerald-700'}`}>
                      {formatCurrency(st.totalValue)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* CRM EXECUTIVO (TOOLBAR ÚNICA + TABELA COMERCIAL INTELIGENTE) */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            {leadsLoadError && (
              <div className="mx-4 mt-3 p-3 bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold rounded-xl flex items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{leadsLoadError}</span>
                </span>
                <button
                  type="button"
                  onClick={syncStoreAuthAndFetch}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer shrink-0"
                >
                  Tentar novamente
                </button>
              </div>
            )}

            {serverError && (
              <div className="mx-4 mt-3 p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl flex items-center justify-between animate-in fade-in">
                <span>⚠️ {serverError}</span>
                <button onClick={() => setServerError(null)} className="text-red-400 hover:text-red-700 font-black ml-2">✕</button>
              </div>
            )}

            <div className="p-3.5 sm:px-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
              {/* Busca + Origem + Vendedor */}
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative flex-1 min-w-[200px] max-w-md">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar cliente, telefone, cidade ou ambiente..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#439346]"
                  />
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                </div>

                {isProPlan && (
                  <select
                    value={sourceFilter}
                    onChange={(e) => setSourceFilter(e.target.value as any)}
                    className="bg-slate-100 text-slate-700 text-xs font-bold py-2 px-3 rounded-xl border-none focus:outline-none cursor-pointer"
                  >
                    <option value="todos">Origem: Todos</option>
                    <option value="plataforma">Da Plataforma</option>
                    <option value="externo">Leads Externos</option>
                  </select>
                )}

                {perms.canReassignLeads && crmSellers.length > 0 && (
                  <select
                    value={sellerFilter}
                    onChange={(e) => setSellerFilter(e.target.value)}
                    className="bg-slate-100 text-slate-700 text-xs font-bold py-2 px-3 rounded-xl border-none focus:outline-none cursor-pointer"
                  >
                    <option value="todos">Responsável: Todos</option>
                    {crmSellers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}

                {!perms.canReassignLeads && currentUser?.role === 'store_operator' && (
                  <span className="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold">
                    Minha Carteira
                  </span>
                )}
              </div>

              {/* Ações Principais */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {platformLeadsCount > 0 && (
                  <span
                    className="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold text-slate-600 tabular-nums"
                    title="Consumo Pay-Per-Lead na plataforma"
                  >
                    {platformLeadsCount} plataforma • {formatCurrency(payPerLeadCostTotal)}
                  </span>
                )}

                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center space-x-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar</span>
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsCreateMenuOpen((prev) => !prev)}
                    className={`px-3.5 py-2 rounded-xl font-bold text-xs flex items-center space-x-1.5 transition-all shadow-2xs cursor-pointer ${
                      isProPlan
                        ? 'bg-[#1B2B48] hover:bg-slate-800 text-white'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                    title={isProPlan ? 'Criar novo lead, orçamento ou pedido' : 'Recurso do Plano Pro'}
                  >
                    {isProPlan ? <Plus className="w-3.5 h-3.5 text-emerald-400" /> : <Lock className="w-3.5 h-3.5 text-amber-500" />}
                    <span>Criar</span>
                    <ChevronDown className="w-3.5 h-3.5 opacity-80" />
                  </button>

                  {isCreateMenuOpen && (
                    <div className="absolute right-0 mt-1.5 w-52 bg-white rounded-2xl border border-slate-200 shadow-xl py-1.5 z-40 animate-in fade-in">
                      <button
                        type="button"
                        onClick={() => handleOpenCreateModal('lead')}
                        className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-slate-800 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4 text-emerald-600" />
                        <div>
                          <div>Novo Lead</div>
                          <div className="text-[10px] font-normal text-slate-400">Atendimento inicial</div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenCreateModal('orcamento')}
                        className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-slate-800 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <ClipboardList className="w-4 h-4 text-blue-600" />
                        <div>
                          <div>Novo Orçamento</div>
                          <div className="text-[10px] font-normal text-slate-400">Importar XMLs Promob</div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenCreateModal('pedido')}
                        className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-slate-800 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Package className="w-4 h-4 text-indigo-600" />
                        <div>
                          <div>Novo Pedido</div>
                          <div className="text-[10px] font-normal text-slate-400">Venda direta / balcão</div>
                        </div>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Tabela Comercial */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-wider">
                    <th className="py-2.5 px-4">Cliente / Contato</th>
                    <th className="py-2.5 px-4">Projeto / Ambiente</th>
                    {perms.canReassignLeads && <th className="py-2.5 px-4">Responsável</th>}
                    <th className="py-2.5 px-4">Origem</th>
                    <th className="py-2.5 px-4">Valor (R$)</th>
                    <th className="py-2.5 px-4">Etapa</th>
                    <th className="py-2.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {filteredLeads.length === 0 ? (
                    <tr>
                      <td colSpan={perms.canReassignLeads ? 7 : 6} className="py-10 px-4 text-center text-slate-400 text-xs">
                        Nenhum atendimento encontrado para os filtros selecionados.
                      </td>
                    </tr>
                  ) : (
                    filteredLeads.map((lead) => {
                      const isExt =
                        lead.isExternal ||
                        lead.source === 'instagram' ||
                        lead.source === 'google' ||
                        lead.source === 'indicacao' ||
                        lead.source === 'balcao';
                      const hasProposal = Boolean(lead.commercialProposal || lead.attachmentName);

                      return (
                        <tr
                          key={lead.assignmentId || lead.id}
                          onClick={() => setSelectedLeadForDetail(lead)}
                          className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                        >
                          <td className="py-3 px-4 font-bold text-slate-900">
                            <div className="flex items-center gap-2">
                              <span>{lead.name}</span>
                              <span className="text-[10px] font-semibold text-slate-400">
                                • {formatLeadAge(lead.createdAt)}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 font-normal">
                              {lead.phone}{lead.city ? ` • ${lead.city}` : ''}
                            </div>
                          </td>

                          <td className="py-3 px-4">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-slate-800 truncate max-w-[220px]">{lead.environment}</span>
                              {hasProposal && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                                  <FileText className="w-2.5 h-2.5" />
                                  Proposta
                                </span>
                              )}
                            </div>
                          </td>

                          {perms.canReassignLeads && (
                            <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-700 font-semibold">
                              {lead.assignedUserName || <span className="text-slate-400 font-normal">Não atribuído</span>}
                            </td>
                          )}

                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
                                isExt ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-slate-100 text-slate-700 border border-slate-200'
                              }`}
                            >
                              {lead.source ? lead.source.toUpperCase() : 'PLATAFORMA'}
                            </span>
                          </td>

                          <td className="py-3 px-4 whitespace-nowrap font-extrabold text-emerald-700 tabular-nums">
                            {lead.commercialProposal?.finalOrderTotal ? (
                              <div>
                                <div>{formatCurrency(lead.commercialProposal.finalOrderTotal)}</div>
                                <div className="text-[10px] text-slate-400 font-semibold">Orçado</div>
                              </div>
                            ) : (
                              <span>
                                {formatCurrency(lead.estimatedMin)} ~ {formatCurrency(lead.estimatedMax)}
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <select
                              value={lead.status}
                              onChange={(e) => handleStageChange(lead, e.target.value as LeadStatus)}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-slate-300 bg-white text-slate-800 outline-none cursor-pointer"
                            >
                              <option value="novo">● Novo</option>
                              <option value="em_atendimento">● Em Atendimento</option>
                              <option value="orcado">● Orçado</option>
                              <option value="em_acompanhamento">● Acompanhamento</option>
                              <option value="convertido">● Venda Fechada</option>
                              <option value="perdido">● Perdido</option>
                            </select>
                          </td>

                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5" onClick={(e) => e.stopPropagation()}>
                            {perms.canReassignLeads &&
                              (lead.status === 'convertido' || lead.finalDecision === 'convertido') &&
                              lead.orderId &&
                              lead.contractStatus !== 'cancelado' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCancelReasonText('');
                                    setCancelTargetLead(lead);
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs inline-flex items-center space-x-1 transition-colors cursor-pointer"
                                  title="Cancelar contrato"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                  <span>Cancelar Contrato</span>
                                </button>
                              )}

                            <button
                              type="button"
                              onClick={() => openWhatsApp(lead.phone, lead.name, lead.environment)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#439346] hover:bg-[#387F3B] text-white font-bold text-xs inline-flex items-center space-x-1 transition-colors shadow-2xs cursor-pointer"
                              title="Chamar no WhatsApp"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>WhatsApp</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setSelectedLeadForDetail(lead)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs inline-flex items-center transition-colors cursor-pointer"
                            >
                              <span>Abrir</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-md mx-auto my-12 shadow-sm space-y-3">
          <Lock className="w-8 h-8 text-slate-400 mx-auto" />
          <h3 className="text-base font-bold text-slate-800">Acesso Restrito ao Perfil</h3>
          <p className="text-xs text-slate-500">
            Selecione um dos módulos disponíveis para o seu perfil no menu lateral.
          </p>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: CRIAR LEAD / ORÇAMENTO / PEDIDO DIRETO */}
      {/* ========================================================================= */}
      {isAddLeadModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-6 space-y-5 shadow-2xl border border-slate-100">
            
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-[#1B2B48]">
                  {createMode === 'pedido'
                    ? 'Novo Pedido (Direto p/ Produção)'
                    : createMode === 'orcamento'
                      ? 'Novo Orçamento (Lead + Proposta)'
                      : 'Cadastrar Lead Externo (CRM Pro)'}
                </h3>
                <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                  {createMode === 'pedido'
                    ? 'Registra o cliente, anexa ambientes e abre o pedido direto na formalização.'
                    : createMode === 'orcamento'
                      ? 'Cadastra o lead já na etapa Orçado com XML(s) ou estimativa comercial.'
                      : 'Adiciona um novo atendimento de loja no funil de vendas.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddLeadModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 p-1 bg-slate-100 rounded-xl text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setCreateMode('lead')}
                className={`py-2 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all ${
                  createMode === 'lead'
                    ? 'bg-white text-[#1B2B48] shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" /> Lead
              </button>
              <button
                type="button"
                onClick={() => setCreateMode('orcamento')}
                className={`py-2 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all ${
                  createMode === 'orcamento'
                    ? 'bg-white text-[#1B2B48] shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" /> Orçamento
              </button>
              <button
                type="button"
                onClick={() => setCreateMode('pedido')}
                className={`py-2 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all ${
                  createMode === 'pedido'
                    ? 'bg-white text-[#439346] shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Package className="w-3.5 h-3.5" /> Pedido
              </button>
            </div>

            <form onSubmit={handleCreateExternalLead} className="space-y-4 text-xs font-semibold">
              
              <div>
                <label className="block text-slate-700 font-bold mb-1 uppercase">Nome do Cliente *</label>
                <input
                  type="text"
                  required
                  value={newLeadForm.name}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 outline-none focus:border-[#439346]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1 uppercase">WhatsApp / Telefone *</label>
                  <input
                    type="text"
                    required
                    value={newLeadForm.phone}
                    onChange={(e) => setNewLeadForm({ ...newLeadForm, phone: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 outline-none focus:border-[#439346]"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1 uppercase">Origem do Lead</label>
                  <select
                    value={newLeadForm.source}
                    onChange={(e) => setNewLeadForm({ ...newLeadForm, source: e.target.value as any })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 outline-none focus:border-[#439346] bg-white cursor-pointer font-bold"
                  >
                    <option value="instagram">Instagram / Facebook</option>
                    <option value="balcao">Balcão / Presencial</option>
                    <option value="indicacao">Indicação Arquiteto</option>
                    <option value="google">Google Ads / Busca</option>
                  </select>
                </div>
              </div>

              {(createMode === 'orcamento' || createMode === 'pedido') && (
                <div className="space-y-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-700 font-bold mb-1 uppercase">E-mail</label>
                      <input
                        type="email"
                        placeholder="cliente@email.com"
                        value={newLeadForm.email}
                        onChange={(e) => setNewLeadForm({ ...newLeadForm, email: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:border-[#439346]"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-700 font-bold mb-1 uppercase">CPF / CNPJ</label>
                      <input
                        type="text"
                        placeholder="000.000.000-00"
                        value={newLeadForm.cpf}
                        onChange={(e) => setNewLeadForm({ ...newLeadForm, cpf: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:border-[#439346]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2">
                      <label className="block text-slate-700 font-bold mb-1 uppercase">Endereço de Instalação</label>
                      <input
                        type="text"
                        placeholder="Rua, número, bairro..."
                        value={newLeadForm.address}
                        onChange={(e) => setNewLeadForm({ ...newLeadForm, address: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:border-[#439346]"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-700 font-bold mb-1 uppercase">Prazo (Dias Úteis)</label>
                      <input
                        type="number"
                        min={1}
                        value={newLeadForm.desiredDays}
                        onChange={(e) => setNewLeadForm({ ...newLeadForm, desiredDays: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:border-[#439346]"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-slate-700 font-bold uppercase">XMLs do Promob (até 10 ambientes)</label>
                      <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 cursor-pointer font-bold">
                        <Upload className="w-3.5 h-3.5" /> + Adicionar ambiente
                        <input
                          type="file"
                          accept=".xml"
                          multiple
                          onChange={handleQuickXmlUpload}
                          className="hidden"
                        />
                      </label>
                    </div>
                    {quickXmlEnvs.length > 0 ? (
                      <div className="space-y-1.5 max-h-32 overflow-y-auto">
                        {quickXmlEnvs.map((env) => (
                          <div
                            key={env.id}
                            className="flex items-center justify-between px-3 py-1.5 bg-white rounded-xl border border-slate-200"
                          >
                            <div className="truncate pr-2">
                              <span className="font-bold text-slate-800">{env.name}</span>
                              {env.budgetValue > 0 && (
                                <span className="ml-2 text-emerald-700">
                                  R$ {env.budgetValue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => setQuickXmlEnvs((prev) => prev.filter((item) => item.id !== env.id))}
                              className="text-slate-400 hover:text-rose-600 p-1"
                              title="Remover XML"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        Opcional: anexe 1 ou vários XMLs do Promob para somar ambientes e valores automaticamente.
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-slate-700 font-bold mb-1 uppercase">
                  Ambientes Desejados {createMode === 'lead' && quickXmlEnvs.length === 0 ? '*' : ''}
                </label>
                <input
                  type="text"
                  required={createMode === 'lead' && quickXmlEnvs.length === 0}
                  value={newLeadForm.environment}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, environment: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 outline-none focus:border-[#439346]"
                />
              </div>

              {createMode === 'pedido' ? (
                <div>
                  <label className="block text-slate-700 font-bold mb-1 uppercase">Valor Contratado do Pedido (R$) *</label>
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    required={quickXmlEnvs.length === 0}
                    value={newLeadForm.totalOrderValue || ''}
                    placeholder={
                      quickXmlEnvs.reduce((acc, q) => acc + (Number(q.budgetValue) || 0), 0) > 0
                        ? String(quickXmlEnvs.reduce((acc, q) => acc + (Number(q.budgetValue) || 0), 0))
                        : 'Ex: 25000'
                    }
                    onChange={(e) => setNewLeadForm({ ...newLeadForm, totalOrderValue: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 outline-none focus:border-[#439346]"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-700 font-bold mb-1 uppercase">Orçamento Mínimo (R$)</label>
                    <input
                      type="number"
                      value={newLeadForm.estimatedMin}
                      onChange={(e) => setNewLeadForm({ ...newLeadForm, estimatedMin: Number(e.target.value) })}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 outline-none focus:border-[#439346]"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 font-bold mb-1 uppercase">Orçamento Máximo (R$)</label>
                    <input
                      type="number"
                      value={newLeadForm.estimatedMax}
                      onChange={(e) => setNewLeadForm({ ...newLeadForm, estimatedMax: Number(e.target.value) })}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 outline-none focus:border-[#439346]"
                    />
                  </div>
                </div>
              )}

              <div className="pt-3">
                <button
                  type="submit"
                  disabled={isSubmittingCreate}
                  className="w-full py-3.5 rounded-xl bg-[#439346] hover:bg-[#387F3B] disabled:opacity-60 text-white font-extrabold uppercase tracking-wider transition-all shadow-md"
                >
                  {isSubmittingCreate
                    ? 'Salvando...'
                    : createMode === 'pedido'
                      ? 'Gerar Pedido no ERP'
                      : createMode === 'orcamento'
                        ? 'Salvar Orçamento no CRM'
                        : 'Salvar Lead no CRM'}
                </button>
              </div>

            </form>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: AVISO DE UPGRADE PLANO PRO */}
      {/* ========================================================================= */}
      {isUpgradeModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-8 text-center space-y-6 shadow-2xl border border-slate-100">
            
            <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-3xl flex items-center justify-center mx-auto shadow-inner">
              <Sparkles className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <h3 className="text-xl font-black text-[#1B2B48]">Recurso do Plano Pro</h3>
              <p className="text-xs text-slate-600 leading-relaxed font-medium">
                Sua loja parceira está no <strong>Plano Básico (R$ 119,90/mês)</strong>. A gestão de <strong>Leads Externos</strong> e o <strong>CRM por Pipeline Executivo</strong> estão disponíveis exclusivamente no <strong>Plano Pro (R$ 219,90/mês)</strong>.
              </p>
            </div>

            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 text-left space-y-2 text-xs font-semibold text-slate-700">
              <div className="font-bold text-[#1B2B48]">Vantagens do Plano Pro:</div>
              <div>✓ Cadastre clientes do Instagram, balcão e indicações</div>
              <div>✓ CRM Executivo completo por etapas e valores</div>
              <div>✓ Filtros avançados por canal de entrada</div>
            </div>

            <div className="space-y-2 pt-2">
              <button
                onClick={() => setIsUpgradeModalOpen(false)}
                className="w-full py-3.5 rounded-xl bg-[#439346] hover:bg-[#387F3B] text-white font-extrabold uppercase text-xs tracking-wider transition-all shadow-md"
              >
                Fazer Upgrade para Plano Pro (R$ 219,90)
              </button>

              <button
                onClick={() => setIsUpgradeModalOpen(false)}
                className="w-full py-2 text-xs font-bold text-slate-400 hover:text-slate-600"
              >
                Continuar no Plano Básico
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Drawer Details */}
      <LeadDetailDrawer onLeadUpdated={syncStoreAuthAndFetch} />

      {/* Modal Pasta do Pedido ERP se acionado fora da aba ERP */}
      {selectedOrderForFolder && merchantTab !== 'erp' && (
        <OrderFolderModal
          order={selectedOrderForFolder}
          onClose={() => setSelectedOrderForFolder(null)}
          onOrderUpdated={syncStoreAuthAndFetch}
        />
      )}

      {/* Modal Portal Financeiro da Loja */}
      <MerchantFinancialModal
        isOpen={isFinancialModalOpen}
        onClose={() => setIsFinancialModalOpen(false)}
        tenantId={STORE_ID_TO_TENANT_UUID[selectedStoreId] || selectedStoreId}
        storeName={currentStore.name}
      />

      {/* Modal de Consulta do Contrato B2B pelo Gerente */}
      {currentStore && (
        <StoreContractModal
          isOpen={isViewContractModalOpen}
          onClose={() => setIsViewContractModalOpen(false)}
          store={currentStore}
          canSign={!isContractSignedAndCurrent}
          onSignNow={() => {
            setIsViewContractModalOpen(false);
            setIsSignContractModalOpen(true);
          }}
        />
      )}

      {/* Modal Obrigatório de Assinatura Digital no 1º Acesso */}
      {currentStore && (
        <SignContractModal
          isOpen={isSignContractModalOpen}
          store={currentStore}
          onLogout={logout}
          onSignedSuccess={async () => {
            setIsSignContractModalOpen(false);
            await refreshStores();
            await syncStoreAuthAndFetch();
          }}
        />
      )}

      {/* Modal Rápido de Cancelamento de Contrato na tabela do CRM */}
      {cancelTargetLead && cancelTargetLead.orderId && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 text-rose-700 font-black text-sm">
                <Ban className="w-4 h-4" />
                <span>Cancelar Contrato — {cancelTargetLead.orderNumber || cancelTargetLead.name}</span>
              </div>
              <button
                type="button"
                onClick={() => setCancelTargetLead(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              O contrato será marcado como <strong>Cancelado</strong> no ERP (mantendo histórico de auditoria), removido do ranking/comissões e o lead passará para <strong>Perdido</strong>.
            </p>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Motivo do Cancelamento *
              </label>
              <textarea
                rows={3}
                value={cancelReasonText}
                onChange={(e) => setCancelReasonText(e.target.value)}
                placeholder="Ex.: Cliente desistiu da compra / distrato assinado..."
                className="w-full p-3 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCancelTargetLead(null)}
                className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={isCancellingFromTable || cancelReasonText.trim().length < 5}
                onClick={async () => {
                  if (!cancelTargetLead.orderId) return;
                  setIsCancellingFromTable(true);
                  const res = await cancelStoreOrder(cancelTargetLead.orderId, cancelReasonText);
                  setIsCancellingFromTable(false);
                  if (!res.success) {
                    setServerError(res.error || 'Erro ao cancelar contrato.');
                    return;
                  }
                  setCancelTargetLead(null);
                  await syncStoreAuthAndFetch();
                }}
                className="px-4 py-2 text-xs font-black bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl shadow-sm cursor-pointer"
              >
                {isCancellingFromTable ? 'Cancelando...' : 'Confirmar Cancelamento'}
              </button>
            </div>
          </div>
        </div>
      )}

        </div>
      </div>
    </div>
  );
};
