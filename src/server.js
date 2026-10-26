'use strict';
// ============================================================
// Radar Instagram - WilPrintFlow - servidor web (Node.js puro)
// ============================================================
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const { db, inicializar, agora, obterConfig, definirConfig } = require('./db');
const ig = require('./instagram_api');
const leads = require('./leads');
const coleta = require('./coleta');
const relatorio = require('./relatorio');
const iaMod = require('./ia');
const demo = require('./demo');
const conteudo = require('./conteudo');
const higgsfield = require('./higgsfield');
const agente = require('./agente');
const trialsMod = require('./trials');
const navegador = require('./navegador');
const hfMcp = require('./higgsfield_mcp');
const ponte = require('./ponte');
const orcamento = require('./orcamento');
const tiktokNegocio = require('./tiktok_negocio');
const tiktokMetricas = require('./tiktok_metricas');
const relatorioSemanal = require('./relatorio_semanal');
const funilMod = require('./funil');
const appMetricas = require('./app_metricas');
const fontes = require('./fontes');
const robos = require('./robos');
const gil = require('./gil');
const reuniao = require('./reuniao');
const jevMod = require('./jev');
const grafoMod = require('./grafo');
const fabrica = require('./fabrica_reels');
const telegram = require('./telegram');
const telegramAcoes = require('./telegram_acoes');
const atividades = require('./atividades');
const videoDiario = require('./video_diario');
const carrossel = require('./carrossel');
const carrosselSemanal = require('./carrossel_semanal');
const reelsTeste = require('./reels_teste');
fabrica.semear();

inicializar();
carrossel.migrar();
carrossel.sanear();

const PUBLICO = path.join(config.raiz, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

class ErroHttp extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const parseJson = (t, padrao = null) => { try { return JSON.parse(t); } catch { return padrao; } };
const jsonArr = (t) => parseJson(t, []) || [];

// ---------------------------------------------------------------
// Roteador
// ---------------------------------------------------------------
const rotas = [];
function rota(metodo, padrao, handler) {
  const re = new RegExp(`^${padrao.replace(/:(\w+)/g, '(?<$1>[^/]+)')}/?$`);
  rotas.push({ metodo, re, handler });
}

function modoAtual() {
  if (ig.configurado()) return 'REAL';
  if (obterConfig('modo_demo') === '1') return 'DEMO';
  return 'NAO_CONFIGURADO';
}

function status() {
  const perfil = parseJson(obterConfig('perfil_json'), null);
  const expira = obterConfig('token_expira_em') || null;
  const msRestantes = expira ? Date.parse(expira) - Date.now() : null;
  const dias = msRestantes === null ? null : Math.floor(msRestantes / 86400000);
  const horas = msRestantes === null ? null : Math.max(0, Math.floor(msRestantes / 3600000));
  const ultima = db.prepare('SELECT * FROM coletas ORDER BY id DESC LIMIT 1').get() || null;
  const rel = relatorio.gerar(7);
  const pend = db.prepare('SELECT COUNT(*) n FROM interacoes WHERE respondido=0').get().n;
  const quentes = db.prepare("SELECT COUNT(*) n FROM leads WHERE status='NOVO' AND (classificacao='QUENTE' OR ia_classificacao='QUENTE')").get().n;
  const postsNovos = db.prepare('SELECT COUNT(*) n FROM posts_hashtag WHERE visto=0 AND score_icp>=35').get().n;
  const total = db.prepare('SELECT COUNT(*) n FROM leads').get().n;
  return {
    modo: modoAtual(),
    api_modo: config.meta.modoApi,
    versao_api: config.meta.versao,
    conectado: ig.configurado(),
    conta: {
      username: obterConfig('ig_username') || (perfil && perfil.username) || null,
      ig_id: ig.igUserId() || null,
      pagina: obterConfig('ig_pagina') || null,
      perfil,
    },
    token: { configurado: Boolean(ig.tokenAtual()), expira_em: expira, dias_restantes: dias, horas_restantes: horas, validado_em: obterConfig('token_validado_em') || null, tem_app_creds: Boolean(ig.appId() && ig.appSecret()) },
    ultima_coleta: ultima ? { ...ultima, resumo: parseJson(ultima.resumo, {}) } : null,
    coleta_em_execucao: coleta.estado(),
    agendador: { intervalo_min: config.coleta.intervaloMin, ativo: Boolean(agendador), proxima_em: proximaColeta },
    ia: { disponivel: iaMod.disponivel(), motivo: iaMod.motivoIndisponivel(), modelo: config.ia.modelo },
    higgsfield: { disponivel: higgsfield.disponivel(), motivo: higgsfield.motivoIndisponivel(), modelo: config.higgsfield.modelo },
    limites: { hashtags_7d: coleta.hashtagsUsadas7d(), chamadas_hoje: db.prepare("SELECT COALESCE(SUM(chamadas),0) n FROM api_uso WHERE data=date('now')").get().n },
    contadores: {
      leads: total, leads_quentes_novos: quentes, interacoes_pendentes: pend, posts_quentes_nao_vistos: postsNovos,
      publicacoes_agendadas: db.prepare("SELECT COUNT(*) n FROM publicacoes WHERE status IN ('AGENDADO','PUBLICANDO')").get().n,
      conversas_nao_lidas: db.prepare('SELECT COALESCE(SUM(nao_lidas),0) n FROM conversas').get().n,
      videos_gerando: db.prepare("SELECT COUNT(*) n FROM videos WHERE status='GERANDO'").get().n,
      videos_prontos: db.prepare("SELECT COUNT(*) n FROM videos WHERE status='PRONTO' AND publicacao_id IS NULL").get().n,
    },
    mensagens_disponiveis: mensagensDisponiveis,
    alertas: rel.alertas,
  };
}

// ---------------------------------------------------------------
// API - status, dashboard
// ---------------------------------------------------------------
rota('GET', '/api/status', () => status());

rota('GET', '/api/dashboard', ({ query }) => {
  const dias = Math.min(Math.max(7, Number(query.dias) || 30), 90);
  const snaps = db.prepare('SELECT * FROM conta_snapshots WHERE data > date(\'now\', ?) ORDER BY data').all(`-${dias} days`);
  // Os cartões da visão geral são sempre de 7 dias; o seletor de período só muda os gráficos
  const rel = relatorio.gerar(7);
  const midias = db.prepare(`SELECT *, (COALESCE(curtidas,0) + COALESCE(comentarios,0)*3 + COALESCE(salvos,0)*2 + COALESCE(compartilhamentos,0)*3) AS engajamento
    FROM midias ORDER BY publicado_em DESC LIMIT 25`).all();
  return {
    snapshots: snaps,
    atual: snaps.at(-1) || null,
    audiencia: rel.audiencia,
    top_midias: [...midias].sort((a, b) => b.engajamento - a.engajamento).slice(0, 5),
    midias,
    perfil: parseJson(obterConfig('perfil_json'), null),
  };
});

rota('GET', '/api/midias', () => db.prepare('SELECT * FROM midias ORDER BY publicado_em DESC').all());

// ---------------------------------------------------------------
// API - hashtags e posts
// ---------------------------------------------------------------
rota('GET', '/api/hashtags', () => db.prepare(`SELECT h.*,
    (SELECT COUNT(*) FROM posts_hashtag p WHERE p.hashtag_id=h.id AND p.coletado_em >= datetime('now','-1 day')) AS novos_24h,
    (SELECT COUNT(*) FROM posts_hashtag p WHERE p.hashtag_id=h.id AND p.visto=0 AND p.score_icp>=35) AS quentes_nao_vistos
  FROM hashtags h ORDER BY h.ativa DESC, h.posts_quentes DESC, h.tag`).all());

rota('POST', '/api/hashtags', ({ body }) => {
  const tag = leads.normalizar(body.tag).replace(/^#/, '').replace(/\s+/g, '');
  if (!tag) throw new ErroHttp(400, 'Informe a hashtag');
  db.prepare('INSERT OR IGNORE INTO hashtags(tag, criado_em) VALUES(?, ?)').run(tag, agora());
  return db.prepare('SELECT * FROM hashtags WHERE tag=?').get(tag);
});
rota('PATCH', '/api/hashtags/:id', ({ params, body }) => {
  if (body.ativa !== undefined) db.prepare('UPDATE hashtags SET ativa=? WHERE id=?').run(body.ativa ? 1 : 0, params.id);
  return db.prepare('SELECT * FROM hashtags WHERE id=?').get(params.id);
});
rota('DELETE', '/api/hashtags/:id', ({ params }) => {
  db.prepare('DELETE FROM hashtags WHERE id=?').run(params.id);
  return { ok: true };
});

rota('GET', '/api/posts', ({ query }) => {
  const cond = [];
  const vals = [];
  if (query.hashtag_id) { cond.push('p.hashtag_id=?'); vals.push(Number(query.hashtag_id)); }
  if (query.min_score) { cond.push('p.score_icp>=?'); vals.push(Number(query.min_score)); }
  if (query.apenas_novos === '1') cond.push('p.visto=0');
  if (query.q) { cond.push('p.legenda LIKE ?'); vals.push(`%${query.q}%`); }
  const limite = Math.min(Number(query.limite) || 100, 500);
  const itens = db.prepare(`SELECT p.*, h.tag, l.username AS lead_username, l.status AS lead_status
    FROM posts_hashtag p JOIN hashtags h ON h.id=p.hashtag_id LEFT JOIN leads l ON l.id=p.lead_id
    ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''}
    ORDER BY p.score_icp DESC, p.publicado_em DESC LIMIT ?`).all(...vals, limite);
  return itens.map((p) => ({ ...p, termos: jsonArr(p.termos), mencoes: jsonArr(p.mencoes) }));
});
rota('PATCH', '/api/posts/:id', ({ params, body }) => {
  if (body.visto !== undefined) db.prepare('UPDATE posts_hashtag SET visto=? WHERE id=?').run(body.visto ? 1 : 0, params.id);
  return { ok: true };
});
// Repontua todos os posts coletados com as regras atuais do ICP
function recalcularPosts() {
  const icp = leads.obterIcp();
  const posts = db.prepare('SELECT id, legenda FROM posts_hashtag').all();
  const up = db.prepare('UPDATE posts_hashtag SET score_icp=?, termos=? WHERE id=?');
  for (const p of posts) {
    const r = leads.pontuarPost(p.legenda || '', icp);
    up.run(r.score, JSON.stringify(r.termos), p.id);
  }
  db.prepare('UPDATE hashtags SET posts_quentes=(SELECT COUNT(*) FROM posts_hashtag WHERE hashtag_id=hashtags.id AND score_icp>=?)')
    .run(icp.limiares.morno);
  return posts.length;
}
rota('POST', '/api/posts/recalcular', () => ({ recalculados: recalcularPosts() }));
rota('POST', '/api/posts/marcar-vistos', ({ body }) => {
  const r = body.hashtag_id
    ? db.prepare('UPDATE posts_hashtag SET visto=1 WHERE hashtag_id=?').run(Number(body.hashtag_id))
    : db.prepare('UPDATE posts_hashtag SET visto=1').run();
  return { atualizados: r.changes };
});
// Cria um lead a partir de um post público (o operador informa o @ do autor)
rota('POST', '/api/posts/:id/lead', ({ params, body }) => {
  const post = db.prepare('SELECT p.*, h.tag FROM posts_hashtag p JOIN hashtags h ON h.id=p.hashtag_id WHERE p.id=?').get(params.id);
  if (!post) throw new ErroHttp(404, 'Post não encontrado');
  const lead = leads.registrarLead({ username: body.username, origem: 'hashtag', origemDetalhe: `#${post.tag}`, textoOrigem: post.legenda });
  if (!lead) throw new ErroHttp(400, 'Username inválido');
  db.prepare('UPDATE posts_hashtag SET lead_id=?, visto=1 WHERE id=?').run(lead.id, post.id);
  return lead;
});

// ---------------------------------------------------------------
// API - interações
// ---------------------------------------------------------------
rota('GET', '/api/interacoes', ({ query }) => {
  const cond = [];
  if (query.pendentes === '1') cond.push('i.respondido=0');
  if (query.tipo) cond.push(`i.tipo='${String(query.tipo).replace(/[^a-z]/g, '')}'`);
  const limite = Math.min(Number(query.limite) || 100, 500);
  return db.prepare(`SELECT i.*, l.score AS lead_score, l.classificacao AS lead_classificacao, l.status AS lead_status, l.ia_classificacao AS lead_ia
    FROM interacoes i LEFT JOIN leads l ON l.id=i.lead_id
    ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''} ORDER BY i.ocorrido_em DESC LIMIT ?`).all(limite);
});
rota('PATCH', '/api/interacoes/:id', ({ params, body }) => {
  if (body.respondido !== undefined) db.prepare('UPDATE interacoes SET respondido=? WHERE id=?').run(body.respondido ? 1 : 0, params.id);
  return db.prepare('SELECT * FROM interacoes WHERE id=?').get(params.id);
});
rota('POST', '/api/interacoes/:id/responder', async ({ params, body }) => {
  const it = db.prepare('SELECT * FROM interacoes WHERE id=?').get(params.id);
  if (!it) throw new ErroHttp(404, 'Interação não encontrada');
  if (it.tipo !== 'comentario') throw new ErroHttp(400, 'Só comentários podem ser respondidos pela API');
  const texto = String(body.texto || '').trim();
  if (!texto) throw new ErroHttp(400, 'Informe o texto da resposta');
  let resultado = { simulado: true };
  if (modoAtual() === 'REAL') resultado = await ig.responderComentario(it.id, texto);
  db.prepare('UPDATE interacoes SET respondido=1, resposta=? WHERE id=?').run(texto, it.id);
  if (it.lead_id) leads.atualizarLead(it.lead_id, { contato: `Resposta ao comentário: "${texto}"`, status: undefined });
  return { ok: true, resultado };
});

// ---------------------------------------------------------------
// API - leads
// ---------------------------------------------------------------
rota('GET', '/api/leads', ({ query }) => {
  const cond = [];
  const vals = [];
  if (query.status) { cond.push('status=?'); vals.push(String(query.status).toUpperCase()); }
  if (query.classificacao) { cond.push("(classificacao=? OR ia_classificacao=?)"); vals.push(String(query.classificacao).toUpperCase(), String(query.classificacao).toUpperCase()); }
  if (query.origem) { cond.push('origem=?'); vals.push(query.origem); }
  if (query.q) { cond.push('(username LIKE ? OR nome LIKE ? OR biografia LIKE ?)'); const q = `%${query.q}%`; vals.push(q, q, q); }
  const ordem = { score: 'COALESCE(ia_score, score) DESC', recentes: 'criado_em DESC', seguidores: 'seguidores DESC', atualizados: 'atualizado_em DESC' }[query.ordem] || 'COALESCE(ia_score, score) DESC';
  const itens = db.prepare(`SELECT * FROM leads ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''} ORDER BY ${ordem} LIMIT 500`).all(...vals);
  const porStatus = {};
  for (const r of db.prepare('SELECT status, COUNT(*) n FROM leads GROUP BY status').all()) porStatus[r.status] = r.n;
  return { itens: itens.map((l) => ({ ...l, sinais: jsonArr(l.sinais), posts_recentes: undefined })), total: itens.length, por_status: porStatus };
});
rota('GET', '/api/leads/:id', ({ params }) => {
  const lead = leads.obterLead(Number(params.id));
  if (!lead) throw new ErroHttp(404, 'Lead não encontrado');
  return {
    lead: { ...lead, sinais: jsonArr(lead.sinais), posts_recentes: jsonArr(lead.posts_recentes) },
    historico: db.prepare('SELECT * FROM lead_historico WHERE lead_id=? ORDER BY id DESC LIMIT 50').all(lead.id),
    interacoes: db.prepare('SELECT * FROM interacoes WHERE lead_id=? ORDER BY ocorrido_em DESC LIMIT 20').all(lead.id),
    posts: db.prepare('SELECT p.*, h.tag FROM posts_hashtag p JOIN hashtags h ON h.id=p.hashtag_id WHERE p.lead_id=? ORDER BY p.score_icp DESC LIMIT 20').all(lead.id),
  };
});
rota('POST', '/api/leads', ({ body }) => {
  const lead = leads.registrarLead({ username: body.username, origem: 'manual', origemDetalhe: body.origem_detalhe || null, dados: { nome: body.nome, biografia: body.biografia, site: body.site } });
  if (!lead) throw new ErroHttp(400, 'Username inválido');
  if (body.observacoes) leads.atualizarLead(lead.id, { observacoes: body.observacoes });
  return leads.obterLead(lead.id);
});
rota('PATCH', '/api/leads/:id', ({ params, body }) => {
  const lead = leads.atualizarLead(Number(params.id), body);
  if (!lead) throw new ErroHttp(404, 'Lead não encontrado');
  return lead;
});
rota('DELETE', '/api/leads/:id', ({ params }) => {
  db.prepare('DELETE FROM leads WHERE id=?').run(Number(params.id));
  return { ok: true };
});
rota('POST', '/api/leads/recalcular', () => ({ recalculados: leads.recalcularTodos(), posts: recalcularPosts() }));
rota('POST', '/api/leads/:id/enriquecer', async ({ params }) => {
  if (modoAtual() !== 'REAL') throw new ErroHttp(400, 'Conecte a conta Instagram para consultar a API');
  return coleta.enriquecerLead(Number(params.id));
});
rota('POST', '/api/leads/:id/ia', async ({ params }) => {
  if (!iaMod.disponivel()) throw new ErroHttp(400, iaMod.motivoIndisponivel());
  return coleta.classificarLeadIa(Number(params.id));
});
rota('POST', '/api/leads/:id/abordagem', async ({ params, body }) => {
  if (!iaMod.disponivel()) throw new ErroHttp(400, iaMod.motivoIndisponivel());
  const lead = leads.obterLead(Number(params.id));
  if (!lead) throw new ErroHttp(404, 'Lead não encontrado');
  const texto = await iaMod.mensagemAbordagem(lead, body.contexto || '');
  db.prepare('UPDATE leads SET ia_abordagem=?, atualizado_em=? WHERE id=?').run(texto, agora(), lead.id);
  return { abordagem: texto };
});

// ---------------------------------------------------------------
// API - ICP e configuração
// ---------------------------------------------------------------
rota('GET', '/api/icp', () => leads.obterIcp());
rota('PUT', '/api/icp', ({ body }) => leads.salvarIcp(body));
rota('POST', '/api/icp/restaurar', () => leads.restaurarIcpPadrao());

function mascarar(t) { return t ? `${t.slice(0, 6)}…${t.slice(-4)} (${t.length} caracteres)` : null; }
rota('GET', '/api/config', () => ({
  api_modo: config.meta.modoApi,
  versao: config.meta.versao,
  token_mascarado: mascarar(ig.tokenAtual()),
  token_origem: obterConfig('meta_token') ? 'painel' : (config.meta.token ? '.env' : null),
  tem_app_creds: Boolean(ig.appId() && ig.appSecret()),
  app_id: ig.appId() || null,
  ig_user_id: ig.igUserId() || null,
  ig_username: obterConfig('ig_username') || null,
  pagina: obterConfig('ig_pagina') || null,
  token_expira_em: obterConfig('token_expira_em') || null,
  token_validado_em: obterConfig('token_validado_em') || null,
  intervalo_min: config.coleta.intervaloMin,
  webhook: { configurado: Boolean(config.meta.webhookVerifyToken), caminho: '/webhook/instagram' },
  ia: { disponivel: iaMod.disponivel(), motivo: iaMod.motivoIndisponivel(), modelo: config.ia.modelo },
  higgsfield: { disponivel: higgsfield.disponivel(), motivo: higgsfield.motivoIndisponivel(), modelo: config.higgsfield.modelo, origem: obterConfig('hf_credenciais') ? 'painel' : (config.higgsfield.credenciais ? '.env' : null), mascarado: (() => { const c = higgsfield.credenciais(); return c ? c.slice(0, 6) + '…' + c.slice(-4) : null; })() },
  modo: modoAtual(),
  banco: config.bancoDados,
  // Só se há senha e o tamanho: nem pedaço dela sai daqui.
  app_metricas: { configurado: appMetricas.configurado(), url: appMetricas.url(), url_padrao: appMetricas.URL_PADRAO, tamanho_senha: appMetricas.token().length || null },
}));
rota('GET', '/api/config/contas', async ({ query }) => ig.descobrirContas(query.token || undefined));
rota('POST', '/api/config/token', async ({ body }) => {
  const r = await ig.configurarConta({ token: body.token, igId: body.ig_id });
  if (obterConfig('modo_demo') === '1') {
    // sai do modo demonstração: limpa os dados fictícios
    demo.limpar();
  }
  return r;
});
rota('POST', '/api/config/token/validar', async ({ body }) => ig.validarToken(body.token || undefined));
rota('POST', '/api/config/token/renovar', async () => {
  const novo = await ig.renovarToken();
  definirConfig('meta_token', novo.access_token);
  definirConfig('token_expira_em', new Date(Date.now() + (novo.expires_in || 60 * 86400) * 1000).toISOString());
  definirConfig('token_validado_em', agora());
  return { ok: true, expira_em: obterConfig('token_expira_em') };
});
// Segredo do app colado na tela Configurações: salva e converte o token atual em longa duração
rota('POST', '/api/config/app', async ({ body }) => {
  if (body.app_id) definirConfig('meta_app_id', String(body.app_id).trim());
  if (body.app_secret) definirConfig('meta_app_secret', String(body.app_secret).trim());
  let renovado = null;
  if (ig.tokenAtual() && ig.appId() && ig.appSecret() && body.renovar !== false) {
    try {
      const novo = await ig.renovarToken();
      definirConfig('meta_token', novo.access_token);
      definirConfig('page_token', '');
      definirConfig('token_expira_em', new Date(Date.now() + (novo.expires_in || 60 * 86400) * 1000).toISOString());
      definirConfig('token_validado_em', agora());
      const val = await ig.validarToken(novo.access_token);
      if (val.expira_em) definirConfig('token_expira_em', val.expira_em);
      renovado = { ok: true, expira_em: obterConfig('token_expira_em') };
    } catch (e) {
      renovado = { ok: false, erro: e.message };
    }
  }
  return { ok: true, tem_app_creds: Boolean(ig.appId() && ig.appSecret()), renovado };
});
rota('DELETE', '/api/config/app', () => {
  db.prepare("DELETE FROM config WHERE chave IN ('meta_app_id','meta_app_secret')").run();
  return { ok: true };
});
// Credenciais da Higgsfield coladas na tela Configurações
rota('POST', '/api/config/higgsfield', async ({ body }) => {
  const cred = String(body.credenciais || '').trim();
  if (!/^[^s:]+:[^s:]+$/.test(cred)) throw new ErroHttp(400, 'Formato esperado: KEY_ID:KEY_SECRET (duas partes separadas por dois-pontos, sem espaços).');
  definirConfig('hf_credenciais', cred);
  // teste leve: só confirma que o SDK aceita as credenciais (sem gastar créditos)
  return { ok: true, disponivel: higgsfield.disponivel(), motivo: higgsfield.motivoIndisponivel() };
});
rota('DELETE', '/api/config/higgsfield', () => {
  db.prepare("DELETE FROM config WHERE chave='hf_credenciais'").run();
  return { ok: true };
});
// App WilPrintFlow: senha da função radar-metricas (trials e assinaturas no topo da Visão geral).
// Salva e já testa; a senha nunca volta nas respostas.
rota('POST', '/api/config/app-metricas', async ({ body }) => {
  if (body.url !== undefined) {
    const u = String(body.url || '').trim();
    if (u && !/^https:\/\/\S+$/.test(u)) throw new ErroHttp(400, 'O endereço precisa começar com https://');
    definirConfig('app_metricas_url', u === appMetricas.URL_PADRAO ? '' : u);
  }
  if (body.token !== undefined) {
    const t = String(body.token || '').trim();
    if (t.length < 24 || /\s/.test(t)) throw new ErroHttp(400, 'Senha inválida: use pelo menos 24 caracteres, sem espaços (o botão Gerar cria uma de 43).');
    definirConfig('app_metricas_token', t);
  }
  try { await appMetricas.atualizar(); return { ok: true, teste: { ok: true } }; }
  catch (e) { return { ok: true, teste: { ok: false, erro: e.message } }; }
});
rota('DELETE', '/api/config/app-metricas', () => {
  db.prepare("DELETE FROM config WHERE chave IN ('app_metricas_token','app_metricas_url','app_metricas_ultimo','app_metricas_erro')").run();
  return { ok: true };
});
rota('GET', '/api/app-metricas', ({ query }) => appMetricas.resumo({ dias: Math.min(365, Math.max(1, Number(query.dias) || 30)) }));
rota('POST', '/api/app-metricas/atualizar', async ({ query }) => {
  try { await appMetricas.atualizar(); } catch (e) { throw new ErroHttp(502, e.message); }
  return appMetricas.resumo({ dias: Math.min(365, Math.max(1, Number(query.dias) || 30)) });
});
rota('DELETE', '/api/config/token', () => {
  db.prepare("DELETE FROM config WHERE chave IN ('meta_token','ig_user_id','ig_username','ig_pagina','token_expira_em','token_validado_em')").run();
  return { ok: true };
});

// ---------------------------------------------------------------
// API - coleta, relatório, publicação, demo
// ---------------------------------------------------------------
rota('POST', '/api/coletar', ({ body }) => {
  const tipo = body.tipo || 'completa';
  if (modoAtual() !== 'REAL') throw new ErroHttp(400, 'Conecte a conta Instagram (Configurações) antes de coletar.');
  if (coleta.estado()) throw new ErroHttp(409, 'Já existe uma coleta em execução.');
  // roda em segundo plano; o painel acompanha por /api/status
  coleta.executar(tipo).catch((e) => console.error('[coleta]', e.message));
  return { iniciada: true, tipo };
});
rota('GET', '/api/coletas', () => db.prepare('SELECT * FROM coletas ORDER BY id DESC LIMIT 30').all()
  .map((c) => ({ ...c, resumo: parseJson(c.resumo, {}) })));

rota('GET', '/api/relatorio', ({ query }) => relatorio.gerar(Number(query.dias) || 7));
rota('POST', '/api/relatorio/ia', async ({ body }) => {
  if (!iaMod.disponivel()) throw new ErroHttp(400, iaMod.motivoIndisponivel());
  const rel = relatorio.gerar(Number(body.dias) || 7);
  return { resumo: await iaMod.resumoExecutivo(rel) };
});

rota('POST', '/api/publicar', async ({ body }) => {
  if (modoAtual() !== 'REAL') throw new ErroHttp(400, 'Conecte a conta Instagram para publicar.');
  if (!/^https?:\/\//.test(String(body.imagem_url || ''))) throw new ErroHttp(400, 'Informe a URL pública da imagem (JPEG).');
  return ig.publicarImagem({ imagemUrl: body.imagem_url, legenda: body.legenda || '' });
});

rota('POST', '/api/demo/semear', () => {
  if (ig.configurado()) throw new ErroHttp(400, 'A conta real está conectada; desconecte o token antes de carregar a demonstração.');
  return demo.semear();
});
rota('POST', '/api/demo/limpar', () => { demo.limpar(); return { ok: true }; });

// ---------------------------------------------------------------
// API - publicações (agendar, testar container, publicar)
// ---------------------------------------------------------------
const obterPublicacao = (id) => db.prepare('SELECT * FROM publicacoes WHERE id=?').get(Number(id));
const dadosContainer = (p) => ({ tipo: p.tipo, imagemUrl: p.imagem_url, videoUrl: p.video_url, legenda: p.legenda, teste: p.teste || null });
// Carrossel: lista de URLs (array, JSON ou texto separado por espaço/linha/vírgula), na ordem das lâminas
function listaImagens(v) {
  if (Array.isArray(v)) return v.map((u) => String(u).trim()).filter(Boolean);
  const t = String(v || '').trim();
  if (!t) return [];
  if (t.startsWith('[')) { try { return listaImagens(JSON.parse(t)); } catch { /* cai no texto */ } }
  return t.split(/[\s,]+/).map((u) => u.trim()).filter(Boolean);
}
const imagensDe = (p) => listaImagens(p.imagens);
function validarImagensCarrossel(urls) {
  if (urls.length < ig.CARROSSEL_MIN || urls.length > ig.CARROSSEL_MAX) throw new ErroHttp(400, `Carrossel precisa de ${ig.CARROSSEL_MIN} a ${ig.CARROSSEL_MAX} imagens; recebi ${urls.length}.`);
  const ruins = urls.filter((u) => !/^https:\/\//.test(u));
  if (ruins.length) throw new ErroHttp(400, `A Meta baixa as imagens por HTTPS; estas não servem: ${ruins.join(', ')}`);
}

rota('GET', '/api/publicacoes', () => db.prepare(`SELECT * FROM publicacoes ORDER BY
    CASE status WHEN 'PUBLICANDO' THEN 0 WHEN 'AGENDADO' THEN 1 WHEN 'RASCUNHO' THEN 2 WHEN 'ERRO' THEN 3 ELSE 4 END,
    COALESCE(publicado_em, agendar_para, criado_em) DESC`).all());
rota('GET', '/api/publicacoes/limite', async () => {
  if (modoAtual() !== 'REAL') return { usado: null, total: 100, janela_horas: 24 };
  return ig.limitePublicacao();
});
rota('GET', '/api/publicacoes/sugerir-legenda', ({ query }) => conteudo.sugerirLegenda(query.i || 0));
rota('POST', '/api/publicacoes', ({ body }) => {
  const tipo = body.tipo === 'REELS' ? 'REELS' : body.tipo === 'CAROUSEL' ? 'CAROUSEL' : 'IMAGE';
  const imagens = tipo === 'CAROUSEL' ? listaImagens(body.imagens) : [];
  if (tipo === 'CAROUSEL') validarImagensCarrossel(imagens);
  if (tipo === 'IMAGE' && !/^https?:\/\//.test(String(body.imagem_url || ''))) throw new ErroHttp(400, 'Informe a URL pública da imagem (JPEG).');
  if (tipo === 'REELS' && !/^https?:\/\//.test(String(body.video_url || ''))) throw new ErroHttp(400, 'Informe a URL pública do vídeo (MP4).');
  const legenda = String(body.legenda || '');
  if (legenda.length > 2200) throw new ErroHttp(400, 'Legenda acima de 2.200 caracteres.');
  // Legenda corrompida nunca vai ao ar (18/09/2026: um Reel saiu com "produ??o" e "??" no lugar dos emojis)
  if (/�/.test(legenda)) throw new ErroHttp(400, 'Legenda com caracteres corrompidos: reenvie em UTF-8.');
  if (legenda.includes('??')) throw new ErroHttp(400, 'Legenda com "??" - sinal de acento ou emoji perdido na codificacao. Reenvie em UTF-8.');
  const agendar = body.agendar_para ? new Date(body.agendar_para).toISOString() : null;
  const status = body.status === 'RASCUNHO' || !agendar ? 'RASCUNHO' : 'AGENDADO';
  const r = db.prepare(`INSERT INTO publicacoes(tipo, imagem_url, video_url, imagens, legenda, agendar_para, status, criado_em, atualizado_em)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(tipo, tipo === 'CAROUSEL' ? imagens[0] : (body.imagem_url || null), body.video_url || null,
    tipo === 'CAROUSEL' ? JSON.stringify(imagens) : null, legenda, agendar, status, agora(), agora());
  return obterPublicacao(r.lastInsertRowid);
});
rota('PATCH', '/api/publicacoes/:id', ({ params, body }) => {
  const p = obterPublicacao(params.id);
  if (!p) throw new ErroHttp(404, 'Publicação não encontrada');
  if (p.status === 'PUBLICADO') throw new ErroHttp(400, 'Publicação já feita; não pode ser alterada.');
  const sets = []; const vals = [];
  for (const k of ['legenda', 'imagem_url', 'video_url']) if (body[k] !== undefined) { sets.push(`${k}=?`); vals.push(body[k] || null); }
  if (body.imagens !== undefined && p.tipo === 'CAROUSEL') {
    const imgs = listaImagens(body.imagens); validarImagensCarrossel(imgs);
    sets.push('imagens=?', 'imagem_url=?', 'container_id=NULL', 'container_status=NULL'); vals.push(JSON.stringify(imgs), imgs[0]);
  }
  if (body.agendar_para !== undefined) { sets.push('agendar_para=?'); vals.push(body.agendar_para ? new Date(body.agendar_para).toISOString() : null); }
  if (body.status !== undefined) {
    const s = String(body.status).toUpperCase();
    if (!['RASCUNHO', 'AGENDADO', 'CANCELADO', 'PARA_APP'].includes(s)) throw new ErroHttp(400, 'Status inválido');
    if (s === 'AGENDADO' && !(body.agendar_para || p.agendar_para)) throw new ErroHttp(400, 'Defina data e hora para agendar');
    sets.push('status=?'); vals.push(s);
    if (s !== 'ERRO') { sets.push('erro=NULL'); }
  }
  if (sets.length) { sets.push('atualizado_em=?'); vals.push(agora(), Number(params.id)); db.prepare(`UPDATE publicacoes SET ${sets.join(', ')} WHERE id=?`).run(...vals); }
  return obterPublicacao(params.id);
});
rota('DELETE', '/api/publicacoes/:id', ({ params }) => { db.prepare('DELETE FROM publicacoes WHERE id=?').run(Number(params.id)); return { ok: true }; });

// Fluxo "pelo app": o Radar entrega MP4 + legenda; o Isaac posta no app do Instagram com áudio em alta
// (a Graph API não anexa áudio da biblioteca do Instagram). Depois ele cola o link e a publicação fecha como PUBLICADO.
rota('GET', '/api/rede', () => {
  const os = require('node:os');
  const ips = [];
  for (const lista of Object.values(os.networkInterfaces())) for (const i of lista || []) if (i.family === 'IPv4' && !i.internal) ips.push(i.address);
  return { ips, porta: config.porta };
});
rota('POST', '/api/publicacoes/:id/publicado-no-app', ({ params, body }) => {
  const p = obterPublicacao(params.id);
  if (!p) throw new ErroHttp(404, 'Publicação não encontrada');
  if (p.status === 'PUBLICADO') throw new ErroHttp(400, 'Já marcada como publicada.');
  const link = String(body.permalink || '').trim();
  if (link && !/^https?:\/\/(www\.)?instagram\.com\//.test(link)) throw new ErroHttp(400, 'Cole o link do Reel no Instagram (instagram.com/reel/…).');
  db.prepare("UPDATE publicacoes SET status='PUBLICADO', permalink=?, container_status='APP', erro=NULL, publicado_em=?, atualizado_em=? WHERE id=?")
    .run(link || null, agora(), agora(), p.id);
  return obterPublicacao(p.id);
});

// Cria o container na Meta e consulta o status, sem publicar: valida URL, formato e legenda
rota('POST', '/api/publicacoes/:id/testar', async ({ params }) => {
  if (modoAtual() !== 'REAL') throw new ErroHttp(400, 'Conecte a conta Instagram para testar.');
  const p = obterPublicacao(params.id);
  if (!p) throw new ErroHttp(404, 'Publicação não encontrada');
  if (p.tipo === 'CAROUSEL') {
    // Cria as lâminas e o álbum na Meta (vale 24 h) sem publicar
    const prep = await ig.prepararCarrossel({ imagens: imagensDe(p), legenda: p.legenda });
    db.prepare('UPDATE publicacoes SET container_id=?, container_status=?, erro=NULL, atualizado_em=? WHERE id=?').run(prep.container, 'FINISHED', agora(), p.id);
    return { container_id: prep.container, filhos: prep.filhos.length, status_code: 'FINISHED', publicado: false };
  }
  const cid = await ig.criarContainer(dadosContainer(p));
  await new Promise((r) => setTimeout(r, 2500));
  const s = await ig.statusContainer(cid);
  db.prepare('UPDATE publicacoes SET container_id=?, container_status=?, erro=NULL, atualizado_em=? WHERE id=?').run(cid, s.status_code, agora(), p.id);
  return { container_id: cid, ...s, publicado: false };
});

async function publicarAgora(id) {
  const p = obterPublicacao(id);
  if (!p) throw new ErroHttp(404, 'Publicação não encontrada');
  if (p.status === 'PUBLICADO') throw new ErroHttp(400, 'Esta publicação já foi feita.');
  if (modoAtual() !== 'REAL') throw new ErroHttp(400, 'Conecte a conta Instagram para publicar.');
  db.prepare("UPDATE publicacoes SET status='PUBLICANDO', tentativas=tentativas+1, atualizado_em=? WHERE id=?").run(agora(), p.id);
  try {
    let cid = p.container_id;
    // Container de carrossel expira em 24 h: se foi testado há mais tempo, monta de novo
    const velho = p.tipo === 'CAROUSEL' && cid && (Date.now() - new Date(p.atualizado_em).getTime() > 23 * 3600000);
    if (!cid || velho || ['ERROR', 'EXPIRED', 'PUBLISHED'].includes(p.container_status)) {
      cid = p.tipo === 'CAROUSEL' ? (await ig.prepararCarrossel({ imagens: imagensDe(p), legenda: p.legenda })).container : await ig.criarContainer(dadosContainer(p));
    }
    await ig.aguardarContainer(cid, { tentativas: p.tipo === 'REELS' ? 36 : 8, intervaloMs: 5000 });
    const mediaId = await ig.publicarContainer(cid);
    let permalink = null;
    try { permalink = (await ig.detalhesMidia(mediaId)).permalink || null; } catch { /* permalink é opcional */ }
    db.prepare(`UPDATE publicacoes SET status='PUBLICADO', container_id=?, container_status='PUBLISHED', media_id=?, permalink=?, erro=NULL,
      publicado_em=?, atualizado_em=? WHERE id=?`).run(cid, mediaId, permalink, agora(), agora(), p.id);
    // Rascunho da Fábrica aprovado depois: o link entra no catálogo que o agente usa no follow-up
    if (permalink) db.prepare('UPDATE reels_catalogo SET permalink=? WHERE publicacao_id=? AND permalink IS NULL').run(permalink, p.id);
    console.log(`[publicacao] #${p.id} publicada: ${permalink || mediaId}`);
    return obterPublicacao(p.id);
  } catch (e) {
    db.prepare("UPDATE publicacoes SET status='ERRO', erro=?, atualizado_em=? WHERE id=?").run(e.message, agora(), p.id);
    throw e;
  }
}
rota('POST', '/api/publicacoes/:id/publicar', async ({ params }) => publicarAgora(params.id));

// ---------------------------------------------------------------
// API - carrossel de custo real (lâminas geradas na Higgsfield, supervisor visual por lâmina)
// ---------------------------------------------------------------
rota('GET', '/api/carrosseis', () => ({ carrosseis: carrossel.listar(20), mcp: hfMcp.conectado(), ia: iaMod.disponivel() }));
rota('GET', '/api/carrosseis/roteiro', ({ query }) => {
  const num = (v) => { const n = Number(String(v || '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };
  const entradas = {};
  if (query.peso_g) { if (num(query.peso_g) === null) throw new ErroHttp(400, 'Peso inválido.'); entradas.peso_g = num(query.peso_g); }
  if (query.horas) { if (num(query.horas) === null) throw new ErroHttp(400, 'Horas inválidas.'); entradas.horas = num(query.horas); }
  return carrossel.roteiroCustoPeca(entradas);
});
// Retoma um carrossel que parou em ERRO: gerar() pula as lâminas já prontas, então não regasta créditos
rota('POST', '/api/carrosseis/:id/retomar', ({ params }) => {
  const c = carrossel.ler(params.id);
  if (!c) throw new ErroHttp(404, 'Carrossel não encontrado');
  if (c.status !== 'ERRO') throw new ErroHttp(400, `Só dá para retomar carrossel em ERRO (este está ${c.status}).`);
  if (db.prepare("SELECT id FROM carrosseis WHERE status='GERANDO'").get()) throw new ErroHttp(400, 'Já há um carrossel em geração.');
  db.prepare("UPDATE carrosseis SET status='GERANDO', erro=NULL, atualizado_em=? WHERE id=?").run(agora(), c.id);
  carrossel.gerar(c.id).then((r) => { console.log(`[carrossel] #${r.id} ${r.status} · ${r.creditos} créditos${r.erro ? ` · ${r.erro}` : ''}`); return telegramAcoes.previaCarrossel(r); })
    .catch((e) => console.error('[carrossel]', e.message));
  return { ok: true, retomado: c.id };
});
rota('GET', '/api/carrosseis/:id',({ params }) => { const c = carrossel.ler(params.id); if (!c) throw new ErroHttp(404, 'Carrossel não encontrado'); return c; });
rota('POST', '/api/carrosseis', ({ body }) => {
  if (!hfMcp.conectado()) throw new ErroHttp(400, 'Conecte a conta Higgsfield (MCP) em Configurações para gerar as lâminas.');
  let c;
  try { c = carrossel.criar(body || {}); } catch (e) { throw new ErroHttp(400, e.message); }
  carrossel.gerar(c.id).then((r) => { console.log(`[carrossel] #${r.id} ${r.status} · ${r.creditos} créditos${r.erro ? ` · ${r.erro}` : ''}`); return telegramAcoes.previaCarrossel(r); })
    .catch((e) => console.error('[carrossel]', e.message));
  return c;
});

// ---------------------------------------------------------------
// API - vídeos (Higgsfield) -> viram Reels
// ---------------------------------------------------------------
const obterVideo = (id) => db.prepare('SELECT * FROM videos WHERE id=?').get(Number(id));

// Origem da geração: MCP (conta do site, créditos do plano) tem prioridade; API do Cloud é reserva
function origemVideo() {
  if (hfMcp.conectado()) return 'mcp';
  if (higgsfield.disponivel()) return 'api';
  return null;
}
rota('GET', '/api/videos', () => {
  const origem = origemVideo();
  const modelosMcp = hfMcp.MODELOS_VIDEO.map((m) => ({ id: m.id, rotulo: m.rotulo }));
  const modelosApi = higgsfield.MODELOS.map((m) => ({ id: m, rotulo: `${m} (API Cloud)` }));
  return {
    disponivel: Boolean(origem),
    origem,
    motivo: origem ? null : `Conecte a conta Higgsfield em Configurações (MCP) — ou informe as credenciais da API. ${higgsfield.motivoIndisponivel() || ''}`.trim(),
    modelos: origem === 'mcp' ? modelosMcp : modelosApi,
    modelo_padrao: origem === 'mcp' ? hfMcp.MODELOS_VIDEO[0].id : config.higgsfield.modelo,
    mcp: hfMcp.estado(),
    itens: db.prepare('SELECT * FROM videos ORDER BY id DESC LIMIT 50').all(),
  };
});
rota('GET', '/api/videos/roteiro', ({ query }) => higgsfield.sugerirRoteiro(query.i || 0));
rota('GET', '/api/videos/saldo', async () => {
  if (!hfMcp.conectado()) throw new ErroHttp(400, 'Conta Higgsfield (MCP) não conectada');
  try { return await hfMcp.saldo(); } catch (e) { throw new ErroHttp(400, e.message); }
});
// Preflight: quanto custa gerar com este modelo (sem submeter)
rota('POST', '/api/videos/custo', async ({ body }) => {
  if (!hfMcp.conectado()) throw new ErroHttp(400, 'Conta Higgsfield (MCP) não conectada');
  try {
    const m = hfMcp.modeloVideo(body.modelo);
    const [img, vid] = await Promise.all([
      body.imagem_url ? Promise.resolve({ creditos: 0 }) : hfMcp.custo('generate_image', { model: hfMcp.MODELO_IMAGEM, prompt: 'preflight', aspect_ratio: '9:16', quality: 'high' }),
      hfMcp.custo('generate_video', { model: m.modeloId || m.id, prompt: 'preflight', aspect_ratio: '9:16', ...m.params }),
    ]);
    return { imagem: img.creditos, video: vid.creditos, total: (img.creditos || 0) + (vid.creditos || 0), modelo: m.id };
  } catch (e) { throw new ErroHttp(400, e.message); }
});

// Gera em segundo plano: (imagem, se preciso) -> vídeo. O painel acompanha por /api/videos.
async function gerarVideoEmSegundoPlano(id) {
  const v = obterVideo(id);
  if (!v) return;
  const up = (campos) => {
    const sets = Object.keys(campos).map((k) => `${k}=?`).join(', ');
    db.prepare(`UPDATE videos SET ${sets}, atualizado_em=? WHERE id=?`).run(...Object.values(campos), agora(), id);
  };
  try {
    if (hfMcp.conectado() && !/^dop-/.test(v.modelo || '')) {
      // Caminho MCP: quadro (job_id) ou imagem informada (media_id) -> vídeo
      let ref;
      if (v.imagem_url) { up({ etapa: 'imagem' }); ref = await hfMcp.importarImagem(v.imagem_url); }
      else {
        // Quadro com supervisor visual (IA): até 3 tentativas; reprovado 3x segue com o melhor e registra
        let prompt = v.prompt_imagem; let melhor = null; let laudos = [];
        for (let tentativa = 1; tentativa <= 3; tentativa++) {
          up({ etapa: tentativa === 1 ? 'imagem' : `imagem (tentativa ${tentativa})` });
          const img = await hfMcp.gerarImagem({ prompt, referencias: referenciasVideo.get(id) || [] });
          melhor = melhor && melhor.nota >= 0 ? melhor : { ...img, nota: -1 };
          if (!iaMod.disponivel() || videosSemIa.has(id)) { melhor = { ...img, nota: null }; if (videosSemIa.has(id)) laudos.push('sem supervisor de IA (linha sem consumo de API); conferência pelo Isaac na prévia'); break; }
          let laudo;
          try { laudo = await iaMod.supervisionarQuadro({ imagemUrl: img.url, promptOriginal: prompt, tema: v.tema || '', versaoClara: /clar[ao]|light|white background|fundo branco/i.test(v.prompt_imagem || '') }); }
          catch (e) { laudos.push(`tentativa ${tentativa}: supervisor indisponível (${e.message})`); melhor = { ...img, nota: null }; break; }
          laudos.push(`tentativa ${tentativa}: ${laudo.aprovado ? 'APROVADO' : 'reprovado'} · nota ${laudo.nota}/10${laudo.problemas && laudo.problemas.length ? ` · ${laudo.problemas.join('; ')}` : ''}`);
          if ((laudo.nota ?? 0) > (melhor.nota ?? -1)) melhor = { ...img, nota: laudo.nota };
          console.log(`[video] #${id} quadro tentativa ${tentativa}: ${laudo.aprovado ? 'aprovado' : 'reprovado'} (nota ${laudo.nota}) ${(laudo.problemas || []).join('; ')}`);
          if (laudo.aprovado) { melhor = { ...img, nota: laudo.nota }; break; }
          prompt = `${v.prompt_imagem}\n\nCORREÇÕES OBRIGATÓRIAS (a versão anterior foi reprovada): ${laudo.sugestao || (laudo.problemas || []).join('; ')}`;
        }
        ref = melhor.job_id;
        up({ imagem_url: melhor.url, supervisao: laudos.join('\n') || null });
      }
      // Apagado no painel/API enquanto gerava a imagem? Cancela ANTES da etapa cara (18/09: um Seedance de 108 créditos rodou depois de apagado)
      if (!obterVideo(id)) { console.log(`[video] #${id} apagado antes do vídeo: geração cancelada`); return; }
      up({ etapa: 'video' });
      const vid = await hfMcp.gerarVideo({ prompt: v.prompt_video, imagemRef: ref, modelo: v.modelo });
      up({ status: 'PRONTO', etapa: null, video_url: vid.url, request_id: `mcp:${vid.job_id}`, modelo: `${vid.modelo} (MCP)`, erro: null });
      console.log(`[video] #${id} pronto (MCP): ${vid.url}`);
      return;
    }
    let imagemUrl = v.imagem_url;
    if (!imagemUrl) {
      up({ etapa: 'imagem' });
      const img = await higgsfield.gerarImagem({ prompt: v.prompt_imagem });
      imagemUrl = img.url;
      up({ imagem_url: imagemUrl });
    }
    if (!obterVideo(id)) { console.log(`[video] #${id} apagado antes do vídeo: geração cancelada`); return; }
    up({ etapa: 'video' });
    const vid = await higgsfield.gerarVideo({ prompt: v.prompt_video, imagemUrl, modelo: v.modelo });
    up({ status: 'PRONTO', etapa: null, video_url: vid.url, request_id: vid.request_id, erro: null });
    console.log(`[video] #${id} pronto: ${vid.url}`);
  } catch (e) {
    up({ status: 'ERRO', erro: e.message });
    console.error(`[video] #${id} falhou: ${e.message}`);
  }
}

rota('POST', '/api/videos', async ({ body }) => {
  const origem = origemVideo();
  if (!origem) throw new ErroHttp(400, 'Conecte a conta Higgsfield (MCP) em Configurações ou informe as credenciais da API.');
  const promptVideo = String(body.prompt_video || '').trim();
  if (!promptVideo) throw new ErroHttp(400, 'Descreva a animação (prompt de vídeo).');
  const imagemUrl = String(body.imagem_url || '').trim();
  const promptImagem = String(body.prompt_imagem || '').trim();
  if (!imagemUrl && !promptImagem) throw new ErroHttp(400, 'Informe a URL da imagem de origem ou o prompt para gerá-la.');
  if (imagemUrl && !/^https?:\/\//.test(imagemUrl)) throw new ErroHttp(400, 'A imagem de origem precisa ser uma URL pública.');
  const modelo = origem === 'mcp'
    ? hfMcp.modeloVideo(body.modelo).id
    : (higgsfield.MODELOS.includes(body.modelo) ? body.modelo : config.higgsfield.modelo);
  // Teto de créditos do mês (src/orcamento.js): o que passa do disponível de hoje só sai com forcar=true
  if (origem === 'mcp' && !body.forcar) {
    const m = hfMcp.modeloVideo(modelo);
    let custo = null;
    try {
      const [img, vid] = await Promise.all([
        imagemUrl ? Promise.resolve({ creditos: 0 }) : hfMcp.custo('generate_image', { model: hfMcp.MODELO_IMAGEM, prompt: 'preflight', aspect_ratio: '9:16', quality: 'high' }),
        hfMcp.custo('generate_video', { model: m.modeloId || m.id, prompt: 'preflight', aspect_ratio: '9:16', ...m.params }),
      ]);
      custo = (img.creditos || 0) + (vid.creditos || 0);
    } catch { custo = null; }
    const orc = await orcamento.checar(hfMcp, custo ?? 0);
    if (!orc.ok) throw new ErroHttp(400, `Orçamento do mês: ${orc.motivo}. Para gerar mesmo assim, envie forcar=true.`);
    orcamento.registrarGasto(custo ?? 0);
  }
  const legendaVideo = String(body.legenda || '');
  if (/�/.test(legendaVideo) || legendaVideo.includes('??')) throw new ErroHttp(400, 'Legenda com acento ou emoji corrompido: reenvie em UTF-8.');
  const r = db.prepare(`INSERT INTO videos(tema, prompt_imagem, prompt_video, modelo, imagem_url, status, etapa, legenda, titulo_tiktok, criado_em, atualizado_em)
    VALUES(?,?,?,?,?,'GERANDO',?,?,?,?,?)`)
    .run(body.tema || null, promptImagem || null, promptVideo, modelo, imagemUrl || null,
      imagemUrl ? 'video' : 'imagem', legendaVideo || null, body.titulo_tiktok ? String(body.titulo_tiktok).slice(0, 150) : null, agora(), agora());
  const id = Number(r.lastInsertRowid);
  gerarVideoEmSegundoPlano(id).then(() => telegramAcoes.aoVideoPronto(id)).catch((e) => console.error('[video]', e.message));
  return obterVideo(id);
});

// Reenvia a prévia ao Telegram com os botões de publicar (cria o rascunho se não existir)
rota('POST', '/api/videos/:id/previa', async ({ params, body }) => {
  if (body && body.legenda) {
    const leg = String(body.legenda);
    if (/�/.test(leg) || leg.includes('??')) throw new ErroHttp(400, 'Legenda com acento ou emoji corrompido: reenvie em UTF-8.');
    db.prepare('UPDATE videos SET legenda=?, titulo_tiktok=?, atualizado_em=? WHERE id=?').run(leg, body.titulo_tiktok ? String(body.titulo_tiktok).slice(0, 150) : null, agora(), Number(params.id));
  }
  await telegramAcoes.aoVideoPronto(Number(params.id));
  return obterVideo(Number(params.id));
});
rota('DELETE', '/api/videos/:id', ({ params }) => {
  db.prepare('DELETE FROM videos WHERE id=?').run(Number(params.id));
  return { ok: true };
});

// Transforma um vídeo pronto em publicação do tipo Reels
// Cria a publicação de Reel a partir de um vídeo e, se pedido, publica já no Instagram (API) e no TikTok (MCP)
async function publicarReelNosDois(videoId, body = {}) {
  const v = obterVideo(videoId);
  if (!v) throw new ErroHttp(404, 'Vídeo não encontrado');
  if (v.status !== 'PRONTO' || !v.video_url) throw new ErroHttp(400, 'Este vídeo ainda não está pronto.');
  const legenda = String(body.legenda || '');
  if (legenda.length > 2200) throw new ErroHttp(400, 'Legenda acima de 2.200 caracteres.');
  // Legenda corrompida nunca vai ao ar (18/09/2026: um Reel saiu com "produ??o" e "??" no lugar dos emojis)
  if (/�/.test(legenda)) throw new ErroHttp(400, 'Legenda com caracteres corrompidos: reenvie em UTF-8.');
  if (legenda.includes('??')) throw new ErroHttp(400, 'Legenda com "??" - sinal de acento ou emoji perdido na codificacao. Reenvie em UTF-8.');
  const agendar = body.agendar_para ? new Date(body.agendar_para).toISOString() : null;
  // Padrão (decisão do Isaac, 14/09): Reels saem nos DOIS canais. `via_app` cria como "Para postar no app" (áudio em alta, manual).
  const status = agendar ? 'AGENDADO' : (body.via_app ? 'PARA_APP' : 'RASCUNHO');
  const r = db.prepare(`INSERT INTO publicacoes(tipo, video_url, imagem_url, legenda, agendar_para, status, criado_em, atualizado_em)
    VALUES('REELS',?,?,?,?,?,?,?)`).run(v.video_url, v.imagem_url, legenda, agendar, status, agora(), agora());
  const pubId = Number(r.lastInsertRowid);
  if (body.titulo_tiktok) db.prepare('UPDATE publicacoes SET tiktok_titulo=? WHERE id=?').run(String(body.titulo_tiktok).slice(0, 150), pubId);
  db.prepare('UPDATE videos SET publicacao_id=?, atualizado_em=? WHERE id=?').run(pubId, agora(), v.id);
  if (!body.publicar_agora || agendar) return obterPublicacao(pubId);
  // Publica já no Instagram (API) e no TikTok (MCP, trilha em alta automática); erros ficam registrados na publicação
  const resultado = { publicacao: null, instagram: null, tiktok: null };
  try { await publicarAgora(pubId); resultado.instagram = { ok: true, permalink: (obterPublicacao(pubId) || {}).permalink }; }
  catch (e) { resultado.instagram = { ok: false, erro: e.message }; }
  if (hfMcp.conectado()) {
    try {
      const p = obterPublicacao(pubId);
      const titulo = String(body.titulo_tiktok || `${String(legenda).split('\n').filter(Boolean)[0] || ''} ${(String(legenda).match(/#\S+/g) || []).slice(0, 2).join(' ')}`).trim().slice(0, hfMcp.TIKTOK_TITULO_MAX);
      const ultima = db.prepare("SELECT tiktok_musica FROM publicacoes WHERE tiktok_musica IS NOT NULL ORDER BY tiktok_em DESC LIMIT 1").get();
      const t = await hfMcp.tiktokPublicarVideo({ videoUrl: p.video_url, titulo, musica: body.musica || 'auto', clima: body.clima || 'calmo', evitarMusica: ultima && ultima.tiktok_musica ? ultima.tiktok_musica.split(' — ')[0] : null });
      db.prepare('UPDATE publicacoes SET tiktok_publish_id=?, tiktok_status=?, tiktok_titulo=?, tiktok_musica=?, tiktok_em=?, atualizado_em=? WHERE id=?').run(t.publish_id, t.status, titulo, t.musica, agora(), agora(), pubId);
      resultado.tiktok = { ok: true, ...t };
    } catch (e) {
      // TikTok via Higgsfield exige revisão humana desde 19/09/2026: entrega o vídeo e a legenda no Telegram em vez de marcar erro
      if (e && e.precisaHumano) { await telegramAcoes.tiktokManual(pubId).catch(() => {}); resultado.tiktok = { ok: false, manual: true, aviso: 'Vídeo e legenda enviados ao Telegram para publicar no app do TikTok.' }; }
      else {
      db.prepare("UPDATE publicacoes SET tiktok_status='ERRO', tiktok_erro=?, atualizado_em=? WHERE id=?").run(String(e.message).slice(0, 300), agora(), pubId);
      resultado.tiktok = { ok: false, erro: e.message };
      }
    }
  } else resultado.tiktok = { ok: false, erro: 'Conta Higgsfield (MCP) não conectada' };
  resultado.publicacao = obterPublicacao(pubId);
  return resultado;
}
rota('POST', '/api/videos/:id/reel', ({ params, body }) => publicarReelNosDois(params.id, body));

// ---------------------------------------------------------------
// API - Fábrica de Reels (grafo) e catálogo de dores/Reels
// ---------------------------------------------------------------
// Registra um vídeo e dispara a geração (quadro + animação) em segundo plano; usado pela fábrica e pelo Telegram
// Vídeos que não podem gastar a API do Claude (TikTok Negócio, 03/10/2026): o quadro sai sem supervisor de IA;
// quem confere é o Isaac na prévia do Telegram. Em memória: um reinício no meio já perde o vídeo de qualquer jeito.
const videosSemIa = new Set();
// `referencias`: job_id de imagens que o quadro deve seguir (ex.: o rosto da Lara Layer); fica só em memória durante a geração
const referenciasVideo = new Map();
function criarVideoRegistro({ tema, prompt_imagem, prompt_video, modelo, semIa = false, referencias = [] }) {
  const m = hfMcp.modeloVideo(modelo).id;
  const r = db.prepare(`INSERT INTO videos(tema, prompt_imagem, prompt_video, modelo, imagem_url, status, etapa, criado_em, atualizado_em)
    VALUES(?,?,?,?,NULL,'GERANDO','imagem',?,?)`).run(tema || null, prompt_imagem, prompt_video, m, agora(), agora());
  const id = Number(r.lastInsertRowid);
  if (semIa) videosSemIa.add(id);
  if (referencias && referencias.length) referenciasVideo.set(id, referencias);
  gerarVideoEmSegundoPlano(id).catch((e) => console.error('[video]', e.message));
  return id;
}
fabrica.configurar({
  criarVideo: criarVideoRegistro,
  aguardarVideo: async (id, maxMs) => {
    const inicio = Date.now();
    while (Date.now() - inicio < maxMs) {
      const v = obterVideo(id);
      if (!v) throw new Error(`vídeo #${id} sumiu`);
      if (v.status !== 'GERANDO') return v;
      await new Promise((r) => setTimeout(r, 10000));
    }
    throw new Error(`vídeo #${id} não terminou em ${Math.round(maxMs / 60000)} min`);
  },
  publicarNosDois: (videoId, body) => publicarReelNosDois(videoId, body),
});
rota('GET', '/api/fabrica', () => ({
  dores: fabrica.listarDores(), reels: fabrica.listarReels(), proxima: fabrica.proximaDor(),
  execucoes: grafoMod.listar(10), ativas: grafoMod.ativas(), ia: iaMod.disponivel(), mcp: hfMcp.conectado(),
}));
rota('POST', '/api/fabrica/reel', ({ body }) => {
  try {
    const id = fabrica.iniciarReel({ dor_chave: body.dor_chave || null, modelo: body.modelo || 'veo3_1_lite', publicar: body.publicar !== false });
    return { ok: true, execucao: id };
  } catch (e) { throw new ErroHttp(400, e.message); }
});
// Reels de funcionalidade: lista do que falta e lote com prévia no Telegram (nunca publica sozinho)
rota('GET', '/api/fabrica/funcionalidades', () => {
  const pend = new Set(require('./reels_funcionalidades').pendentes().map((f) => f.chave));
  return require('./reels_funcionalidades').FUNCIONALIDADES.map((f) => ({ chave: f.chave, titulo: f.titulo, pendente: pend.has(f.chave) }));
});
rota('POST', '/api/fabrica/lote-funcionalidades', async ({ body }) => {
  try { return await telegramAcoes.loteFuncionalidades({ quantidade: body.quantidade }); } catch (e) { throw new ErroHttp(400, e.message); }
});
rota('GET', '/api/fabrica/execucoes/:id',({ params }) => { const e = grafoMod.obter(params.id); if (!e) throw new ErroHttp(404, 'Execução não encontrada'); return e; });
rota('POST', '/api/fabrica/execucoes/:id/cancelar', ({ params }) => ({ ok: grafoMod.cancelar(params.id) }));
rota('POST', '/api/fabrica/dores', ({ body }) => {
  const chave = String(body.chave || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  if (!chave || !body.titulo || !body.frase) throw new ErroHttp(400, 'Informe chave, titulo e frase');
  const ordem = Number(body.ordem) || ((db.prepare('SELECT MAX(ordem) m FROM dores').get().m || 0) + 1);
  db.prepare('INSERT OR REPLACE INTO dores(chave, ordem, titulo, frase, evidencias, resolve_com, segmentos, criado_em) VALUES(?,?,?,?,?,?,?,?)')
    .run(chave, ordem, body.titulo, body.frase, body.evidencias || null, body.resolve_com || null, JSON.stringify(body.segmentos || ['geral']), agora());
  return { ok: true, dores: fabrica.listarDores() };
});

// ---------------------------------------------------------------
// API - agente de prospecção (fila de DMs, Chrome dedicado)
// ---------------------------------------------------------------
function obterEnvio(id) {
  return db.prepare(`SELECT e.*, l.nome AS lead_nome, l.status AS lead_status, l.classificacao, l.score, l.seguidores, l.biografia
    FROM envios e LEFT JOIN leads l ON l.id=e.lead_id WHERE e.id=?`).get(Number(id));
}
rota('GET', '/api/agente', () => ({ ...agente.status(), log: agente.logRecente(40) }));
rota('GET', '/api/telegram', () => telegram.estado());
// Saúde para o vigia do Windows (servico/radar-servico.ps1): leve, sem tocar em API externa
rota('GET', '/api/saude', () => ({ ok: true, pid: process.pid, no_ar_seg: Math.round(process.uptime()), agente_iniciado: !instanciaDuplicada, ponte: ponte.estado(), agora: agora() }));
rota('GET', '/api/video-diario', () => videoDiario.estado());
rota('GET', '/api/serie-humor', ({ query }) => require('./serie_humor').placar({ dias: Math.min(365, Math.max(1, Number(query.dias) || 30)) }));
// Gera já o vídeo diário (mesmo fluxo das 18:30: prévia no Telegram com botão de cancelar, publicação no horário)
// Lara Layer: gera um episódio antes do dia dele (guardado para o diário; vai ao Telegram para conferir a fala)
rota('POST', '/api/lara/antecipar', async ({ body }) => {
  try { return await videoDiario.anteciparLara(String((body && body.chave) || '')); } catch (e) { throw new ErroHttp(400, e.message); }
});
// ECO, revisor de falas da Lara (src/revisor_fala.js): dry-run {chave, video_id?|video_url?}; não agenda nem guarda nada
rota('POST', '/api/lara/revisar', async ({ body }) => {
  try { return await videoDiario.conferirFala({ chave: String((body && body.chave) || ''), video_id: body && body.video_id, video_url: body && body.video_url }); } catch (e) { throw new ErroHttp(400, e.message); }
});
// Música de fundo da Lara (src/musica_lara.js): {chave|video_id|video_url, simular (padrão true)}; nada é agendado
rota('POST', '/api/lara/musica', async ({ body }) => {
  const b = body || {};
  try { return await videoDiario.testarMusica({ chave: b.chave ? String(b.chave) : null, video_id: b.video_id, video_url: b.video_url, simular: b.simular !== false }); } catch (e) { throw new ErroHttp(400, e.message); }
});
rota('POST', '/api/video-diario/executar', () => { videoDiario.executar({ forcar: true }).catch(() => {}); return { ok: true, iniciado: true }; });
// Programação semanal de carrossel (src/carrossel_semanal.js): estado, prévia de todas as peças sem gravar e preparo já
rota('GET', '/api/carrossel-semanal', () => carrosselSemanal.estado());
rota('GET', '/api/carrossel-semanal/roteiros', () => carrosselSemanal.roteiros());
rota('POST', '/api/carrossel-semanal/preparar', ({ body }) => carrosselSemanal.prepararAgora((body && body.serie) || 'custo'));
// Reels de teste com a Lara (src/reels_teste.js): estado + resultado; preparo (simular: só desenha as versões, sem subir nem agendar)
rota('GET', '/api/reels-teste', () => reelsTeste.estado());
rota('POST', '/api/reels-teste/preparar', ({ body }) => reelsTeste.preparar({ simular: Boolean(body && body.simular), chave: (body && body.chave) || null }));
rota('POST', '/api/reels-teste/medir', () => reelsTeste.medir({ forcar: true }));
// reenvia ao Telegram a prévia (com "Não publicar") das versões de hoje que ainda vão sair
rota('POST', '/api/reels-teste/previa', ({ body }) => reelsTeste.reenviarPrevia(String((body && body.nota) || '').slice(0, 500)));
rota('POST', '/api/reels-teste/ligar', ({ body }) => reelsTeste.ligar({ inicio: (body && body.inicio) || null, dias: (body && Number(body.dias)) || null }));
rota('GET', '/api/tiktok-negocio', () => tiktokNegocio.estado());
rota('GET', '/api/ia/uso', ({ query }) => iaMod.resumoUso(new Date(Date.now() - (Number(query.dias) || 1) * 86400000).toISOString()));
rota('GET', '/api/tiktok-metricas', () => tiktokMetricas.resumo());
rota('POST', '/api/funil/cadastros', ({ body }) => {
  if (!body || (typeof body.por_dia !== 'object' && !Array.isArray(body.do_direct))) throw new ErroHttp(400, 'Envie { por_dia: { "AAAA-MM-DD": n }, do_direct: [{ username, dia }] }');
  const cadastros = typeof body.por_dia === 'object' ? funilMod.salvarCadastrosApp(body.por_dia) : funilMod.cadastrosApp({ dias: 30 });
  return { ...(cadastros || {}), trials: Array.isArray(body.do_direct) ? funilMod.marcarTrials(body.do_direct) : null };
});
// Robô de fontes: rendimento de cada hashtag e candidatas; POST roda uma rodada ({ simular, forcar })
rota('GET', '/api/fontes', () => ({ hashtags: fontes.rendimento(), candidatas: fontes.candidatas().slice(0, 20), max_ativas: fontes.MAX_ATIVAS }));
rota('POST', '/api/fontes/rodar', ({ body }) => fontes.rodar({ simular: Boolean(body && body.simular), forcar: Boolean(body && body.forcar) }));
// Quem está no teste e autorizou o Direct (estágio, toque devido) e o que contou sobre o sistema
rota('GET', '/api/trials', () => ({
  trials: trialsMod.listar().map((t) => ({ instagram: t.instagram, lead_id: t.lead_id, trial_end: t.trial_end, ...trialsMod.contexto(t), atualizado_em: t.atualizado_em })),
  feedback: trialsMod.feedbacks(50),
}));
rota('GET', '/api/funil', ({ query }) => ({ funil: funilMod.funil({ dias: Math.min(365, Math.max(1, Number(query.dias) || 30)) }), ab: funilMod.testeAB() }));
rota('GET', '/api/relatorio-semanal', async () => ({ dados: relatorioSemanal.dados(7), texto: await relatorioSemanal.montar() }));
rota('POST', '/api/tiktok-metricas/coletar', () => tiktokMetricas.coletar({ origem: 'painel' }));
rota('POST', '/api/tiktok-negocio/executar', ({ body }) => { tiktokNegocio.executar({ forcar: true, temaChave: body.tema || null, modelo: body.modelo || null }).catch(() => {}); return { ok: true, iniciado: true }; });
rota('GET', '/api/orcamento', async () => ({ ...(await orcamento.estado(hfMcp)), gasto_hoje: orcamento.gastoHoje() }));
// Atividades ao vivo do gestor (linha do tempo unificada + situação instantânea)
// Estado de cada robô para a sala do Ao vivo (src/robos.js); também vem junto em /api/atividades
function estadoRobos(status) {
  try { return robos.listar(status, { videoDiario: videoDiario.estado(), tiktokNegocio: tiktokNegocio.estado(), telegram: telegram.estado(), proximaColeta, reuniao: reuniao.estado() }); }
  catch (e) { console.error('[robos]', e.message); return []; }
}
// Jev (TypeSafe) em modo sombra: comparação com o que o Radar fez; backtest decide as últimas conversas guardadas
rota('GET', '/api/jev/sombra', ({ query }) => ({ disponivel: jevMod.disponivel(), ...jevMod.resumo({ dias: Math.min(90, Number(query.dias) || 14) }) }));
rota('POST', '/api/jev/backtest', async ({ body }) => jevMod.backtest({ limite: Math.min(80, Number(body && body.limite) || 40) }));
// GIL: análise do funil da semana (gargalo + ação); também grava o último resultado para a sala dos robôs
rota('GET', '/api/gil', () => gil.analisar());
// Sala de reunião dos robôs (src/reuniao.js): conversa, ata, propostas para o Isaac aprovar e metas em acompanhamento
rota('GET', '/api/reunioes', () => ({ reunioes: reuniao.listar(), andamento: reuniao.estado(), metas: reuniao.metas(), tarefas: reuniao.tarefas(),
  temas: reuniao.TEMAS_MODELO.map(({ chave, nome }) => ({ chave, nome })), proximo_tema: reuniao.escolherTema(null).nome }));
rota('GET', '/api/reunioes/:id', ({ params }) => { const r = reuniao.obter(params.id); if (!r) throw new ErroHttp(404, 'Reunião não encontrada'); return { ...r, andamento: reuniao.estado() }; });
// tema: chave de TEMAS_MODELO, um assunto livre ou vazio (rodízio) para a parte 2, o debate do modelo de negócio
rota('POST', '/api/reunioes/convocar', async ({ body }) => {
  try { return await reuniao.convocar({ origem: 'painel', telegram: !(body && body.telegram === false), tema: (body && body.tema) || null, apenasModelo: Boolean(body && body.apenas_modelo) }); }
  catch (e) { throw new ErroHttp(409, e.message); }
});
// reenvia a ata, as decisões com botões e o relatório ao Telegram
rota('POST', '/api/reunioes/:id/enviar', async ({ params }) => {
  if (!reuniao.obter(params.id)) throw new ErroHttp(404, 'Reunião não encontrada');
  await reuniao.enviarAta(Number(params.id));
  return { ok: true };
});
rota('POST', '/api/reunioes/propostas/:id/decidir', ({ params, body }) => {
  try { return reuniao.decidir(params.id, body && body.decisao, 'painel'); }
  catch (e) { throw new ErroHttp(400, e.message); }
});
rota('POST', '/api/reunioes/propostas/:id/concluir', ({ params }) => {
  try { return reuniao.concluirTarefa(params.id); }
  catch (e) { throw new ErroHttp(400, e.message); }
});
rota('GET', '/api/robos', () => ({ robos: estadoRobos(agente.status()), servidor: new Date().toISOString() }));
rota('GET', '/api/atividades', ({ query }) => {
  const status = agente.status();
  return {
    agora: atividades.agora(status),
    itens: atividades.listar({ desde: query.desde || null, limite: Number(query.limite) || 60 }),
    robos: estadoRobos(status),
    servidor: new Date().toISOString(),
  };
});
rota('POST', '/api/agente/config', ({ body }) => {
  try { return { ok: true, config: agente.salvarCfg(body || {}) }; }
  catch (e) { throw new ErroHttp(400, e.message); }
});
// Reinício seguro: nenhum ciclo novo do agente começa por {min} minutos (0 libera); usado por servico\reiniciar-servidor.ps1
rota('POST', '/api/agente/pausar-reinicio', ({ body }) => agente.pausarParaReinicio(body && body.min != null ? body.min : 5));
rota('POST', '/api/agente/executar', async ({ body }) => {
  const ciclo = String((body && body.ciclo) || '');
  try {
    if (ciclo === 'abrir') { const conta = await agente.garantirNavegador('navegador'); return { ok: true, conta_logada: conta }; }
    if (ciclo === 'prospectar') return { ok: true, resultado: await agente.prospectar({ limite: Number(body.limite) || 5 }) };
    if (ciclo === 'monitorar') return { ok: true, resultado: await agente.monitorar() };
    if (ciclo === 'enviar') return { ok: true, resultado: await agente.enviarPendentes() };
    if (ciclo === 'engajar') return { ok: true, resultado: await agente.engajarUm() };
    if (ciclo === 'comentarios') return { ok: true, resultado: await agente.responderComentariosProprios({ limite: Number(body.limite) || 3 }) };
    if (ciclo === 'followup') return { ok: true, resultado: await agente.followUps({ limite: Number(body.limite) || 5 }) };
    // simular=true só mostra quem receberia; ignorarDia=true permite o dry-run fora de qui/sáb (nasce PENDENTE do mesmo jeito)
    // Dry-run de réplica: redator + supervisor sobre a conversa real do lead, com uma mensagem do lead
    // opcional acrescentada no fim (cenário de teste). Não grava envio e não toca no navegador.
    if (ciclo === 'simular_replica') {
      const lead = leads.obterLead(Number(body.lead_id));
      if (!lead) throw new ErroHttp(404, 'Lead não encontrado');
      const historico = db.prepare('SELECT m.minha, m.texto FROM mensagens m JOIN conversas c ON c.id=m.conversa_id WHERE c.lead_id=? ORDER BY m.enviada_em').all(lead.id)
        .map((m) => ({ lado: m.minha ? 'nos' : 'lead', texto: m.texto }));
      if (body.mensagem) historico.push({ lado: 'lead', texto: String(body.mensagem) });
      const resp = await agente.gerarResposta(lead, historico);
      return { ok: true, resultado: { username: lead.username, ...resp, texto: agente.comUtm(resp.texto, lead.username) } };
    }
    if (ciclo === 'retomada') return { ok: true, resultado: await agente.retomadas({ limite: Number(body.limite) || 2, simular: Boolean(body.simular), ignorarDia: Boolean(body.ignorarDia) }) };
    // Respostas que o monitoramento perdeu: { simular: true } só relê e relata; sem simular, gera as réplicas pelo caminho normal
    if (ciclo === 'varrer_respostas') return { ok: true, resultado: await agente.varrerRespostasPerdidas({ dias: Number(body.dias) || 10, limite: Number(body.limite) || 30, simular: Boolean(body.simular) }) };
    // Segundo toque sem DM: dry-run (quem está no ponto, o post achado pela API e o comentário que sairia; nada é publicado)
    if (ciclo === 'simular_segundo_toque') {
      const cands = agente.candidatosSegundoToque();
      const amostra = [];
      for (const l of cands.slice(0, Math.min(3, Number(body.limite) || 2))) {
        let post = null, comentario = null, erro = null;
        try {
          const bd = await require('./instagram_api').businessDiscovery(l.username);
          post = ((bd && bd.media && bd.media.data) || []).find((p) => p.permalink && Date.now() - Date.parse(p.timestamp) < 14 * 86400000) || null;
          if (post) comentario = await agente.gerarComentario({ ...l, permalink: post.permalink, legenda: post.caption || '' });
        } catch (e) { erro = e.message; }
        amostra.push({ username: l.username, abordado_em: l.abordado_em, post: post && { permalink: post.permalink, quando: post.timestamp, legenda: String(post.caption || '').slice(0, 160) }, comentario, erro });
      }
      return { ok: true, resultado: { candidatos: cands.length, amostra } };
    }
    // Acompanhamento de teste: { simular: true } só escreve os textos, sem fila
    if (ciclo === 'trial') return { ok: true, resultado: await agente.acompanharTrials({ limite: Number(body.limite) || 3, simular: Boolean(body.simular) }) };
    // Dry-run com um teste FICTÍCIO para um lead real (sem fila, sem navegador): { lead_id, toque: 'T1'|'T2'|'T3', trial: { trial_start, trial_end, impressoras, filamentos, produtos, orcamentos } }
    if (ciclo === 'simular_trial') {
      const lead = leads.obterLead(Number(body.lead_id));
      if (!lead) throw new ErroHttp(404, 'Lead não encontrado');
      const toque = ['T1', 'T2', 'T3', 'T4'].includes(body.toque) ? body.toque : 'T1';
      const ctx = trialsMod.contexto(body.trial || {});
      const historico = db.prepare('SELECT m.minha, m.texto FROM mensagens m JOIN conversas c ON c.id=m.conversa_id WHERE c.lead_id=? ORDER BY m.enviada_em').all(lead.id)
        .map((m) => ({ lado: m.minha ? 'nos' : 'lead', texto: m.texto }));
      return { ok: true, resultado: { username: lead.username, toque, contexto: ctx, ...(await agente.gerarMensagemTrial(lead, ctx, toque, body.sem_historico ? [] : historico)) } };
    }
    if (ciclo === 'seguir') return { ok: true, resultado: await agente.seguirContatados({ limite: Number(body.limite) || 1 }) };
    throw new ErroHttp(400, 'Ciclo inválido: use abrir, prospectar, monitorar ou enviar');
  } catch (e) {
    if (e instanceof ErroHttp) throw e;
    throw new ErroHttp(400, e.message);
  }
});
// Higgsfield via MCP (conta do site, créditos do plano)
rota('GET', '/api/higgsfield-mcp', () => hfMcp.estado());
rota('POST', '/api/higgsfield-mcp/login', async () => {
  try { return { url: await hfMcp.iniciarLogin() }; } catch (e) { throw new ErroHttp(400, e.message); }
});
rota('DELETE', '/api/higgsfield-mcp', () => { hfMcp.desconectar(); return { ok: true }; });
rota('GET', '/api/higgsfield-mcp/ferramentas', async () => {
  try { return { ferramentas: await hfMcp.listarFerramentas() }; } catch (e) { throw new ErroHttp(400, e.message); }
});
rota('POST', '/api/higgsfield-mcp/executar', async ({ body }) => {
  if (!body || !body.nome) throw new ErroHttp(400, 'Informe "nome" da ferramenta e "argumentos"');
  try { return await hfMcp.executar(String(body.nome), body.argumentos || {}); } catch (e) { throw new ErroHttp(400, e.message); }
});

// TikTok (conta conectada na Higgsfield)
rota('GET', '/api/tiktok', async () => {
  if (!hfMcp.conectado()) return { disponivel: false, motivo: 'Conta Higgsfield (MCP) não conectada', contas: [] };
  try { const contas = await hfMcp.tiktokContas(); return { disponivel: contas.some((c) => c.status === 'active'), contas, titulo_max: hfMcp.TIKTOK_TITULO_MAX }; }
  catch (e) { return { disponivel: false, motivo: e.message, contas: [] }; }
});
rota('POST', '/api/tiktok/conectar', async () => {
  try { return await hfMcp.tiktokConectar(); } catch (e) { throw new ErroHttp(400, e.message); }
});
// Publica o vídeo de uma publicação (Reels) no TikTok
rota('POST', '/api/publicacoes/:id/tiktok', async ({ params, body }) => {
  const p = obterPublicacao(params.id);
  if (!p) throw new ErroHttp(404, 'Publicação não encontrada');
  if (!p.video_url) throw new ErroHttp(400, 'Só publicações com vídeo (Reels) vão para o TikTok.');
  if (!/higgsfield|cloudfront\.net/.test(p.video_url)) throw new ErroHttp(400, 'O TikTok exige vídeo hospedado na Higgsfield (gere pela tela Vídeos).');
  if (p.tiktok_publish_id && !body.repetir) throw new ErroHttp(400, `Já publicado no TikTok (${p.tiktok_status || 'enviado'}). Envie "repetir": true para postar de novo.`);
  const titulo = String(body.titulo || p.tiktok_titulo || p.legenda || '').replace(/\s+/g, ' ').trim().slice(0, hfMcp.TIKTOK_TITULO_MAX);
  db.prepare("UPDATE publicacoes SET tiktok_status='PUBLICANDO', tiktok_erro=NULL, atualizado_em=? WHERE id=?").run(agora(), p.id);
  try {
    const ultima = db.prepare("SELECT tiktok_musica FROM publicacoes WHERE tiktok_musica IS NOT NULL ORDER BY tiktok_em DESC LIMIT 1").get();
    const r = await hfMcp.tiktokPublicarVideo({
      videoUrl: p.video_url, titulo, privacidade: body.privacidade, comentarios: body.comentarios !== false, dueto: body.dueto !== false,
      stitch: body.stitch !== false, ia: true, musica: body.musica || 'auto', clima: body.clima || 'calmo',
      evitarMusica: ultima && ultima.tiktok_musica ? ultima.tiktok_musica.split(' — ')[0] : null,
    });
    db.prepare('UPDATE publicacoes SET tiktok_publish_id=?, tiktok_status=?, tiktok_titulo=?, tiktok_musica=?, tiktok_em=?, atualizado_em=? WHERE id=?')
      .run(r.publish_id, r.status, titulo, r.musica, agora(), agora(), p.id);
    return { ok: true, ...r, publicacao: obterPublicacao(p.id) };
  } catch (e) {
    if (e && e.precisaHumano) { await telegramAcoes.tiktokManual(p.id).catch(() => {}); return { ok: false, manual: true, aviso: 'O TikTok agora exige publicação manual: vídeo e legenda enviados ao Telegram.', publicacao: obterPublicacao(p.id) }; }
    db.prepare("UPDATE publicacoes SET tiktok_status='ERRO', tiktok_erro=?, atualizado_em=? WHERE id=?").run(String(e.message).slice(0, 300), agora(), p.id);
    throw new ErroHttp(400, e.message);
  }
});
rota('GET', '/api/publicacoes/:id/tiktok', async ({ params }) => {
  const p = obterPublicacao(params.id);
  if (!p || !p.tiktok_publish_id) throw new ErroHttp(404, 'Sem publicação no TikTok');
  try {
    const status = await hfMcp.tiktokStatus(p.tiktok_publish_id);
    db.prepare('UPDATE publicacoes SET tiktok_status=?, atualizado_em=? WHERE id=?').run(String(status), agora(), p.id);
    return { status };
  } catch (e) { throw new ErroHttp(400, e.message); }
});

// Avalia o quadro de um vídeo já gerado (sem gastar créditos) — calibração do supervisor visual
rota('POST', '/api/videos/:id/supervisionar', async ({ params }) => {
  const v = obterVideo(params.id);
  if (!v || !v.imagem_url) throw new ErroHttp(404, 'Vídeo sem quadro');
  if (!iaMod.disponivel()) throw new ErroHttp(400, iaMod.motivoIndisponivel());
  try {
    const laudo = await iaMod.supervisionarQuadro({ imagemUrl: v.imagem_url, promptOriginal: v.prompt_imagem || '', tema: v.tema || '', versaoClara: /clar[ao]|light|white background|fundo branco/i.test(v.prompt_imagem || '') });
    db.prepare('UPDATE videos SET supervisao=?, atualizado_em=? WHERE id=?').run(`avaliação manual: ${laudo.aprovado ? 'APROVADO' : 'reprovado'} · nota ${laudo.nota}/10${laudo.problemas.length ? ` · ${laudo.problemas.join('; ')}` : ''}`, agora(), v.id);
    return laudo;
  } catch (e) { throw new ErroHttp(400, e.message); }
});

// Depuração: árvore de acessibilidade da aba do agente (papel, nome) — ajuda a ajustar seletores quando o Instagram muda
rota('GET', '/api/agente/snapshot', async ({ query }) => {
  try {
    const nos = await navegador.snapshot({ apenasInterativos: query.tudo !== '1' });
    return { url: await navegador.urlAtual(), total: nos.length, nos: nos.slice(0, 400) };
  } catch (e) { throw new ErroHttp(400, e.message); }
});
rota('POST', '/api/envios/aprovar-todos', () => agente.aprovarTodos());
rota('POST', '/api/envios/enviar-todos', () => ({ ok: true, lote: agente.enviarTodos() }));
// Piloto automático: modo autônomo + responder leads sozinho; desligar volta ao copiloto
rota('POST', '/api/agente/piloto', ({ body }) => {
  const ligar = Boolean(body && body.ligar);
  const cfg = agente.definirPiloto(ligar, 'painel');
  if (ligar) { const r = agente.aprovarTodos(); return { ok: true, config: cfg, aprovados: r.aprovados }; }
  return { ok: true, config: cfg };
});
rota('GET', '/api/envios', ({ query }) => {
  const cond = []; const vals = [];
  if (query.status) { cond.push('e.status=?'); vals.push(String(query.status).toUpperCase()); }
  if (query.tipo) { cond.push('e.tipo=?'); vals.push(String(query.tipo)); }
  const limite = Math.min(Number(query.limite) || 100, 500);
  return db.prepare(`SELECT e.*, l.nome AS lead_nome, l.status AS lead_status, l.classificacao, l.score, l.seguidores, l.biografia
    FROM envios e LEFT JOIN leads l ON l.id=e.lead_id ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''}
    ORDER BY CASE e.status WHEN 'PENDENTE' THEN 0 WHEN 'APROVADO' THEN 1 WHEN 'ERRO' THEN 2 ELSE 3 END, e.id DESC LIMIT ?`).all(...vals, limite);
});
rota('PATCH', '/api/envios/:id', ({ params, body }) => {
  const e = obterEnvio(params.id);
  if (!e) throw new ErroHttp(404, 'Envio não encontrado');
  if (e.status === 'ENVIADO') throw new ErroHttp(400, 'Este envio já foi feito.');
  const sets = []; const vals = [];
  if (body.texto !== undefined) {
    const t = String(body.texto).trim();
    if (!t || t.length > 1000) throw new ErroHttp(400, 'Texto vazio ou acima de 1.000 caracteres');
    sets.push('texto=?', "gerado_por='manual'"); vals.push(t);
  }
  if (body.status !== undefined) {
    const s = String(body.status).toUpperCase();
    if (!['PENDENTE', 'APROVADO', 'CANCELADO'].includes(s)) throw new ErroHttp(400, 'Status inválido');
    sets.push('status=?', 'erro=NULL'); vals.push(s);
    if (e.lead_id && s === 'CANCELADO') leads.atualizarLead(e.lead_id, { proximo_passo: 'DM cancelada pelo Isaac' });
  }
  if (!sets.length) throw new ErroHttp(400, 'Nada para atualizar');
  vals.push(e.id);
  db.prepare(`UPDATE envios SET ${sets.join(', ')} WHERE id=?`).run(...vals);
  return obterEnvio(e.id);
});
rota('POST', '/api/envios/:id/enviar', async ({ params }) => {
  const e = obterEnvio(params.id);
  if (!e) throw new ErroHttp(404, 'Envio não encontrado');
  if (e.status === 'ENVIADO') throw new ErroHttp(400, 'Este envio já foi feito.');
  if (e.status === 'CANCELADO') throw new ErroHttp(400, 'Envio cancelado; reative antes de enviar.');
  try { return { ok: true, ...(await agente.enviarUm(e, { forcar: true })), envio: obterEnvio(e.id) }; }
  catch (err) { throw new ErroHttp(400, err.message); }
});
rota('DELETE', '/api/envios/:id', ({ params }) => {
  db.prepare("DELETE FROM envios WHERE id=? AND status <> 'ENVIADO'").run(Number(params.id));
  return { ok: true };
});
// Reescreve uma réplica que ainda não saiu com as regras atuais (16/10/2026: as pendentes tinham sido escritas antes
// da correção da conta repetida). Mesmo caminho do monitoramento: supervisor, UTM e status pelo modo do agente.
// Antes de sair, o envio ainda lê a conversa e cancela se a última mensagem já for nossa.
// { pendente: true } mantém PENDENTE mesmo aprovada, para conferir o texto antes de liberar.
rota('POST', '/api/envios/:id/regerar', async ({ params, body }) => {
  const e = obterEnvio(params.id);
  if (!e) throw new ErroHttp(404, 'Envio não encontrado');
  // abordagem: reescrita pela IA + supervisor (17/10/2026, as que nasceram em template com a API fora)
  if (e.tipo === 'abordagem') {
    try { return await agente.regerarAbordagem(e.id, { pendente: !!(body && body.pendente) }); }
    catch (err) { throw new ErroHttp(400, err.message); }
  }
  if (e.tipo !== 'resposta' || !['PENDENTE', 'APROVADO'].includes(e.status)) throw new ErroHttp(400, 'Só réplica ou abordagem que ainda não saiu');
  const lead = e.lead_id && leads.obterLead(e.lead_id);
  if (!lead) throw new ErroHttp(404, 'Lead não encontrado');
  const historico = db.prepare('SELECT m.minha, m.texto FROM mensagens m JOIN conversas c ON c.id=m.conversa_id WHERE c.lead_id=? ORDER BY m.enviada_em').all(lead.id)
    .map((m) => ({ lado: m.minha ? 'nos' : 'lead', texto: m.texto }));
  if (!historico.length || historico[historico.length - 1].lado !== 'lead') throw new ErroHttp(400, 'A última mensagem registrada não é do lead: não há o que responder');
  // `atrasada`: conversa que ficou dias sem resposta; a réplica começa pedindo desculpa pela demora
  const r = await agente.gerarResposta(body && body.atrasada ? { ...lead, __atrasada: true } : lead, historico);
  const ultimaLead = historico[historico.length - 1].texto || '';
  if (r.semResposta) {
    db.prepare("UPDATE envios SET status='CANCELADO', erro=NULL, motivo=? WHERE id=? AND status IN ('PENDENTE','APROVADO')")
      .run(`Sem réplica: o lead encerrou ou só agradeceu · Lead disse: "${ultimaLead.slice(0, 200)}"`, e.id);
    return { ...obterEnvio(e.id), supervisao: 'sem réplica' };
  }
  const cfg = agente.obterCfg();
  const status = !(body && body.pendente) && !r.revisar && cfg.modo === 'autonomo' && Number(cfg.responder_auto) === 1 ? 'APROVADO' : 'PENDENTE';
  const nota = r.revisar ? `${r.motivoRevisar || 'Supervisor reprovou 2x'}, revisar antes de enviar · ` : '';
  const ultima = historico[historico.length - 1].texto || '';
  db.prepare("UPDATE envios SET texto=?, gerado_por=?, status=?, erro=NULL, motivo=? WHERE id=? AND status IN ('PENDENTE','APROVADO')")
    .run(agente.comUtm(r.texto, lead.username), r.gerado_por, status, `${nota}Regerada em ${agora().slice(0, 10)} · Lead disse: "${ultima.slice(0, 200)}"`, e.id);
  return { ...obterEnvio(e.id), supervisao: r.supervisao || (r.revisar ? 'reprovada 2x' : null) };
});

// ---------------------------------------------------------------
// API - conversas do Direct
// ---------------------------------------------------------------
let mensagensDisponiveis = null; // null = ainda não testado | true | false (sem permissão)
rota('GET', '/api/conversas', () => ({
  disponivel: mensagensDisponiveis,
  itens: db.prepare(`SELECT c.*, l.score AS lead_score, l.classificacao AS lead_classificacao, l.ia_classificacao AS lead_ia, l.status AS lead_status, l.nome AS lead_nome
    FROM conversas c LEFT JOIN leads l ON l.id=c.lead_id ORDER BY c.ultima_em DESC`).all(),
}));
rota('GET', '/api/conversas/:id/mensagens', ({ params }) => {
  const c = db.prepare('SELECT * FROM conversas WHERE id=?').get(params.id);
  if (!c) throw new ErroHttp(404, 'Conversa não encontrada');
  db.prepare('UPDATE conversas SET nao_lidas=0 WHERE id=?').run(params.id);
  return {
    conversa: c,
    lead: c.lead_id ? leads.obterLead(c.lead_id) : null,
    mensagens: db.prepare('SELECT * FROM mensagens WHERE conversa_id=? ORDER BY enviada_em').all(params.id),
  };
});
rota('POST', '/api/conversas/sincronizar', async () => {
  if (modoAtual() !== 'REAL') throw new ErroHttp(400, 'Conecte a conta Instagram para sincronizar o Direct.');
  const r = await coleta.sincronizarConversas();
  mensagensDisponiveis = !r.permissao_faltando && r.erros.length === 0 ? true : (r.permissao_faltando ? false : mensagensDisponiveis);
  return { ...r, disponivel: mensagensDisponiveis };
});
rota('POST', '/api/conversas/:id/sugerir', async ({ params }) => {
  const c = db.prepare('SELECT * FROM conversas WHERE id=?').get(params.id);
  if (!c) throw new ErroHttp(404, 'Conversa não encontrada');
  const msgs = db.prepare('SELECT * FROM mensagens WHERE conversa_id=? ORDER BY enviada_em').all(params.id);
  const lead = c.lead_id ? leads.obterLead(c.lead_id) : null;
  if (iaMod.disponivel()) return { texto: await iaMod.responderConversa(c, msgs, lead), fonte: 'ia' };
  const ultimaDoLead = [...msgs].reverse().find((m) => !m.minha);
  return { texto: conteudo.respostaPadrao(ultimaDoLead ? ultimaDoLead.texto : '', lead), fonte: 'padrao' };
});
rota('POST', '/api/conversas/:id/enviar', async ({ params, body }) => {
  if (modoAtual() !== 'REAL') throw new ErroHttp(400, 'Conecte a conta Instagram para enviar mensagens.');
  const c = db.prepare('SELECT * FROM conversas WHERE id=?').get(params.id);
  if (!c) throw new ErroHttp(404, 'Conversa não encontrada');
  const texto = String(body.texto || '').trim();
  if (!texto) throw new ErroHttp(400, 'Escreva a mensagem');
  if (!c.participante_id) throw new ErroHttp(400, 'Conversa sem destinatário identificado; sincronize novamente.');
  const r = await ig.enviarMensagem({ destinatarioId: c.participante_id, texto });
  const idMsg = String(r.message_id || `radar_${Date.now()}`);
  db.prepare(`INSERT OR IGNORE INTO mensagens(id, conversa_id, de_id, de_username, minha, texto, enviada_em, origem, criado_em) VALUES(?,?,?,?,1,?,?,'radar',?)`)
    .run(idMsg, c.id, ig.igUserId(), obterConfig('ig_username') || null, texto, agora(), agora());
  db.prepare("UPDATE conversas SET ultima_mensagem=?, ultima_de='nos', ultima_em=?, atualizado_em=? WHERE id=?").run(texto, agora(), agora(), c.id);
  if (c.lead_id) leads.atualizarLead(c.lead_id, { contato: `DM enviada: "${texto.slice(0, 120)}"` });
  return { ok: true, message_id: idMsg };
});
// Resposta privada (DM) a quem comentou num post nos últimos 7 dias
rota('POST', '/api/interacoes/:id/responder-privado', async ({ params, body }) => {
  if (modoAtual() !== 'REAL') throw new ErroHttp(400, 'Conecte a conta Instagram para enviar mensagens.');
  const it = db.prepare('SELECT * FROM interacoes WHERE id=?').get(params.id);
  if (!it) throw new ErroHttp(404, 'Interação não encontrada');
  if (it.tipo !== 'comentario') throw new ErroHttp(400, 'Só comentários aceitam resposta privada');
  const texto = String(body.texto || '').trim();
  if (!texto) throw new ErroHttp(400, 'Escreva a mensagem');
  const r = await ig.responderPrivado({ commentId: it.id, texto });
  db.prepare('UPDATE interacoes SET respondido=1, resposta=? WHERE id=?').run(`[DM] ${texto}`, it.id);
  if (it.lead_id) leads.atualizarLead(it.lead_id, { contato: `DM (resposta privada ao comentário): "${texto.slice(0, 120)}"` });
  return { ok: true, resultado: r };
});

// ---------------------------------------------------------------
// Webhook da Meta (comentários e menções em tempo real) - exige URL pública
// ---------------------------------------------------------------
async function tratarWebhook(body) {
  const eventos = [];
  for (const entry of body.entry || []) {
    for (const ch of entry.changes || []) {
      const v = ch.value || {};
      if (ch.field === 'comments' && v.id) {
        const user = (v.from && v.from.username) || null;
        const lead = user ? leads.registrarLead({ username: user, origem: 'comentario', origemDetalhe: 'webhook', textoOrigem: v.text }) : null;
        db.prepare(`INSERT INTO interacoes(id, tipo, username, texto, midia_id, permalink, ocorrido_em, lead_id, criado_em)
          VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET texto=excluded.text`)
          .run(String(v.id), 'comentario', user, v.text || '', v.media ? String(v.media.id) : null, null, agora(), lead ? lead.id : null, agora());
        eventos.push({ tipo: 'comentario', id: v.id });
      } else if (ch.field === 'mentions') {
        try {
          const campo = v.comment_id
            ? `mentioned_comment.comment_id(${v.comment_id}){id,text,username,timestamp,media{id,permalink}}`
            : `mentioned_media.media_id(${v.media_id}){id,caption,username,timestamp,permalink}`;
          const json = await ig.chamar(ig.igUserId(), { fields: campo });
          const m = json.mentioned_comment || json.mentioned_media;
          if (m) {
            const lead = m.username ? leads.registrarLead({ username: m.username, origem: 'mencao', origemDetalhe: (m.media && m.media.permalink) || m.permalink || 'webhook', textoOrigem: m.text || m.caption }) : null;
            db.prepare(`INSERT OR IGNORE INTO interacoes(id, tipo, username, texto, midia_id, permalink, ocorrido_em, lead_id, criado_em) VALUES(?,?,?,?,?,?,?,?,?)`)
              .run(String(m.id), 'mencao', m.username || null, m.text || m.caption || '', m.media ? String(m.media.id) : String(m.id), (m.media && m.media.permalink) || m.permalink || null, m.timestamp || agora(), lead ? lead.id : null, agora());
            eventos.push({ tipo: 'mencao', id: m.id });
          }
        } catch (e) { console.error('[webhook] menção:', e.message); }
      }
    }
  }
  return eventos;
}

// ---------------------------------------------------------------
// Agendador interno
// ---------------------------------------------------------------
let agendador = null;
let proximaColeta = null;
function iniciarAgendador() {
  if (config.coleta.intervaloMin <= 0) return;
  const intervalo = config.coleta.intervaloMin * 60000;
  const rodar = async () => {
    if (!ig.configurado() || coleta.estado()) return;
    try {
      const r = await coleta.executar('completa');
      console.log(`[agendador] coleta #${r.id} ${r.status}${r.erro ? `: ${r.erro}` : ''}`);
    } catch (e) { console.error('[agendador]', e.message); }
    finally { proximaColeta = new Date(Date.now() + intervalo).toISOString(); }
  };
  const ultima = obterConfig('ultima_coleta_ok');
  const atraso = ultima && Date.now() - Date.parse(ultima) < intervalo ? intervalo - (Date.now() - Date.parse(ultima)) : 60000;
  proximaColeta = new Date(Date.now() + atraso).toISOString();
  setTimeout(() => { rodar(); agendador = setInterval(rodar, intervalo); }, atraso);
  agendador = true;
}

// Publica o que estiver agendado e sincroniza o Direct periodicamente
function iniciarAgendadorPublicacoes() {
  setInterval(async () => {
    if (!ig.configurado()) return;
    const pend = db.prepare("SELECT id FROM publicacoes WHERE status='AGENDADO' AND agendar_para <= ? ORDER BY agendar_para LIMIT 3").all(agora());
    for (const { id } of pend) {
      try { await publicarAgora(id); }
      catch (e) { console.error(`[publicacao] #${id} falhou: ${e.message}`); }
    }
  }, 60000);
  const intervaloConv = Number(process.env.CONVERSAS_INTERVALO_MIN || 10) * 60000;
  if (intervaloConv > 0) {
    setInterval(async () => {
      if (!ig.configurado() || mensagensDisponiveis === false) return;
      try {
        const r = await coleta.sincronizarConversas();
        if (r.permissao_faltando) { mensagensDisponiveis = false; console.log('[conversas] sem permissão de mensagens; polling pausado até reiniciar.'); }
        else if (!r.erros.length) mensagensDisponiveis = true;
        if (r.novas_mensagens) console.log(`[conversas] ${r.novas_mensagens} nova(s) mensagem(ns)`);
      } catch (e) { console.error('[conversas]', e.message); }
    }, intervaloConv);
  }
}

// ---------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------
function enviarJson(res, status, dados) {
  const corpo = JSON.stringify(dados);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(corpo);
}
function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    let dados = '';
    req.on('data', (c) => { dados += c; if (dados.length > 2e6) { reject(new ErroHttp(413, 'Corpo muito grande')); req.destroy(); } });
    req.on('end', () => resolve(dados));
    req.on('error', reject);
  });
}
function servirEstatico(req, res, caminho) {
  const alvo = path.normalize(path.join(PUBLICO, caminho === '/' ? 'index.html' : caminho));
  if (!alvo.startsWith(PUBLICO) || !fs.existsSync(alvo) || fs.statSync(alvo).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Não encontrado');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(alvo)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(alvo).pipe(res);
}

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const query = Object.fromEntries(url.searchParams.entries());
  try {
    // Webhook da Meta
    if (url.pathname === '/webhook/instagram') {
      if (req.method === 'GET') {
        if (query['hub.mode'] === 'subscribe' && config.meta.webhookVerifyToken && query['hub.verify_token'] === config.meta.webhookVerifyToken) {
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          return res.end(query['hub.challenge'] || '');
        }
        res.writeHead(403); return res.end('Token de verificação inválido');
      }
      if (req.method === 'POST') {
        const corpo = parseJson(await lerCorpo(req), {});
        const eventos = await tratarWebhook(corpo || {});
        return enviarJson(res, 200, { recebidos: eventos.length });
      }
    }
    // Ponte com a extensão do Chrome do agente (long-poll de comandos)
    if (url.pathname === '/api/ponte/proximo' && req.method === 'GET') {
      const cmd = await ponte.proximo(25000);
      if (!cmd) { res.writeHead(204); return res.end(); }
      return enviarJson(res, 200, cmd);
    }
    if (url.pathname === '/api/ponte/resultado' && req.method === 'POST') {
      const corpo = parseJson(await lerCorpo(req), {}) || {};
      return enviarJson(res, 200, { ok: ponte.resultado(corpo) });
    }
    if (url.pathname === '/api/ponte' && req.method === 'GET') return enviarJson(res, 200, ponte.estado());
    // Diagnóstico: executa um comando de LEITURA na extensão (lerThread, lerInbox, contaLogada, autorDoPost)
    if (url.pathname === '/api/ponte/executar' && req.method === 'POST') {
      const corpo = parseJson(await lerCorpo(req), {}) || {};
      if (!['lerThread', 'lerInbox', 'contaLogada', 'autorDoPost', 'ping'].includes(corpo.tipo)) return enviarJson(res, 400, { erro: 'Só comandos de leitura por aqui' });
      try { return enviarJson(res, 200, { ok: true, dados: await ponte.executar(corpo.tipo, corpo.args || {}, { timeoutMs: 60000 }) }); }
      catch (e) { return enviarJson(res, 400, { erro: e.message }); }
    }
    // Retorno do login OAuth da conta Higgsfield (MCP)
    if (url.pathname === '/oauth/higgsfield' && req.method === 'GET') {
      let html;
      try {
        await hfMcp.concluirLogin(query);
        html = '<h2 style="font-family:sans-serif">Conta Higgsfield conectada ao Radar.</h2><p style="font-family:sans-serif">Pode fechar esta aba e voltar ao painel.</p>';
      } catch (e) {
        html = `<h2 style="font-family:sans-serif;color:#b00">Falha ao conectar: ${String(e.message).replace(/</g, '&lt;')}</h2>`;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><meta charset="utf-8"><title>Radar · Higgsfield</title>${html}`);
    }
    // Download do MP4 de uma publicação (para postar pelo app do Instagram com áudio)
    const mDl = url.pathname.match(/^\/api\/publicacoes\/(\d+)\/mp4$/);
    if (mDl && req.method === 'GET') {
      const p = obterPublicacao(mDl[1]);
      if (!p || !p.video_url) return enviarJson(res, 404, { erro: 'Publicação sem vídeo' });
      const origem = await fetch(p.video_url, { signal: AbortSignal.timeout(120000) });
      if (!origem.ok || !origem.body) return enviarJson(res, 502, { erro: `Não consegui baixar o vídeo (HTTP ${origem.status})` });
      res.writeHead(200, {
        'Content-Type': 'video/mp4', 'Content-Disposition': `attachment; filename="reel-${p.id}.mp4"`, 'Cache-Control': 'no-store',
        ...(origem.headers.get('content-length') ? { 'Content-Length': origem.headers.get('content-length') } : {}),
      });
      const { Readable } = require('node:stream');
      return Readable.fromWeb(origem.body).pipe(res);
    }
    // Relatório de uma reunião dos robôs: HTML (padrão) ou ?formato=md
    const mRel = url.pathname.match(/^\/api\/reunioes\/(\d+)\/relatorio$/);
    if (mRel && req.method === 'GET') {
      const md = query.formato === 'md';
      const conteudo = reuniao.relatorio(mRel[1], md ? 'md' : 'html');
      if (conteudo == null) return enviarJson(res, 404, { erro: 'Reunião não encontrada' });
      res.writeHead(200, { 'Content-Type': `${md ? 'text/markdown' : 'text/html'}; charset=utf-8`, 'Cache-Control': 'no-store' });
      return res.end(conteudo);
    }
    // Relatório em markdown
    if (url.pathname === '/api/relatorio.md' && req.method === 'GET') {
      const md = relatorio.paraMarkdown(relatorio.gerar(Number(query.dias) || 7));
      res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(md);
    }
    // API
    if (url.pathname.startsWith('/api/')) {
      for (const r of rotas) {
        if (r.metodo !== req.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? (parseJson(await lerCorpo(req), {}) || {}) : {};
        const resultado = await r.handler({ params: m.groups || {}, query, body, req });
        return enviarJson(res, 200, resultado === undefined ? { ok: true } : resultado);
      }
      return enviarJson(res, 404, { erro: `Rota não encontrada: ${req.method} ${url.pathname}` });
    }
    if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
    return servirEstatico(req, res, decodeURIComponent(url.pathname));
  } catch (e) {
    if (e instanceof ErroHttp) return enviarJson(res, e.status, { erro: e.message });
    if (e instanceof ig.ErroGraph) {
      console.error('[graph]', e.message);
      return enviarJson(res, 502, { erro: `Meta Graph API: ${e.message}`, detalhes: e.toJSON(), token_invalido: e.tokenInvalido, limite: e.limiteAtingido });
    }
    console.error('[erro]', e);
    return enviarJson(res, 500, { erro: e.message || 'Erro interno' });
  }
});

// Modo demonstração automático quando pedido no .env e o banco está vazio
if (config.demo && !ig.configurado() && db.prepare('SELECT COUNT(*) n FROM conta_snapshots').get().n === 0) {
  console.log('[demo] carregando dados de demonstração:', demo.semear());
}

// Trava de instância única: dois servidores (duas sessões/máquinas) processando a mesma fila = DM em duplicidade.
const LOCK = path.join(__dirname, '..', 'dados', 'servidor.lock');
function outraInstanciaViva() {
  try {
    const l = JSON.parse(fs.readFileSync(LOCK, 'utf8'));
    const meuHost = require('node:os').hostname();
    if (!l.pid || (l.pid === process.pid && l.host === meuHost)) return null;
    if (Date.now() - Date.parse(l.batimento) > 120000) return null; // batimento velho: instância morreu
    // O lock fica na pasta sincronizada: se foi escrito por OUTRA máquina com batimento recente, ela está viva.
    // (process.kill só enxerga processos deste computador, por isso não serve para outra máquina.)
    if (l.host && l.host !== meuHost) return l;
    try { process.kill(l.pid, 0); return l; } catch { return null; }
  } catch { return null; }
}
function assumirLock() {
  const escrever = () => { try { fs.writeFileSync(LOCK, JSON.stringify({ pid: process.pid, host: require('node:os').hostname(), inicio: agora(), batimento: agora() })); } catch { /* ignora */ } };
  escrever();
  setInterval(escrever, 30000).unref();
  const limpar = () => { try { const l = JSON.parse(fs.readFileSync(LOCK, 'utf8')); if (l.pid === process.pid) fs.unlinkSync(LOCK); } catch { /* ignora */ } };
  process.on('exit', limpar); process.on('SIGINT', () => { limpar(); process.exit(0); }); process.on('SIGTERM', () => { limpar(); process.exit(0); });
}
const instanciaDuplicada = outraInstanciaViva();

servidor.listen(config.porta, () => {
  console.log('===========================================================');
  console.log('  Radar Instagram · WilPrintFlow');
  console.log(`  Painel:   http://localhost:${config.porta}`);
  console.log(`  Modo:     ${modoAtual()} (API ${config.meta.modoApi} ${config.meta.versao})`);
  console.log(`  Conta:    ${obterConfig('ig_username') ? `@${obterConfig('ig_username')}` : (ig.igUserId() ? `id ${ig.igUserId()}` : 'não conectada')}`);
  console.log(`  IA:       ${iaMod.disponivel() ? config.ia.modelo : `indisponível (${iaMod.motivoIndisponivel()})`}`);
  console.log(`  Coleta:   ${config.coleta.intervaloMin > 0 ? `a cada ${config.coleta.intervaloMin} min` : 'manual'}`);
  console.log(`  Banco:    ${config.bancoDados}`);
  console.log('===========================================================');
  iniciarAgendador();
  iniciarAgendadorPublicacoes();
  appMetricas.iniciar();
  fontes.iniciar();   // robô de fontes: hashtags medidas pela resposta (src/fontes.js)
  if (instanciaDuplicada) {
    console.error(`  AGENTE DESLIGADO: outra instância do Radar está viva (PID ${instanciaDuplicada.pid} em ${instanciaDuplicada.host}, desde ${instanciaDuplicada.inicio}). Duas instâncias = DM em duplicidade. Feche a outra e reinicie.`);
    agente.registrar('erro', 'agendador', `Agente NÃO iniciado: outra instância viva (PID ${instanciaDuplicada.pid} em ${instanciaDuplicada.host}). Feche-a e reinicie este servidor.`);
  } else {
    assumirLock();
    agente.iniciar();
    telegramAcoes.iniciar(telegram, {
      agente, fabrica, grafo: grafoMod, hfMcp, ia: iaMod, carrossel,
      criarVideo: criarVideoRegistro, obterVideo, obterPublicacao, publicarAgora, publicarReelNosDois,
    });
    telegram.iniciar({ agente, coleta, relatorio, ia: iaMod });
    videoDiario.iniciar({ agente, coleta, fabrica, hfMcp, ia: iaMod, telegram, criarVideo: criarVideoRegistro, obterVideo, obterPublicacao, publicarReelNosDois, tiktokManual: telegramAcoes.tiktokManual });
    carrosselSemanal.iniciar({ agente, telegram, obterPublicacao });
    reelsTeste.iniciar({ agente, telegram, hfMcp });   // Reels de teste da Lara (versões de abertura, só para quem não segue)
    tiktokNegocio.iniciar({ agente, fabrica, hfMcp, ia: iaMod, telegram, criarVideo: criarVideoRegistro, obterVideo, aoVideoPronto: telegramAcoes.aoVideoPronto });
    tiktokMetricas.iniciar({ agente, telegram });
    relatorioSemanal.iniciar({ agente, telegram, hfMcp });
    gil.iniciar({ agente, telegram });   // GIL: onde o funil vaza (segunda 08:30 e /gargalo)
    reuniao.iniciar({ agente, telegram });   // sala de reunião dos robôs (segunda 09:00, /reuniao e tela Reunião)
    // Gasto da API do Claude (medido por chamada em ia_uso): hoje e últimos 7 dias, por origem
    // Jev em modo sombra: onde concorda e onde diverge do Radar (para decidir se ele passa a decidir)
    telegram.registrarComando('jev', ({ chatId }) => {
      const r = jevMod.resumo({ dias: 14 });
      const e = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const linhas = [`🧠 <b>Jev em modo sombra · 14 dias</b>`, `Decisões: <b>${r.decisoes}</b> · confiança alta (≥0,8): ${r.confianca_alta_pct ?? '–'}% · ${r.latencia_media_ms ?? '–'} ms`,
        `Intenções: ${Object.entries(r.por_intencao).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(' · ') || '–'}`, '',
        `<b>Divergências (${r.divergencias.length})</b>`, ...r.divergencias.slice(0, 8).map((d) => `• @${e(d.username)}: ${e(d.motivo)}
  “${e(d.mensagem.slice(0, 90))}”`)];
      return telegram.enviar(linhas.join('\n'), { chatId });
    }, { ajuda: 'Jev (TypeSafe) em modo sombra: decisões, concordância e divergências com o Radar', secao: 'Relatórios' });
    telegram.registrarComando('uso_ia', ({ chatId }) => {
      const meiaNoite = new Date(); meiaNoite.setHours(0, 0, 0, 0);
      const hoje = iaMod.resumoUso(meiaNoite.toISOString());
      const semana = iaMod.resumoUso(new Date(Date.now() - 7 * 86400000).toISOString());
      const usd = (v) => `US$ ${(v || 0).toFixed(3)}`;
      const linhas = [
        '🧠 <b>Uso da API do Claude</b>',
        `Hoje: <b>${hoje.total.chamadas}</b> chamadas · <b>${usd(hoje.total.custo)}</b>`,
        `7 dias: ${semana.total.chamadas} chamadas · ${usd(semana.total.custo)}`,
        '', '<b>Hoje, por origem</b> (mais caro primeiro):',
        ...hoje.linhas.slice(0, 10).map((l) => `• ${l.origem} · ${String(l.modelo).replace('claude-', '')} · ${l.chamadas}× · ${usd(l.custo)}`),
        '<i>Custo estimado pela tabela de preços; o valor oficial é o do console da Anthropic.</i>',
      ];
      return telegram.enviar(linhas.join('\n'), { chatId });
    }, { ajuda: 'quanto o Radar gastou da API do Claude hoje e na semana', secao: 'Relatórios' });
    const cfgAgente = agente.obterCfg();
    console.log(`  Agente:   ${cfgAgente.modo} (até ${cfgAgente.max_dia} DMs/dia, janela ${cfgAgente.janela})`);
  }
});
