import React, { useState, useMemo, useEffect } from 'react';
import { 
  Building2, 
  Plus, 
  Search, 
  X, 
  Check, 
  Phone, 
  Mail, 
  MapPin, 
  Edit, 
  Power, 
  PowerOff, 
  Users, 
  KeyRound, 
  Trash2, 
  AlertCircle, 
  Loader2,
  Sparkles,
  Layers,
  ShieldCheck,
  FileText,
  ChevronRight,
  ChevronLeft,
  UserCheck,
  Briefcase,
  Smartphone,
  UserPlus,
  Shield,
  ArrowLeft
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { STORE_PLANS } from '../../data/mockData';
import { Store, StoreUserRole } from '../../types';
import { STORE_ROLE_META } from '../../lib/permissions';
import { saveStoreAndSubscription, setStoreSuspension } from '../../lib/financialService';
import { provisionStoreAndUser, createStoreUser, fetchAllAvailableUsers, AvailableUser } from '../../lib/authService';
import { upsertStoreTeamMember } from '../../lib/teamService';
import { lookupCep } from '../../lib/cepService';
import { StoreUsersModal } from './StoreUsersModal';
import { StoreContractModal } from './StoreContractModal';
import { StoreOnboardingMemberCard, MemberDraft, createEmptyMemberDraft } from './StoreOnboardingMemberCard';
import { formatPhone, formatCep, formatCpfCnpj, isValidPhone, isValidCep, isValidCpfOrCnpj } from '../../lib/formatters';

export const StoresManager: React.FC = () => {
  const { 
    stores, 
    refreshStores, 
    deleteStore, 
    isStoreModalOpen, 
    setIsStoreModalOpen, 
    storeApplications, 
    updateStoreApplicationStatus 
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPlanFilter, setSelectedPlanFilter] = useState<string>('todos');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('todos');
  const [onlyMultiStoreFilter, setOnlyMultiStoreFilter] = useState(false);
  const [activeTab, setActiveTab] = useState<'stores_list' | 'applications'>('stores_list');
  const [editingStore, setEditingStore] = useState<Store | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSubmittingStore, setIsSubmittingStore] = useState(false);
  const [suspendingStoreId, setSuspendingStoreId] = useState<string | null>(null);

  // Modal de Gestão de Usuários da Loja
  const [selectedStoreForUsers, setSelectedStoreForUsers] = useState<{ id: string; name: string; city: string } | null>(null);
  const [isUsersModalOpen, setIsUsersModalOpen] = useState(false);

  // Modal de Visualização de Contrato B2B
  const [selectedStoreForContract, setSelectedStoreForContract] = useState<Store | null>(null);
  const [isContractModalOpen, setIsContractModalOpen] = useState(false);

  const [cepSearchLoading, setCepSearchLoading] = useState(false);
  const [cepLookupSuccess, setCepLookupSuccess] = useState<string | null>(null);

  // Assistente em 2 Etapas para Cadastro de Nova Loja
  const [modalStep, setModalStep] = useState<1 | 2>(1);
  const [availableUsers, setAvailableUsers] = useState<AvailableUser[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);

  const [teamMembers, setTeamMembers] = useState<MemberDraft[]>([
    createEmptyMemberDraft('store_owner'),
  ]);
  const [editingMemberDraft, setEditingMemberDraft] = useState<MemberDraft | null>(null);
  const [editingMemberIndex, setEditingMemberIndex] = useState<number | null>(null);
  const [memberFormError, setMemberFormError] = useState<string | null>(null);

  const [formStore, setFormStore] = useState({
    name: '',
    cnpj: '',
    cep: '',
    responsibleName: '',
    city: '',
    cityIbgeCode: '',
    state: 'SP',
    plan: 'Pro' as 'Basic' | 'Pro',
    regionServed: '',
    status: 'Ativa' as 'Ativa' | 'Pendente' | 'Inativa',
    phone: '',
    whatsapp: '',
    email: '',
    contractedPrice: 219.90,
    billingDueDay: 10,
    routingEnabled: true,
    hasRetentionClause: false,
    retentionMonths: 6,
    ownerEmail: '',
    tempPassword: 'PlanejaFacil2026!',
    mustChangePassword: true,
  });

  // Mapeamento de grupos Multi-Loja (mesmo e-mail de gestor ou mesmo responsável)
  const managerGroups = useMemo(() => {
    const map = new Map<string, Store[]>();
    stores.forEach((s) => {
      const key = (s.email || '').trim().toLowerCase();
      if (!key) return;
      const list = map.get(key) || [];
      list.push(s);
      map.set(key, list);
    });
    return map;
  }, [stores]);

  const filteredStores = useMemo(() => {
    return stores.filter((s) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q) ||
        s.regionServed.toLowerCase().includes(q) ||
        (s.responsibleName && s.responsibleName.toLowerCase().includes(q)) ||
        s.email.toLowerCase().includes(q);

      const matchesPlan = selectedPlanFilter === 'todos' || s.plan === selectedPlanFilter;
      const matchesStatus = selectedStatusFilter === 'todos' || s.status === selectedStatusFilter;

      const emailKey = (s.email || '').trim().toLowerCase();
      const groupCount = emailKey ? managerGroups.get(emailKey)?.length || 0 : 0;
      const matchesMulti = !onlyMultiStoreFilter || groupCount > 1;

      return matchesSearch && matchesPlan && matchesStatus && matchesMulti;
    });
  }, [stores, searchQuery, selectedPlanFilter, selectedStatusFilter, onlyMultiStoreFilter, managerGroups]);

  useEffect(() => {
    if (isStoreModalOpen) {
      setIsLoadingUsers(true);
      fetchAllAvailableUsers()
        .then((users) => {
          setAvailableUsers(users);
        })
        .catch((err) => {
          console.error('Erro ao listar usuários disponíveis:', err);
        })
        .finally(() => {
          setIsLoadingUsers(false);
        });
    }
  }, [isStoreModalOpen]);

  const handleOpenAddModal = () => {
    setEditingStore(null);
    setCepLookupSuccess(null);
    setModalError(null);
    setModalStep(1);
    setFormStore({
      name: '',
      cnpj: '',
      cep: '',
      responsibleName: '',
      city: '',
      cityIbgeCode: '',
      state: 'SP',
      plan: 'Pro',
      regionServed: '',
      status: 'Ativa',
      phone: '',
      whatsapp: '',
      email: '',
      contractedPrice: 219.90,
      billingDueDay: 10,
      routingEnabled: true,
      hasRetentionClause: false,
      retentionMonths: 6,
      ownerEmail: '',
      tempPassword: 'PlanejaFacil2026!',
      mustChangePassword: true,
    });
    setTeamMembers([
      createEmptyMemberDraft('store_owner'),
    ]);
    setEditingMemberDraft(null);
    setEditingMemberIndex(null);
    setMemberFormError(null);
    setIsStoreModalOpen(true);
  };

  const handleOpenEditModal = (store: Store) => {
    setEditingStore(store);
    setCepLookupSuccess(null);
    setModalError(null);
    setModalStep(1);
    setEditingMemberDraft(null);
    setEditingMemberIndex(null);
    setMemberFormError(null);
    setFormStore({
      name: store.name,
      cnpj: store.cnpj || '',
      cep: '',
      responsibleName: store.responsibleName || '',
      city: store.city,
      cityIbgeCode: '',
      state: store.state,
      plan: store.plan,
      regionServed: store.regionServed,
      status: store.status,
      phone: store.phone,
      whatsapp: store.whatsapp || '',
      email: store.email,
      contractedPrice: store.monthlyRevenue || (store.plan === 'Pro' ? 219.90 : 119.90),
      billingDueDay: store.billingDueDay || 10,
      routingEnabled: store.routingEnabled ?? (store.status === 'Ativa'),
      hasRetentionClause: store.hasRetentionClause ?? false,
      retentionMonths: store.retentionMonths ?? 6,
      ownerEmail: store.email || '',
      tempPassword: 'PlanejaFacil2026!',
      mustChangePassword: false,
    });
    setIsStoreModalOpen(true);
  };

  const handleStoreCepBlur = async (rawCep: string) => {
    const cleanCep = rawCep.replace(/\D/g, '');
    if (cleanCep.length !== 8) return;

    setCepSearchLoading(true);
    setCepLookupSuccess(null);
    try {
      const res = await lookupCep(cleanCep);
      if (res.success && res.city && res.state) {
        setFormStore((prev) => ({
          ...prev,
          city: res.city || prev.city,
          state: res.state || prev.state,
          cityIbgeCode: res.ibgeCode || prev.cityIbgeCode,
          regionServed: prev.regionServed || `${res.city} e Região (${res.state})`,
        }));
        setCepLookupSuccess(`Localização identificada: ${res.city} - ${res.state}`);
      }
    } catch {
      // Ignora falha silenciosa
    } finally {
      setCepSearchLoading(false);
    }
  };

  const handleToggleSuspension = async (store: Store) => {
    const isCurrentlySuspended = store.status === 'Inativa';
    setFeedbackBanner(null);
    setSuspendingStoreId(store.id);

    try {
      const res = await setStoreSuspension(
        store.id,
        !isCurrentlySuspended,
        isCurrentlySuspended ? 'Reativação comercial pelo administrador' : 'Suspensão administrativa'
      );

      if (!res.success) {
        throw new Error(res.error || 'Erro ao alterar status da loja.');
      }

      await refreshStores();
      setFeedbackBanner({
        type: 'success',
        text: isCurrentlySuspended 
          ? `Loja "${store.name}" reativada com sucesso! Ela voltou para o rodízio de leads.` 
          : `Loja "${store.name}" suspensa do rodízio. Novos leads não serão encaminhados a ela.`,
      });
      setTimeout(() => setFeedbackBanner(null), 4000);
    } catch (err: any) {
      setFeedbackBanner({
        type: 'error',
        text: err?.message || 'Erro ao atualizar status da loja no banco de dados.',
      });
    } finally {
      setSuspendingStoreId(null);
    }
  };

  const handleDeleteStore = async (store: Store) => {
    if (!window.confirm(`Tem certeza que deseja excluir permanentemente a loja "${store.name}" e todos os seus dados vinculados?`)) {
      return;
    }
    setFeedbackBanner(null);
    try {
      await deleteStore(store.id);
      await refreshStores();
      setFeedbackBanner({
        type: 'success',
        text: `Loja "${store.name}" excluída com sucesso.`,
      });
    } catch (err: any) {
      setFeedbackBanner({
        type: 'error',
        text: err?.message || 'Erro ao excluir loja no banco de dados.',
      });
    }
  };

  const handleAdvanceToStep2 = () => {
    setModalError(null);

    if (!formStore.name.trim()) {
      setModalError('Informe o Nome Fantasia da loja.');
      return;
    }
    if (!formStore.phone.trim()) {
      setModalError('Informe o WhatsApp Comercial para recebimento dos leads.');
      return;
    }
    if (!isValidPhone(formStore.phone)) {
      setModalError('WhatsApp Comercial inválido. Informe DDD + número completo (10 ou 11 dígitos numéricos).');
      return;
    }
    if (formStore.cep && formStore.cep.trim() && !isValidCep(formStore.cep)) {
      setModalError('CEP inválido. O CEP deve conter exatamente 8 dígitos numéricos.');
      return;
    }
    if (formStore.cnpj && formStore.cnpj.trim() && !isValidCpfOrCnpj(formStore.cnpj)) {
      setModalError('CNPJ/CPF inválido. Informe exatamente 14 dígitos para CNPJ ou 11 dígitos para CPF.');
      return;
    }
    if (!formStore.city.trim()) {
      setModalError('Informe a Cidade Principal da loja.');
      return;
    }
    if (!formStore.regionServed.trim()) {
      setModalError('Informe a Região de Atendimento ou bairros atendidos.');
      return;
    }

    // Auto-preenche o Membro 1 caso ainda não tenha sido alterado
    setTeamMembers((prev) => {
      const first = prev[0] || createEmptyMemberDraft('store_owner');
      const updatedFirst: MemberDraft = {
        ...first,
        name: first.name.trim() || formStore.responsibleName.trim() || formStore.name.trim(),
        email: first.email.trim() || formStore.ownerEmail.trim() || formStore.email.trim(),
        profile: {
          ...first.profile,
          mobilePhone: (first.profile?.mobilePhone || '').trim() || formStore.phone.trim(),
        },
      };
      return [updatedFirst, ...prev.slice(1)];
    });

    setEditingMemberDraft(null);
    setEditingMemberIndex(null);
    setMemberFormError(null);
    setModalStep(2);
  };

  const handleSaveMemberDraft = () => {
    if (!editingMemberDraft) return;
    setMemberFormError(null);

    if (editingMemberDraft.mode === 'existing') {
      if (!editingMemberDraft.existingUserId) {
        setMemberFormError('Selecione um usuário cadastrado para vincular.');
        return;
      }
      const duplicateUser = teamMembers.some(
        (m, idx) => idx !== editingMemberIndex && m.existingUserId && m.existingUserId === editingMemberDraft.existingUserId
      );
      if (duplicateUser) {
        setMemberFormError('Este usuário já está na lista de acessos desta loja.');
        return;
      }
    } else {
      if (!editingMemberDraft.name.trim()) {
        setMemberFormError('Informe o nome completo do colaborador.');
        return;
      }
      const normalizedEmail = editingMemberDraft.email.trim().toLowerCase();
      const cpfDigits = editingMemberDraft.cpf.replace(/\D/g, '');

      if (editingMemberIndex === 0) {
        if (!normalizedEmail) {
          setMemberFormError('Informe o e-mail de login do Responsável Principal.');
          return;
        }
      } else if (!normalizedEmail && cpfDigits.length !== 11) {
        setMemberFormError('Informe o e-mail ou CPF completo (11 dígitos) do colaborador.');
        return;
      }

      if (editingMemberDraft.tempPassword.trim().length < 6) {
        setMemberFormError('A senha provisória deve ter no mínimo 6 caracteres.');
        return;
      }

      if (normalizedEmail) {
        const duplicateEmail = teamMembers.some(
          (m, idx) => idx !== editingMemberIndex && m.email.trim().toLowerCase() === normalizedEmail
        );
        if (duplicateEmail) {
          setMemberFormError('Já existe um acesso com este e-mail na lista desta loja.');
          return;
        }
      }

      if (cpfDigits.length === 11) {
        const duplicateCpf = teamMembers.some(
          (m, idx) => idx !== editingMemberIndex && m.cpf.replace(/\D/g, '') === cpfDigits
        );
        if (duplicateCpf) {
          setMemberFormError('Já existe um acesso com este CPF na lista desta loja.');
          return;
        }
      }
    }

    setTeamMembers((prev) => {
      if (editingMemberIndex !== null) {
        return prev.map((item, idx) => (idx === editingMemberIndex ? editingMemberDraft : item));
      }
      return [...prev, editingMemberDraft];
    });
    setEditingMemberDraft(null);
    setEditingMemberIndex(null);
    setMemberFormError(null);
    setModalError(null);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    if (!editingStore && modalStep === 1) {
      handleAdvanceToStep2();
      return;
    }

    if (!formStore.name.trim()) {
      setModalError('Informe o Nome Fantasia da loja.');
      return;
    }
    if (!formStore.phone.trim()) {
      setModalError('Informe o WhatsApp Comercial para recebimento dos leads.');
      return;
    }
    if (!isValidPhone(formStore.phone)) {
      setModalError('WhatsApp Comercial inválido. Informe DDD + número completo (10 ou 11 dígitos numéricos).');
      return;
    }
    if (formStore.cep && formStore.cep.trim() && !isValidCep(formStore.cep)) {
      setModalError('CEP inválido. O CEP deve conter exatamente 8 dígitos numéricos.');
      return;
    }
    if (formStore.cnpj && formStore.cnpj.trim() && !isValidCpfOrCnpj(formStore.cnpj)) {
      setModalError('CNPJ/CPF inválido. Informe exatamente 14 dígitos para CNPJ ou 11 dígitos para CPF.');
      return;
    }
    if (!formStore.city.trim()) {
      setModalError('Informe a Cidade Principal da loja.');
      return;
    }
    if (!formStore.regionServed.trim()) {
      setModalError('Informe a Região de Atendimento ou bairros atendidos.');
      return;
    }

    const rawPrice = String(formStore.contractedPrice).replace(',', '.');
    const parsedPrice = parseFloat(rawPrice);
    const monthlyRev = !isNaN(parsedPrice) && parsedPrice > 0 
      ? parsedPrice 
      : (formStore.plan === 'Pro' ? 219.90 : 119.90);

    // Validação de equipe quando for nova loja (Passo 2)
    if (!editingStore) {
      const owner = teamMembers[0];
      if (!owner?.name.trim()) {
        setModalError('Informe o Nome Completo do Responsável Principal (Colaborador 1).');
        return;
      }
      if (!owner?.email.trim()) {
        setModalError('Informe o E-mail de Login do Responsável Principal (Colaborador 1).');
        return;
      }
      for (let i = 1; i < teamMembers.length; i++) {
        const m = teamMembers[i];
        if (m.mode === 'new' && (m.name.trim() || m.email.trim() || m.cpf.trim())) {
          if (!m.name.trim()) {
            setModalError(`Informe o Nome Completo do Colaborador ${i + 1} (ou remova o card).`);
            return;
          }
          const cpfDigits = m.cpf.replace(/\D/g, '');
          if (!m.email.trim() && cpfDigits.length !== 11) {
            setModalError(`Informe o E-mail ou CPF completo (11 dígitos) do Colaborador ${i + 1}.`);
            return;
          }
        }
      }
    }

    setIsSubmittingStore(true);
    setFeedbackBanner(null);

    try {
      if (editingStore) {
        await saveStoreAndSubscription({
          storeId: editingStore.id,
          name: formStore.name.trim(),
          cnpj: formStore.cnpj.trim(),
          cityName: formStore.city.trim(),
          stateUf: formStore.state,
          planTier: formStore.plan.toLowerCase() as 'basic' | 'pro',
          contractedPrice: monthlyRev,
          billingDueDay: Number(formStore.billingDueDay) || 10,
          phone: formStore.phone.trim(),
          email: formStore.email.trim() || formStore.ownerEmail.trim(),
          responsibleName: formStore.responsibleName.trim(),
          isRoutingEnabled: formStore.routingEnabled && formStore.status === 'Ativa',
          hasRetentionClause: formStore.hasRetentionClause,
          retentionMonths: formStore.retentionMonths,
        });
        await refreshStores();
        setFeedbackBanner({
          type: 'success',
          text: `Loja "${formStore.name}" atualizada com sucesso!`,
        });
      } else {
        const owner = teamMembers[0];
        const provRes = await provisionStoreAndUser({
          name: formStore.name.trim(),
          cnpj: formStore.cnpj.trim(),
          responsibleName: formStore.responsibleName.trim() || owner.name.trim() || formStore.name.trim(),
          cityIbgeCode: formStore.cityIbgeCode || undefined,
          cityName: formStore.city.trim(),
          stateUf: formStore.state,
          phone: formStore.phone.trim(),
          whatsapp: formStore.whatsapp.trim() || formStore.phone.trim(),
          email: formStore.email.trim() || owner.email.trim(),
          planTier: formStore.plan.toLowerCase() as any,
          contractedPrice: monthlyRev,
          billingDueDay: Number(formStore.billingDueDay) || 10,
          isRoutingEnabled: formStore.routingEnabled && formStore.status === 'Ativa',
          ownerEmail: owner.email.trim().toLowerCase(),
          ownerName: owner.name.trim(),
          tempPassword: owner.tempPassword.trim() || 'PlanejaFacil2026!',
          mustChangePassword: formStore.mustChangePassword ?? true,
          hasRetentionClause: formStore.hasRetentionClause,
          retentionMonths: formStore.retentionMonths,
        });

        const newTenantId = provRes?.tenant_id;
        const ownerUserId = provRes?.user_id;

        // Salva ficha cadastral completa / CPF / metas do Responsável Principal se preenchidos
        if (newTenantId && ownerUserId && owner.mode === 'new') {
          try {
            await upsertStoreTeamMember({
              tenantId: newTenantId,
              userId: ownerUserId,
              fullName: owner.name.trim(),
              cpf: owner.cpf || undefined,
              email: owner.email.trim().toLowerCase(),
              role: owner.role,
              monthlyGoal: parseFloat(owner.monthlyGoal) || 0,
              commissionPct: parseFloat(owner.commissionPct) || 0,
              isActive: true,
              isInLeadQueue: owner.role === 'store_operator',
              profile: owner.profile,
            });
          } catch (err) {
            console.warn('[StoresManager] Erro ao complementar ficha do responsável:', err);
          }
        }

        // Vincula ou cria todos os colaboradores adicionais inseridos dinamicamente
        if (newTenantId && teamMembers.length > 1) {
          for (const m of teamMembers.slice(1)) {
            try {
              if (m.mode === 'existing' && m.existingUserId && m.email.trim()) {
                await createStoreUser({
                  tenantId: newTenantId,
                  email: m.email.trim().toLowerCase(),
                  fullName: m.name.trim(),
                  role: m.role,
                  allowExtra: true,
                });
              } else if (m.mode === 'new' && m.name.trim() && (m.email.trim() || m.cpf.replace(/\D/g, '').length === 11)) {
                await upsertStoreTeamMember({
                  tenantId: newTenantId,
                  fullName: m.name.trim(),
                  cpf: m.cpf || undefined,
                  email: m.email.trim() ? m.email.trim().toLowerCase() : undefined,
                  role: m.role,
                  tempPassword: m.tempPassword.trim() || 'PlanejaFacil2026!',
                  monthlyGoal: parseFloat(m.monthlyGoal) || 0,
                  commissionPct: parseFloat(m.commissionPct) || 0,
                  isActive: true,
                  isInLeadQueue: m.role === 'store_operator',
                  profile: m.profile,
                });
              }
            } catch (err) {
              console.warn(`[StoresManager] Erro ao cadastrar colaborador adicional (${m.name}):`, err);
            }
          }
        }

        await refreshStores();
        setFeedbackBanner({
          type: 'success',
          text: `Loja "${formStore.name}" cadastrada com sucesso! Equipe e acessos configurados com preservação de credenciais.`,
        });
      }
      setIsStoreModalOpen(false);
    } catch (err: any) {
      console.error('Erro ao salvar no PostgreSQL:', err);
      const msg = err?.message || 'Erro ao salvar loja no banco de dados.';
      setModalError(msg);
      setFeedbackBanner({
        type: 'error',
        text: msg,
      });
    } finally {
      setIsSubmittingStore(false);
    }
  };

  if (isUsersModalOpen && selectedStoreForUsers) {
    return (
      <StoreUsersModal
        inline
        isOpen={isUsersModalOpen}
        onClose={() => {
          setIsUsersModalOpen(false);
          setSelectedStoreForUsers(null);
        }}
        store={selectedStoreForUsers}
      />
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {!isStoreModalOpen && (
        <>
          {/* Header com Título & Botão no Canto Superior Direito */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            Gerenciamento de Lojas Parceiras
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Credencie lojas, atribua planos SaaS, gerencie limites de acessos da equipe e monitore a entrega de leads por região.
          </p>
        </div>

        {/* Botão Cadastrar Nova Loja no Canto Superior Direito */}
        <button
          onClick={handleOpenAddModal}
          className="px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs uppercase tracking-wider transition-all duration-300 shadow-emerald-glow flex items-center justify-center space-x-2 shrink-0 cursor-pointer active:scale-95"
        >
          <Plus className="w-4 h-4 stroke-[3]" />
          <span>Cadastrar Nova Loja</span>
        </button>
      </div>

      {/* Navegação entre Lojas Credenciadas e Solicitações de Parceria */}
      <div className="flex items-center space-x-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setActiveTab('stores_list')}
          className={`pb-3 px-3 text-xs font-bold flex items-center space-x-2 border-b-2 transition-all cursor-pointer ${
            activeTab === 'stores_list'
              ? 'border-brand-600 text-brand-600'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Lojas Credenciadas ({stores.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('applications')}
          className={`pb-3 px-3 text-xs font-bold flex items-center space-x-2 border-b-2 transition-all cursor-pointer ${
            activeTab === 'applications'
              ? 'border-brand-600 text-brand-600'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Mail className="w-4 h-4 text-emerald-600" />
          <span>Solicitações de Parceria ({storeApplications.length})</span>
          {storeApplications.filter(a => a.status === 'nova').length > 0 && (
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          )}
        </button>
      </div>

      {feedbackBanner && (
        <div className={`p-4 rounded-2xl border flex items-center justify-between text-xs font-bold ${
          feedbackBanner.type === 'success'
            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
            : 'bg-red-50 text-red-700 border-red-200'
        }`}>
          <div className="flex items-center space-x-2">
            {feedbackBanner.type === 'success' ? <Check className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-red-600" />}
            <span>{feedbackBanner.text}</span>
          </div>
          <button onClick={() => setFeedbackBanner(null)} className="text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ABA 1: LISTA & GERENCIAMENTO DE LOJAS */}
      {activeTab === 'stores_list' && (
        <div className="space-y-5">
          
          {/* Barra de Filtros e Busca */}
          <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-sm flex flex-col md:flex-row items-center justify-between gap-3">
            
            <div className="relative flex-1 w-full">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por loja, cidade, gerente ou e-mail..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-600 bg-white"
              />
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
              
              {/* Filtro de Plano */}
              <select
                value={selectedPlanFilter}
                onChange={(e) => setSelectedPlanFilter(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-brand-600"
              >
                <option value="todos">Todos os Planos</option>
                <option value="Basic">Plano Básico (1 Acesso)</option>
                <option value="Pro">Plano Pro (Até 3 Acessos)</option>
              </select>

              {/* Filtro de Status */}
              <select
                value={selectedStatusFilter}
                onChange={(e) => setSelectedStatusFilter(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-brand-600"
              >
                <option value="todos">Todos os Status</option>
                <option value="Ativa">Ativas (Recebendo)</option>
                <option value="Pendente">Pendentes</option>
                <option value="Inativa">Inativas / Suspensas</option>
              </select>

              {/* Toggle de Redes Multi-Loja */}
              <button
                type="button"
                onClick={() => setOnlyMultiStoreFilter(!onlyMultiStoreFilter)}
                className={`px-3.5 py-2.5 rounded-xl text-xs font-extrabold border transition-all flex items-center space-x-1.5 cursor-pointer ${
                  onlyMultiStoreFilter
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
                title="Filtrar gerentes que possuem mais de 1 loja cadastrada"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Multi-Lojas</span>
              </button>

            </div>

          </div>

          {/* Tabela de Lojas Credenciadas */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
                    <th className="py-4 px-6">Loja & Contato Principal</th>
                    <th className="py-4 px-6">Cidade / Região</th>
                    <th className="py-4 px-6">Plano SaaS & Limite de Acesso</th>
                    <th className="py-4 px-6">Leads Recebidos</th>
                    <th className="py-4 px-6">Status</th>
                    <th className="py-4 px-6 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {filteredStores.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400 font-medium">
                        Nenhuma loja encontrada para os filtros aplicados.
                      </td>
                    </tr>
                  ) : (
                    filteredStores.map((store) => {
                      const emailKey = (store.email || '').trim().toLowerCase();
                      const multiStoreCount = emailKey ? managerGroups.get(emailKey)?.length || 0 : 0;
                      const isMultiStore = multiStoreCount > 1;

                      return (
                        <tr key={store.id} className="hover:bg-slate-50/80 transition-colors">
                          
                          {/* Nome da Loja & Gerente */}
                          <td className="py-4 px-6 font-bold text-slate-900">
                            <div className="flex items-center space-x-3">
                              <div className="w-10 h-10 rounded-2xl bg-brand-50 text-brand-600 flex items-center justify-center font-extrabold border border-brand-200/60 shrink-0">
                                <Building2 className="w-5 h-5" />
                              </div>
                              <div>
                                <div className="flex items-center space-x-2">
                                  <span className="text-sm font-extrabold text-slate-900">{store.name}</span>
                                  {isMultiStore && (
                                    <span 
                                      className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200"
                                      title={`Este mesmo gestor (${store.email}) administra ${multiStoreCount} lojas na rede`}
                                    >
                                      Grupo ({multiStoreCount} lojas)
                                    </span>
                                  )}
                                </div>
                                {store.responsibleName && (
                                  <div className="text-xs text-slate-600 font-semibold mt-0.5">
                                    Contato: {store.responsibleName}
                                  </div>
                                )}
                                <div className="text-[11px] text-slate-400 font-normal flex items-center space-x-2 mt-0.5">
                                  <span>{store.email}</span>
                                  <span>•</span>
                                  <span>{store.phone}</span>
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Cidade & Região */}
                          <td className="py-4 px-6 font-semibold">
                            <div className="text-slate-900 font-bold">{store.city} - <strong>{store.state}</strong></div>
                            <div className="text-[11px] text-slate-500 font-normal">{store.regionServed}</div>
                          </td>

                          {/* Plano SaaS & Cota de Usuários */}
                          <td className="py-4 px-6 whitespace-nowrap">
                            <div className="flex flex-col items-start space-y-1">
                              <div className="flex items-center space-x-1.5">
                                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                                  store.plan === 'Pro'
                                    ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                                }`}>
                                  {store.plan === 'Pro' ? 'Plano Pro' : 'Plano Básico'}
                                </span>
                                <span className="text-[10px] font-bold text-slate-500 bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                                  {store.plan === 'Pro' ? '👥 Até 3 Acessos' : '👤 1 Acesso'}
                                </span>
                              </div>
                              <span className="text-xs font-black text-emerald-700">
                                R$ {store.monthlyRevenue || (store.plan === 'Pro' ? 219.90 : 119.90)} / mês
                              </span>
                            </div>
                          </td>

                          {/* Leads Recebidos */}
                          <td className="py-4 px-6 whitespace-nowrap font-extrabold text-slate-900">
                            <span className="text-sm text-emerald-700">{store.leadsCount || 0}</span> <span className="text-slate-500 font-medium">leads</span>
                          </td>

                          {/* Status */}
                          <td className="py-4 px-6 whitespace-nowrap">
                            <div className="flex flex-col items-start gap-1">
                              <span className={`px-2.5 py-0.5 text-[10px] font-extrabold uppercase rounded-full border ${
                                store.status === 'Ativa'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : store.status === 'Pendente'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}>
                                ● {store.status}
                              </span>
                              <span className="text-[10px] font-semibold text-slate-500">
                                {store.status === 'Ativa' ? '✓ Na Fila de Leads' : '⏸ Pausada do Rodízio'}
                              </span>
                            </div>
                          </td>

                          {/* Ações */}
                          <td className="py-4 px-6 text-right whitespace-nowrap space-x-2">
                            {/* Gerenciar Acessos da Loja */}
                            <button
                              onClick={() => {
                                setSelectedStoreForUsers({ id: store.id, name: store.name, city: store.city });
                                setIsUsersModalOpen(true);
                              }}
                              className="px-3.5 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 font-bold text-xs border border-purple-200 transition-all inline-flex items-center space-x-1.5 cursor-pointer"
                              title="Gerenciar usuários (Gerente, Vendedor, Montador) e limites de acesso"
                            >
                              <Users className="w-3.5 h-3.5" />
                              <span>Acessos</span>
                            </button>

                            {/* Contrato B2B e Assinatura */}
                            <button
                              onClick={() => {
                                setSelectedStoreForContract(store);
                                setIsContractModalOpen(true);
                              }}
                              className={`px-3 py-1.5 rounded-xl font-bold text-xs border transition-all inline-flex items-center space-x-1.5 cursor-pointer ${
                                store.contractSignedAt
                                  ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                                  : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300'
                              }`}
                              title={store.contractSignedAt ? 'Contrato assinado digitalmente' : 'Contrato aguardando assinatura digital'}
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>{store.contractSignedAt ? 'Contrato ✓' : 'Contrato'}</span>
                            </button>

                            {/* Editar Loja */}
                            <button
                              onClick={() => handleOpenEditModal(store)}
                              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-brand-50 text-slate-700 hover:text-brand-600 font-bold text-xs border border-slate-200 transition-all inline-flex items-center space-x-1.5 cursor-pointer"
                              title="Editar dados cadastrais e plano da loja"
                            >
                              <Edit className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </button>

                            {/* Suspender / Reativar */}
                            <button
                              disabled={suspendingStoreId === store.id}
                              onClick={() => handleToggleSuspension(store)}
                              className={`px-3 py-1.5 rounded-xl font-bold text-xs border transition-all inline-flex items-center space-x-1.5 cursor-pointer disabled:opacity-50 ${
                                store.status === 'Inativa'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 shadow-xs'
                                  : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                              }`}
                              title={store.status === 'Inativa' ? 'Reativar Loja na Fila de Leads' : 'Suspender Loja da Fila de Leads'}
                            >
                              {suspendingStoreId === store.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500" />
                              ) : store.status === 'Inativa' ? (
                                <Power className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <PowerOff className="w-3.5 h-3.5 text-rose-600" />
                              )}
                              <span>{store.status === 'Inativa' ? 'Reativar' : 'Suspender'}</span>
                            </button>

                            {/* Excluir Loja */}
                            <button
                              onClick={() => handleDeleteStore(store)}
                              className="p-1.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-400 hover:text-rose-600 border border-slate-200 transition-all inline-flex items-center justify-center cursor-pointer"
                              title="Excluir Loja Permanentemente"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
      )}

      {/* ABA 2: SOLICITAÇÕES DE PARCERIA RECEBIDAS */}
      {activeTab === 'applications' && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-1">
            <h3 className="text-lg font-bold text-slate-900">Solicitações de Parceria Recebidas</h3>
            <p className="text-xs text-slate-500">Marcenarias e lojas físicas interessadas em ingressar no PlanejaFácil.</p>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
                    <th className="py-4 px-6">Loja & Contato</th>
                    <th className="py-4 px-6">Cidade / UF</th>
                    <th className="py-4 px-6">Plano de Interesse</th>
                    <th className="py-4 px-6">Observações</th>
                    <th className="py-4 px-6">Status do Contato</th>
                    <th className="py-4 px-6 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {storeApplications.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400 font-medium">
                        Nenhuma solicitação de parceria recebida até o momento.
                      </td>
                    </tr>
                  ) : (
                    storeApplications.map((app) => (
                      <tr key={app.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-4 px-6 font-bold text-slate-900">
                          <div className="text-sm font-extrabold text-slate-900">{app.storeName}</div>
                          <div className="text-xs text-slate-600 font-semibold">Resp: {app.contactName}</div>
                          <div className="text-[11px] text-slate-400 font-normal flex items-center space-x-2 mt-0.5">
                            <span>{app.phone}</span>
                            <span>•</span>
                            <span>{app.email}</span>
                          </div>
                        </td>

                        <td className="py-4 px-6 font-semibold">
                          <div className="text-slate-900 font-bold">{app.city} - <strong>{app.state}</strong></div>
                          <div className="text-[10px] text-slate-400 font-normal">
                            {new Date(app.createdAt).toLocaleDateString('pt-BR')} às {new Date(app.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </td>

                        <td className="py-4 px-6 whitespace-nowrap">
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase bg-brand-50 text-brand-700 border border-brand-200">
                            {app.desiredPlan || 'Pro'}
                          </span>
                        </td>

                        <td className="py-4 px-6 text-xs text-slate-600 max-w-xs leading-relaxed">
                          {app.notes || 'Sem observações adicionais.'}
                        </td>

                        <td className="py-4 px-6 whitespace-nowrap">
                          <select
                            value={app.status}
                            onChange={(e) => updateStoreApplicationStatus(app.id, e.target.value as any)}
                            className={`px-3 py-1 text-[10px] font-extrabold uppercase rounded-full border bg-white outline-none cursor-pointer ${
                              app.status === 'nova'
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : app.status === 'em_contato'
                                ? 'bg-blue-50 text-brand-700 border-brand-200'
                                : app.status === 'aprovada'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            <option value="nova">● Nova Solicitação</option>
                            <option value="em_contato">● Em Contato</option>
                            <option value="aprovada">● Aprovada / Credenciada</option>
                            <option value="recusada">● Recusada / Arquivada</option>
                          </select>
                        </td>

                        <td className="py-4 px-6 text-right whitespace-nowrap">
                          <a
                            href={`https://wa.me/55${app.phone.replace(/\D/g, '')}?text=Olá%20${encodeURIComponent(app.contactName)},%20sou%20o%20administrador%20do%20PlanejaFácil.%20Recebi%20sua%20solicitação%20de%20parceria!`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm transition-all inline-flex items-center space-x-1.5"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </a>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {/* TELA COMPLETA E LIMPA DE CADASTRO / EDIÇÃO DE LOJA */}
      {isStoreModalOpen && (
        <div className="space-y-5 animate-in fade-in duration-200 text-left">
          {/* Topo com Voltar e Título */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setEditingMemberDraft(null);
                  setEditingMemberIndex(null);
                  setMemberFormError(null);
                  setIsStoreModalOpen(false);
                }}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Voltar para Lojas
              </button>
              <div>
                <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                  {editingStore
                    ? `Editar Loja — ${editingStore.name}`
                    : 'Cadastrar Nova Loja'}
                </h2>
              </div>
            </div>

            {!editingStore && (
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setEditingMemberDraft(null);
                    setEditingMemberIndex(null);
                    setMemberFormError(null);
                    setModalStep(1);
                  }}
                  className={`flex items-center gap-2 font-bold px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
                    modalStep === 1
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 bg-white border border-slate-200'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center text-[10px] font-black">1</span>
                  <span>Dados da Loja</span>
                </button>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                <button
                  type="button"
                  onClick={() => {
                    if (modalStep === 1) handleAdvanceToStep2();
                  }}
                  className={`flex items-center gap-2 font-bold px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
                    modalStep === 2
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 bg-white border border-slate-200'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center text-[10px] font-black">2</span>
                  <span>Colaboradores</span>
                </button>
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
            <form noValidate onSubmit={handleFormSubmit} className="flex flex-col text-left">
              <div className="p-6 sm:p-8 space-y-8">
              
                {/* ETAPA 1: DADOS DA LOJA, CONTATO PRINCIPAL & PLANO */}
                {(editingStore || modalStep === 1) && (
                  <>
                    {/* BLOCO 1: DADOS CADASTRAIS DA LOJA */}
                    <div className="space-y-4">
                      <div className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-2 pb-1 border-b border-slate-100">
                        <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-800 flex items-center justify-center text-[10px]">1</span>
                        <span>Dados Cadastrais da Loja</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Nome Fantasia *</label>
                          <input
                            type="text"
                            required
                            value={formStore.name}
                            onChange={(e) => setFormStore({ ...formStore, name: e.target.value })}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">CNPJ / Razão Social</label>
                          <input
                            type="text"
                            maxLength={18}
                            value={formStore.cnpj}
                            onChange={(e) => setFormStore({ ...formStore, cnpj: formatCpfCnpj(e.target.value) })}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-600 font-mono"
                          />
                        </div>
                      </div>

                      {/* CEP & Cidade / UF */}
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">CEP</label>
                          <div className="relative">
                            <input
                              type="text"
                              maxLength={9}
                              value={formStore.cep}
                              onChange={(e) => setFormStore({ ...formStore, cep: formatCep(e.target.value) })}
                              onBlur={(e) => handleStoreCepBlur(e.target.value)}
                              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-brand-600 font-mono"
                            />
                            {cepSearchLoading && (
                              <Loader2 className="w-3.5 h-3.5 text-brand-600 animate-spin absolute right-3 top-3" />
                            )}
                          </div>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Cidade Principal *</label>
                          <input
                            type="text"
                            required
                            value={formStore.city}
                            onChange={(e) => setFormStore({ ...formStore, city: e.target.value })}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">UF *</label>
                          <select
                            value={formStore.state}
                            onChange={(e) => setFormStore({ ...formStore, state: e.target.value })}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 bg-white"
                          >
                            <option value="SP">SP</option>
                            <option value="RJ">RJ</option>
                            <option value="PR">PR</option>
                            <option value="SC">SC</option>
                            <option value="RS">RS</option>
                            <option value="MG">MG</option>
                            <option value="BA">BA</option>
                            <option value="DF">DF</option>
                          </select>
                        </div>
                      </div>

                      {cepLookupSuccess && (
                        <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800 flex items-center space-x-1.5">
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>{cepLookupSuccess}</span>
                        </div>
                      )}

                      {/* Região de Atendimento */}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Região de Atendimento / Bairros *</label>
                        <input
                          type="text"
                          required
                          value={formStore.regionServed}
                          onChange={(e) => setFormStore({ ...formStore, regionServed: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600"
                        />
                      </div>
                    </div>

                    {/* BLOCO 2: CONTATO PRINCIPAL */}
                    <div className="space-y-4 pt-2">
                      <div className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-2 pb-1 border-b border-slate-100">
                        <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-800 flex items-center justify-center text-[10px]">2</span>
                        <span>Contato Principal & Comercial</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Nome do Contato Principal *</label>
                          <input
                            type="text"
                            required
                            placeholder="Responsável de contato da loja"
                            value={formStore.responsibleName}
                            onChange={(e) => setFormStore({ ...formStore, responsibleName: e.target.value })}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">WhatsApp Comercial *</label>
                          <input
                            type="text"
                            required
                            maxLength={15}
                            value={formStore.phone}
                            onChange={(e) => {
                              const formatted = formatPhone(e.target.value);
                              setFormStore({ ...formStore, phone: formatted, whatsapp: formatted });
                            }}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 font-mono"
                          />
                        </div>
                      </div>
                    </div>

                    {/* BLOCO 3: PLANO SAAS & FATURAMENTO */}
                    <div className="space-y-4 pt-2">
                      <div className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-2 pb-1 border-b border-slate-100">
                        <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-800 flex items-center justify-center text-[10px]">3</span>
                        <span>Plano SaaS & Faturamento</span>
                      </div>

                      {/* Seleção do Plano */}
                      <div className="grid grid-cols-2 gap-3">
                        <div
                          onClick={() => setFormStore({
                            ...formStore,
                            plan: 'Basic',
                            contractedPrice: 119.90,
                          })}
                          className={`p-3.5 rounded-2xl cursor-pointer border transition-all text-center space-y-1 ${
                            formStore.plan === 'Basic'
                              ? 'bg-slate-900 text-white border-slate-900 ring-2 ring-slate-900'
                              : 'bg-white border-slate-200 hover:border-slate-300 text-slate-900'
                          }`}
                        >
                          <div className="font-extrabold text-xs">Plano Básico</div>
                          <div className={`text-base font-black ${formStore.plan === 'Basic' ? 'text-emerald-400' : 'text-slate-900'}`}>
                            R$ 119,90 / mês
                          </div>
                          <div className={`text-[11px] font-bold ${formStore.plan === 'Basic' ? 'text-slate-300' : 'text-slate-500'}`}>
                            1 Acesso (Dono / Gestor)
                          </div>
                        </div>

                        <div
                          onClick={() => setFormStore({
                            ...formStore,
                            plan: 'Pro',
                            contractedPrice: 219.90,
                          })}
                          className={`p-3.5 rounded-2xl cursor-pointer border transition-all text-center space-y-1 relative ${
                            formStore.plan === 'Pro'
                              ? 'bg-emerald-50 border-emerald-600 ring-2 ring-emerald-600 text-emerald-950'
                              : 'bg-white border-slate-200 hover:border-slate-300 text-slate-900'
                          }`}
                        >
                          <div className="font-extrabold text-xs flex items-center justify-center gap-1">
                            <span>Plano Pro</span>
                            <span className="text-[9px] px-1.5 py-0.2 bg-emerald-600 text-white font-extrabold rounded-full uppercase">Top</span>
                          </div>
                          <div className="text-base font-black text-emerald-700">
                            R$ 219,90 / mês
                          </div>
                          <div className="text-[11px] font-bold text-slate-600">
                            Até 3 Acessos (Dono, Vendedor, Montador)
                          </div>
                        </div>
                      </div>

                      {/* Preço Contratado, Dia do Vencimento e Status */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Mensalidade (R$) *</label>
                          <input
                            type="text"
                            required
                            value={formStore.contractedPrice}
                            onChange={(e) => {
                              const val = e.target.value.replace(',', '.');
                              setFormStore({ ...formStore, contractedPrice: val as any });
                            }}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Dia do Vencimento *</label>
                          <input
                            type="number"
                            min="1"
                            max="28"
                            required
                            value={formStore.billingDueDay}
                            onChange={(e) => setFormStore({ ...formStore, billingDueDay: parseInt(e.target.value) || 10 })}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Status da Parceria *</label>
                          <select
                            value={formStore.status}
                            onChange={(e) => setFormStore({ ...formStore, status: e.target.value as any })}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600 bg-white"
                          >
                            <option value="Ativa">Ativa (Recebendo)</option>
                            <option value="Pendente">Pendente</option>
                            <option value="Inativa">Inativa (Suspensa)</option>
                          </select>
                        </div>
                      </div>

                      {/* Cláusula de Permanência Mínima no Contrato */}
                      <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <span className="text-xs font-black text-slate-900 block">
                              Exigir Permanência Mínima no Contrato?
                            </span>
                            <span className="text-[11px] text-slate-500 block">
                              Cláusula contratual de fidelidade com multa rescisória compensatória de 30% em rescisão antecipada.
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200 shrink-0">
                            <button
                              type="button"
                              onClick={() => setFormStore({ ...formStore, hasRetentionClause: false })}
                              className={`px-3 py-1 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                                !formStore.hasRetentionClause
                                  ? 'bg-slate-900 text-white'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Não (Livre)
                            </button>
                            <button
                              type="button"
                              onClick={() => setFormStore({ ...formStore, hasRetentionClause: true })}
                              className={`px-3 py-1 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                                formStore.hasRetentionClause
                                  ? 'bg-emerald-600 text-white'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Sim (Fidelidade)
                            </button>
                          </div>
                        </div>

                        {formStore.hasRetentionClause && (
                          <div className="pt-2 border-t border-slate-200 flex items-center justify-between animate-in fade-in duration-150">
                            <span className="text-xs font-bold text-slate-700">Prazo de Fidelidade Obrigatória:</span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setFormStore({ ...formStore, retentionMonths: 6 })}
                                className={`px-3 py-1 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                                  formStore.retentionMonths === 6
                                    ? 'bg-emerald-100 text-emerald-900 border-emerald-300 font-black'
                                    : 'bg-white text-slate-600 border-slate-200'
                                }`}
                              >
                                6 Meses
                              </button>
                              <button
                                type="button"
                                onClick={() => setFormStore({ ...formStore, retentionMonths: 12 })}
                                className={`px-3 py-1 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                                  formStore.retentionMonths === 12
                                    ? 'bg-emerald-100 text-emerald-900 border-emerald-300 font-black'
                                    : 'bg-white text-slate-600 border-slate-200'
                                }`}
                              >
                                12 Meses
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Roteamento Automático de Leads */}
                      <label className="flex items-center space-x-2.5 cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={formStore.routingEnabled}
                          onChange={(e) => setFormStore({ ...formStore, routingEnabled: e.target.checked })}
                          className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                        />
                        <span className="text-xs font-bold text-slate-800">
                          Participar do Roteamento Automático de Leads qualificados da região
                        </span>
                      </label>
                    </div>
                  </>
                )}

                {/* ETAPA 2: CONFIGURAÇÃO DE EQUIPE & ACESSOS (APENAS PARA NOVA LOJA) */}
                {!editingStore && modalStep === 2 && (
                  <div className="space-y-5 animate-in fade-in duration-150">
                    {editingMemberDraft === null ? (
                      <>
                        {/* Cabeçalho da Lista de Acessos */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                          <div>
                            <span className="font-black text-slate-900 text-sm block">{formStore.name}</span>
                            <span className="text-xs text-slate-500">{formStore.city}/{formStore.state}</span>
                          </div>
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-xs">
                              {teamMembers.length} {teamMembers.length === 1 ? 'acesso' : 'acessos'} • Cota loja até 10
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMemberDraft(createEmptyMemberDraft('store_operator'));
                                setEditingMemberIndex(null);
                                setMemberFormError(null);
                                setModalError(null);
                              }}
                              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                            >
                              <UserPlus className="w-4 h-4" />
                              <span>Adicionar Colaborador</span>
                            </button>
                          </div>
                        </div>

                        {/* Lista Limpa de Acessos */}
                        <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                                <th className="py-3 px-4">Colaborador</th>
                                <th className="py-3 px-4">Login (E-mail / CPF)</th>
                                <th className="py-3 px-4">Perfil</th>
                                <th className="py-3 px-4">Meta / Comissão</th>
                                <th className="py-3 px-4 text-right">Ações</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-xs bg-white">
                              {teamMembers.map((member, index) => {
                                const roleMeta = STORE_ROLE_META[member.role];
                                const needsOwnerEmail = index === 0 && member.mode === 'new' && !member.email.trim();
                                const hasLogin = Boolean(member.email.trim() || member.cpf.trim());
                                const showMetrics = ['store_owner', 'store_manager', 'store_operator'].includes(member.role);

                                return (
                                  <tr key={member.id} className="hover:bg-slate-50/70 transition-colors">
                                    <td className="py-3.5 px-4">
                                      <div className="font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                                        <span>{member.name.trim() || `Colaborador ${index + 1}`}</span>
                                        {index === 0 && (
                                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                            Responsável
                                          </span>
                                        )}
                                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-semibold">
                                          {member.mode === 'existing' ? 'Vinculado' : 'Novo'}
                                        </span>
                                        {needsOwnerEmail && (
                                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                            Falta e-mail
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="py-3.5 px-4 text-slate-600">
                                      {hasLogin ? (
                                        <div className="space-y-0.5">
                                          {member.email.trim() && <div className="font-medium text-slate-800">{member.email}</div>}
                                          {member.cpf.trim() && <div className="font-mono text-[11px] text-slate-500">{member.cpf}</div>}
                                        </div>
                                      ) : (
                                        <span className="text-slate-400">—</span>
                                      )}
                                    </td>
                                    <td className="py-3.5 px-4">
                                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                                        roleMeta?.badgeClass || 'bg-slate-100 text-slate-700 border-slate-200'
                                      }`}>
                                        {roleMeta?.shortLabel || roleMeta?.label || member.role}
                                      </span>
                                    </td>
                                    <td className="py-3.5 px-4 text-slate-700 font-semibold">
                                      {showMetrics && (Number(member.monthlyGoal) > 0 || Number(member.commissionPct) > 0) ? (
                                        <span>
                                          {(Number(member.monthlyGoal) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} / {Number(member.commissionPct) || 0}%
                                        </span>
                                      ) : (
                                        <span className="text-slate-400">—</span>
                                      )}
                                    </td>
                                    <td className="py-3.5 px-4 text-right">
                                      <div className="inline-flex items-center justify-end gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingMemberDraft({
                                              ...member,
                                              profile: { ...member.profile },
                                            });
                                            setEditingMemberIndex(index);
                                            setMemberFormError(null);
                                            setModalError(null);
                                          }}
                                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                                        >
                                          <Edit className="w-3.5 h-3.5" />
                                          <span>Editar</span>
                                        </button>
                                        {index > 0 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setTeamMembers((prev) => prev.filter((_, i) => i !== index))
                                            }
                                            className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer transition-colors"
                                            title="Remover colaborador"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMemberDraft(null);
                                setEditingMemberIndex(null);
                                setMemberFormError(null);
                              }}
                              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                              Voltar para lista de acessos
                            </button>
                            <h4 className="text-sm sm:text-base font-black text-slate-900">
                              {editingMemberIndex === 0
                                ? 'Editar Responsável Principal'
                                : editingMemberIndex !== null
                                  ? 'Editar Colaborador'
                                  : 'Novo Colaborador'}
                            </h4>
                          </div>
                        </div>

                        <StoreOnboardingMemberCard
                          index={editingMemberIndex ?? teamMembers.length}
                          member={editingMemberDraft}
                          availableUsers={availableUsers}
                          isPrimaryOwner={editingMemberIndex === 0}
                          onChange={setEditingMemberDraft}
                        />

                        {memberFormError && (
                          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 flex items-start space-x-2.5">
                            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                            <span className="leading-snug">{memberFormError}</span>
                          </div>
                        )}

                        <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMemberDraft(null);
                              setEditingMemberIndex(null);
                              setMemberFormError(null);
                            }}
                            className="px-5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer transition-colors"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={handleSaveMemberDraft}
                            className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <Check className="w-4 h-4" />
                            <span>Salvar Colaborador</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

              </div>

              {/* Footer Alinhado à Direita (oculto enquanto edita um colaborador individual) */}
              {!(!editingStore && modalStep === 2 && editingMemberDraft !== null) && (
              <div className="px-6 sm:px-8 py-4 border-t border-slate-100 bg-slate-50 space-y-3">
                {modalError && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 flex items-start space-x-2.5">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span className="leading-snug">{modalError}</span>
                  </div>
                )}

                <div className="flex items-center justify-end gap-3">
                  {editingStore ? (
                    <>
                      <button
                        type="button"
                        disabled={isSubmittingStore}
                        onClick={() => setIsStoreModalOpen(false)}
                        className="px-5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmittingStore}
                        className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-all flex items-center justify-center space-x-2 disabled:opacity-50 cursor-pointer"
                      >
                        {isSubmittingStore ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Salvando Loja...</span>
                          </>
                        ) : (
                          <span>Salvar Alterações</span>
                        )}
                      </button>
                    </>
                  ) : modalStep === 1 ? (
                    <>
                      <button
                        type="button"
                        disabled={isSubmittingStore}
                        onClick={() => setIsStoreModalOpen(false)}
                        className="px-5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={handleAdvanceToStep2}
                        className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-all flex items-center justify-center space-x-2 cursor-pointer"
                      >
                        <span>Avançar para Colaboradores</span>
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isSubmittingStore}
                        onClick={() => setModalStep(1)}
                        className="px-5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs disabled:opacity-50 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                        <span>Etapa Anterior</span>
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmittingStore}
                        className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-all flex items-center justify-center space-x-2 disabled:opacity-50 cursor-pointer"
                      >
                        {isSubmittingStore ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Provisionando Loja & Equipe...</span>
                          </>
                        ) : (
                          <>
                            <Check className="w-4 h-4" />
                            <span>Finalizar e Cadastrar Loja</span>
                          </>
                        )}
                      </button>
                    </>
                  )}
                </div>
              </div>
              )}

            </form>
          </div>
        </div>
      )}

      {/* MODAL DE VISUALIZAÇÃO DO CONTRATO B2B E ASSINATURA */}
      {selectedStoreForContract && (
        <StoreContractModal
          isOpen={isContractModalOpen}
          onClose={() => {
            setIsContractModalOpen(false);
            setSelectedStoreForContract(null);
          }}
          store={selectedStoreForContract}
        />
      )}

    </div>
  );
};
