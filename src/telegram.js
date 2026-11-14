'use strict';
// ============================================================
// Bot do Telegram - controle do Radar pelo celular
//  - acompanha: status, fila de DMs, respostas, engajamento, publicações, relatório
//  - comanda: piloto automático, aprovar/cancelar DMs, ligar/desligar seguir e engajar, coletar
//  - avisa: respostas de leads, erros e bloqueios do agente, resumo de manhã, tarde e noite
//  - conversa: texto livre vai para a IA, que responde com o contexto do painel e pode SUGERIR
//    um comando (só executa se o Isaac tocar no botão)
// Long polling (sem URL pública). Só responde ao chat pareado.
// ============================================================
const crypto = require('node:crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const { db, agora, obterConfig, definirConfig } = require('./db');

const TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const API = `https://api.telegram.org/bot${TOKEN}`;
const HORARIOS_RESUMO = ['08:00', '13:00', '19:00'];

let modulos = null; // injetados pelo servidor (evita dependência circular)
// Comandos e botões registrados por outros módulos (conteúdo, campanha emergencial)
const extras = { comandos: new Map(), callbacks: new Map(), ajuda: [] };
function registrarComando(nome, fn, { ajuda = null, secao = 'Outros' } = {}) { extras.comandos.set(nome, fn); if (ajuda) extras.ajuda.push({ secao, linha: `/${nome} · ${ajuda}` }); }
function registrarCallback(prefixo, fn) { extras.callbacks.set(prefixo, fn); }
// Ações que só rodam depois de o Isaac tocar em Confirmar (expiram em 30 min)
const confirmacoes = new Map();
function pedirConfirmacao(texto, executar, { chatId = null, rotulo = 'Confirmar' } = {}) {
  const token = crypto.randomBytes(5).toString('hex');
  confirmacoes.set(token, { executar, expira: Date.now() + 30 * 60000 });
  return enviar(texto, { chatId, botoes: [[{ text: `✅ ${rotulo}`, callback_data: `ok:${token}` }, { text: '✖️ Cancelar', callback_data: `nao:${token}` }]] });
}
let rodando = false;
let offset = 0;
const codigoPareamento = String(crypto.randomInt(100000, 999999));

const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const hhmm = (iso) => { try { return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
const chatPareado = () => String(process.env.TELEGRAM_CHAT_ID || obterConfig('telegram_chat_id') || '').trim();

function configurado() { return Boolean(TOKEN); }

// ---------------- filtro de avisos (14/11/2026, pedido do Isaac: "reduza ao máximo os envios via Telegram") ----------------
// No nível "essencial" (padrão) só passa: resposta a comando ou botão dele, mensagem com botões (espera decisão dele)
// e o que o chamador marca com { essencial: true } (agente parado, lead que quer falar com ele, bloqueio).
// Resumos, "começou", "publicado", confirmações de comentário e relatórios automáticos ficam só no painel e no log.
// Voltar ao volume antigo: /avisos tudo (config telegram_nivel).
const pedidoDoIsaac = new AsyncLocalStorage(); // ligado enquanto se atende um comando ou botão dele
const nivelAvisos = () => (String(obterConfig('telegram_nivel') || '').trim() === 'tudo' ? 'tudo' : 'essencial');
let silenciadas = { dia: '', n: 0 };
function passa({ chatId = null, botoes = null, essencial = false } = {}) {
  if (chatId || botoes || essencial || pedidoDoIsaac.getStore() || nivelAvisos() === 'tudo') return true;
  const dia = new Date().toISOString().slice(0, 10);
  silenciadas = silenciadas.dia === dia ? { dia, n: silenciadas.n + 1 } : { dia, n: 1 };
  return false;
}

function estado() {
  return { configurado: configurado(), pareado: Boolean(chatPareado()), rodando, codigo_pareamento: chatPareado() ? null : codigoPareamento, nivel_avisos: nivelAvisos(), silenciadas_hoje: silenciadas.dia === new Date().toISOString().slice(0, 10) ? silenciadas.n : 0 };
}

async function api(metodo, corpo = {}, timeoutMs = 35000) {
  const r = await fetch(`${API}/${metodo}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(timeoutMs),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`Telegram ${metodo}: ${j.description || r.status}`);
  return j.result;
}

// Envia texto (HTML), quebrando em pedaços de até 3800 caracteres
async function enviar(texto, { botoes = null, chatId = null, essencial = false } = {}) {
  const chat = chatId || chatPareado();
  if (!configurado() || !chat) return false;
  if (!passa({ chatId, botoes, essencial })) return false;
  const partes = [];
  let resto = String(texto);
  while (resto.length > 3800) { const corte = resto.lastIndexOf('\n', 3800) > 1000 ? resto.lastIndexOf('\n', 3800) : 3800; partes.push(resto.slice(0, corte)); resto = resto.slice(corte); }
  partes.push(resto);
  for (let i = 0; i < partes.length; i++) {
    const corpo = { chat_id: chat, text: partes[i], parse_mode: 'HTML', disable_web_page_preview: true };
    if (botoes && i === partes.length - 1) corpo.reply_markup = { inline_keyboard: botoes };
    try { await api('sendMessage', corpo, 15000); } catch (e) { console.error('[telegram] envio falhou:', e.message); return false; }
  }
  return true;
}

// Foto ou vídeo por URL pública (o Telegram baixa direto do link)
async function enviarMidia(tipo, url, legenda = '', { chatId = null, botoes = null, essencial = false } = {}) {
  const chat = chatId || chatPareado();
  if (!configurado() || !chat || !url) return false;
  if (!passa({ chatId, botoes, essencial })) return false;
  const corpo = { chat_id: chat, caption: String(legenda).slice(0, 1000), parse_mode: 'HTML' };
  corpo[tipo === 'video' ? 'video' : 'photo'] = url;
  if (botoes) corpo.reply_markup = { inline_keyboard: botoes };
  try { await api(tipo === 'video' ? 'sendVideo' : 'sendPhoto', corpo, 60000); return true; }
  catch (e) {
    // O Telegram não baixa do CloudFront da Higgsfield ("failed to get HTTP URL content"): baixamos e subimos o arquivo
    try { await enviarArquivo(tipo, url, corpo); return true; }
    catch (e2) { console.error('[telegram] mídia falhou:', e.message, '/', e2.message); return enviar(`${legenda}\n\n${esc(url)}`, { chatId: chat, botoes }); }
  }
}
async function enviarArquivo(tipo, url, corpo) {
  const bin = Buffer.from(await fetch(url, { signal: AbortSignal.timeout(120000) }).then((r) => { if (!r.ok) throw new Error(`download ${r.status}`); return r.arrayBuffer(); }));
  if (bin.length > 49 * 1024 * 1024) throw new Error('arquivo acima de 49 MB');
  const fd = new FormData();
  for (const [k, v] of Object.entries(corpo)) fd.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  fd.delete('video'); fd.delete('photo');
  if (tipo === 'video') fd.set('supports_streaming', 'true');
  fd.set(tipo === 'video' ? 'video' : 'photo', new Blob([bin], { type: tipo === 'video' ? 'video/mp4' : 'image/png' }), tipo === 'video' ? 'video.mp4' : 'imagem.png');
  const r = await fetch(`${API}/${tipo === 'video' ? 'sendVideo' : 'sendPhoto'}`, { method: 'POST', body: fd, signal: AbortSignal.timeout(180000) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`Telegram upload: ${j.description || r.status}`);
  return j.result;
}

// Várias fotos numa mensagem só (álbum de 2 a 10): uma notificação no lugar de uma por foto
async function enviarAlbum(urls, legenda = '', { chatId = null, essencial = false } = {}) {
  const chat = chatId || chatPareado();
  const lista = (urls || []).filter(Boolean).slice(0, 10);
  if (!configurado() || !chat || !lista.length) return false;
  if (!passa({ chatId, essencial })) return false;
  if (lista.length === 1) return enviarMidia('foto', lista[0], legenda, { chatId: chat });
  const media = lista.map((u, i) => ({ type: 'photo', media: u, ...(i === 0 && legenda ? { caption: String(legenda).slice(0, 1000), parse_mode: 'HTML' } : {}) }));
  try { await api('sendMediaGroup', { chat_id: chat, media }, 90000); return true; }
  catch (e) {
    // O Telegram não conseguiu baixar alguma URL: cai para uma foto por vez (que sabe subir o arquivo)
    console.error('[telegram] álbum falhou, mandando uma a uma:', e.message);
    for (const [i, u] of lista.entries()) { try { await enviarMidia('foto', u, `${i + 1}/${lista.length}`, { chatId: chat }); } catch { /* segue com as outras */ } }
    return true;
  }
}

// Arquivo gerado pelo Radar (ex.: o relatório da reunião em HTML), enviado como documento
async function enviarDocumento(nome, conteudo, legenda = '', { chatId = null, tipo = 'text/html', essencial = false } = {}) {
  const chat = chatId || chatPareado();
  if (!configurado() || !chat) return false;
  if (!passa({ chatId, essencial })) return false;
  const fd = new FormData();
  fd.set('chat_id', String(chat));
  if (legenda) { fd.set('caption', String(legenda).slice(0, 1000)); fd.set('parse_mode', 'HTML'); }
  fd.set('document', new Blob([conteudo], { type: `${tipo}; charset=utf-8` }), nome);
  try {
    const r = await fetch(`${API}/sendDocument`, { method: 'POST', body: fd, signal: AbortSignal.timeout(60000) });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(j.description || r.status);
    return true;
  } catch (e) { console.error('[telegram] documento falhou:', e.message); return false; }
}

// Avisos do agente: junta mensagens próximas para não virar spam
let pendentesAviso = [];
let timerAviso = null;
function notificar(texto, { essencial = false } = {}) {
  if (!configurado() || !chatPareado()) return;
  if (!passa({ essencial })) return; // decide na entrada: o envio agrupado abaixo já sai liberado
  pendentesAviso.push(texto);
  if (timerAviso) return;
  timerAviso = setTimeout(async () => {
    const lote = pendentesAviso.splice(0);
    timerAviso = null;
    await enviar(lote.slice(0, 12).join('\n\n') + (lote.length > 12 ? `\n\n(+${lote.length - 12} avisos)` : ''), { essencial: true });
  }, 20000);
}
// Chamado a cada registro de log do agente: só o que merece atenção vai para o celular
function aoRegistrarAgente(nivel, ciclo, texto) {
  const t = String(texto);
  // Essencial: recurso que se desligou sozinho ou sinal de bloqueio/restrição da conta (sempre nível erro)
  if (nivel === 'erro') return notificar(`⚠️ <b>${esc(ciclo)}</b>: ${esc(t.slice(0, 300))}`, { essencial: /DESLIGAD|bloqueio|restri/i.test(t) });
  // Comentários publicados já chegam como confirmação individual; não repetir no aviso agrupado
  if (ciclo === 'confirmacao' || (ciclo === 'comentarios' && /^Respondeu o comentário/.test(t))) return;
  if (/respost|respondeu|DESLIGADO|restri|bloqueio|verificação/i.test(t)) return notificar(`🔔 <b>${esc(ciclo)}</b>: ${esc(t.slice(0, 300))}`);
}

// ---------------- leitura do painel ----------------
function contagem(sql, ...args) { try { return db.prepare(sql).get(...args).n; } catch { return null; } }
function inicioHojeUtc() { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); }

function textoStatus() {
  const s = modulos.agente.status();
  const c = s.config;
  const funil = Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM leads GROUP BY status').all().map((r) => [r.status, r.n]));
  const snap = db.prepare('SELECT seguidores FROM conta_snapshots WHERE seguidores IS NOT NULL ORDER BY data DESC LIMIT 1').get();
  const respostasHoje = contagem("SELECT COUNT(*) n FROM lead_historico WHERE tipo='resposta' AND criado_em >= ?", inicioHojeUtc());
  return [
    `📊 <b>Radar @willprintflow</b> · ${new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`,
    '',
    `🤖 Agente: <b>${esc(c.modo)}</b>${s.ocupado ? ` (ocupado: ${esc(s.ocupado)})` : ''} · janela ${esc(c.janela)}`,
    `🌐 Chrome: ${s.navegador.conectado ? 'conectado' : '<b>desconectado</b>'}${s.conta_logada ? ` · @${esc(s.conta_logada)}` : ''}`,
    `✉️ DMs hoje: <b>${s.enviados_hoje}/${s.teto_frio_hoje ?? c.max_dia}</b> · fila: ${s.fila.PENDENTE} p/ aprovar, ${s.fila.APROVADO} aprovadas`,
    `💬 Respostas registradas hoje: ${respostasHoje ?? 0}`,
    `❤️ Curtidas: ${s.curtidas_hoje ?? 0}/${c.curtir_max_dia} · 💭 Comentários: ${s.comentarios_hoje ?? 0}/${c.comentar_max_dia} · ${Number(c.engajar) === 1 ? 'engajar ligado' : 'engajar <b>desligado</b>'}`,
    `➕ Seguidos hoje: ${s.seguidos_hoje ?? 0}/${c.seguir_max_dia} · ${Number(c.seguir) === 1 ? 'seguir ligado' : 'seguir <b>desligado</b>'}`,
    '',
    `👥 Seguidores: ${snap ? snap.seguidores : '?'}`,
    `🎯 Funil: novo ${funil.NOVO || 0} · contatado ${funil.CONTATADO || 0} · respondeu ${funil.RESPONDEU || 0} · trial ${funil.TRIAL || 0} · cliente ${funil.CLIENTE || 0}`,
  ].join('\n');
}

function textoFila() {
  const itens = db.prepare("SELECT id, username, tipo, status, substr(texto,1,160) texto FROM envios WHERE status IN ('PENDENTE','APROVADO') ORDER BY CASE status WHEN 'PENDENTE' THEN 0 ELSE 1 END, id LIMIT 15").all();
  if (!itens.length) return { texto: '📭 Fila vazia: nenhuma DM pendente ou aprovada.', botoes: null };
  const linhas = itens.map((e) => `<b>#${e.id}</b> ${e.status === 'PENDENTE' ? '🟡' : '🟢'} @${esc(e.username)} (${esc(e.tipo)})\n<i>${esc(e.texto)}…</i>`);
  const botoes = itens.filter((e) => e.status === 'PENDENTE').slice(0, 8).map((e) => [
    { text: `✅ Aprovar #${e.id}`, callback_data: `aprovar:${e.id}` }, { text: `✖️ Cancelar #${e.id}`, callback_data: `cancelar:${e.id}` },
  ]);
  return { texto: `📬 <b>Fila de DMs</b> (🟡 pendente · 🟢 aprovada)\n\n${linhas.join('\n\n')}`, botoes: botoes.length ? botoes : null };
}

function textoRespostas() {
  const itens = db.prepare(`SELECT l.username, l.nome, l.status, l.proximo_passo,
      (SELECT texto FROM lead_historico h WHERE h.lead_id=l.id AND h.tipo IN ('resposta','nota') ORDER BY h.id DESC LIMIT 1) AS ultima
    FROM leads l WHERE l.status IN ('RESPONDEU','TRIAL','CLIENTE') ORDER BY l.atualizado_em DESC LIMIT 10`).all();
  if (!itens.length) return '💬 Nenhum lead respondeu ainda.';
  return '💬 <b>Leads que responderam</b>\n\n' + itens.map((l) => `<b>@${esc(l.username)}</b> · ${esc(l.status)}\n${esc(String(l.ultima || '').slice(0, 220))}\n➡️ ${esc(l.proximo_passo || 'sem próximo passo')}`).join('\n\n');
}

function textoEngajamento() {
  const itens = db.prepare('SELECT username, tipo, status, texto, erro, criado_em, permalink FROM engajamentos WHERE criado_em >= ? ORDER BY id DESC LIMIT 20').all(inicioHojeUtc());
  if (!itens.length) return '❤️ Nenhuma curtida ou comentário hoje.';
  return '❤️ <b>Engajamento de hoje</b>\n\n' + itens.map((e) => `${hhmm(e.criado_em)} ${e.tipo === 'comentario' ? '💭' : '❤️'} @${esc(e.username)} ${e.status === 'OK' ? '' : `(${esc(e.status)})`}${e.texto ? `\n<i>${esc(e.texto)}</i>` : ''}${e.status === 'ERRO' && e.erro ? `\n⚠️ ${esc(e.erro.slice(0, 120))}` : ''}`).join('\n');
}

function textoPublicacoes() {
  const itens = db.prepare(`SELECT p.id, p.tipo, p.status, p.permalink, p.publicado_em, p.tiktok_status, substr(p.legenda,1,70) legenda,
      m.alcance, m.visualizacoes, m.curtidas, m.comentarios
    FROM publicacoes p LEFT JOIN midias m ON m.id = p.media_id ORDER BY p.id DESC LIMIT 8`).all();
  if (!itens.length) return '🎬 Nenhuma publicação registrada.';
  return '🎬 <b>Últimas publicações</b>\n\n' + itens.map((p) => `<b>#${p.id}</b> ${esc(p.tipo)} · ${esc(p.status)}${p.tiktok_status ? ` · TikTok ${esc(p.tiktok_status)}` : ''}\n${esc(String(p.legenda || '').replace(/\s+/g, ' '))}\n👁 ${p.visualizacoes ?? '-'} views · alcance ${p.alcance ?? '-'} · ❤️ ${p.curtidas ?? '-'} · 💬 ${p.comentarios ?? '-'}${p.permalink ? `\n${esc(p.permalink)}` : ''}`).join('\n\n');
}

function textoLog() {
  return '🧾 <b>Últimos registros do agente</b>\n\n' + modulos.agente.logRecente(12).map((l) => `${hhmm(l.criado_em)} ${l.nivel === 'erro' ? '⚠️' : '·'} <b>${esc(l.ciclo)}</b> ${esc(String(l.texto).slice(0, 180))}`).join('\n');
}

const AJUDA = [
  '🤖 <b>Radar @willprintflow · comandos</b>',
  '',
  '<b>Acompanhar</b>',
  '/status · visão geral do agente e do funil',
  '/fila · DMs pendentes e aprovadas (com botões)',
  '/respostas · leads que responderam',
  '/engajamento · curtidas e comentários de hoje',
  '/publicacoes · últimos Reels e métricas',
  '/relatorio · relatório dos últimos 7 dias',
  '/log · últimos registros do agente',
  '/avisos · [essencial|tudo] quanto o Radar escreve aqui sozinho',
  '',
  '<b>Comandar</b>',
  '/piloto · agente autônomo (envia sozinho)',
  '/copiloto · agente só prepara, você aprova',
  '/pausar · desliga o agente',
  '/aprovartodos · aprova todas as DMs pendentes',
  '/engajar_on · /engajar_off · curtidas e comentários',
  '/seguir_on · /seguir_off · seguir leads',
  '/comentarios_on · /comentarios_off · responder comentários dos nossos posts',
  '/interacao · situação da rotina de curtir, comentar, seguir e responder',
  '/coletar · coleta completa do Instagram agora',
  '',
  '<b>Conversar</b>',
  'Escreva qualquer coisa (ex.: "o que funcionou essa semana?" ou "ideias de Reels para sexta") e a IA responde com os dados do painel.',
].join('\n');

// ---------------- comandos ----------------
const COMANDOS_EXECUTAVEIS = ['piloto', 'copiloto', 'pausar', 'aprovartodos', 'engajar_on', 'engajar_off', 'seguir_on', 'seguir_off', 'coletar'];

function ajudaCompleta() {
  const secoes = {};
  for (const a of extras.ajuda) (secoes[a.secao] = secoes[a.secao] || []).push(a.linha);
  return AJUDA + Object.entries(secoes).map(([s, linhas]) => `\n\n<b>${esc(s)}</b>\n${linhas.join('\n')}`).join('');
}

async function executarComando(cmd, chatId, args = '') {
  const ag = modulos.agente;
  if (extras.comandos.has(cmd)) return extras.comandos.get(cmd)({ chatId, args: String(args || '').trim() });
  switch (cmd) {
    case 'start': case 'ajuda': case 'help': return enviar(ajudaCompleta(), { chatId });
    case 'status': return enviar(textoStatus(), { chatId });
    case 'fila': { const f = textoFila(); return enviar(f.texto, { botoes: f.botoes, chatId }); }
    case 'respostas': return enviar(textoRespostas(), { chatId });
    case 'engajamento': return enviar(textoEngajamento(), { chatId });
    case 'publicacoes': return enviar(textoPublicacoes(), { chatId });
    case 'log': return enviar(textoLog(), { chatId });
    case 'relatorio': {
      const md = modulos.relatorio.paraMarkdown(modulos.relatorio.gerar(7));
      return enviar(esc(md.replace(/\*\*/g, '').replace(/^#+\s*/gm, '').replace(/^\|?-{3,}.*$/gm, '')), { chatId });
    }
    case 'piloto': {
      const c = ag.definirPiloto(true, 'Telegram');
      return enviar(`✅ Piloto automático <b>ligado</b>, dentro da janela ${esc(c.janela)}:\n✉️ DMs e réplicas (até ${c.max_dia}/dia)\n❤️ curtir (${c.curtir_max_dia}/dia) e 💭 comentar posts de makers (${c.comentar_max_dia}/dia)\n➕ seguir leads e quem a gente engaja (${c.seguir_max_dia}/dia)\n💬 responder comentários dos nossos posts (${c.responder_max_dia}/dia)`, { chatId });
    }
    case 'copiloto': ag.definirPiloto(false, 'Telegram'); return enviar('✅ Modo <b>copiloto</b>: o agente prepara DMs e espera sua aprovação. Curtir, comentar e responder comentários ficam pausados; seguir continua.', { chatId });
    case 'pausar': ag.salvarCfg({ modo: 'desligado' }, 'Telegram'); ag.registrar('info', 'telegram', 'Isaac pausou o agente pelo Telegram'); return enviar('⏸ Agente <b>pausado</b>. Use /piloto ou /copiloto para voltar.', { chatId });
    case 'aprovartodos': { const r = ag.aprovarTodos(); return enviar(`✅ ${r.aprovados} DM(s) aprovada(s).`, { chatId }); }
    case 'engajar_on': ag.salvarCfg({ engajar: 1 }, 'Telegram'); return enviar('✅ Curtidas e comentários <b>ligados</b>.', { chatId });
    case 'engajar_off': ag.salvarCfg({ engajar: 0 }, 'Telegram'); return enviar('⏸ Curtidas e comentários <b>desligados</b>.', { chatId });
    case 'seguir_on': ag.salvarCfg({ seguir: 1 }, 'Telegram'); return enviar('✅ Seguir leads <b>ligado</b>.', { chatId });
    case 'seguir_off': ag.salvarCfg({ seguir: 0 }, 'Telegram'); return enviar('⏸ Seguir leads <b>desligado</b>.', { chatId });
    case 'comentarios_on': ag.salvarCfg({ responder_comentarios: 1 }, 'Telegram'); return enviar('✅ Responder comentários dos nossos posts <b>ligado</b> (até 20 por dia, pela IA).', { chatId });
    case 'comentarios_off': ag.salvarCfg({ responder_comentarios: 0 }, 'Telegram'); return enviar('⏸ Responder comentários dos nossos posts <b>desligado</b>.', { chatId });
    case 'interacao': {
      const c = ag.obterCfg();
      const on = (v) => (Number(v) === 1 ? '🟢 ligado' : '⚪ desligado');
      return enviar([
        '🤝 <b>Rotina de interação</b>',
        `❤️ Curtir e comentar posts de makers: ${on(c.engajar)} · ${c.curtir_max_dia} curtidas e ${c.comentar_max_dia} comentários por dia`,
        `➕ Seguir junto com o engajamento: ${on(c.seguir_ao_engajar)} · seguir leads: ${on(c.seguir)} · até ${c.seguir_max_dia} por dia`,
        `💬 Responder comentários nos nossos posts: ${on(c.responder_comentarios)} · até ${c.responder_max_dia} por dia`,
        '',
        'Ligar tudo: /engajar_on · /seguir_on · /comentarios_on',
      ].join('\n'), { chatId });
    }
    case 'coletar': {
      await enviar('⏳ Coleta completa iniciada. Aviso quando terminar.', { chatId });
      try { const r = await modulos.coleta.executar('completa'); return enviar(`✅ Coleta #${r.id}: ${esc(r.status)}.`, { chatId }); }
      catch (e) { return enviar(`⚠️ Coleta falhou: ${esc(e.message)}`, { chatId }); }
    }
    case 'avisos': {
      const a = String(args || '').trim().toLowerCase();
      if (a === 'tudo' || a === 'essencial') definirConfig('telegram_nivel', a);
      else if (a) return enviar('Use: /avisos essencial ou /avisos tudo', { chatId });
      const e = estado();
      return enviar(e.nivel_avisos === 'tudo'
        ? '🔔 Avisos: <b>tudo</b>. Chegam resumos, andamento, confirmações e relatórios. Para reduzir: /avisos essencial'
        : `🔕 Avisos: <b>só o essencial</b>. Chega o que espera decisão sua (botões), agente parado, lead que quer falar com você e bloqueio da conta. O resto fica no painel e nos comandos (/status, /respostas, /log, /relatorio_semanal, /gargalo). Hoje ${e.silenciadas_hoje} aviso(s) não foram enviados.\nPara voltar: /avisos tudo`, { chatId });
    }
    default: return enviar(`Não conheço /${esc(cmd)}. Envie /ajuda para ver os comandos.`, { chatId });
  }
}

// ---------------- conversa com a IA ----------------
function historico() { try { return JSON.parse(obterConfig('telegram_historico') || '[]'); } catch { return []; } }
function guardarHistorico(h) { definirConfig('telegram_historico', JSON.stringify(h.slice(-12))); }

const ESQUEMA_CONVERSA = {
  type: 'object',
  properties: {
    resposta: { type: 'string', description: 'Resposta ao Isaac em português do Brasil, direta, até 1500 caracteres, sem markdown' },
    comando_sugerido: { type: 'string', enum: ['nenhum', ...COMANDOS_EXECUTAVEIS], description: 'Um comando do bot que faria sentido executar agora, ou "nenhum"' },
  },
  required: ['resposta', 'comando_sugerido'],
  additionalProperties: false,
};

async function conversar(texto, chatId) {
  if (!modulos.ia.disponivel()) return enviar(`A IA está indisponível: ${esc(modulos.ia.motivoIndisponivel())}\nUse /ajuda para os comandos.`, { chatId });
  const h = historico();
  const semana = db.prepare("SELECT SUM(alcance) alcance, SUM(visualizacoes) views, SUM(visitas_perfil) visitas, SUM(cliques_site) cliques FROM conta_snapshots WHERE data >= date('now','-7 day')").get();
  const contexto = {
    status: textoStatus().replace(/<[^>]+>/g, ''),
    semana_instagram: semana,
    publicacoes: textoPublicacoes().replace(/<[^>]+>/g, '').slice(0, 1200),
    respostas: textoRespostas().replace(/<[^>]+>/g, '').slice(0, 700),
    log_agente: modulos.agente.logRecente(8).map((l) => `${l.criado_em.slice(5, 16)} ${l.nivel} ${l.ciclo}: ${String(l.texto).slice(0, 120)}`),
  };
  await api('sendChatAction', { chat_id: chatId, action: 'typing' }, 10000).catch(() => {});
  let r;
  try {
    r = await modulos.ia.gerarJson({
      system: 'Você é o copiloto de marketing e vendas do WilPrintFlow (SaaS de gestão para quem vive de impressão 3D) e conversa com o Isaac, fundador, pelo Telegram. Use os dados do painel do Radar Instagram fornecidos. Seja prático: diga o que os números mostram, o que fazer e por quê. Não invente dados que não estão no contexto. Você não executa nada sozinho: no máximo sugere UM comando do bot, que só roda se o Isaac tocar no botão.',
      prompt: `Contexto atual do painel (JSON):\n${JSON.stringify(contexto)}\n\nConversa recente:\n${h.slice(-6).map((m) => `${m.de}: ${m.texto}`).join('\n')}\n\nIsaac: ${texto}`,
      schema: ESQUEMA_CONVERSA,
      maxTokens: 1000,
      effort: 'low', // era medium; corte de custo de 02/10/2026 (contexto também encolheu pela metade)
    });
  } catch (e) { return enviar(`⚠️ A IA não respondeu: ${esc(e.message)}`, { chatId }); }
  h.push({ de: 'Isaac', texto: String(texto).slice(0, 800) }, { de: 'Copiloto', texto: String(r.resposta).slice(0, 1200) });
  guardarHistorico(h);
  const botoes = r.comando_sugerido && r.comando_sugerido !== 'nenhum' ? [[{ text: `▶️ Executar /${r.comando_sugerido}`, callback_data: `cmd:${r.comando_sugerido}` }]] : null;
  return enviar(esc(r.resposta), { botoes, chatId });
}

// ---------------- botões ----------------
async function tratarCallback(q) {
  const chatId = String(q.message && q.message.chat && q.message.chat.id);
  await api('answerCallbackQuery', { callback_query_id: q.id }, 10000).catch(() => {});
  if (chatId !== chatPareado()) return;
  const [acao, valor] = String(q.data || '').split(':');
  if (acao === 'ok' || acao === 'nao') {
    const c = confirmacoes.get(valor); confirmacoes.delete(valor);
    if (acao === 'nao') return enviar('✖️ Cancelado. Nada foi feito.', { chatId });
    if (!c || c.expira < Date.now()) return enviar('⌛ Essa confirmação expirou. Envie o comando de novo.', { chatId });
    try { return await c.executar(); } catch (e) { return enviar(`⚠️ Falhou: ${esc(e.message)}`, { chatId }); }
  }
  if (extras.callbacks.has(acao)) {
    try { return await extras.callbacks.get(acao)({ chatId, valor }); } catch (e) { return enviar(`⚠️ Falhou: ${esc(e.message)}`, { chatId }); }
  }
  if (acao === 'cmd' && COMANDOS_EXECUTAVEIS.includes(valor)) return executarComando(valor, chatId);
  if (acao === 'aprovar' || acao === 'cancelar') {
    const novo = acao === 'aprovar' ? 'APROVADO' : 'CANCELADO';
    const r = db.prepare("UPDATE envios SET status=?, erro=NULL WHERE id=? AND status IN ('PENDENTE','APROVADO')").run(novo, Number(valor));
    if (r.changes && novo === 'CANCELADO') {
      const e = db.prepare('SELECT lead_id FROM envios WHERE id=?').get(Number(valor));
      if (e && e.lead_id) db.prepare('UPDATE leads SET proximo_passo=?, atualizado_em=? WHERE id=?').run('DM cancelada pelo Isaac (Telegram)', agora(), e.lead_id);
    }
    return enviar(r.changes ? `${acao === 'aprovar' ? '✅ Aprovada' : '✖️ Cancelada'}: DM #${valor}.` : `A DM #${valor} não está mais pendente.`, { chatId });
  }
}

// ---------------- mensagens ----------------
// Baixa o vídeo pela Bot API (limite 20 MB) e registra em clipes; a publicação vem por /publicar_clipe
async function receberClipe(m, midia, chatId) {
  const fs = require('node:fs'); const path = require('node:path');
  const { db, agora } = require('./db');
  try {
    if (midia.file_size && midia.file_size > 20 * 1024 * 1024) return enviar(`⚠️ Vídeo com ${Math.round(midia.file_size / 1048576)} MB: o Telegram só me deixa baixar até 20 MB. Envie como vídeo (não como arquivo) para ele comprimir, ou um trecho mais curto.`, { chatId });
    const info = await api('getFile', { file_id: midia.file_id });
    const dir = path.join(__dirname, '..', 'dados', 'clipes'); fs.mkdirSync(dir, { recursive: true });
    const nome = `clipe-${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}.mp4`;
    const destino = path.join(dir, nome);
    const bin = Buffer.from(await fetch(`https://api.telegram.org/file/bot${TOKEN}/${info.file_path}`, { signal: AbortSignal.timeout(180000) }).then((r) => { if (!r.ok) throw new Error(`download ${r.status}`); return r.arrayBuffer(); }));
    fs.writeFileSync(destino, bin);
    const r = db.prepare('INSERT INTO clipes(arquivo, descricao, tamanho, duracao, telegram_file_id, criado_em) VALUES(?,?,?,?,?,?)').run(destino, String(m.caption || '').trim(), bin.length, midia.duration || null, midia.file_id, agora());
    const id = Number(r.lastInsertRowid);
    return enviar(`🎥 <b>Clipe #${id} guardado</b> (${Math.round(bin.length / 1048576 * 10) / 10} MB${midia.duration ? `, ${midia.duration} s` : ''})${m.caption ? `
"${esc(m.caption)}"` : ''}

Para publicar: <code>/publicar_clipe ${id} legenda do Instagram</code> (a prévia vem com os botões). Lista: /clipes`, { chatId });
  } catch (e) {
    return enviar(`⚠️ Não consegui guardar o vídeo: ${esc(e.message)}`, { chatId });
  }
}

async function tratarMensagem(m) {
  const chatId = String(m.chat.id);
  const texto = String(m.text || '').trim();
  // Vídeo enviado pelo Isaac (clipe real das impressoras): guarda para virar publicação
  const midia = m.video || (m.document && /^video\//.test(m.document.mime_type || '') ? m.document : null) || m.video_note || null;
  if (midia && chatId === chatPareado()) return receberClipe(m, midia, chatId);
  if (!texto) return;
  const pareado = chatPareado();
  if (!pareado) {
    const mt = texto.match(/^\/parear(?:@\w+)?\s+(\d{6})$/);
    if (mt && mt[1] === codigoPareamento) {
      definirConfig('telegram_chat_id', chatId);
      console.log(`[telegram] chat ${chatId} pareado`);
      return enviar(`✅ Pareado! Este chat agora controla o Radar.\n\n${ajudaCompleta()}`, { chatId });
    }
    return enviar('🔒 Bot do Radar WilPrintFlow. Para usar, envie /parear seguido do código de 6 dígitos que aparece no painel do Radar.', { chatId });
  }
  if (chatId !== pareado) return; // ignora qualquer outro chat
  const cmd = texto.match(/^\/([a-z_0-9]+)(?:@\w+)?\s*([\s\S]*)$/i);
  try {
    if (cmd) return await executarComando(cmd[1].toLowerCase(), chatId, cmd[2]);
    return await conversar(texto, chatId);
  } catch (e) { return enviar(`⚠️ Erro: ${esc(e.message)}`, { chatId }); }
}

// ---------------- resumos automáticos ----------------
function resumoDoPeriodo(rotulo) {
  const desde = new Date(Date.now() - 6 * 3600000).toISOString();
  const respostas = db.prepare(`SELECT l.username, h.texto FROM lead_historico h JOIN leads l ON l.id=h.lead_id WHERE h.tipo='resposta' AND h.criado_em >= ? ORDER BY h.id DESC LIMIT 8`).all(desde);
  const dms = contagem("SELECT COUNT(*) n FROM envios WHERE status='ENVIADO' AND enviado_em >= ?", desde);
  const eng = db.prepare("SELECT tipo, COUNT(*) n FROM engajamentos WHERE status='OK' AND criado_em >= ? GROUP BY tipo").all(desde);
  const erros = contagem("SELECT COUNT(*) n FROM agente_log WHERE nivel='erro' AND criado_em >= ?", desde);
  return [
    `🗓 <b>Resumo da ${rotulo}</b> (últimas 6 horas)`,
    '',
    respostas.length ? `💬 <b>Respostas novas</b>\n${respostas.map((r) => `• @${esc(r.username)}: ${esc(String(r.texto).slice(0, 160))}`).join('\n')}` : '💬 Nenhuma resposta nova de lead.',
    `✉️ DMs enviadas: ${dms ?? 0}`,
    `❤️ ${eng.map((e) => `${e.n} ${e.tipo === 'comentario' ? 'comentários' : 'curtidas'}`).join(' · ') || 'sem engajamento'}`,
    erros ? `⚠️ ${erros} erro(s) no agente: use /log` : '✅ Sem erros no agente.',
    '',
    textoStatus(),
  ].join('\n');
}
function verificarResumos() {
  if (nivelAvisos() !== 'tudo') return; // resumos de manhã, tarde e noite só no nível "tudo" (/status mostra o mesmo)
  const d = new Date();
  const agoraHm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const hoje = d.toISOString().slice(0, 10);
  for (const h of HORARIOS_RESUMO) {
    if (agoraHm < h) continue;
    const chave = `telegram_resumo_${hoje}_${h}`;
    if (obterConfig(chave)) continue;
    const [hh, mm] = h.split(':').map(Number);
    const alvo = new Date(d); alvo.setHours(hh, mm, 0, 0);
    definirConfig(chave, agora());
    if (Date.now() - alvo.getTime() > 45 * 60000) continue; // servidor estava fora nesse horário: não manda atrasado
    const rotulo = hh < 12 ? 'manhã' : hh < 18 ? 'tarde' : 'noite';
    enviar(resumoDoPeriodo(rotulo)).catch(() => {});
  }
}

// ---------------- laço ----------------
async function laco() {
  while (rodando) {
    try {
      const updates = await api('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] }, 35000);
      for (const u of updates) {
        offset = u.update_id + 1;
        // Tudo o que nasce de um comando ou botão dele passa pelo filtro de avisos (ele pediu)
        if (u.message) await pedidoDoIsaac.run(true, () => tratarMensagem(u.message));
        else if (u.callback_query) await pedidoDoIsaac.run(true, () => tratarCallback(u.callback_query));
      }
    } catch (e) {
      if (!/aborted|timeout/i.test(e.message)) console.error('[telegram]', e.message);
      await dormir(5000);
    }
  }
}

function iniciar(deps) {
  modulos = deps;
  if (!configurado()) { console.log('  Telegram: desligado (defina TELEGRAM_BOT_TOKEN no .env)'); return; }
  if (rodando) return;
  rodando = true;
  laco();
  setInterval(verificarResumos, 60000).unref();
  if (chatPareado()) { console.log('  Telegram: ligado e pareado'); enviar('🟢 Radar iniciado nesta máquina. Envie /status.').catch(() => {}); }
  else console.log(`  Telegram: ligado, aguardando pareamento. Envie ao bot: /parear ${codigoPareamento}`);
}

module.exports = { iniciar, enviar, enviarMidia, enviarAlbum, enviarDocumento, notificar, aoRegistrarAgente, estado, configurado, registrarComando, registrarCallback, pedirConfirmacao, esc, chatPareado };
