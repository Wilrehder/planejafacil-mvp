import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  MessageCircle,
  Zap,
  ShieldCheck,
  ExternalLink,
  Sliders,
  Send,
  Loader2,
  RefreshCw,
  Check,
  Unlink,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  META_CONFIG,
  MetaAvailablePage,
  StoreMetaIntegration,
  buildMetaOAuthUrl,
  disconnectMetaIntegration,
  exchangeMetaOAuthCode,
  getMetaOAuthRedirectUri,
  getStoreMetaIntegration,
  parseMetaOAuthCallbackFromUrl,
  saveStoreMetaIntegration,
  selectMetaPage,
  simulateMetaLeadCapture,
} from '../../lib/metaService';

const InstagramIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
  </svg>
);

const FacebookIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor">
    <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
  </svg>
);

interface Props {
  storeId: string;
  storeName: string;
  storePlan: string;
}

export const MerchantMetaIntegration: React.FC<Props> = ({ storeId, storeName, storePlan }) => {
  const { refreshLeads } = useApp();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [processingOAuth, setProcessingOAuth] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [integration, setIntegration] = useState<StoreMetaIntegration | null>(null);
  const [availablePages, setAvailablePages] = useState<MetaAvailablePage[]>([]);
  const [selectingPageId, setSelectingPageId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Teste rápido de captura no CRM
  const [simChannel, setSimChannel] = useState<
    'instagram_comment' | 'instagram_direct' | 'facebook_comment' | 'facebook_message'
  >('instagram_comment');
  const [simAuthor, setSimAuthor] = useState('Juliana Ferreira');
  const [simMessage, setSimMessage] = useState(
    'Olá! Vi o projeto de cozinha planejada no Instagram. Qual o valor aproximado para 4 metros?'
  );

  const isPro = storePlan?.toLowerCase() === 'pro';

  const loadIntegration = async () => {
    setLoading(true);
    try {
      const data = await getStoreMetaIntegration(storeId);
      setIntegration(data);
    } catch (err) {
      console.error('Erro ao carregar integração Meta:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadIntegration();
  }, [storeId]);

  // Processar retorno real do Facebook OAuth (?code=...&state=...)
  useEffect(() => {
    const callback = parseMetaOAuthCallbackFromUrl();
    if (!callback) return;

    // Limpa os parâmetros OAuth da URL imediatamente para não reprocessar no F5
    const cleanUrl = `${window.location.origin}${window.location.pathname}`;
    window.history.replaceState({}, document.title, cleanUrl);

    if (callback.error) {
      setFeedback({
        type: 'error',
        text: `Conexão cancelada ou recusada pela Meta: ${callback.error}`,
      });
      return;
    }

    if (!callback.code) return;

    const runExchange = async () => {
      setProcessingOAuth(true);
      setFeedback(null);
      const res = await exchangeMetaOAuthCode(
        storeId,
        callback.code,
        getMetaOAuthRedirectUri()
      );
      setProcessingOAuth(false);

      if (!res.success) {
        setFeedback({
          type: 'error',
          text: res.error || 'Falha ao conectar conta Meta. Tente novamente.',
        });
        return;
      }

      if (res.autoConnected && res.connectedPage) {
        await loadIntegration();
        setAvailablePages([]);
        setFeedback({
          type: 'success',
          text: `Página "${res.connectedPage.fbPageName}"${
            res.connectedPage.instagramUsername ? ` e ${res.connectedPage.instagramUsername}` : ''
          } conectadas com sucesso! ${
            res.connectedPage.webhookSubscribed
              ? 'Webhook ativo para captura automática de leads.'
              : res.connectedPage.webhookWarning || ''
          }`,
        });
      } else if (Array.isArray(res.pages) && res.pages.length > 0) {
        setAvailablePages(res.pages);
        setFeedback({
          type: 'success',
          text: 'Autenticação Meta concluída! Selecione abaixo a Página do Facebook / Instagram desta loja.',
        });
      }
    };

    runExchange();
  }, [storeId]);

  const handleStartOAuth = () => {
    const oauthUrl = buildMetaOAuthUrl(storeId);
    window.location.href = oauthUrl;
  };

  const handleSelectPage = async (pageId: string) => {
    setSelectingPageId(pageId);
    setFeedback(null);
    const res = await selectMetaPage(storeId, pageId);
    setSelectingPageId(null);

    if (res.success && res.connectedPage) {
      setAvailablePages([]);
      await loadIntegration();
      setFeedback({
        type: 'success',
        text: `Página "${res.connectedPage.fbPageName}"${
          res.connectedPage.instagramUsername ? ` e ${res.connectedPage.instagramUsername}` : ''
        } conectadas e monitorando novos leads!`,
      });
    } else {
      setFeedback({
        type: 'error',
        text: res.error || 'Não foi possível vincular a página selecionada.',
      });
    }
  };

  const handleToggleChannel = async (key: keyof StoreMetaIntegration) => {
    if (!integration) return;
    const updated = {
      ...integration,
      [key]: !integration[key],
    };
    setIntegration(updated);
    await saveStoreMetaIntegration(updated);
  };

  const handleDisconnect = async () => {
    if (
      !window.confirm(
        'Tem certeza que deseja desconectar o Facebook e Instagram desta loja? Novos comentários e directs deixarão de entrar automaticamente no CRM.'
      )
    ) {
      return;
    }
    setSaving(true);
    setFeedback(null);
    const res = await disconnectMetaIntegration(storeId);
    setSaving(false);
    if (res.success) {
      await loadIntegration();
      setFeedback({ type: 'success', text: 'Integração Meta desconectada com sucesso.' });
    } else {
      setFeedback({ type: 'error', text: res.error || 'Falha ao desconectar.' });
    }
  };

  const handleRunSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSimulating(true);
    setFeedback(null);

    try {
      const res = await simulateMetaLeadCapture({
        tenantId: storeId,
        channel: simChannel,
        authorName: simAuthor,
        messageContent: simMessage,
        postReference: simChannel.includes('comment') ? 'Post: Cozinha Planejada' : undefined,
      });

      if (res.success) {
        await refreshLeads();
        await loadIntegration();
        setFeedback({
          type: 'success',
          text: `Lead teste de "${simAuthor}" criado com sucesso! Acesse a aba CRM Comercial para vê-lo na etapa "Novo".`,
        });
      } else {
        setFeedback({ type: 'error', text: res.error || 'Falha ao testar captura de lead.' });
      }
    } finally {
      setSimulating(false);
    }
  };

  if (!isPro) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-12 text-center max-w-2xl mx-auto space-y-4 shadow-sm">
        <div className="w-14 h-14 rounded-2xl bg-slate-900 text-white flex items-center justify-center mx-auto">
          <InstagramIcon className="w-7 h-7" />
        </div>
        <div className="space-y-1">
          <span className="px-3 py-1 bg-amber-100 text-amber-800 text-[11px] font-extrabold uppercase rounded-full">
            Recurso Exclusivo Plano Pro
          </span>
          <h3 className="text-xl font-black text-slate-900 mt-2">
            Integração Oficial Meta (Instagram & Facebook)
          </h3>
          <p className="text-slate-500 text-xs sm:text-sm">
            Converta automaticamente comentários em posts, directs do Instagram e mensagens do Facebook em leads qualificados direto no seu CRM.
          </p>
        </div>
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 font-medium">
          Seu plano atual é <strong>Básico</strong>. Solicite upgrade para o <strong>Plano Pro</strong> para ativar a captação automática pelas redes sociais sem custo adicional por lead.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 text-left max-w-6xl">
      {/* Banner Principal */}
      <div className="bg-gradient-to-r from-slate-900 via-[#1B2B48] to-[#0A192F] p-6 rounded-2xl text-white shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-5 border border-slate-800">
        <div className="space-y-2 max-w-2xl">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-slate-100 text-[10px] font-black uppercase tracking-wider">
              Meta Graph API {META_CONFIG.GRAPH_VERSION}
            </span>
            <span className="text-xs text-emerald-400 font-bold flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" /> App Oficial #{META_CONFIG.APP_ID}
            </span>
          </div>

          <h2 className="text-xl sm:text-2xl font-black tracking-tight">
            Conectar Facebook & Instagram ao CRM
          </h2>

          <p className="text-xs sm:text-sm text-slate-300">
            Conecte a página oficial da <strong>{storeName}</strong>. Comentários em posts e mensagens no Direct/Messenger entram automaticamente como leads na fila da sua equipe.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          {processingOAuth ? (
            <div className="px-4 py-2.5 rounded-xl bg-white/10 text-white text-xs font-bold flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Autenticando com a Meta...</span>
            </div>
          ) : integration?.isConnected ? (
            <>
              <span className="px-3.5 py-2 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-bold text-xs flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>{integration.webhookSubscribed ? 'Conectado & Webhook Ativo' : 'Conectado'}</span>
              </span>
              <button
                type="button"
                onClick={handleStartOAuth}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reconectar</span>
              </button>
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={saving}
                className="px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/30 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Unlink className="w-3.5 h-3.5" />
                <span>Desconectar</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleStartOAuth}
              className="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider flex items-center gap-2 shadow-md transition-all cursor-pointer"
            >
              <FacebookIcon className="w-4 h-4" />
              <span>Conectar com Facebook & Instagram</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Feedback */}
      {feedback && (
        <div
          className={`p-4 rounded-xl border text-xs font-bold flex items-center gap-2.5 ${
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

      {/* Seleção de Página (quando a conta Meta administra mais de 1 página) */}
      {availablePages.length > 0 && (
        <div className="bg-white rounded-2xl border-2 border-emerald-400 p-5 space-y-3 shadow-sm">
          <div>
            <h3 className="text-sm font-black text-slate-900">
              Selecione a Página do Facebook / Instagram da loja
            </h3>
            <p className="text-xs text-slate-500">
              Encontramos {availablePages.length} páginas na sua conta Meta. Clique em qual deseja vincular à <strong>{storeName}</strong>:
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {availablePages.map((page) => (
              <button
                key={page.id}
                type="button"
                disabled={!!selectingPageId}
                onClick={() => handleSelectPage(page.id)}
                className="p-4 rounded-xl border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/40 text-left flex items-center justify-between gap-3 transition-all cursor-pointer disabled:opacity-60"
              >
                <div className="min-w-0">
                  <div className="text-xs font-black text-slate-900 truncate">{page.name}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {page.instagramUsername
                      ? `Instagram vinculado: ${page.instagramUsername}`
                      : 'Sem Instagram Business vinculado a esta página'}
                  </div>
                </div>
                <span className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-black shrink-0 flex items-center gap-1">
                  {selectingPageId === page.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>Conectar</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 flex items-center justify-center gap-2 text-xs font-bold text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Carregando status da integração Meta...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Coluna 1 e 2: Contas Conectadas + Canais de Captura */}
          <div className="lg:col-span-2 space-y-5">
            {/* Cards das contas conectadas */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-sm font-black text-slate-900">Contas Vinculadas</h3>
                <span className="text-xs font-bold text-slate-500">
                  Leads capturados via Meta:{' '}
                  <strong className="text-emerald-700">{integration?.leadsGeneratedCount || 0}</strong>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-600">
                    <FacebookIcon className="w-4 h-4 text-blue-600" />
                    <span>Página do Facebook</span>
                  </div>
                  <div className="text-sm font-black text-slate-900 truncate">
                    {integration?.isConnected && integration.fbPageName
                      ? integration.fbPageName
                      : 'Não conectada'}
                  </div>
                  {integration?.fbPageId && integration.isConnected && (
                    <div className="text-[11px] font-mono text-slate-400">ID: {integration.fbPageId}</div>
                  )}
                </div>

                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-600">
                    <InstagramIcon className="w-4 h-4 text-slate-800" />
                    <span>Instagram Business</span>
                  </div>
                  <div className="text-sm font-black text-slate-900 truncate">
                    {integration?.isConnected && integration.instagramUsername
                      ? integration.instagramUsername
                      : 'Não vinculado'}
                  </div>
                  {integration?.instagramAccountId && integration.isConnected && (
                    <div className="text-[11px] font-mono text-slate-400">
                      ID: {integration.instagramAccountId}
                    </div>
                  )}
                </div>
              </div>

              {integration?.lastWebhookError && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  <strong>Aviso do Webhook:</strong> {integration.lastWebhookError}
                </div>
              )}
            </div>

            {/* Regras de Captura por Canal */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Sliders className="w-4 h-4 text-emerald-600" />
                <div>
                  <h3 className="text-sm font-black text-slate-900">Gatilhos Automáticos para o CRM</h3>
                  <p className="text-[11px] text-slate-500">
                    Escolha quais interações nas redes sociais devem gerar leads automaticamente na fila da loja.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    key: 'captureInstagramComments' as const,
                    title: 'Comentários no Instagram',
                    desc: 'Qualquer comentário em posts/reels da conta profissional.',
                  },
                  {
                    key: 'captureInstagramDirects' as const,
                    title: 'Mensagens no Direct (IG)',
                    desc: 'Mensagens diretas enviadas para o Instagram da loja.',
                  },
                  {
                    key: 'captureFacebookComments' as const,
                    title: 'Comentários no Facebook',
                    desc: 'Comentários em publicações ou anúncios da Página.',
                  },
                  {
                    key: 'captureFacebookMessages' as const,
                    title: 'Mensagens no Messenger',
                    desc: 'Conversas iniciadas no chat da Página do Facebook.',
                  },
                ].map((item) => {
                  const enabled = !!integration?.[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleToggleChannel(item.key)}
                      className={`p-3.5 rounded-xl border text-left transition-all flex items-start justify-between gap-3 cursor-pointer ${
                        enabled
                          ? 'bg-emerald-50/50 border-emerald-200'
                          : 'bg-slate-50 border-slate-200 opacity-75'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-black text-slate-900">{item.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{item.desc}</div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase shrink-0 ${
                          enabled
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-300 text-slate-700'
                        }`}
                      >
                        {enabled ? 'Ativo' : 'Off'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Coluna 3: Teste Rápido de Chegada no CRM */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 h-fit">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Zap className="w-4 h-4 text-emerald-600" />
              <div>
                <h3 className="text-sm font-black text-slate-900">Testar Entrada no CRM</h3>
                <p className="text-[11px] text-slate-500">
                  Dispare um evento de teste para verificar o lead caindo no CRM e na fila de vendedores.
                </p>
              </div>
            </div>

            <form onSubmit={handleRunSimulation} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Canal de Origem</label>
                <select
                  value={simChannel}
                  onChange={(e) => setSimChannel(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold text-slate-800 outline-none focus:border-emerald-500"
                >
                  <option value="instagram_comment">Comentário no Instagram</option>
                  <option value="instagram_direct">Direct no Instagram</option>
                  <option value="facebook_comment">Comentário no Facebook</option>
                  <option value="facebook_message">Mensagem no Messenger</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Nome / @ do Cliente</label>
                <input
                  type="text"
                  required
                  value={simAuthor}
                  onChange={(e) => setSimAuthor(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold text-slate-800 outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Mensagem / Comentário</label>
                <textarea
                  rows={3}
                  required
                  value={simMessage}
                  onChange={(e) => setSimMessage(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="submit"
                disabled={simulating}
                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                {simulating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{simulating ? 'Enviando...' : 'Testar Captura de Lead'}</span>
              </button>
            </form>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start gap-2">
              <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                Pré-requisito da Meta: sua conta do Instagram precisa estar no modo <strong>Profissional (Comercial/Criador)</strong> e vinculada a uma <strong>Página do Facebook</strong>.
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
