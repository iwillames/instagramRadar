'use strict';
// ============================================================
// Agente de prospecção - roda sozinho dentro do Radar
//
// Três ciclos:
//   prospectar : posts quentes das hashtags -> autor (pelo Chrome) -> lead
//                -> enriquecimento (Graph API) -> qualificação -> abordagem
//                -> fila de envios
//   enviar     : manda as DMs da fila pelo Chrome dedicado, respeitando
//                limite diário, intervalo aleatório e janela de horário
//   monitorar  : lê o Direct, detecta respostas, marca RESPONDEU e redige
//                a réplica (IA quando houver chave; senão, template)
//
// Modos: desligado | copiloto (fila aparece no painel e o Isaac aprova
// com um clique; o agente envia) | autonomo (aprova e envia sozinho).
// ============================================================
const { db, agora, obterConfig, definirConfig } = require('./db');
const leads = require('./leads');
const coleta = require('./coleta');
const ig = require('./instagram_api');
const navegador = require('./navegador');
const iaMod = require('./ia');
const conteudo = require('./conteudo');
const calcMod = require('./calculadora');
const telegram = require('./telegram');
const trials = require('./trials');
const jev = require('./jev');

const MODOS = ['desligado', 'copiloto', 'autonomo'];
const PADROES = {
  modo: 'copiloto', max_dia: 8, intervalo_min: 12, janela: '09:00-21:00',
  // Teto próprio das réplicas: elas não disputam vaga com o alcance a frio (ver enviarPendentes).
  resposta_max_dia: 12,
  prospectar_cada_min: 180, prospectar_lote: 5, monitorar_cada_min: 20, max_fila: 10, responder_auto: 0,
  // Escada do teto a frio (07/10/2026, pedido do Isaac: chegar a 50/dia): uma vez por dia, se ontem não houve sinal de
  // bloqueio e o teto foi quase todo usado (≥ 80%), max_dia sobe `escada_passo` até `escada_alvo`. Sinal de bloqueio
  // em DM, follow ou curtida → max_dia volta um degrau e a escada congela (alvo = teto atual) até o Isaac religar. 0 = desligada.
  escada_alvo: 0, escada_passo: 5,
  // followup 0 pausa a criação de follow-ups (16/10/2026, pedido do Isaac: pausar até corrigir a confirmação de envio)
  dias_post: 14, conta: '', visivel: 1, followup: 1, followup_dias: 3,
  seguir: 1, seguir_max_dia: 10, seguir_cada_min: 15,
  // Segundo toque sem DM (16/10/2026): curtida + comentário no post recente de quem não respondeu (substitui o follow-up)
  segundo_toque: 0,
  // Aquecimento: curtir e comentar posts recentes de makers (leads) — ritmo humano, tetos baixos para conta pequena
  engajar: 1, curtir_max_dia: 30, comentar_max_dia: 8, engajar_cada_min: 20,
  // Seguir junto com o engajamento (quem a gente comenta ou curte passa a ser seguido, dentro do teto de seguir)
  seguir_ao_engajar: 1,
  // Responder comentários recebidos nos nossos posts (API oficial), puxando conversa.
  // Começa DESLIGADO: é resposta pública em nome da marca, o Isaac liga pelo painel ou Telegram (/comentarios_on)
  responder_comentarios: 0, responder_max_dia: 20, responder_cada_min: 20,
  // Vídeo diário: tema com mais visualizações, mesma pegada, 10–15 s, Instagram + TikTok (teste desde 17/09)
  // video_diario_lara 1: o vídeo diário alterna a Lara Layer (influenciadora da marca) com o BICO (16/10/2026)
  // video_diario_so_lara 1: só a Lara, sem o BICO (17/10/2026, pedido do Isaac: os do BICO saíam escuros; testar as views só com ela)
  video_diario_lara: 1, video_diario_so_lara: 1,
  video_diario: 0, video_diario_hora: '18:30', video_diario_publicar: '19:30', video_diario_modelo: 'kling3_0_10s',
  // Linha "Negócio de impressão 3D" para o TikTok: ter/qui 12:30 e sáb 11:00, com aprovação no Telegram (18/09/2026)
  tiktok_negocio: 0,
  // Teste A/B de abertura das DMs (1 = metade dos leads recebe a variante B "pergunta primeiro").
  // Encerrado em 05/10/2026: B 23,8% (15/63) × A 16,4% (11/67). Sem teste, todo lead recebe `abertura`.
  teste_ab: 0, abertura: 'B',
  // Teste B × C (10/11/2026, aprovado pelo Isaac): com teste_c=1, lead de id ímpar recebe a variante C "rotina dos
  // pedidos" e o de id par segue na `abertura`. Em 30 dias, 124 leads responderam "já tenho meu método" e 19 de 20
  // contas feitas no Direct mostraram lucro: a tese do preço errado não leva ninguém ao cadastro.
  teste_c: 0,
  // Perfis com menos de 500 seguidores eram 73% dos abordados (682 de 934). No máximo esta fatia de cada lote da
  // prospecção pode ser de perfil pequeno; o resto fica como NOVO, sem abordagem. 100 = sem limite.
  pequenos_max_pct: 40,
  // Aquecimento antes da DM (20/09/2026): dos 30 leads que nunca seguimos, 0 responderam; dos 47 seguidos, 2.
  // DM de desconhecido cai em "Solicitações de mensagem". A abordagem só sai depois que o lead foi seguido ou teve um post curtido há
  // pelo menos `aquecer_horas`; se o aquecimento não acontecer em `aquecer_espera_max_h`, a DM sai assim mesmo (nunca trava a fila).
  aquecer: 1, aquecer_horas: 18, aquecer_espera_max_h: 48,
  // Retomada (05/10/2026): 23 leads responderam de verdade e TODAS as conversas pararam na nossa réplica; o follow-up com Reel
  // deu 1 resposta em 108. UMA mensagem por lead ("testou uma peça? posso ajudar?"), só qui/sáb de manhã: envios das 9–12 h
  // responderam 8,6% contra 0 de 41 depois das 14 h; quinta (21%) e sábado (14%) foram os melhores dias.
  // Nasce PENDENTE (o Isaac aprova cada uma); `retomada_auto=1` só vale com o agente no autônomo, e só ele liga.
  // Janela do alcance a frio (11/10/2026, engenharia reversa de 308 abordagens): 18–21 h respondeu 4,3% (1/23) contra 18–23% de
  // 9–12 h e 15–18 h. Abordagem e follow-up só saem nesta janela; réplicas seguem a `janela` geral (conversa viva não espera).
  janela_frio: '09:00-18:00',
  // Peso do teto a frio por dia da semana (dom,seg,ter,qua,qui,sex,sáb), 11/10/2026: qua 25,6%, sáb 25,0%, qui 21,1% de resposta
  // contra seg 7,4%, ter 9,7%, sex 10,3%. Teto do dia = max_dia × peso, NUNCA acima de max_dia (o limite de segurança da conta).
  peso_semana: '1,0.7,0.7,1,1,0.7,1',
  // Acompanhamento de quem está no teste e autorizou o Direct (16/10/2026): nasce PENDENTE; trial_auto=1 só o Isaac liga
  trial: 1, trial_auto: 0,
  retomada: 1, retomada_auto: 0, retomada_dias: 3, retomada_max_dias: 30, retomada_dias_semana: '4,6', retomada_janela: '09:00-12:00', retomada_max_dia: 4,
};

// Reels publicados (vídeos do produto) — usados como segundo toque e como gancho por segmento.
// Lidos do banco (publicações REELS publicadas); este catálogo dá o tema/segmento de cada um.
const CATALOGO_REELS = [
  { chave: 'pagando', permalink: 'https://www.instagram.com/reel/DdSaynLGv5N/', dor: 'cobrar só o filamento e pagar pra trabalhar', frase: 'se você cobra só o filamento, está pagando pra trabalhar', segmentos: ['geral', 'lote', 'personalizado'] },
  { chave: 'falha', permalink: 'https://www.instagram.com/reel/DdScTZpjCeA/', dor: 'a impressão que falha come o lucro de várias', frase: 'uma impressão que falha come o lucro de várias — e quase ninguém coloca isso no preço', segmentos: ['resina', 'geral'] },
  { chave: 'hora', permalink: 'https://www.instagram.com/reel/DdSfFk0gkRd/', dor: 'hora-máquina: 80 g em 4 h ou em 16 h', frase: 'duas peças de 80 g, uma leva 4 horas e a outra 16 — cobrar por grama cobra igual as duas', segmentos: ['tecnico', 'geral'] },
  { chave: 'postit', permalink: 'https://www.instagram.com/reel/DdSgdK8AvO1/', dor: 'pedido no post-it e no WhatsApp', frase: 'orçamento num arquivo, cliente no WhatsApp, pedido num post-it', segmentos: ['personalizado', 'lote', 'geral'] },
  { chave: 'quantocobrar', permalink: 'https://www.instagram.com/reel/DdU22LWlLfe/', dor: 'quanto cobrar por uma impressão 3D', frase: 'quanto cobrar por uma impressão 3D — se a resposta é peso × preço do quilo, você ainda não sabe', segmentos: ['geral', 'personalizado', 'tecnico', 'lote', 'resina'] },
];
// Catálogo vivo: os Reels da fábrica (tabela reels_catalogo) entram junto com os fixos
function catalogoReels() {
  let extras = [];
  try {
    extras = db.prepare('SELECT chave, permalink, dor, frase, segmentos FROM reels_catalogo WHERE permalink IS NOT NULL ORDER BY criado_em DESC').all()
      .map((r) => ({ ...r, segmentos: JSON.parse(r.segmentos || '["geral"]') }));
  } catch { extras = []; }
  const vistos = new Set(extras.map((r) => r.permalink));
  return [...extras, ...CATALOGO_REELS.filter((r) => !vistos.has(r.permalink))];
}
function reelParaSegmento(seg, evitar = []) {
  const todos = catalogoReels();
  const ordem = todos.filter((r) => r.segmentos.includes(seg) && !evitar.includes(r.chave));
  return ordem[0] || todos.find((r) => !evitar.includes(r.chave)) || todos[0];
}

function obterCfg() {
  const c = { ...PADROES };
  for (const k of Object.keys(PADROES)) {
    const v = obterConfig(`agente_${k}`);
    if (v !== null && v !== undefined && v !== '') c[k] = typeof PADROES[k] === 'number' ? Number(v) : String(v);
  }
  if (!MODOS.includes(c.modo)) c.modo = 'desligado';
  return c;
}
// Piloto automático completo (decisão do Isaac, 17/09): ao ligar, além de DMs e réplicas,
// liga curtir/comentar posts de makers, seguir (inclusive junto do engajamento) e responder
// comentários dos nossos posts. Ao voltar para o copiloto, as ações públicas automáticas desligam.
const ROTINA_PILOTO_LIGADO = { modo: 'autonomo', responder_auto: 1, engajar: 1, seguir: 1, seguir_ao_engajar: 1, responder_comentarios: 1, video_diario: 1, tiktok_negocio: 1 };
const ROTINA_PILOTO_DESLIGADO = { modo: 'copiloto', responder_auto: 0, engajar: 0, responder_comentarios: 0, video_diario: 0, tiktok_negocio: 0 };
function definirPiloto(ligar, origem = 'painel') {
  const cfg = salvarCfg(ligar ? ROTINA_PILOTO_LIGADO : ROTINA_PILOTO_DESLIGADO, origem);
  registrar('info', 'config', ligar
    ? `Piloto automático LIGADO (${origem}): DMs, réplicas, curtir e comentar posts, seguir, responder comentários dos nossos posts e vídeo diário nas duas redes`
    : `Piloto automático DESLIGADO (${origem}): copiloto; curtir, comentar e responder comentários pausados`);
  return cfg;
}

// Chaves cuja mudança fica registrada no log (para saber quem desligou o quê e quando)
const CHAVES_RASTREADAS = ['followup_dias', 'retomada_max_dia', 'retomada_dias_semana', 'video_diario_lara', 'video_diario_so_lara', 'segundo_toque', 'trial', 'trial_auto', 'followup', 'teste_ab','abertura', 'teste_c', 'pequenos_max_pct', 'retomada', 'retomada_auto','aquecer', 'aquecer_horas', 'modo', 'engajar', 'seguir', 'seguir_ao_engajar', 'responder_comentarios', 'video_diario', 'video_diario_modelo', 'tiktok_negocio', 'max_dia', 'janela_frio', 'peso_semana', 'resposta_max_dia', 'curtir_max_dia', 'comentar_max_dia', 'seguir_max_dia', 'responder_max_dia', 'janela', 'conta', 'intervalo_min', 'max_fila', 'prospectar_cada_min', 'prospectar_lote', 'escada_alvo', 'escada_passo', 'engajar_cada_min'];
function salvarCfg(novo, origem = 'painel') {
  const antes = obterCfg();
  for (const k of Object.keys(PADROES)) {
    if (novo[k] === undefined) continue;
    let v = novo[k];
    if (k === 'modo' && !MODOS.includes(String(v))) throw new Error(`Modo inválido: ${v}`);
    if ((k === 'janela' || k === 'retomada_janela' || k === 'janela_frio') && !/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(String(v))) throw new Error('Janela no formato HH:MM-HH:MM');
    if (k === 'peso_semana' && !/^(0(\.\d+)?|1(\.0+)?)(,(0(\.\d+)?|1(\.0+)?)){6}$/.test(String(v))) throw new Error('Peso por dia: 7 números de 0 a 1 separados por vírgula, de domingo a sábado');
    if (k === 'retomada_dias_semana' && !/^[0-6](,[0-6])*$/.test(String(v))) throw new Error('Dias da semana como 0–6 separados por vírgula (0 = domingo)');
    if (typeof PADROES[k] === 'number') { v = Number(v); if (!Number.isFinite(v) || v < 0) throw new Error(`Valor inválido em ${k}`); }
    definirConfig(`agente_${k}`, v);
  }
  const depois = obterCfg();
  const mudou = CHAVES_RASTREADAS.filter((k) => String(antes[k]) !== String(depois[k])).map((k) => `${k} ${antes[k]}→${depois[k]}`);
  if (mudou.length) registrar('info', 'config', `Configuração alterada (${origem}): ${mudou.join(', ')}`);
  return depois;
}

// ---------------------------------------------------------------
// Log
// ---------------------------------------------------------------
function registrar(nivel, ciclo, texto) {
  db.prepare('INSERT INTO agente_log(nivel, ciclo, texto, criado_em) VALUES(?,?,?,?)').run(nivel, ciclo, String(texto).slice(0, 500), agora());
  db.prepare('DELETE FROM agente_log WHERE id NOT IN (SELECT id FROM agente_log ORDER BY id DESC LIMIT 400)').run();
  try { telegram.aoRegistrarAgente(nivel, ciclo, texto); } catch { /* aviso no celular é opcional */ }
  const fn = nivel === 'erro' ? console.error : console.log;
  fn(`[agente:${ciclo}] ${texto}`);
}
function logRecente(limite = 60) {
  return db.prepare('SELECT * FROM agente_log ORDER BY id DESC LIMIT ?').all(limite);
}

// ---------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------
const hojeLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function dentroDaJanela(janela) {
  const m = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(janela || '');
  if (!m) return true;
  const d = new Date();
  const agoraMin = d.getHours() * 60 + d.getMinutes();
  const ini = Number(m[1]) * 60 + Number(m[2]);
  const fim = Number(m[3]) * 60 + Number(m[4]);
  return ini <= fim ? (agoraMin >= ini && agoraMin <= fim) : (agoraMin >= ini || agoraMin <= fim);
}
function enviadosHoje(tipos = null) {
  const ini = `${hojeLocal()}T00:00:00`;
  // enviado_em é ISO UTC; compara pela data local convertendo o início do dia
  const inicioUtc = new Date(`${ini}`).toISOString();
  if (!tipos) return db.prepare("SELECT COUNT(*) AS n FROM envios WHERE status='ENVIADO' AND enviado_em >= ?").get(inicioUtc).n;
  const marcas = tipos.map(() => '?').join(',');
  return db.prepare(`SELECT COUNT(*) AS n FROM envios WHERE status='ENVIADO' AND enviado_em >= ? AND tipo IN (${marcas})`).get(inicioUtc, ...tipos).n;
}
// Quem escreveu para nós não entra no teto de alcance a frio: o teto existe para não parecermos robô
// abordando desconhecido, não para deixar conversa viva sem resposta.
// A retomada entra no teto a frio: é mensagem que o lead não pediu, mesmo já tendo conversado.
const enviadosFrioHoje = () => enviadosHoje(['abordagem', 'followup', 'retomada', 'trial']);   // o 1º toque de teste pode ser mensagem que a pessoa não pediu
// Teto a frio do dia: max_dia × peso do dia da semana (PADROES.peso_semana), nunca acima de max_dia
function tetoFrio(cfg, data = new Date()) {
  const p = Number(String(cfg.peso_semana || '').split(',')[data.getDay()]);
  return Math.round(cfg.max_dia * (Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 1));
}

// Escada do teto a frio (ver PADROES.escada_*)
function enviadosFrioOntem() {
  const fim = new Date(`${hojeLocal()}T00:00:00`);
  const ini = new Date(fim.getTime() - 86400000);
  return db.prepare("SELECT COUNT(*) AS n FROM envios WHERE status='ENVIADO' AND enviado_em >= ? AND enviado_em < ? AND tipo IN ('abordagem','followup','retomada')")
    .get(ini.toISOString(), fim.toISOString()).n;
}
function subirEscada() {
  const cfg = obterCfg();
  const hoje = hojeLocal();
  if (!(cfg.escada_alvo > 0) || obterConfig('agente_escada_dia') === hoje) return;
  definirConfig('agente_escada_dia', hoje);
  if (cfg.max_dia >= cfg.escada_alvo) return;
  const bloqueio = obterConfig('agente_escada_bloqueio') || '';
  const ontem = enviadosFrioOntem();
  if (bloqueio && Date.now() - Date.parse(bloqueio) < 36 * 3600000) { registrar('aviso', 'escada', `Teto a frio mantido em ${cfg.max_dia}: houve sinal de bloqueio em ${bloqueio.slice(0, 16)}`); return; }
  // Só sobe o degrau que foi de fato testado: teto que sobrou ontem não prova que a conta aguenta mais
  const tetoOntem = tetoFrio(cfg, new Date(Date.now() - 86400000));
  if (ontem < tetoOntem * 0.8) { registrar('info', 'escada', `Teto a frio mantido em ${cfg.max_dia}: ontem saíram ${ontem} de ${tetoOntem} (precisa de ${Math.ceil(tetoOntem * 0.8)} para subir)`); return; }
  const novo = Math.min(cfg.escada_alvo, cfg.max_dia + (cfg.escada_passo || 5));
  salvarCfg({ max_dia: novo }, 'escada');
  registrar('info', 'escada', `Teto a frio subiu ${cfg.max_dia}→${novo} (ontem ${ontem} enviados, sem bloqueio; alvo ${cfg.escada_alvo})`);
}
function bloqueioNaEscada(origem, msg) {
  definirConfig('agente_escada_bloqueio', new Date().toISOString());
  const cfg = obterCfg();
  if (!(cfg.escada_alvo > 0)) return;
  const novo = Math.max(8, cfg.max_dia - (cfg.escada_passo || 5));
  salvarCfg({ max_dia: novo, escada_alvo: novo }, 'escada');
  registrar('erro', 'escada', `Sinal de bloqueio do Instagram (${origem}): teto a frio voltou para ${novo} e a escada parou. Revise a conta antes de subir de novo. (${String(msg).slice(0, 160)})`);
}
function retomadaLiberada(cfg) {
  const dias = String(cfg.retomada_dias_semana || '').split(',').map(Number);
  return dias.includes(new Date().getDay()) && dentroDaJanela(cfg.retomada_janela);
}
const respostasHojeEnviadas = () => enviadosHoje(['resposta']);
function ultimoEnvio() {
  const r = db.prepare("SELECT enviado_em FROM envios WHERE status='ENVIADO' ORDER BY enviado_em DESC LIMIT 1").get();
  return r ? r.enviado_em : null;
}
// Última vez que o agente pegou um envio para mandar, com sucesso ou erro. 16/10/2026: o intervalo só olhava os
// ENVIADO, então depois de um erro "INCERTO" (que pode ter saído) a próxima DM ia 1 min depois: rajadas de 3 em 3 min.
let ultimaTentativaEnvioMs = 0;
function tamanhoFila() {
  return db.prepare("SELECT status, COUNT(*) AS n FROM envios WHERE status IN ('PENDENTE','APROVADO') GROUP BY status").all()
    .reduce((acc, r) => ({ ...acc, [r.status]: r.n }), { PENDENTE: 0, APROVADO: 0 });
}
// 16/10/2026 (Isaac): o teto da fila (max_fila) vale só para abordagens a frio. Réplicas à espera do Isaac,
// retomadas PENDENTES e follow-ups pausados ocupavam 27 das 40 vagas e a prospecção parou às 11:07 com a fila "cheia".
function filaFria() {
  return db.prepare("SELECT status, COUNT(*) AS n FROM envios WHERE tipo='abordagem' AND status IN ('PENDENTE','APROVADO') GROUP BY status").all()
    .reduce((acc, r) => ({ ...acc, [r.status]: r.n }), { PENDENTE: 0, APROVADO: 0 });
}
const limpar = (t) => String(t || '').replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/#\S+/g, '').replace(/\s+/g, ' ').trim();

let contaCache = { username: null, em: 0 };
// Conta errada no Chrome para o agente parado: avisar UMA vez (e a cada 2 h), não a cada ciclo (17/09: 38 avisos iguais em uma manhã)
let contaErrada = { username: null, desde: null, ultimoAviso: 0 };
const AVISO_CONTA_CADA = 2 * 60 * 60 * 1000;
// Chrome sem login: mesma lógica (desde quando, alerta forte no Telegram depois de 30 min parado)
let semLogin = { desde: null, alertou: false };
// Chrome que não obedece (03/11/2026): a aba recusou todo script por 25 h e ninguém foi avisado; o Isaac viu os
// contadores zerados na tela. Qualquer erro do navegador por 30 min seguidos vira alerta no Telegram, e a volta também.
let falhaNavegador = { desde: null, alertou: false, erro: '' };
const ALERTA_PARADO_MIN = 30;
const escHtml = (t) => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function alertarParado() {
  const tg = (texto) => { try { telegram.enviar(texto, { essencial: true }).catch(() => {}); } catch { /* opcional */ } };
  const min = (t) => Math.round((Date.now() - Date.parse(t)) / 60000);
  if (falhaNavegador.desde && !falhaNavegador.alertou && obterCfg().modo !== 'desligado' && min(falhaNavegador.desde) >= ALERTA_PARADO_MIN) {
    falhaNavegador.alertou = true;
    tg(`⛔ <b>Agente parado há ${min(falhaNavegador.desde)} min</b>
O Chrome não está obedecendo ao Radar: ${escHtml(falhaNavegador.erro.slice(0, 220))}
Enquanto isso não sai DM, curtida nem seguida. O Radar já tentou trocar o processo da aba sozinho. Se continuar, feche a aba fixada do Instagram (ela reabre sozinha) ou recarregue a extensão em chrome://extensions.`);
  }
  if (contaErrada.username && !contaErrada.alertou && min(contaErrada.desde) >= ALERTA_PARADO_MIN) {
    contaErrada.alertou = true;
    tg(`⛔ <b>Agente parado há ${min(contaErrada.desde)} min</b>
O Chrome está logado em @${contaErrada.username}, e o agente trabalha com @${obterCfg().conta}.
Troque a conta no Chrome: ele volta sozinho no próximo ciclo.`);
  }
  if (semLogin.desde && !semLogin.alertou && min(semLogin.desde) >= ALERTA_PARADO_MIN) {
    semLogin.alertou = true;
    tg(`⛔ <b>Agente parado há ${min(semLogin.desde)} min</b>
O Chrome está sem login no Instagram. Entre na conta @${obterCfg().conta}: ele volta sozinho no próximo ciclo.`);
  }
}
async function garantirNavegador(ciclo) {
  const cfg = obterCfg();
  const trocasAntes = navegador.trocasDeProcesso();
  try {
    await navegador.abrir({ visivel: cfg.visivel !== 0 });
    if (Date.now() - contaCache.em > 5 * 60000 || !contaCache.username) {
      contaCache = { username: await navegador.contaLogada(), em: Date.now() };
    }
  } catch (e) {
    falhaNavegador = falhaNavegador.desde ? { ...falhaNavegador, erro: e.message } : { desde: agora(), alertou: false, erro: e.message };
    throw e;
  }
  if (navegador.trocasDeProcesso() !== trocasAntes) registrar('aviso', ciclo, 'A aba do agente recusou o script da extensão ("Cannot access contents of the page"): troquei o processo da aba (página do Radar e volta) e a leitura voltou.');
  if (falhaNavegador.desde) {
    const min = Math.round((Date.now() - Date.parse(falhaNavegador.desde)) / 60000);
    registrar('info', ciclo, `Chrome do agente voltou a responder depois de ${min} min com erro (${falhaNavegador.erro.slice(0, 160)}).`);
    if (falhaNavegador.alertou) { try { telegram.enviar(`✅ <b>Agente de volta</b> depois de ${min} min parado: o Chrome voltou a obedecer.`, { essencial: true }).catch(() => {}); } catch { /* opcional */ } }
    falhaNavegador = { desde: null, alertou: false, erro: '' };
  }
  if (!contaCache.username) {
    if (!semLogin.desde) { semLogin = { desde: agora(), alertou: false }; registrar('aviso', ciclo, 'Chrome do agente sem login no Instagram: entre na conta na janela aberta e tente de novo.'); }
    return null;
  }
  if (semLogin.desde) {
    registrar('info', ciclo, `Login de volta (@${contaCache.username}) depois de ${Math.round((Date.now() - Date.parse(semLogin.desde)) / 60000)} min sem login.`);
    semLogin = { desde: null, alertou: false };
  }
  if (cfg.conta && contaCache.username !== cfg.conta.replace(/^@/, '').toLowerCase()) {
    const logada = contaCache.username;
    const novo = contaErrada.username !== logada;
    if (novo || Date.now() - contaErrada.ultimoAviso > AVISO_CONTA_CADA) {
      const desde = novo ? agora() : contaErrada.desde;
      contaErrada = { username: logada, desde, ultimoAviso: Date.now(), alertou: novo ? false : contaErrada.alertou };
      const parado = novo ? '' : ` Parado desde ${new Date(desde).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.`;
      registrar('erro', ciclo, `AGENTE PARADO: o Chrome está logado em @${logada} e o agente trabalha com @${cfg.conta}. Troque a conta no Chrome; nada sai até lá.${parado}`);
    }
    return null;
  }
  if (contaErrada.username) {
    const min = Math.round((Date.now() - Date.parse(contaErrada.desde)) / 60000);
    registrar('info', ciclo, `Conta certa de volta (@${contaCache.username}): o agente voltou a trabalhar depois de ${min} min parado.`);
    contaErrada = { username: null, desde: null, ultimoAviso: 0 };
  }
  return contaCache.username;
}

// ---------------------------------------------------------------
// Geração de texto (IA quando houver chave; senão template na voz da marca)
// ---------------------------------------------------------------
function segmentoDe(texto) {
  const t = leads.normalizar ? leads.normalizar(texto) : String(texto || '').toLowerCase();
  if (/atacado|lote|revenda|feira|lojista/.test(t)) return 'lote';
  if (/prototip|engenharia|tecnic|funcional|pecas? de reposicao/.test(t)) return 'tecnico';
  if (/resina|pintad|pintura|miniatura|action figure|colecion/.test(t)) return 'resina';
  if (/personaliz|encomenda|presente|lembranc|decora|sob medida/.test(t)) return 'personalizado';
  return 'geral';
}
// Prioridade na fila (11/10/2026, engenharia reversa de 308 abordagens): o score do ICP saturou (170 leads com 100
// responderam 14,7%; 60–79 responderam 30,8%). Pontos pelos sinais que mais responderam; rever com 600+ abordagens.
function prioridadeLead(lead, post) {
  const t = leads.normalizar(`${lead.biografia || ''} ${(post && post.legenda) || ''} ${typeof lead.sinais === 'string' ? lead.sinais : JSON.stringify(lead.sinais || '')}`);
  const motivos = []; let p = 0;
  const seg = Number(lead.seguidores), sc = Number(lead.score);
  // 10/11/2026: perfil com menos de 500 seguidores deixou de ganhar ponto (até aqui, menos de 300 ganhava 1)
  if (seg >= 1000 && seg < 5000) { p += 2; motivos.push('1k–5k seguidores'); } else if (seg >= 500) p += 1;
  if (sc >= 60 && sc < 80) { p += 2; motivos.push('score 60–79'); } else if (sc >= 80 && sc < 100) p += 1;
  if (/cosplay|action|figure|miniatura|rpg|colecion/.test(t)) { p += 1; motivos.push('figuras/miniaturas'); }
  if (/shopee|elo7|mercado ?livre|amazon/.test(t)) { p += 1; motivos.push('marketplace'); }
  return { pontos: p, texto: `prioridade ${p}${motivos.length ? ` (${motivos.join(', ')})` : ''}` };
}
// Primeira frase da legenda, cortada em palavra inteira quando não há pontuação
function ganchoDaLegenda(legenda) {
  const l = limpar(legenda).replace(/["“”]/g, '');
  if (!l) return '';
  let frase = l.split(/(?<=[.!?…])\s+/)[0] || l;
  if (frase.length > 110) { frase = frase.slice(0, 100); frase = frase.slice(0, frase.lastIndexOf(' ') > 40 ? frase.lastIndexOf(' ') : 100); }
  frase = frase.replace(/[\s,;:\-–—]+$/, '');
  return frase.length >= 15 ? frase : '';
}
const GANCHOS = {
  lote: (h) => `${h} Produzir em lote é onde a margem some: um centavo errado por unidade vira prejuízo no pedido inteiro. Como vocês fecham o preço do lote hoje?`,
  tecnico: (h) => `${h} Peça técnica sob medida tem cliente exigente e cada orçamento é diferente: o tempo de projeto e a hora-máquina entram no preço ou vão de brinde?`,
  resina: (h) => `${h} Resina, pintura e acabamento à mão são horas de trabalho que raramente aparecem no preço. Hoje vocês orçam de cabeça ou têm um método?`,
  personalizado: (h) => `${h} Peça personalizada é cada pedido um projeto: detalhe, prazo e custo próprios. Como vocês controlam hoje os pedidos e quanto sobra em cada peça?`,
  geral: (h) => `${h} Quem vive de impressão 3D costuma descobrir tarde que filamento é só o começo do custo. Como vocês calculam hoje o custo real de cada peça?`,
};
const FECHOS = {
  lote: 'Somos o WilPrintFlow, sistema feito pra quem vive de impressão 3D: custo real por peça e por lote (filamento, energia, hora-máquina, refugo), pedidos e fila de produção num painel só, sem planilha. Posso liberar um teste grátis pra rodar no próximo lote? — Isaac',
  tecnico: 'Somos o WilPrintFlow, sistema pra quem vive de impressão 3D: custo real por peça (com projeto e hora-máquina), pedidos e fila de produção num painel só, sem planilha. Posso liberar um teste grátis pra rodar no próximo pedido? — Isaac',
  resina: 'Somos o WilPrintFlow: calcula o custo por peça incluindo resina, máquina e mão de obra, e organiza a fila de encomendas, sem planilha. Posso liberar um teste grátis pra vocês rodarem numa peça real? — Isaac',
  personalizado: 'Somos o WilPrintFlow, sistema pra quem vive de impressão 3D: pedidos organizados, fila de impressão e custo real por peça, sem planilha. Posso liberar um teste grátis pra rodar nas próximas encomendas? — Isaac',
  geral: 'Somos o WilPrintFlow, sistema pra quem vive de impressão 3D: custo real por peça, pedidos organizados e fila de produção num painel só, sem planilha. Posso liberar um teste grátis pra vocês? — Isaac',
};
function saudacao(lead) {
  const nome = limpar((lead.nome || '').split(/[|·•\-–—]/)[0]).replace(/\b(impress[aã]o|3d|studio|st[uú]dio|print|maker)\b/gi, '').trim();
  const curto = nome && nome.length <= 24 ? nome : `@${lead.username}`;
  return /^fala|^oi/i.test(curto) ? curto : `Oi, ${curto}!`;
}
function abordagemTemplate(lead, post) {
  const legenda = limpar(post && post.legenda);
  const frase = ganchoDaLegenda(post && post.legenda);
  const origemComentario = post && post.origem === 'comentario';
  const hook = origemComentario
    ? `Vi seu comentário no nosso vídeo sobre ${post.reel ? post.reel.dor : 'custo por peça'} e passei aqui pra continuar a conversa.`
    : (frase
      ? `Vi o post "${frase}" e dá pra ver que vocês vendem de verdade.`
      : 'Vi os posts de vocês e dá pra ver que a produção é de verdade, com pedido entrando.');
  const seg = segmentoDe(`${lead.biografia || ''} ${legenda}`);
  const reel = reelParaSegmento(seg);
  // cita o vídeo pelo tema (sem link na primeira mensagem: link em DM fria derruba entrega)
  const mencao = origemComentario ? '' : ` Publicamos um vídeo curto sobre isso (${reel.frase}); se quiser, te mando.`;
  const texto = `${saudacao(lead)} ${GANCHOS[seg](hook)}${mencao} ${FECHOS[seg]}`;
  return { texto: texto.replace(/\s+/g, ' ').trim(), segmento: seg, reel: reel.chave };
}

// Segundo toque para quem não respondeu: manda o Reel que combina com o segmento
function followupTemplate(lead) {
  const seg = segmentoDe(`${lead.nome || ''} ${lead.biografia || ''} ${lead.texto_origem || ''}`);
  const reel = reelParaSegmento(seg);
  const nome = saudacao(lead).replace(/^Oi, |^Fala, /, '').replace(/!$/, '');
  const texto = `${nome ? `${nome}, ` : ''}sem pressa: fiz um vídeo de 8 segundos sobre exatamente o que te perguntei (${reel.frase}). Vale o olhar: ${reel.permalink} Se fizer sentido pra vocês, o teste do WilPrintFlow é grátis por 14 dias, sem cartão, e o próprio sistema guia o cadastro das máquinas. — Isaac`;   // 16/10/2026: o Isaac não faz cadastro com o cliente (desde 03/10)
  return { texto: texto.replace(/\s+/g, ' ').trim(), reel: reel.chave, segmento: seg };
}
// Redator (IA) + supervisor (IA com contexto separado): até 2 rodadas; reprovado 2x -> descarta o lead.
// Sem IA: template + regras fixas (qualificar) — sem supervisão.
const MAX_RODADAS_SUPERVISAO = 2;
async function gerarAbordagem(lead, post) {
  // Teste A/B: metade dos leads para cada abertura, fixo por lead (id par = A, ímpar = B)
  const cfgAb = obterCfg();
  const fixa = cfgAb.abertura === 'A' ? 'A' : cfgAb.abertura === 'C' ? 'C' : 'B';
  const variante = Number(cfgAb.teste_c) === 1 ? (Number(lead.id) % 2 === 1 ? 'C' : fixa)
    : Number(cfgAb.teste_ab) === 1 ? (Number(lead.id) % 2 === 1 ? 'B' : 'A') : fixa;
  const seg = segmentoDe(`${lead.biografia || ''} ${limpar(post && post.legenda)}`);
  const reel = reelParaSegmento(seg);
  if (iaMod.disponivel()) {
    const base = post && post.origem === 'comentario'
      ? `O lead comentou no nosso Reel sobre "${post.reel ? post.reel.dor : 'custo por peça'}"; comentário/legenda: "${limpar(post && post.legenda).slice(0, 300)}". Não precisa citar outro vídeo.`
      // os vídeos do catálogo falam de custo; a C fala da rotina dos pedidos e não cita vídeo
      : `Post que motivou o contato: "${limpar(post && post.legenda).slice(0, 300)}".${variante === 'C' ? '' : ` Vídeo nosso que combina com este perfil (cite pelo tema, sem link): "${reel.frase}".`}`;
    let contexto = base;
    let texto = null; let ultimaAvaliacao = null;
    for (let rodada = 1; rodada <= MAX_RODADAS_SUPERVISAO; rodada++) {
      try { texto = await iaMod.mensagemAbordagem(lead, contexto, variante); }
      catch (e) { registrar('aviso', 'prospectar', `IA falhou ao escrever abordagem (@${lead.username}): ${e.message}; usando template.`); texto = null; break; }
      if (!texto || texto.length < 60) { texto = null; break; }
      try { ultimaAvaliacao = await iaMod.supervisionar({ tipo: 'abordagem', texto, lead, contexto: base, variante }); }
      catch (e) { registrar('aviso', 'prospectar', `Supervisor falhou (@${lead.username}): ${e.message}; aceitando o texto do redator.`); return { texto, gerado_por: 'ia', segmento: seg, reel: reel.chave, supervisao: 'indisponível' }; }
      if (ultimaAvaliacao.aprovado) return { texto, gerado_por: 'ia', segmento: seg, reel: reel.chave, variante, supervisao: `aprovado na rodada ${rodada}` };
      if (ultimaAvaliacao.lead_e_cliente === false) {
        return { descartar: true, motivo: `supervisor: não é cliente — ${ultimaAvaliacao.motivo}` };
      }
      registrar('info', 'prospectar', `Supervisor reprovou @${lead.username} (rodada ${rodada}): ${(ultimaAvaliacao.problemas || []).join('; ').slice(0, 200)}`);
      contexto = `${base}\nO supervisor reprovou a versão anterior. Problemas: ${(ultimaAvaliacao.problemas || []).join('; ')}. Correção pedida: ${ultimaAvaliacao.sugestao || ''}. Versão anterior (não repita): "${texto}"`;
    }
    if (ultimaAvaliacao && !ultimaAvaliacao.aprovado) {
      return { descartar: true, motivo: `supervisor reprovou ${MAX_RODADAS_SUPERVISAO}x: ${ultimaAvaliacao.motivo}` };
    }
  }
  const t = abordagemTemplate(lead, post);
  return { texto: t.texto, gerado_por: 'template', segmento: t.segmento, reel: t.reel, variante: 'T' };
}
// Reescreve uma abordagem que ainda não saiu, pelo mesmo caminho da prospecção (redator + supervisor; não é cliente ou
// reprovada 2x = lead descartado). 17/10/2026: com a API do Claude fora, 15 abordagens nasceram em template, sem
// supervisor, e iam sair sozinhas no autônomo. Enquanto gera, a linha fica PENDENTE para o envio não pegar o texto antigo.
async function regerarAbordagem(envioId, { pendente = false } = {}) {
  const e = db.prepare('SELECT * FROM envios WHERE id=?').get(envioId);
  if (!e || e.tipo !== 'abordagem' || !['PENDENTE', 'APROVADO'].includes(e.status)) throw new Error('Só abordagem que ainda não saiu');
  const lead = e.lead_id && leads.obterLead(e.lead_id);
  if (!lead) throw new Error('Lead não encontrado');
  const url = (/post (https:\S+)/.exec(e.motivo || '') || [])[1];
  const post = url ? db.prepare('SELECT p.*, h.tag FROM posts_hashtag p LEFT JOIN hashtags h ON h.id=p.hashtag_id WHERE p.permalink=?').get(url) : null;
  if (!post) throw new Error('Post que motivou a abordagem não encontrado');
  const antes = e.status;
  if (db.prepare("UPDATE envios SET status='PENDENTE' WHERE id=? AND status IN ('PENDENTE','APROVADO')").run(e.id).changes !== 1) throw new Error('A abordagem saiu da fila enquanto eu preparava');
  const devolver = () => db.prepare("UPDATE envios SET status=? WHERE id=? AND status='PENDENTE'").run(antes, e.id);
  let ab;
  try { ab = await gerarAbordagem(lead, post); } catch (err) { devolver(); throw err; }
  if (ab.descartar) {
    db.prepare("UPDATE envios SET status='CANCELADO', motivo=? WHERE id=? AND status='PENDENTE'").run(`${e.motivo} · cancelada ao reescrever: ${ab.motivo}`.slice(0, 1000), e.id);
    leads.atualizarLead(lead.id, { status: 'DESCARTADO', observacoes: `Agente: ${ab.motivo}` });
    registrar('info', 'prospectar', `@${lead.username} descartado ao reescrever a abordagem #${e.id}: ${ab.motivo}`);
    return { id: e.id, username: lead.username, resultado: 'descartado', motivo: ab.motivo };
  }
  if (ab.gerado_por !== 'ia') { devolver(); return { id: e.id, username: lead.username, resultado: 'IA indisponível, texto mantido', status: antes }; }
  const status = pendente ? 'PENDENTE' : antes;
  const motivo = `${String(e.motivo || '').replace(/ · supervisor: .*$/, '')} · supervisor: ${ab.supervisao} · reescrita em ${agora().slice(0, 10)}`;
  db.prepare("UPDATE envios SET texto=?, gerado_por=?, status=?, motivo=?, variante=? WHERE id=? AND status='PENDENTE'")
    .run(ab.texto, ab.gerado_por, status, motivo, ab.variante || 'B', e.id);
  leads.atualizarLead(lead.id, { ia_abordagem: ab.texto });
  registrar('info', 'prospectar', `Abordagem #${e.id} para @${lead.username} reescrita pela IA (${ab.supervisao}) → ${status}`);
  return { id: e.id, username: lead.username, resultado: 'reescrita', status, supervisao: ab.supervisao, texto: ab.texto };
}
// Grava a variante do teste A/B na abordagem recém-enfileirada deste lead
function marcarVariante(leadId, variante) {
  try { db.prepare("UPDATE envios SET variante=? WHERE id=(SELECT MAX(id) FROM envios WHERE lead_id=? AND tipo='abordagem')").run(variante || 'A', leadId); } catch { /* coluna nova: nunca derruba a prospecção */ }
}
// Chama o Isaac no Telegram quando o lead quer falar com ele. No máximo um acionamento por lead a cada 24 h.
function acionarIsaac(lead, mensagens, { motivo = '', resumo = '', urgencia = 'normal' } = {}) {
  const chave = `agente_acionado_${lead.id}`;
  const ultimo = Date.parse(obterConfig(chave) || 0) || 0;
  if (Date.now() - ultimo < 24 * 3600000) return false;
  definirConfig(chave, agora());
  const e = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const trecho = (mensagens || []).slice(-6).map((m) => `${m.lado === 'nos' ? '🟠 nós' : '👤 lead'}: ${e(String(m.texto).slice(0, 220))}`).join('\n');
  const texto = [`${urgencia === 'alta' ? '🚨' : '🙋'} <b>@${e(lead.username)} quer falar com você</b>`, e(resumo), `<i>Motivo: ${e(motivo)}</i>`, '', trecho, '', `Abrir a conversa: https://ig.me/m/${e(lead.username)}`, 'O agente respondeu que você vai falar com ele e não manda mais nada sobre esse assunto.'].filter((l) => l !== null).join('\n');
  try { telegram.enviar(texto, { essencial: true }).catch(() => {}); } catch { /* aviso é opcional */ }
  try { db.prepare('INSERT INTO lead_historico(lead_id, tipo, texto, criado_em) VALUES(?,?,?,?)').run(lead.id, 'nota', `Agente acionou o Isaac no Telegram: ${motivo}`, agora()); } catch { /* ignora */ }
  try { leads.atualizarLead(lead.id, { proximo_passo: 'Isaac assume a conversa (lead pediu contato humano)' }); } catch { /* ignora */ }
  registrar('info', 'monitorar', `Isaac acionado no Telegram: @${lead.username} · ${motivo}`);
  return true;
}
// Conta da peça para a reserva: a mesma extração e fórmula de ia.responderConversa, respeitando o limite de peças por lead
// (só com números que chegaram depois da última conta mandada; a mesma peça não é refeita)
async function contaDeReserva(msgs) {
  try {
    const feitos = msgs.filter(iaMod.ehContaNossa).length;
    if (feitos >= calcMod.LIMITE_CALCULOS) return null;
    const novas = iaMod.mensagensParaConta(msgs);
    if (!novas.some((m) => !m.minha)) return null;
    const dados = await iaMod.extrairDadosPeca(novas);
    return calcMod.temDadosMinimos(dados) ? calcMod.calcular(dados) : null;
  } catch { return null; }
}
async function gerarResposta(lead, historico) {
  const ultima = [...historico].reverse().find((m) => m.lado === 'lead');
  // A IA pode decidir que não cabe resposta (só agradeceu/encerrou) — nunca quando o lead fez uma pergunta.
  // 16/10/2026: para um "Obrigada", a IA escreveu um texto SOBRE a conversa ("Nenhuma mensagem para enviar agora…")
  // e o supervisor aprovou; esse texto nunca pode ir para o lead.
  // Quem está no teste e autorizou o Direct: a réplica segue as regras do acompanhamento (ia.REGRAS_TRIAL)
  if (lead && lead.status === 'TRIAL') { const t = trials.obter(lead.username); if (t) lead = { ...lead, __trial: trials.contexto(t) }; }
  // Quem recebeu a abertura C (rotina dos pedidos) segue na mesma conversa: a réplica não puxa para a conta da peça
  if (lead && lead.id && !lead.__variante) {
    try {
      const ab = db.prepare("SELECT variante FROM envios WHERE lead_id=? AND tipo='abordagem' AND status='ENVIADO' ORDER BY id DESC LIMIT 1").get(lead.id);
      if (ab && ab.variante === 'C') lead = { ...lead, __variante: 'C' };
    } catch { /* sem variante: segue o caminho normal */ }
  }
  const semResposta = (t) => !/\?/.test((ultima && ultima.texto) || '') && (/^\s*SEM_RESPOSTA\b/.test(t || '') || iaMod.pareceMeta(t));
  const meta = (t) => /^\s*SEM_RESPOSTA\b/.test(t || '') || iaMod.pareceMeta(t);
  if (iaMod.disponivel()) {
    const conversa = { participante_username: lead.username };
    const msgs = historico.map((m) => ({ minha: m.lado === 'nos' ? 1 : 0, texto: m.texto }));
    let texto = null;
    const info = {}, info2 = {};   // recebem a conta da peça feita em código, que vai junto para o supervisor
    try { texto = await iaMod.responderConversa(conversa, msgs, lead, info); }
    catch (e) { registrar('aviso', 'monitorar', `IA falhou ao responder @${lead.username}: ${e.message}; usando template.`); }
    // 17/10/2026: com a API do Claude fora (limite de gasto), o template saía APROVADO no autônomo e a @rhinostudio3d
    // recebeu o pedido de números em resposta a um "amanhã respondemos". IA configurada que não respondeu = decisão do Isaac.
    if (!texto) return { texto: conteudo.respostaPadrao(ultima ? ultima.texto : '', lead), gerado_por: 'template', revisar: true, motivoRevisar: 'IA fora do ar' };
    if (texto && semResposta(texto)) return { semResposta: true, texto: '', gerado_por: 'ia' };
    // lead perguntou algo e a IA escreveu sobre a conversa: não serve; vai o template, PENDENTE para o Isaac
    if (texto && meta(texto)) return { texto: conteudo.respostaPadrao(ultima ? ultima.texto : '', lead), gerado_por: 'template', revisar: true };
    if (texto) {
      try {
        // Valor em R$ que não está na conversa nem na conta feita em código reprova, mesmo com o supervisor aprovando
        // (calcMod.valoresNovos: em 16/10/2026 ele aprovou um custo de kit inventado).
        const inventados = (t, calc) => calcMod.valoresNovos(t, historico, calc);
        let av = await iaMod.supervisionar({ tipo: 'resposta', texto, lead, historico, calculo: info.calc });
        const novos1 = av.aprovado ? inventados(texto, info.calc) : [];
        if (av.aprovado && !novos1.length) return { texto, gerado_por: 'ia', supervisao: 'aprovado' };
        if (novos1.length) av = { aprovado: false, problemas: [`valor em R$ que não está na conversa: ${novos1.join(', ')}`], sugestao: `tire ${novos1.join(', ')}: não faça conta nem estimativa; cite só valores que o lead escreveu` };
        registrar('info', 'monitorar', `Supervisor reprovou réplica a @${lead.username}: ${(av.problemas || []).join('; ').slice(0, 200)}`);
        // segunda tentativa com a correção pedida
        const texto2 = await iaMod.responderConversa(conversa, [...msgs, { minha: 1, texto: `[instrução interna, não enviar: reescreva a resposta corrigindo: ${av.sugestao || av.motivo}. Versão reprovada: "${texto}"]` }], lead, info2);
        if (semResposta(texto2)) return { semResposta: true, texto: '', gerado_por: 'ia' };
        const av2 = meta(texto2) ? { aprovado: false } : await iaMod.supervisionar({ tipo: 'resposta', texto: texto2, lead, historico, calculo: info2.calc });
        const novos2 = av2.aprovado ? inventados(texto2, info2.calc) : [];
        if (novos2.length) registrar('info', 'monitorar', `Réplica a @${lead.username} citou valor fora da conversa (${novos2.join(', ')}); não sai.`);
        if (av2.aprovado && !novos2.length) return { texto: texto2, gerado_por: 'ia', supervisao: 'aprovado na 2ª rodada' };
        // 11/10/2026: @dcem3d mandou "02hrs 26g" e a reserva pedia os números de novo. Se o lead já deu peso e
        // horas, a reserva é a conta escrita em código (valores conferidos por construção), nunca o pedido de números.
        const calcReserva = await contaDeReserva(msgs);
        if (calcReserva) {
          registrar('aviso', 'monitorar', `Réplica a @${lead.username} reprovada 2x; reserva com a conta da peça feita em código, PENDENTE para o Isaac revisar.`);
          return { texto: iaMod.mensagemCalculoSegura(calcReserva, lead.nome), gerado_por: 'template', revisar: true };
        }
        registrar('aviso', 'monitorar', `Réplica a @${lead.username} reprovada 2x; caindo para o template, PENDENTE para o Isaac revisar (não sai sozinha).`);
        // 05/10/2026: no autônomo o template saía APROVADO apesar do "revisar na fila" do log (@labjl3d recebeu
        // resposta numa conversa que o supervisor já tinha dado como encerrada). Reprovada 2x = decisão humana.
        return { texto: conteudo.respostaPadrao(ultima ? ultima.texto : '', lead), gerado_por: 'template', revisar: true };
      } catch (e) { registrar('aviso', 'monitorar', `Supervisor de réplica falhou: ${e.message}; aceitando o texto.`); return { texto, gerado_por: 'ia', supervisao: 'indisponível' }; }
    }
  }
  return { texto: conteudo.respostaPadrao(ultima ? ultima.texto : '', lead), gerado_por: 'template' };
}

// ---------------------------------------------------------------
// Qualificação
// ---------------------------------------------------------------
function qualificar(lead, post) {
  const icp = leads.obterIcp();
  const textoTotal = `${lead.nome || ''} | ${lead.biografia || ''} | ${(post && post.legenda) || ''}`;
  if (lead.eh_business !== 1) return { ok: false, motivo: 'conta pessoal (sem dados pela API)' };
  if (!leads.temEvidencia3d(textoTotal)) return { ok: false, motivo: 'sem evidência de impressão 3D na bio/legenda' };
  if (!leads.temSinalComercial(textoTotal)) return { ok: false, motivo: 'sem sinal comercial (encomenda, orçamento, loja, WhatsApp…)' };
  if (leads.pareceEstrangeira && leads.pareceEstrangeira(textoTotal)) return { ok: false, motivo: 'perfil fora do Brasil (idioma)' };
  if (lead.seguidores !== null && lead.seguidores !== undefined && lead.seguidores > icp.seguidoresMax * 4) return { ok: false, motivo: `conta muito grande (${lead.seguidores} seguidores)` };
  // Fornecedores (lojas de filamento, acessórios, ferramentas, impressoras) vendem PARA quem imprime: não são clientes
  const perfil = leads.normalizar(`${lead.nome || ''} | ${lead.biografia || ''}`);
  if (/filamentos?\s*(,|e|&|\/|\W)\s*(ferramentas|acessorios|pecas)|impressoras\W+filamentos|acessorios\s*(,|e|&|\W)\s*filamentos|venda de filamento|loja de filamento|loja de impressora|distribuidor|assistencia tecnica|manutencao de impressora|grupo de ofertas|cupom|cupons/.test(perfil)) {
    return { ok: false, motivo: 'fornecedor de insumos/equipamentos (vende para quem imprime), fora do ICP' };
  }
  // Educadores e influenciadores (cursos, academias, embaixadores de marca): parceiros em potencial, não clientes
  if (/academy|academia|aprenda|curso|mentoria|chancela mec|embaixador|parcerias:|views\/mes|views por mes|creator|criador de conteudo/.test(perfil)) {
    return { ok: false, motivo: 'educador/influenciador (curso, academia, embaixador): não é cliente — possível parceiro' };
  }
  if ((lead.seguidores || 0) > 15000 && /parcerias|contato comercial|publi/.test(perfil)) {
    return { ok: false, motivo: `perfil grande de conteúdo (${lead.seguidores} seguidores, aceita parcerias): tratar como parceiro, não como lead` };
  }
  const neg = leads.pontuarTexto(textoTotal, { palavras: [], negativas: icp.negativas }).termos;
  if (neg.some((t) => /curso|mentoria|software|saas|sistema para|gestao para|distribuidor|loja de impressoras|revenda/.test(leads.normalizar(t)))) {
    return { ok: false, motivo: `fora do ICP: ${neg.join(', ')}` };
  }
  if (!['QUENTE', 'MORNO'].includes(lead.classificacao)) return { ok: false, motivo: `classificação ${lead.classificacao || 'baixa'} (score ${lead.score})` };
  return { ok: true, motivo: `${lead.classificacao} · score ${lead.score} · ${lead.seguidores ?? '?'} seguidores` };
}

// ---------------------------------------------------------------
// Ciclo 1 - prospectar
// ---------------------------------------------------------------
let ocupado = null;
// Passo exato em andamento (ex.: "curtindo o post de @x"), mostrado no Ao vivo do painel
let passo = null;
async function prospectar({ limite = 5 } = {}) {
  if (ocupado) throw new Error(`Agente ocupado em "${ocupado}"`);
  ocupado = 'prospectar';
  const resumo = { analisados: 0, novos_leads: 0, abordagens: 0, descartados: 0, erros: 0 };
  try {
    const cfg = obterCfg();
    const fila = filaFria();
    if (fila.PENDENTE + fila.APROVADO >= cfg.max_fila) {
      registrar('info', 'prospectar', `Fila de abordagens cheia (${fila.PENDENTE + fila.APROVADO}/${cfg.max_fila}); nada a prospectar.`);
      return resumo;
    }
    const conta = await garantirNavegador('prospectar');
    if (!conta) return resumo;
    const icp = leads.obterIcp();
    const desde = new Date(Date.now() - cfg.dias_post * 86400000).toISOString();
    const posts = db.prepare(`SELECT p.*, h.tag FROM posts_hashtag p JOIN hashtags h ON h.id=p.hashtag_id
      WHERE p.lead_id IS NULL AND p.visto=0 AND p.score_icp >= ? AND (p.publicado_em IS NULL OR p.publicado_em >= ?)
      ORDER BY p.score_icp DESC, p.publicado_em DESC LIMIT 30`).all(icp.limiares.quente, desde);
    const marcarVisto = db.prepare('UPDATE posts_hashtag SET visto=1 WHERE id=?');
    const vincular = db.prepare('UPDATE posts_hashtag SET lead_id=?, visto=1 WHERE id=?');
    let vagas = Math.min(limite, cfg.max_fila - fila.PENDENTE - fila.APROVADO);
    const tetoPequenos = Math.ceil(vagas * Math.min(100, Number(cfg.pequenos_max_pct)) / 100);
    let pequenos = 0;
    for (const post of posts) {
      if (vagas <= 0) break;
      resumo.analisados++;
      let autor;
      try { autor = await navegador.autorDoPost(post.permalink); }
      catch (e) { resumo.erros++; registrar('erro', 'prospectar', `Falha ao abrir ${post.permalink}: ${e.message}`); continue; }
      if (!autor || !autor.username || autor.indisponivel) { marcarVisto.run(post.id); continue; }
      if (autor.username === conta || autor.username === String(obterConfig('ig_username') || '').toLowerCase()) { marcarVisto.run(post.id); continue; }
      let lead = leads.obterLeadPorUsername(autor.username);
      const novo = !lead;
      if (!lead) {
        lead = leads.registrarLead({ username: autor.username, origem: 'hashtag', origemDetalhe: `#${post.tag}`, textoOrigem: post.legenda, dados: { nome: autor.nome } });
        resumo.novos_leads++;
      }
      vincular.run(lead.id, post.id);
      if (!novo && lead.status !== 'NOVO') continue; // já contatado/descartado: não aborda de novo
      if (db.prepare("SELECT 1 FROM envios WHERE lead_id=? AND status IN ('PENDENTE','APROVADO','ENVIADO')").get(lead.id)) continue;
      try { lead = await coleta.enriquecerLead(lead.id); }
      catch (e) {
        if (/Invalid user id|não é uma conta|business/i.test(e.message)) db.prepare('UPDATE leads SET eh_business=0, atualizado_em=? WHERE id=?').run(agora(), lead.id);
        else registrar('aviso', 'prospectar', `Enriquecimento de @${lead.username} falhou: ${e.message}`);
        lead = leads.obterLead(lead.id);
      }
      const q = qualificar(lead, post);
      if (!q.ok) {
        resumo.descartados++;
        leads.atualizarLead(lead.id, { observacoes: `Agente: não abordado — ${q.motivo}` });
        registrar('info', 'prospectar', `@${lead.username} descartado: ${q.motivo}`);
        continue;
      }
      // Fatia de perfis pequenos no lote: passou do teto, o lead fica NOVO (não é descarte) e nenhuma IA é gasta com ele
      const pequeno = !(Number(lead.seguidores) >= 500);
      if (pequeno && pequenos >= tetoPequenos) {
        resumo.adiados = (resumo.adiados || 0) + 1;
        leads.atualizarLead(lead.id, { observacoes: `Agente: não abordado agora — perfil pequeno (${lead.seguidores ?? '?'} seguidores) e o lote já tinha ${pequenos}` });
        continue;
      }
      const ab = await gerarAbordagem(lead, post);
      if (ab.descartar) {
        resumo.descartados++;
        leads.atualizarLead(lead.id, { status: 'DESCARTADO', observacoes: `Agente: ${ab.motivo}` });
        registrar('info', 'prospectar', `@${lead.username} descartado pelo supervisor: ${ab.motivo}`);
        continue;
      }
      const status = cfg.modo === 'autonomo' ? 'APROVADO' : 'PENDENTE';
      const pri = prioridadeLead(lead, post);
      db.prepare('INSERT INTO envios(lead_id, username, tipo, texto, motivo, status, gerado_por, criado_em, prioridade) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(lead.id, lead.username, 'abordagem', ab.texto, `${q.motivo} · ${pri.texto} · post ${post.permalink}${ab.supervisao ? ` · supervisor: ${ab.supervisao}` : ''}`, status, ab.gerado_por, agora(), pri.pontos);
      marcarVariante(lead.id, ab.variante);
      leads.atualizarLead(lead.id, { ia_abordagem: ab.texto, proximo_passo: status === 'APROVADO' ? 'Agente vai enviar a DM' : 'Aprovar a DM na tela Agente' });
      resumo.abordagens++; vagas--; if (pequeno) pequenos++;
      registrar('info', 'prospectar', `@${lead.username} qualificado (${q.motivo}) → abordagem ${status} (${ab.gerado_por}${ab.supervisao ? `, ${ab.supervisao}` : ''})`);
    }
    // quem comentou/mencionou a gente entra com prioridade nas vagas que sobraram
    const inter = await prospectarInteracoes(cfg, vagas);
    resumo.abordagens += inter.abordagens; resumo.descartados += inter.descartados; resumo.interacoes = inter.abordagens;
    definirConfig('agente_ultimo_prospectar', agora());
    return resumo;
  } finally { ocupado = null; }
}

// Leads que vieram de comentário/menção nos nossos posts (a coleta cria com origem 'comentario' etc.)
async function prospectarInteracoes(cfg, vagas) {
  const resumo = { abordagens: 0, descartados: 0 };
  if (vagas <= 0) return resumo;
  const leadsNovos = db.prepare(`SELECT * FROM leads WHERE status='NOVO' AND origem IN ('comentario','mencao','marcacao','mensagem')
    AND id NOT IN (SELECT lead_id FROM envios WHERE lead_id IS NOT NULL AND status IN ('PENDENTE','APROVADO','ENVIADO'))
    ORDER BY atualizado_em DESC LIMIT 10`).all();
  for (let lead of leadsNovos) {
    if (vagas <= 0) break;
    if (!lead.enriquecido_em) {
      try { lead = await coleta.enriquecerLead(lead.id); }
      catch (e) { if (/Invalid user id/i.test(e.message)) db.prepare('UPDATE leads SET eh_business=0, atualizado_em=? WHERE id=?').run(agora(), lead.id); lead = leads.obterLead(lead.id); }
    }
    // quem comentou no nosso Reel já demonstrou interesse: exige só evidência de 3D (não exige conta comercial)
    const textoTotal = `${lead.nome || ''} | ${lead.biografia || ''} | ${lead.texto_origem || ''}`;
    if (!leads.temEvidencia3d(textoTotal)) { resumo.descartados++; leads.atualizarLead(lead.id, { observacoes: 'Agente: comentou mas sem evidência de impressão 3D no perfil' }); continue; }
    const reel = CATALOGO_REELS.find((r) => lead.origem_detalhe && lead.origem_detalhe.includes(r.permalink.split('/reel/')[1].replace('/', ''))) || null;
    const ab = await gerarAbordagem(lead, { legenda: lead.texto_origem, origem: 'comentario', reel });
    if (ab.descartar) { resumo.descartados++; leads.atualizarLead(lead.id, { status: 'DESCARTADO', observacoes: `Agente: ${ab.motivo}` }); registrar('info', 'prospectar', `@${lead.username} (${lead.origem}) descartado pelo supervisor: ${ab.motivo}`); continue; }
    const status = cfg.modo === 'autonomo' ? 'APROVADO' : 'PENDENTE';
    db.prepare('INSERT INTO envios(lead_id, username, tipo, texto, motivo, status, gerado_por, criado_em, prioridade) VALUES(?,?,?,?,?,?,?,?,9)')
      .run(lead.id, lead.username, 'abordagem', ab.texto, `interagiu com a gente (${lead.origem}${lead.origem_detalhe ? ` · ${lead.origem_detalhe}` : ''})`, status, ab.gerado_por, agora());
    leads.atualizarLead(lead.id, { ia_abordagem: ab.texto, proximo_passo: status === 'APROVADO' ? 'Agente vai enviar a DM' : 'Aprovar a DM na tela Agente' });
    resumo.abordagens++; vagas--;
    marcarVariante(lead.id, ab.variante);
    registrar('info', 'prospectar', `@${lead.username} (${lead.origem}) → abordagem ${status}`);
  }
  return resumo;
}

// ---------------------------------------------------------------
// Ciclo 1b - follow-up com o Reel (lead contatado há N dias sem resposta)
// ---------------------------------------------------------------
async function followUps({ limite = 5 } = {}) {
  const cfg = obterCfg();
  const resumo = { candidatos: 0, criados: 0 };
  const fila = filaFria();
  let vagas = Math.min(limite, cfg.max_fila - fila.PENDENTE - fila.APROVADO);
  if (vagas <= 0) return resumo;
  const desde = new Date(Date.now() - cfg.followup_dias * 86400000).toISOString();
  const candidatos = db.prepare(`SELECT l.* FROM leads l WHERE l.status='CONTATADO' AND l.ultimo_contato IS NOT NULL AND l.ultimo_contato <= ?
    AND EXISTS (SELECT 1 FROM envios e WHERE e.lead_id=l.id AND e.tipo='abordagem' AND e.status='ENVIADO')
    AND NOT EXISTS (SELECT 1 FROM envios e WHERE e.lead_id=l.id AND e.tipo='followup')
    AND NOT EXISTS (SELECT 1 FROM mensagens m JOIN conversas c ON c.id=m.conversa_id WHERE c.lead_id=l.id AND m.minha=0)
    ORDER BY l.ultimo_contato ASC LIMIT 20`).all(desde);
  resumo.candidatos = candidatos.length;
  for (const lead of candidatos) {
    if (vagas <= 0) break;
    const f = followupTemplate(lead);
    const status = cfg.modo === 'autonomo' ? 'APROVADO' : 'PENDENTE';
    db.prepare('INSERT INTO envios(lead_id, username, tipo, texto, motivo, status, gerado_por, criado_em) VALUES(?,?,?,?,?,?,?,?)')
      .run(lead.id, lead.username, 'followup', f.texto, `sem resposta há ${cfg.followup_dias}+ dias · Reel "${f.reel}"`, status, 'template', agora());
    leads.atualizarLead(lead.id, { proximo_passo: status === 'APROVADO' ? 'Agente vai enviar o follow-up com o Reel' : 'Aprovar o follow-up na tela Agente' });
    resumo.criados++; vagas--;
    registrar('info', 'followup', `@${lead.username}: follow-up com Reel "${f.reel}" ${status}`);
  }
  definirConfig('agente_ultimo_followup', agora());
  return resumo;
}

// ---------------------------------------------------------------
// Rastreio (05/10/2026): o app guarda a PRIMEIRA origem (utm_*) no navegador e grava em
// profiles.origem_cadastro no cadastro. utm_campaign = username do lead → dá para saber qual
// conversa virou teste. Entra depois do supervisor, só nos links do app e do site.
// ---------------------------------------------------------------
function comUtm(texto, username) {
  if (!texto || !username) return texto;
  const campanha = encodeURIComponent(String(username).toLowerCase());
  return String(texto).replace(/https?:\/\/(?:wilprintflowapp\.online|wilprintflow\.com\.br)[^\s"'<>)]*/g, (url) => {
    const fim = (url.match(/[.,;:!?]+$/) || [''])[0]; // pontuação de fim de frase não é parte do link
    const base = fim ? url.slice(0, -fim.length) : url;
    if (/[?&]utm_/.test(base)) return url;
    return `${base}${base.includes('?') ? '&' : '?'}utm_source=instagram&utm_medium=dm&utm_campaign=${campanha}${fim}`;
  });
}

// ---------------------------------------------------------------
// Retomada: quem respondeu e parou na nossa réplica recebe UMA pergunta curta
// ("testou uma peça? ficou dúvida?") com o teste grátis. Ver PADROES.retomada.
// ---------------------------------------------------------------
const SEM_INTERESSE = /n[aã]o tenho interesse|sem interesse|n[aã]o (preciso|quero|me interessa)|n[aã]o,? obrigad/i;
// Quem constrói o próprio sistema é quase concorrente (decisão do Isaac, 05/10/2026)
const SISTEMA_PROPRIO = /desenvolv|criei|app (pr[oó]prio|criado)|tenho (um )?app|aplica[cç][aã]o (web|pr[oó]pria)|sistema (interno|pr[oó]prio)|meu (pr[oó]prio )?(sistema|app|programa)|programa de precifica/i;

// Saudações de atendimento automático que o pareceAutomatica deixa passar (dry-run de 05/10: @lmax_3d)
const AUTO_RETOMADA = /como (podemos|posso) (te |lhe )?ajudar|seja (muito )?bem-?vind|deixe seu cep|escolha uma das op/i;

function retomadaTemplate(lead, { calculadora = false } = {}) {
  let nome = saudacao(lead).replace(/^Oi, |^Fala, /, '').replace(/!$/, '');
  if (nome.startsWith('@') || nome.replace(/[^\p{L}]/gu, '').length < 3) nome = ''; // "@user.pf," ou "L," soam como robô
  const abre = calculadora ? 'chegou a testar uma peça sua na calculadora que te mandei?' : 'conseguiu dar uma olhada no WilPrintFlow?';
  const texto = `${nome ? `${nome}, passando` : 'Passando'} rapidinho: ${abre} O jeito mais rápido de tirar a prova é pegar uma peça que você já vende e ver se o preço bate com a sua conta. Se preferir, me manda aqui o peso, as horas de impressão e quanto você cobra nela que eu faço a conta e te devolvo o custo real. E se quiser rodar seus pedidos de verdade no sistema, são 14 dias grátis, acesso completo, sem cartão: https://wilprintflowapp.online/cadastro — Isaac`;
  return texto.replace(/\s+/g, ' ').trim();
}

// simular: só devolve quem receberia e quem ficou de fora (nada é gravado). ignorarDia: para o dry-run fora de qui/sáb.
async function retomadas({ limite = 2, simular = false, ignorarDia = false } = {}) {
  const cfg = obterCfg();
  const resumo = { candidatos: 0, criados: 0, previa: [], excluidos: [] };
  if (Number(cfg.retomada) !== 1 && !simular) { resumo.pulado = 'retomada desligada'; return resumo; }
  if (!ignorarDia && !retomadaLiberada(cfg)) { resumo.pulado = `fora do dia/horário da retomada (dias ${cfg.retomada_dias_semana}, ${cfg.retomada_janela})`; return resumo; }
  const inicioUtc = new Date(`${hojeLocal()}T00:00:00`).toISOString();
  const criadasHoje = db.prepare("SELECT COUNT(*) n FROM envios WHERE tipo='retomada' AND criado_em >= ?").get(inicioUtc).n;
  const fila = filaFria();
  let vagas = simular ? Infinity : Math.min(limite, cfg.retomada_max_dia - criadasHoje, cfg.max_fila - fila.PENDENTE - fila.APROVADO);
  if (vagas <= 0) { resumo.pulado = `sem vaga (criadas hoje ${criadasHoje}/${cfg.retomada_max_dia}, fila ${fila.PENDENTE + fila.APROVADO}/${cfg.max_fila})`; return resumo; }
  const candidatos = db.prepare(`SELECT l.* FROM leads l WHERE l.status='RESPONDEU'
    AND NOT EXISTS (SELECT 1 FROM envios e WHERE e.lead_id=l.id AND e.tipo='retomada')
    AND NOT EXISTS (SELECT 1 FROM envios e WHERE e.lead_id=l.id AND e.status IN ('PENDENTE','APROVADO','ENVIANDO','ERRO'))
    ORDER BY l.ultimo_contato DESC`).all();
  const dia = 86400000;
  for (const lead of candidatos) {
    const fora = (motivo) => resumo.excluidos.push({ username: lead.username, motivo });
    const msgs = db.prepare(`SELECT m.minha, m.texto, m.enviada_em FROM mensagens m JOIN conversas c ON c.id=m.conversa_id
      WHERE c.lead_id=? ORDER BY m.enviada_em`).all(lead.id);
    const humanas = msgs.filter((m) => !m.minha && !pareceAutomatica(m.texto || '') && !AUTO_RETOMADA.test(m.texto || ''));
    if (!humanas.length) { fora('só resposta automática'); continue; }
    const doLead = humanas.map((m) => m.texto || '').join(' ');
    if (SEM_INTERESSE.test(doLead)) { fora('disse que não tem interesse'); continue; }
    if (SISTEMA_PROPRIO.test(doLead)) { fora('tem/desenvolve sistema próprio'); continue; }
    const acionou = db.prepare("SELECT 1 FROM lead_historico WHERE lead_id=? AND texto LIKE 'Agente acionou o Isaac%' LIMIT 1").get(lead.id);
    if (acionou) { fora('já foi passado para o Isaac'); continue; }
    const ultima = msgs[msgs.length - 1];
    if (!ultima.minha) { fora('a última mensagem é do lead (réplica, não retomada)'); continue; }
    const idadeNossa = (Date.now() - Date.parse(ultima.enviada_em)) / dia;
    const idadeLead = (Date.now() - Date.parse(humanas[humanas.length - 1].enviada_em)) / dia;
    if (idadeNossa < cfg.retomada_dias) { fora(`nossa última mensagem tem só ${idadeNossa.toFixed(1)} dia(s)`); continue; }
    if (idadeLead > cfg.retomada_max_dias) { fora(`conversa fria: lead escreveu há ${Math.round(idadeLead)} dias`); continue; }
    resumo.candidatos++;
    if (vagas <= 0) continue;
    const calculadora = msgs.some((m) => m.minha && /calculadora/i.test(m.texto || ''));
    const texto = comUtm(retomadaTemplate(lead, { calculadora }), lead.username);
    const motivo = `retomada: lead respondeu há ${Math.round(idadeLead)} d, nossa última há ${Math.round(idadeNossa)} d`;
    if (simular) { resumo.previa.push({ username: lead.username, motivo, texto }); continue; }
    const status = Number(cfg.retomada_auto) === 1 && cfg.modo === 'autonomo' ? 'APROVADO' : 'PENDENTE';
    db.prepare('INSERT INTO envios(lead_id, username, tipo, texto, motivo, status, gerado_por, criado_em) VALUES(?,?,?,?,?,?,?,?)')
      .run(lead.id, lead.username, 'retomada', texto, motivo, status, 'template', agora());
    leads.atualizarLead(lead.id, { proximo_passo: status === 'APROVADO' ? 'Agente vai enviar a retomada (qui/sáb de manhã)' : 'Aprovar a retomada na tela Agente' });
    registrar('info', 'retomada', `@${lead.username}: retomada ${status} (${motivo})`);
    resumo.criados++; vagas--;
  }
  return resumo;
}

// ---------------------------------------------------------------
// Ciclo 1d - acompanhamento de quem está no teste grátis e autorizou o Direct (16/10/2026)
// Trabalhador ia.mensagemTrial → supervisor supervisionar({ tipo: 'trial' }), 2 rodadas; reprovou 2x → PENDENTE
// marcado para revisão. Sem IA não sai nada (template genérico aqui espantaria). Toques e travas em src/trials.js.
// ---------------------------------------------------------------
async function gerarMensagemTrial(lead, ctx, toque, historico = []) {
  if (!iaMod.disponivel()) return null;
  const contexto = JSON.stringify({ toque, ...ctx });
  let texto = await iaMod.mensagemTrial({ lead, trial: ctx, toque, historico });
  let av = iaMod.pareceMeta(texto) ? { aprovado: false, motivo: 'texto sobre a conversa' } : await iaMod.supervisionar({ tipo: 'trial', texto, lead, contexto, historico });
  if (av.aprovado) return { texto, gerado_por: 'ia', supervisao: 'aprovado' };
  registrar('info', 'trial', `Supervisor reprovou o toque ${toque} para @${lead.username}: ${(av.problemas || [av.motivo]).join('; ').slice(0, 200)}`);
  texto = await iaMod.mensagemTrial({ lead, trial: ctx, toque, historico, correcao: av.sugestao || av.motivo, reprovado: texto });
  av = iaMod.pareceMeta(texto) ? { aprovado: false, motivo: 'texto sobre a conversa' } : await iaMod.supervisionar({ tipo: 'trial', texto, lead, contexto, historico });
  if (av.aprovado) return { texto, gerado_por: 'ia', supervisao: 'aprovado na 2ª rodada' };
  if (iaMod.pareceMeta(texto)) return null;
  return { texto, gerado_por: 'ia', revisar: true, supervisao: `reprovada 2x: ${(av.problemas || [av.motivo]).join('; ').slice(0, 200)}` };
}
async function acompanharTrials({ limite = 3, simular = false } = {}) {
  const cfg = obterCfg();
  const resumo = { candidatos: 0, criados: 0, pulados: [], textos: [] };
  const fila = filaFria();
  let vagas = simular ? Infinity : Math.min(limite, cfg.max_fila - fila.PENDENTE - fila.APROVADO);
  if (vagas <= 0) { resumo.pulado = `fila cheia (${fila.PENDENTE + fila.APROVADO}/${cfg.max_fila})`; return resumo; }
  for (const t of trials.listar()) {
    if (vagas <= 0) break;
    const lead = t.lead_id && leads.obterLead(t.lead_id);
    if (!lead || lead.status === 'DESCARTADO') continue;
    if (db.prepare("SELECT 1 FROM envios WHERE lead_id=? AND status IN ('PENDENTE','APROVADO','ENVIANDO')").get(lead.id)) { resumo.pulados.push(`@${lead.username}: já tem envio na fila`); continue; }
    const msgs = db.prepare('SELECT m.minha, m.texto, m.enviada_em FROM mensagens m JOIN conversas c ON c.id=m.conversa_id WHERE c.lead_id=? ORDER BY m.enviada_em').all(lead.id);
    const ultimaDoLead = [...msgs].reverse().find((m) => !m.minha);
    // Conversa viva (escreveu nas últimas 48 h): quem cuida é a réplica, não o acompanhamento
    if (ultimaDoLead && Date.now() - Date.parse(ultimaDoLead.enviada_em) < 48 * 3600000) { resumo.pulados.push(`@${lead.username}: conversa viva, fica com a réplica`); continue; }
    const feitos = new Map(db.prepare("SELECT substr(motivo, 7, 2) toque, MAX(criado_em) em FROM envios WHERE lead_id=? AND tipo='trial' AND motivo LIKE 'Trial T%' GROUP BY substr(motivo, 7, 2)").all(lead.id).map((r) => [r.toque, r.em]));
    const toque = trials.toqueDevido(t, { conversaAberta: Boolean(ultimaDoLead), feitos });
    if (!toque) continue;
    resumo.candidatos++;
    const ctx = trials.contexto(t);
    const historico = msgs.map((m) => ({ lado: m.minha ? 'nos' : 'lead', texto: m.texto }));
    let r = null;
    try { r = await gerarMensagemTrial(lead, ctx, toque, historico); }
    catch (e) { registrar('aviso', 'trial', `@${lead.username}: IA falhou no toque ${toque} (${e.message}); nada criado.`); continue; }
    if (!r) { resumo.pulados.push(`@${lead.username}: sem texto aproveitável no toque ${toque}`); continue; }
    if (simular) { resumo.textos.push({ username: lead.username, toque, ...ctx, texto: r.texto, supervisao: r.supervisao }); continue; }
    const status = !r.revisar && Number(cfg.trial_auto) === 1 && cfg.modo === 'autonomo' ? 'APROVADO' : 'PENDENTE';
    const motivo = `Trial ${toque} · dia ${ctx.dia} do teste · ${ctx.etapa_texto}${r.revisar ? ` · ${r.supervisao}, revisar` : ''}`;
    db.prepare('INSERT INTO envios(lead_id, username, tipo, texto, motivo, status, gerado_por, prioridade, criado_em) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(lead.id, lead.username, 'trial', r.texto, motivo, status, r.gerado_por, 8, agora());
    leads.atualizarLead(lead.id, { proximo_passo: status === 'APROVADO' ? `Agente vai mandar o acompanhamento ${toque} do teste` : `Aprovar o acompanhamento ${toque} do teste na tela Agente` });
    registrar('info', 'trial', `@${lead.username}: acompanhamento ${toque} ${status} (${motivo})`);
    resumo.criados++; vagas--;
  }
  return resumo;
}

// ---------------------------------------------------------------
// Ciclo 2 - enviar
// ---------------------------------------------------------------
function registrarMensagemWeb(username, leadId, texto, minha) {
  const id = `web:${username}`;
  const ts = agora();
  const existe = db.prepare('SELECT id FROM conversas WHERE id=?').get(id);
  if (!existe) {
    db.prepare('INSERT INTO conversas(id, participante_id, participante_username, lead_id, ultima_mensagem, ultima_de, ultima_em, nao_lidas, atualizado_em, criado_em) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(id, null, username, leadId, texto, minha ? 'nos' : 'lead', ts, minha ? 0 : 1, ts, ts);
  } else {
    db.prepare('UPDATE conversas SET ultima_mensagem=?, ultima_de=?, ultima_em=?, nao_lidas=?, lead_id=COALESCE(lead_id, ?), atualizado_em=? WHERE id=?')
      .run(texto, minha ? 'nos' : 'lead', ts, minha ? 0 : 1, leadId, ts, id);
  }
  const ja = db.prepare('SELECT id FROM mensagens WHERE conversa_id=? AND texto=? AND minha=?').get(id, texto, minha ? 1 : 0);
  if (ja) return false;
  db.prepare('INSERT INTO mensagens(id, conversa_id, de_id, de_username, minha, texto, anexos, enviada_em, origem, criado_em) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(`${id}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`, id, null, minha ? null : username, minha ? 1 : 0, texto, null, ts, 'radar', ts);
  return true;
}

// ---------------------------------------------------------------
// GARANTIAS CONTRA DUPLICIDADE (regra do Isaac, 15/09/2026: "não errar isso novamente")
// 1. Reivindicação atômica: só quem muda APROVADO -> ENVIANDO envia (dois processos nunca pegam o mesmo).
// 2. Um lead recebe UMA abordagem: se já existe abordagem ENVIADO/ENVIANDO para o username, cancela.
// 3. Idempotência na conversa: antes de digitar, lê a thread; se o texto já está lá, marca ENVIADO sem enviar.
// 4. Erro DEPOIS do clique em Enviar (sem confirmação/timeout) NUNCA gera reenvio automático:
//    reconfere a conversa; achou -> ENVIADO; não achou -> ERRO para revisão humana.
// ---------------------------------------------------------------
const normTexto = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
const ERROS_SEGUROS = /deslogado|sem login|campo de mensagem não apareceu|a conversa aberta não é|texto divergente|botão Enviar não encontrado|Username vazio|Texto vazio|não é de @|extensão não está conectada/i;

function textoJaNaConversa(mensagens, texto) {
  const alvo = normTexto(texto).slice(0, 60);
  if (alvo.length < 20) return false;
  return (mensagens || []).some((m) => m.lado === 'nos' && normTexto(m.texto).includes(alvo));
}

// Terceira conferência (20/09/2026): mensagem com link de Reel vira CARTÃO de vídeo na conversa, sem balão de texto,
// e a leitura da conversa não acha o texto (19 follow-ups entregues foram marcados como ERRO). Na caixa de entrada,
// porém, ela aparece inteira como "Você: <texto>". Só vale como confirmação se a prévia for NOSSA e bater com o início do texto.
async function textoNaCaixaDeEntrada(texto) {
  const alvo = normTexto(texto).slice(0, 60);
  if (alvo.length < 20) return null;
  try {
    const itens = await navegador.lerInbox();
    return (itens || []).find((i) => i.nossa && normTexto(i.previa).includes(alvo)) || null;
  } catch { return null; }
}

async function enviarUm(envio, { forcar = false } = {}) {
  const cfg = obterCfg();
  const voltar = (status, erro) => db.prepare('UPDATE envios SET status=?, erro=? WHERE id=?').run(status, erro ? String(erro).slice(0, 300) : null, envio.id);
  // (2) uma abordagem por lead, para sempre — checado ANTES de reivindicar
  if (envio.tipo === 'abordagem') {
    const dup = db.prepare("SELECT id, enviado_em FROM envios WHERE lower(username)=lower(?) AND tipo='abordagem' AND status IN ('ENVIADO','ENVIANDO') AND id<>?").get(envio.username, envio.id);
    const hist = envio.lead_id ? db.prepare("SELECT 1 FROM lead_historico WHERE lead_id=? AND tipo='contato' AND texto LIKE 'DM enviada%' LIMIT 1").get(envio.lead_id) : null;
    if (dup || hist) {
      voltar('CANCELADO', `duplicado: @${envio.username} já recebeu abordagem${dup ? ` (#${dup.id} em ${dup.enviado_em})` : ' (histórico do lead)'}`);
      registrar('aviso', 'enviar', `#${envio.id} @${envio.username} CANCELADO: já recebeu abordagem antes — não reenviar.`);
      return { ok: false, motivo: 'duplicado' };
    }
  }
  // Retomada também é uma por lead, para sempre
  if (envio.tipo === 'retomada') {
    const dup = db.prepare("SELECT id, enviado_em FROM envios WHERE lower(username)=lower(?) AND tipo='retomada' AND status IN ('ENVIADO','ENVIANDO') AND id<>?").get(envio.username, envio.id);
    if (dup) {
      voltar('CANCELADO', `duplicado: @${envio.username} já recebeu retomada (#${dup.id} em ${dup.enviado_em})`);
      registrar('aviso', 'enviar', `#${envio.id} @${envio.username} CANCELADO: já recebeu retomada antes — não reenviar.`);
      return { ok: false, motivo: 'duplicado' };
    }
  }
  // (1) reivindicação atômica (o índice único do banco também barra abordagem repetida aqui)
  const permitidos = forcar ? ['APROVADO', 'PENDENTE', 'ERRO'] : ['APROVADO'];
  let claim;
  try { claim = db.prepare(`UPDATE envios SET status='ENVIANDO' WHERE id=? AND status IN (${permitidos.map(() => '?').join(',')})`).run(envio.id, ...permitidos); }
  catch (e) {
    if (/UNIQUE constraint/i.test(e.message)) { voltar('CANCELADO', `duplicado (índice do banco): @${envio.username} já tem abordagem enviada`); registrar('aviso', 'enviar', `#${envio.id} @${envio.username} CANCELADO pelo índice único — não reenviar.`); return { ok: false, motivo: 'duplicado' }; }
    throw e;
  }
  if (!claim.changes) { registrar('aviso', 'enviar', `#${envio.id} @${envio.username}: outro processo já pegou este envio (status atual não é ${permitidos.join('/')}); nada enviado.`); return { ok: false, motivo: 'já reivindicado' }; }
  ultimaTentativaEnvioMs = Date.now();
  // 03/11/2026: um erro aqui (fora do try de baixo) deixava o envio em ENVIANDO para sempre. Foram 16 presos na pane da
  // aba de 02–03/11, todos sem nada enviado, porque a conversa nem tinha sido aberta. Nada saiu → volta para a fila.
  let conta;
  try { conta = await garantirNavegador('enviar'); } catch (e) {
    voltar(envio.status === 'ENVIANDO' ? 'APROVADO' : envio.status, `navegador antes de abrir a conversa: ${e.message}`);
    throw e;
  }
  if (!conta) { voltar(envio.status === 'ENVIANDO' ? 'APROVADO' : envio.status, 'Chrome do agente sem login'); throw new Error('Chrome do agente sem login'); }
  const textoEnvio = String(envio.texto).replace(/\s*\n+\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
  try {
    // (3) idempotência: a mensagem já está na conversa?
    let jaEstava = false;
    let conversaLida = null; // mensagens já existentes na conversa (null = não consegui ler)
    let erroLeitura = null;
    try {
      const th = await navegador.lerThread(envio.username);
      conversaLida = (th && th.mensagens) || [];
      erroLeitura = th && th.erro ? th.erro : null;
      if (th && textoJaNaConversa(th.mensagens, textoEnvio)) { jaEstava = true; registrar('aviso', 'enviar', `#${envio.id} @${envio.username}: texto JÁ estava na conversa — marcado como enviado sem reenviar (${th.thread}).`); envio.__thread = th.thread; }
    } catch (e) { registrar('aviso', 'enviar', `#${envio.id}: não consegui pré-conferir a conversa (${e.message}); sigo com cautela.`); }
    if (!jaEstava && await textoNaCaixaDeEntrada(textoEnvio)) { jaEstava = true; registrar('aviso', 'enviar', `#${envio.id} @${envio.username}: texto JÁ aparece como nossa última mensagem na caixa de entrada — marcado como enviado sem reenviar.`); }
    // (3b) PRIMEIRO CONTATO SÓ EM CONVERSA VIRGEM (ordem do Isaac, 20/09/2026: nunca repetir primeiro contato).
    // O banco pode não saber de um contato anterior (DM feita à mão, banco reconstruído em 15/09, texto diferente): quem manda é a conversa.
    // Abordagem só sai se eu LI a conversa e ela está vazia. Não li → não envio. Já tem mensagem nossa ou do lead → cancelo para sempre.
    if (envio.tipo === 'abordagem' && !jaEstava) {
      if (conversaLida === null) {
        const tent = (envio.tentativas || 0) + 1;
        db.prepare('UPDATE envios SET status=?, erro=?, tentativas=? WHERE id=?').run(tent >= 3 ? 'ERRO' : 'APROVADO', 'não consegui ler a conversa antes do primeiro contato; nada foi enviado', tent, envio.id);
        registrar('aviso', 'enviar', `#${envio.id} @${envio.username}: não consegui ler a conversa antes do primeiro contato — NÃO enviei (tentativa ${tent}/3).`);
        return { ok: false, motivo: 'pré-conferência indisponível' };
      }
      const nossas = conversaLida.filter((m) => m.lado === 'nos').length;
      const doLead = conversaLida.filter((m) => m.lado === 'lead').length;
      if (nossas || doLead) {
        voltar('CANCELADO', `conversa não estava vazia (${nossas} mensagem(ns) nossa(s), ${doLead} do lead): primeiro contato já tinha acontecido`);
        registrar('aviso', 'enviar', `#${envio.id} @${envio.username}: a conversa JÁ tinha ${nossas} mensagem(ns) nossa(s) e ${doLead} do lead — abordagem CANCELADA, nada enviado.`);
        if (envio.lead_id) {
          const l = leads.obterLead(envio.lead_id);
          const campos = { nota: `Abordagem #${envio.id} cancelada: a conversa no Direct já tinha mensagens (${nossas} nossas, ${doLead} do lead). Primeiro contato não se repete.` };
          if (l && l.status === 'NOVO') campos.status = doLead ? 'RESPONDEU' : 'CONTATADO';
          leads.atualizarLead(envio.lead_id, campos);
        }
        return { ok: false, motivo: 'conversa não estava vazia' };
      }
    }
    // (3c) Retomada só sai se eu LI a conversa e a última mensagem é nossa. Lead escreveu depois → é réplica, não retomada.
    if (envio.tipo === 'retomada' && !jaEstava) {
      if (conversaLida === null || erroLeitura || !conversaLida.length) {
        const tent = (envio.tentativas || 0) + 1;
        db.prepare('UPDATE envios SET status=?, erro=?, tentativas=? WHERE id=?').run(tent >= 3 ? 'ERRO' : 'APROVADO', `não consegui ler a conversa antes da retomada${erroLeitura ? ` (${erroLeitura})` : ''}; nada foi enviado`, tent, envio.id);
        registrar('aviso', 'enviar', `#${envio.id} @${envio.username}: não consegui ler a conversa antes da retomada — NÃO enviei (tentativa ${tent}/3).`);
        return { ok: false, motivo: 'pré-conferência indisponível' };
      }
      if (conversaLida[conversaLida.length - 1].lado === 'lead') {
        voltar('CANCELADO', 'o lead escreveu depois da nossa última mensagem: cabe réplica, não retomada');
        registrar('aviso', 'enviar', `#${envio.id} @${envio.username}: o lead escreveu depois da nossa última mensagem — retomada CANCELADA (o monitoramento cuida da réplica).`);
        return { ok: false, motivo: 'lead escreveu depois' };
      }
    }
    // (3d) Réplica só sai se a última mensagem da conversa é do lead (16/10/2026, ao regerar réplicas de até 7 dias):
    // se a última já é nossa, alguém respondeu nesse meio-tempo (o Isaac à mão, por exemplo) e a réplica sobra.
    if (envio.tipo === 'resposta' && !jaEstava && conversaLida && conversaLida.length && !erroLeitura
      && conversaLida[conversaLida.length - 1].lado === 'nos') {
      voltar('CANCELADO', 'a última mensagem da conversa já é nossa: alguém respondeu antes desta réplica');
      registrar('aviso', 'enviar', `#${envio.id} @${envio.username}: a conversa já termina com mensagem nossa — réplica CANCELADA, nada enviado.`);
      return { ok: false, motivo: 'já respondido' };
    }
    // (3e) Acompanhamento de teste (16/10/2026): só sai se eu LI a conversa. A pessoa escreveu por último → é réplica.
    // Só mensagens nossas e nenhuma dela → o Instagram não entrega a 2ª mensagem de um pedido não aceito: cancela.
    if (envio.tipo === 'trial' && !jaEstava) {
      if (conversaLida === null) {
        const tent = (envio.tentativas || 0) + 1;
        db.prepare('UPDATE envios SET status=?, erro=?, tentativas=? WHERE id=?').run(tent >= 3 ? 'ERRO' : 'APROVADO', 'não consegui ler a conversa antes do acompanhamento; nada foi enviado', tent, envio.id);
        registrar('aviso', 'enviar', `#${envio.id} @${envio.username}: não consegui ler a conversa antes do acompanhamento do teste — NÃO enviei (tentativa ${tent}/3).`);
        return { ok: false, motivo: 'pré-conferência indisponível' };
      }
      const doLead = conversaLida.filter((m) => m.lado === 'lead').length;
      if (conversaLida.length && conversaLida[conversaLida.length - 1].lado === 'lead') {
        voltar('CANCELADO', 'a pessoa escreveu depois da nossa última mensagem: cabe réplica, não acompanhamento');
        registrar('aviso', 'enviar', `#${envio.id} @${envio.username}: a pessoa escreveu por último — acompanhamento CANCELADO (o monitoramento cuida da réplica).`);
        return { ok: false, motivo: 'pessoa escreveu depois' };
      }
      if (conversaLida.length && !doLead) {
        voltar('CANCELADO', 'conversa só com mensagens nossas, sem resposta: o Instagram não entrega a segunda mensagem de um pedido não aceito');
        registrar('aviso', 'enviar', `#${envio.id} @${envio.username}: conversa só com mensagens nossas — acompanhamento CANCELADO (pedido de mensagem não aceito).`);
        return { ok: false, motivo: 'pedido não aceito' };
      }
    }
    let r;
    if (jaEstava) r = { ok: true, thread: envio.__thread };
    else {
      try { r = await navegador.enviarDM(envio.username, textoEnvio); }
      catch (e) {
        if (ERROS_SEGUROS.test(e.message)) throw e; // nada foi digitado/enviado: pode tentar depois
        // (4) erro depois do clique: NUNCA reenviar; reconfere a conversa
        let achou = null;
        try { const th = await navegador.lerThread(envio.username); achou = th && textoJaNaConversa(th.mensagens, textoEnvio) ? th : null; } catch { achou = null; }
        if (achou) { registrar('aviso', 'enviar', `#${envio.id} @${envio.username}: envio sem confirmação visual, mas a mensagem ESTÁ na conversa — marcado ENVIADO.`); r = { ok: true, thread: achou.thread }; }
        else if (await textoNaCaixaDeEntrada(textoEnvio)) { registrar('info', 'enviar', `#${envio.id} @${envio.username}: mensagem com link virou cartão na conversa; confirmada pela caixa de entrada ("Você: …") — marcado ENVIADO.`); r = { ok: true, thread: envio.__thread || null }; }
        else {
          db.prepare("UPDATE envios SET status='ERRO', erro=?, tentativas=tentativas+1 WHERE id=?").run(`INCERTO (não reenviar automaticamente): ${e.message}`.slice(0, 300), envio.id);
          registrar('erro', 'enviar', `#${envio.id} @${envio.username}: erro após o clique (${e.message}) e não achei o texto na conversa — ERRO para revisão humana, sem reenvio.`);
          throw e;
        }
      }
    }
    db.prepare("UPDATE envios SET status='ENVIADO', thread=?, erro=NULL, enviado_em=?, tentativas=tentativas+1 WHERE id=?").run(r.thread, agora(), envio.id);
    if (envio.lead_id) {
      const lead = leads.obterLead(envio.lead_id);
      const rotulo = { resposta: 'Resposta', followup: 'Follow-up com Reel', abordagem: 'DM', retomada: 'Retomada', trial: 'Acompanhamento do teste' }[envio.tipo] || 'Mensagem';
      const nota = `${rotulo} enviada pelo agente (Chrome, conta @${conta})${forcar ? ' a pedido do Isaac' : ''}: ${envio.texto.length} caracteres. Thread ${r.thread}`;
      const campos = { contato: nota };
      if (envio.tipo === 'abordagem' && lead && ['NOVO'].includes(lead.status)) campos.status = 'CONTATADO';
      campos.proximo_passo = envio.tipo === 'abordagem' ? 'Aguardar resposta (agente monitora o Direct)'
        : envio.tipo === 'followup' ? 'Follow-up enviado; sem resposta em 7 dias → descartar'
          : envio.tipo === 'retomada' ? 'Retomada enviada (única); aguardar retorno do lead' : 'Aguardar retorno do lead';
      leads.atualizarLead(envio.lead_id, campos);
    }
    registrarMensagemWeb(envio.username, envio.lead_id, envio.texto, true);
    registrar('info', 'enviar', `${envio.tipo} #${envio.id} enviada para @${envio.username} (${r.thread})`);
    return { ok: true, thread: r.thread };
  } catch (e) {
    const atual = db.prepare('SELECT status, tentativas FROM envios WHERE id=?').get(envio.id) || {};
    if (atual.status === 'ENVIANDO') {
      // erro "seguro" (nada saiu): devolve para a fila até 3 tentativas
      const tentativas = (atual.tentativas || 0) + 1;
      const status = tentativas >= 3 ? 'ERRO' : (forcar && envio.status !== 'APROVADO' ? envio.status : 'APROVADO');
      db.prepare('UPDATE envios SET status=?, erro=?, tentativas=? WHERE id=?').run(status, e.message.slice(0, 300), tentativas, envio.id);
      registrar('erro', 'enviar', `${envio.tipo} #${envio.id} para @${envio.username} falhou antes de enviar (${tentativas}/3): ${e.message}`);
    }
    if (/deslogado|sem login/i.test(e.message)) contaCache = { username: null, em: 0 };
    throw e;
  } finally {
    void cfg;
  }
}

// Ao subir o servidor: envios presos em ENVIANDO (processo morreu no meio) viram ERRO para revisão — nunca reenvio automático
function sanearEnviosPresos() {
  const r = db.prepare("UPDATE envios SET status='ERRO', erro='INTERROMPIDO no meio do envio (servidor reiniciou): conferir a conversa antes de reenviar' WHERE status='ENVIANDO'").run();
  if (r.changes) registrar('aviso', 'enviar', `${r.changes} envio(s) estavam ENVIANDO quando o servidor subiu → ERRO para revisão (sem reenvio).`);
}

// Próximo envio aprovado. Réplicas e follow-ups saem direto; a ABORDAGEM espera o lead estar aquecido (seguido ou com post curtido
// há aquecer_horas), salvo as criadas antes de a regra entrar no ar ou as que já esperaram aquecer_espera_max_h.
function proximoEnvioAprovado(cfg) {
  // 11/10/2026: depois das réplicas, o que espera há 72 h+ (nada apodrece na fila), então a prioridade medida (prioridadeLead;
  // follow-up e envios antigos sem nota valem 3, o meio da escala 0–6) e por fim a ordem de chegada.
  const limite72h = new Date(Date.now() - 72 * 3600000).toISOString().replace(/'/g, '');
  const ordem = `ORDER BY CASE e.tipo WHEN 'resposta' THEN 0 ELSE 1 END, CASE WHEN e.criado_em < '${limite72h}' THEN 0 ELSE 1 END, COALESCE(e.prioridade, 3) DESC, e.criado_em LIMIT 1`;
  // Retomada aprovada fora de qui/sáb de manhã espera a próxima janela dela (fica na fila, não sai)
  const retomadaOk = retomadaLiberada(cfg) ? 1 : 0;
  // Follow-up pausado (followup 0): os já aprovados ficam na fila, sem sair, até religar
  const frioOk = dentroDaJanela(cfg.janela_frio) ? 1 : 0;
  const followupOk = Number(cfg.followup) !== 0 ? 1 : 0;
  if (Number(cfg.aquecer) !== 1) return db.prepare(`SELECT e.* FROM envios e WHERE e.status='APROVADO' AND (e.tipo <> 'retomada' OR ?) AND (e.tipo <> 'followup' OR ?) AND (e.tipo = 'resposta' OR ?) ${ordem}`).get(retomadaOk, followupOk, frioOk);
  let desde = obterConfig('agente_aquecer_desde');
  if (!desde) { desde = agora(); definirConfig('agente_aquecer_desde', desde); }
  const aquecido = new Date(Date.now() - Number(cfg.aquecer_horas || 18) * 3600000).toISOString();
  const esperaMax = new Date(Date.now() - Number(cfg.aquecer_espera_max_h || 48) * 3600000).toISOString();
  return db.prepare(`SELECT e.* FROM envios e LEFT JOIN leads l ON l.id = e.lead_id
    WHERE e.status='APROVADO' AND (e.tipo <> 'retomada' OR ?) AND (e.tipo <> 'followup' OR ?) AND (e.tipo = 'resposta' OR ?) AND (
      e.tipo <> 'abordagem' OR e.criado_em < ? OR e.criado_em < ?
      OR (l.seguido_em IS NOT NULL AND l.seguido_em <= ?)
      OR EXISTS (SELECT 1 FROM engajamentos g WHERE g.username = l.username AND g.status = 'OK' AND g.criado_em <= ?)
    ) ${ordem}`).get(retomadaOk, followupOk, frioOk, desde, esperaMax, aquecido, aquecido);
}

async function enviarPendentes() {
  if (ocupado) return { pulado: `ocupado em ${ocupado}` };
  if (emPausaReinicio()) return { pulado: 'pausa para reiniciar o servidor' };
  const cfg = obterCfg();
  if (cfg.modo === 'desligado') return { pulado: 'agente desligado' };
  if (!dentroDaJanela(cfg.janela)) return { pulado: `fora da janela ${cfg.janela}` };
  const hoje = enviadosFrioHoje();
  const proximo = proximoEnvioAprovado(cfg);
  if (!proximo) { const n = db.prepare("SELECT COUNT(*) n FROM envios WHERE status='APROVADO'").get().n; return { pulado: n ? `${n} envio(s) esperando (fora da janela a frio ${cfg.janela_frio}, abordagem aquecendo ou retomada fora de qui/sáb de manhã)` : 'fila vazia' }; }
  // Teto diário só para alcance a frio. Em 26/09/2026 duas réplicas ficaram 2 h e 7 h paradas porque o
  // teto de 15 tinha sido gasto em abordagens e follow-ups — lead que responde não pode esperar o dia virar.
  if (proximo.tipo === 'resposta') {
    const jaRespondidas = respostasHojeEnviadas();
    if (jaRespondidas >= cfg.resposta_max_dia) return { pulado: `teto de respostas atingido (${jaRespondidas}/${cfg.resposta_max_dia})` };
  } else if (hoje >= tetoFrio(cfg)) {
    return { pulado: `limite diário atingido (${hoje}/${tetoFrio(cfg)}, teto ${cfg.max_dia} × peso do dia)` };
  }
  const ultimo = ultimoEnvio();
  // Réplica espera bem menos que abordagem: a conversa está acontecendo agora.
  const intervalo = proximo.tipo === 'resposta' ? Math.min(3, cfg.intervalo_min) : cfg.intervalo_min;
  const fator = 0.7 + Math.random() * 0.8; // 0,7x a 1,5x do intervalo, para não parecer relógio
  const ultimoMs = Math.max(ultimo ? Date.parse(ultimo) : 0, ultimaTentativaEnvioMs);
  if (ultimoMs && Date.now() - ultimoMs < intervalo * 60000 * fator) return { pulado: 'aguardando intervalo entre envios' };
  ocupado = 'enviar';
  try { await enviarUm(proximo); return { enviado: proximo.id, username: proximo.username }; }
  catch (e) {
    if (sinalDeBloqueio(e.message)) bloqueioNaEscada('DM', e.message);
    return { erro: e.message, envio: proximo.id };
  }
  finally { ocupado = null; }
}

// Envia TODOS os aprovados agora (ação explícita do Isaac): ignora janela e intervalo mínimo,
// mas mantém o teto diário e uma pausa aleatória de 30–75 s entre envios para não parecer robô.
let loteEmAndamento = null;
async function enviarTodos() {
  if (loteEmAndamento) return loteEmAndamento;
  loteEmAndamento = { iniciado_em: agora(), enviados: 0, erros: 0, parado: null, ativo: true };
  const cfg = obterCfg();
  (async () => {
    try {
      while (true) {
        const proximo = db.prepare("SELECT * FROM envios WHERE status='APROVADO' AND (tipo <> 'retomada' OR ?) ORDER BY CASE tipo WHEN 'resposta' THEN 0 WHEN 'followup' THEN 1 ELSE 2 END, criado_em LIMIT 1").get(retomadaLiberada(cfg) ? 1 : 0);
        if (!proximo) { loteEmAndamento.parado = 'fila vazia'; break; }
        if (proximo.tipo !== 'resposta' && enviadosFrioHoje() >= tetoFrio(cfg)) { loteEmAndamento.parado = `teto diário (${tetoFrio(cfg)}) atingido`; break; }
        while (ocupado) await new Promise((r) => setTimeout(r, 2000));
        if (emPausaReinicio()) { loteEmAndamento.parado = 'pausa para reiniciar o servidor'; break; }
        ocupado = 'enviar';
        try { await enviarUm(proximo, { forcar: true }); loteEmAndamento.enviados++; }
        catch { loteEmAndamento.erros++; if (loteEmAndamento.erros >= 3) { loteEmAndamento.parado = '3 erros seguidos'; ocupado = null; break; } }
        finally { ocupado = null; }
        await new Promise((r) => setTimeout(r, 30000 + Math.random() * 45000));
      }
    } finally {
      loteEmAndamento.ativo = false;
      registrar('info', 'enviar', `Lote "enviar todos" concluído: ${loteEmAndamento.enviados} enviado(s), ${loteEmAndamento.erros} erro(s)${loteEmAndamento.parado ? ` — ${loteEmAndamento.parado}` : ''}`);
      const fim = loteEmAndamento; setTimeout(() => { if (loteEmAndamento === fim) loteEmAndamento = null; }, 10 * 60000);
    }
  })();
  registrar('info', 'enviar', 'Lote "enviar todos" iniciado a pedido do Isaac');
  return loteEmAndamento;
}
function aprovarTodos() {
  const r = db.prepare("UPDATE envios SET status='APROVADO', erro=NULL WHERE status='PENDENTE'").run();
  registrar('info', 'agendador', `Isaac aprovou todos os pendentes (${r.changes})`);
  return { aprovados: Number(r.changes) };
}
function estadoLote() { return loteEmAndamento; }

// ---------------------------------------------------------------
// Ciclo 2b - seguir os leads contatados (aquecimento: a DM sai de "Solicitações" e a conta parece real)
// Um por vez, teto diário, nunca repete (seguido_em), confere o botão antes e depois.
// ---------------------------------------------------------------
function seguidosHoje() {
  const inicioUtc = new Date(`${hojeLocal()}T00:00:00`).toISOString();
  return db.prepare('SELECT COUNT(*) n FROM leads WHERE seguido_em >= ?').get(inicioUtc).n;
}
async function seguirUm(leadId) {
  const lead = leads.obterLead(leadId);
  if (!lead) throw new Error('Lead não encontrado');
  if (lead.seguido_em) return { ok: true, ja: true };
  const conta = await garantirNavegador('seguir');
  if (!conta) throw new Error('Chrome do agente sem login');
  try {
    const r = await navegador.seguir(lead.username);
    db.prepare('UPDATE leads SET seguido_em=?, seguir_erro=NULL, atualizado_em=? WHERE id=?').run(agora(), agora(), lead.id);
    registrarHistoricoSeguir(lead.id, r.ja_seguia ? `Já seguíamos @${lead.username} (${r.estado})` : `Passamos a seguir @${lead.username} (${r.estado}) pelo agente`);
    registrar('info', 'seguir', `@${lead.username}: ${r.ja_seguia ? 'já seguia' : 'seguido'} (${r.estado})`);
    return r;
  } catch (e) {
    db.prepare('UPDATE leads SET seguir_erro=?, atualizado_em=? WHERE id=?').run(String(e.message).slice(0, 200), agora(), lead.id);
    registrar('erro', 'seguir', `@${lead.username}: ${e.message}`);
    // Para tudo só com sinal real do Instagram (aviso de restrição ou verificação). "O botão não mudou" pode ser só lentidão da página.
    if (/verificação|recaptcha|challenge|Tente novamente mais tarde|Try Again Later|restringimos/i.test(e.message)) { definirConfig('agente_seguir', 0); bloqueioNaEscada('seguir', e.message); }
    throw e;
  }
}
function registrarHistoricoSeguir(leadId, texto) {
  db.prepare('INSERT INTO lead_historico(lead_id, tipo, texto, criado_em) VALUES(?,?,?,?)').run(leadId, 'nota', texto, agora());
}
// Próximo lead a seguir: contatados/responderam, ainda não seguidos, sem erro recente
async function seguirContatados({ limite = 1 } = {}) {
  const cfg = obterCfg();
  const resumo = { seguidos: 0, pulado: null };
  if (Number(cfg.seguir) !== 1) { resumo.pulado = 'seguir desligado'; return resumo; }
  if (!dentroDaJanela(cfg.janela)) { resumo.pulado = 'fora da janela'; return resumo; }
  const hoje = seguidosHoje();
  if (hoje >= cfg.seguir_max_dia) { resumo.pulado = `teto diário (${hoje}/${cfg.seguir_max_dia})`; return resumo; }
  // Prioridade: 1) quem comentou nos nossos posts; 2) leads que responderam ou receberam DM
  const candidatos = db.prepare(`SELECT id, username FROM leads l WHERE seguido_em IS NULL AND status <> 'DESCARTADO'
      AND lower(username) NOT IN ('willprintflow','iwi3dprint')
      AND (seguir_erro IS NULL OR atualizado_em < datetime('now','-1 day'))
      AND (status IN ('CONTATADO','RESPONDEU','TRIAL') OR EXISTS (SELECT 1 FROM interacoes i WHERE lower(i.username) = lower(l.username) AND i.tipo = 'comentario')
        OR EXISTS (SELECT 1 FROM envios e WHERE e.lead_id = l.id AND e.tipo = 'abordagem' AND e.status IN ('APROVADO','PENDENTE')))
    ORDER BY CASE WHEN EXISTS (SELECT 1 FROM interacoes i WHERE lower(i.username) = lower(l.username) AND i.tipo = 'comentario') THEN 0
      WHEN EXISTS (SELECT 1 FROM envios e WHERE e.lead_id = l.id AND e.tipo = 'abordagem' AND e.status IN ('APROVADO','PENDENTE')) THEN 1 ELSE 2 END, ultimo_contato DESC
    LIMIT ?`).all(Math.min(limite, cfg.seguir_max_dia - hoje));
  for (const c of candidatos) {
    if (ocupado) break;
    ocupado = 'seguir'; passo = `seguindo @${c.username}`;
    try { await seguirUm(c.id); resumo.seguidos++; } catch { /* já registrado */ } finally { ocupado = null; passo = null; }
    await new Promise((r) => setTimeout(r, 4000 + Math.random() * 6000));
  }
  definirConfig('agente_ultimo_seguir', agora());
  return resumo;
}

// ---------------------------------------------------------------
// Ciclo 3 - monitorar respostas
// ---------------------------------------------------------------
// Mensagem de boas-vindas automática (bot de Direct): saudação genérica + convite para site/catálogo, sem se dirigir a nós
function pareceAutomatica(texto) {
  const t = leads.normalizar(texto);
  const generica = /bem-?vind|seja bem|obrigad[oa] por entrar em contato|agradecemos (o|a|sua|seu) (contato|mensagem)|em breve (um|nossa) (atendente|equipe)|horario de atendimento/.test(t);
  const convite = /confira|acesse|nosso site|www\.|https?:\/\/|catalogo|faca seu pedido|link na bio/.test(t);
  // Ausência / confirmação de recebimento (respostas automáticas do Instagram Business)
  const ausencia = /estamos (ausentes|fora|indisponiveis)|nao podemos responder (no momento|agora)|retorn(aremos|amos|arei) (a|sua)? ?(mensagem|contato)?.{0,20}(assim que|em breve|o mais breve)|responderemos (assim que|em breve|o mais breve)|confirmacao de que recebemos|recebemos sua mensagem|mensagem automatica|resposta automatica|fora do horario/.test(t);
  return ausencia || (generica && convite) || (generica && t.length > 120);
}
// `exato`: só nome igual ou username igual, nunca por prefixo (para quando o texto pode ser uma mensagem, não um nome)
function leadPorNomeExibido(nome, { exato = false } = {}) {
  const n = leads.normalizar(nome);
  if (!n) return null;
  const todos = db.prepare("SELECT id, username, nome, status FROM leads WHERE status <> 'DESCARTADO'").all();
  const porPrefixo = !exato && n.length <= 40;
  return todos.find((l) => leads.normalizar(l.nome) === n)
    || (porPrefixo && todos.find((l) => l.nome && (n.startsWith(leads.normalizar(l.nome)) || leads.normalizar(l.nome).startsWith(n))))
    || todos.find((l) => n.replace(/[^a-z0-9]/g, '') === l.username.replace(/[^a-z0-9]/g, ''))
    || null;
}
// Leitura da caixa de entrada (16/10/2026): o nome às vezes vem trocado com a prévia ("Feliz dia dos professores ♥️" no
// lugar de "Planeta 3D"), ou vem o rótulo "Online"; e mensagem sem texto (áudio, vídeo, figurinha, post) tem prévia vazia.
// Esses itens eram ignorados em silêncio: de 09 a 15/10, ~25 respostas ficaram sem réplica (registradas à mão depois).
const ROTULO_STATUS = /^(online|ativo\(a\)? agora|ativa? agora|active now|ativ[oa] h[aá] .+|active \d+\s*\w+ ago|visto .+)$/i;
function leadDoItem(item) {
  const nome = String(item.nome || '').trim();
  const previa = String(item.previa || '').trim();
  if (nome && !ROTULO_STATUS.test(nome)) { const l = leadPorNomeExibido(nome); if (l) return l; }
  // campos trocados: a prévia curta pode ser o nome; aqui só casamento exato
  if (previa && previa.length <= 60) { const l = leadPorNomeExibido(previa, { exato: true }); if (l) return l; }
  return null;
}

// `extras`: leads a conferir além da caixa de entrada (varredura de respostas perdidas), com `__atrasada` para a réplica
// começar pedindo desculpa pela demora.
async function monitorar({ extras = [] } = {}) {
  if (ocupado) throw new Error(`Agente ocupado em "${ocupado}"`);
  ocupado = 'monitorar';
  const resumo = { conversas: 0, respostas_novas: 0, replicas: 0, ignoradas: [], avisos_sem_texto: 0 };
  try {
    const cfg = obterCfg();
    const conta = await garantirNavegador('monitorar');
    if (!conta) return resumo;
    const brutos = await navegador.lerInbox();
    // "Unread"/"Não lida" às vezes vem como linha solta DEPOIS do horário: pertence ao item anterior
    const itens = [];
    for (const i of brutos) {
      if (/^(Unread|Não lida)$/i.test(i.nome || '') && !i.previa) { if (itens.length) itens[itens.length - 1].naoLida = true; continue; }
      itens.push(i);
    }
    // Prévia vazia também entra (áudio, vídeo, post): quem decide é a conversa lida
    const candidatos = itens.filter((i) => !i.nossa || i.naoLida).map((i) => ({ ...i, __lead: leadDoItem(i) }));
    for (const i of candidatos) if (!i.__lead) resumo.ignoradas.push(i.nome || i.previa || '(sem nome)');
    const vistos = new Set();
    const fila = [...candidatos.filter((i) => i.__lead), ...extras.map((l) => ({ __lead: l, naoLida: false, extra: true }))]
      .filter((i) => (vistos.has(i.__lead.id) ? false : (vistos.add(i.__lead.id), true)));
    if (resumo.ignoradas.length) registrar('info', 'monitorar', `Caixa de entrada: ${resumo.ignoradas.length} conversa(s) sem lead reconhecido (${resumo.ignoradas.slice(0, 5).map((x) => String(x).slice(0, 30)).join(' · ')})`);
    for (const item of fila) {
      const lead = item.__lead;
      resumo.conversas++;
      let th;
      try { th = await navegador.lerThread(lead.username); }
      catch (e) { registrar('erro', 'monitorar', `Falha ao ler conversa de @${lead.username}: ${e.message}`); continue; }
      if (!th || th.erro || !th.mensagens.length) continue;
      // Não lida, mas a última mensagem que consigo ler é nossa: a pessoa mandou algo sem texto (áudio, vídeo,
      // figurinha, post). O robô não entende isso; o Isaac recebe o aviso para ouvir/ver no app (1 vez por dia por lead).
      if (item.naoLida && th.mensagens[th.mensagens.length - 1].lado !== 'lead') {
        if (acionarIsaac(lead, th.mensagens, { motivo: 'mandou áudio, vídeo ou anexo que o robô não consegue ler', resumo: `@${lead.username} mandou algo sem texto no Direct (provavelmente áudio ou vídeo). Ouça/veja no app e responda por lá.`, urgencia: 'normal' })) {
          resumo.avisos_sem_texto++;
          registrar('aviso', 'monitorar', `@${lead.username}: mensagem sem texto (áudio/vídeo/anexo); Isaac avisado no Telegram.`);
        }
        continue;
      }
      let novasDoLead = 0;
      for (const m of th.mensagens) {
        if (registrarMensagemWeb(lead.username, lead.id, m.texto, m.lado === 'nos') && m.lado === 'lead') novasDoLead++;
      }
      const ultima = th.mensagens[th.mensagens.length - 1];
      // Auto-resposta de boas-vindas (bot da conta) não é resposta humana: registra e segue sem marcar RESPONDEU nem replicar
      const doLead = th.mensagens.filter((m) => m.lado === 'lead');
      if (novasDoLead && doLead.length === novasDoLead && doLead.every((m) => pareceAutomatica(m.texto))) {
        registrar('info', 'monitorar', `@${lead.username}: só mensagem automática de boas-vindas; aguardando resposta humana.`);
        leads.atualizarLead(lead.id, { nota: `Auto-resposta recebida: "${doLead[0].texto.slice(0, 160)}"` });
        continue;
      }
      if (novasDoLead) {
        resumo.respostas_novas += novasDoLead;
        const textoLead = th.mensagens.filter((m) => m.lado === 'lead').slice(-novasDoLead).map((m) => m.texto).join(' / ');
        // 20/09/2026: o funil mostrava 3 respostas quando havia 6 — o agente gravava a resposta como 'nota' e tudo o mais lê o tipo 'resposta'
        const automatica = pareceAutomatica(textoLead);
        const campos = automatica ? { nota: `Mensagem automática no Direct (não conta como resposta): "${textoLead.slice(0, 400)}"` } : {};
        if (!automatica && ['NOVO', 'CONTATADO'].includes(lead.status)) campos.status = 'RESPONDEU';
        if (Object.keys(campos).length) leads.atualizarLead(lead.id, campos);
        if (!automatica) db.prepare('INSERT INTO lead_historico(lead_id, tipo, texto, criado_em) VALUES(?,?,?,?)').run(lead.id, 'resposta', `Respondeu no Direct: "${textoLead.slice(0, 600)}"`, agora());
        registrar('info', 'monitorar', `@${lead.username} respondeu: "${textoLead.slice(0, 120)}"`);
        // Quem está testando e contou algo (preço, funções, o que falta) vira feedback para o Isaac
        if (!automatica && trials.obter(lead.username)) {
          try { const fb = await trials.registrarFeedback(lead, textoLead); if (fb) registrar('info', 'trial', `Feedback de @${lead.username} registrado (${fb.sentimento}).`); }
          catch (e) { registrar('aviso', 'trial', `Não consegui registrar o feedback de @${lead.username}: ${e.message}`); }
        }
      }
      if (ultima.lado !== 'lead') continue; // a última é nossa: nada a responder
      // Jev em modo sombra (16/10/2026): decide a mesma mensagem em paralelo; nada aqui depende dele. Uma vez por mensagem.
      const sombra = jev.disponivel() ? jev.registrarSombra({ lead, historico: th.mensagens, ultimaTexto: ultima.texto }).catch(() => null) : Promise.resolve(null);
      const anotar = (acao) => { sombra.then((id) => jev.marcarRadar(id, acao)).catch(() => {}); };
      // Nunca responde mensagem automática (boas-vindas, ausência, confirmação): evita robô respondendo robô
      // Só a ÚLTIMA bolha decide (11/10/2026): a @mad_3dpersonalizados mandou duas automáticas e depois, à mão, peso,
      // horas e custo/hora. Barrar o bloco inteiro calaria um humano com números; não trocar por "algum balão é automático".
      if (pareceAutomatica(ultima.texto)) {
        registrar('info', 'monitorar', `@${lead.username}: última mensagem é automática ("${ultima.texto.slice(0, 80)}"); sem réplica.`);
        anotar('automatica');
        continue;
      }
      const jaTem = db.prepare("SELECT id FROM envios WHERE lead_id=? AND tipo='resposta' AND status IN ('PENDENTE','APROVADO')").get(lead.id);
      if (jaTem) { anotar('ja_tinha_replica'); continue; }
      // Esta mesma mensagem do lead já foi tratada (réplica cancelada pelo Isaac, "sem réplica" decidido, ou enviada):
      // não gera de novo. 16/10/2026: cancelar uma réplica fazia o monitoramento reescrevê-la a cada 20 min.
      const jaTratada = db.prepare("SELECT id FROM envios WHERE lead_id=? AND tipo='resposta' AND status IN ('CANCELADO','ENVIADO','ERRO') AND instr(motivo, ?) > 0")
        .get(lead.id, String(ultima.texto || '').slice(0, 60));
      if (jaTratada) { anotar('ja_tratada'); continue; }
      // Trava anti-loop (18/09/2026: o Isaac liberou conversa automática): até 3 réplicas por lead em 24 h e nunca duas em menos de 10 min.
      // Passou disso, a conversa vai para o Isaac pelo Telegram em vez de ficar muda.
      const replicas24h = db.prepare("SELECT COUNT(*) n, MAX(enviado_em) ultima FROM envios WHERE lead_id=? AND tipo='resposta' AND status='ENVIADO' AND enviado_em >= ?").get(lead.id, new Date(Date.now() - 24 * 3600000).toISOString());
      if (replicas24h.n >= 3) {
        anotar('limite_24h');
        if (acionarIsaac(lead, th.mensagens, { motivo: 'já são 3 réplicas automáticas em 24 h e o lead continua falando', resumo: `@${lead.username} segue na conversa; a próxima resposta é sua.`, urgencia: 'normal' })) registrar('aviso', 'monitorar', `@${lead.username}: 3 réplicas em 24 h; conversa passada para o Isaac no Telegram.`);
        continue;
      }
      if (replicas24h.ultima && Date.now() - Date.parse(replicas24h.ultima) < 10 * 60000) continue; // respira 10 min entre réplicas
      // (trava antiga de 12 h, mantida só como referência do motivo: robô respondendo robô)
      const leadCompleto = leads.obterLead(lead.id);
      if (leadCompleto.status === 'DESCARTADO') continue;
      // O lead quer falar com o Isaac? Avisa no Telegram (uma vez por dia por lead); a réplica automática segura a conversa.
      try {
        const esc = await iaMod.detectarEscalada({ lead: leadCompleto, historico: th.mensagens });
        if (esc && esc.escalar) { acionarIsaac(leadCompleto, th.mensagens, esc); anotar('escalada'); }
      } catch (e) { registrar('aviso', 'monitorar', `Não consegui avaliar se @${lead.username} quer falar com o Isaac: ${e.message}`); }
      const resp = await gerarResposta(item.extra ? { ...leadCompleto, __atrasada: true } : leadCompleto, th.mensagens);
      if (resp.semResposta) {
        // Decisão registrada como envio CANCELADO: fica no histórico e impede gerar de novo para a mesma mensagem
        db.prepare('INSERT INTO envios(lead_id, username, tipo, texto, motivo, status, gerado_por, criado_em) VALUES(?,?,?,?,?,?,?,?)')
          .run(lead.id, lead.username, 'resposta', '(sem réplica)', `Sem réplica: o lead encerrou ou só agradeceu · Lead disse: "${ultima.texto.slice(0, 200)}"`, 'CANCELADO', 'ia', agora());
        db.prepare('INSERT INTO lead_historico(lead_id, tipo, texto, criado_em) VALUES(?,?,?,?)').run(lead.id, 'nota', `Agente não respondeu: "${ultima.texto.slice(0, 160)}" não pedia resposta (encerramento/agradecimento).`, agora());
        registrar('info', 'monitorar', `@${lead.username}: "${ultima.texto.slice(0, 80)}" não pede resposta; sem réplica.`);
        anotar('sem_resposta');
        continue;
      }
      resp.texto = comUtm(resp.texto, leadCompleto.username);
      const status = !resp.revisar && cfg.modo === 'autonomo' && Number(cfg.responder_auto) === 1 ? 'APROVADO' : 'PENDENTE';
      const motivo = `${resp.revisar ? `${resp.motivoRevisar || 'Supervisor reprovou 2x'}, revisar antes de enviar · ` : ''}Lead disse: "${ultima.texto.slice(0, 200)}"`;
      db.prepare('INSERT INTO envios(lead_id, username, tipo, texto, motivo, status, gerado_por, criado_em) VALUES(?,?,?,?,?,?,?,?)')
        .run(lead.id, lead.username, 'resposta', resp.texto, motivo, status, resp.gerado_por, agora());
      resumo.replicas++;
      anotar(`replica_${status.toLowerCase()}_${resp.gerado_por}`);
      registrar('info', 'monitorar', `Réplica para @${lead.username} ${status} (${resp.gerado_por}${resp.revisar ? `, ${resp.motivoRevisar || 'reprovada 2x'}: aguarda o Isaac` : ''})`);
    }
    definirConfig('agente_ultimo_monitorar', agora());
    return resumo;
  } finally { ocupado = null; }
}

// Varredura de respostas perdidas (16/10/2026): leads com resposta registrada nos últimos `dias` e nenhuma réplica
// criada depois dela. A conversa é lida de novo e segue o caminho normal do monitoramento (supervisor, travas,
// "sem réplica" para quem só agradeceu); a réplica começa pedindo desculpa pela demora. `simular` só lê e relata.
function candidatosRespostasPerdidas(dias = 10) {
  const desde = new Date(Date.now() - dias * 86400000).toISOString();
  const linhas = db.prepare(`SELECT l.id, l.username, l.nome, l.status, MAX(h.criado_em) resp_em FROM leads l
    JOIN lead_historico h ON h.lead_id = l.id AND h.tipo = 'resposta'
    WHERE h.criado_em >= ? AND l.status NOT IN ('DESCARTADO', 'CLIENTE') GROUP BY l.id ORDER BY resp_em`).all(desde);
  return linhas.filter((l) => !db.prepare("SELECT 1 FROM envios WHERE lead_id=? AND tipo='resposta' AND criado_em >= ?").get(l.id, l.resp_em));
}
async function varrerRespostasPerdidas({ dias = 10, limite = 30, simular = false } = {}) {
  const cands = candidatosRespostasPerdidas(dias).slice(0, limite);
  if (!simular) {
    registrar('info', 'monitorar', `Varredura de respostas perdidas: ${cands.length} conversa(s) para reler.`);
    return { candidatos: cands.length, ...(await monitorar({ extras: cands.map((l) => leads.obterLead(l.id)).filter(Boolean) })) };
  }
  if (ocupado) throw new Error(`Agente ocupado em "${ocupado}"`);
  ocupado = 'monitorar';
  const relato = [];
  try {
    for (const l of cands) {
      let th = null;
      try { th = await navegador.lerThread(l.username); } catch (e) { relato.push({ username: l.username, erro: e.message }); continue; }
      const msgs = (th && th.mensagens) || [];
      const ult = msgs[msgs.length - 1];
      relato.push({ username: l.username, resposta_registrada: l.resp_em, mensagens: msgs.length, ultima_de: ult ? ult.lado : null,
        ultima: ult ? String(ult.texto || '').slice(0, 140) : null, acao: !ult ? 'conversa vazia/ilegível' : ult.lado === 'lead' ? (pareceAutomatica(ult.texto) ? 'automática: sem réplica' : 'gera réplica') : 'última é nossa: nada' });
    }
  } finally { ocupado = null; }
  return { candidatos: cands.length, relato };
}

// ---------------------------------------------------------------
// Agendador do agente
// ---------------------------------------------------------------
// ---------------------------------------------------------------
// Ciclo 4 - aquecer a conta: curtir e comentar posts recentes de makers
// ---------------------------------------------------------------
const CONTAS_PROPRIAS = ['willprintflow', 'iwi3dprint'];
function engajamentosHoje(tipo) {
  const inicioUtc = new Date(`${hojeLocal()}T00:00:00`).toISOString();
  return db.prepare("SELECT COUNT(*) n FROM engajamentos WHERE tipo=? AND status='OK' AND criado_em >= ?").get(tipo, inicioUtc).n;
}
// Post recente (até 4 dias) de um maker com autor conhecido, ainda não engajado; um post por perfil a cada 3 dias
function proximoAlvoEngajamento() {
  const desde = new Date(Date.now() - 4 * 86400000).toISOString();
  const tresDias = new Date(Date.now() - 3 * 86400000).toISOString();
  const candidatos = db.prepare(`SELECT p.id AS post_id, p.permalink, p.legenda, p.publicado_em, l.*
    FROM posts_hashtag p JOIN leads l ON l.id = p.lead_id
    WHERE p.permalink IS NOT NULL AND p.publicado_em >= ? AND p.score_icp >= 60
      AND l.status NOT IN ('DESCARTADO') AND l.eh_business = 1
      AND NOT EXISTS (SELECT 1 FROM engajamentos e WHERE e.permalink = p.permalink)
      AND NOT EXISTS (SELECT 1 FROM engajamentos e WHERE e.username = l.username AND e.status = 'OK' AND e.criado_em >= ?)
    ORDER BY CASE WHEN EXISTS (SELECT 1 FROM envios e WHERE e.lead_id = l.id AND e.tipo = 'abordagem' AND e.status IN ('APROVADO','PENDENTE')) THEN 0
      WHEN l.status IN ('CONTATADO','RESPONDEU','TRIAL') THEN 1 ELSE 2 END, p.publicado_em DESC LIMIT 40`).all(desde, tresDias);
  for (const c of candidatos) {
    if (CONTAS_PROPRIAS.includes(String(c.username).toLowerCase())) continue;
    const q = qualificar(c, { legenda: c.legenda }); // mesma régua das DMs: fora fornecedores, concorrentes, cursos, perfis grandes
    if (!q.ok) continue;
    return c;
  }
  return null;
}
const ESQUEMA_COMENTARIO = {
  type: 'object',
  properties: {
    pular: { type: 'boolean', description: 'true se o post não permite um comentário genuíno (sem contexto, polêmico, sorteio, só propaganda de revenda)' },
    comentario: { type: 'string', description: 'O comentário, em português do Brasil, até 140 caracteres' },
    motivo: { type: 'string', description: 'Uma frase: o detalhe do post em que o comentário se apoia' },
  },
  required: ['pular', 'comentario', 'motivo'],
  additionalProperties: false,
};
async function gerarComentario(alvo) {
  const recentes = db.prepare("SELECT texto FROM engajamentos WHERE tipo='comentario' AND status='OK' ORDER BY id DESC LIMIT 15").all().map((r) => r.texto);
  const r = await iaMod.gerarJson({
    system: 'Você escreve comentários de Instagram para a conta @willprintflow, de um maker brasileiro que também vive de impressão 3D. O objetivo é criar relação com outros makers, nunca vender.',
    prompt: `Escreva UM comentário para o post abaixo.\n\nRegras:\n- Português do Brasil, tom de colega de profissão, natural, até 140 caracteres.\n- Cite um detalhe concreto que ESTÁ na legenda. Não invente nada que a legenda não diga.\n- Termine com uma pergunta curta e genuína sobre o trabalho (processo, material, tempo, lote), para puxar resposta.\n- No máximo 1 emoji. Sem hashtags, sem links, sem @menções.\n- Proibido: citar WilPrintFlow, sistema, software, teste grátis, preço, "link na bio", elogio genérico sozinho ("top", "show").\n- Não repita a estrutura destes comentários recentes: ${JSON.stringify(recentes)}\n- Se não der para comentar com autenticidade, marque pular=true.\n\nPerfil: @${alvo.username} (${alvo.nome || ''}). Bio: ${String(alvo.biografia || '').slice(0, 200)}\nLegenda do post: ${String(alvo.legenda || '').slice(0, 900)}`,
    schema: ESQUEMA_COMENTARIO,
    maxTokens: 600,
    effort: 'low',
  });
  const texto = String(r.comentario || '').trim();
  if (r.pular || !texto) return { pular: true, motivo: r.motivo || 'IA preferiu não comentar' };
  if (texto.length > 160 || /wilprintflow|sistema|software|gr[aá]tis|link na bio|https?:|#|@/i.test(texto)) return { pular: true, motivo: `comentário fora das regras: ${texto}` };
  return { texto, motivo: r.motivo };
}
// Todo comentário publicado pelo agente vira uma confirmação individual no Telegram e no log (nunca agrupada)
function confirmarComentarioPublicado({ tipo, username, texto, link, comentarioOriginal = null, verificacao = '' }) {
  const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const titulo = tipo === 'resposta' ? `↩️ <b>Resposta publicada</b> no nosso post para @${esc(username)}` : `💭 <b>Comentário publicado</b> no post de @${esc(username)}`;
  const linhas = [titulo];
  if (comentarioOriginal) linhas.push(`Comentário dele: <i>${esc(String(comentarioOriginal).slice(0, 300))}</i>`);
  linhas.push(`Nosso texto: <i>${esc(texto)}</i>`);
  if (verificacao) linhas.push(`✅ ${esc(verificacao)}`);
  if (link) linhas.push(esc(link));
  try { telegram.enviar(linhas.join('\n')).catch(() => {}); } catch { /* aviso é opcional */ }
  registrar('info', 'confirmacao', `${tipo === 'resposta' ? 'Resposta' : 'Comentário'} confirmado para @${username} (${verificacao})`);
}
function registrarEngajamento(alvo, tipo, status, { texto = null, erro = null } = {}) {
  db.prepare('INSERT INTO engajamentos(post_id, permalink, username, lead_id, tipo, texto, status, erro, criado_em) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(alvo.post_id || null, alvo.permalink, alvo.username, alvo.id || null, tipo, texto, status, erro, agora());
}
function sinalDeBloqueio(msg) { return /bloqueio de ações|verificação|recaptcha|challenge|Tente novamente mais tarde|Try Again Later|restringimos/i.test(String(msg)); }
async function engajarUm({ alvo: alvoDado = null, forcarComentario = false } = {}) {
  const cfg = obterCfg();
  if (Number(cfg.engajar) !== 1) return { pulado: 'engajar desligado' };
  if (!dentroDaJanela(cfg.janela)) return { pulado: 'fora da janela' };
  const curtidas = engajamentosHoje('curtida');
  const comentarios = engajamentosHoje('comentario');
  const podeCurtir = curtidas < cfg.curtir_max_dia;
  // Freio (18/09/2026): o comentário automático falhou 19 vezes seguidas sem ninguém perceber. 3 falhas seguidas no dia = pausa até amanhã, com UM aviso.
  const hojeCom = new Date().toISOString().slice(0, 10);
  const comentarPausado = obterConfig('agente_comentar_pausado') === hojeCom;
  const podeComentar = !comentarPausado && comentarios < cfg.comentar_max_dia && iaMod.disponivel();
  if (!podeCurtir && !podeComentar) return { pulado: `tetos do dia atingidos (${curtidas} curtidas, ${comentarios} comentários)` };
  const alvo = alvoDado || proximoAlvoEngajamento();
  if (!alvo) return { pulado: 'nenhum post recente de maker para engajar' };
  const conta = await garantirNavegador('engajar');
  if (!conta) return { pulado: 'Chrome sem login' };
  const resumo = { username: alvo.username, curtiu: false, comentou: false };
  try {
    if (podeCurtir) {
      passo = `curtindo o post de @${alvo.username}`;
      const r = await navegador.curtir(alvo.permalink);
      registrarEngajamento(alvo, 'curtida', 'OK');
      resumo.curtiu = !r.ja;
      passo = `curtiu o post de @${alvo.username} · pausa curta antes do próximo passo`;
      await new Promise((ok) => setTimeout(ok, 4000 + Math.random() * 6000));
    }
    // Comentário em cerca de 1 a cada 3 posts curtidos, respeitando o teto; com as curtidas esgotadas, só comenta
    const restCurtir = Math.max(1, cfg.curtir_max_dia - curtidas);
    const restComentar = cfg.comentar_max_dia - comentarios;
    if (podeComentar && (forcarComentario || !podeCurtir || Math.random() < Math.min(1, (restComentar / restCurtir) * 1.2))) {
      passo = `escrevendo (IA) um comentário para o post de @${alvo.username}`;
      const c = await gerarComentario(alvo);
      if (c.pular) { registrarEngajamento(alvo, 'comentario', 'PULADO', { erro: c.motivo }); }
      else {
        resumo.textoTentado = c.texto;
        passo = `comentando no post de @${alvo.username}: "${c.texto}"`;
        const rc = await navegador.comentar(alvo.permalink, c.texto);
        registrarEngajamento(alvo, 'comentario', 'OK', { texto: c.texto });
        definirConfig('agente_comentar_falhas', '0');
        resumo.comentou = true;
        if (alvo.id) db.prepare('INSERT INTO lead_historico(lead_id, tipo, texto, criado_em) VALUES(?,?,?,?)').run(alvo.id, 'nota', `Agente comentou no post ${alvo.permalink}: "${c.texto}"`, agora());
        // Confirmação de todo comentário publicado (pedido do Isaac, 17/09): conferido na página e avisado no Telegram
        confirmarComentarioPublicado({ tipo: 'comentario', username: alvo.username, texto: c.texto, link: alvo.permalink, verificacao: rc && rc.ja ? 'já estava no post' : 'conferido na página do post' });
      }
    }
    // Rotina completa: quem a gente curte ou comenta passa a ser seguido (dentro do teto de seguir)
    if (Number(cfg.seguir_ao_engajar) === 1 && Number(cfg.seguir) === 1 && !alvo.seguido_em && seguidosHoje() < cfg.seguir_max_dia) {
      await new Promise((ok) => setTimeout(ok, 3000 + Math.random() * 5000));
      try {
        passo = `seguindo @${alvo.username}`;
        const s = await navegador.seguir(alvo.username);
        db.prepare('UPDATE leads SET seguido_em=?, seguir_erro=NULL, atualizado_em=? WHERE id=?').run(agora(), agora(), alvo.id);
        resumo.seguiu = !s.ja_seguia;
      } catch (e) {
        db.prepare('UPDATE leads SET seguir_erro=?, atualizado_em=? WHERE id=?').run(String(e.message).slice(0, 200), agora(), alvo.id);
        registrar('aviso', 'engajar', `@${alvo.username}: não consegui seguir junto do engajamento (${e.message})`);
        if (sinalDeBloqueio(e.message) && !/botão não mudou/.test(e.message)) { definirConfig('agente_seguir', 0); registrar('erro', 'seguir', 'Seguir DESLIGADO: o Instagram mostrou sinal de restrição.'); bloqueioNaEscada('seguir', e.message); }
      }
    }
    registrar('info', 'engajar', `@${alvo.username}: ${resumo.curtiu ? 'curtiu' : 'curtida já existia ou pulada'}${resumo.comentou ? ', comentou' : ''}${resumo.seguiu ? ' e seguiu' : ''} (${alvo.permalink})`);
    return resumo;
  } catch (e) {
    if (/comando desconhecido/i.test(e.message)) {
      registrar('aviso', 'engajar', 'A extensão do Chrome está desatualizada (não conhece curtir/comentar). Recarregue "Radar WilPrintFlow · Ponte" em chrome://extensions.');
      return { pulado: 'extensão desatualizada' };
    }
    registrarEngajamento(alvo, resumo.textoTentado ? 'comentario' : 'curtida', 'ERRO', { texto: resumo.textoTentado || null, erro: String(e.message).slice(0, 300) });
    if (resumo.textoTentado && !sinalDeBloqueio(e.message)) {
      const falhas = Number(obterConfig('agente_comentar_falhas') || 0) + 1;
      definirConfig('agente_comentar_falhas', String(falhas));
      if (falhas >= 3) {
        definirConfig('agente_comentar_pausado', new Date().toISOString().slice(0, 10));
        definirConfig('agente_comentar_falhas', '0');
        registrar('erro', 'engajar', `Comentários PAUSADOS até amanhã: 3 falhas seguidas ao publicar (última: ${String(e.message).slice(0, 160)}). Curtidas e follows seguem normais.`);
        return { pulado: 'comentários pausados por falhas seguidas' };
      }
      registrar('aviso', 'engajar', `@${alvo.username}: comentário não publicado (${falhas}/3): ${String(e.message).slice(0, 200)}`);
      return { username: alvo.username, curtiu: resumo.curtiu, comentou: false };
    }
    registrar('erro', 'engajar', `@${alvo.username}: ${e.message}`);
    if (sinalDeBloqueio(e.message)) { definirConfig('agente_engajar', 0); registrar('erro', 'engajar', 'Engajamento DESLIGADO: o Instagram mostrou sinal de restrição. Revise a conta antes de religar.'); bloqueioNaEscada('engajar', e.message); }
    throw e;
  }
}

// ---------------------------------------------------------------
// Ciclo 4b - segundo toque sem DM (16/10/2026, substitui o follow-up com Reel, a pedido do Isaac)
// O Instagram barra a 2ª DM para quem não aceitou o pedido de mensagem (regra 12 do CLAUDE.md). Quem foi abordado há
// followup_dias+ dias (até 10) e não respondeu recebe curtida + comentário de colega no post mais recente, achado pela
// API oficial (Business Discovery). Uma tentativa por lead na vida (marca 'segundo_toque' em engajamentos), dentro dos
// tetos de curtir/comentar; o comentário segue as regras de gerarComentario (sem vender, sem citar o sistema).
// ---------------------------------------------------------------
function candidatosSegundoToque(cfg = obterCfg()) {
  const ate = new Date(Date.now() - Number(cfg.followup_dias || 3) * 86400000).toISOString();
  const desde = new Date(Date.now() - 10 * 86400000).toISOString();
  return db.prepare(`SELECT l.*, (SELECT MAX(e.enviado_em) FROM envios e WHERE e.lead_id=l.id AND e.tipo='abordagem' AND e.status='ENVIADO') abordado_em
    FROM leads l WHERE l.status='CONTATADO'
      AND EXISTS (SELECT 1 FROM envios e WHERE e.lead_id=l.id AND e.tipo='abordagem' AND e.status='ENVIADO' AND e.enviado_em <= ? AND e.enviado_em >= ?)
      AND NOT EXISTS (SELECT 1 FROM mensagens m JOIN conversas c ON c.id=m.conversa_id WHERE c.lead_id=l.id AND m.minha=0)
      AND NOT EXISTS (SELECT 1 FROM engajamentos g WHERE g.lead_id=l.id AND g.tipo='segundo_toque')
    ORDER BY abordado_em ASC LIMIT 10`).all(ate, desde).filter((l) => !CONTAS_PROPRIAS.includes(String(l.username).toLowerCase()));
}
async function segundoToqueUm() {
  const cfg = obterCfg();
  if (Number(cfg.segundo_toque) !== 1 || Number(cfg.engajar) !== 1) return { pulado: 'segundo toque desligado' };
  if (!dentroDaJanela(cfg.janela_frio)) return { pulado: 'fora da janela fria' };
  const comentarPausado = obterConfig('agente_comentar_pausado') === new Date().toISOString().slice(0, 10);
  // O toque É o comentário (aparece como notificação); só curtida não basta
  if (comentarPausado || engajamentosHoje('comentario') >= cfg.comentar_max_dia || !iaMod.disponivel()) return { pulado: 'sem comentário disponível hoje' };
  const lead = candidatosSegundoToque(cfg)[0];
  if (!lead) return { pulado: 'ninguém no ponto do segundo toque' };
  const marcar = (status, permalink, erro = null) => db.prepare('INSERT INTO engajamentos(post_id, permalink, username, lead_id, tipo, texto, status, erro, criado_em) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(null, permalink || '-', lead.username, lead.id, 'segundo_toque', null, status, erro, agora());
  let post = null;
  try {
    passo = `procurando o post mais recente de @${lead.username} (segundo toque)`;
    const bd = await ig.businessDiscovery(lead.username);
    post = ((bd && bd.media && bd.media.data) || []).find((p) => p.permalink && Date.now() - Date.parse(p.timestamp) < 14 * 86400000) || null;
  } catch (e) {
    marcar('ERRO', null, `Business Discovery: ${String(e.message).slice(0, 200)}`);
    registrar('aviso', 'segundo_toque', `@${lead.username}: não consegui ler os posts pela API (${e.message}); segundo toque descartado.`);
    return { pulado: 'sem dados do perfil' };
  }
  if (!post) {
    marcar('PULADO', null, 'sem post nos últimos 14 dias');
    registrar('info', 'segundo_toque', `@${lead.username}: sem post nos últimos 14 dias; segundo toque pulado.`);
    return { pulado: 'sem post recente' };
  }
  const alvo = { ...lead, post_id: post.id, permalink: post.permalink, legenda: post.caption || '' };
  let r;
  try { r = await engajarUm({ alvo, forcarComentario: true }); }
  catch (e) {
    // aba sem acesso = a página nem foi tocada: não queima a única tentativa do lead (26 queimadas em 02–03/11/2026)
    if (/Cannot access contents of/i.test(e.message)) { contaCache = { username: contaCache.username, em: 0 }; throw e; }
    marcar('ERRO', post.permalink, String(e.message).slice(0, 300)); throw e;
  }
  marcar(r && r.comentou ? 'OK' : 'PULADO', post.permalink, r && r.comentou ? null : (r && r.pulado) || 'comentário não publicado');
  if (r && r.comentou) {
    leads.atualizarLead(lead.id, { proximo_passo: 'Segundo toque feito (curtida + comentário no post); aguardar resposta' });
    registrar('info', 'segundo_toque', `@${lead.username}: segundo toque feito (curtida + comentário) em ${post.permalink}`);
  }
  return r || { pulado: 'nada feito' };
}

// ---------------------------------------------------------------
// Ciclo 5 - responder comentários recebidos nos nossos posts (API oficial da Meta)
// ---------------------------------------------------------------
function respostasHoje() {
  const inicioUtc = new Date(`${hojeLocal()}T00:00:00`).toISOString();
  return db.prepare("SELECT COUNT(*) n FROM engajamentos WHERE tipo='resposta_comentario' AND status='OK' AND criado_em >= ?").get(inicioUtc).n;
}
const ESQUEMA_RESPOSTA_COMENTARIO = {
  type: 'object',
  properties: {
    pular: { type: 'boolean', description: 'true para spam, ofensa, propaganda de terceiros ou golpe' },
    resposta: { type: 'string', description: 'Resposta pública em português do Brasil, até 220 caracteres' },
    motivo: { type: 'string' },
  },
  required: ['pular', 'resposta', 'motivo'],
  additionalProperties: false,
};
async function responderComentariosProprios({ limite = 3 } = {}) {
  const cfg = obterCfg();
  const resumo = { respondidos: 0, novos: 0, pulado: null };
  if (Number(cfg.responder_comentarios) !== 1) { resumo.pulado = 'responder comentários desligado'; return resumo; }
  if (!dentroDaJanela(cfg.janela)) { resumo.pulado = 'fora da janela'; return resumo; }
  if (!iaMod.disponivel()) { resumo.pulado = 'IA indisponível'; return resumo; }
  // Lê os comentários novos dos nossos posts antes de responder
  try { const r = await coleta.coletarInteracoes(); resumo.novos = r.novos_comentarios || 0; if (r.novos_comentarios) registrar('info', 'comentarios', `${r.novos_comentarios} comentário(s) novo(s) nos nossos posts`); }
  catch (e) { registrar('aviso', 'comentarios', `Não consegui ler os comentários dos nossos posts: ${e.message}`); }
  const restante = cfg.responder_max_dia - respostasHoje();
  if (restante <= 0) { resumo.pulado = 'teto diário de respostas'; return resumo; }
  const pendentes = db.prepare(`SELECT i.*, m.legenda AS legenda_post FROM interacoes i LEFT JOIN midias m ON m.id = i.midia_id
    WHERE i.tipo = 'comentario' AND i.respondido = 0 AND i.ocorrido_em >= datetime('now','-7 day')
      AND lower(i.username) NOT IN ('willprintflow','iwi3dprint')
    ORDER BY i.ocorrido_em ASC LIMIT ?`).all(Math.min(limite, restante));
  for (const c of pendentes) {
    let r;
    try {
      r = await iaMod.gerarJson({
        system: `Você responde comentários no Instagram da @willprintflow (WilPrintFlow). Objetivo: fazer a conversa continuar nos comentários e ser útil. ${iaMod.FATOS_PRODUTO}`,
        prompt: `Legenda do nosso post: ${String(c.legenda_post || '').slice(0, 600)}\n\nComentário de @${c.username}: "${String(c.texto || '').slice(0, 500)}"\n\nRegras:\n- Português do Brasil, tom de maker conversando com maker, até 220 caracteres, no máximo 1 emoji.\n- Comece mencionando @${c.username}.\n- Se for elogio ou emoji: agradeça de forma específica e faça UMA pergunta sobre como a pessoa faz hoje (preço, fila, refugo, hora-máquina).\n- Se for pergunta sobre o sistema: responda só com os fatos do produto; pode citar o teste grátis de 14 dias, sem cartão, pelo link da bio (comentário público não leva URL; nunca cite listawillprintflow.com.br).\n- Se for crítica: reconheça, responda com calma e objetividade.\n- Se perguntarem o preço: R$ 45 por mês, com 14 dias grátis e sem cartão (é o que está no site); não cite preço se ninguém perguntou. Nunca invente recursos, outros preços, descontos ou prazos. Sem hashtags.\n- Spam, golpe, ofensa ou propaganda de terceiros: pular=true.`,
        schema: ESQUEMA_RESPOSTA_COMENTARIO, maxTokens: 600, effort: 'low',
      });
    } catch (e) { registrar('aviso', 'comentarios', `IA falhou ao responder @${c.username}: ${e.message}`); continue; }
    const texto = String(r.resposta || '').trim();
    if (r.pular || !texto || texto.length > 300) {
      db.prepare('UPDATE interacoes SET respondido=1, resposta=? WHERE id=?').run(`[pulado] ${r.motivo || ''}`.slice(0, 300), c.id);
      registrar('info', 'comentarios', `Comentário de @${c.username} não respondido: ${r.motivo || 'fora das regras'}`);
      continue;
    }
    try {
      const pub = await ig.responderComentario(c.id, texto);
      // Confere pela API que a resposta existe e está publicada antes de confirmar
      let verificacao = 'publicada pela API (sem id para conferir)';
      if (pub && pub.id) {
        try { const v = await ig.chamar(String(pub.id), { fields: 'id,text,timestamp' }); verificacao = v && v.id ? `conferida pela API (id ${v.id})` : 'API não devolveu a resposta ao conferir'; }
        catch (e) { verificacao = `não consegui conferir pela API: ${e.message}`; }
      }
      confirmarComentarioPublicado({ tipo: 'resposta', username: c.username, texto, link: c.permalink, comentarioOriginal: c.texto, verificacao });
      db.prepare('UPDATE interacoes SET respondido=1, resposta=? WHERE id=?').run(texto, c.id);
      db.prepare('INSERT INTO engajamentos(post_id, permalink, username, lead_id, tipo, texto, status, erro, criado_em) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(c.midia_id, c.permalink || '', c.username, c.lead_id, 'resposta_comentario', texto, 'OK', null, agora());
      resumo.respondidos++;
      registrar('info', 'comentarios', `Respondeu o comentário de @${c.username}: "${texto}" (${c.permalink || ''})`);
    } catch (e) {
      registrar('erro', 'comentarios', `Falha ao responder @${c.username} pela API: ${e.message}`);
      // Desligar um recurso inteiro é decisão séria: vai SÓ pelo código da Graph (ErroGraph.codigo),
      // nunca pelo texto. Em 26/09/2026 o recurso se desligou duas vezes por engano: primeiro porque "#10"
      // casava dentro de "(#100)", depois porque a mensagem de objeto apagado termina em "due to missing
      // permissions or reduced visibility" — o texto diz "permissions" e não é falta de permissão nenhuma.
      const cod = Number(e.codigo ?? -999);
      if (cod === 10 || cod === 190 || cod === 200) {
        definirConfig('agente_responder_comentarios', 0);
        registrar('erro', 'comentarios', `Resposta a comentários DESLIGADA: erro ${cod} da Meta (permissão ou token).`);
        break;
      }
      // 100 (com subcódigo 33) é o comentário que sumiu: apagado, oculto ou de conta que nos bloqueou.
      // Marca como resolvido: sem isso o mesmo comentário voltava a cada 20 min e gastava uma chamada à IA toda vez (26 em 24 h, 02/10/2026).
      if (cod === 100) {
        db.prepare('UPDATE interacoes SET respondido=1, resposta=? WHERE id=?').run('[apagado] comentário não existe mais', c.id);
        registrar('info', 'comentarios', `Comentário de @${c.username} não existe mais (apagado ou oculto); marcado como resolvido.`);
      }
    }
    await new Promise((ok) => setTimeout(ok, 5000 + Math.random() * 5000));
  }
  return resumo;
}

let timer = null;
let ultimaTentativa = { prospectar: 0, monitorar: 0, engajar: 0, responder: 0, trial: 0 };
// Reinício seguro (19/10/2026): o script de reinício via "ocupado" vazio e matava o Node logo depois; nesse intervalo o
// agendador começou a DM para @familiaa3d_ e ela ficou INTERROMPIDA (ERRO para revisão, sem reenvio). Agora o script
// pede uma pausa antes (nenhum ciclo novo começa; expira sozinha) e só encerra quando o ciclo em curso termina:
// entre um passo e outro do ciclo "ocupado" fica vazio, por isso o ciclo inteiro conta como ocupado.
let pausaReinicioAte = 0;
let cicloEmCurso = false;
const emPausaReinicio = () => Date.now() < pausaReinicioAte;
function pausarParaReinicio(min = 5) {
  const m = Math.min(Math.max(Number(min), 0), 10);
  const jaPausado = emPausaReinicio();
  pausaReinicioAte = m > 0 ? Date.now() + m * 60000 : 0;
  if (m > 0 && !jaPausado) registrar('info', 'agendador', `Pausa de ${m} min para reiniciar o servidor: nenhum ciclo novo começa.`);
  return { pausa_ate: m > 0 ? new Date(pausaReinicioAte).toISOString() : null, ocupado: ocupadoAgora() };
}
const ocupadoAgora = () => ocupado || (cicloEmCurso ? 'ciclo do agendador' : null);
function iniciar() {
  if (timer) return;
  sanearEnviosPresos();
  timer = setInterval(async () => {
    const cfg = obterCfg();
    alertarParado();
    try { subirEscada(); } catch (e) { registrar('erro', 'escada', e.message); }
    if (cfg.modo === 'desligado' || ocupado || cicloEmCurso || emPausaReinicio()) return;
    cicloEmCurso = true;
    try { await cicloAgendador(cfg); } finally { cicloEmCurso = false; }
  }, 60000);
}

async function cicloAgendador(cfg) {
    try {
      const r = await enviarPendentes();
      if (r.enviado) registrar('info', 'agendador', `Envio #${r.enviado} concluído (${enviadosFrioHoje()}/${cfg.max_dia} a frio, ${respostasHojeEnviadas()} réplica(s) hoje)`);
    } catch (e) { registrar('erro', 'agendador', e.message); }
    const agoraMs = Date.now();
    if (Number(cfg.seguir) === 1 && agoraMs - (ultimaTentativa.seguir || 0) >= cfg.seguir_cada_min * 60000 && !ocupado) {
      ultimaTentativa.seguir = agoraMs;
      try { const r = await seguirContatados({ limite: 1 }); if (r.seguidos) registrar('info', 'agendador', `Seguiu ${r.seguidos} lead (${seguidosHoje()}/${cfg.seguir_max_dia} hoje)`); }
      catch (e) { registrar('erro', 'agendador', `seguir: ${e.message}`); }
    }
    // Aquecimento: intervalo com variação de 0,7x a 1,4x para não parecer relógio
    if (Number(cfg.engajar) === 1 && !ocupado && agoraMs - ultimaTentativa.engajar >= cfg.engajar_cada_min * 60000 * (ultimaTentativa.fatorEngajar || 1)) {
      ultimaTentativa.engajar = agoraMs;
      ultimaTentativa.fatorEngajar = 0.7 + Math.random() * 0.7;
      ocupado = 'engajar';
      // Segundo toque primeiro (quem foi abordado e não respondeu); sem ninguém no ponto, o aquecimento de sempre
      try { const t = await segundoToqueUm(); if (t && t.pulado) await engajarUm(); } catch { /* já registrado */ } finally { ocupado = null; passo = null; }
    }
    // Responder comentários dos nossos posts (API, não usa o Chrome; pode rodar mesmo com o agente ocupado)
    if (Number(cfg.responder_comentarios) === 1 && agoraMs - ultimaTentativa.responder >= cfg.responder_cada_min * 60000) {
      ultimaTentativa.responder = agoraMs;
      try { await responderComentariosProprios({ limite: 3 }); } catch (e) { registrar('erro', 'comentarios', e.message); }
    }
    if (agoraMs - ultimaTentativa.monitorar >= cfg.monitorar_cada_min * 60000) {
      ultimaTentativa.monitorar = agoraMs;
      try { const r = await monitorar(); if (r.respostas_novas || r.replicas) registrar('info', 'agendador', `Monitoramento: ${r.respostas_novas} resposta(s), ${r.replicas} réplica(s)`); }
      catch (e) { registrar('erro', 'agendador', `monitorar: ${e.message}`); }
    }
    // Retomada: confere a cada 20 min, mas só cria nas manhãs de qui/sáb (retomadaLiberada)
    if (Number(cfg.retomada) === 1 && agoraMs - (ultimaTentativa.retomada || 0) >= 20 * 60000 && retomadaLiberada(cfg)) {
      ultimaTentativa.retomada = agoraMs;
      try { const r = await retomadas({ limite: 2 }); if (r.criados) registrar('info', 'agendador', `Retomadas: ${r.criados} criada(s) de ${r.candidatos} candidato(s)`); }
      catch (e) { registrar('erro', 'agendador', `retomada: ${e.message}`); }
    }
    // Acompanhamento de teste: confere de hora em hora, só na janela a frio (o 1º toque pode ser mensagem não pedida)
    if (Number(cfg.trial) === 1 && agoraMs - (ultimaTentativa.trial || 0) >= 60 * 60000 && dentroDaJanela(cfg.janela_frio) && trials.listar().length) {
      ultimaTentativa.trial = agoraMs;
      try { const r = await acompanharTrials({ limite: 3 }); if (r.criados) registrar('info', 'agendador', `Acompanhamento de teste: ${r.criados} criado(s) de ${r.candidatos} candidato(s)`); }
      catch (e) { registrar('erro', 'agendador', `trial: ${e.message}`); }
    }
    if (agoraMs - ultimaTentativa.prospectar >= cfg.prospectar_cada_min * 60000 && dentroDaJanela(cfg.janela)) {
      ultimaTentativa.prospectar = agoraMs;
      if (Number(cfg.followup) !== 0) {
        try { const f = await followUps({ limite: 3 }); if (f.criados) registrar('info', 'agendador', `Follow-ups com Reel: ${f.criados} de ${f.candidatos} candidatos`); }
        catch (e) { registrar('erro', 'agendador', `followup: ${e.message}`); }
      }
      try { const r = await prospectar({ limite: cfg.prospectar_lote || 5 }); registrar('info', 'agendador', `Prospecção: ${r.analisados} posts, ${r.novos_leads} leads novos, ${r.abordagens} abordagens, ${r.descartados} descartados`); }
      catch (e) { registrar('erro', 'agendador', `prospectar: ${e.message}`); }
    }
}

function status() {
  const cfg = obterCfg();
  return {
    modos: MODOS,
    config: cfg,
    ocupado: ocupadoAgora(),
    pausa_reinicio: emPausaReinicio() ? new Date(pausaReinicioAte).toISOString() : null,
    passo: ocupado ? passo : null,
    navegador: navegador.estado(),
    conta_logada: contaCache.username,
    conta_errada: contaErrada.username ? { username: contaErrada.username, desde: contaErrada.desde } : null,
    ia: iaMod.disponivel(),
    enviados_hoje: enviadosHoje(),
    enviados_frio_hoje: enviadosFrioHoje(),
    replicas_hoje: respostasHojeEnviadas(),
    teto_frio_hoje: tetoFrio(cfg),
    ultimo_envio: ultimoEnvio(),
    fila: tamanhoFila(),
    dentro_da_janela: dentroDaJanela(cfg.janela),
    ultimo_prospectar: obterConfig('agente_ultimo_prospectar'),
    ultimo_monitorar: obterConfig('agente_ultimo_monitorar'),
    ultimo_followup: obterConfig('agente_ultimo_followup'),
    ultimo_seguir: obterConfig('agente_ultimo_seguir'),
    seguidos_hoje: seguidosHoje(),
    curtidas_hoje: engajamentosHoje('curtida'),
    comentarios_hoje: engajamentosHoje('comentario'),
    ultimo_engajamento: (db.prepare("SELECT username, tipo, texto, status, criado_em FROM engajamentos ORDER BY id DESC LIMIT 1").get() || null),
    a_seguir: db.prepare("SELECT COUNT(*) n FROM leads WHERE status IN ('CONTATADO','RESPONDEU','TRIAL') AND seguido_em IS NULL").get().n,
    lote: loteEmAndamento,
    reels: CATALOGO_REELS.map((r) => ({ chave: r.chave, dor: r.dor, permalink: r.permalink })),
  };
}

module.exports = {
  MODOS, obterCfg, salvarCfg, definirPiloto, status, iniciar, pausarParaReinicio, prospectar, enviarPendentes, enviarUm, monitorar, followUps, retomadas, acompanharTrials, gerarMensagemTrial, segundoToqueUm, candidatosSegundoToque, varrerRespostasPerdidas, candidatosRespostasPerdidas, leadDoItem, retomadaTemplate, gerarResposta, regerarAbordagem, comUtm, enviarTodos, aprovarTodos, estadoLote, seguirContatados, seguirUm, engajarUm, proximoAlvoEngajamento, gerarComentario, responderComentariosProprios,
  registrar, logRecente, abordagemTemplate, followupTemplate, qualificar, garantirNavegador, CATALOGO_REELS,
};
