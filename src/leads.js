'use strict';
// ============================================================
// Leads - pontuação pelo perfil de cliente ideal (ICP) e CRM leve
// ICP do WilPrintFlow: quem imprime em 3D e vende (print farms, lojas,
// makers sob encomenda) e precisa gerir pedidos/precificar.
// ============================================================
const { db, agora, obterConfigJson, definirConfigJson, registrarHistorico } = require('./db');

const PALAVRAS_PADRAO = [
  // núcleo: quem imprime em 3D como negócio
  { termo: 'print farm', peso: 40 }, { termo: 'printfarm', peso: 40 }, { termo: 'fazenda de impressao', peso: 40 },
  { termo: 'impressao 3d', peso: 30 }, { termo: 'impressao3d', peso: 30 }, { termo: 'impressoes 3d', peso: 30 },
  { termo: 'impressora 3d', peso: 25 }, { termo: 'impressoras 3d', peso: 25 }, { termo: '3d print', peso: 25 }, { termo: '3dprint', peso: 25 },
  // sinais comerciais (vende / recebe pedidos)
  { termo: 'sob encomenda', peso: 25 }, { termo: 'encomenda', peso: 20 }, { termo: 'orcamento', peso: 20 },
  { termo: 'pedidos', peso: 15 }, { termo: 'atacado', peso: 15 }, { termo: 'loja', peso: 12 }, { termo: 'catalogo', peso: 12 },
  { termo: 'vendas', peso: 10 }, { termo: 'frete', peso: 10 }, { termo: 'entrega', peso: 6 },
  { termo: 'whatsapp', peso: 12 }, { termo: 'wa.me', peso: 15 }, { termo: 'link na bio', peso: 8 }, { termo: 'direct', peso: 6 },
  { termo: 'shopee', peso: 12 }, { termo: 'mercado livre', peso: 12 }, { termo: 'elo7', peso: 12 },
  // materiais e máquinas
  { termo: 'filamento', peso: 10 }, { termo: 'resina', peso: 8 }, { termo: 'petg', peso: 8 }, { termo: 'pla', peso: 5 }, { termo: 'abs', peso: 5 },
  { termo: 'bambu lab', peso: 15 }, { termo: 'bambulab', peso: 15 }, { termo: 'creality', peso: 12 }, { termo: 'ender', peso: 10 },
  { termo: 'prusa', peso: 12 }, { termo: 'elegoo', peso: 10 }, { termo: 'anycubic', peso: 10 }, { termo: 'p1s', peso: 8 }, { termo: 'x1c', peso: 8 }, { termo: 'a1 mini', peso: 8 },
  // produtos típicos
  { termo: 'personalizado', peso: 10 }, { termo: 'action figure', peso: 8 }, { termo: 'miniatura', peso: 8 },
  { termo: 'articulado', peso: 6 }, { termo: 'chaveiro', peso: 6 }, { termo: 'cosplay', peso: 6 }, { termo: 'decoracao', peso: 4 },
  { termo: 'maker', peso: 10 }, { termo: 'makerspace', peso: 8 },
  // sinais de empreendedor
  { termo: 'empreendedor', peso: 8 }, { termo: 'negocio', peso: 8 }, { termo: 'cnpj', peso: 10 }, { termo: 'mei', peso: 6 }, { termo: 'renda extra', peso: 8 },
];

const NEGATIVAS_PADRAO = [
  { termo: 'curso', peso: -25 }, { termo: 'aprenda', peso: -10 }, { termo: 'mentoria', peso: -15 }, { termo: 'turma', peso: -10 },
  { termo: 'vaga', peso: -15 }, { termo: 'emprego', peso: -15 }, { termo: 'hobby', peso: -15 },
  { termo: 'sorteio', peso: -8 }, { termo: 'giveaway', peso: -8 }, { termo: 'assistencia tecnica', peso: -10 },
  { termo: 'software', peso: -15 }, { termo: 'saas', peso: -20 }, { termo: 'gestao para', peso: -15 }, { termo: 'sistema para', peso: -15 },
  { termo: 'revenda', peso: -12 }, { termo: 'distribuidor oficial', peso: -15 }, { termo: 'loja de impressoras', peso: -15 },
];

const LIMIARES_PADRAO = { quente: 60, morno: 35, frio: 15 };
const STATUS_VALIDOS = ['NOVO', 'CONTATADO', 'RESPONDEU', 'TRIAL', 'CLIENTE', 'DESCARTADO'];
const CLASSIFICACOES = ['QUENTE', 'MORNO', 'FRIO', 'FORA'];

// ---------------------------------------------------------------
// Configuração do ICP (editável pelo painel)
// ---------------------------------------------------------------
function obterIcp() {
  return {
    palavras: obterConfigJson('icp_palavras', PALAVRAS_PADRAO),
    negativas: obterConfigJson('icp_negativas', NEGATIVAS_PADRAO),
    limiares: { ...LIMIARES_PADRAO, ...(obterConfigJson('icp_limiares', {}) || {}) },
    seguidoresMin: Number(obterConfigJson('icp_seguidores_min', 200)),
    seguidoresMax: Number(obterConfigJson('icp_seguidores_max', 30000)),
  };
}
function salvarIcp({ palavras, negativas, limiares, seguidoresMin, seguidoresMax }) {
  const limpar = (lista, sinal) => (Array.isArray(lista) ? lista : [])
    .map((p) => ({ termo: normalizar(p.termo), peso: Number(p.peso) || 0 }))
    .filter((p) => p.termo && (sinal > 0 ? p.peso > 0 : p.peso < 0));
  if (palavras) definirConfigJson('icp_palavras', limpar(palavras, 1));
  if (negativas) definirConfigJson('icp_negativas', limpar(negativas, -1));
  if (limiares) definirConfigJson('icp_limiares', {
    quente: Number(limiares.quente) || LIMIARES_PADRAO.quente,
    morno: Number(limiares.morno) || LIMIARES_PADRAO.morno,
    frio: Number(limiares.frio) || LIMIARES_PADRAO.frio,
  });
  if (seguidoresMin !== undefined) definirConfigJson('icp_seguidores_min', Number(seguidoresMin) || 0);
  if (seguidoresMax !== undefined) definirConfigJson('icp_seguidores_max', Number(seguidoresMax) || 0);
  return obterIcp();
}
function restaurarIcpPadrao() {
  definirConfigJson('icp_palavras', PALAVRAS_PADRAO);
  definirConfigJson('icp_negativas', NEGATIVAS_PADRAO);
  definirConfigJson('icp_limiares', LIMIARES_PADRAO);
  definirConfigJson('icp_seguidores_min', 200);
  definirConfigJson('icp_seguidores_max', 30000);
  return obterIcp();
}

// ---------------------------------------------------------------
// Texto
// ---------------------------------------------------------------
function normalizar(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
}
function extrairMencoes(texto) {
  const set = new Set();
  const re = /@([a-z0-9_](?:[a-z0-9._]{0,28}[a-z0-9_])?)/gi;
  let m;
  while ((m = re.exec(String(texto || '')))) set.add(m[1].toLowerCase());
  return [...set];
}
function extrairHashtags(texto) {
  const set = new Set();
  const re = /#([\p{L}\p{N}_]{2,60})/gu;
  let m;
  while ((m = re.exec(String(texto || '')))) set.add(m[1].toLowerCase());
  return [...set];
}

// Pontua um texto pelas palavras do ICP. Cada termo conta uma vez.
function pontuarTexto(texto, icp = obterIcp()) {
  const t = ` ${normalizar(texto).replace(/[\n\r]+/g, ' ')} `;
  if (!t.trim()) return { pontos: 0, termos: [] };
  let pontos = 0;
  const termos = [];
  const testar = (lista) => {
    for (const p of lista) {
      const termo = normalizar(p.termo);
      if (!termo) continue;
      // termos curtos (<= 3) precisam ser palavra inteira para evitar falsos positivos (pla, abs, mei)
      const ok = termo.length <= 3
        ? new RegExp(`(^|[^a-z0-9])${termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(t)
        : t.includes(termo);
      if (ok) { pontos += Number(p.peso) || 0; termos.push(p.termo); }
    }
  };
  testar(icp.palavras);
  testar(icp.negativas);
  return { pontos, termos };
}

function classificarPorScore(score, limiares = obterIcp().limiares) {
  if (score >= limiares.quente) return 'QUENTE';
  if (score >= limiares.morno) return 'MORNO';
  if (score >= limiares.frio) return 'FRIO';
  return 'FORA';
}

// ---------------------------------------------------------------
// Pontuação completa de um lead (bio + posts + sinais quantitativos)
// ---------------------------------------------------------------
function pontuarLead(lead, icp = obterIcp()) {
  const sinais = [];
  let score = 0;

  // 1) Texto do perfil
  // separador " | " evita que o fim de um campo emende com o início do outro ("...3D" + "Print farm")
  const bio = pontuarTexto(`${lead.nome || ''} | ${lead.biografia || ''} | ${lead.site || ''}`, icp);
  if (bio.pontos) { score += bio.pontos; sinais.push({ tipo: 'perfil', pontos: bio.pontos, termos: bio.termos }); }

  // 2) Legendas recentes (meio peso, teto 40)
  let posts = [];
  try { posts = typeof lead.posts_recentes === 'string' ? JSON.parse(lead.posts_recentes) : (lead.posts_recentes || []); } catch { posts = []; }
  if (posts.length) {
    const legendas = posts.map((p) => p.caption || p.legenda || '').join('\n');
    const pl = pontuarTexto(legendas, icp);
    const pts = Math.min(40, Math.round(pl.pontos / 2));
    if (pts) { score += pts; sinais.push({ tipo: 'posts', pontos: pts, termos: pl.termos }); }
  }

  // 3) Texto de origem (comentário/legenda que trouxe o lead)
  if (lead.texto_origem) {
    const po = pontuarTexto(lead.texto_origem, icp);
    const pts = Math.min(30, Math.round(po.pontos / 2));
    if (pts) { score += pts; sinais.push({ tipo: 'origem', pontos: pts, termos: po.termos }); }
  }

  // 4) Interagiu com a gente (comentou, marcou, mencionou)
  if (['comentario', 'marcacao', 'mencao', 'mensagem'].includes(lead.origem)) {
    score += 15; sinais.push({ tipo: 'interacao', pontos: 15, termos: [lead.origem] });
  }

  // 5) Tamanho da conta (ICP = pequenos e médios negócios)
  const seg = Number(lead.seguidores);
  if (Number.isFinite(seg) && seg > 0) {
    if (seg >= icp.seguidoresMin && seg <= icp.seguidoresMax) { score += 8; sinais.push({ tipo: 'seguidores', pontos: 8, termos: [`${seg} na faixa ICP`] }); }
    else if (seg > icp.seguidoresMax && seg <= icp.seguidoresMax * 4) { score += 3; sinais.push({ tipo: 'seguidores', pontos: 3, termos: [`${seg} acima da faixa`] }); }
    else if (seg > icp.seguidoresMax * 4) { score -= 5; sinais.push({ tipo: 'seguidores', pontos: -5, termos: [`${seg} muito grande`] }); }
  }

  // 6) Conta profissional, site e volume de posts (sinais fracos: somam pouco)
  if (lead.eh_business === 1) { score += 6; sinais.push({ tipo: 'business', pontos: 6, termos: ['conta profissional'] }); }
  if (lead.site) { score += 5; sinais.push({ tipo: 'site', pontos: 5, termos: [lead.site] }); }
  if (Number(lead.midias) >= 30) { score += 3; sinais.push({ tipo: 'atividade', pontos: 3, termos: [`${lead.midias} posts`] }); }

  // 7) Sem evidência de impressão 3D em nenhum texto, o lead não passa de MORNO
  const textoTotal = [lead.nome, lead.biografia, lead.site, lead.texto_origem,
    ...posts.map((p) => p.caption || p.legenda || '')].join(' | ');
  const temNucleo = temEvidencia3d(textoTotal);
  score = Math.max(0, Math.min(100, Math.round(score)));
  if (!temNucleo && score >= icp.limiares.quente) {
    score = icp.limiares.quente - 1;
    sinais.push({ tipo: 'limite', pontos: 0, termos: ['sem menção a impressão 3D: limitado a MORNO'] });
  }
  if (!temSinalComercial(textoTotal) && score >= icp.limiares.quente) {
    score = icp.limiares.quente - 1;
    sinais.push({ tipo: 'limite', pontos: 0, termos: ['sem sinal de venda/encomenda: limitado a MORNO'] });
  }
  return { score, classificacao: classificarPorScore(score, icp.limiares), sinais };
}

// Termos que comprovam que a conta imprime em 3D (exigidos para QUENTE)
const NUCLEO_3D = ['print farm', 'printfarm', 'fazenda de impressao', 'impressao 3d', 'impressao3d', 'impressoes 3d',
  'impressora', 'impresso em 3d', 'impressos em 3d', 'impressa em 3d', 'impressas em 3d', '3d print', '3dprint',
  '3d printing', 'filamento', 'resina', 'bambu', 'creality', 'ender', 'prusa', 'elegoo', 'anycubic', 'petg', 'fdm', 'sla', '3d'];
function temEvidencia3d(texto) {
  const t = ` ${normalizar(texto).replace(/[\n\r]+/g, ' ')} `;
  return NUCLEO_3D.some((termo) => (termo.length <= 3
    ? new RegExp(`(^|[^a-z0-9])${termo}([^a-z0-9]|$)`).test(t)
    : t.includes(termo)));
}

// Termos que indicam operação comercial (vende, recebe pedidos) - exigidos para QUENTE
const SINAIS_COMERCIAIS = ['sob encomenda', 'encomenda', 'orcamento', 'pedido', 'atacado', 'loja', 'catalogo', 'venda',
  'frete', 'entrega', 'whatsapp', 'wa.me', 'link na bio', 'direct', 'shopee', 'mercado livre', 'elo7', 'personalizad',
  'cnpj', 'cliente', 'preco', 'promocao', 'compre', 'compra', 'faco', 'fazemos', 'producao', 'print farm', 'printfarm'];
function temSinalComercial(texto) {
  const t = normalizar(texto);
  return SINAIS_COMERCIAIS.some((termo) => t.includes(termo));
}

// Separa o corpo da legenda do bloco de hashtags (a tag "#impressao3d" não prova operação comercial)
function separarHashtags(legenda) {
  const tags = [];
  const corpo = String(legenda || '').replace(/#([\p{L}\p{N}_]+)/gu, (_, tag) => { tags.push(tag); return ' '; });
  return { corpo, tags };
}

// Legenda escrita em outro idioma: mercado fora do Brasil, fora do ICP
const PT = [' de ', ' para ', ' pra ', ' com ', ' que ', ' voce ', ' nao ', ' uma ', ' seu ', ' sua ', ' pedido', ' orcamento', ' impressao'];
const EN = [' the ', ' and ', ' with ', ' your ', ' this ', ' our ', ' print ', ' printing ', ' printer '];
const DE = [' und ', ' der ', ' die ', ' das ', ' mit ', ' drucker'];
function pareceEstrangeira(texto) {
  const t = ` ${normalizar(texto).replace(/[\n\r]+/g, ' ')} `;
  const conta = (lista) => lista.filter((w) => t.includes(w)).length;
  const pt = conta(PT);
  return pt === 0 && (conta(EN) >= 2 || conta(DE) >= 2);
}

// Sinais comerciais distintos na legenda (orçamento + WhatsApp + encomenda vale mais que só um)
function contarSinaisComerciais(texto) {
  const t = normalizar(texto);
  return SINAIS_COMERCIAIS.filter((termo) => t.includes(termo)).length;
}

// Pontua a legenda de um post público. QUENTE exige impressão 3D + sinal comercial na legenda.
// Corpo do texto vale cheio; hashtags valem 40%; acima de 70 a escala comprime para não saturar em 100.
function pontuarPost(legenda, icp = obterIcp()) {
  const { corpo, tags } = separarHashtags(legenda);
  const ptCorpo = pontuarTexto(corpo, icp);
  const ptTags = pontuarTexto(tags.join(' '), icp);
  const jaContados = new Set(ptCorpo.termos.map(normalizar));
  let pontos = ptCorpo.pontos;
  const termos = [...ptCorpo.termos];
  for (const termo of ptTags.termos) {
    if (jaContados.has(normalizar(termo))) continue;
    const peso = [...icp.palavras, ...icp.negativas].find((p) => normalizar(p.termo) === normalizar(termo));
    pontos += 0.4 * (Number(peso && peso.peso) || 0);
    termos.push(termo);
  }
  const sinais = contarSinaisComerciais(corpo);
  if (sinais >= 2) pontos += Math.min(15, (sinais - 1) * 5);
  if (tags.length > 15) pontos -= 10; // legenda-cabide de hashtags
  if (pareceEstrangeira(corpo)) pontos -= 40;
  let score = pontos <= 70 ? pontos : 70 + (pontos - 70) * 0.3;
  score = Math.round(Math.max(0, Math.min(100, score)));
  if (score >= icp.limiares.quente && !(temEvidencia3d(legenda) && temSinalComercial(corpo))) {
    score = icp.limiares.quente - 1;
  }
  return { score, termos };
}

// ---------------------------------------------------------------
// CRM
// ---------------------------------------------------------------
function obterLeadPorUsername(username) {
  return db.prepare('SELECT * FROM leads WHERE username=?').get(normalizar(username).replace(/^@/, ''));
}
function obterLead(id) {
  return db.prepare('SELECT * FROM leads WHERE id=?').get(id);
}

// Cria o lead se não existir; devolve o registro. Nunca rebaixa origem já existente.
function registrarLead({ username, origem = 'manual', origemDetalhe = null, textoOrigem = null, dados = {} }) {
  const user = normalizar(username).replace(/^@/, '');
  if (!user || user.length < 2) return null;
  const existente = obterLeadPorUsername(user);
  const ts = agora();
  if (existente) {
    if (existente.origem === 'manual' && origem !== 'manual') {
      db.prepare('UPDATE leads SET origem=?, origem_detalhe=?, atualizado_em=? WHERE id=?')
        .run(origem, origemDetalhe, ts, existente.id);
    }
    return obterLead(existente.id);
  }
  const base = {
    username: user, origem, origem_detalhe: origemDetalhe, texto_origem: textoOrigem,
    nome: dados.nome || null, biografia: dados.biografia || null, site: dados.site || null,
    seguidores: dados.seguidores ?? null, seguindo: dados.seguindo ?? null, midias: dados.midias ?? null,
    foto_url: dados.foto_url || null, eh_business: dados.eh_business ?? null, ig_id: dados.ig_id || null,
    posts_recentes: dados.posts_recentes ? JSON.stringify(dados.posts_recentes) : null,
  };
  const p = pontuarLead(base);
  const r = db.prepare(`INSERT INTO leads(username, ig_id, nome, biografia, site, seguidores, seguindo, midias, foto_url,
      eh_business, origem, origem_detalhe, score, classificacao, sinais, status, posts_recentes, enriquecido_em, criado_em, atualizado_em)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'NOVO',?,?,?,?)`)
    .run(base.username, base.ig_id, base.nome, base.biografia, base.site, base.seguidores, base.seguindo, base.midias,
      base.foto_url, base.eh_business, origem, origemDetalhe, p.score, p.classificacao, JSON.stringify(p.sinais),
      base.posts_recentes, dados.enriquecido_em || null, ts, ts);
  const id = Number(r.lastInsertRowid);
  registrarHistorico(id, 'sistema', `Lead criado via ${origem}${origemDetalhe ? ` (${origemDetalhe})` : ''}. Score inicial ${p.score} (${p.classificacao}).`);
  return obterLead(id);
}

// Atualiza dados de perfil (business discovery) e recalcula o score
function enriquecerLead(id, perfil, { ehBusiness = 1 } = {}) {
  const lead = obterLead(id);
  if (!lead) return null;
  const posts = perfil && perfil.media && Array.isArray(perfil.media.data) ? perfil.media.data : [];
  const dados = {
    ...lead,
    ig_id: perfil && perfil.id ? String(perfil.id) : lead.ig_id,
    nome: (perfil && perfil.name) || lead.nome,
    biografia: (perfil && perfil.biography) || lead.biografia,
    site: (perfil && perfil.website) || lead.site,
    seguidores: perfil && perfil.followers_count !== undefined ? perfil.followers_count : lead.seguidores,
    seguindo: perfil && perfil.follows_count !== undefined ? perfil.follows_count : lead.seguindo,
    midias: perfil && perfil.media_count !== undefined ? perfil.media_count : lead.midias,
    foto_url: (perfil && perfil.profile_picture_url) || lead.foto_url,
    eh_business: ehBusiness,
    posts_recentes: posts.length ? posts : lead.posts_recentes,
  };
  const p = pontuarLead(dados);
  const ts = agora();
  db.prepare(`UPDATE leads SET ig_id=?, nome=?, biografia=?, site=?, seguidores=?, seguindo=?, midias=?, foto_url=?, eh_business=?,
      posts_recentes=?, score=?, classificacao=?, sinais=?, enriquecido_em=?, atualizado_em=? WHERE id=?`)
    .run(dados.ig_id, dados.nome, dados.biografia, dados.site, dados.seguidores, dados.seguindo, dados.midias, dados.foto_url,
      dados.eh_business, posts.length ? JSON.stringify(posts) : (typeof lead.posts_recentes === 'string' ? lead.posts_recentes : null),
      p.score, p.classificacao, JSON.stringify(p.sinais), ts, ts, id);
  return obterLead(id);
}

function recalcularLead(id) {
  const lead = obterLead(id);
  if (!lead) return null;
  const p = pontuarLead(lead);
  db.prepare('UPDATE leads SET score=?, classificacao=?, sinais=?, atualizado_em=? WHERE id=?')
    .run(p.score, p.classificacao, JSON.stringify(p.sinais), agora(), id);
  return obterLead(id);
}
function recalcularTodos() {
  const ids = db.prepare('SELECT id FROM leads').all().map((r) => r.id);
  const tx = db.prepare('UPDATE leads SET score=?, classificacao=?, sinais=?, atualizado_em=? WHERE id=?');
  let n = 0;
  for (const id of ids) {
    const lead = obterLead(id);
    const p = pontuarLead(lead);
    tx.run(p.score, p.classificacao, JSON.stringify(p.sinais), agora(), id);
    n++;
  }
  return n;
}

function atualizarLead(id, campos) {
  const lead = obterLead(id);
  if (!lead) return null;
  const permitidos = ['status', 'observacoes', 'proximo_passo', 'nome', 'biografia', 'site', 'classificacao',
    'ia_abordagem', 'ia_segmento', 'ia_motivo', 'ia_classificacao', 'ia_score', 'origem_detalhe'];
  const sets = [];
  const vals = [];
  for (const k of permitidos) {
    if (campos[k] === undefined) continue;
    let v = campos[k];
    if (k === 'status') {
      v = String(v).toUpperCase();
      if (!STATUS_VALIDOS.includes(v)) throw new Error(`Status inválido: ${v}`);
      if (v !== lead.status) registrarHistorico(id, 'status', `${lead.status} → ${v}`);
      if (['CONTATADO', 'RESPONDEU'].includes(v)) { sets.push('ultimo_contato=?'); vals.push(agora()); }
    }
    if (k === 'classificacao') {
      v = String(v).toUpperCase();
      if (!CLASSIFICACOES.includes(v)) throw new Error(`Classificação inválida: ${v}`);
    }
    sets.push(`${k}=?`); vals.push(v === '' ? null : v);
  }
  if (campos.nota) registrarHistorico(id, 'nota', String(campos.nota));
  if (campos.contato) { registrarHistorico(id, 'contato', String(campos.contato)); sets.push('ultimo_contato=?'); vals.push(agora()); }
  if (sets.length) {
    sets.push('atualizado_em=?'); vals.push(agora()); vals.push(id);
    db.prepare(`UPDATE leads SET ${sets.join(', ')} WHERE id=?`).run(...vals);
  }
  return obterLead(id);
}

module.exports = {
  PALAVRAS_PADRAO, NEGATIVAS_PADRAO, LIMIARES_PADRAO, STATUS_VALIDOS, CLASSIFICACOES,
  obterIcp, salvarIcp, restaurarIcpPadrao,
  normalizar, extrairMencoes, extrairHashtags, pontuarTexto, classificarPorScore, pontuarLead,
  temEvidencia3d, temSinalComercial, pareceEstrangeira, pontuarPost,
  obterLead, obterLeadPorUsername, registrarLead, enriquecerLead, recalcularLead, recalcularTodos, atualizarLead,
};
