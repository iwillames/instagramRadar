'use strict';
// ============================================================
// Acompanhamento de quem está no TESTE GRÁTIS e autorizou o contato pelo Direct (16/10/2026, pedido do Isaac:
// perguntar como está a experiência, o que acha do valor e das funções, o que queria usar e não temos, e seguir
// a conversa até a venda sem forçar). Fonte: `trials_contato` da função radar-metricas do app, que devolve só o @
// que a pessoa autorizou e o estágio do teste (nada de e-mail, nome ou telefone).
// Aqui: guarda o estágio, garante o lead (status TRIAL), escolhe o toque devido e registra o que a pessoa contou.
// O envio em si é do agente (agente.acompanharTrials), com as mesmas travas de qualquer DM.
// ============================================================
const { db, agora } = require('./db');
const leads = require('./leads');

const DIA = 86400000;
const limparUser = (u) => String(u || '').trim().toLowerCase().replace(/^@/, '');
const userValido = (u) => /^[a-z0-9._]{1,30}$/.test(u);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Lista que veio do app → trials_app. Quem tirou o consentimento some da lista e sai daqui (lead e histórico ficam).
function sincronizar(lista) {
  if (!Array.isArray(lista)) return { recebidos: 0, gravados: 0 };
  const gravar = db.prepare(`INSERT INTO trials_app(instagram, lead_id, trial_start, trial_end, status, impressoras, filamentos, produtos, orcamentos,
      ultimo_orcamento_em, ultimo_acesso_em, emails_enviados, atualizado_em) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(instagram) DO UPDATE SET lead_id=excluded.lead_id, trial_start=excluded.trial_start, trial_end=excluded.trial_end,
      status=excluded.status, impressoras=excluded.impressoras, filamentos=excluded.filamentos, produtos=excluded.produtos,
      orcamentos=excluded.orcamentos, ultimo_orcamento_em=excluded.ultimo_orcamento_em, ultimo_acesso_em=excluded.ultimo_acesso_em,
      emails_enviados=excluded.emails_enviados, atualizado_em=excluded.atualizado_em`);
  const vistos = [];
  for (const t of lista) {
    const user = limparUser(t && t.instagram);
    if (!userValido(user)) continue;
    let lead = leads.obterLeadPorUsername(user) || leads.registrarLead({ username: user, origem: 'app', origemDetalhe: 'teste grátis (autorizou o Direct)' });
    if (!lead) continue;
    // DESCARTADO é definitivo (decisão do Isaac): fica fora do acompanhamento mesmo que tenha entrado no teste
    if (lead.status === 'DESCARTADO') continue;
    if (!['TRIAL', 'CLIENTE'].includes(lead.status)) leads.atualizarLead(lead.id, { status: 'TRIAL', proximo_passo: 'Acompanhar o teste pelo Direct (autorizou no cadastro)' });
    gravar.run(user, lead.id, t.trial_start || null, t.trial_end || null, t.status || null, num(t.impressoras), num(t.filamentos), num(t.produtos),
      num(t.orcamentos), t.ultimo_orcamento_em || null, t.ultimo_acesso_em || null, Array.isArray(t.emails_enviados) ? JSON.stringify(t.emails_enviados) : null, agora());
    vistos.push(user);
  }
  const marcas = vistos.map(() => '?').join(',');
  db.prepare(`DELETE FROM trials_app ${vistos.length ? `WHERE instagram NOT IN (${marcas})` : ''}`).run(...vistos);
  return { recebidos: lista.length, gravados: vistos.length };
}

const obter = (username) => db.prepare('SELECT * FROM trials_app WHERE instagram=?').get(limparUser(username)) || null;
const listar = () => db.prepare('SELECT * FROM trials_app ORDER BY trial_start DESC').all();

// Onde a pessoa está no caminho mínimo até ver o custo real de uma peça (impressora → filamento → orçamento)
function etapa(t) {
  if (!num(t.impressoras)) return { codigo: 'sem_impressora', texto: 'ainda não cadastrou nenhuma impressora' };
  if (!num(t.filamentos)) return { codigo: 'sem_filamento', texto: `cadastrou ${t.impressoras} impressora(s), mas ainda nenhum filamento` };
  if (!num(t.orcamentos)) return { codigo: 'sem_orcamento', texto: 'cadastrou impressora e filamento, mas ainda não fez nenhum orçamento' };
  return { codigo: 'usando', texto: `já fez ${t.orcamentos} orçamento(s)${num(t.produtos) ? ` e cadastrou ${t.produtos} produto(s)` : ''}` };
}
const diaDoTeste = (t, ms = Date.now()) => (t.trial_start ? Math.floor((ms - Date.parse(t.trial_start)) / DIA) + 1 : null);
const diasRestantes = (t, ms = Date.now()) => (t.trial_end ? Math.ceil((Date.parse(t.trial_end) - ms) / DIA) : null);

// E-mails da sequência do app que a pessoa já recebeu ([{ chave: 'e1'..'e6', em }])
const EMAILS = { e1: 'boas-vindas com o primeiro passo (impressora)', e2: 'o próximo passo do cadastro', e3: 'fazer o primeiro orçamento de uma peça', e4: 'pergunta: o que achou até aqui e o que falta', e5: 'o teste termina em 1–2 dias, R$ 45/mês sem fidelidade', e6: 'o teste terminou: o que faltou?' };
function emailsDe(t) { try { return JSON.parse(t.emails_enviados || '[]').filter((x) => x && x.chave && x.em); } catch { return []; } }
// O que o redator e o supervisor recebem (só fatos do teste; nada pessoal além do @)
function contexto(t) {
  const e = etapa(t);
  const dias = (iso) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / DIA) : null);
  return {
    dia: diaDoTeste(t), restam: diasRestantes(t), etapa: e.codigo, etapa_texto: e.texto,
    impressoras: num(t.impressoras), filamentos: num(t.filamentos), produtos: num(t.produtos), orcamentos: num(t.orcamentos),
    dias_sem_acessar: dias(t.ultimo_acesso_em), dias_desde_ultimo_orcamento: dias(t.ultimo_orcamento_em),
    // Para o Direct não repetir o que o e-mail já disse
    emails_recebidos: emailsDe(t).map((x) => `${x.chave} (${EMAILS[x.chave] || x.chave}), há ${dias(x.em)} dia(s)`),
  };
}

// Três toques no máximo, um por fase, cada um uma vez na vida (cancelado conta como feito):
//  T1 como está / onde travou; T2 experiência e o que falta; T3 valor e se quer continuar.
// T2 e T3 só com a conversa ABERTA (a pessoa já escreveu para nós): sem isso o Instagram barra a segunda
// mensagem de um pedido não aceito (follow-ups de 13–15/10/2026: 100% não entregues).
// T4 (depois do fim, 16/10/2026): o mesmo marco do e-mail e6, só com a conversa aberta.
// E-mail e Direct nunca no mesmo dia: se saiu e-mail da sequência nas últimas 20 h, o Direct espera.
function toqueDevido(t, { conversaAberta, feitos }) {
  const dia = diaDoTeste(t);
  const restam = diasRestantes(t);
  if (dia == null || restam == null) return null;
  if (emailsDe(t).some((x) => Date.now() - Date.parse(x.em) < 20 * 3600000)) return null;
  const desde = (k) => (feitos.has(k) ? (Date.now() - Date.parse(feitos.get(k))) / DIA : null);
  if (!feitos.has('T1')) return restam >= 1 ? 'T1' : null;
  if (conversaAberta && !feitos.has('T4') && restam <= -2 && restam >= -5) return 'T4';
  if (!conversaAberta) return null;
  if (!feitos.has('T2') && dia >= 5 && restam >= 3 && desde('T1') >= 3) return 'T2';
  const ultimoToque = Math.min(...['T1', 'T2'].map(desde).filter((x) => x != null));
  if (!feitos.has('T3') && restam <= 3 && restam >= -3 && ultimoToque >= 2) return 'T3';
  return null;
}

// Feedback: o que a pessoa contou sobre preço, funções e o que falta vira registro e aviso ao Isaac no Telegram.
const ESQUEMA_FEEDBACK = {
  type: 'object',
  properties: {
    tem_conteudo: { type: 'boolean', description: 'A mensagem traz alguma opinião ou informação sobre o sistema, o preço ou a experiência?' },
    preco: { type: 'string', description: 'O que disse do valor/preço (vazio se nada)' },
    funcoes: { type: 'string', description: 'O que disse das funções que usou (vazio se nada)' },
    falta: { type: 'string', description: 'O que queria usar e o sistema não tem (vazio se nada)' },
    melhoria: { type: 'string', description: 'O que melhoraria a experiência / onde travou (vazio se nada)' },
    sentimento: { type: 'string', enum: ['positivo', 'neutro', 'negativo', 'sem_opiniao'] },
  },
  required: ['tem_conteudo', 'preco', 'funcoes', 'falta', 'melhoria', 'sentimento'],
  additionalProperties: false,
};
async function registrarFeedback(lead, textoLead) {
  const ia = require('./ia');
  if (!ia.disponivel() || !String(textoLead || '').trim()) return null;
  const r = await ia.gerarJson({
    system: 'Você só EXTRAI, em português, o que uma pessoa que está testando o WilPrintFlow (sistema de precificação e gestão para impressão 3D) disse sobre o sistema. Não invente nem interprete além do que está escrito; o que ela não disse fica vazio.',
    prompt: `Mensagem de @${lead.username}:\n"""${String(textoLead).slice(0, 1500)}"""`,
    schema: ESQUEMA_FEEDBACK, maxTokens: 600,
  });
  if (!r || !r.tem_conteudo) return null;
  db.prepare('INSERT INTO trial_feedback(lead_id, username, texto, preco, funcoes, falta, melhoria, sentimento, criado_em) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(lead.id, lead.username, String(textoLead).slice(0, 1500), r.preco, r.funcoes, r.falta, r.melhoria, r.sentimento, agora());
  const linhas = [['Preço', r.preco], ['Funções', r.funcoes], ['Queria e não tem', r.falta], ['Melhoraria', r.melhoria]].filter(([, v]) => v);
  try {
    require('./telegram').enviar([`💬 <b>Feedback do teste: @${esc(lead.username)}</b> (${esc(r.sentimento)})`, ...linhas.map(([k, v]) => `• <b>${k}:</b> ${esc(v)}`), '', `“${esc(String(textoLead).slice(0, 300))}”`].join('\n')).catch(() => {});
  } catch { /* aviso é opcional */ }
  return r;
}
const feedbacks = (limite = 50) => db.prepare('SELECT * FROM trial_feedback ORDER BY id DESC LIMIT ?').all(limite);

module.exports = { sincronizar, obter, listar, etapa, contexto, emailsDe, diaDoTeste, diasRestantes, toqueDevido, registrarFeedback, feedbacks };
