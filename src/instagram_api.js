'use strict';
// ============================================================
// Cliente da Instagram Graph API (Meta) - somente endpoints oficiais
// Docs: https://developers.facebook.com/docs/instagram-platform
// ============================================================
const config = require('./config');
const { db, hojeISO, obterConfig, definirConfig } = require('./db');

class ErroGraph extends Error {
  constructor(mensagem, detalhes = {}) {
    super(mensagem);
    this.name = 'ErroGraph';
    this.codigo = detalhes.code ?? null;
    this.subcodigo = detalhes.error_subcode ?? null;
    this.tipo = detalhes.type ?? null;
    this.http = detalhes.http ?? null;
    this.mensagemUsuario = detalhes.error_user_msg || null;
  }
  get tokenInvalido() { return this.codigo === 190 || this.http === 401; }
  get limiteAtingido() { return [4, 17, 32, 613].includes(this.codigo) || this.http === 429; }
  get naoBusiness() { return this.codigo === 110 || this.subcodigo === 2207013; }
  get semPermissao() { return this.codigo === 10 || this.codigo === 200 || this.http === 403; }
  toJSON() {
    return { mensagem: this.message, codigo: this.codigo, subcodigo: this.subcodigo, http: this.http };
  }
}

// ---------------------------------------------------------------
// Estado (token e conta podem vir do .env ou da tela de Configurações)
// ---------------------------------------------------------------
function tokenAtual() { return obterConfig('meta_token') || config.meta.token || ''; }
function igUserId() { return obterConfig('ig_user_id') || config.meta.igUserId || ''; }
// ID e segredo do app: podem vir da tela Configurações (banco) ou do .env
function appId() { return obterConfig('meta_app_id') || config.meta.appId || ''; }
function appSecret() { return obterConfig('meta_app_secret') || config.meta.appSecret || ''; }
function configurado() { return Boolean(tokenAtual() && igUserId()); }
function suportaHashtag() { return config.meta.modoApi === 'facebook'; }
const urlBase = () => `${config.meta.host}/${config.meta.versao}`;

function registrarUso(caminho) {
  const endpoint = caminho.split('?')[0].replace(/\d{5,}/g, '{id}');
  db.prepare(`INSERT INTO api_uso(data, endpoint, chamadas) VALUES(?,?,1)
              ON CONFLICT(data, endpoint) DO UPDATE SET chamadas = chamadas + 1`)
    .run(hojeISO(), endpoint);
}

// ---------------------------------------------------------------
// Chamada genérica
// ---------------------------------------------------------------
async function chamar(caminho, params = {}, opcoes = {}) {
  const metodo = opcoes.metodo || 'GET';
  const token = opcoes.token !== undefined ? opcoes.token : tokenAtual();
  if (!token && !opcoes.semToken) {
    throw new ErroGraph('Token de acesso da Meta não configurado.', { code: 0 });
  }
  const url = new URL(`${urlBase()}/${String(caminho).replace(/^\/+/, '')}`);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    url.searchParams.set(k, String(v));
  }
  if (!opcoes.semToken) url.searchParams.set('access_token', token);

  let resp;
  try {
    resp = await fetch(url, { method: metodo, signal: AbortSignal.timeout(opcoes.timeoutMs || 30000) });
  } catch (e) {
    throw new ErroGraph(`Falha de rede ao chamar a Graph API: ${e.message}`, { code: -1 });
  }
  registrarUso(String(caminho));
  const texto = await resp.text();
  let json;
  try { json = JSON.parse(texto); } catch { json = { raw: texto }; }
  if (!resp.ok || json.error) {
    const e = json.error || {};
    throw new ErroGraph(e.message || `HTTP ${resp.status}`, { ...e, http: resp.status });
  }
  return json;
}

// Segue paging.next até maxPaginas
async function paginar(caminho, params = {}, maxPaginas = 3, opcoes = {}) {
  const itens = [];
  let json = await chamar(caminho, params, opcoes);
  itens.push(...(json.data || []));
  let paginas = 1;
  while (json.paging && json.paging.next && paginas < maxPaginas) {
    let resp;
    try {
      resp = await fetch(json.paging.next, { signal: AbortSignal.timeout(30000) });
    } catch (e) {
      throw new ErroGraph(`Falha de rede na paginação: ${e.message}`, { code: -1 });
    }
    registrarUso(String(caminho));
    json = await resp.json();
    if (json.error) throw new ErroGraph(json.error.message, json.error);
    itens.push(...(json.data || []));
    paginas++;
  }
  return itens;
}

// ---------------------------------------------------------------
// Conta própria
// ---------------------------------------------------------------
// Lista as contas Instagram profissionais acessíveis pelo token
async function descobrirContas(token) {
  const opc = { token: token || tokenAtual() };
  if (config.meta.modoApi === 'instagram') {
    const me = await chamar('me', {
      fields: 'user_id,username,name,profile_picture_url,followers_count',
    }, opc);
    return [{
      ig_id: String(me.user_id || me.id), username: me.username, nome: me.name || '',
      foto: me.profile_picture_url || '', seguidores: me.followers_count ?? null,
      pagina_id: null, pagina_nome: null,
    }];
  }
  const json = await chamar('me/accounts', {
    fields: 'id,name,instagram_business_account{id,username,name,profile_picture_url,followers_count}',
    limit: 100,
  }, opc);
  return (json.data || [])
    .filter((p) => p.instagram_business_account)
    .map((p) => ({
      ig_id: String(p.instagram_business_account.id),
      username: p.instagram_business_account.username,
      nome: p.instagram_business_account.name || '',
      foto: p.instagram_business_account.profile_picture_url || '',
      seguidores: p.instagram_business_account.followers_count ?? null,
      pagina_id: p.id, pagina_nome: p.name,
    }));
}

async function perfil() {
  return chamar(igUserId(), {
    fields: 'id,username,name,biography,website,followers_count,follows_count,media_count,profile_picture_url',
  });
}

// Série diária de uma métrica (máx. 30 dias) -> [{data, valor}]
async function serieDiaria(metrica, dias = 30) {
  dias = Math.min(Math.max(1, dias), 30);
  const until = Math.floor(Date.now() / 1000);
  const since = until - dias * 86400;
  const json = await chamar(`${igUserId()}/insights`, { metric: metrica, period: 'day', since, until });
  const d = (json.data || [])[0];
  return ((d && d.values) || []).map((v) => {
    // end_time marca o fim do período; recua 12h para cair no dia certo
    const dia = new Date(Date.parse(v.end_time) - 12 * 3600 * 1000).toISOString().slice(0, 10);
    return { data: dia, valor: Number(v.value) || 0 };
  });
}

// Totais do período (metric_type=total_value). Métricas indisponíveis são ignoradas.
const METRICAS_TOTAIS = ['reach', 'views', 'profile_views', 'website_clicks', 'accounts_engaged', 'total_interactions'];
async function insightsTotais(dias = 1) {
  const until = Math.floor(Date.now() / 1000);
  const since = until - Math.max(1, dias) * 86400;
  const resultado = {};
  const pedir = async (metricas) => {
    const json = await chamar(`${igUserId()}/insights`, {
      metric: metricas.join(','), period: 'day', metric_type: 'total_value', since, until,
    });
    for (const d of json.data || []) {
      resultado[d.name] = Number(d.total_value && d.total_value.value) || 0;
    }
  };
  try {
    await pedir(METRICAS_TOTAIS);
  } catch (e) {
    if (e instanceof ErroGraph && (e.tokenInvalido || e.limiteAtingido)) throw e;
    for (const m of METRICAS_TOTAIS) {
      try { await pedir([m]); } catch { /* métrica indisponível nesta conta/versão */ }
    }
  }
  return resultado;
}

async function midias(limite = 25) {
  const json = await chamar(`${igUserId()}/media`, {
    fields: 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count',
    limit: limite,
  });
  return json.data || [];
}

const METRICAS_MIDIA = ['reach', 'views', 'saved', 'shares', 'total_interactions'];
async function insightsMidia(mediaId) {
  const resultado = {};
  const pedir = async (metricas) => {
    const json = await chamar(`${mediaId}/insights`, { metric: metricas.join(',') });
    for (const d of json.data || []) {
      const v = d.values && d.values[0] ? d.values[0].value : (d.total_value && d.total_value.value);
      resultado[d.name] = Number(v) || 0;
    }
  };
  try {
    await pedir(METRICAS_MIDIA);
  } catch (e) {
    if (e instanceof ErroGraph && (e.tokenInvalido || e.limiteAtingido)) throw e;
    for (const m of METRICAS_MIDIA) {
      try { await pedir([m]); } catch { /* métrica não se aplica a este tipo de mídia */ }
    }
  }
  return resultado;
}

// ---------------------------------------------------------------
// Monitoramento
// ---------------------------------------------------------------
async function buscarHashtagId(tag) {
  if (!suportaHashtag()) {
    throw new ErroGraph('Busca por hashtag só está disponível no modo "facebook" (conta vinculada a uma Página).', { code: 0 });
  }
  const json = await chamar('ig_hashtag_search', { user_id: igUserId(), q: tag });
  const d = (json.data || [])[0];
  return d ? String(d.id) : null;
}

// tipo: 'recent' | 'top'. A API não devolve o autor dos posts públicos.
async function postsHashtag(hashtagId, tipo = 'recent', limite = 25) {
  const edge = tipo === 'top' ? 'top_media' : 'recent_media';
  const camposCompletos = 'id,caption,media_type,permalink,timestamp,like_count,comments_count';
  const camposMinimos = 'id,caption,media_type,permalink,timestamp';
  let campos = camposCompletos;
  let lim = limite;
  for (let tentativa = 0; tentativa < 6; tentativa++) {
    try {
      const json = await chamar(`${hashtagId}/${edge}`, { user_id: igUserId(), fields: campos, limit: lim });
      return json.data || [];
    } catch (e) {
      if (e instanceof ErroGraph && (e.tokenInvalido || e.limiteAtingido)) throw e;
      // Hashtags muito populares: a Meta pede para reduzir a quantidade de dados por chamada
      if (/reduce the amount of data/i.test(e.message) && lim > 5) { lim = Math.max(5, Math.floor(lim / 2)); continue; }
      if (campos === camposCompletos) { campos = camposMinimos; continue; }
      throw e;
    }
  }
  throw new ErroGraph(`Não foi possível ler ${edge} desta hashtag mesmo pedindo poucos resultados.`, { code: 0 });
}

async function comentarios(mediaId, limite = 50) {
  return paginar(`${mediaId}/comments`, {
    fields: 'id,text,username,timestamp,like_count,from{id,username},replies{id,text,username,timestamp,from{id,username}}',
    limit: limite,
  }, 2);
}

async function responderComentario(commentId, texto) {
  return chamar(`${commentId}/replies`, { message: texto }, { metodo: 'POST' });
}

// Mídias de terceiros em que a conta foi marcada (traz o username do autor)
async function marcacoes(limite = 50) {
  const json = await chamar(`${igUserId()}/tags`, {
    fields: 'id,caption,comments_count,like_count,media_type,permalink,timestamp,username',
    limit: limite,
  });
  return json.data || [];
}

// Dados públicos de outra conta profissional (Business Discovery)
async function businessDiscovery(username) {
  if (!suportaHashtag()) {
    throw new ErroGraph('Business Discovery só está disponível no modo "facebook".', { code: 0 });
  }
  const campos = 'id,username,name,biography,website,followers_count,follows_count,media_count,profile_picture_url,'
    + 'media.limit(12){id,caption,like_count,comments_count,timestamp,permalink,media_type}';
  const json = await chamar(igUserId(), {
    fields: `business_discovery.username(${username}){${campos}}`,
  });
  return json.business_discovery || null;
}

// ---------------------------------------------------------------
// Publicação de conteúdo (Content Publishing API)
// Fluxo: criar container -> aguardar FINISHED -> media_publish
// ---------------------------------------------------------------
// teste = graduation_strategy de um Reel de teste ('MANUAL' | 'SS_PERFORMANCE'): vai primeiro só para quem não segue
// e não aparece no perfil (trial_params, liberado pela Meta em 03/12/2025; ver src/reels_teste.js)
async function criarContainer({ tipo = 'IMAGE', imagemUrl, videoUrl, legenda, capaUrl, teste = null }) {
  const params = { caption: legenda || '' };
  if (tipo === 'REELS') {
    params.media_type = 'REELS';
    params.video_url = videoUrl;
    if (teste) params.trial_params = JSON.stringify({ graduation_strategy: teste });
    else params.share_to_feed = 'true';
    if (capaUrl) params.cover_url = capaUrl;
  } else {
    params.image_url = imagemUrl;
  }
  const json = await chamar(`${igUserId()}/media`, params, { metodo: 'POST' });
  return String(json.id);
}
async function statusContainer(containerId) {
  const json = await chamar(containerId, { fields: 'status_code,status' });
  return { status_code: json.status_code || null, status: json.status || null };
}
async function aguardarContainer(containerId, { tentativas = 12, intervaloMs = 5000 } = {}) {
  let ultimo = null;
  for (let i = 0; i < tentativas; i++) {
    ultimo = await statusContainer(containerId);
    if (ultimo.status_code === 'FINISHED' || ultimo.status_code === 'PUBLISHED') return ultimo;
    if (ultimo.status_code === 'ERROR' || ultimo.status_code === 'EXPIRED') {
      throw new ErroGraph(`Container ${ultimo.status_code}: ${ultimo.status || 'a Meta não aceitou a mídia'}`, { code: 0 });
    }
    await new Promise((r) => setTimeout(r, intervaloMs));
  }
  throw new ErroGraph(`Container ainda em processamento (${(ultimo && ultimo.status_code) || '?'}); tente publicar de novo em alguns minutos.`, { code: 0 });
}
async function publicarContainer(containerId) {
  const json = await chamar(`${igUserId()}/media_publish`, { creation_id: containerId }, { metodo: 'POST' });
  return String(json.id);
}
async function detalhesMidia(mediaId) {
  return chamar(mediaId, { fields: 'id,permalink,media_type,timestamp,caption' });
}
async function limitePublicacao() {
  const json = await chamar(`${igUserId()}/content_publishing_limit`, { fields: 'quota_usage,config' });
  const d = (json.data || [])[0] || {};
  return {
    usado: d.quota_usage ?? null,
    total: d.config ? d.config.quota_total : null,
    janela_horas: d.config ? Math.round(d.config.quota_duration / 3600) : null,
  };
}
// Carrossel (2 a 10 imagens). São três passos na API da Meta: um container por lâmina marcado como
// is_carousel_item, um container-pai do tipo CAROUSEL com os filhos na ordem, e só então o media_publish.
// O container-pai vale 24 h, então dá para preparar tudo e publicar depois, com o OK do Isaac.
const CARROSSEL_MIN = 2;
const CARROSSEL_MAX = 10;
async function criarFilhoCarrossel(imagemUrl) {
  const json = await chamar(`${igUserId()}/media`, { image_url: imagemUrl, is_carousel_item: 'true' }, { metodo: 'POST' });
  return String(json.id);
}
async function prepararCarrossel({ imagens, legenda }) {
  const urls = (imagens || []).map((u) => String(u).trim()).filter(Boolean);
  if (urls.length < CARROSSEL_MIN || urls.length > CARROSSEL_MAX) {
    throw new ErroGraph(`Carrossel aceita de ${CARROSSEL_MIN} a ${CARROSSEL_MAX} imagens; recebi ${urls.length}.`, { code: 0 });
  }
  const naoPublica = urls.filter((u) => !/^https:\/\//.test(u));
  if (naoPublica.length) throw new ErroGraph(`A Meta baixa a imagem por HTTPS; estas não servem: ${naoPublica.join(', ')}`, { code: 0 });
  const filhos = [];
  for (const url of urls) {
    const id = await criarFilhoCarrossel(url);
    await aguardarContainer(id, { tentativas: 12, intervaloMs: 4000 });
    filhos.push(id);
  }
  const json = await chamar(`${igUserId()}/media`, {
    media_type: 'CAROUSEL', children: filhos.join(','), caption: legenda || '',
  }, { metodo: 'POST' });
  const pai = String(json.id);
  await aguardarContainer(pai, { tentativas: 12, intervaloMs: 4000 });
  return { container: pai, filhos };
}
// Publica um carrossel já preparado (ou prepara e publica, quando vierem as imagens).
async function publicarCarrossel({ imagens, legenda, container }) {
  const pai = container || (await prepararCarrossel({ imagens, legenda })).container;
  const mediaId = await publicarContainer(pai);
  return { creation_id: pai, media_id: mediaId };
}

// Atalho mantido para a rota antiga /api/publicar
async function publicarImagem({ imagemUrl, legenda }) {
  const cid = await criarContainer({ tipo: 'IMAGE', imagemUrl, legenda });
  await aguardarContainer(cid, { tentativas: 6 });
  const mediaId = await publicarContainer(cid);
  return { creation_id: cid, media_id: mediaId };
}

// ---------------------------------------------------------------
// Mensagens do Direct (Messenger Platform para Instagram)
// Usa o token da Página vinculada. Requer instagram_manage_messages e
// pages_manage_metadata. Em modo desenvolvimento, só funciona com contas
// que têm papel no app (testadores); leads reais exigem App Review.
// ---------------------------------------------------------------
async function garantirPagina() {
  const pageId = obterConfig('page_id');
  const pageToken = obterConfig('page_token');
  if (pageId && pageToken) return { pageId, pageToken };
  const json = await chamar('me/accounts', { fields: 'id,name,access_token,instagram_business_account', limit: 100 });
  const pag = (json.data || []).find((p) => p.instagram_business_account && String(p.instagram_business_account.id) === igUserId());
  if (!pag) throw new ErroGraph('Não encontrei a Página do Facebook vinculada a esta conta Instagram.', { code: 0 });
  definirConfig('page_id', String(pag.id));
  definirConfig('page_token', pag.access_token || '');
  definirConfig('ig_pagina', pag.name || '');
  return { pageId: String(pag.id), pageToken: pag.access_token || '' };
}
async function conversas(limite = 25) {
  const { pageId, pageToken } = await garantirPagina();
  const json = await chamar(`${pageId}/conversations`, {
    platform: 'instagram',
    fields: 'id,updated_time,participants,messages.limit(20){id,from,to,message,created_time,attachments}',
    limit: limite,
  }, { token: pageToken });
  return json.data || [];
}
async function mensagensDaConversa(conversaId, limite = 50) {
  const { pageToken } = await garantirPagina();
  const json = await chamar(conversaId, { fields: `messages.limit(${limite}){id,from,to,message,created_time,attachments}` }, { token: pageToken });
  return (json.messages && json.messages.data) || [];
}
// Responde a alguém que já escreveu para a conta (janela de 24h)
async function enviarMensagem({ destinatarioId, texto }) {
  const { pageId, pageToken } = await garantirPagina();
  return chamar(`${pageId}/messages`, {
    recipient: JSON.stringify({ id: destinatarioId }),
    message: JSON.stringify({ text: texto }),
    messaging_type: 'RESPONSE',
  }, { metodo: 'POST', token: pageToken });
}
// Resposta privada (DM) a um comentário recebido nos últimos 7 dias
async function responderPrivado({ commentId, texto }) {
  const { pageId, pageToken } = await garantirPagina();
  return chamar(`${pageId}/messages`, {
    recipient: JSON.stringify({ comment_id: commentId }),
    message: JSON.stringify({ text: texto }),
  }, { metodo: 'POST', token: pageToken });
}

// ---------------------------------------------------------------
// Token
// ---------------------------------------------------------------
async function validarToken(token) {
  const t = token || tokenAtual();
  if (!t) return { valido: false, motivo: 'Token não informado' };
  if (config.meta.modoApi === 'instagram') {
    try {
      const me = await chamar('me', { fields: 'user_id,username' }, { token: t });
      return { valido: true, username: me.username, expira_em: obterConfig('token_expira_em') || null, escopos: [] };
    } catch (e) {
      return { valido: false, motivo: e.message };
    }
  }
  const appToken = appId() && appSecret() ? `${appId()}|${appSecret()}` : t;
  try {
    const json = await chamar('debug_token', { input_token: t }, { token: appToken });
    const d = json.data || {};
    return {
      valido: Boolean(d.is_valid),
      tipo: d.type || null,
      app_id: d.app_id || null,
      expira_em: d.expires_at ? new Date(d.expires_at * 1000).toISOString() : null, // null = não expira
      escopos: d.scopes || [],
      motivo: d.is_valid ? null : (d.error && d.error.message) || 'Token inválido',
    };
  } catch (e) {
    return { valido: false, motivo: e.message };
  }
}

// Troca um token por outro de longa duração (~60 dias)
async function renovarToken(token) {
  const t = token || tokenAtual();
  if (config.meta.modoApi === 'instagram') {
    const json = await chamar('refresh_access_token', { grant_type: 'ig_refresh_token' }, { token: t });
    return { access_token: json.access_token, expires_in: json.expires_in };
  }
  if (!appId() || !appSecret()) {
    throw new ErroGraph('Informe o Segredo do app em Configurações (ou META_APP_SECRET no .env) para converter o token em longa duração.', { code: 0 });
  }
  const json = await chamar('oauth/access_token', {
    grant_type: 'fb_exchange_token',
    client_id: appId(),
    client_secret: appSecret(),
    fb_exchange_token: t,
  }, { semToken: true });
  return { access_token: json.access_token, expires_in: json.expires_in || 60 * 86400 };
}

// Valida o token, descobre a conta e grava tudo na tabela config
async function configurarConta({ token, igId } = {}) {
  const t = (token || tokenAtual()).trim();
  if (!t) throw new ErroGraph('Informe o token de acesso.', { code: 0 });
  const contas = await descobrirContas(t);
  if (contas.length === 0) {
    throw new ErroGraph('Nenhuma conta Instagram profissional vinculada às Páginas deste token. '
      + 'Vincule a conta Instagram a uma Página do Facebook e gere o token com as permissões corretas.', { code: 0 });
  }
  const escolhida = contas.find((c) => c.ig_id === String(igId || config.meta.igUserId)) || contas[0];
  // A listagem de Páginas nem sempre traz o username: busca no perfil da conta
  if (!escolhida.username) {
    try {
      const p = await chamar(escolhida.ig_id, { fields: 'username,name,profile_picture_url,followers_count' }, { token: t });
      escolhida.username = p.username || '';
      escolhida.nome = escolhida.nome || p.name || '';
      escolhida.seguidores = escolhida.seguidores ?? p.followers_count ?? null;
    } catch { /* segue sem username; a coleta da conta preenche depois */ }
  }
  // Converte em token de longa duração (60 dias) quando o segredo do app está disponível
  let tokenFinal = t;
  let longaDuracao = false;
  let expiraEm = null;
  if (config.meta.modoApi === 'facebook' && appId() && appSecret()) {
    try {
      const novo = await renovarToken(t);
      tokenFinal = novo.access_token;
      longaDuracao = true;
      expiraEm = new Date(Date.now() + (novo.expires_in || 60 * 86400) * 1000).toISOString();
    } catch { /* mantém o token original */ }
  }
  definirConfig('meta_token', tokenFinal);
  definirConfig('page_token', ''); // o token da Página é derivado do token de usuário: regenera na próxima chamada
  definirConfig('page_id', escolhida.pagina_id || '');
  definirConfig('ig_user_id', escolhida.ig_id);
  definirConfig('ig_username', escolhida.username || '');
  definirConfig('ig_pagina', escolhida.pagina_nome || '');
  const val = await validarToken(tokenFinal);
  definirConfig('token_expira_em', val.expira_em || expiraEm || '');
  definirConfig('token_validado_em', new Date().toISOString());
  return { conta: escolhida, contas, validacao: val, longa_duracao: longaDuracao };
}

module.exports = {
  ErroGraph, chamar, paginar, configurado, suportaHashtag, tokenAtual, igUserId, appId, appSecret,
  descobrirContas, perfil, serieDiaria, insightsTotais, midias, insightsMidia,
  buscarHashtagId, postsHashtag, comentarios, responderComentario, marcacoes, businessDiscovery,
  publicarImagem, criarContainer, statusContainer, aguardarContainer, publicarContainer, detalhesMidia, limitePublicacao,
  prepararCarrossel, publicarCarrossel, criarFilhoCarrossel, CARROSSEL_MIN, CARROSSEL_MAX,
  garantirPagina, conversas, mensagensDaConversa, enviarMensagem, responderPrivado,
  validarToken, renovarToken, configurarConta,
};
