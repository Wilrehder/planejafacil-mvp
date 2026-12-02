import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  Landmark,
  Loader2,
  MapPin,
  Search,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import { EmployeeProfile, StoreUserRole } from '../../types';
import { STORE_ROLES, STORE_ROLE_META } from '../../lib/permissions';
import { AvailableUser } from '../../lib/authService';
import { lookupCep } from '../../lib/cepService';

export interface MemberDraft {
  id: string;
  mode: 'new' | 'existing';
  existingUserId: string;
  name: string;
  cpf: string;
  email: string;
  role: StoreUserRole;
  tempPassword: string;
  monthlyGoal: string;
  commissionPct: string;
  profile: EmployeeProfile;
}

export function createEmptyMemberDraft(role: StoreUserRole = 'store_operator'): MemberDraft {
  return {
    id: `member-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    mode: 'new',
    existingUserId: '',
    name: '',
    cpf: '',
    email: '',
    role,
    tempPassword: 'PlanejaFacil2026!',
    monthlyGoal: role === 'store_operator' || role === 'store_manager' || role === 'store_owner' ? '150000' : '0',
    commissionPct: role === 'store_operator' || role === 'store_manager' || role === 'store_owner' ? '5' : '0',
    profile: {
      contractType: 'CLT',
      nationality: 'Brasileira',
      fatherNationality: 'Brasileira',
      motherNationality: 'Brasileira',
      childrenUnder14: 0,
      hasCin: false,
      isSmoker: false,
      hasDisability: false,
      unionContributionPaid: false,
    },
  };
}

function maskCpf(val: string): string {
  const d = val.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

interface StoreOnboardingMemberCardProps {
  index: number;
  member: MemberDraft;
  availableUsers: AvailableUser[];
  isPrimaryOwner: boolean;
  onChange: (updated: MemberDraft) => void;
  onRemove?: () => void;
}

export const StoreOnboardingMemberCard: React.FC<StoreOnboardingMemberCardProps> = ({
  index,
  member,
  availableUsers,
  isPrimaryOwner,
  onChange,
  onRemove,
}) => {
  const [showFullFicha, setShowFullFicha] = useState(false);
  const [fichaSection, setFichaSection] = useState<'pessoal' | 'filiacao' | 'endereco' | 'banco' | 'docs'>('pessoal');
  const [cepLoading, setCepLoading] = useState(false);

  const roleMeta = STORE_ROLE_META[member.role] || STORE_ROLE_META.store_operator;
  const isCommercialRole = ['store_owner', 'store_manager', 'store_operator'].includes(member.role);

  const updateProfile = <K extends keyof EmployeeProfile>(key: K, value: EmployeeProfile[K]) => {
    onChange({
      ...member,
      profile: {
        ...member.profile,
        [key]: value,
      },
    });
  };

  const handleCepSearch = async () => {
    const clean = (member.profile.cep || '').replace(/\D/g, '');
    if (clean.length !== 8) return;
    setCepLoading(true);
    try {
      const res = await lookupCep(clean);
      if (res.success) {
        onChange({
          ...member,
          profile: {
            ...member.profile,
            cep: res.cep,
            street: res.street || member.profile.street,
            neighborhood: res.neighborhood || member.profile.neighborhood,
            city: res.city || member.profile.city,
            stateUf: res.state || member.profile.stateUf,
          },
        });
      }
    } finally {
      setCepLoading(false);
    }
  };

  return (
    <div
      className={`p-5 rounded-2xl border-2 space-y-4 text-left ${
        isPrimaryOwner
          ? 'border-purple-200 bg-purple-50/30'
          : 'border-slate-200 bg-white shadow-2xs'
      }`}
    >
      {/* Header do Card */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/80 pb-3">
        <div className="flex items-center gap-2.5">
          <span
            className={`w-6 h-6 rounded-full text-white font-black text-xs flex items-center justify-center shrink-0 ${
              isPrimaryOwner ? 'bg-purple-600' : 'bg-slate-800'
            }`}
          >
            {index + 1}
          </span>
          <div>
            <h4 className="text-xs font-black uppercase text-slate-900">
              {isPrimaryOwner
                ? `Responsável Principal da Loja * (${roleMeta.shortLabel})`
                : `Colaborador ${index + 1} — ${roleMeta.label}`}
            </h4>
            <span className="text-[10px] text-slate-500 font-semibold block">
              {roleMeta.description}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => onChange({ ...member, mode: 'new', existingUserId: '' })}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                member.mode === 'new'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              + Novo Usuário
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...member, mode: 'existing' })}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                member.mode === 'existing'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              🔍 Vincular Existente
            </button>
          </div>

          {!isPrimaryOwner && onRemove && (
            <button
              type="button"
              onClick={onRemove}
              title="Remover colaborador"
              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 border border-rose-200 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Seleção Livre do Perfil de Acesso (7 perfis) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
            Perfil / Cargo de Acesso *
          </label>
          <select
            value={member.role}
            onChange={(e) => onChange({ ...member, role: e.target.value as StoreUserRole })}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
          >
            {STORE_ROLES.map((r) => (
              <option key={r} value={r}>
                {STORE_ROLE_META[r].label} ({STORE_ROLE_META[r].group})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
            Tipo de Vínculo / Contrato
          </label>
          <select
            value={member.profile.contractType || 'CLT'}
            onChange={(e) => updateProfile('contractType', e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 bg-white"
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

      {member.mode === 'existing' ? (
        <div className="space-y-2">
          <label className="block text-[11px] font-bold text-slate-700 uppercase">
            Selecione o Usuário Cadastrado no Banco de Dados *
          </label>
          <select
            value={member.existingUserId}
            onChange={(e) => {
              const selectedId = e.target.value;
              const found = availableUsers.find((u) => u.id === selectedId);
              if (found) {
                onChange({
                  ...member,
                  existingUserId: found.id,
                  email: found.email,
                  name: found.fullName,
                });
              } else {
                onChange({
                  ...member,
                  existingUserId: '',
                  email: '',
                  name: '',
                });
              }
            }}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
          >
            <option value="">-- Selecione um usuário cadastrado --</option>
            {availableUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName} ({u.email}) — {u.role === 'platform_admin' ? '🛡️ Dono do SaaS' : (STORE_ROLE_META[u.role as StoreUserRole]?.label || u.role)}
              </option>
            ))}
          </select>

          {member.existingUserId && (
            <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-900 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Usuário vinculado! A senha atual de <strong>{member.email}</strong> permanecerá a mesma.
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {/* Dados Principais */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">Nome Completo *</label>
              <input
                type="text"
                value={member.name}
                onChange={(e) => onChange({ ...member, name: e.target.value })}
                placeholder="Nome completo"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">CPF (Login por CPF)</label>
              <input
                type="text"
                value={member.cpf}
                onChange={(e) => onChange({ ...member, cpf: maskCpf(e.target.value) })}
                placeholder="000.000.000-00"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                E-mail de Login {isPrimaryOwner ? '*' : '(ou CPF)'}
              </label>
              <input
                type="email"
                value={member.email}
                onChange={(e) => onChange({ ...member, email: e.target.value })}
                placeholder="colaborador@loja.com"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">Celular / WhatsApp</label>
              <input
                type="text"
                value={member.profile.mobilePhone || ''}
                onChange={(e) => updateProfile('mobilePhone', e.target.value)}
                placeholder="(11) 99999-0000"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">Data de Nascimento</label>
              <input
                type="date"
                value={member.profile.birthDate || ''}
                onChange={(e) => updateProfile('birthDate', e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">Senha Inicial Provisória *</label>
              <input
                type="text"
                value={member.tempPassword}
                onChange={(e) => onChange({ ...member, tempPassword: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold font-mono bg-white"
              />
            </div>
          </div>

          {isCommercialRole && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-emerald-50/60 border border-emerald-200">
              <div>
                <label className="block text-[10px] font-bold text-emerald-900 uppercase mb-1">Meta Mensal (R$)</label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={member.monthlyGoal}
                  onChange={(e) => onChange({ ...member, monthlyGoal: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-bold bg-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-emerald-900 uppercase mb-1">Comissão Fixa (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={member.commissionPct}
                  onChange={(e) => onChange({ ...member, commissionPct: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-bold bg-white"
                />
              </div>
            </div>
          )}

          {/* Expansor para Ficha Cadastral Completa */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowFullFicha((prev) => !prev)}
              className="w-full py-2 px-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center justify-between cursor-pointer"
            >
              <span>
                {showFullFicha
                  ? 'Ocultar Ficha Cadastral Completa (RH)'
                  : '+ Preencher Ficha Cadastral Completa (Dados Pessoais, Filiação, Endereço, Banco & Documentos)'}
              </span>
              {showFullFicha ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showFullFicha && (
              <div className="mt-3 p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-4 text-xs">
                {/* Sub-abas da Ficha Completa */}
                <div className="flex items-center gap-1.5 flex-wrap border-b border-slate-200 pb-2">
                  {[
                    { id: 'pessoal', label: 'Dados Pessoais', icon: User },
                    { id: 'filiacao', label: 'Filiação & Contatos', icon: Users },
                    { id: 'endereco', label: 'Endereço (CEP)', icon: MapPin },
                    { id: 'banco', label: 'Dados Bancários / Pix', icon: Landmark },
                    { id: 'docs', label: 'Documentos Trabalhistas', icon: FileText },
                  ].map((s) => {
                    const Icon = s.icon;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setFichaSection(s.id as any)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                          fichaSection === s.id
                            ? 'bg-slate-900 text-white'
                            : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
                        }`}
                      >
                        <Icon className="w-3 h-3" /> {s.label}
                      </button>
                    );
                  })}
                </div>

                {fichaSection === 'pessoal' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Nº Registro / Livro</label>
                        <input
                          type="text"
                          value={member.profile.registrationNumber || ''}
                          onChange={(e) => updateProfile('registrationNumber', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Data Admissão</label>
                        <input
                          type="date"
                          value={member.profile.admissionDate || ''}
                          onChange={(e) => updateProfile('admissionDate', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Nacionalidade</label>
                        <input
                          type="text"
                          value={member.profile.nationality || ''}
                          onChange={(e) => updateProfile('nationality', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Local Nascimento</label>
                        <input
                          type="text"
                          value={member.profile.birthPlace || ''}
                          onChange={(e) => updateProfile('birthPlace', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">RG</label>
                        <input
                          type="text"
                          value={member.profile.rg || ''}
                          onChange={(e) => updateProfile('rg', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Órg. Exped.</label>
                        <input
                          type="text"
                          value={member.profile.rgIssuer || ''}
                          onChange={(e) => updateProfile('rgIssuer', e.target.value)}
                          placeholder="SSP"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Emissão RG</label>
                        <input
                          type="date"
                          value={member.profile.rgIssueDate || ''}
                          onChange={(e) => updateProfile('rgIssueDate', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">CNH</label>
                        <input
                          type="text"
                          value={member.profile.cnhNumber || ''}
                          onChange={(e) => updateProfile('cnhNumber', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 mb-1">Cat.</label>
                          <input
                            type="text"
                            value={member.profile.cnhCategory || ''}
                            onChange={(e) => updateProfile('cnhCategory', e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 mb-1">Val. CNH</label>
                          <input
                            type="date"
                            value={member.profile.cnhExpiryDate || ''}
                            onChange={(e) => updateProfile('cnhExpiryDate', e.target.value)}
                            className="w-full px-1 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-[10px]"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Sexo</label>
                        <select
                          value={member.profile.gender || ''}
                          onChange={(e) => updateProfile('gender', e.target.value)}
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        >
                          <option value="">Selecione</option>
                          <option value="Feminino">Feminino</option>
                          <option value="Masculino">Masculino</option>
                          <option value="Outro">Outro</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Raça / Cor</label>
                        <select
                          value={member.profile.raceColor || ''}
                          onChange={(e) => updateProfile('raceColor', e.target.value)}
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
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
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Estado Civil</label>
                        <select
                          value={member.profile.maritalStatus || ''}
                          onChange={(e) => updateProfile('maritalStatus', e.target.value)}
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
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
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Cônjuge</label>
                        <input
                          type="text"
                          value={member.profile.spouseName || ''}
                          onChange={(e) => updateProfile('spouseName', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Filhos &lt; 14</label>
                        <input
                          type="number"
                          min={0}
                          value={member.profile.childrenUnder14 ?? 0}
                          onChange={(e) => updateProfile('childrenUnder14', Number(e.target.value) || 0)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end">
                      <label className="inline-flex items-center gap-1.5 font-bold text-slate-700 pb-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!member.profile.hasCin}
                          onChange={(e) => updateProfile('hasCin', e.target.checked)}
                        />
                        CIN
                      </label>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Fumante</label>
                        <select
                          value={member.profile.isSmoker ? 'Sim' : 'Não'}
                          onChange={(e) => updateProfile('isSmoker', e.target.value === 'Sim')}
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        >
                          <option value="Não">Não</option>
                          <option value="Sim">Sim</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">PCD?</label>
                        <select
                          value={member.profile.hasDisability ? 'Sim' : 'Não'}
                          onChange={(e) => updateProfile('hasDisability', e.target.value === 'Sim')}
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        >
                          <option value="Não">Não</option>
                          <option value="Sim">Sim</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Grau Instrução</label>
                        <input
                          type="text"
                          value={member.profile.educationLevel || ''}
                          onChange={(e) => updateProfile('educationLevel', e.target.value)}
                          placeholder="Ex: Superior Completo"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Formação</label>
                        <input
                          type="text"
                          value={member.profile.academicMajor || ''}
                          onChange={(e) => updateProfile('academicMajor', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {fichaSection === 'filiacao' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Nome do Pai</label>
                      <input
                        type="text"
                        value={member.profile.fatherName || ''}
                        onChange={(e) => updateProfile('fatherName', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Nacionalidade do Pai</label>
                      <input
                        type="text"
                        value={member.profile.fatherNationality || ''}
                        onChange={(e) => updateProfile('fatherNationality', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Nome da Mãe</label>
                      <input
                        type="text"
                        value={member.profile.motherName || ''}
                        onChange={(e) => updateProfile('motherName', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Nacionalidade da Mãe</label>
                      <input
                        type="text"
                        value={member.profile.motherNationality || ''}
                        onChange={(e) => updateProfile('motherNationality', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">E-mail Pessoal</label>
                      <input
                        type="email"
                        value={member.profile.personalEmail || ''}
                        onChange={(e) => updateProfile('personalEmail', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Telefone Fixo</label>
                      <input
                        type="text"
                        value={member.profile.phone || ''}
                        onChange={(e) => updateProfile('phone', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Recado (Telefone)</label>
                      <input
                        type="text"
                        value={member.profile.emergencyPhone || ''}
                        onChange={(e) => updateProfile('emergencyPhone', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Contato de Recado</label>
                      <input
                        type="text"
                        value={member.profile.emergencyContactName || ''}
                        onChange={(e) => updateProfile('emergencyContactName', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                  </div>
                )}

                {fichaSection === 'endereco' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">CEP</label>
                        <div className="flex gap-1">
                          <input
                            type="text"
                            value={member.profile.cep || ''}
                            onChange={(e) => updateProfile('cep', e.target.value)}
                            placeholder="00000-000"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                          />
                          <button
                            type="button"
                            onClick={handleCepSearch}
                            disabled={cepLoading}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white cursor-pointer"
                          >
                            {cepLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Logradouro</label>
                        <input
                          type="text"
                          value={member.profile.street || ''}
                          onChange={(e) => updateProfile('street', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Número</label>
                        <input
                          type="text"
                          value={member.profile.streetNumber || ''}
                          onChange={(e) => updateProfile('streetNumber', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Complemento</label>
                        <input
                          type="text"
                          value={member.profile.complement || ''}
                          onChange={(e) => updateProfile('complement', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Bairro</label>
                        <input
                          type="text"
                          value={member.profile.neighborhood || ''}
                          onChange={(e) => updateProfile('neighborhood', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Município</label>
                        <input
                          type="text"
                          value={member.profile.city || ''}
                          onChange={(e) => updateProfile('city', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">UF</label>
                        <input
                          type="text"
                          maxLength={2}
                          value={member.profile.stateUf || ''}
                          onChange={(e) => updateProfile('stateUf', e.target.value.toUpperCase())}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold uppercase"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {fichaSection === 'banco' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Banco</label>
                      <input
                        type="text"
                        value={member.profile.bankName || ''}
                        onChange={(e) => updateProfile('bankName', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Agência</label>
                      <input
                        type="text"
                        value={member.profile.bankAgency || ''}
                        onChange={(e) => updateProfile('bankAgency', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Conta</label>
                      <input
                        type="text"
                        value={member.profile.bankAccount || ''}
                        onChange={(e) => updateProfile('bankAccount', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Tipo Conta</label>
                      <select
                        value={member.profile.bankAccountType || ''}
                        onChange={(e) => updateProfile('bankAccountType', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      >
                        <option value="">Selecione</option>
                        <option value="Conta Corrente">Conta Corrente</option>
                        <option value="Conta Poupança">Conta Poupança</option>
                        <option value="Conta Salário">Conta Salário</option>
                        <option value="Conta Digital">Conta Digital</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Chave Pix</label>
                      <input
                        type="text"
                        value={member.profile.pixKey || ''}
                        onChange={(e) => updateProfile('pixKey', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                  </div>
                )}

                {fichaSection === 'docs' && (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">CTPS</label>
                      <input
                        type="text"
                        value={member.profile.ctpsNumber || ''}
                        onChange={(e) => updateProfile('ctpsNumber', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Série</label>
                      <input
                        type="text"
                        value={member.profile.ctpsSeries || ''}
                        onChange={(e) => updateProfile('ctpsSeries', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">UF CTPS</label>
                      <input
                        type="text"
                        maxLength={2}
                        value={member.profile.ctpsUf || ''}
                        onChange={(e) => updateProfile('ctpsUf', e.target.value.toUpperCase())}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">PIS / PASEP</label>
                      <input
                        type="text"
                        value={member.profile.pisPasep || ''}
                        onChange={(e) => updateProfile('pisPasep', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Título Eleitor</label>
                      <input
                        type="text"
                        value={member.profile.voterTitle || ''}
                        onChange={(e) => updateProfile('voterTitle', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Zona / Seção</label>
                      <div className="grid grid-cols-2 gap-1">
                        <input
                          type="text"
                          placeholder="Zona"
                          value={member.profile.voterZone || ''}
                          onChange={(e) => updateProfile('voterZone', e.target.value)}
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                        <input
                          type="text"
                          placeholder="Seção"
                          value={member.profile.voterSection || ''}
                          onChange={(e) => updateProfile('voterSection', e.target.value)}
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Reservista</label>
                      <input
                        type="text"
                        value={member.profile.militaryCertificate || ''}
                        onChange={(e) => updateProfile('militaryCertificate', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">Sindicato</label>
                      <input
                        type="text"
                        value={member.profile.unionName || ''}
                        onChange={(e) => updateProfile('unionName', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

