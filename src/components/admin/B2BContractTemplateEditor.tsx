import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Eye,
  Edit3,
  Send,
  Mail,
  RotateCcw,
  Building2,
  Check,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  B2B_CONTRACT_VARIABLES,
  DEFAULT_B2B_CONTRACT_TEMPLATE,
  buildStoreContractParams,
  fetchActiveB2BContractTemplate,
  issueStoreB2BContract,
  renderB2BContractTemplate,
  resolveStoreContractEmail,
  saveB2BContractTemplate,
} from '../../lib/contractService';

export const B2BContractTemplateEditor: React.FC = () => {
  const { stores, refreshStores } = useApp();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState<number>(1);
  const [title, setTitle] = useState<string>('Contrato de Licenciamento SaaS e Distribuição de Leads B2B');
  const [bodyTemplate, setBodyTemplate] = useState<string>(DEFAULT_B2B_CONTRACT_TEMPLATE);
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Estado de reenvio em lote para lojas já cadastradas
  const [selectedStoreIds, setSelectedStoreIds] = useState<Record<string, boolean>>({});
  const [storeEmails, setStoreEmails] = useState<Record<string, string>>({});
  const [reissueNotes, setReissueNotes] = useState<string>('');
  const [issuingBatch, setIssuingBatch] = useState(false);
  const [batchFeedback, setBatchFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    const loadTemplate = async () => {
      setLoading(true);
      const res = await fetchActiveB2BContractTemplate();
      if (!active) return;
      if (res.success && res.template) {
        setVersion(res.template.version || 1);
        setTitle(res.template.title || 'Contrato de Licenciamento SaaS e Distribuição de Leads B2B');
        setBodyTemplate(res.template.bodyTemplate || DEFAULT_B2B_CONTRACT_TEMPLATE);
      }
      setLoading(false);
    };
    loadTemplate();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setStoreEmails((prev) => {
      const next = { ...prev };
      for (const s of stores) {
        if (next[s.id] === undefined) {
          next[s.id] = resolveStoreContractEmail(s);
        }
      }
      return next;
    });
  }, [stores]);

  const insertVariable = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      setBodyTemplate((prev) => `${prev}${token}`);
      return;
    }
    const start = el.selectionStart ?? bodyTemplate.length;
    const end = el.selectionEnd ?? bodyTemplate.length;
    const updated = bodyTemplate.slice(0, start) + token + bodyTemplate.slice(end);
    setBodyTemplate(updated);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    const res = await saveB2BContractTemplate(title, bodyTemplate);
    setSaving(false);
    if (res.success) {
      if (res.version) setVersion(res.version);
      setFeedback({
        type: 'success',
        text: res.message || 'Modelo padrão salvo! Todas as novas lojas já utilizarão esta versão.',
      });
    } else {
      setFeedback({
        type: 'error',
        text: res.error || 'Erro ao salvar modelo padrão do contrato B2B.',
      });
    }
  };

  const toggleStoreSelection = (storeId: string) => {
    setSelectedStoreIds((prev) => ({ ...prev, [storeId]: !prev[storeId] }));
  };

  const handleBatchReissue = async () => {
    const targets = stores.filter((s) => selectedStoreIds[s.id]);
    if (targets.length === 0) {
      setBatchFeedback({ type: 'error', text: 'Selecione ao menos uma loja cadastrada para emitir/reenviar o contrato.' });
      return;
    }

    for (const st of targets) {
      const em = (storeEmails[st.id] || '').trim();
      if (!em || !em.includes('@')) {
        setBatchFeedback({
          type: 'error',
          text: `Informe um e-mail válido para a loja "${st.name}" antes de reenviar.`,
        });
        return;
      }
    }

    setIssuingBatch(true);
    setBatchFeedback(null);

    let okCount = 0;
    const errors: string[] = [];

    for (const st of targets) {
      const emailToUse = (storeEmails[st.id] || '').trim().toLowerCase();
      const rendered = renderB2BContractTemplate(
        bodyTemplate,
        buildStoreContractParams(st, { email: emailToUse })
      );
      const res = await issueStoreB2BContract({
        tenantId: st.id,
        storeEmail: emailToUse,
        contractText: rendered,
        requireResign: true,
        notes: reissueNotes.trim() || `Emissão do Modelo Padrão v${version}`,
      });
      if (res.success) {
        okCount += 1;
      } else {
        errors.push(`${st.name}: ${res.error || 'falha'}`);
      }
    }

    await refreshStores();
    setIssuingBatch(false);

    if (errors.length === 0) {
      setSelectedStoreIds({});
      setReissueNotes('');
      setBatchFeedback({
        type: 'success',
        text: `Contrato emitido para ${okCount} loja(s)! Assim que o responsável acessar o painel da loja, o contrato atualizado aparecerá automaticamente para assinatura.`,
      });
    } else {
      setBatchFeedback({
        type: 'error',
        text: `${okCount} emitida(s) com sucesso. Falhas: ${errors.join(' | ')}`,
      });
    }
  };

  const previewSample = renderB2BContractTemplate(bodyTemplate, {
    storeName: stores[0]?.name || 'MARCENARIA EXEMPLO LTDA',
    cnpj: stores[0]?.cnpj || '12.345.678/0001-90',
    responsibleName: stores[0]?.responsibleName || 'João da Silva',
    email: (stores[0] ? storeEmails[stores[0].id] || resolveStoreContractEmail(stores[0]) : '') || 'contato@marcenariaexemplo.com.br',
    phone: stores[0]?.phone || '(11) 99999-0000',
    city: stores[0]?.city || 'São Paulo',
    state: stores[0]?.state || 'SP',
    plan: stores[0]?.plan || 'Pro',
    monthlyPrice: Number(stores[0]?.monthlyRevenue || 219.9),
    leadPrice: 50,
    billingDueDay: stores[0]?.billingDueDay || 10,
    hasRetentionClause: !!stores[0]?.hasRetentionClause,
    retentionMonths: stores[0]?.retentionMonths || 6,
    extraUserPrice: 39.9,
  });

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center text-slate-500 text-xs font-bold gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Carregando modelo padrão do Contrato B2B...</span>
      </div>
    );
  }

  return (
    <div className="space-y-8 text-left">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-bold text-slate-900">Modelo Padrão do Contrato B2B</h3>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-black">
              Versão {version} Ativa
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1 font-medium">
            Edite as cláusulas jurídicas que serão apresentadas para assinatura das novas lojas parceiras e reenvie para lojas já cadastradas sempre que houver atualização.
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('edit')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              viewMode === 'edit' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>Editar Modelo</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('preview')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              viewMode === 'preview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Prévia Preenchida</span>
          </button>
        </div>
      </div>

      {/* Formulário do Modelo Padrão */}
      <form onSubmit={handleSaveTemplate} className="space-y-4 p-5 rounded-2xl bg-slate-50 border border-slate-200">
        <div>
          <label className="block text-xs font-bold text-slate-700 uppercase mb-1.5">
            Título do Instrumento Contratual
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-600/20 focus:border-brand-600"
          />
        </div>

        {viewMode === 'edit' ? (
          <>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold text-slate-700 uppercase">
                  Variáveis Automáticas (clique para inserir no texto)
                </label>
                <button
                  type="button"
                  onClick={() => setBodyTemplate(DEFAULT_B2B_CONTRACT_TEMPLATE)}
                  className="text-[11px] font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Restaurar texto base</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {B2B_CONTRACT_VARIABLES.map((v) => (
                  <button
                    key={v.token}
                    type="button"
                    onClick={() => insertVariable(v.token)}
                    title={`Inserir ${v.label}`}
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-emerald-400 hover:bg-emerald-50 text-[11px] font-mono font-bold text-slate-700 hover:text-emerald-800 transition-colors cursor-pointer"
                  >
                    {v.token}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1.5">
                Texto do Contrato B2B *
              </label>
              <textarea
                ref={textareaRef}
                rows={16}
                required
                value={bodyTemplate}
                onChange={(e) => setBodyTemplate(e.target.value)}
                className="w-full p-4 rounded-xl border border-slate-300 bg-white text-xs font-mono leading-relaxed text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-600/20 focus:border-brand-600"
              />
            </div>
          </>
        ) : (
          <div className="space-y-2">
            <span className="text-xs font-bold text-slate-700 uppercase block">
              Prévia com dados preenchidos (exemplo)
            </span>
            <div className="p-5 rounded-xl bg-white border border-slate-200 text-xs font-mono leading-relaxed text-slate-800 whitespace-pre-line max-h-96 overflow-y-auto">
              {previewSample}
            </div>
          </div>
        )}

        {feedback && (
          <div
            className={`p-3.5 rounded-xl text-xs font-bold flex items-center gap-2 border ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="flex items-center justify-between pt-2">
          <span className="text-[11px] text-slate-500 font-medium">
            Ao salvar, uma nova versão do modelo padrão é criada e aplicada automaticamente às novas lojas.
          </span>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-2 transition-all cursor-pointer disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{saving ? 'Salvando...' : 'Salvar Modelo Padrão'}</span>
          </button>
        </div>
      </form>

      {/* Reenvio para lojas já cadastradas */}
      <div className="p-5 rounded-2xl bg-white border border-slate-200 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Send className="w-4 h-4 text-emerald-600" />
              <span>Reenviar / Aplicar Contrato para Lojas Já Cadastradas</span>
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Confirme o e-mail oficial de cada loja e selecione quais devem receber este contrato para assinatura no painel. Contratos assinados anteriormente ficam preservados no histórico.
            </p>
          </div>
          {stores.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const allSelected = stores.every((s) => selectedStoreIds[s.id]);
                const next: Record<string, boolean> = {};
                if (!allSelected) {
                  stores.forEach((s) => {
                    next[s.id] = true;
                  });
                }
                setSelectedStoreIds(next);
              }}
              className="text-xs font-bold text-emerald-700 hover:underline shrink-0 cursor-pointer"
            >
              {stores.every((s) => selectedStoreIds[s.id]) ? 'Desmarcar todas' : 'Selecionar todas'}
            </button>
          )}
        </div>

        {stores.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400 font-medium">
            Nenhuma loja cadastrada ainda.
          </div>
        ) : (
          <div className="space-y-2.5">
            {stores.map((store) => {
              const checked = !!selectedStoreIds[store.id];
              return (
                <div
                  key={store.id}
                  className={`p-3.5 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    checked ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <label className="flex items-start gap-3 cursor-pointer flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleStoreSelection(store.id)}
                      className="w-4 h-4 mt-0.5 rounded text-emerald-600 border-slate-300 focus:ring-emerald-500"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-black text-slate-900 truncate flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          {store.name}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                            store.contractSignedAt
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {store.contractSignedAt
                            ? `v${store.contractVersion || 1} Assinado`
                            : `v${store.contractVersion || 1} Pendente`}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {store.city}/{store.state} • Plano {store.plan}
                      </div>
                    </div>
                  </label>

                  <div className="sm:w-72 shrink-0">
                    <div className="relative">
                      <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="email"
                        value={storeEmails[store.id] ?? ''}
                        onChange={(e) =>
                          setStoreEmails((prev) => ({ ...prev, [store.id]: e.target.value }))
                        }
                        placeholder="E-mail da loja no contrato"
                        className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end pt-2">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
              Motivo / Observação da Emissão (opcional)
            </label>
            <input
              type="text"
              value={reissueNotes}
              onChange={(e) => setReissueNotes(e.target.value)}
              placeholder="Ex.: Atualização de cláusulas comerciais e inclusão de e-mail oficial"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
            />
          </div>

          <button
            type="button"
            onClick={handleBatchReissue}
            disabled={issuingBatch || stores.filter((s) => selectedStoreIds[s.id]).length === 0}
            className="w-full px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
          >
            {issuingBatch ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>
              {issuingBatch ? 'Emitindo...' : 'Emitir para Selecionadas'}
            </span>
          </button>
        </div>

        {batchFeedback && (
          <div
            className={`p-3.5 rounded-xl text-xs font-bold flex items-center gap-2 border ${
              batchFeedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {batchFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{batchFeedback.text}</span>
          </div>
        )}
      </div>
    </div>
  );
};

