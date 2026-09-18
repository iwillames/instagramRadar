'use strict';
// ============================================================
// Relatório de status: audiência, conteúdo, leads e pendências
// ============================================================
const { db, hojeISO, diasAtrasISO, obterConfig } = require('./db');
const ig = require('./instagram_api');
const coleta = require('./coleta');

function gerar(dias = 7) {
  dias = Math.min(Math.max(1, Number(dias) || 7), 90);
  const snaps = db.prepare('SELECT * FROM conta_snapshots ORDER BY data').all();
  const comSeguidores = snaps.filter((s) => s.seguidores !== null && s.seguidores !== undefined);
  const ultimo = comSeguidores.at(-1) || snaps.at(-1) || null;
  const emOuAntes = (data) => comSeguidores.filter((s) => s.data <= data).at(-1) || null;
  const delta = (n) => {
    if (!ultimo || ultimo.seguidores === null) return null;
    const ref = emOuAntes(diasAtrasISO(n));
    return ref ? ultimo.seguidores - ref.seguidores : null;
  };
  const inicio = diasAtrasISO(dias);
  const periodo = snaps.filter((s) => s.data > inicio);
  const soma = (k) => periodo.reduce((acc, s) => acc + (Number(s[k]) || 0), 0);
  const anterior = snaps.filter((s) => s.data > diasAtrasISO(dias * 2) && s.data <= inicio);
  const somaAnt = (k) => anterior.reduce((acc, s) => acc + (Number(s[k]) || 0), 0);

  const corte = new Date(Date.now() - dias * 86400000).toISOString();
  const topPosts = db.prepare(`SELECT id, tipo, legenda, permalink, publicado_em, curtidas, comentarios, alcance, salvos,
      compartilhamentos, visualizacoes,
      (COALESCE(curtidas,0) + COALESCE(comentarios,0)*3 + COALESCE(salvos,0)*2 + COALESCE(compartilhamentos,0)*3) AS engajamento
    FROM midias ORDER BY engajamento DESC LIMIT 5`).all();
  const postsPeriodo = db.prepare('SELECT COUNT(*) n FROM midias WHERE publicado_em >= ?').get(corte).n;

  const novosPorClass = {};
  for (const r of db.prepare('SELECT classificacao, COUNT(*) n FROM leads WHERE criado_em >= ? GROUP BY classificacao').all(corte)) {
    novosPorClass[r.classificacao] = r.n;
  }
  const funil = {};
  for (const r of db.prepare('SELECT status, COUNT(*) n FROM leads GROUP BY status').all()) funil[r.status] = r.n;
  const quentes = db.prepare(`SELECT id, username, nome, score, classificacao, ia_classificacao, ia_score, ia_segmento, origem,
      origem_detalhe, seguidores, site
    FROM leads WHERE status='NOVO' AND (classificacao='QUENTE' OR ia_classificacao='QUENTE')
    ORDER BY COALESCE(ia_score, score) DESC LIMIT 10`).all();
  const seguimento = db.prepare(`SELECT id, username, nome, status, ultimo_contato, proximo_passo
    FROM leads WHERE status IN ('CONTATADO','RESPONDEU','TRIAL') AND (ultimo_contato IS NULL OR ultimo_contato < ?)
    ORDER BY ultimo_contato LIMIT 10`).all(new Date(Date.now() - 3 * 86400000).toISOString());
  const pendentes = db.prepare(`SELECT i.id, i.tipo, i.username, i.texto, i.permalink, i.ocorrido_em, l.classificacao AS lead_classificacao
    FROM interacoes i LEFT JOIN leads l ON l.id = i.lead_id
    WHERE i.respondido=0 ORDER BY i.ocorrido_em DESC LIMIT 20`).all();
  const interacoesPeriodo = db.prepare('SELECT tipo, COUNT(*) n FROM interacoes WHERE ocorrido_em >= ? GROUP BY tipo').all(corte);
  const hashtags = db.prepare(`SELECT h.tag, h.ativa, h.total_posts, h.posts_quentes, h.ultima_coleta, h.erro,
      (SELECT COUNT(*) FROM posts_hashtag p WHERE p.hashtag_id=h.id AND p.coletado_em >= ?) AS novos_periodo
    FROM hashtags h WHERE h.ativa=1 ORDER BY h.posts_quentes DESC, h.total_posts DESC`).all(corte);
  const postsQuentesNovos = db.prepare(`SELECT p.id, p.legenda, p.permalink, p.score_icp, p.publicado_em, h.tag
    FROM posts_hashtag p JOIN hashtags h ON h.id=p.hashtag_id
    WHERE p.visto=0 AND p.score_icp >= 35 ORDER BY p.score_icp DESC, p.publicado_em DESC LIMIT 10`).all();
  const ultimaColeta = db.prepare('SELECT * FROM coletas ORDER BY id DESC LIMIT 1').get() || null;

  // Alertas operacionais
  const alertas = [];
  const expira = obterConfig('token_expira_em');
  if (expira) {
    const ms = Date.parse(expira) - Date.now();
    if (ms <= 0) alertas.push({ nivel: 'erro', texto: 'Token da Meta expirado. Gere um novo token em Configurações.' });
    else if (ms < 86400000) alertas.push({ nivel: 'aviso', texto: `Token da Meta de curta duração: expira em ${Math.max(1, Math.round(ms / 3600000))} hora(s). Salve o Segredo do app em Configurações para convertê-lo em token de 60 dias.` });
    else if (ms <= 10 * 86400000) alertas.push({ nivel: 'aviso', texto: `Token da Meta expira em ${Math.floor(ms / 86400000)} dia(s).` });
  }
  if (!ig.configurado()) alertas.push({ nivel: 'aviso', texto: 'Conta Instagram não conectada: os dados exibidos são de demonstração ou estão desatualizados.' });
  if (ultimaColeta && ultimaColeta.status === 'ERRO') alertas.push({ nivel: 'erro', texto: `Última coleta falhou: ${ultimaColeta.erro}` });
  if (ultimaColeta && ultimaColeta.fim && Date.now() - Date.parse(ultimaColeta.fim) > 2 * 86400000) {
    alertas.push({ nivel: 'aviso', texto: 'Nenhuma coleta nas últimas 48 horas.' });
  }
  const lim = coleta.hashtagsUsadas7d();
  if (lim.restantes <= 3) alertas.push({ nivel: 'aviso', texto: `Limite de hashtags quase esgotado: ${lim.usadas}/30 na janela de 7 dias.` });
  if (pendentes.length) alertas.push({ nivel: 'info', texto: `${pendentes.length} interação(ões) aguardando resposta.` });
  if (quentes.length) alertas.push({ nivel: 'info', texto: `${quentes.length} lead(s) quente(s) ainda sem contato.` });
  const d1 = delta(1);
  if (d1 !== null && d1 < 0) alertas.push({ nivel: 'aviso', texto: `Perda de ${Math.abs(d1)} seguidor(es) nas últimas 24h.` });

  const variacao = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);

  return {
    gerado_em: new Date().toISOString(),
    periodo_dias: dias,
    conta: {
      username: obterConfig('ig_username') || null,
      conectado: ig.configurado(),
      modo_demo: obterConfig('modo_demo') === '1',
    },
    audiencia: {
      seguidores: ultimo ? ultimo.seguidores : null,
      seguindo: ultimo ? ultimo.seguindo : null,
      midias: ultimo ? ultimo.midias : null,
      delta_1d: d1,
      delta_7d: delta(7),
      delta_30d: delta(30),
      novos_seguidores_periodo: soma('novos_seguidores'),
      novos_seguidores_anterior: somaAnt('novos_seguidores'),
      alcance_periodo: soma('alcance'),
      alcance_var_pct: variacao(soma('alcance'), somaAnt('alcance')),
      visualizacoes_periodo: soma('visualizacoes'),
      visitas_perfil_periodo: soma('visitas_perfil'),
      visitas_var_pct: variacao(soma('visitas_perfil'), somaAnt('visitas_perfil')),
      cliques_site_periodo: soma('cliques_site'),
      interacoes_periodo: soma('interacoes'),
      serie: periodo.map((s) => ({ data: s.data, seguidores: s.seguidores, novos_seguidores: s.novos_seguidores, alcance: s.alcance, visitas_perfil: s.visitas_perfil })),
    },
    conteudo: { posts_no_periodo: postsPeriodo, top_posts: topPosts },
    leads: { novos_por_classificacao: novosPorClass, funil, quentes_para_contato: quentes, seguimento_atrasado: seguimento },
    interacoes: { pendentes, no_periodo: interacoesPeriodo },
    monitoramento: { hashtags, posts_quentes_nao_vistos: postsQuentesNovos, limite_hashtags: lim },
    ultima_coleta: ultimaColeta,
    alertas,
  };
}

const fmt = (n) => (n === null || n === undefined ? '-' : Number(n).toLocaleString('pt-BR'));
const sinal = (n) => (n === null || n === undefined ? '-' : (n > 0 ? `+${fmt(n)}` : fmt(n)));
const dataBr = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '-');
const corta = (t, n = 80) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

function paraMarkdown(r) {
  const a = r.audiencia;
  const linhas = [];
  linhas.push(`# Radar Instagram · ${r.conta.username ? `@${r.conta.username}` : 'conta não conectada'}`);
  linhas.push(`_Relatório dos últimos ${r.periodo_dias} dias · gerado em ${new Date(r.gerado_em).toLocaleString('pt-BR')}${r.conta.modo_demo ? ' · DADOS DE DEMONSTRAÇÃO' : ''}_`);
  linhas.push('');
  if (r.alertas.length) {
    linhas.push('## Alertas');
    for (const al of r.alertas) linhas.push(`- ${al.nivel === 'erro' ? '🔴' : al.nivel === 'aviso' ? '🟡' : 'ℹ️'} ${al.texto}`);
    linhas.push('');
  }
  linhas.push('## Audiência');
  linhas.push('| Indicador | Valor |');
  linhas.push('|---|---|');
  linhas.push(`| Seguidores | ${fmt(a.seguidores)} (${sinal(a.delta_1d)} em 24h · ${sinal(a.delta_7d)} em 7d · ${sinal(a.delta_30d)} em 30d) |`);
  linhas.push(`| Novos seguidores no período | ${fmt(a.novos_seguidores_periodo)}${a.novos_seguidores_anterior ? ` (período anterior: ${fmt(a.novos_seguidores_anterior)})` : ''} |`);
  linhas.push(`| Alcance no período | ${fmt(a.alcance_periodo)}${a.alcance_var_pct !== null ? ` (${sinal(a.alcance_var_pct)}% vs período anterior)` : ''} |`);
  linhas.push(`| Visualizações | ${fmt(a.visualizacoes_periodo)} |`);
  linhas.push(`| Visitas ao perfil | ${fmt(a.visitas_perfil_periodo)}${a.visitas_var_pct !== null ? ` (${sinal(a.visitas_var_pct)}%)` : ''} |`);
  linhas.push(`| Cliques no site | ${fmt(a.cliques_site_periodo)} |`);
  linhas.push(`| Posts publicados | ${fmt(r.conteudo.posts_no_periodo)} |`);
  linhas.push('');
  if (r.conteudo.top_posts.length) {
    linhas.push('## Conteúdo que mais engajou');
    r.conteudo.top_posts.forEach((p, i) => {
      linhas.push(`${i + 1}. ${corta(p.legenda, 70) || '(sem legenda)'} — ${fmt(p.curtidas)} curtidas · ${fmt(p.comentarios)} comentários${p.alcance ? ` · alcance ${fmt(p.alcance)}` : ''}${p.permalink ? ` · ${p.permalink}` : ''}`);
    });
    linhas.push('');
  }
  linhas.push('## Prospecção');
  const f = r.leads.funil;
  linhas.push(`Funil: NOVO ${f.NOVO || 0} · CONTATADO ${f.CONTATADO || 0} · RESPONDEU ${f.RESPONDEU || 0} · TRIAL ${f.TRIAL || 0} · CLIENTE ${f.CLIENTE || 0} · DESCARTADO ${f.DESCARTADO || 0}`);
  const n = r.leads.novos_por_classificacao;
  linhas.push(`Novos leads no período: QUENTE ${n.QUENTE || 0} · MORNO ${n.MORNO || 0} · FRIO ${n.FRIO || 0} · FORA ${n.FORA || 0}`);
  linhas.push('');
  if (r.leads.quentes_para_contato.length) {
    linhas.push('### Leads quentes para contatar hoje');
    for (const l of r.leads.quentes_para_contato) {
      linhas.push(`- @${l.username}${l.nome ? ` (${l.nome})` : ''} — score ${l.ia_score ?? l.score}${l.ia_segmento ? ` · ${l.ia_segmento}` : ''} · via ${l.origem}${l.origem_detalhe ? ` ${l.origem_detalhe}` : ''}${l.seguidores ? ` · ${fmt(l.seguidores)} seguidores` : ''}`);
    }
    linhas.push('');
  }
  if (r.leads.seguimento_atrasado.length) {
    linhas.push('### Follow-up atrasado (sem contato há 3+ dias)');
    for (const l of r.leads.seguimento_atrasado) linhas.push(`- @${l.username} — ${l.status} · último contato ${dataBr(l.ultimo_contato)}${l.proximo_passo ? ` · próximo passo: ${l.proximo_passo}` : ''}`);
    linhas.push('');
  }
  if (r.interacoes.pendentes.length) {
    linhas.push('## Interações sem resposta');
    for (const i of r.interacoes.pendentes.slice(0, 10)) linhas.push(`- ${i.tipo} de @${i.username || '?'}: "${corta(i.texto, 90)}"${i.permalink ? ` · ${i.permalink}` : ''}`);
    linhas.push('');
  }
  if (r.monitoramento.hashtags.length) {
    linhas.push('## Hashtags monitoradas');
    linhas.push('| Hashtag | Posts | Aderentes ao ICP | Novos no período | Última coleta |');
    linhas.push('|---|---|---|---|---|');
    for (const h of r.monitoramento.hashtags) linhas.push(`| #${h.tag} | ${fmt(h.total_posts)} | ${fmt(h.posts_quentes)} | ${fmt(h.novos_periodo)} | ${h.erro ? `erro: ${corta(h.erro, 40)}` : dataBr(h.ultima_coleta)} |`);
    linhas.push(`Limite da Meta: ${r.monitoramento.limite_hashtags.usadas}/30 hashtags na janela de 7 dias.`);
    linhas.push('');
  }
  if (r.monitoramento.posts_quentes_nao_vistos.length) {
    linhas.push('## Posts aderentes ao ICP ainda não avaliados');
    for (const p of r.monitoramento.posts_quentes_nao_vistos) linhas.push(`- #${p.tag} · score ${p.score_icp} · ${corta(p.legenda, 70)} · ${p.permalink || ''}`);
    linhas.push('');
  }
  if (r.ultima_coleta) {
    linhas.push(`_Última coleta: ${new Date(r.ultima_coleta.inicio).toLocaleString('pt-BR')} · ${r.ultima_coleta.status}_`);
  }
  return linhas.join('\n');
}

module.exports = { gerar, paraMarkdown };
