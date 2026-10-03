'use strict';
// ============================================================
// Rotinas de coleta: conta própria, hashtags, interações, leads
// ============================================================
const config = require('./config');
const { db, agora, hojeISO, obterConfig, definirConfig, obterConfigJson, definirConfigJson, registrarHistorico } = require('./db');
const ig = require('./instagram_api');
const leads = require('./leads');
const iaMod = require('./ia');

let emExecucao = null; // { id, tipo, inicio }

// ---------------------------------------------------------------
// Registro de execuções
// ---------------------------------------------------------------
function iniciarColeta(tipo) {
  const r = db.prepare('INSERT INTO coletas(tipo, inicio) VALUES(?, ?)').run(tipo, agora());
  return Number(r.lastInsertRowid);
}
function finalizarColeta(id, status, resumo, erro) {
  db.prepare('UPDATE coletas SET fim=?, status=?, resumo=?, erro=? WHERE id=?')
    .run(agora(), status, JSON.stringify(resumo || {}), erro || null, id);
}

// Controle do limite da Meta: 30 hashtags únicas por janela de 7 dias
function hashtagsUsadas7d() {
  const corte = Date.now() - 7 * 86400000;
  const lista = (obterConfigJson('hashtags_usadas', []) || []).filter((h) => Date.parse(h.em) > corte);
  definirConfigJson('hashtags_usadas', lista);
  const tags = [...new Set(lista.map((h) => h.tag))];
  return { usadas: tags.length, restantes: Math.max(0, 30 - tags.length), tags };
}
function registrarHashtagUsada(tag) {
  const lista = (obterConfigJson('hashtags_usadas', []) || []).filter((h) => h.tag !== tag);
  lista.push({ tag, em: agora() });
  definirConfigJson('hashtags_usadas', lista);
}

// Renova o token se faltarem menos de 10 dias (precisa de app id/secret)
async function verificarToken() {
  const expira = obterConfig('token_expira_em');
  if (!expira) return { renovado: false, motivo: 'sem data de expiração' };
  const dias = (Date.parse(expira) - Date.now()) / 86400000;
  if (dias > 10) return { renovado: false, dias: Math.round(dias) };
  if (!ig.appId() || !ig.appSecret()) {
    return { renovado: false, dias: Math.round(dias * 10) / 10, motivo: 'sem segredo do app: informe em Configurações para renovar automaticamente' };
  }
  const novo = await ig.renovarToken();
  definirConfig('meta_token', novo.access_token);
  definirConfig('page_token', ''); // regenera o token da Página a partir do novo token
  definirConfig('token_expira_em', new Date(Date.now() + (novo.expires_in || 60 * 86400) * 1000).toISOString());
  definirConfig('token_validado_em', agora());
  return { renovado: true, expires_in: novo.expires_in };
}

// ---------------------------------------------------------------
// 1) Conta própria: perfil, insights e mídias
// ---------------------------------------------------------------
async function coletarConta() {
  const resumo = { perfil: null, snapshots: 0, midias: 0, avisos: [] };
  const p = await ig.perfil();
  definirConfig('ig_username', p.username || '');
  definirConfig('perfil_json', JSON.stringify(p));

  // Série de alcance dos últimos 30 dias (preenche o histórico)
  let serie = [];
  try { serie = await ig.serieDiaria('reach', 30); } catch (e) { resumo.avisos.push(`alcance: ${e.message}`); }
  const upAlcance = db.prepare(`INSERT INTO conta_snapshots(data, alcance, origem, criado_em) VALUES(?, ?, 'api', ?)
    ON CONFLICT(data) DO UPDATE SET alcance=excluded.alcance`);
  for (const s of serie) upAlcance.run(s.data, s.valor, agora());

  // Totais de hoje
  let tot = {};
  try { tot = await ig.insightsTotais(1); } catch (e) { resumo.avisos.push(`totais: ${e.message}`); }
  db.prepare(`INSERT INTO conta_snapshots(data, seguidores, seguindo, midias, alcance, visualizacoes, visitas_perfil,
      cliques_site, contas_engajadas, interacoes, origem, criado_em)
    VALUES(?,?,?,?,?,?,?,?,?,?,'api',?)
    ON CONFLICT(data) DO UPDATE SET seguidores=excluded.seguidores, seguindo=excluded.seguindo, midias=excluded.midias,
      alcance=COALESCE(excluded.alcance, conta_snapshots.alcance), visualizacoes=excluded.visualizacoes,
      visitas_perfil=excluded.visitas_perfil, cliques_site=excluded.cliques_site,
      contas_engajadas=excluded.contas_engajadas, interacoes=excluded.interacoes, origem='api'`)
    .run(hojeISO(), p.followers_count ?? null, p.follows_count ?? null, p.media_count ?? null,
      tot.reach ?? null, tot.views ?? null, tot.profile_views ?? null, tot.website_clicks ?? null,
      tot.accounts_engaged ?? null, tot.total_interactions ?? null, agora());
  resumo.snapshots = serie.length + 1;

  // Novos seguidores por dia (a API informa ganhos diários, não o total histórico nem as perdas)
  try {
    const novos = await ig.serieDiaria('follower_count', 30);
    const upNovos = db.prepare(`INSERT INTO conta_snapshots(data, novos_seguidores, origem, criado_em) VALUES(?, ?, 'api', ?)
      ON CONFLICT(data) DO UPDATE SET novos_seguidores=excluded.novos_seguidores`);
    for (const n of novos) upNovos.run(n.data, n.valor, agora());
    resumo.novos_seguidores_30d = novos.reduce((t, n) => t + n.valor, 0);
  } catch (e) { resumo.avisos.push(`follower_count: ${e.message}`); }

  // Mídias recentes
  const lista = await ig.midias(25);
  const up = db.prepare(`INSERT INTO midias(id, tipo, legenda, permalink, url_midia, thumb, publicado_em, curtidas, comentarios, atualizado_em)
    VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET tipo=excluded.tipo, legenda=excluded.legenda, permalink=excluded.permalink,
      url_midia=excluded.url_midia, thumb=excluded.thumb, curtidas=excluded.curtidas, comentarios=excluded.comentarios,
      atualizado_em=excluded.atualizado_em`);
  for (const m of lista) {
    up.run(m.id, m.media_type || null, m.caption || null, m.permalink || null, m.media_url || null,
      m.thumbnail_url || null, m.timestamp || null, m.like_count ?? 0, m.comments_count ?? 0, agora());
  }
  const upIns = db.prepare('UPDATE midias SET alcance=?, visualizacoes=?, salvos=?, compartilhamentos=? WHERE id=?');
  for (const m of lista.slice(0, 10)) {
    try {
      const i = await ig.insightsMidia(m.id);
      upIns.run(i.reach ?? null, i.views ?? null, i.saved ?? null, i.shares ?? null, m.id);
    } catch (e) {
      if (e instanceof ig.ErroGraph && (e.tokenInvalido || e.limiteAtingido)) throw e;
    }
  }
  resumo.midias = lista.length;
  resumo.perfil = { username: p.username, seguidores: p.followers_count, midias: p.media_count };
  return resumo;
}

// ---------------------------------------------------------------
// 2) Hashtags monitoradas
// ---------------------------------------------------------------
function processarPostHashtag(hashtag, post, icp) {
  const existente = db.prepare('SELECT id, lead_id FROM posts_hashtag WHERE id=?').get(String(post.id));
  const legenda = post.caption || '';
  const pt = leads.pontuarPost(legenda, icp);
  const score = pt.score;
  const mencoes = leads.extrairMencoes(legenda);
  let leadId = existente ? existente.lead_id : null;
  let novosLeads = 0;

  // Contas citadas em posts com aderência ao ICP viram candidatos a lead
  if (score >= icp.limiares.frio) {
    for (const u of mencoes.slice(0, 3)) {
      const antes = leads.obterLeadPorUsername(u);
      const l = leads.registrarLead({ username: u, origem: 'hashtag', origemDetalhe: `#${hashtag.tag}`, textoOrigem: legenda });
      if (l && !antes) novosLeads++;
      if (l && !leadId) leadId = l.id;
    }
  }
  db.prepare(`INSERT INTO posts_hashtag(id, hashtag_id, legenda, permalink, tipo, publicado_em, curtidas, comentarios, origem,
      score_icp, termos, mencoes, lead_id, coletado_em)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET legenda=excluded.legenda, curtidas=COALESCE(excluded.curtidas, posts_hashtag.curtidas),
      comentarios=COALESCE(excluded.comentarios, posts_hashtag.comentarios), score_icp=excluded.score_icp,
      termos=excluded.termos, mencoes=excluded.mencoes, lead_id=COALESCE(posts_hashtag.lead_id, excluded.lead_id),
      origem=CASE WHEN excluded.origem='top' THEN 'top' ELSE posts_hashtag.origem END`)
    .run(String(post.id), hashtag.id, legenda || null, post.permalink || null, post.media_type || null,
      post.timestamp || null, post.like_count ?? null, post.comments_count ?? null, post._origem || 'recent',
      score, JSON.stringify(pt.termos), JSON.stringify(mencoes), leadId, agora());
  return { novo: !existente, quente: score >= icp.limiares.morno, novosLeads };
}

async function coletarHashtags() {
  const resumo = { hashtags: 0, novos_posts: 0, posts_quentes: 0, novos_leads: 0, erros: [] };
  if (!ig.suportaHashtag()) {
    resumo.aviso = 'Busca por hashtag indisponível no modo "instagram" (use uma conta vinculada a Página do Facebook).';
    return resumo;
  }
  const icp = leads.obterIcp();
  const tags = db.prepare('SELECT * FROM hashtags WHERE ativa=1 ORDER BY id').all();
  for (const h of tags) {
    try {
      const limite = hashtagsUsadas7d();
      if (!limite.tags.includes(h.tag) && limite.restantes <= 0) {
        resumo.erros.push(`#${h.tag}: limite de 30 hashtags por 7 dias atingido; aguarde a janela liberar.`);
        continue;
      }
      let hid = h.ig_hashtag_id;
      if (!hid) {
        hid = await ig.buscarHashtagId(h.tag);
        registrarHashtagUsada(h.tag);
        if (!hid) {
          db.prepare('UPDATE hashtags SET erro=? WHERE id=?').run('Hashtag não encontrada no Instagram', h.id);
          resumo.erros.push(`#${h.tag}: não encontrada`);
          continue;
        }
        db.prepare('UPDATE hashtags SET ig_hashtag_id=? WHERE id=?').run(hid, h.id);
      }
      const recentes = (await ig.postsHashtag(hid, 'recent', 50)).map((p) => ({ ...p, _origem: 'recent' }));
      const top = (await ig.postsHashtag(hid, 'top', 30)).map((p) => ({ ...p, _origem: 'top' }));
      registrarHashtagUsada(h.tag);
      let novos = 0, quentes = 0, novosLeads = 0;
      for (const p of [...recentes, ...top]) {
        const r = processarPostHashtag(h, p, icp);
        if (r.novo) novos++;
        if (r.quente) quentes++;
        novosLeads += r.novosLeads;
      }
      db.prepare(`UPDATE hashtags SET ultima_coleta=?, erro=NULL,
          total_posts=(SELECT COUNT(*) FROM posts_hashtag WHERE hashtag_id=?),
          posts_quentes=(SELECT COUNT(*) FROM posts_hashtag WHERE hashtag_id=? AND score_icp>=?)
        WHERE id=?`).run(agora(), h.id, h.id, icp.limiares.morno, h.id);
      resumo.hashtags++; resumo.novos_posts += novos; resumo.posts_quentes += quentes; resumo.novos_leads += novosLeads;
    } catch (e) {
      db.prepare('UPDATE hashtags SET erro=? WHERE id=?').run(e.message, h.id);
      resumo.erros.push(`#${h.tag}: ${e.message}`);
      if (e instanceof ig.ErroGraph && (e.tokenInvalido || e.limiteAtingido)) break;
    }
  }
  return resumo;
}

// ---------------------------------------------------------------
// 3) Interações: comentários nas mídias próprias e marcações
// ---------------------------------------------------------------
function upsertInteracao({ id, tipo, username, texto, midiaId, permalink, ocorridoEm, leadId }) {
  db.prepare(`INSERT INTO interacoes(id, tipo, username, texto, midia_id, permalink, ocorrido_em, lead_id, criado_em)
    VALUES(?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET texto=excluded.texto, username=COALESCE(excluded.username, interacoes.username),
      lead_id=COALESCE(interacoes.lead_id, excluded.lead_id)`)
    .run(String(id), tipo, username || null, texto || '', midiaId || null, permalink || null, ocorridoEm || null, leadId || null, agora());
}

function leadDeInteracao(username, origem, detalhe, texto, resumo) {
  if (!username) return null;
  const antes = leads.obterLeadPorUsername(username);
  const l = leads.registrarLead({ username, origem, origemDetalhe: detalhe, textoOrigem: texto });
  if (l && !antes) resumo.novos_leads++;
  return l ? l.id : null;
}

async function coletarInteracoes() {
  const resumo = { comentarios: 0, novos_comentarios: 0, marcacoes: 0, novos_leads: 0, erros: [] };
  const meu = String(obterConfig('ig_username') || '').toLowerCase();
  const midias = db.prepare('SELECT id, permalink FROM midias ORDER BY publicado_em DESC LIMIT ?')
    .all(config.coleta.maxMidiasComentarios);
  const nomeDe = (c) => String((c && (c.username || (c.from && c.from.username))) || '').toLowerCase();

  for (const m of midias) {
    try {
      const cs = await ig.comentarios(m.id);
      for (const c of cs) {
        const user = nomeDe(c);
        const respostas = (c.replies && c.replies.data) || [];
        const respondidoPorMim = respostas.some((r) => nomeDe(r) === meu);
        if (user && user !== meu) {
          const existe = db.prepare('SELECT id FROM interacoes WHERE id=?').get(String(c.id));
          const leadId = leadDeInteracao(user, 'comentario', m.permalink, c.text, resumo);
          upsertInteracao({ id: c.id, tipo: 'comentario', username: user, texto: c.text, midiaId: m.id, permalink: m.permalink, ocorridoEm: c.timestamp, leadId });
          if (respondidoPorMim) db.prepare('UPDATE interacoes SET respondido=1 WHERE id=? AND respondido=0').run(String(c.id));
          resumo.comentarios++;
          if (!existe) resumo.novos_comentarios++;
        }
        for (const r of respostas) {
          const ru = nomeDe(r);
          if (!ru || ru === meu) continue;
          const existe = db.prepare('SELECT id FROM interacoes WHERE id=?').get(String(r.id));
          const leadId = leadDeInteracao(ru, 'comentario', m.permalink, r.text, resumo);
          upsertInteracao({ id: r.id, tipo: 'comentario', username: ru, texto: r.text, midiaId: m.id, permalink: m.permalink, ocorridoEm: r.timestamp, leadId });
          resumo.comentarios++;
          if (!existe) resumo.novos_comentarios++;
        }
      }
    } catch (e) {
      resumo.erros.push(`mídia ${m.id}: ${e.message}`);
      if (e instanceof ig.ErroGraph && (e.tokenInvalido || e.limiteAtingido)) return resumo;
    }
  }

  try {
    const tags = await ig.marcacoes(50);
    for (const t of tags) {
      const user = String(t.username || '').toLowerCase();
      const leadId = leadDeInteracao(user, 'marcacao', t.permalink, t.caption, resumo);
      upsertInteracao({ id: t.id, tipo: 'marcacao', username: user, texto: t.caption, midiaId: t.id, permalink: t.permalink, ocorridoEm: t.timestamp, leadId });
      resumo.marcacoes++;
    }
  } catch (e) {
    resumo.erros.push(`marcações: ${e.message}`);
  }
  return resumo;
}

// ---------------------------------------------------------------
// 3b) Conversas do Direct (polling da Messaging API)
// ---------------------------------------------------------------
async function sincronizarConversas() {
  const resumo = { conversas: 0, novas_mensagens: 0, novos_leads: 0, erros: [] };
  let lista;
  try {
    lista = await ig.conversas(25);
  } catch (e) {
    resumo.erros.push(e.message);
    // Falta de permissão vai pelo código da Graph (10, 200, 230, 190) ou pelo nome exato da permissão.
    // O genérico /permission/ saiu em 26/09/2026: a mensagem de objeto apagado ("cannot be loaded due to
    // missing permissions or reduced visibility") casava com ele e fazia o Radar acusar permissão faltando.
    resumo.permissao_faltando = e instanceof ig.ErroGraph
      && (e.semPermissao || [10, 190, 200, 230].includes(Number(e.codigo))
        || /instagram_manage_messages|pages_manage_metadata/i.test(e.message));
    return resumo;
  }
  const meuIg = ig.igUserId();
  const meuUser = String(obterConfig('ig_username') || '').toLowerCase();
  const ehMinha = (m) => Boolean(m && m.from && (String(m.from.id) === meuIg || String(m.from.username || '').toLowerCase() === meuUser));
  const upConv = db.prepare(`INSERT INTO conversas(id, participante_id, participante_username, lead_id, ultima_mensagem, ultima_de, ultima_em, nao_lidas, atualizado_em, criado_em)
    VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET participante_id=COALESCE(excluded.participante_id, conversas.participante_id),
      participante_username=COALESCE(excluded.participante_username, conversas.participante_username),
      lead_id=COALESCE(conversas.lead_id, excluded.lead_id), ultima_mensagem=excluded.ultima_mensagem, ultima_de=excluded.ultima_de,
      ultima_em=excluded.ultima_em, nao_lidas=conversas.nao_lidas + excluded.nao_lidas, atualizado_em=excluded.atualizado_em`);
  const upMsg = db.prepare(`INSERT OR IGNORE INTO mensagens(id, conversa_id, de_id, de_username, minha, texto, anexos, enviada_em, origem, criado_em)
    VALUES(?,?,?,?,?,?,?,?,'api',?)`);
  for (const c of lista) {
    const parts = (c.participants && c.participants.data) || [];
    const outro = parts.find((p) => String(p.id) !== meuIg && String(p.username || '').toLowerCase() !== meuUser) || null;
    const msgs = ((c.messages && c.messages.data) || []).slice().sort((a, b) => Date.parse(a.created_time) - Date.parse(b.created_time));
    let leadId = null;
    if (outro && outro.username) {
      const antes = leads.obterLeadPorUsername(outro.username);
      const l = leads.registrarLead({ username: outro.username, origem: 'mensagem', origemDetalhe: 'direct', textoOrigem: msgs.filter((m) => !ehMinha(m)).map((m) => m.message).join(' ') });
      if (l) { leadId = l.id; if (!antes) resumo.novos_leads++; }
    }
    let novas = 0;
    for (const m of msgs) {
      const minha = ehMinha(m) ? 1 : 0;
      const r = upMsg.run(String(m.id), String(c.id), m.from ? String(m.from.id) : null, m.from ? (m.from.username || null) : null,
        minha, m.message || '', m.attachments ? JSON.stringify(m.attachments) : null, m.created_time || null, agora());
      if (r.changes && !minha) novas++;
    }
    const ult = msgs.at(-1);
    upConv.run(String(c.id), outro ? String(outro.id) : null, outro ? (outro.username || null) : null, leadId,
      ult ? (ult.message || '[anexo]') : null, ult ? (ehMinha(ult) ? 'nos' : 'lead') : null, ult ? ult.created_time : (c.updated_time || null),
      novas, agora(), agora());
    resumo.conversas++;
    resumo.novas_mensagens += novas;
  }
  return resumo;
}

// ---------------------------------------------------------------
// 4) Enriquecimento de leads (Business Discovery) e IA
// ---------------------------------------------------------------
async function enriquecerLeads(limite = config.coleta.maxEnriquecerPorRodada) {
  const resumo = { enriquecidos: 0, nao_business: 0, erros: [] };
  if (!ig.suportaHashtag()) {
    resumo.aviso = 'Business Discovery indisponível no modo "instagram".';
    return resumo;
  }
  const corte = new Date(Date.now() - 7 * 86400000).toISOString();
  const pendentes = db.prepare(`SELECT * FROM leads
      WHERE status NOT IN ('DESCARTADO', 'CLIENTE') AND (eh_business IS NULL OR eh_business = 1)
        AND (enriquecido_em IS NULL OR enriquecido_em < ?)
      ORDER BY (enriquecido_em IS NULL) DESC, score DESC LIMIT ?`).all(corte, limite);
  for (const l of pendentes) {
    try {
      await enriquecerLead(l.id);
      resumo.enriquecidos++;
    } catch (e) {
      if (e instanceof ig.ErroGraph && e.naoBusiness) { resumo.nao_business++; continue; }
      resumo.erros.push(`@${l.username}: ${e.message}`);
      if (e instanceof ig.ErroGraph && (e.tokenInvalido || e.limiteAtingido)) break;
    }
  }
  return resumo;
}

async function enriquecerLead(id) {
  const l = leads.obterLead(id);
  if (!l) throw new Error('Lead não encontrado');
  try {
    const bd = await ig.businessDiscovery(l.username);
    const atual = leads.enriquecerLead(id, bd, { ehBusiness: 1 });
    registrarHistorico(id, 'sistema', `Perfil atualizado via Business Discovery. Score ${atual.score} (${atual.classificacao}).`);
    return atual;
  } catch (e) {
    if (e instanceof ig.ErroGraph && e.naoBusiness) {
      db.prepare('UPDATE leads SET eh_business=0, enriquecido_em=?, atualizado_em=? WHERE id=?').run(agora(), agora(), id);
      registrarHistorico(id, 'sistema', 'Conta pessoal (não profissional): a API não expõe os dados públicos. Avalie pelo perfil no Instagram.');
      leads.recalcularLead(id);
    }
    throw e;
  }
}

async function classificarLeadIa(id) {
  const l = leads.obterLead(id);
  if (!l) throw new Error('Lead não encontrado');
  const r = await iaMod.classificarLead(l);
  db.prepare(`UPDATE leads SET ia_classificacao=?, ia_score=?, ia_segmento=?, ia_motivo=?, ia_abordagem=?, atualizado_em=? WHERE id=?`)
    .run(r.classificacao, r.score, r.segmento, r.motivo, r.abordagem, agora(), id);
  registrarHistorico(id, 'ia', `IA: ${r.classificacao} (${r.score}) · ${r.segmento}. ${r.motivo}`);
  return leads.obterLead(id);
}

async function classificarPendentesIa(limite = 10) {
  const resumo = { classificados: 0, erros: [] };
  if (!iaMod.disponivel()) { resumo.aviso = iaMod.motivoIndisponivel(); return resumo; }
  const pend = db.prepare(`SELECT id FROM leads WHERE ia_classificacao IS NULL AND status='NOVO'
      AND classificacao IN ('QUENTE','MORNO') AND (eh_business=1 OR biografia IS NOT NULL)
      ORDER BY score DESC LIMIT ?`).all(limite);
  for (const { id } of pend) {
    try { await classificarLeadIa(id); resumo.classificados++; }
    catch (e) { resumo.erros.push(`lead ${id}: ${e.message}`); if (/rate|429/i.test(e.message)) break; }
  }
  return resumo;
}

// ---------------------------------------------------------------
// Orquestração
// ---------------------------------------------------------------
const ETAPAS = {
  conta: coletarConta,
  hashtags: coletarHashtags,
  interacoes: coletarInteracoes,
  conversas: sincronizarConversas,
  leads: enriquecerLeads,
  ia: () => classificarPendentesIa(3), // era 10; corte de custo da IA (02/10/2026)
};

async function executar(tipo = 'completa') {
  if (emExecucao) throw new Error(`Já existe uma coleta em execução (${emExecucao.tipo}, iniciada ${emExecucao.inicio}).`);
  if (!ig.configurado()) throw new Error('Conta Instagram não conectada. Informe o token na tela Configurações.');
  const id = iniciarColeta(tipo);
  emExecucao = { id, tipo, inicio: agora() };
  const resumo = {};
  try {
    if (tipo === 'completa') {
      try { resumo.token = await verificarToken(); } catch (e) { resumo.token = { erro: e.message }; }
      for (const [nome, fn] of Object.entries(ETAPAS)) {
        try { resumo[nome] = await fn(); }
        catch (e) {
          resumo[nome] = { erro: e.message };
          if (e instanceof ig.ErroGraph && e.tokenInvalido) throw e;
        }
      }
    } else if (ETAPAS[tipo]) {
      resumo[tipo] = await ETAPAS[tipo]();
    } else {
      throw new Error(`Tipo de coleta desconhecido: ${tipo}`);
    }
    definirConfig('ultima_coleta_ok', agora());
    finalizarColeta(id, 'OK', resumo, null);
    return { id, status: 'OK', resumo };
  } catch (e) {
    finalizarColeta(id, 'ERRO', resumo, e.message);
    return { id, status: 'ERRO', resumo, erro: e.message };
  } finally {
    emExecucao = null;
  }
}

function estado() { return emExecucao; }

module.exports = {
  executar, estado, hashtagsUsadas7d, verificarToken,
  coletarConta, coletarHashtags, coletarInteracoes, sincronizarConversas, enriquecerLeads, enriquecerLead,
  classificarLeadIa, classificarPendentesIa,
};
