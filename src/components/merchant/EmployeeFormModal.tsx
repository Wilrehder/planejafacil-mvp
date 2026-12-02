import React, { useState, useEffect } from 'react';
import {
  X,
  ArrowLeft,
  User,
  Briefcase,
  Users,
  MapPin,
  Landmark,
  FileText,
  Search,
  Loader2,
  AlertTriangle,
  Check,
} from 'lucide-react';
import { EmployeeProfile, StoreUserRole } from '../../types';
import { StoreTeamMember, upsertStoreTeamMember, updateTeamMemberBirthDate } from '../../lib/teamService';
import { STORE_ROLES, STORE_ROLE_META, getRolePermissions } from '../../lib/permissions';
import { lookupCep } from '../../lib/cepService';

interface EmployeeFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  tenantId: string;
  userRole: string;
  editingMember: StoreTeamMember | null;
  existingMembers: StoreTeamMember[];
  onSaved: (message: string) => void;
  onError: (message: string) => void;
  inline?: boolean;
}

type FormTab = 'vinculo' | 'pessoal' | 'filiacao' | 'endereco' | 'bancario' | 'documentos';

function maskCpfInput(val: string): string {
  const d = val.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

const DEFAULT_PROFILE: EmployeeProfile = {
  contractType: 'CLT',
  hasCin: false,
  nationality: 'Brasileira',
  childrenUnder14: 0,
  isSmoker: false,
  hasDisability: false,
  fatherNationality: 'Brasileira',
  motherNationality: 'Brasileira',
  unionContributionPaid: false,
};

export const EmployeeFormModal: React.FC<EmployeeFormModalProps> = ({
  isOpen,
  onClose,
  tenantId,
  userRole,
  editingMember,
  existingMembers,
  onSaved,
  onError,
  inline = false,
}) => {
  const perms = getRolePermissions(userRole);
  const canManageOwners = perms.canManageOwners;

  const [activeTab, setActiveTab] = useState<FormTab>('vinculo');
  const [fullName, setFullName] = useState('');
  const [cpf, setCpf] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StoreUserRole>('store_operator');
  const [tempPassword, setTempPassword] = useState('');
  const [monthlyGoal, setMonthlyGoal] = useState('150000');
  const [commissionPct, setCommissionPct] = useState('5');
  const [isActive, setIsActive] = useState(true);
  const [profile, setProfile] = useState<EmployeeProfile>(DEFAULT_PROFILE);
  const [cepLoading, setCepLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab('vinculo');
    if (editingMember) {
      setFullName(editingMember.fullName || '');
      setCpf(editingMember.cpf ? maskCpfInput(editingMember.cpf) : '');
      setEmail(editingMember.email?.endsWith('@acesso.planejafacil.local') ? '' : (editingMember.email || ''));
      setRole((editingMember.role as StoreUserRole) || 'store_operator');
      setTempPassword('');
      setMonthlyGoal(String(editingMember.monthlyGoal || 0));
      setCommissionPct(String(editingMember.commissionPct || 0));
      setIsActive(editingMember.isActive);
      setProfile({
        ...DEFAULT_PROFILE,
        ...(editingMember.profile || {}),
        birthDate: editingMember.profile?.birthDate || editingMember.birthDate || '',
      });
    } else {
      setFullName('');
      setCpf('');
      setEmail('');
      setRole('store_operator');
      setTempPassword('PlanejaFacil2026!');
      setMonthlyGoal('150000');
      setCommissionPct('5');
      setIsActive(true);
      setProfile(DEFAULT_PROFILE);
    }
  }, [isOpen, editingMember]);

  if (!isOpen) return null;

  const cleanCpfDigits = cpf.replace(/\D/g, '');
  const duplicateCpfMember =
    cleanCpfDigits.length === 11
      ? existingMembers.find(
        (m) =>
          (m.cpf || '').replace(/\D/g, '') === cleanCpfDigits &&
          m.userId !== editingMember?.userId
      )
      : undefined;

  const updateProfileField = <K extends keyof EmployeeProfile>(key: K, value: EmployeeProfile[K]) => {
    setProfile((prev) => ({ ...prev, [key]: value }));
  };

  const handleCepSearch = async () => {
    const cleanCep = (profile.cep || '').replace(/\D/g, '');
    if (cleanCep.length !== 8) return;
    setCepLoading(true);
    try {
      const res = await lookupCep(cleanCep);
      if (res.success) {
        setProfile((prev) => ({
          ...prev,
          cep: res.cep,
          street: res.street || prev.street,
          neighborhood: res.neighborhood || prev.neighborhood,
          city: res.city || prev.city,
          stateUf: res.state || prev.stateUf,
        }));
      }
    } finally {
      setCepLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (duplicateCpfMember) {
      onError(`CPF já cadastrado para ${duplicateCpfMember.fullName}.`);
      return;
    }
    setIsSaving(true);
    try {
      const res = await upsertStoreTeamMember({
        tenantId,
        userId: editingMember?.userId || null,
        fullName,
        cpf,
        email,
        role,
        tempPassword: tempPassword || undefined,
        monthlyGoal: parseFloat(monthlyGoal) || 0,
        commissionPct: parseFloat(commissionPct) || 0,
        isActive,
        isInLeadQueue: editingMember ? editingMember.isInLeadQueue : role === 'store_operator',
        profile,
      });

      if (!res.success) {
        onError(res.error || 'Erro ao salvar colaborador.');
      } else {
        const savedUid = res.userId || editingMember?.userId;
        if (savedUid && profile.birthDate !== undefined) {
          await updateTeamMemberBirthDate(savedUid, profile.birthDate || null);
        }
        onSaved(editingMember ? 'Ficha do funcionário atualizada com sucesso.' : 'Funcionário cadastrado com sucesso.');
        onClose();
      }
    } finally {
      setIsSaving(false);
    }
  };

  const TABS: { id: FormTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'vinculo', label: 'Acesso & Vínculo', icon: Briefcase },
    { id: 'pessoal', label: 'Dados Pessoais', icon: User },
    { id: 'filiacao', label: 'Filiação & Contato', icon: Users },
    { id: 'endereco', label: 'Endereço', icon: MapPin },
    { id: 'bancario', label: 'Dados Bancários', icon: Landmark },
    { id: 'documentos', label: 'Documentos', icon: FileText },
  ];

  const assignableRoles = STORE_ROLES.filter((r) => canManageOwners || r !== 'store_owner');

  const formElement = (
    <form
      onSubmit={handleSubmit}
      className={
        inline
          ? 'bg-white rounded-2xl shadow-xs border border-slate-200 w-full flex flex-col text-left overflow-hidden'
          : 'bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-4xl flex flex-col max-h-[92vh] text-left'
      }
    >
      {/* Header */}
      <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {inline && (
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Voltar
            </button>
          )}
          <div>
            <h3 className="text-base sm:text-lg font-black text-slate-900">
              {editingMember ? `Ficha Cadastral — ${editingMember.fullName}` : 'Cadastro de Funcionário'}
            </h3>
          </div>
        </div>
        {!inline && (
          <button type="button" onClick={onClose} className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Status & Vínculo Rápido */}
        <div className="px-5 sm:px-6 py-3 bg-slate-50 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-4">
            <label className="inline-flex items-center gap-1.5 font-bold cursor-pointer">
              <input
                type="radio"
                name="empStatus"
                checked={isActive}
                onChange={() => setIsActive(true)}
                className="text-[#439346]"
              />
              <span className="text-emerald-700">Ativado</span>
            </label>
            <label className="inline-flex items-center gap-1.5 font-bold cursor-pointer">
              <input
                type="radio"
                name="empStatus"
                checked={!isActive}
                onChange={() => setIsActive(false)}
                className="text-rose-600"
              />
              <span className="text-rose-700">Desativado</span>
            </label>
          </div>

          {duplicateCpfMember && (
            <div className="px-3 py-1 rounded-lg bg-rose-100 border border-rose-300 text-rose-900 font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>CPF já cadastrado para {duplicateCpfMember.fullName}</span>
            </div>
          )}
        </div>

        {/* Abas */}
        <div className="px-5 sm:px-6 pt-3 border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-2 rounded-t-xl text-xs font-bold flex items-center gap-1.5 border-b-2 transition-all shrink-0 cursor-pointer ${active
                    ? 'border-[#439346] text-[#1B2B48] bg-emerald-50/50'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Conteúdo da Aba */}
        <div className={inline ? 'p-6 sm:p-8 space-y-5 text-xs' : 'flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 text-xs'}>
          {activeTab === 'vinculo' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nº Registro / Livro</label>
                  <input
                    type="text"
                    value={profile.registrationNumber || ''}
                    onChange={(e) => updateProfileField('registrationNumber', e.target.value)}
                    placeholder="Ex: 00042"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Data Admissão</label>
                  <input
                    type="date"
                    value={profile.admissionDate || ''}
                    onChange={(e) => updateProfileField('admissionDate', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tipo Contrato</label>
                  <select
                    value={profile.contractType || 'CLT'}
                    onChange={(e) => updateProfileField('contractType', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                  >
                    <option value="CLT">CLT</option>
                    <option value="PJ">PJ</option>
                    <option value="Autônomo / Terceirizado">Autônomo / Terceirizado</option>
                    <option value="Estágio">Estágio</option>
                    <option value="Temporário">Temporário</option>
                    <option value="Sócio / Diretor">Sócio / Diretor</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nome Completo *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Nome completo do colaborador"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Perfil de Acesso *</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as StoreUserRole)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                  >
                    {assignableRoles.map((r) => (
                      <option key={r} value={r}>
                        {STORE_ROLE_META[r].label}
                      </option>
                    ))}
                  </select>
                  <span className="text-[10px] text-slate-500 block mt-1">
                    {STORE_ROLE_META[role]?.description}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">CPF (Login) *</label>
                  <input
                    type="text"
                    required={!email}
                    value={cpf}
                    onChange={(e) => setCpf(maskCpfInput(e.target.value))}
                    placeholder="000.000.000-00"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">E-mail Profissional (Login)</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nome@loja.com.br"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {editingMember ? 'Nova Senha (opcional)' : 'Senha Inicial *'}
                  </label>
                  <input
                    type="text"
                    required={!editingMember}
                    value={tempPassword}
                    onChange={(e) => setTempPassword(e.target.value)}
                    placeholder={editingMember ? 'Manter senha atual' : 'Mínimo 6 dígitos'}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono font-bold"
                  />
                </div>
              </div>

              {(role === 'store_operator' || role === 'store_manager' || role === 'store_owner') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-emerald-50/60 border border-emerald-200">
                  <div>
                    <label className="block font-bold text-emerald-950 mb-1">Meta Mensal de Vendas (R$)</label>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={monthlyGoal}
                      onChange={(e) => setMonthlyGoal(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-emerald-200 bg-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-emerald-950 mb-1">Comissão Fixa (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={commissionPct}
                      onChange={(e) => setCommissionPct(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-emerald-200 bg-white font-bold"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'pessoal' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">DT Nasc. (Agenda)</label>
                  <input
                    type="date"
                    value={profile.birthDate || ''}
                    onChange={(e) => updateProfileField('birthDate', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nacionalidade</label>
                  <input
                    type="text"
                    value={profile.nationality || ''}
                    onChange={(e) => updateProfileField('nationality', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Local Nascimento</label>
                  <input
                    type="text"
                    value={profile.birthPlace || ''}
                    onChange={(e) => updateProfileField('birthPlace', e.target.value)}
                    placeholder="Ex: Suzano"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!profile.hasCin}
                      onChange={(e) => updateProfileField('hasCin', e.target.checked)}
                      className="rounded text-[#439346]"
                    />
                    Possui CIN (Nova Identidade)
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">RG</label>
                  <input
                    type="text"
                    value={profile.rg || ''}
                    onChange={(e) => updateProfileField('rg', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Órg. Exped.</label>
                  <input
                    type="text"
                    value={profile.rgIssuer || ''}
                    onChange={(e) => updateProfileField('rgIssuer', e.target.value)}
                    placeholder="SSP"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Emissão RG</label>
                  <input
                    type="date"
                    value={profile.rgIssueDate || ''}
                    onChange={(e) => updateProfileField('rgIssueDate', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Habilitação (CNH)</label>
                  <input
                    type="text"
                    value={profile.cnhNumber || ''}
                    onChange={(e) => updateProfileField('cnhNumber', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Cat.</label>
                    <input
                      type="text"
                      value={profile.cnhCategory || ''}
                      onChange={(e) => updateProfileField('cnhCategory', e.target.value)}
                      placeholder="AB"
                      className="w-full px-2 py-2 rounded-xl border border-slate-200 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Val. CNH</label>
                    <input
                      type="date"
                      value={profile.cnhExpiryDate || ''}
                      onChange={(e) => updateProfileField('cnhExpiryDate', e.target.value)}
                      className="w-full px-2 py-2 rounded-xl border border-slate-200 font-semibold text-[11px]"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Sexo</label>
                  <select
                    value={profile.gender || ''}
                    onChange={(e) => updateProfileField('gender', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                  >
                    <option value="">Selecione</option>
                    <option value="Feminino">Feminino</option>
                    <option value="Masculino">Masculino</option>
                    <option value="Outro">Outro</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Raça / Cor</label>
                  <select
                    value={profile.raceColor || ''}
                    onChange={(e) => updateProfileField('raceColor', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                  >
                    <option value="">Selecione</option>
                    <option value="Branca">Branca</option>
                    <option value="Parda">Parda</option>
                    <option value="Preta">Preta</option>
                    <option value="Amarela">Amarela</option>
                    <option value="Indígena">Indígena</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Estado Civil</label>
                  <select
                    value={profile.maritalStatus || ''}
                    onChange={(e) => updateProfileField('maritalStatus', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                  >
                    <option value="">Selecione</option>
                    <option value="Solteiro(a)">Solteiro(a)</option>
                    <option value="Casado(a)">Casado(a)</option>
                    <option value="Divorciado(a)">Divorciado(a)</option>
                    <option value="Viúvo(a)">Viúvo(a)</option>
                    <option value="União Estável">União Estável</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nome do Cônjuge</label>
                  <input
                    type="text"
                    value={profile.spouseName || ''}
                    onChange={(e) => updateProfileField('spouseName', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Filhos &lt; 14 anos</label>
                  <input
                    type="number"
                    min={0}
                    value={profile.childrenUnder14 ?? 0}
                    onChange={(e) => updateProfileField('childrenUnder14', Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Fumante</label>
                  <select
                    value={profile.isSmoker ? 'Sim' : 'Não'}
                    onChange={(e) => updateProfileField('isSmoker', e.target.value === 'Sim')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                  >
                    <option value="Não">Não</option>
                    <option value="Sim">Sim</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Necessidade Especial?</label>
                  <select
                    value={profile.hasDisability ? 'Sim' : 'Não'}
                    onChange={(e) => updateProfileField('hasDisability', e.target.value === 'Sim')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                  >
                    <option value="Não">Não</option>
                    <option value="Sim">Sim</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Emprego</label>
                  <select
                    value={profile.employmentType || ''}
                    onChange={(e) => updateProfileField('employmentType', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                  >
                    <option value="">Selecione</option>
                    <option value="Primeiro Emprego">Primeiro Emprego</option>
                    <option value="Reemprego">Reemprego</option>
                    <option value="Transferência">Transferência</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Grau de Instrução</label>
                  <select
                    value={profile.educationLevel || ''}
                    onChange={(e) => updateProfileField('educationLevel', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                  >
                    <option value="">Selecione</option>
                    <option value="Ensino Fundamental">Ensino Fundamental</option>
                    <option value="Ensino Médio">Ensino Médio</option>
                    <option value="Técnico">Técnico</option>
                    <option value="Superior Incompleto">Superior Incompleto</option>
                    <option value="Superior Completo">Superior Completo</option>
                    <option value="Pós-Graduação">Pós-Graduação</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Formação</label>
                  <input
                    type="text"
                    value={profile.academicMajor || ''}
                    onChange={(e) => updateProfileField('academicMajor', e.target.value)}
                    placeholder="Ex: Design de Interiores"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'filiacao' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nome do Pai</label>
                  <input
                    type="text"
                    value={profile.fatherName || ''}
                    onChange={(e) => updateProfileField('fatherName', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nacionalidade do Pai</label>
                  <input
                    type="text"
                    value={profile.fatherNationality || ''}
                    onChange={(e) => updateProfileField('fatherNationality', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nome da Mãe</label>
                  <input
                    type="text"
                    value={profile.motherName || ''}
                    onChange={(e) => updateProfileField('motherName', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nacionalidade da Mãe</label>
                  <input
                    type="text"
                    value={profile.motherNationality || ''}
                    onChange={(e) => updateProfileField('motherNationality', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
              </div>

              <div className="border-t border-slate-100 pt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">E-mail Pessoal</label>
                  <input
                    type="email"
                    value={profile.personalEmail || ''}
                    onChange={(e) => updateProfileField('personalEmail', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Telefone Fixo</label>
                  <input
                    type="text"
                    value={profile.phone || ''}
                    onChange={(e) => updateProfileField('phone', e.target.value)}
                    placeholder="(11) 4729-0000"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Celular / WhatsApp</label>
                  <input
                    type="text"
                    value={profile.mobilePhone || ''}
                    onChange={(e) => updateProfileField('mobilePhone', e.target.value)}
                    placeholder="(11) 99999-0000"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Telefone Recado</label>
                    <input
                      type="text"
                      value={profile.emergencyPhone || ''}
                      onChange={(e) => updateProfileField('emergencyPhone', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Nome Contato</label>
                    <input
                      type="text"
                      value={profile.emergencyContactName || ''}
                      onChange={(e) => updateProfileField('emergencyContactName', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'endereco' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">CEP</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={profile.cep || ''}
                      onChange={(e) => updateProfileField('cep', e.target.value)}
                      placeholder="00000-000"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                    />
                    <button
                      type="button"
                      onClick={handleCepSearch}
                      disabled={cepLoading}
                      className="px-3 py-2 rounded-xl bg-slate-900 text-white hover:bg-slate-800 cursor-pointer shrink-0"
                      title="Buscar CEP"
                    >
                      {cepLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Logradouro</label>
                  <input
                    type="text"
                    value={profile.street || ''}
                    onChange={(e) => updateProfileField('street', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Número</label>
                  <input
                    type="text"
                    value={profile.streetNumber || ''}
                    onChange={(e) => updateProfileField('streetNumber', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Complemento</label>
                  <input
                    type="text"
                    value={profile.complement || ''}
                    onChange={(e) => updateProfileField('complement', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Bairro</label>
                  <input
                    type="text"
                    value={profile.neighborhood || ''}
                    onChange={(e) => updateProfileField('neighborhood', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Município</label>
                  <input
                    type="text"
                    value={profile.city || ''}
                    onChange={(e) => updateProfileField('city', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">UF</label>
                  <input
                    type="text"
                    maxLength={2}
                    value={profile.stateUf || ''}
                    onChange={(e) => updateProfileField('stateUf', e.target.value.toUpperCase())}
                    placeholder="SP"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold uppercase"
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'bancario' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Banco</label>
                  <input
                    type="text"
                    value={profile.bankName || ''}
                    onChange={(e) => updateProfileField('bankName', e.target.value)}
                    placeholder="Ex: Banco Bradesco S.A."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Agência</label>
                  <input
                    type="text"
                    value={profile.bankAgency || ''}
                    onChange={(e) => updateProfileField('bankAgency', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Conta</label>
                  <input
                    type="text"
                    value={profile.bankAccount || ''}
                    onChange={(e) => updateProfileField('bankAccount', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tipo de Conta</label>
                  <select
                    value={profile.bankAccountType || ''}
                    onChange={(e) => updateProfileField('bankAccountType', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                  >
                    <option value="">Selecione</option>
                    <option value="Conta Corrente">Conta Corrente</option>
                    <option value="Conta Poupança">Conta Poupança</option>
                    <option value="Conta Salário">Conta Salário</option>
                    <option value="Conta Digital">Conta Digital</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Chave Pix</label>
                  <input
                    type="text"
                    value={profile.pixKey || ''}
                    onChange={(e) => updateProfileField('pixKey', e.target.value)}
                    placeholder="CPF, e-mail, telefone ou aleatória"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'documentos' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Carteira de Trabalho (CTPS)</label>
                  <input
                    type="text"
                    value={profile.ctpsNumber || ''}
                    onChange={(e) => updateProfileField('ctpsNumber', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Série</label>
                  <input
                    type="text"
                    value={profile.ctpsSeries || ''}
                    onChange={(e) => updateProfileField('ctpsSeries', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">UF CTPS</label>
                  <input
                    type="text"
                    maxLength={2}
                    value={profile.ctpsUf || ''}
                    onChange={(e) => updateProfileField('ctpsUf', e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold uppercase"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Emissão CTPS</label>
                  <input
                    type="date"
                    value={profile.ctpsIssueDate || ''}
                    onChange={(e) => updateProfileField('ctpsIssueDate', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Título de Eleitor</label>
                  <input
                    type="text"
                    value={profile.voterTitle || ''}
                    onChange={(e) => updateProfileField('voterTitle', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Zona</label>
                  <input
                    type="text"
                    value={profile.voterZone || ''}
                    onChange={(e) => updateProfileField('voterZone', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Seção</label>
                  <input
                    type="text"
                    value={profile.voterSection || ''}
                    onChange={(e) => updateProfileField('voterSection', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Emissão Título</label>
                  <input
                    type="date"
                    value={profile.voterIssueDate || ''}
                    onChange={(e) => updateProfileField('voterIssueDate', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Reservista</label>
                  <input
                    type="text"
                    value={profile.militaryCertificate || ''}
                    onChange={(e) => updateProfileField('militaryCertificate', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">PIS / PASEP</label>
                  <input
                    type="text"
                    value={profile.pisPasep || ''}
                    onChange={(e) => updateProfileField('pisPasep', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Contribuição Sindical (Ano?)</label>
                  <select
                    value={profile.unionContributionPaid ? 'Sim' : 'Não'}
                    onChange={(e) => updateProfileField('unionContributionPaid', e.target.value === 'Sim')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                  >
                    <option value="Não">Não</option>
                    <option value="Sim">Sim</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Qual Sindicato</label>
                  <input
                    type="text"
                    value={profile.unionName || ''}
                    onChange={(e) => updateProfileField('unionName', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className={`px-6 py-4 border-t border-slate-100 flex items-center justify-between gap-3 bg-slate-50 ${inline ? 'rounded-b-2xl' : 'rounded-b-3xl'}`}>
          <span className="text-[11px] text-slate-500">
            Campos com * são obrigatórios.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving || !!duplicateCpfMember}
              className="px-5 py-2.5 rounded-xl bg-[#439346] hover:bg-[#387F3B] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              {editingMember ? 'Salvar Alterações' : 'Cadastrar Funcionário'}
            </button>
          </div>
        </div>
      </form>
  );

  if (inline) {
    return <div className="w-full animate-in fade-in duration-150">{formElement}</div>;
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      {formElement}
    </div>
  );
};


