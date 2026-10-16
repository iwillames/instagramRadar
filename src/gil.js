'use strict';
// ============================================================
// GIL, analista do funil (16/10/2026, pedido do Isaac: "próximo robô"; base nas skills cro, onboarding e pricing).
// O REI conta atividade (DMs, curtidas, vídeos); o GIL mede onde o funil VAZA e diz UMA ação para a semana.
// Toda segunda 08:30 (Telegram) e em /gargalo; também em GET /api/gil. Só lê o banco e o resumo do app.
// Etapas (7 dias completos contra os 7 anteriores): visitas ao perfil → cliques no site; abordados → responderam →
// receberam o próximo passo (link) → cadastros no app → assinaturas pagas.
// Gargalo = a etapa mais longe da meta (taxa ÷ meta), entre as que têm volume para medir (base ≥ 5).
// Metas tiradas do que já medimos: resposta 23–30% (16/10: #impressao3d 28%); o resto é ponto de partida para revisar.
// ============================================================
const { db, obterConfig, definirConfig, agora } = require('./db');
const funilMod = require('./funil');

const um = (sql, ...a) => { try { return db.prepare(sql).get(...a) || {}; } catch { return {}; } };
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const diaSP = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

// Somas diárias do perfil entre [ini, fim) (dias completos de São Paulo; o dia de hoje fica de fora porque está pela metade)
function perfil(ini, fim) {
  return um(`SELECT SUM(alcance) alcance, SUM(visitas_perfil) visitas, SUM(cliques_site) cliques FROM conta_snapshots WHERE data >= ? AND data < ?`, ini, fim);
}
// Cadastros/trials no app no período (por dia, vindo da radar-metricas)
function app(ini, fim) {
  let u = null; try { u = JSON.parse(obterConfig('app_metricas_ultimo') || 'null'); } catch { u = null; }
  const d = (u && u.dados) || {};
  const soma = (porDia) => Object.entries(porDia || {}).reduce((s, [k, n]) => s + (k >= ini && k < fim ? Number(n) || 0 : 0), 0);
  const pagas = (d.assinaturas || []).filter((x) => x.status === 'active' && x.tem_stripe).reduce((s, x) => s + (Number(x.total) || 0), 0);
  return { cadastros: soma(d.cadastros_por_dia), trials: soma(d.trials_por_dia), pagas };
}
const etapa = (f, nome) => ((f.etapas || []).find((e) => e.nome === nome) || {}).n || 0;

// Ação por gargalo: o que fazer com as ferramentas que já existem no projeto
const PLAYBOOK = {
  perfil_site: { titulo: 'Visitas ao perfil → cliques no site', meta: 5,
    acao: 'Revisar a bio e o link da bio (uma promessa clara + "teste grátis de 14 dias"); conferir se os Reels terminam chamando para o link da bio.' },
  resposta: { titulo: 'Abordados → responderam', meta: 20,
    acao: 'Revisar a abertura e a fila por prioridade; ver no robô de fontes (FIO) quais hashtags trazem quem responde e desligar as que não trazem.' },
  proximo_passo: { titulo: 'Responderam → receberam o próximo passo', meta: 40,
    acao: 'As conversas param antes do link: zerar as réplicas pendentes na tela Agente, conferir quantas o supervisor segurou e garantir que quem mostrou interesse recebe /cadastro em até 24 h.' },
  cadastro: { titulo: 'Receberam o link / cliques no site → cadastros', meta: 10,
    acao: 'Revisar a página /cadastro (CRO): o que a pessoa vê ao chegar pelo link do Direct, quantos campos, e se a promessa do Direct bate com a página.' },
  assinatura: { titulo: 'Testes → assinaturas pagas', meta: 10,
    acao: 'Ativação primeiro: quantos chegaram ao primeiro orçamento (MEL/ÍRIS); depois a tela do fim do teste (paywall) com o valor que a pessoa viu nos números dela.' },
};

function analisar() {
  const agoraMs = Date.now();
  const hoje = diaSP(agoraMs);
  const ini = diaSP(agoraMs - 7 * 86400000);
  const iniAnt = diaSP(agoraMs - 14 * 86400000);
  // Funil do Direct: janelas de 7 e 14 dias; a semana anterior é a diferença (aproximação: contagens por data de evento)
  const f7 = funilMod.funil({ dias: 7 });
  const f14 = funilMod.funil({ dias: 14 });
  const sem = (f, nome) => etapa(f, nome);
  const atual = {
    ...perfil(ini, hoje), ...app(ini, hoje),
    abordados: sem(f7, 'Abordados'), responderam: sem(f7, 'Responderam'), link: sem(f7, 'Receberam o link'),
  };
  const anterior = {
    ...perfil(iniAnt, ini), ...app(iniAnt, ini),
    abordados: sem(f14, 'Abordados') - atual.abordados, responderam: sem(f14, 'Responderam') - atual.responderam, link: sem(f14, 'Receberam o link') - atual.link,
  };
  const taxas = (x) => ({
    perfil_site: { base: x.visitas || 0, taxa: pct(x.cliques || 0, x.visitas || 0) },
    resposta: { base: x.abordados, taxa: pct(x.responderam, x.abordados) },
    proximo_passo: { base: x.responderam, taxa: pct(x.link, x.responderam) },
    cadastro: { base: (x.link || 0) + (x.cliques || 0), taxa: pct(x.cadastros || 0, (x.link || 0) + (x.cliques || 0)) },
    assinatura: { base: x.trials || 0, taxa: pct(x.pagas || 0, x.trials || 0) },
  });
  const tA = taxas(atual), tB = taxas(anterior);
  const etapas = Object.entries(PLAYBOOK).map(([k, p]) => ({
    chave: k, titulo: p.titulo, meta: p.meta, base: tA[k].base, taxa: tA[k].taxa, taxa_anterior: tB[k].taxa,
    folego: tA[k].taxa == null ? null : Math.round((tA[k].taxa / p.meta) * 100) / 100,
  }));
  const mediveis = etapas.filter((e) => e.base >= 5 && e.taxa != null);
  const gargalo = mediveis.sort((a, b) => a.folego - b.folego)[0] || null;
  const resultado = { gerado_em: agora(), periodo: { de: ini, ate: hoje }, atual, anterior, etapas: Object.values(etapas), gargalo: gargalo && { ...gargalo, acao: PLAYBOOK[gargalo.chave].acao } };
  definirConfig('gil_ultimo', JSON.stringify(resultado));
  return resultado;
}

function texto(r) {
  const seta = (a, b) => (a == null || b == null ? '' : a > b ? ' ▲' : a < b ? ' ▼' : ' =');
  const linhas = [
    `🔬 <b>GIL · onde o funil vaza</b> (${r.periodo.de} a ${r.periodo.ate}, contra a semana anterior)`,
    '',
    `👁 alcance ${r.atual.alcance ?? 0} · visitas ao perfil ${r.atual.visitas ?? 0} · cliques no site ${r.atual.cliques ?? 0}`,
    `✉️ abordados ${r.atual.abordados} → 💬 responderam ${r.atual.responderam} → 🔗 próximo passo ${r.atual.link}`,
    `🧾 cadastros no app ${r.atual.cadastros} · testes iniciados ${r.atual.trials} · assinaturas pagas ${r.atual.pagas}`,
    '',
    ...r.etapas.map((e) => `${r.gargalo && e.chave === r.gargalo.chave ? '🚨' : '•'} ${esc(e.titulo)}: <b>${e.taxa ?? '–'}%</b>${seta(e.taxa, e.taxa_anterior)} (meta ${e.meta}%, base ${e.base})`),
    '',
    r.gargalo ? `🎯 <b>Gargalo da semana:</b> ${esc(r.gargalo.titulo)} (${r.gargalo.taxa}% de ${r.gargalo.meta}%)\n👉 ${esc(r.gargalo.acao)}` : 'Sem volume suficiente para apontar um gargalo nesta semana.',
  ];
  return linhas.join('\n');
}

function iniciar(deps) {
  const enviar = (chatId = null) => deps.telegram.enviar(texto(analisar()), chatId ? { chatId } : {});
  deps.telegram.registrarComando('gargalo', ({ chatId }) => enviar(chatId), { ajuda: 'GIL: onde o funil vaza nesta semana e a ação para destravar', secao: 'Relatórios' });
  // Segunda 08:30: uma vez por semana, no começo do trabalho
  setInterval(() => {
    const x = new Date();
    if (x.getDay() === 1 && x.getHours() === 8 && x.getMinutes() === 30) {
      enviar().catch((e) => { try { deps.agente.registrar('erro', 'gil', `Análise do funil: ${e.message}`); } catch { /* ignora */ } });
      try { deps.agente.registrar('info', 'gil', 'Análise semanal do funil enviada no Telegram.'); } catch { /* ignora */ }
    }
  }, 60000).unref();
}

module.exports = { analisar, texto, iniciar, PLAYBOOK };
