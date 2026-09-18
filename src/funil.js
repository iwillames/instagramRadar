'use strict';
// ============================================================
// Funil de vendas do Direct e teste A/B de abertura (18/09/2026). Só leitura do banco.
//  abordados → responderam → receberam link → trial → cliente
// "Recebeu link" = alguma mensagem NOSSA enviada ao lead contém um dos links do produto.
// Trial/cliente ainda são marcados à mão no painel (status do lead): o Radar não enxerga os cadastros do sistema.
// ============================================================
const { db } = require('./db');

const um = (sql, ...a) => { try { return db.prepare(sql).get(...a) || {}; } catch { return {}; } };
const todos = (sql, ...a) => { try { return db.prepare(sql).all(...a); } catch { return []; } };
const pct = (a, b) => (b ? Math.min(100, Math.round((a / b) * 1000) / 10) : 0);
const LINK = "(e.texto LIKE '%wilprintflow.com.br%' OR e.texto LIKE '%wilprintflowapp.online%')";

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
    ], followups, em_conversa: emConversa,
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
  return { variantes, na_fila: naFila, leitura };
}

module.exports = { funil, testeAB };
