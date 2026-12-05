import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  X,
  CheckCircle2,
  Clock,
  Printer,
  ShieldCheck,
  Award,
  Edit3,
  Mail,
  Send,
  Loader2,
  AlertCircle,
  RefreshCw,
  History,
} from 'lucide-react';
import { Store, StoreB2BContractRecord } from '../../types';
import {
  buildStoreContractParams,
  fetchActiveB2BContractTemplate,
  fetchStoreB2BContractHistory,
  generateB2BContractText,
  issueStoreB2BContract,
  renderB2BContractTemplate,
  resolveStoreContractEmail,
} from '../../lib/contractService';

interface StoreContractModalProps {
  isOpen: boolean;
  onClose: () => void;
  store: Store | null;
  onSignNow?: () => void;
  canSign?: boolean;
  isAdminMode?: boolean;
  onContractUpdated?: () => Promise<void> | void;
}

export const StoreContractModal: React.FC<StoreContractModalProps> = ({
  isOpen,
  onClose,
  store,
  onSignNow,
  canSign = false,
  isAdminMode = false,
  onContractUpdated,
}) => {
  const printRef = useRef<HTMLDivElement>(null);

  const [activeTemplateText, setActiveTemplateText] = useState<string | null>(null);
  const [history, setHistory] = useState<StoreB2BContractRecord[]>([]);
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Modo edição / reenvio (Admin)
  const [isEditing, setIsEditing] = useState(false);
  const [editEmail, setEditEmail] = useState('');
  const [editText, setEditText] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [requireResign, setRequireResign] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingTemplate, setIsLoadingTemplate] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!isOpen || !store?.id) return;
    let active = true;

    setIsEditing(false);
    setSaveFeedback(null);
    setSelectedHistoryId(null);

    const loadData = async () => {
      setLoadingHistory(true);
      const [tplRes, histRes] = await Promise.all([
        fetchActiveB2BContractTemplate(),
        fetchStoreB2BContractHistory(store.id),
      ]);
      if (!active) return;
      if (tplRes.success && tplRes.template?.bodyTemplate) {
        setActiveTemplateText(tplRes.template.bodyTemplate);
      }
      if (histRes.success) {
        setHistory(histRes.contracts);
      }
      setLoadingHistory(false);
    };

    loadData();
    return () => {
      active = false;
    };
  }, [isOpen, store?.id, store?.contractVersion, store?.contractSignedAt]);

  if (!isOpen || !store) return null;

  const selectedRecord = selectedHistoryId
    ? history.find((h) => h.id === selectedHistoryId) || null
    : null;

  const isViewingHistorical = !!selectedRecord;
  const effectiveEmail = selectedRecord
    ? selectedRecord.storeEmail || resolveStoreContractEmail(store)
    : resolveStoreContractEmail(store);

  const isSigned = selectedRecord
    ? selectedRecord.status === 'assinado'
    : !!store.contractSignedAt && !store.contractReissueRequired;

  const displayedVersion = selectedRecord
    ? selectedRecord.version
    : store.contractVersion || 1;

  const defaultGeneratedBody = generateB2BContractText(
    buildStoreContractParams(store, { email: effectiveEmail }),
    activeTemplateText
  );

  const contractBody = selectedRecord
    ? selectedRecord.contractText
    : store.contractTermsText || defaultGeneratedBody;

  const signedAtRaw = selectedRecord ? selectedRecord.signedAt : store.contractSignedAt;
  const signedByName = selectedRecord
    ? selectedRecord.signedByName
    : store.contractSignedByName;
  const signedByCpf = selectedRecord
    ? selectedRecord.signedByCpf
    : store.contractSignedByCpf;
  const signatureIp = selectedRecord
    ? selectedRecord.signatureIp
    : store.contractSignatureIp;

  const formattedSignedDate = signedAtRaw
    ? new Date(signedAtRaw).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const handleOpenEditor = () => {
    const currentEmail = resolveStoreContractEmail(store);
    setEditEmail(currentEmail);
    setEditText(
      store.contractTermsText ||
        generateB2BContractText(
          buildStoreContractParams(store, { email: currentEmail }),
          activeTemplateText
        )
    );
    setEditNotes('');
    setRequireResign(true);
    setSaveFeedback(null);
    setSelectedHistoryId(null);
    setIsEditing(true);
  };

  const handleLoadLatestTemplate = async () => {
    setIsLoadingTemplate(true);
    const tplRes = await fetchActiveB2BContractTemplate();
    const tpl = tplRes.success && tplRes.template?.bodyTemplate ? tplRes.template.bodyTemplate : activeTemplateText;
    if (tpl) setActiveTemplateText(tpl);
    const rendered = renderB2BContractTemplate(
      tpl || '',
      buildStoreContractParams(store, { email: editEmail.trim() || resolveStoreContractEmail(store) })
    );
    setEditText(rendered);
    setIsLoadingTemplate(false);
  };

  const handleSaveAndIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = editEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setSaveFeedback({ type: 'error', text: 'Informe um e-mail válido da loja para constar no contrato.' });
      return;
    }
    if (editText.trim().length < 50) {
      setSaveFeedback({ type: 'error', text: 'O texto do contrato está muito curto.' });
      return;
    }

    setIsSaving(true);
    setSaveFeedback(null);

    // Se o texto ainda contiver o placeholder {{EMAIL_LOJA}}, substitui pelo e-mail informado
    const finalContractText = editText.includes('{{EMAIL_LOJA}}')
      ? editText.split('{{EMAIL_LOJA}}').join(cleanEmail)
      : editText;

    const res = await issueStoreB2BContract({
      tenantId: store.id,
      storeEmail: cleanEmail,
      contractText: finalContractText,
      requireResign,
      notes: editNotes.trim() || undefined,
    });

    setIsSaving(false);

    if (res.success) {
      setSaveFeedback({
        type: 'success',
        text: res.message || 'Contrato emitido com sucesso!',
      });
      setIsEditing(false);
      if (onContractUpdated) {
        await onContractUpdated();
      }
      const histRes = await fetchStoreB2BContractHistory(store.id);
      if (histRes.success) {
        setHistory(histRes.contracts);
      }
    } else {
      setSaveFeedback({
        type: 'error',
        text: res.error || 'Erro ao emitir contrato da loja.',
      });
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto print:p-0 print:bg-white">
      <div className="relative w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-slate-200 p-6 sm:p-8 space-y-5 my-6 text-left max-h-[92vh] overflow-y-auto print:max-w-none print:max-h-none print:shadow-none print:border-none print:p-4">
        {/* Close Button (Hidden in Print) */}
        <button
          onClick={onClose}
          className="absolute top-6 right-6 p-2 rounded-full text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer print:hidden"
        >
          <X className="w-6 h-6" />
        </button>

        {/* Modal Top Actions (Hidden in Print) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4 pr-10 print:hidden">
          <div>
            <div className="flex items-center space-x-2 text-xs font-black text-emerald-700 uppercase tracking-wider mb-1">
              <FileText className="w-4 h-4" />
              <span>Instrumento Jurídico B2B • Versão {displayedVersion}</span>
            </div>
            <h3 className="text-2xl font-black text-slate-900 tracking-tight">
              Contrato de Adesão — {store.name}
            </h3>
            <p className="text-xs text-slate-500 font-medium flex items-center gap-1.5 mt-0.5">
              <Mail className="w-3.5 h-3.5 text-slate-400" />
              <span>E-mail no contrato: <strong className="text-slate-700">{effectiveEmail || 'Não informado'}</strong></span>
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {isAdminMode && !isEditing && (
              <button
                onClick={handleOpenEditor}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Edit3 className="w-4 h-4" />
                <span>Editar / Reenviar Contrato</span>
              </button>
            )}
            {!isEditing && (
              <button
                onClick={handlePrint}
                className="px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir / PDF</span>
              </button>
            )}
            {canSign && !isSigned && !isViewingHistorical && onSignNow && !isEditing && (
              <button
                onClick={onSignNow}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-sm transition-all"
              >
                <Award className="w-4 h-4" />
                <span>Assinar Digitalmente Agora</span>
              </button>
            )}
          </div>
        </div>

        {/* Feedback banner */}
        {saveFeedback && (
          <div
            className={`p-3.5 rounded-xl text-xs font-bold flex items-center gap-2 border print:hidden ${
              saveFeedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {saveFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{saveFeedback.text}</span>
          </div>
        )}

        {/* MODO EDIÇÃO / REENVIO (ADMIN) */}
        {isAdminMode && isEditing ? (
          <form onSubmit={handleSaveAndIssue} className="space-y-4 p-5 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h4 className="text-sm font-black text-slate-900">
                  Editar e Emitir Contrato B2B — {store.name}
                </h4>
                <p className="text-[11px] text-slate-500">
                  Ajuste o e-mail oficial da loja e as cláusulas. Ao emitir com nova assinatura, o contrato aparecerá automaticamente no painel da loja.
                </p>
              </div>
              <button
                type="button"
                onClick={handleLoadLatestTemplate}
                disabled={isLoadingTemplate}
                className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingTemplate ? 'animate-spin' : ''}`} />
                <span>Carregar Modelo Padrão</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  E-mail Oficial da Loja no Contrato *
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="email"
                    required
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    placeholder="contato@nomedaloja.com.br"
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Motivo / Observação (opcional)
                </label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Ex.: Inclusão do e-mail oficial e atualização de cláusula"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Texto Completo do Contrato da Loja *
              </label>
              <textarea
                rows={14}
                required
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                className="w-full p-4 rounded-xl border border-slate-300 bg-white text-xs font-mono leading-relaxed text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/70 border border-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={requireResign}
                onChange={(e) => setRequireResign(e.target.checked)}
                className="w-4 h-4 mt-0.5 rounded text-emerald-600 border-slate-300 focus:ring-emerald-500"
              />
              <div className="text-xs">
                <span className="font-black text-amber-950 block">
                  Solicitar assinatura do lojista dentro do painel
                </span>
                <span className="text-[11px] text-amber-900/80">
                  {store.contractSignedAt
                    ? 'A assinatura anterior ficará arquivada no histórico. Na próxima entrada do dono/gerente da loja, este novo contrato será apresentado para assinatura digital.'
                    : 'Na próxima entrada do dono/gerente da loja, este contrato atualizado será exibido automaticamente para assinatura digital.'}
                </span>
              </div>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{isSaving ? 'Emitindo...' : 'Salvar e Emitir Contrato'}</span>
              </button>
            </div>
          </form>
        ) : (
          <>
            {/* Audit Status Stamp Banner */}
            <div
              className={`p-4 rounded-2xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs ${
                isSigned
                  ? 'bg-emerald-50/80 border-emerald-300 text-emerald-950'
                  : 'bg-amber-50/80 border-amber-300 text-amber-950'
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    isSigned ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'
                  }`}
                >
                  {isSigned ? <ShieldCheck className="w-6 h-6" /> : <Clock className="w-6 h-6" />}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-sm uppercase">
                      {isSigned ? 'Contrato Assinado Digitalmente' : 'Aguardando Assinatura Digital do Responsável'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                        isSigned ? 'bg-emerald-200 text-emerald-900' : 'bg-amber-200 text-amber-900'
                      }`}
                    >
                      {isSigned ? `v${displayedVersion} Válido` : `v${displayedVersion} Pendente`}
                    </span>
                  </div>
                  <p className="text-[11px] opacity-80 mt-0.5">
                    {isSigned
                      ? `Assinado por ${signedByName || store.responsibleName || 'Responsável'} em ${formattedSignedDate} • IP: ${signatureIp || 'Registrado'}`
                      : 'Apresentado automaticamente para leitura e assinatura eletrônica no acesso do responsável pela loja.'}
                  </p>
                </div>
              </div>

              <div className="text-right shrink-0">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">Permanência Mínima</span>
                <span className="text-xs font-black">
                  {store.hasRetentionClause
                    ? `Sim (${store.retentionMonths || 6} Meses de Fidelidade)`
                    : 'Não (Sem Fidelidade / Cancelamento Livre)'}
                </span>
              </div>
            </div>

            {/* Seletor de Histórico de Versões (quando houver mais de 1 versão ou registros históricos) */}
            {!loadingHistory && history.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap text-xs print:hidden">
                <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                  <History className="w-3.5 h-3.5" />
                  <span>Versões:</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedHistoryId(null)}
                  className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border transition-colors cursor-pointer ${
                    !selectedHistoryId
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Atual (v{store.contractVersion || 1})
                </button>
                {history.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedHistoryId(item.id)}
                    className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border transition-colors cursor-pointer ${
                      selectedHistoryId === item.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    v{item.version} • {item.status === 'assinado' ? 'Assinado' : item.status === 'pendente' ? 'Pendente' : 'Substituído'}
                  </button>
                ))}
              </div>
            )}

            {/* Printable Contract Body */}
            <div
              ref={printRef}
              className="p-6 sm:p-8 rounded-2xl bg-slate-50 border border-slate-200 text-slate-800 text-xs leading-relaxed space-y-4 font-sans select-text print:bg-white print:border-none print:p-0"
            >
              <div className="border-b border-slate-200 pb-3 mb-4">
                <div className="flex items-center justify-between text-[11px] text-slate-500 font-bold">
                  <span>PLANEJAFÁCIL TECNOLOGIA</span>
                  <span>TERMO DE ADESÃO B2B • VERSÃO {displayedVersion}</span>
                </div>
              </div>

              <div className="whitespace-pre-line text-xs font-normal leading-relaxed text-slate-800 font-mono">
                {contractBody}
              </div>

              {/* Assinatura / Carimbo Digital */}
              <div className="mt-8 pt-6 border-t-2 border-dashed border-slate-300">
                {isSigned ? (
                  <div className="p-4 rounded-xl bg-white border border-emerald-300 space-y-2">
                    <div className="flex items-center gap-2 text-emerald-800 font-black text-xs uppercase">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span>Certificado de Assinatura Eletrônica (MP 2.200-2/2001 & Lei 14.063/2020)</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-600">
                      <div><strong>Signatário:</strong> {signedByName || store.responsibleName}</div>
                      <div><strong>CPF:</strong> {signedByCpf ? signedByCpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : 'Cadastrado'}</div>
                      <div><strong>E-mail Oficial da Loja:</strong> {effectiveEmail || 'Não informado'}</div>
                      <div><strong>Data/Hora do Registro:</strong> {formattedSignedDate}</div>
                      <div><strong>IP de Auditoria:</strong> {signatureIp || 'Registrado via Web'}</div>
                      <div><strong>Versão do Instrumento:</strong> v{displayedVersion}</div>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-4 border border-dashed border-slate-300 rounded-xl text-slate-400 text-xs font-bold">
                    [ Documento aguardando confirmação e assinatura digital do lojista ]
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {/* Footer Modal Actions */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500 print:hidden">
          <span>Este documento digital possui validade jurídica em todo o território nacional.</span>
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
