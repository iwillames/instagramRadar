'use strict';
// ============================================================
// Funil de vendas do Direct e teste A/B de abertura (18/09/2026). Só leitura do banco.
//  abordados → responderam → receberam link → trial → cliente
// "Recebeu link" = alguma mensagem NOSSA enviada ao lead contém um dos links do produto.
// Trial/cliente ainda são marcados à mão no painel (status do lead): o Radar não enxerga os cadastros do sistema.
// ============================================================
const { db, obterConfig, definirConfig } = require('./db');

const um = (sql, ...a) => { try { return db.prepare(sql).get(...a) || {}; } catch { return {}; } };
const todos = (sql, ...a) => { try { return db.prepare(sql).all(...a); } catch { return []; } };
const pct = (a, b) => (b ? Math.min(100, Math.round((a / b) * 1000) / 10) : 0);
const LINK = "(e.texto LIKE '%wilprintflow.com.br%' OR e.texto LIKE '%wilprintflowapp.online%')";

// Cadastros reais no app (contagem por dia, sem dado pessoal). Desde 16/10/2026 chegam sozinhos a cada 30 min pela
// função radar-metricas do app (src/app_metricas.js). POST /api/funil/cadastros continua valendo para a sessão do Claude.
// Desde 05/10/2026 os links do Direct levam utm_campaign=<username do lead>, que o app grava em profiles.origem_cadastro.
// A mesma sessão manda `do_direct` (lista de usernames que se cadastraram) e o lead vira TRIAL sozinho (ver marcarTrials).
// Consulta no conector: SELECT origem_cadastro->>'utm_campaign' AS username, created_at::date AS dia FROM profiles
//   WHERE origem_cadastro->>'utm_medium' = 'dm'  (sem e-mail nem nome: só o username que nós mesmos pusemos no link).
function cadastrosApp({ dias = 30 } = {}) {
  let bruto = null; try { bruto = JSON.parse(obterConfig('funil_cadastros_app') || 'null'); } catch { bruto = null; }
  if (!bruto || !bruto.por_dia) return null;
  // Mesma janela da Visão geral (app_metricas): os últimos `dias` dias civis de São Paulo, hoje incluído.
  // Antes contava dias+1 em UTC, e o Funil mostrava 5 cadastros onde a Visão geral mostrava 3.
  const desde = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(Date.now() - (dias - 1) * 86400000));
  const porDia = Object.entries(bruto.por_dia).filter(([d]) => d >= desde).sort((a, b) => b[0].localeCompare(a[0])).map(([dia, n]) => ({ dia, cadastros: Number(n) || 0 }));
  return { total: porDia.reduce((s, x) => s + x.cadastros, 0), por_dia: porDia, atualizado_em: bruto.atualizado_em, dias };
}
function salvarCadastrosApp(porDia) {
  const limpo = {};
  for (const [dia, n] of Object.entries(porDia || {})) if (/^\d{4}-\d{2}-\d{2}$/.test(dia) && Number.isFinite(Number(n))) limpo[dia] = Number(n);
  let atual = {}; try { atual = (JSON.parse(obterConfig('funil_cadastros_app') || '{}').por_dia) || {}; } catch { atual = {}; }
  const novo = { por_dia: { ...atual, ...limpo }, atualizado_em: new Date().toISOString() };
  definirConfig('funil_cadastros_app', JSON.stringify(novo));
  return cadastrosApp({ dias: 30 });
}

function funil({ dias = 30 } = {}) {
  const desde = new Date(Date.now() - dias * 86400000).toISOString();
  const abordados = um("SELECT COUNT(DISTINCT lead_id) n FROM envios WHERE tipo='abordagem' AND status='ENVIADO' AND enviado_em >= ?", desde).n || 0;
  // Responderam = qualquer lead com resposta registrada no período (inclui os abordados à mão, antes do agente)
  const responderam = um("SELECT COUNT(DISTINCT lead_id) n FROM lead_historico WHERE tipo='resposta' AND criado_em >= ?", desde).n || 0;
  // Receberam o link = dos que responderam, quantos já receberam uma mensagem nossa com o link do produto
  const comLink = um(`SELECT COUNT(DISTINCT e.lead_id) n FROM envios e WHERE e.status='ENVIADO' AND e.enviado_em >= ? AND ${LINK}
    AND e.lead_id IN (SELECT lead_id FROM lead_historico WHERE tipo='resposta')`, desde).n || 0;
  const trial = um("SELECT COUNT(*) n FROM leads WHERE status='TRIAL' AND atualizado_em >= ?", desde).n || 0;
  const clientes = um("SELECT COUNT(*) n FROM leads WHERE status='CLIENTE' AND atualizado_em >= ?", desde).n || 0;
  const followups = um("SELECT COUNT(*) n FROM envios WHERE tipo='followup' AND status='ENVIADO' AND enviado_em >= ?", desde).n || 0;
  const emConversa = todos(`SELECT l.id, l.username, l.status, l.ultimo_contato,
      (SELECT substr(texto, 1, 140) FROM lead_historico h WHERE h.lead_id = l.id AND h.tipo='resposta' ORDER BY h.id DESC LIMIT 1) ultima_resposta,
      EXISTS (SELECT 1 FROM envios e WHERE e.lead_id = l.id AND e.status='ENVIADO' AND ${LINK}) recebeu_link
    FROM leads l WHERE l.status IN ('RESPONDEU','TRIAL','CLIENTE') ORDER BY l.atualizado_em DESC LIMIT 25`);
  return {
    dias, etapas: [
      { nome: 'Abordados', n: abordados, taxa: null },
      { nome: 'Responderam', n: responderam, taxa: pct(responderam, abordados) },
      { nome: 'Receberam o link', n: comLink, taxa: pct(comLink, responderam) },
      { nome: 'Em trial', n: trial, taxa: pct(trial, comLink) },
      { nome: 'Clientes', n: clientes, taxa: pct(clientes, trial) },
    ], followups, em_conversa: emConversa, cadastros_app: cadastrosApp({ dias }),
  };
}

// Resultado do teste A/B: por variante, quantas abordagens saíram e quantos leads responderam depois dela
function testeAB() {
  const linhas = todos(`SELECT COALESCE(e.variante, 'antes do teste') variante, COUNT(*) enviadas,
      SUM(EXISTS (SELECT 1 FROM lead_historico h WHERE h.lead_id = e.lead_id AND h.tipo='resposta' AND h.criado_em >= e.enviado_em)) responderam,
      ROUND(AVG(length(e.texto))) tamanho_medio, MIN(e.enviado_em) desde
    FROM envios e WHERE e.tipo='abordagem' AND e.status='ENVIADO' GROUP BY 1 ORDER BY 1`);
  const variantes = linhas.map((l) => ({ ...l, taxa: pct(l.responderam || 0, l.enviadas) }));
  const a = variantes.find((v) => v.variante === 'A'); const b = variantes.find((v) => v.variante === 'B');
  const naFila = todos("SELECT COALESCE(variante,'?') variante, COUNT(*) n FROM envios WHERE tipo='abordagem' AND status IN ('APROVADO','PENDENTE') GROUP BY 1");
  // Com poucas mensagens a diferença é ruído: só aponta vencedora com 40+ por variante e pelo menos 3 pontos de diferença
  let leitura = 'Ainda sem dados do teste.';
  if (a && b) {
    const minimo = Math.min(a.enviadas, b.enviadas);
    if (minimo < 40) leitura = `Cedo para concluir: ${a.enviadas} enviadas na A e ${b.enviadas} na B (mínimo confiável: 40 em cada).`;
    else if (Math.abs(a.taxa - b.taxa) < 3) leitura = `Empate técnico: A ${a.taxa}% × B ${b.taxa}%.`;
    else leitura = `Variante ${a.taxa > b.taxa ? 'A (dor primeiro)' : 'B (pergunta primeiro)'} na frente: A ${a.taxa}% × B ${b.taxa}%.`;
  }
  // Teste B × C (10/11/2026): a C nasceu depois de 1.000+ envios da B, então a comparação só vale do primeiro envio
  // da C em diante. E a taxa de resposta já era boa: o que decide é quantos chegam ao link do cadastro.
  const c = variantes.find((v) => v.variante === 'C');
  let teste_c = null;
  if (c && c.desde) {
    const lados = todos(`SELECT e.variante, COUNT(*) enviadas,
        SUM(EXISTS (SELECT 1 FROM lead_historico h WHERE h.lead_id = e.lead_id AND h.tipo='resposta' AND h.criado_em >= e.enviado_em)) responderam,
        SUM(EXISTS (SELECT 1 FROM envios r WHERE r.lead_id = e.lead_id AND r.tipo='resposta' AND r.status='ENVIADO' AND r.texto LIKE '%wilprintflow%')) receberam_link,
        SUM(EXISTS (SELECT 1 FROM leads l WHERE l.id = e.lead_id AND l.status IN ('TRIAL','CLIENTE'))) cadastros
      FROM envios e WHERE e.tipo='abordagem' AND e.status='ENVIADO' AND e.variante IN ('B','C') AND e.enviado_em >= ? GROUP BY 1 ORDER BY 1`, c.desde)
      .map((l) => ({ ...l, taxa_resposta: pct(l.responderam || 0, l.enviadas), taxa_link: pct(l.receberam_link || 0, l.enviadas) }));
    const lb = lados.find((l) => l.variante === 'B'); const lc = lados.find((l) => l.variante === 'C');
    let leituraC = 'Teste B × C ainda sem envios dos dois lados.';
    if (lb && lc) {
      const minimo = Math.min(lb.enviadas, lc.enviadas);
      leituraC = minimo < 40
        ? `Teste B × C, cedo para concluir: ${lb.enviadas} enviadas na B e ${lc.enviadas} na C (mínimo confiável: 40 em cada).`
        : `Teste B × C desde ${String(c.desde).slice(0, 10)}: receberam o link ${lb.taxa_link}% na B × ${lc.taxa_link}% na C; responderam ${lb.taxa_resposta}% × ${lc.taxa_resposta}%; cadastros ${lb.cadastros || 0} × ${lc.cadastros || 0}.`;
    }
    teste_c = { desde: c.desde, lados, leitura: leituraC };
    leitura = `${leituraC} (Histórico: ${leitura})`;
  }
  return { variantes, na_fila: naFila, leitura, teste_c };
}

// Cadastro atribuído pela UTM: lead que ainda não é TRIAL/CLIENTE passa a TRIAL, com nota no histórico.
// Nunca rebaixa (CLIENTE fica CLIENTE) e nunca mexe em DESCARTADO sem registrar.
function marcarTrials(doDireto) {
  const leads = require('./leads');
  const r = { marcados: [], ja_estavam: [], sem_lead: [] };
  for (const item of doDireto || []) {
    const username = String((item && item.username) || item || '').trim().replace(/^@/, '').toLowerCase();
    if (!username) continue;
    const lead = um('SELECT id, status FROM leads WHERE lower(username)=?', username);
    if (!lead.id) { r.sem_lead.push(username); continue; }
    if (['TRIAL', 'CLIENTE'].includes(lead.status)) { r.ja_estavam.push(username); continue; }
    leads.atualizarLead(lead.id, { status: 'TRIAL', nota: `Cadastrou-se no app pelo link do Direct (utm_campaign=${username}${item && item.dia ? `, ${item.dia}` : ''}). Marcado TRIAL automaticamente.` });
    r.marcados.push(username);
  }
  return r;
}

module.exports = { funil, testeAB, cadastrosApp, salvarCadastrosApp, marcarTrials };
