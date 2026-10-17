'use strict';
// ============================================================
// Jev (TypeSafe AI) em MODO SOMBRA (16/10/2026, pedido do Isaac: "combinar código, LLMs e o Jev numa mesma solução de vendas").
// Divisão: CÓDIGO = regras, contas e travas; JEV = DECIDE (intenção da resposta do lead, com confiança calibrada);
// CLAUDE = ESCREVE; ISAAC = exceções. Nesta fase o Jev decide em paralelo e NADA no envio muda: cada mensagem do lead
// que chega ao monitoramento ganha uma linha em jev_decisoes com a decisão do Jev e o que o Radar fez com ela.
// Depois de ~7 dias, /jev e GET /api/jev/sombra mostram concordância e divergências; só então o Jev passa a decidir
// (decisão do Isaac). API: POST https://api.typesafe.ai/v1/systemone, Bearer, { state, model, questions } → answers.
// Limites do jev-1.13 (docs.typesafe.ai/model-jaggedness): lê ao pé da letra (critérios explícitos), não faz conta.
// ============================================================
const config = require('./config');
const { db, agora } = require('./db');

// Intenções da última mensagem do lead: cada uma leva ao caminho que o código já sabe seguir
const INTENCOES = {
  pergunta_preco: 'Pergunta quanto custa, o preço, o valor ou a mensalidade do sistema.',
  quer_testar: 'Pede o link, o acesso ou o cadastro, ou diz que quer testar ou usar o sistema.',
  pergunta_como_funciona: 'Pergunta como o sistema funciona, o que ele faz ou pede mais detalhes do produto.',
  ja_tem_metodo: 'Diz que já calcula o preço, já usa planilha, aplicativo, calculadora ou sistema próprio.',
  mandou_numeros: 'Informa números de uma peça: peso em gramas, horas de impressão, preço que cobra ou quantidade.',
  conta_operacao: 'Conta algo da própria operação (o que imprime, quantas peças, clientes, máquinas) sem pedir nada.',
  recusou_ou_encerrou: 'Agradece, se despede ou diz que não tem interesse, sem fazer nenhuma pergunta.',
  quer_falar_com_pessoa: 'Pede para falar com uma pessoa ou com o dono, pede ligação, WhatsApp ou reunião.',
  automatica: 'É uma resposta automática de robô de atendimento: boas-vindas, ausência, menu de opções, "como podemos ajudar".',
  reclamacao: 'Reclama, diz que é spam ou demonstra irritação.',
  outro: 'Nenhuma das anteriores.',
};

// Como a decisão aparece no robô JEV da sala (Ao vivo) e na linha do tempo
const ROTULOS = {
  pergunta_preco: 'perguntou o preço', quer_testar: 'quer testar', pergunta_como_funciona: 'quer saber como funciona',
  ja_tem_metodo: 'já tem método', mandou_numeros: 'mandou os números', conta_operacao: 'contou da operação',
  recusou_ou_encerrou: 'encerrou ou recusou', quer_falar_com_pessoa: 'quer falar com uma pessoa', automatica: 'resposta automática',
  reclamacao: 'reclamou', outro: 'outro assunto',
};
// Direto no agente_log (ciclo 'jev'), sem aviso no Telegram: uma linha por mensagem decidida
const registrar = (nivel, texto) => { try { db.prepare('INSERT INTO agente_log(nivel, ciclo, texto, criado_em) VALUES(?,?,?,?)').run(nivel, 'jev', String(texto).slice(0, 500), agora()); } catch { /* log nunca derruba */ } };
const num = (x, casas = 2) => (x == null ? '–' : Number(x).toFixed(casas).replace('.', ','));

const disponivel = () => Boolean(config.jev.lerChave());

async function chamar(state, questions, { timeoutMs = 10000 } = {}) {
  const chave = config.jev.lerChave();
  if (!chave) throw new Error('chave do Jev ausente (chaves/typesafe.txt ou TYPESAFE_API_KEY no .env)');
  const t0 = Date.now();
  const r = await fetch(config.jev.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ state, model: config.jev.modelo, questions }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const txt = await r.text();
  let j = null; try { j = JSON.parse(txt); } catch { j = null; }
  if (!r.ok) throw new Error(`Jev HTTP ${r.status}: ${String(j ? JSON.stringify(j.detail || j.error || j.message || j) : txt).slice(0, 200)}`);
  // Custo medido junto com o da IA (ia_uso), para comparar: US$ 42 por bilhão de tokens
  try {
    const u = j.usage || {};
    db.prepare('INSERT INTO ia_uso(criado_em, origem, modelo, entrada, saida, cache_leitura, cache_escrita, custo_usd) VALUES(?,?,?,?,?,?,?,?)')
      .run(agora(), 'jev', j.model || config.jev.modelo, u.input_tokens || 0, u.output_tokens || 0, 0, 0, ((u.input_tokens || 0) + (u.output_tokens || 0)) * 42 / 1e9);
  } catch { /* medir nunca derruba */ }
  return { answers: (j && j.answers) || {}, modelo: j && j.model, latencia_ms: Date.now() - t0 };
}

// Uma chamada, quatro perguntas atômicas sobre a mesma mensagem (o código combina as respostas)
async function decidirResposta({ historico = [], ultimaTexto = '' }) {
  const conversa = historico.slice(-8).map((m) => ({ de: m.lado === 'nos' ? 'WilPrintFlow' : 'lead', texto: String(m.texto || '').slice(0, 600) }));
  const state = {
    contexto: 'Conversa no Direct do Instagram entre o WilPrintFlow (sistema de precificação e gestão para quem imprime em 3D) e um lead que imprime em 3D.',
    conversa,
    ultima_mensagem_do_lead: String(ultimaTexto || '').slice(0, 1200),
  };
  const questions = {
    intencao: { type: 'choice', instructions: 'Qual é a intenção principal de `ultima_mensagem_do_lead`, lida no contexto de `conversa`?', criteria: INTENCOES },
    automatica: { type: 'noul', instructions: '`ultima_mensagem_do_lead` foi escrita por um robô de atendimento automático (boas-vindas, ausência, menu de opções, "como podemos ajudar"), e não digitada por uma pessoa?' },
    quer_humano: { type: 'noul', instructions: '`ultima_mensagem_do_lead` pede para falar com uma pessoa, pede ligação, WhatsApp ou reunião, ou quer negociar ou fechar a compra?' },
    interesse: { type: 'score', instructions: 'Quanto interesse no sistema `ultima_mensagem_do_lead` demonstra?', criteria: ['Nenhum: recusou, encerrou ou só agradeceu', 'Baixo: respondeu por educação, sem pergunta', 'Médio: conta da operação dele ou faz uma pergunta', 'Alto: pergunta preço, como funciona ou quer testar'] },
  };
  const r = await chamar(state, questions);
  const a = r.answers;
  return {
    intencao: a.intencao ? a.intencao.choice : null, confianca: a.intencao ? a.intencao.confidence : null,
    probabilidades: a.intencao ? a.intencao.probabilities : null,
    automatica: a.automatica ? a.automatica.noul : null, quer_humano: a.quer_humano ? a.quer_humano.noul : null,
    interesse: a.interesse ? a.interesse.score : null, latencia_ms: r.latencia_ms, modelo: r.modelo,
  };
}

// Modo sombra: decide e grava (uma vez por mensagem); devolve o id da linha para o Radar anotar o que fez
async function registrarSombra({ lead, historico, ultimaTexto, origem = 'monitorar', radar = null }) {
  if (!disponivel() || !lead || !String(ultimaTexto || '').trim()) return null;
  const ja = db.prepare('SELECT id FROM jev_decisoes WHERE lead_id=? AND mensagem=?').get(lead.id, String(ultimaTexto));
  if (ja) return ja.id;
  try {
    const d = await decidirResposta({ historico, ultimaTexto });
    const id = Number(db.prepare(`INSERT INTO jev_decisoes(lead_id, username, mensagem, intencao, confianca, probabilidades, automatica, quer_humano, interesse, radar, origem, latencia_ms, criado_em)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(lead.id, lead.username, String(ultimaTexto), d.intencao, d.confianca, JSON.stringify(d.probabilidades || {}),
      d.automatica, d.quer_humano, d.interesse, radar, origem, d.latencia_ms, agora()).lastInsertRowid);
    if (origem !== 'backtest') registrar('info', `@${lead.username}: ${ROTULOS[d.intencao] || d.intencao} (confiança ${num(d.confianca)}) · interesse ${num(d.interesse, 1)} de 3`);
    return id;
  } catch (e) {
    if (origem !== 'backtest') registrar('erro', `@${lead.username}: não consegui decidir (${String(e.message).slice(0, 160)})`);
    return Number(db.prepare('INSERT INTO jev_decisoes(lead_id, username, mensagem, radar, origem, erro, criado_em) VALUES(?,?,?,?,?,?,?)')
      .run(lead.id, lead.username, String(ultimaTexto), radar, origem, String(e.message).slice(0, 300), agora()).lastInsertRowid);
  }
}
// O que o Radar fez com a mesma mensagem (a primeira decisão vale; 'escalada' soma às outras)
function marcarRadar(id, acao) {
  if (!id || !acao) return;
  const atual = (db.prepare('SELECT radar FROM jev_decisoes WHERE id=?').get(id) || {}).radar;
  if (!atual) db.prepare('UPDATE jev_decisoes SET radar=? WHERE id=?').run(acao, id);
  else if (acao === 'escalada' && !atual.includes('escalada')) db.prepare('UPDATE jev_decisoes SET radar=? WHERE id=?').run(`${atual}+escalada`, id);
  else if (atual === 'escalada') db.prepare('UPDATE jev_decisoes SET radar=? WHERE id=?').run(`${acao}+escalada`, id);
}

// Teste com o passado: a última mensagem de cada conversa recente, decidida pelo Jev, contra o que o Radar fez
async function backtest({ limite = 40 } = {}) {
  const convs = db.prepare(`SELECT c.id, c.lead_id FROM conversas c WHERE c.lead_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM mensagens m WHERE m.conversa_id=c.id AND m.minha=0) ORDER BY c.atualizado_em DESC LIMIT ?`).all(limite);
  let feitos = 0, erros = 0;
  for (const c of convs) {
    const lead = db.prepare('SELECT id, username FROM leads WHERE id=?').get(c.lead_id);
    const msgs = db.prepare('SELECT minha, texto, enviada_em FROM mensagens WHERE conversa_id=? ORDER BY enviada_em').all(c.id);
    const iUlt = msgs.map((m) => m.minha).lastIndexOf(0);
    if (!lead || iUlt < 0) continue;
    const ult = msgs[iUlt];
    const hist = msgs.slice(0, iUlt + 1).map((m) => ({ lado: m.minha ? 'nos' : 'lead', texto: m.texto }));
    // O que aconteceu depois dessa mensagem: réplica enviada, "sem réplica", pendente, ou nada
    const env = db.prepare("SELECT status, motivo, gerado_por FROM envios WHERE lead_id=? AND tipo='resposta' AND criado_em >= ? ORDER BY id LIMIT 1").get(lead.id, ult.enviada_em || '0');
    const radar = !env ? (iUlt < msgs.length - 1 ? 'respondida_a_mao_ou_antes' : 'nada')
      : /^Sem réplica/.test(env.motivo || '') ? 'sem_resposta'
        : env.status === 'ENVIADO' ? 'replica' : env.status === 'CANCELADO' ? 'replica_cancelada' : `replica_${String(env.status).toLowerCase()}`;
    const id = await registrarSombra({ lead, historico: hist, ultimaTexto: ult.texto, origem: 'backtest', radar });
    const row = db.prepare('SELECT erro FROM jev_decisoes WHERE id=?').get(id);
    if (row && row.erro) erros++; else feitos++;
  }
  return { conversas: convs.length, decididas: feitos, erros };
}

// Comparação: onde o Jev e o Radar concordam e onde divergem (para o Isaac decidir se o Jev assume)
function resumo({ dias = 14 } = {}) {
  const desde = new Date(Date.now() - dias * 86400000).toISOString();
  const linhas = db.prepare('SELECT * FROM jev_decisoes WHERE criado_em >= ? ORDER BY id DESC').all(desde);
  const ok = linhas.filter((l) => !l.erro && l.intencao);
  const porIntencao = {};
  for (const l of ok) porIntencao[l.intencao] = (porIntencao[l.intencao] || 0) + 1;
  const divergencias = [];
  for (const l of ok) {
    const r = String(l.radar || '');
    const respondeu = /^replica/.test(r);
    let motivo = null;
    if ((l.automatica ?? 0) >= 0.7 && respondeu) motivo = 'Jev: resposta automática; Radar respondeu';
    else if (l.intencao === 'recusou_ou_encerrou' && (l.confianca ?? 0) >= 0.6 && respondeu) motivo = 'Jev: recusou/encerrou; Radar respondeu';
    else if ((l.quer_humano ?? 0) >= 0.6 && !r.includes('escalada') && l.origem !== 'backtest') motivo = 'Jev: quer falar com pessoa; Radar não acionou o Isaac';
    else if (r === 'sem_resposta' && !['recusou_ou_encerrou', 'automatica'].includes(l.intencao)) motivo = `Radar: sem réplica; Jev viu "${l.intencao}"`;
    else if (r === 'automatica' && (l.automatica ?? 1) < 0.3) motivo = 'Radar: automática; Jev acha que é pessoa';
    if (motivo) divergencias.push({ id: l.id, username: l.username, mensagem: String(l.mensagem).slice(0, 160), intencao: l.intencao, confianca: l.confianca, radar: l.radar, motivo });
  }
  const conf = ok.map((l) => l.confianca).filter((x) => x != null);
  return {
    dias, decisoes: linhas.length, com_erro: linhas.length - ok.length,
    confianca_alta_pct: conf.length ? Math.round((conf.filter((x) => x >= 0.8).length / conf.length) * 100) : null,
    latencia_media_ms: ok.length ? Math.round(ok.reduce((s, l) => s + (l.latencia_ms || 0), 0) / ok.length) : null,
    por_intencao: porIntencao, divergencias: divergencias.slice(0, 30),
  };
}

module.exports = { disponivel, chamar, decidirResposta, registrarSombra, marcarRadar, backtest, resumo, INTENCOES };
