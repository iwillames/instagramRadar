'use strict';
// ============================================================
// Ponte Radar <-> Chrome do agente (extensão MV3, sem porta de depuração)
// Fica em long-poll no Radar pedindo o próximo comando, executa na aba do
// Instagram (chrome.scripting) e devolve o resultado. Comandos:
//   contaLogada | autorDoPost {url} | enviarDM {username, texto}
//   lerInbox | lerThread {username} | navegar {url}
// ============================================================
const RADAR = 'http://localhost:3100';
let abaId = null;
let abaTikTokId = null; // aba separada para o TikTok: nunca navega a aba do Instagram para outro site
let rodando = false;

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// Aba própria do agente. No Chrome normal do Isaac a extensão NUNCA reaproveita uma aba do Instagram
// aberta por ele (navegaria em cima do que ele está vendo): cria uma aba fixada, em segundo plano,
// e guarda o id em storage.session para sobreviver ao service worker dormindo.
async function garantirAba(url) {
  if (abaId === null) {
    try { const s = await chrome.storage.session.get('abaAgente'); if (s && typeof s.abaAgente === 'number') abaId = s.abaAgente; } catch { /* ignora */ }
  }
  try { if (abaId !== null) { const t = await chrome.tabs.get(abaId); if (t) return t; } } catch { abaId = null; }
  const t = await chrome.tabs.create({ url: url || 'https://www.instagram.com/direct/inbox/', active: false, pinned: true });
  abaId = t.id;
  try { await chrome.storage.session.set({ abaAgente: t.id }); } catch { /* ignora */ }
  return t;
}

// Aba fixada e em segundo plano só para ler o TikTok (métricas dos nossos vídeos)
async function garantirAbaTikTok(url) {
  if (abaTikTokId === null) {
    try { const s = await chrome.storage.session.get('abaTikTok'); if (s && typeof s.abaTikTok === 'number') abaTikTokId = s.abaTikTok; } catch { /* ignora */ }
  }
  try { if (abaTikTokId !== null) { const t = await chrome.tabs.get(abaTikTokId); if (t) return t; } } catch { abaTikTokId = null; }
  const t = await chrome.tabs.create({ url: url || 'https://www.tiktok.com/', active: false, pinned: true });
  abaTikTokId = t.id;
  try { await chrome.storage.session.set({ abaTikTok: t.id }); } catch { /* ignora */ }
  return t;
}

// Navega e espera o load + a SPA assentar
async function navegar(url, esperaMs = 2500, aba = null) {
  aba = aba || await garantirAba(url);
  await new Promise((resolve) => {
    let feito = false;
    const fim = () => { if (!feito) { feito = true; chrome.tabs.onUpdated.removeListener(ouvinte); resolve(); } };
    const ouvinte = (id, info) => { if (id === aba.id && info.status === 'complete') fim(); };
    chrome.tabs.onUpdated.addListener(ouvinte);
    chrome.tabs.update(aba.id, { url }).catch(() => fim());
    setTimeout(fim, 15000);
  });
  await dormir(esperaMs);
  // URL estabilizada?
  let anterior = null;
  for (let i = 0; i < 10; i++) {
    const t = await chrome.tabs.get(aba.id);
    if (t.url === anterior && t.status === 'complete') break;
    anterior = t.url; await dormir(600);
  }
  return (await chrome.tabs.get(aba.id)).url;
}

async function executarNaPagina(func, args = [], aba = null) {
  aba = aba || await garantirAba();
  const [r] = await chrome.scripting.executeScript({ target: { tabId: aba.id }, func, args });
  return r && r.result;
}

// ---------------- funções que rodam DENTRO da página ----------------
// Perfil do TikTok: grade de vídeos com o contador de visualizações de cada um (só leitura)
function pgTiktokPerfil() {
  if (/\/login/.test(location.pathname)) return { erro: 'TikTok pediu login' };
  // "12,5 mil", "1.2K", "3,4 mi", "987" -> número
  const numero = (t) => {
    const s = String(t || '').trim().toLowerCase().replace(/\s/g, '');
    const m = s.match(/^([\d.,]+)(k|m|b|mil|mi|bi)?$/);
    if (!m) return null;
    const n = parseFloat(m[1].replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
    const mult = { k: 1e3, mil: 1e3, m: 1e6, mi: 1e6, b: 1e9, bi: 1e9 }[m[2] || ''] || 1;
    return Math.round(n * mult);
  };
  const usuario = (location.pathname.split('/')[1] || '').replace('@', '');
  const itens = [];
  for (const a of document.querySelectorAll('a[href*="/video/"]')) {
    const m = a.href.match(/\/video\/(\d+)/); if (!m) continue;
    if (itens.some((x) => x.video_id === m[1])) continue;
    const bloco = a.closest('[data-e2e="user-post-item"]') || a.parentElement;
    const v = (bloco && bloco.querySelector('[data-e2e="video-views"]')) || a.querySelector('strong');
    const img = a.querySelector('img[alt]');
    const desc = bloco && bloco.querySelector('[data-e2e="user-post-item-desc"]');
    itens.push({
      video_id: m[1], url: 'https://www.tiktok.com/@' + usuario + '/video/' + m[1],
      visualizacoes: v ? numero(v.textContent) : null,
      descricao: String(desc ? desc.textContent : (img ? img.alt : '')).trim().slice(0, 300),
      fixado: Boolean(bloco && bloco.querySelector('[data-e2e="video-card-badge"]')),
    });
  }
  const seguidores = document.querySelector('[data-e2e="followers-count"]');
  const curtidas = document.querySelector('[data-e2e="likes-count"]');
  return { usuario, seguidores: seguidores ? numero(seguidores.textContent) : null, curtidas_total: curtidas ? numero(curtidas.textContent) : null, videos: itens };
}

function pgContaLogada() {
  if (location.pathname.startsWith('/accounts/login') || document.querySelector('input[name="username"]')) return null;
  if (/recaptcha|challenge/.test(location.pathname)) return null;
  const t = (document.querySelector('main') || document.body).innerText.split('\n').map((s) => s.trim()).filter(Boolean);
  const i = t.findIndex((s) => /^(Primary|Principal|Geral|General)$/.test(s));
  return t.slice(0, i > 0 ? i : 6).find((s) => /^[a-z0-9._]{2,30}$/.test(s)) || null;
}
function pgAutorDoPost() {
  const ds = document.querySelector('meta[name="description"]')?.content || '';
  const og = document.querySelector('meta[property="og:title"]')?.content || '';
  const m = ds.match(/-\s*([a-z0-9._]{2,30})\s+(?:no|on|em|el|le|am)\s+[A-Z][a-z]+ \d{1,2}, \d{4}/i) || ds.match(/-\s*([a-z0-9._]{2,30})\s+(?:no|on)\s/i);
  const nome = og.split(/ no Instagram| on Instagram/)[0].trim();
  const indisponivel = /não está disponível|isn't available|Página não encontrada|Page not found/i.test(document.body.innerText);
  return { username: m ? m[1].toLowerCase() : null, nome: nome || null, descricao: ds.slice(0, 300), indisponivel };
}
async function pgEnviarDM(alvo, texto) {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  if (location.pathname.startsWith('/accounts/login')) return { erro: 'deslogado' };
  if (/recaptcha|challenge/.test(location.pathname)) return { erro: 'instagram pediu verificação (recaptcha/challenge)' };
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
  // compara ignorando espaços/quebras (o campo transforma \n em blocos)
  const norm = (s) => String(s).replace(/\s+/g, '');
  if (norm(tb.textContent) !== norm(texto)) return { erro: 'texto divergente no campo (' + tb.textContent.length + '/' + texto.length + ')' };
  const bt = [...document.querySelectorAll('div[role="button"], button')].filter((e) => /^(Enviar|Send)$/i.test((e.getAttribute('aria-label') || e.textContent || '').trim()));
  if (!bt.length) return { erro: 'botão Enviar não encontrado' };
  bt[bt.length - 1].click();
  await espera(3000);
  const vazio = tb.textContent.trim() === '';
  const bolha = [...document.querySelectorAll('div[dir="auto"]')].some((e) => e.textContent.trim().startsWith(texto.slice(0, 25)));
  if (!(vazio && bolha)) return { erro: 'não confirmei o envio (campo vazio: ' + vazio + ', bolha: ' + bolha + ')' };
  return { ok: true, thread: location.href };
}
function pgLerInbox() {
  const main = document.querySelector('main'); if (!main) return [];
  const linhas = main.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
  const ini = linhas.findIndex((s) => s === 'Sua nota' || s === 'Your note');
  const fim = linhas.findIndex((s) => s === 'Suas mensagens' || s === 'Your messages');
  const corpo = linhas.slice(ini >= 0 ? ini + 1 : 0, fim > 0 ? fim : undefined);
  const itens = []; let atual = null;
  for (const l of corpo) {
    if (l === '·') continue;
    if (/^(\d+ ?(min|h|d|sem|w|m|s)|agora|now|\d+ (minutes?|hours?|days?|weeks?))$/i.test(l)) { if (atual) { atual.tempo = l; itens.push(atual); atual = null; } continue; }
    if (!atual && /^(Unread|Não lida)$/i.test(l)) { if (itens.length) itens[itens.length - 1].naoLida = true; continue; }
    if (!atual) { atual = { nome: l, previa: '', nossa: false, naoLida: false, etiquetas: [] }; continue; }
    if (/^• /.test(l)) { atual.etiquetas.push(l.slice(2)); continue; }
    if (/^(Unread|Não lida|\d+ new messages?|\d+ novas? mensagens?)$/i.test(l)) { atual.naoLida = true; continue; }
    if (!atual.previa) { atual.previa = l.replace(/^(Você|You): /, ''); atual.nossa = /^(Você|You): /.test(l); }
    else if (/^(Unread|Não lida)$/i.test(l)) atual.naoLida = true;
  }
  if (atual) itens.push(atual);
  return itens;
}
async function pgLerThread(alvo) {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  let tb = null;
  for (let i = 0; i < 20 && !tb; i++) { await espera(500); tb = document.querySelector('div[role="textbox"][contenteditable="true"]'); }
  const main = document.querySelector('main'); if (!main || !tb) return { thread: location.href, mensagens: [] };
  const okAlvo = !!document.querySelector('main a[href="/' + alvo + '/"]') || main.innerText.toLowerCase().includes(alvo);
  if (!okAlvo) return { thread: location.href, mensagens: [], erro: 'conversa aberta não é de @' + alvo };
  const rm = main.getBoundingClientRect(); const limite = tb.getBoundingClientRect().top; const meio = rm.left + rm.width * 0.5;
  const vistos = new Set(); const msgs = [];
  for (const el of main.querySelectorAll('div[dir="auto"]')) {
    const t = el.textContent.trim(); if (!t || t.length < 2) continue;
    const r = el.getBoundingClientRect(); if (r.width === 0 || r.top < 60 || r.top >= limite) continue;
    const k = t + '|' + Math.round(r.top); if (vistos.has(k)) continue; vistos.add(k);
    if (/^(Ver perfil|View profile|Instagram|Enviar|Send|Mensagem\.\.\.|Message\.\.\.)$/i.test(t)) continue;
    if (/^[A-Za-zÀ-ú]{3},? \d{1,2}:\d{2}$/.test(t) || /^\d{1,2}:\d{2}$/.test(t) || /^(New messages|Novas mensagens)$/i.test(t)) continue;
    msgs.push({ texto: t, lado: r.left > meio ? 'nos' : 'lead', top: Math.round(r.top) });
  }
  msgs.sort((a, b) => a.top - b.top);
  return { thread: location.href, mensagens: msgs.map(({ texto, lado }) => ({ texto, lado })) };
}

// Segue um perfil: abre /<username>/, lê o botão principal; "Seguir" -> clica e confere; "Seguindo"/"Solicitado" -> já seguido
async function pgSeguir(alvo) {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  if (location.pathname.startsWith('/accounts/login')) return { erro: 'deslogado' };
  if (/recaptcha|challenge/.test(location.pathname)) return { erro: 'instagram pediu verificação' };
  if (!location.pathname.toLowerCase().startsWith('/' + alvo + '/') && !location.pathname.toLowerCase().startsWith('/' + alvo)) return { erro: 'perfil aberto não é @' + alvo + ' (' + location.href + ')' };
  const botoes = () => [...document.querySelectorAll('header button, main button')].map((b) => ({ el: b, t: (b.textContent || '').trim() }));
  let lista = [];
  for (let i = 0; i < 20; i++) { lista = botoes(); if (lista.some((b) => /^(Seguir|Follow|Seguindo|Following|Solicitado|Requested)/i.test(b.t))) break; await espera(500); }
  if (document.body.innerText.includes('Esta página não está disponível') || document.body.innerText.includes("Sorry, this page isn't available")) return { erro: 'perfil indisponível' };
  const ja = lista.find((b) => /^(Seguindo|Following|Solicitado|Requested)/i.test(b.t));
  if (ja) return { ok: true, ja_seguia: true, estado: ja.t };
  const seguir = lista.find((b) => /^(Seguir|Follow)(?!ing)/i.test(b.t) && !/^Seguindo/i.test(b.t));
  if (!seguir) return { erro: 'botão Seguir não encontrado (' + lista.map((b) => b.t).filter(Boolean).slice(0, 6).join(' | ') + ')' };
  seguir.el.click();
  // O botão pode levar alguns segundos para virar "Seguindo"; espera até 10 s antes de concluir que falhou
  let depois = null;
  for (let i = 0; i < 20 && !depois; i++) { await espera(500); depois = botoes().find((b) => /^(Seguindo|Following|Solicitado|Requested)/i.test(b.t)); }
  if (!depois) return { erro: 'cliquei em Seguir mas o botão não mudou (bloqueio de ações?)' };
  return { ok: true, ja_seguia: false, estado: depois.t };
}

// Curte o post aberto (/p/<código>/). Usa só o coração principal (24 px), nunca os corações pequenos dos comentários.
async function pgCurtir() {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  if (location.pathname.startsWith('/accounts/login')) return { erro: 'deslogado' };
  if (/recaptcha|challenge/.test(location.pathname)) return { erro: 'instagram pediu verificação' };
  const coracao = (rotulos) => [...document.querySelectorAll('svg[aria-label]')]
    .filter((s) => rotulos.includes(s.getAttribute('aria-label')) && s.getBoundingClientRect().height >= 20)[0] || null;
  let curtir = null; let descurtir = null;
  for (let i = 0; i < 20 && !curtir && !descurtir; i++) { await espera(500); curtir = coracao(['Curtir', 'Like']); descurtir = coracao(['Descurtir', 'Unlike']); }
  if (descurtir) return { ok: true, ja: true };
  if (!curtir) return { erro: 'botão Curtir não encontrado (' + location.href + ')' };
  (curtir.closest('div[role="button"], button') || curtir).click();
  let feito = null;
  for (let i = 0; i < 20 && !feito; i++) { await espera(500); feito = coracao(['Descurtir', 'Unlike']); }
  const aviso = (document.body.innerText.match(/(Tente novamente mais tarde|Try Again Later|restringimos|We restrict)[^\n]{0,80}/i) || [])[0];
  if (aviso) return { erro: 'bloqueio de ações: ' + aviso };
  if (!feito) return { erro: 'cliquei em Curtir mas o coração não mudou' };
  return { ok: true, ja: false };
}

// Comenta no post aberto e confirma que o comentário apareceu na página
async function pgComentar(texto) {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  if (location.pathname.startsWith('/accounts/login')) return { erro: 'deslogado' };
  if (/recaptcha|challenge/.test(location.pathname)) return { erro: 'instagram pediu verificação' };
  const trecho = String(texto).slice(0, 30);
  if (document.body.innerText.includes(trecho)) return { ok: true, ja: true };
  // Diagnóstico de 18/09/2026 (19 tentativas, 19 falhas): na aba em segundo plano o execCommand devolve true e não insere nada;
  // depois do input o React TROCA o nó do textarea (a referência antiga fica solta, e form.requestSubmit() nela não faz nada);
  // e o botão "Publicar" não aparece em 1 s. Por isso: sempre reconsultar o campo, esperar o botão e ter o Enter como último recurso.
  const campo = () => document.querySelector('textarea[aria-label], textarea');
  let ta = null;
  for (let i = 0; i < 20 && !ta; i++) { await espera(500); ta = campo(); }
  if (!ta) return { erro: 'campo de comentário não apareceu (' + location.href + ')' };
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  ta.focus(); ta.click();
  try { document.execCommand('insertText', false, texto); } catch { /* segue para o setter */ }
  if (campo().value !== texto) {
    ta = campo();
    setter.call(ta, texto);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.dispatchEvent(new Event('change', { bubbles: true }));
  }
  await espera(800);
  ta = campo();
  if (!ta || ta.value !== texto) return { erro: 'texto divergente no campo (' + (ta ? ta.value.length : 0) + '/' + texto.length + ')' };

  // botão Publicar: procura até 6 s, de preferência dentro do mesmo formulário
  const acharBotao = () => {
    const t = campo(); const raiz = (t && (t.form || t.closest('form') || t.closest('section'))) || document;
    const cand = (r) => [...r.querySelectorAll('div[role="button"], button, [type="submit"]')].find((b) => /^(Publicar|Postar|Post)$/i.test((b.textContent || '').trim()) && b.getAttribute('aria-disabled') !== 'true' && !b.disabled);
    return cand(raiz) || cand(document);
  };
  let botao = null;
  for (let i = 0; i < 12 && !botao; i++) { botao = acharBotao(); if (!botao) await espera(500); }
  let via = null;
  if (botao) { botao.click(); via = 'botao'; }
  else {
    const t = campo(); const form = t && (t.form || t.closest('form'));
    if (form && form.requestSubmit) { form.requestSubmit(); via = 'form'; }
    else if (t) { for (const tipo of ['keydown', 'keypress', 'keyup']) t.dispatchEvent(new KeyboardEvent(tipo, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true })); via = 'enter'; }
  }
  let ok = false;
  for (let i = 0; i < 24 && !ok; i++) { await espera(500); const t = campo(); ok = (!t || t.value.trim() === '') && document.body.innerText.includes(trecho); }
  const aviso = (document.body.innerText.match(/(Tente novamente mais tarde|Try Again Later|restringimos|We restrict|Não foi possível publicar|Couldn't post)[^\n]{0,80}/i) || [])[0];
  if (aviso) return { erro: 'bloqueio de ações: ' + aviso };
  if (!ok) {
    const t = campo();
    return { erro: 'não confirmei o comentário publicado', diag: { via, achouBotao: Boolean(botao), campoFicou: t ? t.value.length : null, visivel: document.visibilityState, foco: document.hasFocus() } };
  }
  return { ok: true, ja: false, via };
}
function urlDoPost(u) { const m = String(u || '').match(/instagram\.com\/(?:p|reel|reels)\/([A-Za-z0-9_-]+)/); return m ? 'https://www.instagram.com/p/' + m[1] + '/' : null; }

// ---------------- despacho ----------------
async function executarComando(cmd) {
  const a = cmd.args || {};
  switch (cmd.tipo) {
    case 'ping': return { ok: true };
    case 'navegar': return { url: await navegar(a.url, a.esperaMs) };
    case 'contaLogada': {
      const aba = await garantirAba();
      const u = (await chrome.tabs.get(aba.id)).url || '';
      let caminho = ''; try { caminho = new URL(u).pathname; } catch { caminho = ''; }
      if (!/instagram\.com/.test(u) || caminho !== '/direct/inbox/') await navegar('https://www.instagram.com/direct/inbox/');
      return { username: await executarNaPagina(pgContaLogada), url: (await chrome.tabs.get(aba.id)).url };
    }
    case 'autorDoPost': await navegar(a.url, 2000); return await executarNaPagina(pgAutorDoPost);
    case 'enviarDM': {
      await navegar('https://ig.me/m/' + encodeURIComponent(a.username), 2500);
      return await executarNaPagina(pgEnviarDM, [String(a.username).toLowerCase(), String(a.texto)]);
    }
    case 'lerInbox': await navegar('https://www.instagram.com/direct/inbox/', 3000); return await executarNaPagina(pgLerInbox);
    case 'seguir': await navegar('https://www.instagram.com/' + encodeURIComponent(a.username) + '/', 3000); return await executarNaPagina(pgSeguir, [String(a.username).toLowerCase()]);
    case 'curtir': {
      const u = urlDoPost(a.url); if (!u) return { erro: 'URL de post inválida: ' + a.url };
      await navegar(u, 3000); return await executarNaPagina(pgCurtir);
    }
    case 'comentar': {
      const u = urlDoPost(a.url); if (!u) return { erro: 'URL de post inválida: ' + a.url };
      await navegar(u, 3000); return await executarNaPagina(pgComentar, [String(a.texto)]);
    }
    case 'lerThread': await navegar('https://ig.me/m/' + encodeURIComponent(a.username), 3000); return await executarNaPagina(pgLerThread, [String(a.username).toLowerCase()]);
    case 'tiktokPerfil': {
      // O TikTok NÃO desenha a grade de vídeos em aba de segundo plano (só a cabeçalho do perfil).
      // Leitura numa janela própria, pequena e sem foco, que fecha ao terminar: a aba fica "visível" e a grade carrega.
      const url = 'https://www.tiktok.com/@' + encodeURIComponent(String(a.username).replace(/^@/, ''));
      const jan = await chrome.windows.create({ url, focused: false, type: 'popup', width: 520, height: 900, left: 40, top: 40 });
      const aba = jan.tabs && jan.tabs[0];
      try {
        if (!aba) return { erro: 'não consegui abrir a janela do TikTok' };
        await dormir(4000);
        let n = 0;
        for (let i = 0; i < 25 && !n; i++) {
          try { n = await executarNaPagina(() => document.querySelectorAll('a[href*="/video/"]').length, [], aba); } catch { n = 0; }
          if (!n) { try { await executarNaPagina(() => window.scrollBy(0, 300), [], aba); } catch { /* ignora */ } await dormir(1000); }
        }
        const r = await executarNaPagina(pgTiktokPerfil, [], aba);
        if (r && (!r.videos || !r.videos.length)) {
          const diag = await executarNaPagina(() => ({ url: location.href, titulo: document.title, texto: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 240) }), [], aba);
          return { erro: 'grade de vídeos não carregou', diag };
        }
        return r;
      } finally {
        try { await chrome.windows.remove(jan.id); } catch { /* já fechada */ }
      }
    }
    default: return { erro: 'comando desconhecido: ' + cmd.tipo };
  }
}

async function laco() {
  if (rodando) return; rodando = true;
  try {
    while (true) {
      let cmd = null;
      try {
        const r = await fetch(RADAR + '/api/ponte/proximo', { signal: AbortSignal.timeout(30000) });
        if (r.status === 204) continue;
        if (!r.ok) { await dormir(3000); continue; }
        cmd = await r.json();
      } catch { await dormir(3000); continue; }
      if (!cmd || !cmd.id) continue;
      let resultado;
      try { resultado = { ok: true, dados: await executarComando(cmd) }; }
      catch (e) { resultado = { ok: false, erro: String(e && e.message || e) }; }
      try { await fetch(RADAR + '/api/ponte/resultado', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: cmd.id, ...resultado }) }); }
      catch { /* o Radar pode ter reiniciado; segue */ }
    }
  } finally { rodando = false; }
}

// mantém o service worker acordado (MV3 desliga workers ociosos)
chrome.alarms.create('radar-ponte', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => laco());
chrome.runtime.onStartup.addListener(() => laco());
chrome.runtime.onInstalled.addListener(() => laco());
laco();
