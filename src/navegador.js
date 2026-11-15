'use strict';
// ============================================================
// Navegador - controla um Chrome dedicado pelo Chrome DevTools Protocol
// (sem Playwright/Puppeteer: só node:child_process + WebSocket nativo).
//
// O Chrome abre com um perfil próprio em dados/chrome-agente; o Isaac faz
// login no Instagram uma única vez nessa janela e a sessão fica salva.
// O agente usa esta janela para: ler o autor de um post, abrir o Direct,
// enviar DMs e ler respostas — a Graph API não inicia conversas.
// ============================================================
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const ponte = require('./ponte');

const PORTA = Number(process.env.CHROME_CDP_PORTA || 9333);
const PERFIL = process.env.CHROME_PERFIL || path.join(__dirname, '..', 'dados', 'chrome-agente');
// Modo padrão: 'extensao' (Chrome comum + extensão em extensao/, invisível ao anti-bot do Instagram).
// 'cdp' usa a porta de depuração — o Instagram detecta e força reCAPTCHA; mantido só como reserva.
const MODO = (process.env.CHROME_MODO || 'extensao').toLowerCase();
const EXTENSAO_DIR = path.join(__dirname, '..', 'extensao');
const usarPonte = () => MODO !== 'cdp';
const CANDIDATOS_CHROME = [
  process.env.CHROME_EXE,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

class ErroNavegador extends Error {
  constructor(m) { super(m); this.name = 'ErroNavegador'; }
}

function chromeExe() {
  return CANDIDATOS_CHROME.find((p) => { try { return fs.existsSync(p); } catch { return false; } }) || null;
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------
// Cliente CDP (uma conexão ao navegador + uma sessão anexada à aba do agente)
// ---------------------------------------------------------------
let ws = null;
let proximoId = 1;
const pendentes = new Map();
const ouvintes = new Set();
let sessaoId = null;
let alvoId = null;
let processo = null;

async function httpJson(caminho) {
  const r = await fetch(`http://127.0.0.1:${PORTA}${caminho}`, { signal: AbortSignal.timeout(3000) });
  if (!r.ok) throw new ErroNavegador(`CDP HTTP ${r.status} em ${caminho}`);
  return r.json();
}

async function chromeRespondendo() {
  try { await httpJson('/json/version'); return true; } catch { return false; }
}

// Modo extensão: abre o Chrome comum (sem depuração) carregando a extensão e espera ela fazer contato
let ultimoSpawnExtensao = 0;
async function abrirComExtensao({ url, visivel }) {
  if (ponte.ativa()) return { reutilizado: true, via: 'extensao' };
  // Modo 'sessao': usa o Chrome normal do Isaac, já logado, com a extensão instalada nele.
  // Nunca abre um Chrome separado (o perfil dedicado caía em loop de captcha no Instagram,
  // e o Chrome 137+ ignora --load-extension, então a extensão nem carregava ali).
  if (MODO === 'sessao') {
    for (let i = 0; i < 10; i++) { if (ponte.ativa()) return { reutilizado: true, via: 'sessao' }; await dormir(500); }
    throw new ErroNavegador('A extensão do Radar não está conectada no seu Chrome normal. Abra o Chrome, vá em chrome://extensions, ligue "Modo do desenvolvedor", clique em "Carregar sem compactação" e escolha a pasta instagram-radar/extensao. O Chrome precisa ficar aberto e logado na @willprintflow.');
  }
  const exe = chromeExe();
  if (!exe) throw new ErroNavegador('Chrome não encontrado. Defina CHROME_EXE no .env com o caminho do chrome.exe.');
  if (Date.now() - ultimoSpawnExtensao > 10 * 60000) {
    ultimoSpawnExtensao = Date.now();
    fs.mkdirSync(PERFIL, { recursive: true });
    const args = [`--user-data-dir=${PERFIL}`, `--load-extension=${EXTENSAO_DIR}`, '--no-first-run', '--no-default-browser-check',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--window-size=1280,900', '--lang=pt-BR'];
    if (!visivel) args.push('--window-position=-32000,-32000');
    args.push(url);
    processo = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false });
    processo.unref();
  }
  for (let i = 0; i < 40; i++) { if (ponte.ativa()) return { reutilizado: false, via: 'extensao' }; await dormir(500); }
  throw new ErroNavegador('A extensão do Radar não conectou. Nesse Chrome abra chrome://extensions, ligue "Modo do desenvolvedor", clique em "Carregar sem compactação" e escolha a pasta instagram-radar/extensao. Depois clique em "Abrir Chrome do agente" de novo.');
}

// Abre o Chrome dedicado (se ainda não estiver aberto) e conecta ao WebSocket
async function abrir({ url = 'https://www.instagram.com/direct/inbox/', visivel = true } = {}) {
  if (usarPonte()) return abrirComExtensao({ url, visivel });
  if (ws && ws.readyState === 1 && sessaoId) return { reutilizado: true };
  if (!(await chromeRespondendo())) {
    const exe = chromeExe();
    if (!exe) throw new ErroNavegador('Chrome não encontrado. Defina CHROME_EXE no .env com o caminho do chrome.exe.');
    fs.mkdirSync(PERFIL, { recursive: true });
    const args = [
      `--remote-debugging-port=${PORTA}`, `--user-data-dir=${PERFIL}`,
      '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
      '--window-size=1280,900', '--lang=pt-BR',
    ];
    if (!visivel) args.push('--window-position=-32000,-32000');
    args.push(url);
    processo = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false });
    processo.unref();
    for (let i = 0; i < 40 && !(await chromeRespondendo()); i++) await dormir(500);
    if (!(await chromeRespondendo())) throw new ErroNavegador('O Chrome abriu mas não respondeu na porta de depuração.');
  }
  const versao = await httpJson('/json/version');
  await conectar(versao.webSocketDebuggerUrl);
  await anexarAba(url);
  return { reutilizado: false };
}

function conectar(urlWs) {
  return new Promise((resolve, reject) => {
    if (ws && ws.readyState === 1) return resolve();
    ws = new WebSocket(urlWs);
    ws.addEventListener('open', () => resolve());
    ws.addEventListener('error', (e) => reject(new ErroNavegador(`Falha no WebSocket do Chrome: ${e.message || 'erro'}`)));
    ws.addEventListener('close', () => { ws = null; sessaoId = null; alvoId = null; for (const p of pendentes.values()) p.reject(new ErroNavegador('Conexão com o Chrome encerrada')); pendentes.clear(); });
    ws.addEventListener('message', (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && pendentes.has(msg.id)) {
        const p = pendentes.get(msg.id); pendentes.delete(msg.id);
        if (msg.error) p.reject(new ErroNavegador(`CDP ${p.metodo}: ${msg.error.message}`)); else p.resolve(msg.result);
      } else if (msg.method) {
        for (const fn of ouvintes) { try { fn(msg); } catch { /* ignora */ } }
      }
    });
  });
}

function enviar(metodo, params = {}, { comSessao = true, timeoutMs = 30000 } = {}) {
  if (!ws || ws.readyState !== 1) return Promise.reject(new ErroNavegador('Chrome não conectado'));
  const id = proximoId++;
  const msg = { id, method: metodo, params };
  if (comSessao && sessaoId) msg.sessionId = sessaoId;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { pendentes.delete(id); reject(new ErroNavegador(`Tempo esgotado em ${metodo}`)); }, timeoutMs);
    pendentes.set(id, { metodo, resolve: (r) => { clearTimeout(t); resolve(r); }, reject: (e) => { clearTimeout(t); reject(e); } });
    ws.send(JSON.stringify(msg));
  });
}

// Anexa à aba do agente (reaproveita uma aba do Instagram ou cria uma)
async function anexarAba(url) {
  const { targetInfos } = await enviar('Target.getTargets', {}, { comSessao: false });
  let alvo = targetInfos.find((t) => t.type === 'page' && /instagram\.com|ig\.me/.test(t.url))
    || targetInfos.find((t) => t.type === 'page' && !t.url.startsWith('devtools'));
  if (!alvo) {
    const { targetId } = await enviar('Target.createTarget', { url }, { comSessao: false });
    alvo = { targetId };
  }
  alvoId = alvo.targetId;
  const { sessionId } = await enviar('Target.attachToTarget', { targetId: alvoId, flatten: true }, { comSessao: false });
  sessaoId = sessionId;
  axPronto = false; // domínios DOM/Accessibility são por sessão
  // Só Page.enable (para o evento de load). NÃO chamar Runtime.enable: é o sinal clássico que
  // sistemas anti-bot (inclusive o do Instagram) usam para detectar automação e forçar reCAPTCHA.
  await enviar('Page.enable');
}

async function fechar() {
  try { if (ws && ws.readyState === 1) ws.close(); } catch { /* ignora */ }
  ws = null; sessaoId = null; alvoId = null;
}

// ---------------------------------------------------------------
// Primitivas de página
// ---------------------------------------------------------------
const ehNavegacao = (e) => /navigated or closed|Cannot find context|Execution context was destroyed/i.test(e && e.message);
async function avaliar(expressao, { timeoutMs = 30000, tentativas = 3 } = {}) {
  let r;
  for (let i = 0; ; i++) {
    try {
      r = await enviar('Runtime.evaluate', { expression: expressao, awaitPromise: true, returnByValue: true, userGesture: true }, { timeoutMs });
      break;
    } catch (e) {
      // a página navegou no meio (ig.me redireciona; a SPA troca de rota): espera e tenta de novo
      if (ehNavegacao(e) && i < tentativas - 1) { await dormir(800); continue; }
      throw e;
    }
  }
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    const texto = (d.exception && (d.exception.description || d.exception.value)) || d.text || 'erro na página';
    throw new ErroNavegador(String(texto).split('\n')[0]);
  }
  return r.result ? r.result.value : undefined;
}

async function navegar(url, { esperarMs = 2500 } = {}) {
  await enviar('Page.navigate', { url });
  // espera o load (ou 15 s) e um respiro para a SPA do Instagram montar
  await new Promise((resolve) => {
    const t = setTimeout(() => { ouvintes.delete(fn); resolve(); }, 15000);
    const fn = (msg) => { if (msg.method === 'Page.loadEventFired' && msg.sessionId === sessaoId) { clearTimeout(t); ouvintes.delete(fn); resolve(); } };
    ouvintes.add(fn);
  });
  await dormir(esperarMs);
  // aguarda a URL estabilizar: ig.me redireciona e a SPA do Instagram ainda troca de rota depois do load
  let anterior = null;
  for (let i = 0; i < 12; i++) {
    let atual;
    try { atual = await avaliar('location.href + "|" + document.readyState'); }
    catch (e) { if (ehNavegacao(e)) { await dormir(600); continue; } throw e; }
    if (atual === anterior && /\|complete$/.test(atual)) break;
    anterior = atual;
    await dormir(600);
  }
  return avaliar('location.href');
}

async function urlAtual() { return avaliar('location.href'); }

// ---------------------------------------------------------------
// Árvore de acessibilidade (papéis e nomes são estáveis; classes CSS do Instagram não são)
// ---------------------------------------------------------------
const PAPEIS_INTERATIVOS = new Set(['textbox', 'button', 'link', 'combobox', 'checkbox', 'menuitem', 'tab', 'option', 'searchbox', 'switch', 'radio']);
let axPronto = false;
async function prepararAx() {
  if (axPronto) return;
  await enviar('DOM.enable');
  await enviar('Accessibility.enable');
  axPronto = true;
}

// Lista plana de nós {role, name, backendId}; por padrão só os interativos
async function snapshot({ apenasInterativos = true } = {}) {
  await prepararAx();
  const { nodes } = await enviar('Accessibility.getFullAXTree', {}, { timeoutMs: 20000 });
  const lista = [];
  for (const n of nodes || []) {
    if (n.ignored || !n.role) continue;
    const role = String(n.role.value || '');
    if (apenasInterativos && !PAPEIS_INTERATIVOS.has(role)) continue;
    const nome = n.name && n.name.value !== undefined ? String(n.name.value).trim() : '';
    if (!n.backendDOMNodeId) continue;
    lista.push({ role, name: nome, backendId: n.backendDOMNodeId });
  }
  return lista;
}

// Procura por papel + nome (string = contém, sem diferenciar maiúsculas; RegExp = teste)
function encontrar(nos, role, nome) {
  const casa = (n) => {
    if (role && n.role !== role) return false;
    if (nome === undefined || nome === null) return true;
    if (nome instanceof RegExp) return nome.test(n.name);
    return n.name.toLowerCase().includes(String(nome).toLowerCase());
  };
  return (nos || []).filter(casa);
}

// Espera até um nó aparecer no snapshot (SPA do Instagram monta aos poucos)
async function esperarNo(role, nome, { tentativas = 16, intervaloMs = 500 } = {}) {
  let ultimo = [];
  for (let i = 0; i < tentativas; i++) {
    try { ultimo = await snapshot(); }
    catch (e) { if (ehNavegacao(e)) { await dormir(intervaloMs); continue; } throw e; }
    const achados = encontrar(ultimo, role, nome);
    if (achados.length) return { no: achados[achados.length - 1], nos: ultimo };
    await dormir(intervaloMs);
  }
  return { no: null, nos: ultimo };
}

async function chamarNoNo(backendId, declaracao, argumentos = []) {
  const { object } = await enviar('DOM.resolveNode', { backendNodeId: backendId });
  if (!object || !object.objectId) throw new ErroNavegador('Nó da página não encontrado (a tela mudou?)');
  const r = await enviar('Runtime.callFunctionOn', {
    objectId: object.objectId, functionDeclaration: declaracao, arguments: argumentos.map((value) => ({ value })),
    awaitPromise: true, returnByValue: true, userGesture: true,
  });
  await enviar('Runtime.releaseObject', { objectId: object.objectId }).catch(() => {});
  if (r.exceptionDetails) throw new ErroNavegador(r.exceptionDetails.text || 'erro ao agir no nó');
  return r.result ? r.result.value : undefined;
}
function clicarNo(backendId) {
  return chamarNoNo(backendId, 'function(){ this.scrollIntoView({ block: "center" }); this.click(); return true; }');
}
// Digita num campo contenteditable via insertText (o teclado sintético perde caracteres) e confere o resultado
function inserirTextoNo(backendId, texto) {
  return chamarNoNo(backendId, `async function(texto){
    const espera = (ms) => new Promise(r => setTimeout(r, ms));
    this.focus();
    document.execCommand('selectAll', false, null);
    document.execCommand('delete', false, null);
    document.execCommand('insertText', false, texto);
    await espera(400);
    let n = 0;
    while (this.textContent !== texto && this.textContent.startsWith(texto) && n < 80) { document.execCommand('delete', false, null); n++; }
    return { ok: this.textContent === texto, tamanho: this.textContent.length };
  }`, [texto]);
}

// ---------------------------------------------------------------
// Instagram
// ---------------------------------------------------------------
// Aba que recusa script (03/11/2026): das 15:52 de 02/11 às 16:55 de 03/11 a aba do agente recusou TODO comando com
// "Cannot access contents of the page..." mesmo com a permissão da extensão certa e o Instagram carregado: 25 h sem DM,
// curtida nem seguida, e 26 segundos toques queimados. Mandar a aba a uma página do Radar e voltar troca o processo
// dela e resolveu na hora. Agora é automático: o comando que recebe esse erro troca o processo antes de devolver o erro,
// e o próximo comando já pega a aba boa. Nada é repetido aqui, a não ser a leitura da conta (só leitura).
// 14/11/2026: mesma saída para "Frame with ID 0 is showing error page" (a aba ficou numa página de erro do Chrome,
// provavelmente a internet caiu numa carga): de 11/11 10:19 a 14/11 16:35 nenhum comando passou, 3 dias sem DM nem
// curtida. Ir a uma página do Radar e voltar resolveu na hora, igual ao caso de 03/11.
const semAcessoAba = (e) => /Cannot access contents of|showing error page/i.test(String((e && e.message) || e));
let ultimaTroca = 0;
let trocasDeProcesso = 0;
async function trocarProcessoDaAba() {
  if (!usarPonte() || Date.now() - ultimaTroca < 60000) return false;
  ultimaTroca = Date.now();
  await ponte.executar('navegar', { url: `http://localhost:${require('./config').porta}/api/saude`, esperaMs: 300 }, { timeoutMs: 30000 });
  trocasDeProcesso++;
  return true;
}
async function viaPonte(tipo, args, opcoes) {
  try { return await ponte.executar(tipo, args, opcoes); } catch (e) {
    if (semAcessoAba(e)) { try { await trocarProcessoDaAba(); } catch { /* fica o erro original */ } }
    throw e;
  }
}

// Usuário logado nesta janela (null se deslogado)
async function contaLogada() {
  if (usarPonte()) {
    let r;
    try { r = await viaPonte('contaLogada', {}, { timeoutMs: 60000 }); } catch (e) {
      if (!semAcessoAba(e)) throw e;
      r = await ponte.executar('contaLogada', {}, { timeoutMs: 60000 }); // uma vez, já com o processo trocado
    }
    return (r && r.username) || null;
  }
  const url = await urlAtual();
  let caminho = '';
  try { const u = new URL(url); caminho = /instagram\.com$/.test(u.hostname) ? u.pathname : ''; } catch { caminho = ''; }
  // sempre recarrega a caixa de entrada (a tela de login traz "/direct/" só no parâmetro next)
  if (caminho !== '/direct/inbox/') await navegar('https://www.instagram.com/direct/inbox/');
  return avaliar(`(() => {
    if (location.pathname.startsWith('/accounts/login') || document.querySelector('input[name="username"]')) return null;
    const t = (document.querySelector('main') || document.body).innerText.split('\\n').map(s => s.trim()).filter(Boolean);
    const i = t.findIndex(s => /^(Primary|Principal|Geral|General)$/.test(s));
    const cand = t.slice(0, i > 0 ? i : 6).find(s => /^[a-z0-9._]{2,30}$/.test(s));
    return cand || null;
  })()`);
}

// Autor e legenda de um post público (o Instagram entrega isso no <meta name="description">)
async function autorDoPost(permalink) {
  if (usarPonte()) return viaPonte('autorDoPost', { url: permalink }, { timeoutMs: 60000 });
  await navegar(permalink, { esperarMs: 2000 });
  return avaliar(`(() => {
    const ds = document.querySelector('meta[name="description"]')?.content || '';
    const og = document.querySelector('meta[property="og:title"]')?.content || '';
    // ex.: "16 likes, 3 comments - rsmaker3d no September 14, 2026: "..."
    const m = ds.match(/-\\s*([a-z0-9._]{2,30})\\s+(?:no|on|em|el|le|am)\\s+[A-Z][a-z]+ \\d{1,2}, \\d{4}/i)
      || ds.match(/-\\s*([a-z0-9._]{2,30})\\s+(?:no|on)\\s/i);
    const nome = og.split(/ no Instagram| on Instagram/)[0].trim();
    const indisponivel = /não está disponível|isn't available|Página não encontrada|Page not found/i.test(document.body.innerText);
    return { username: m ? m[1].toLowerCase() : null, nome: nome || null, descricao: ds.slice(0, 300), indisponivel };
  })()`);
}

// Confere que a conversa aberta é do destinatário e que há sessão (por atributos estáveis, não por classe)
async function conferirConversa(user) {
  return avaliar(`(() => {
    if (location.pathname.startsWith('/accounts/login')) return { erro: 'deslogado' };
    const alvo = ${JSON.stringify(user.toLowerCase())};
    const main = document.querySelector('main');
    const ok = !!document.querySelector('main a[href="/' + alvo + '/"]') || (main && main.innerText.toLowerCase().includes(alvo));
    return ok ? { ok: true } : { erro: 'a conversa aberta não é de @' + alvo + ' (' + location.href + ')' };
  })()`);
}
async function confirmarEnvio(texto) {
  return avaliar(`(async () => {
    await new Promise(r => setTimeout(r, 2500));
    const tb = document.querySelector('div[role="textbox"][contenteditable="true"]');
    const vazio = !tb || tb.textContent.trim() === '';
    const inicio = ${JSON.stringify(String(texto).slice(0, 25))};
    const bolha = [...document.querySelectorAll('div[dir="auto"]')].some(e => e.textContent.trim().startsWith(inicio));
    return { vazio, bolha, thread: location.href };
  })()`);
}

// Envia uma DM pela interface: abre ig.me/m/<user>, insere o texto, confere e clica Enviar.
// Caminho principal pela árvore de acessibilidade (textbox + botão "Enviar"); reserva por seletores.
async function enviarDM(username, texto) {
  const user = String(username || '').replace(/^@/, '').trim();
  if (!user) throw new ErroNavegador('Username vazio');
  if (!texto || !String(texto).trim()) throw new ErroNavegador('Texto vazio');
  if (usarPonte()) {
    const r = await viaPonte('enviarDM', { username: user, texto: String(texto) }, { timeoutMs: 120000 });
    if (!r || r.erro) throw new ErroNavegador(r ? r.erro : 'sem resposta da extensão');
    return { ok: true, thread: r.thread, via: 'extensao' };
  }
  await navegar(`https://ig.me/m/${encodeURIComponent(user)}`, { esperarMs: 2500 });
  try {
    const { no: campo } = await esperarNo('textbox');
    if (!campo) throw new ErroNavegador('campo de mensagem não apareceu');
    const conf = await conferirConversa(user);
    if (conf.erro) throw new ErroNavegador(conf.erro);
    const ins = await inserirTextoNo(campo.backendId, String(texto));
    if (!ins || !ins.ok) throw new ErroNavegador(`texto divergente no campo (${ins ? ins.tamanho : '?'}/${String(texto).length})`);
    const { no: botao } = await esperarNo('button', /^(Enviar|Send)$/i, { tentativas: 6 });
    if (!botao) throw new ErroNavegador('botão Enviar não encontrado na árvore de acessibilidade');
    await clicarNo(botao.backendId);
    const r = await confirmarEnvio(texto);
    if (!(r.vazio && r.bolha)) throw new ErroNavegador(`não confirmei o envio (campo vazio: ${r.vazio}, bolha: ${r.bolha})`);
    return { ok: true, thread: r.thread, via: 'acessibilidade' };
  } catch (e) {
    // Sem confirmação de envio pelo caminho principal: só tenta a reserva se o campo ainda tiver o texto (evita DM duplicada)
    const restante = await avaliar('(document.querySelector(\'div[role="textbox"][contenteditable="true"]\') || {}).textContent || ""').catch(() => '');
    if (restante.trim() === '' && !/não apareceu|deslogado|não é de @/.test(e.message)) throw e;
    if (/deslogado|não é de @/.test(e.message)) throw e;
    const r = await enviarDMPorSeletores(user, texto);
    return { ...r, via: 'seletores', aviso: e.message };
  }
}

// Reserva: mesma operação por seletores de atributo (usada se a árvore de acessibilidade falhar)
async function enviarDMPorSeletores(user, texto) {
  const resultado = await avaliar(`(async () => {
    const alvo = ${JSON.stringify(user.toLowerCase())};
    const texto = ${JSON.stringify(String(texto))};
    const espera = (ms) => new Promise(r => setTimeout(r, ms));
    if (location.pathname.startsWith('/accounts/login')) return { erro: 'deslogado' };
    let tb = null;
    for (let i = 0; i < 24 && !tb; i++) { await espera(500); tb = document.querySelector('div[role="textbox"][contenteditable="true"]'); }
    if (!tb) return { erro: 'campo de mensagem não apareceu (' + location.href + ')' };
    const main = document.querySelector('main');
    const okAlvo = !!document.querySelector('main a[href="/' + alvo + '/"]') || (main && main.innerText.toLowerCase().includes(alvo));
    if (!okAlvo) return { erro: 'a conversa aberta não é de @' + alvo + ' (' + location.href + ')' };
    tb.focus();
    document.execCommand('selectAll', false, null);
    document.execCommand('delete', false, null);
    document.execCommand('insertText', false, texto);
    await espera(500);
    let n = 0;
    while (tb.textContent !== texto && tb.textContent.startsWith(texto) && n < 80) { document.execCommand('delete', false, null); n++; }
    if (tb.textContent !== texto) return { erro: 'texto divergente no campo (' + tb.textContent.length + '/' + texto.length + ')' };
    const bt = [...document.querySelectorAll('div[role="button"], button')].filter(e => /^(Enviar|Send)$/i.test((e.getAttribute('aria-label') || e.textContent || '').trim()));
    if (!bt.length) return { erro: 'botão Enviar não encontrado' };
    bt[bt.length - 1].click();
    await espera(3000);
    const vazio = tb.textContent.trim() === '';
    const bolha = [...document.querySelectorAll('div[dir="auto"]')].some(e => e.textContent.trim().startsWith(texto.slice(0, 25)));
    if (!(vazio && bolha)) return { erro: 'não confirmei o envio (campo vazio: ' + vazio + ', bolha: ' + bolha + ')' };
    return { ok: true, thread: location.href };
  })()`, { timeoutMs: 45000 });
  if (!resultado || resultado.erro) throw new ErroNavegador(resultado ? resultado.erro : 'sem resposta da página');
  return resultado;
}

// Lista a caixa de entrada: nome exibido, prévia, se a prévia é nossa, marcador de não lida
async function lerInbox() {
  if (usarPonte()) return (await viaPonte('lerInbox', {}, { timeoutMs: 60000 })) || [];
  await navegar('https://www.instagram.com/direct/inbox/', { esperarMs: 3000 });
  return avaliar(`(() => {
    const main = document.querySelector('main'); if (!main) return [];
    const linhas = main.innerText.split('\\n').map(s => s.trim()).filter(Boolean);
    const ini = linhas.findIndex(s => s === 'Sua nota' || s === 'Your note');
    const fim = linhas.findIndex(s => s === 'Suas mensagens' || s === 'Your messages');
    const corpo = linhas.slice(ini >= 0 ? ini + 1 : 0, fim > 0 ? fim : undefined);
    const itens = [];
    let atual = null;
    for (const l of corpo) {
      if (l === '·') continue;
      if (/^(\\d+ ?(min|h|d|sem|w|m|s)|agora|now|\\d+ (minutes?|hours?|days?|weeks?))$/i.test(l)) { if (atual) { atual.tempo = l; itens.push(atual); atual = null; } continue; }
      if (!atual) { atual = { nome: l, previa: '', nossa: false, naoLida: false, etiquetas: [] }; continue; }
      if (/^• /.test(l)) { atual.etiquetas.push(l.slice(2)); continue; }
      if (/^(Unread|Não lida|\\d+ new messages?|\\d+ novas? mensagens?)$/i.test(l)) { atual.naoLida = true; continue; }
      if (!atual.previa) { atual.previa = l.replace(/^(Você|You): /, ''); atual.nossa = /^(Você|You): /.test(l); }
      else if (/^(Unread|Não lida)$/i.test(l)) atual.naoLida = true;
    }
    if (atual) itens.push(atual);
    return itens;
  })()`);
}

// Lê a conversa com um usuário: mensagens com lado (nos | lead) pela posição na tela
async function lerThread(username) {
  const user = String(username || '').replace(/^@/, '').trim();
  if (usarPonte()) return viaPonte('lerThread', { username: user }, { timeoutMs: 60000 });
  await navegar(`https://ig.me/m/${encodeURIComponent(user)}`, { esperarMs: 3000 });
  return avaliar(`(async () => {
    const espera = (ms) => new Promise(r => setTimeout(r, ms));
    let tb = null;
    for (let i = 0; i < 20 && !tb; i++) { await espera(500); tb = document.querySelector('div[role="textbox"][contenteditable="true"]'); }
    const main = document.querySelector('main'); if (!main || !tb) return { thread: location.href, mensagens: [] };
    const alvo = ${JSON.stringify(user.toLowerCase())};
    const okAlvo = !!document.querySelector('main a[href="/' + alvo + '/"]') || main.innerText.toLowerCase().includes(alvo);
    if (!okAlvo) return { thread: location.href, mensagens: [], erro: 'conversa aberta não é de @' + alvo };
    const rm = main.getBoundingClientRect();
    const limite = tb.getBoundingClientRect().top;
    const meio = rm.left + rm.width * 0.5;
    const vistos = new Set();
    const msgs = [];
    for (const el of main.querySelectorAll('div[dir="auto"]')) {
      const t = el.textContent.trim();
      if (!t || t.length < 2) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.top < 60 || r.top >= limite) continue;
      if (vistos.has(t + '|' + Math.round(r.top))) continue;
      vistos.add(t + '|' + Math.round(r.top));
      if (/^(Ver perfil|View profile|Instagram|Enviar|Send|Mensagem\\.\\.\\.|Message\\.\\.\\.)$/i.test(t)) continue;
      if (/^[A-Za-zÀ-ú]{3},? \\d{1,2}:\\d{2}$/.test(t) || /^\\d{1,2}:\\d{2}$/.test(t) || /^(New messages|Novas mensagens)$/i.test(t)) continue;
      msgs.push({ texto: t, lado: r.left > meio ? 'nos' : 'lead', top: Math.round(r.top) });
    }
    msgs.sort((a, b) => a.top - b.top);
    return { thread: location.href, mensagens: msgs.map(({ texto, lado }) => ({ texto, lado })) };
  })()`, { timeoutMs: 45000 });
}

// Segue um perfil (só pela extensão): devolve { ok, ja_seguia, estado }
async function seguir(username) {
  const user = String(username || '').replace(/^@/, '').trim().toLowerCase();
  if (!user) throw new ErroNavegador('Username vazio');
  if (!usarPonte()) throw new ErroNavegador('Seguir só está disponível no modo extensão');
  const r = await viaPonte('seguir', { username: user }, { timeoutMs: 90000 });
  if (!r || r.erro) throw new ErroNavegador(r ? r.erro : 'sem resposta da extensão');
  return r;
}

// Curtir e comentar posts (aquecimento da conta). Só no modo extensão/sessão.
async function curtir(url) {
  if (!usarPonte()) throw new ErroNavegador('Curtir só está disponível no modo extensão');
  const r = await viaPonte('curtir', { url: String(url) }, { timeoutMs: 90000 });
  if (!r || r.erro) throw new ErroNavegador(r ? r.erro : 'sem resposta da extensão');
  return r;
}
// Métricas públicas do nosso perfil no TikTok (só leitura, aba própria da extensão)
async function tiktokPerfil(username) {
  if (!usarPonte()) throw new ErroNavegador('TikTok só está disponível no modo extensão');
  const r = await ponte.executar('tiktokPerfil', { username: String(username) }, { timeoutMs: 120000 });
  if (!r || r.erro) throw new ErroNavegador(r ? `${r.erro}${r.diag ? ` · página: ${JSON.stringify(r.diag).slice(0, 400)}` : ''}` : 'sem resposta da extensão');
  return r;
}
async function comentar(url, texto) {
  if (!usarPonte()) throw new ErroNavegador('Comentar só está disponível no modo extensão');
  const r = await viaPonte('comentar', { url: String(url), texto: String(texto) }, { timeoutMs: 120000 });
  if (!r || r.erro) throw new ErroNavegador(r ? `${r.erro}${r.diag ? ` · diag: ${JSON.stringify(r.diag)}` : ''}` : 'sem resposta da extensão');
  return r;
}

function estado() {
  const p = ponte.estado();
  return {
    modo: MODO === 'sessao' ? 'sessao' : (usarPonte() ? 'extensao' : 'cdp'),
    conectado: usarPonte() ? p.ativa : Boolean(ws && ws.readyState === 1 && sessaoId),
    ponte: p, porta: PORTA, perfil: PERFIL, chrome: chromeExe(), extensao: EXTENSAO_DIR,
  };
}

module.exports = {
  abrir, fechar, navegar, avaliar, urlAtual, contaLogada, autorDoPost, enviarDM, lerInbox, lerThread, seguir, curtir, comentar, tiktokPerfil,
  trocasDeProcesso: () => trocasDeProcesso,
  snapshot, encontrar, esperarNo, clicarNo, inserirTextoNo,
  estado, chromeRespondendo, ErroNavegador, PERFIL, PORTA,
};
