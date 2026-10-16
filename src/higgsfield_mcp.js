'use strict';
// ============================================================
// Higgsfield via MCP (https://mcp.higgsfield.ai/mcp)
//
// Diferente da API do Higgsfield Cloud (chave KEY_ID:KEY_SECRET, saldo
// próprio), o MCP autentica com a CONTA do site higgsfield.ai (OAuth 2.0
// authorization code + PKCE) e usa os créditos do plano do Isaac.
// O Radar se registra como cliente OAuth (registro dinâmico), o Isaac faz
// login no navegador e o token fica guardado no banco (config).
// Cliente MCP mínimo: JSON-RPC sobre HTTP (streamable), respostas em JSON
// ou SSE ("data: {...}").
// ============================================================
const crypto = require('node:crypto');
const config = require('./config');
const { obterConfig, definirConfig, obterConfigJson, definirConfigJson } = require('./db');

const MCP_URL = process.env.HF_MCP_URL || 'https://mcp.higgsfield.ai/mcp';
const OAUTH = {
  registro: 'https://mcp.higgsfield.ai/oauth2/register',
  autorizar: 'https://mcp.higgsfield.ai/oauth2/authorize',
  token: 'https://mcp.higgsfield.ai/oauth2/token',
  escopo: 'openid email offline_access',
};
const REDIRECT = () => `http://localhost:${config.porta || process.env.PORTA || 3100}/oauth/higgsfield`;

class ErroHiggsfieldMcp extends Error {
  constructor(m, detalhe) { super(m); this.name = 'ErroHiggsfieldMcp'; this.detalhe = detalhe; }
}

// ---------------------------------------------------------------
// OAuth
// ---------------------------------------------------------------
let loginPendente = null; // { state, verifier, criadoEm }

async function garantirClientId() {
  const salvo = obterConfig('hf_mcp_client_id');
  if (salvo) return salvo;
  const r = await fetch(OAUTH.registro, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Radar Instagram WilPrintFlow', redirect_uris: [REDIRECT()],
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
    }),
    signal: AbortSignal.timeout(15000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.client_id) throw new ErroHiggsfieldMcp(`Registro do cliente OAuth falhou (HTTP ${r.status})`, j);
  definirConfig('hf_mcp_client_id', j.client_id);
  return j.client_id;
}

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// Gera a URL de login; o Isaac abre no navegador e autoriza com a conta higgsfield.ai
async function iniciarLogin() {
  const clientId = await garantirClientId();
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  loginPendente = { state, verifier, criadoEm: Date.now() };
  const u = new URL(OAUTH.autorizar);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', REDIRECT());
  u.searchParams.set('scope', OAUTH.escopo);
  u.searchParams.set('state', state);
  u.searchParams.set('code_challenge', challenge);
  u.searchParams.set('code_challenge_method', 'S256');
  return u.toString();
}

async function trocarToken(corpo) {
  const r = await fetch(OAUTH.token, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(corpo).toString(), signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new ErroHiggsfieldMcp(`Token OAuth recusado (HTTP ${r.status}): ${j.error_description || j.error || 'sem detalhe'}`, j);
  definirConfigJson('hf_mcp_tokens', {
    access_token: j.access_token, refresh_token: j.refresh_token || (obterConfigJson('hf_mcp_tokens') || {}).refresh_token || null,
    expira_em: Date.now() + (Number(j.expires_in) || 3600) * 1000, escopo: j.scope || OAUTH.escopo, obtido_em: new Date().toISOString(),
  });
  sessaoMcp = null;
  return true;
}

// Callback do navegador (GET /oauth/higgsfield?code=...&state=...)
async function concluirLogin({ code, state, error, error_description }) {
  if (error) throw new ErroHiggsfieldMcp(`Autorização negada: ${error_description || error}`);
  if (!loginPendente || state !== loginPendente.state || Date.now() - loginPendente.criadoEm > 15 * 60000) {
    throw new ErroHiggsfieldMcp('Login expirado ou inválido. Clique em "Conectar conta Higgsfield" de novo.');
  }
  const clientId = await garantirClientId();
  await trocarToken({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT(), client_id: clientId, code_verifier: loginPendente.verifier });
  loginPendente = null;
  return true;
}

async function tokenValido() {
  const t = obterConfigJson('hf_mcp_tokens');
  if (!t || !t.access_token) return null;
  if (Date.now() < t.expira_em - 60000) return t.access_token;
  if (!t.refresh_token) return null;
  const clientId = await garantirClientId();
  await trocarToken({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: clientId });
  return (obterConfigJson('hf_mcp_tokens') || {}).access_token || null;
}

function conectado() { const t = obterConfigJson('hf_mcp_tokens'); return Boolean(t && t.access_token); }
function desconectar() { definirConfig('hf_mcp_tokens', null); sessaoMcp = null; }

// ---------------------------------------------------------------
// Cliente MCP (streamable HTTP)
// ---------------------------------------------------------------
let sessaoMcp = null; // Mcp-Session-Id
let proximoId = 1;

function extrairJson(texto, contentType) {
  if (/text\/event-stream/.test(contentType || '')) {
    const eventos = texto.split(/\n\n/).map((b) => b.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n')).filter(Boolean);
    const objetos = eventos.map((e) => { try { return JSON.parse(e); } catch { return null; } }).filter(Boolean);
    // devolve a resposta JSON-RPC (a que tem id), senão o último objeto
    return objetos.find((o) => o.id !== undefined && (o.result !== undefined || o.error !== undefined)) || objetos[objetos.length - 1] || null;
  }
  try { return JSON.parse(texto); } catch { return null; }
}

async function rpc(metodo, params = {}, { notificacao = false, timeoutMs = 120000 } = {}) {
  const token = await tokenValido();
  if (!token) throw new ErroHiggsfieldMcp('Conta Higgsfield não conectada: clique em "Conectar conta Higgsfield" em Configurações.');
  const corpo = notificacao ? { jsonrpc: '2.0', method: metodo, params } : { jsonrpc: '2.0', id: proximoId++, method: metodo, params };
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18' };
  if (sessaoMcp) headers['Mcp-Session-Id'] = sessaoMcp;
  const r = await fetch(MCP_URL, { method: 'POST', headers, body: JSON.stringify(corpo), signal: AbortSignal.timeout(timeoutMs) });
  const sid = r.headers.get('mcp-session-id');
  if (sid) sessaoMcp = sid;
  const texto = await r.text();
  if (r.status === 401) { throw new ErroHiggsfieldMcp('Sessão da Higgsfield expirou: conecte a conta de novo.'); }
  if (!r.ok && r.status !== 202) throw new ErroHiggsfieldMcp(`MCP HTTP ${r.status} em ${metodo}: ${texto.slice(0, 300)}`);
  if (notificacao) return null;
  const j = extrairJson(texto, r.headers.get('content-type'));
  if (!j) throw new ErroHiggsfieldMcp(`Resposta MCP ilegível em ${metodo}: ${texto.slice(0, 200)}`);
  if (j.error) throw new ErroHiggsfieldMcp(`MCP ${metodo}: ${j.error.message || JSON.stringify(j.error)}`, j.error);
  return j.result;
}

async function inicializar() {
  if (sessaoMcp) return sessaoMcp;
  const r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'radar-instagram-wilprintflow', version: '1.0' } });
  await rpc('notifications/initialized', {}, { notificacao: true }).catch(() => {});
  return r;
}

async function listarFerramentas() {
  await inicializar();
  const r = await rpc('tools/list', {});
  return (r && r.tools) || [];
}

// Executa uma ferramenta do MCP; devolve { texto, dados, bruto }
async function executar(nome, argumentos = {}, { timeoutMs = 10 * 60000 } = {}) {
  await inicializar();
  const r = await rpc('tools/call', { name: nome, arguments: argumentos }, { timeoutMs });
  const conteudo = (r && r.content) || [];
  const texto = conteudo.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  let dados = r && r.structuredContent;
  if (!dados && texto) { try { dados = JSON.parse(texto); } catch { dados = null; } }
  if (r && r.isError) throw new ErroHiggsfieldMcp(`Ferramenta ${nome} falhou: ${texto.slice(0, 400)}`, r);
  return { texto, dados, bruto: r };
}

// ---------------------------------------------------------------
// Geração de vídeo do produto (quadro -> animação), usando os créditos do plano
// ---------------------------------------------------------------
const MODELO_IMAGEM = 'gpt_image_2_5';
// Modelos imagem->vídeo 9:16 conhecidos (id do catálogo, rótulo, params extras, custo aproximado visto no preflight)
const MODELOS_VIDEO = [
  { id: 'kling3_0_turbo', rotulo: 'Kling 3.0 Turbo · 5 s · 1080p (~10 créditos)', params: { resolution: '1080p', duration: 5 } },
  { id: 'veo3_1_lite', rotulo: 'Google Veo 3.1 Lite · 8 s (~8 créditos)', params: { duration: 8, generate_audio: false } },
  { id: 'kling3_0', rotulo: 'Kling 3.0 Pro · 5 s (custo maior)', params: { duration: 5, mode: 'pro', sound: 'off' } },
  { id: 'seedance1_5', rotulo: 'Seedance 1.5 Pro · 8 s · 1080p (~24 créditos)', params: { duration: 8, resolution: '1080p', generate_audio: false } },
  // Mais longos e com trilha/som gerados junto (para Reels de 10–15 s com música)
  { id: 'seedance_2_0', rotulo: 'Seedance 2.0 · 12 s · 1080p · com áudio', params: { duration: 12, resolution: '1080p', mode: 'std', generate_audio: true } },
  { id: 'wan3_0', rotulo: 'Wan 3.0 · 12 s · 1080p · com áudio', params: { duration: 12, resolution: '1080p', generate_audio: true } },
  { id: 'kling3_0_10s', modeloId: 'kling3_0', rotulo: 'Kling 3.0 Pro · 10 s · com som', params: { duration: 10, mode: 'pro', sound: 'on' } },
  { id: 'veo3_1', rotulo: 'Google Veo 3.1 · 8 s · com áudio (alta qualidade)', params: { duration: 8, quality: 'high', variant: 'veo-3-1-preview' } },
  // Lite com fala/efeitos gerados junto: para Reels de humor com personagens falando
  { id: 'veo3_1_lite_som', modeloId: 'veo3_1_lite', rotulo: 'Google Veo 3.1 Lite · 8 s · com fala e som', params: { duration: 8, generate_audio: true } },
  // Lara Layer (influenciadora da marca, 16/10/2026): o Veo recusa a imagem dela (falso "nsfw"); o Wan 2.7 aceita, com fala sincronizada (~12 créditos)
  { id: 'wan2_7_lara', modeloId: 'wan2_7', rotulo: 'Wan 2.7 · 8 s · fala sincronizada (Lara)', params: { duration: 8 } },
];
const modeloVideo = (id) => MODELOS_VIDEO.find((m) => m.id === id) || MODELOS_VIDEO[0];

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// Espera um job terminar; devolve { status, url, generation }
async function aguardarJob(jobId, { maxMs = 12 * 60000 } = {}) {
  const inicio = Date.now();
  let ultimo = null;
  while (Date.now() - inicio < maxMs) {
    const r = await executar('job_status', { jobId, sync: true }, { timeoutMs: 90000 });
    const g = (r.dados && r.dados.generation) || null;
    ultimo = g;
    const status = g ? g.status : (/completed/i.test(r.texto) ? 'completed' : null);
    if (status === 'completed') {
      const url = (g && g.results && (g.results.rawUrl || g.results.url)) || ((r.texto.match(/https?:\/\/\S+/) || [])[0]);
      if (!url) throw new ErroHiggsfieldMcp(`Job ${jobId} concluído sem URL de resultado`, r);
      return { status, url, generation: g };
    }
    if (['failed', 'error', 'nsfw', 'canceled', 'cancelled'].includes(status)) {
      throw new ErroHiggsfieldMcp(`Geração ${jobId} terminou com status ${status}${g && g.error ? `: ${JSON.stringify(g.error).slice(0, 200)}` : ''}`, g);
    }
    await dormir(5000);
  }
  throw new ErroHiggsfieldMcp(`Tempo esgotado aguardando o job ${jobId} (último status: ${ultimo ? ultimo.status : '?'})`);
}

function primeiroJobId(r) {
  const res = r.dados && Array.isArray(r.dados.results) ? r.dados.results[0] : null;
  if (res && res.id) return res.id;
  const m = String(r.texto || '').match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  return m ? m[1] : null;
}

// Se o MCP achar que o prompt parece um preset, repete pedindo geração literal
async function submeterLiteral(ferramenta, params) {
  let r = await executar(ferramenta, { params });
  const aviso = r.dados && r.dados.notice;
  if (aviso && aviso.type === 'preset_recommendation' && aviso.data && aviso.data.preset) {
    r = await executar(ferramenta, { params: { ...params, declined_preset_id: aviso.data.preset.id } });
  }
  if (r.dados && r.dados.unlim_choice) {
    r = await executar(ferramenta, { params: { ...params, use_unlim: false } });
  }
  return r;
}

async function custo(ferramenta, params) {
  const r = await executar(ferramenta, { params: { ...params, get_cost: true } });
  const m = String(r.texto || '').match(/(\d+)\s*credit/i);
  return { creditos: m ? Number(m[1]) : null, texto: r.texto };
}

// Quadro inicial 9:16 na identidade da marca
async function gerarImagem({ prompt, aspecto = '9:16', qualidade = 'high', referencias = [] }) {
  const params = { model: MODELO_IMAGEM, prompt, aspect_ratio: aspecto, quality: qualidade, count: 1, use_unlim: false };
  // Referências (job_id ou media_id de imagens já geradas): mantêm o mesmo layout entre as lâminas de um carrossel
  const refs = (referencias || []).filter(Boolean);
  if (refs.length) params.medias = refs.map((value) => ({ value, role: 'image_references' }));
  const r = await submeterLiteral('generate_image', params);
  const jobId = primeiroJobId(r);
  if (!jobId) throw new ErroHiggsfieldMcp(`generate_image não devolveu job: ${String(r.texto).slice(0, 200)}`);
  const fim = await aguardarJob(jobId, { maxMs: 5 * 60000 });
  return { url: fim.url, job_id: jobId };
}

// Importa uma imagem pública para usar como quadro inicial (quando o usuário informa URL)
async function importarImagem(url) {
  const r = await executar('media_import_url', { url });
  const id = (r.dados && (r.dados.media_id || r.dados.id)) || ((String(r.texto).match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i) || [])[1]);
  if (!id) throw new ErroHiggsfieldMcp(`media_import_url não devolveu media_id: ${String(r.texto).slice(0, 200)}`);
  return id;
}

// Anima o quadro (job_id da imagem gerada ou media_id importado)
async function gerarVideo({ prompt, imagemRef, modelo = MODELOS_VIDEO[0].id, aspecto = '9:16' }) {
  const m = modeloVideo(modelo);
  const params = { model: m.modeloId || m.id, prompt, aspect_ratio: aspecto, count: 1, use_unlim: false, ...m.params, medias: [{ value: imagemRef, role: 'start_image' }] };
  const r = await submeterLiteral('generate_video', params);
  const jobId = primeiroJobId(r);
  if (!jobId) throw new ErroHiggsfieldMcp(`generate_video não devolveu job: ${String(r.texto).slice(0, 200)}`);
  const fim = await aguardarJob(jobId, { maxMs: 20 * 60000 });
  return { url: fim.url, job_id: jobId, modelo: m.id };
}

async function saldo() {
  const r = await executar('balance', {});
  const m = String(r.texto || '').match(/Credits:\s*(\d+)/i);
  const p = String(r.texto || '').match(/Plan:\s*(\w+)/i);
  return { creditos: m ? Number(m[1]) : null, plano: p ? p[1] : null, texto: r.texto };
}

// ---------------------------------------------------------------
// TikTok (publicação direta pela conta conectada na Higgsfield)
// ---------------------------------------------------------------
const TIKTOK_TITULO_MAX = 150;

async function tiktokContas() {
  const r = await executar('tiktok_accounts', {});
  return (r.dados && r.dados.accounts) || [];
}
async function tiktokContaAtiva() {
  const contas = await tiktokContas();
  return contas.find((c) => c.status === 'active' && c.enabled !== false) || null;
}
async function tiktokConectar() {
  const r = await executar('tiktok_connect', {});
  const url = (r.dados && r.dados.authorize_url) || ((String(r.texto).match(/https?:\/\/\S+/) || [])[0]);
  if (!url) throw new ErroHiggsfieldMcp(`tiktok_connect não devolveu URL: ${String(r.texto).slice(0, 200)}`);
  return { url, connector_id: r.dados && r.dados.connector_id };
}
async function tiktokMusicas(connectorId) {
  const r = await executar('tiktok_music_trending', { connector_id: connectorId });
  return (r.dados && r.dados.tracks) || [];
}
// Escolhe uma trilha licenciada pelo "clima" pedido (tenso | calmo | energico) — sem repetir a última usada
function escolherMusica(tracks, clima, evitarNome) {
  const padroes = {
    tenso: /shadows|dark|documentary|suspense|noir|drive|resistance|titan/i,
    calmo: /jazz|voyage|hushed|espresso|acoustic|refreshing|breeze|soul/i,
    energico: /drive|power|flight|gotta|like it|diggin/i,
  };
  const re = padroes[clima] || padroes.calmo;
  const candidatos = tracks.filter((t) => re.test(t.name) && t.name !== evitarNome);
  return candidatos[0] || tracks.find((t) => t.name !== evitarNome) || tracks[0] || null;
}

// Publica um MP4 hospedado na Higgsfield no TikTok. Escolhas do usuário vêm do painel; confirmações são marcadas aqui
// porque o Isaac confirmou o formulário antes de chamar (a UI mostra a declaração do TikTok e o resumo das opções).
async function tiktokPublicarVideo({ videoUrl, titulo, privacidade = 'PUBLIC_TO_EVERYONE', comentarios = true, dueto = true, stitch = true, ia = true, musica = 'auto', clima = 'calmo', volumeMusica = 45, evitarMusica = null }) {
  const conta = await tiktokContaAtiva();
  if (!conta) throw new ErroHiggsfieldMcp('Nenhuma conta TikTok ativa na Higgsfield: conecte em Configurações.');
  const t = String(titulo || '').trim();
  if (!t) throw new ErroHiggsfieldMcp('Informe o título/legenda do TikTok.');
  if (t.length > TIKTOK_TITULO_MAX) throw new ErroHiggsfieldMcp(`Título com ${t.length} caracteres; o TikTok aceita até ${TIKTOK_TITULO_MAX} (contando hashtags).`);
  const prep = await executar('tiktok_prepare_publish', { connector_id: conta.connector_id, mode: 'DIRECT_POST', media_type: 'VIDEO', video_url: videoUrl, title: t });
  const sid = prep.dados && prep.dados.publish_session_id;
  if (!sid) throw new ErroHiggsfieldMcp(`Preparação falhou: ${String(prep.texto).slice(0, 300)}`);
  const opcoes = (prep.dados.privacy_level_options || []);
  const priv = opcoes.includes(privacidade) ? privacidade : (opcoes[0] || 'PUBLIC_TO_EVERYONE');
  let faixa = null;
  if (musica && musica !== 'nenhuma') {
    const tracks = await tiktokMusicas(conta.connector_id);
    faixa = musica === 'auto' ? escolherMusica(tracks, clima, evitarMusica) : (tracks.find((x) => x.id === musica) || null);
  }
  const corpo = {
    connector_id: conta.connector_id, publish_session_id: sid, mode: 'DIRECT_POST', media_type: 'VIDEO', title: t,
    privacy_level: priv, allow_comment: Boolean(comentarios), allow_duet: Boolean(dueto), allow_stitch: Boolean(stitch), is_aigc: Boolean(ia),
    commercial_content_disclosure: { enabled: true, your_brand: true, branded_content: false },
    user_confirmed: true, preview_confirmed: true, music_usage_confirmed: true, processing_notice_acknowledged: true,
    privacy_level_selected_by_user: true, interaction_settings_selected_by_user: true, commercial_content_disclosure_selected_by_user: true,
  };
  if (faixa) { corpo.music_sound_id = faixa.id; corpo.music_sound_volume = Number(volumeMusica) || 45; corpo.video_original_sound_volume = 0; }
  // Desde 19/09/2026 a Higgsfield exige que uma PESSOA revise e envie o formulário de publicação: tiktok_publish pede um
  // publish_token entregue só ao formulário ("Chat confirmations do not authorize publication"). É uma trava de consentimento
  // deliberada: o Radar NÃO a contorna. Quem chama trata `precisaHumano` e entrega o vídeo ao Isaac para publicar à mão.
  let pub;
  try { pub = await executar('tiktok_publish', corpo); }
  catch (e) {
    if (/publish_token|MCP Apps|publish-form widget/i.test(String(e.message))) { const err = new ErroHiggsfieldMcp('O TikTok (via Higgsfield) agora exige que uma pessoa revise e publique: publicação automática indisponível.'); err.precisaHumano = true; throw err; }
    throw e;
  }
  const publishId = pub.dados && pub.dados.publish_id;
  if (!publishId) throw new ErroHiggsfieldMcp(`Publicação não confirmada: ${String(pub.texto).slice(0, 300)}`);
  let status = 'SUBMETIDO';
  try {
    await dormir(6000);
    const st = await executar('tiktok_publish_status', { connector_id: conta.connector_id, publish_id: publishId });
    status = (st.dados && st.dados.status && (st.dados.status.status || st.dados.status)) || status;
  } catch { /* status vem depois */ }
  return { publish_id: publishId, status: String(status), musica: faixa ? `${faixa.name} — ${faixa.artist}` : null, conta: conta.name, privacidade: priv };
}
async function tiktokStatus(publishId) {
  const conta = await tiktokContaAtiva();
  if (!conta) throw new ErroHiggsfieldMcp('Nenhuma conta TikTok ativa');
  const st = await executar('tiktok_publish_status', { connector_id: conta.connector_id, publish_id: publishId });
  return (st.dados && st.dados.status && (st.dados.status.status || st.dados.status)) || st.texto;
}

function estado() {
  const t = obterConfigJson('hf_mcp_tokens');
  return {
    conectado: Boolean(t && t.access_token), expira_em: t ? new Date(t.expira_em).toISOString() : null, obtido_em: t ? t.obtido_em : null,
    tem_refresh: Boolean(t && t.refresh_token), client_id: obterConfig('hf_mcp_client_id') || null, url: MCP_URL, redirect: REDIRECT(),
  };
}

// Sobe um arquivo local (clipe real gravado pelo Isaac) e devolve { media_id, url } para publicar no Instagram/TikTok
async function enviarArquivo(caminho, contentType = 'video/mp4') {
  const fs = require('node:fs');
  const nome = require('node:path').basename(caminho);
  const r = await executar('media_upload', { filename: nome, content_type: contentType, method: 'upload_url' });
  const achar = (o, chaves) => {
    if (!o || typeof o !== 'object') return null;
    for (const k of chaves) if (o[k]) return o[k];
    for (const v of Object.values(o)) { const x = achar(v, chaves); if (x) return x; }
    return null;
  };
  const primeiroJson = (t) => { try { return JSON.parse(String(t).match(/\{[\s\S]*\}/)[0]); } catch { return null; } };
  const bruto = r.dados || primeiroJson(r.texto);
  const uploadUrl = achar(bruto, ['upload_url', 'uploadUrl']) || (String(r.texto).match(/https:\/\/\S+X-Amz-Signature=\S+/) || [])[0];
  const mediaId = achar(bruto, ['media_id', 'mediaId', 'id']) || (String(r.texto).match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i) || [])[1];
  if (!uploadUrl || !mediaId) throw new ErroHiggsfieldMcp(`media_upload sem upload_url/media_id: ${String(r.texto).slice(0, 300)}`);
  const bin = fs.readFileSync(caminho);
  const put = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': contentType }, body: bin, signal: AbortSignal.timeout(5 * 60000) });
  if (!put.ok) throw new ErroHiggsfieldMcp(`PUT do arquivo falhou: HTTP ${put.status}`);
  const c = await executar('media_confirm', { media_id: mediaId, type: contentType.startsWith('video') ? 'video' : 'image' });
  const brutoC = c.dados || primeiroJson(c.texto);
  const url = achar(brutoC, ['url', 'file_url', 'media_url', 'cdn_url']) || (String(c.texto).match(/https:\/\/[^\s"')]+\.(?:mp4|mov|png|jpe?g)/i) || [])[0];
  if (!url) throw new ErroHiggsfieldMcp(`media_confirm sem URL: ${String(c.texto).slice(0, 300)}`);
  return { media_id: mediaId, url };
}

module.exports = {
  enviarArquivo, iniciarLogin, concluirLogin, conectado, desconectar, listarFerramentas, executar, estado, ErroHiggsfieldMcp,
  gerarImagem, gerarVideo, importarImagem, aguardarJob, custo, saldo, MODELOS_VIDEO, MODELO_IMAGEM, modeloVideo,
  tiktokContas, tiktokContaAtiva, tiktokConectar, tiktokMusicas, tiktokPublicarVideo, tiktokStatus, TIKTOK_TITULO_MAX,
};
