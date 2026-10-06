// ---------------------------------------------------------------
// Ao vivo · sala dos robôs (pixel-art com cara de jogo)
// Só desenho: lê o mesmo /api/atividades do quadro Ao vivo e não dispara nada no agente.
// Cada frente do gestor tem um robô com nome. Frente ativa → o robô vai até a própria
// mesa e trabalha com um balão dizendo o que está fazendo. Sem trabalho → passeia pela
// sala, toma café, confere a mesa. Agente parado → vai para a base de recarga e dorme.
// Clicar num robô filtra a lista do Ao vivo pela frente dele.
// ---------------------------------------------------------------
(() => {
  const W = 480, H = 210, S = 3; // resolução lógica × escala do canvas (texto nítido)
  const PAREDE = 122;
  const canvas = document.getElementById('cena-canvas');
  if (!canvas) return;
  canvas.width = W * S; canvas.height = H * S;
  const ctx = canvas.getContext('2d');
  const reduzir = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FONTE = '"Press Start 2P", ui-monospace, monospace';

  const ESTACOES = {
    mina: { cx: 65, emoji: '🔎', filtro: 'lead' },
    correio: { cx: 172, emoji: '✉️', filtro: 'dm' },
    engajamento: { cx: 271, emoji: '❤️', filtro: 'engajamento' },
    fabrica: { cx: 342, emoji: '🎬', filtro: 'conteudo' },
  };
  const CAFE = { x: 418, y: 152 };
  const robos = [
    { chave: 'mina', nome: 'BENTO', cargo: 'caça-leads', cor: '#fb923c' },
    { chave: 'correio', nome: 'DUDA', cargo: 'DMs e Direct', cor: '#60a5fa' },
    { chave: 'engajamento', nome: 'LIA', cargo: 'engajamento', cor: '#ff5c8a' },
    { chave: 'fabrica', nome: 'TEO', cargo: 'vídeos', cor: '#f2d330' },
  ].map((b, i) => ({
    ...b, x: 60 + i * 100, y: 160 + (i % 2) * 14, dir: 1, alvo: null, espera: 0, pose: 'parado',
    andando: false, balao: null, puloAte: 0, comemoraAte: 0, erroAte: 0, base: { x: 22 + i * 26, y: 196 },
  }));
  const cena = { agora: null, ocupada: null, ultimoConteudo: 0, ultimoConteudoTxt: '', particulas: [], bandeiraAte: 0, impressao: 6, ultimoQuadro: 0 };

  const ruido = (x, y) => { const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return n - Math.floor(n); };
  const r = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); };
  const corta = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
  const agoraMs = () => performance.now();

  // ---------- cenário ----------
  function parede(t) {
    r(0, 0, W, PAREDE, '#1c2133');
    for (let x = 0; x < W; x += 40) r(x, 0, 1, PAREDE, '#232a40');
    r(0, PAREDE - 4, W, 4, '#121624');
    // janela
    const h = new Date().getHours(), noite = h < 6 || h >= 18;
    r(398, 14, 70, 50, '#3a3f55');
    r(401, 17, 64, 44, noite ? '#0b1430' : '#7cc4f5');
    if (noite) { for (let i = 0; i < 14; i++) if (ruido(i, 9) + Math.sin(t * 2 + i) * 0.2 > 0.35) r(402 + ruido(i, 4) * 62, 18 + ruido(i, 5) * 40, 1, 1, '#dfe6ff'); r(450, 22, 7, 7, '#e9edf7'); }
    else { r(448, 22, 9, 9, '#ffe066'); const nx = 401 + ((t * 3) % 80) - 14; r(Math.max(401, nx), 32, Math.min(20, 465 - Math.max(401, nx)), 5, '#ffffff'); }
    r(432, 17, 2, 44, '#3a3f55'); r(401, 38, 64, 2, '#3a3f55');
    // quadro de leads (cortiça) com um cartão por lead na fila
    r(18, 18, 78, 50, '#6b4a2f'); r(21, 21, 72, 44, '#c08a52');
    const fila = Math.min(16, Number((cena.agora && cena.agora.hoje && cena.agora.hoje.fila && cena.agora.hoje.fila.APROVADO) || 0));
    for (let i = 0; i < fila; i++) { const cx = 24 + (i % 8) * 8.5, cy = 25 + Math.floor(i / 8) * 18; r(cx, cy, 7, 9, i % 3 ? '#fef3c7' : '#fde68a'); r(cx + 3, cy, 1, 1, '#e5484d'); }
    texto('LEADS', 57, 72, 4, '#7a8299', 'center');
    // placar (HUD) na parede
    const hj = (cena.agora && cena.agora.hoje) || {};
    r(112, 14, 104, 54, '#0a0d16'); r(114, 16, 100, 50, '#0f1a12');
    texto(`DM  ${hj.dms ?? 0}/${hj.dms_max ?? 0}`, 118, 26, 5, '#4ade80');
    texto(`CURT ${hj.curtidas ?? 0}/${hj.curtidas_max ?? 0}`, 118, 37, 5, '#4ade80');
    texto(`SEG ${hj.seguidos ?? 0}/${hj.seguidos_max ?? 0}`, 118, 48, 5, '#4ade80');
    texto(`FILA ${(hj.fila && hj.fila.APROVADO) || 0}`, 118, 59, 5, '#4ade80');
    if (Math.floor(t * 2) % 2) r(206, 59, 4, 5, '#4ade80');
    // letreiro neon
    ctx.save(); ctx.shadowColor = '#fb923c'; ctx.shadowBlur = 4 + Math.sin(t * 3) * 1.5;
    texto('WILPRINTFLOW', 304, 34, 8, '#fdba74', 'center'); ctx.restore();
    texto('sala dos robôs', 304, 48, 4, '#7a8299', 'center');
    // relógio
    const d = new Date(); texto(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, 304, 66, 5, '#b4bbcc', 'center');
  }

  function piso() {
    for (let y = PAREDE; y < H; y += 10) {
      const linha = (y - PAREDE) / 10;
      r(0, y, W, 10, linha % 2 ? '#3d2e23' : '#43332640');
      r(0, y, W, 10, linha % 2 ? '#3a2b20' : '#413125');
      for (let x = (linha % 2) * 30; x < W; x += 60) r(x, y, 1, 10, '#2c2018');
      r(0, y, W, 1, '#2c2018');
    }
    // bases de recarga
    for (const b of robos) { r(b.base.x - 10, b.base.y - 1, 20, 4, '#1f2937'); r(b.base.x - 8, b.base.y, 16, 2, b.cor); }
  }

  function mesa(x0, x1) {
    r(x0, 126, x1 - x0, 4, '#7a5534'); r(x0, 126, x1 - x0, 1, '#9a6f45');
    r(x0 + 3, 130, 3, 14, '#5a3d24'); r(x1 - 6, 130, 3, 14, '#5a3d24');
  }

  function estacaoRadar(t, ativo) {
    mesa(32, 98);
    r(48, 100, 34, 25, '#2b2f3a'); r(50, 102, 30, 21, '#04210f'); r(62, 125, 6, 2, '#2b2f3a');
    const cx = 65, cy = 112;
    for (let a = 0; a < 24; a++) { const ang = (a / 24) * Math.PI * 2; r(cx + Math.cos(ang) * 8, cy + Math.sin(ang) * 8, 1, 1, '#14532d'); }
    if (ativo) {
      for (let k = 0; k < 9; k++) { const ang = t * 3 - k * 0.08; r(cx + Math.cos(ang) * k, cy + Math.sin(ang) * k, 1, 1, '#4ade80'); }
      if (Math.floor(t * 2) % 3 === 0) r(cx + 4, cy - 3, 2, 2, '#fb923c');
    } else r(cx, cy, 1, 1, '#22c55e');
    r(84, 120, 8, 6, '#c9d1dc'); r(86, 118, 4, 2, '#6b7280'); // xícara de clipes
  }

  function estacaoCorreio(t, ativo) {
    mesa(140, 200);
    r(152, 123, 26, 3, '#9aa3b2'); r(155, 104, 20, 19, '#2b2f3a'); r(157, 106, 16, 15, '#e8ecf3');
    for (let i = 0; i < 3; i++) { const lado = i % 2; r(lado ? 165 : 159, 108 + i * 4, 7, 3, lado ? '#60a5fa' : '#cbd5e1'); }
    if (ativo && Math.floor(t * 4) % 2) r(159, 119, 5, 1, '#2b2f3a');
    for (let i = 0; i < 3; i++) envelope(183, 120 - i * 2);
    // caixa de correio
    r(214, 116, 3, 28, '#5a3d24'); r(206, 102, 19, 15, '#c0392b'); r(206, 102, 19, 2, '#e74c3c'); r(209, 107, 9, 2, '#3b0d08');
    if (agoraMs() < cena.bandeiraAte) { r(225, 94, 1, 10, '#9aa3b2'); r(226, 94, 6, 4, '#f2d330'); } else r(225, 108, 7, 1, '#9aa3b2');
  }

  function estacaoEngajamento(t, ativo) {
    r(266, 130, 8, 14, '#2b2f3a'); r(260, 142, 20, 2, '#2b2f3a');
    r(255, 82, 30, 50, '#0a0a0a'); r(257, 85, 26, 44, '#2a1030');
    const g = ctx.createLinearGradient(257, 85, 283, 129); g.addColorStop(0, '#833ab4'); g.addColorStop(0.5, '#e1306c'); g.addColorStop(1, '#f77737');
    ctx.fillStyle = g; ctx.fillRect(257, 85, 26, 44);
    const bate = ativo ? (Math.sin(t * 8) > 0 ? 1 : 0) : 0;
    coracao(267 - bate, 101 - bate, '#ffffff', 1 + bate * 0.0);
    texto(`${(cena.agora && cena.agora.hoje && cena.agora.hoje.curtidas) || 0}`, 270, 122, 5, '#ffffff', 'center');
    // ring light
    for (let a = 0; a < 20; a++) { const ang = (a / 20) * Math.PI * 2; r(240 + Math.cos(ang) * 6, 96 + Math.sin(ang) * 6, 1, 1, ativo ? '#fff7d6' : '#6b7280'); }
    r(239, 102, 2, 42, '#2b2f3a');
  }

  function estacaoFabrica(t, ativo, dt) {
    const x0 = 318;
    r(x0, 98, 4, 46, '#2b2f3a'); r(x0 + 36, 98, 4, 46, '#2b2f3a'); r(x0, 98, 40, 4, '#2b2f3a');
    r(x0 + 4, 138, 32, 3, '#4b5363'); r(x0 + 4, 141, 32, 3, '#1f2937');
    if (ativo) {
      cena.impressao += dt * 1.6;
      if (cena.impressao > 26) { cena.impressao = 3; for (let i = 0; i < 14; i++) emitir({ x: x0 + 20, y: 120, vx: -40 + Math.random() * 80, vy: -50 - Math.random() * 30, g: 90, cor: '#f2d330', vida: 1 }); }
    }
    const alt = Math.floor(cena.impressao);
    for (let i = 0; i < alt; i++) { const larg = 14 - Math.max(0, i - 18); r(x0 + 20 - larg / 2, 137 - i, larg, 1, i % 2 ? '#fb923c' : '#f59e0b'); }
    const bico = ativo ? x0 + 16 + Math.sin(t * 6) * 8 : x0 + 6;
    const ny = 131 - alt;
    r(x0 + 4, ny, 32, 1, '#6b7280'); r(bico, ny - 3, 6, 5, '#c9d1dc'); r(bico + 2, ny + 2, 2, 1, ativo ? '#fb923c' : '#6b7280');
    // câmera no tripé
    r(370, 114, 1, 30, '#4b5363'); r(366, 134, 1, 10, '#4b5363'); r(374, 134, 1, 10, '#4b5363');
    r(364, 106, 14, 9, '#1f2937'); r(361, 108, 4, 5, '#374151');
    if (ativo && Math.floor(t * 2) % 2) r(375, 107, 2, 2, '#ef4444');
  }

  function lounge(t) {
    r(408, 110, 20, 34, '#1f2937'); r(410, 112, 16, 10, '#111827'); r(412, 114, 3, 2, '#fb923c'); r(417, 114, 3, 2, '#4ade80');
    r(414, 130, 8, 2, '#4b5363'); r(415, 132, 6, 6, '#f5f5f5');
    if (Math.floor(t) % 4 === 0) r(417, 127 - (t * 4 % 4), 1, 2, '#cbd5e1');
    r(450, 130, 14, 14, '#7c4a24'); r(450, 130, 14, 2, '#9a6033');
    for (const [dx, dy] of [[2, -6], [6, -12], [9, -5], [4, -16], [10, -14], [0, -11]]) r(450 + dx, 130 + dy, 4, 6, '#3f8f3a');
  }

  // ---------- personagens ----------
  function envelope(x, y) { r(x, y, 8, 6, '#f5f5f5'); r(x, y, 8, 1, '#d4d4d4'); r(x + 1, y + 1, 1, 1, '#c9c9c9'); r(x + 2, y + 2, 4, 1, '#c9c9c9'); r(x + 6, y + 1, 1, 1, '#c9c9c9'); }
  function coracao(x, y, c) { r(x, y, 2, 1, c); r(x + 3, y, 2, 1, c); r(x - 1, y + 1, 7, 2, c); r(x, y + 3, 5, 1, c); r(x + 1, y + 4, 3, 1, c); r(x + 2, y + 5, 1, 1, c); }
  function letraZ(x, y, c) { r(x, y, 4, 1, c); r(x + 2, y + 1, 1, 1, c); r(x + 1, y + 2, 1, 1, c); r(x, y + 3, 4, 1, c); }

  function texto(s, x, y, tam, cor, alinhar = 'left') {
    ctx.font = `${tam}px ${FONTE}`; ctx.fillStyle = cor; ctx.textAlign = alinhar; ctx.textBaseline = 'alphabetic';
    ctx.fillText(s, x, y);
  }

  function quebrar(s, max) {
    const palavras = String(s).split(' '); const linhas = []; let atual = '';
    for (const p of palavras) { if ((`${atual} ${p}`).trim().length > max && atual) { linhas.push(atual); atual = p; } else atual = `${atual} ${p}`.trim(); }
    if (atual) linhas.push(atual);
    return linhas.slice(0, 2).map((l, i, a) => (i === 1 && linhas.length > 2 ? corta(`${l}…`, max) : l));
  }

  function balao(x, y, s, cor) {
    const linhas = quebrar(s, 24);
    ctx.font = `5px ${FONTE}`;
    const larg = Math.ceil(Math.max(...linhas.map((l) => ctx.measureText(l).width))) + 8;
    const alt = linhas.length * 8 + 5;
    const bx = Math.max(2, Math.min(W - larg - 2, Math.round(x - larg / 2))), by = Math.round(y - alt);
    r(bx - 1, by - 1, larg + 2, alt + 2, cor || '#0b0e17');
    r(bx, by, larg, alt, '#fdfdfd');
    r(Math.round(x) - 2, by + alt, 5, 2, '#fdfdfd'); r(Math.round(x) - 1, by + alt + 2, 3, 1, '#fdfdfd'); r(Math.round(x), by + alt + 3, 1, 1, cor || '#0b0e17');
    linhas.forEach((l, i) => texto(l, bx + 4, by + 9 + i * 8, 5, '#111827'));
  }

  function desenharRobo(b, t) {
    const agora = agoraMs();
    let bob = 0;
    if (b.andando) bob = Math.floor(t * 8) % 2 ? -1 : 0;
    else if (b.pose !== 'dorme') bob = Math.round(Math.sin(t * 2 + b.x) * 0.6);
    if (agora < b.puloAte) bob -= Math.round(Math.sin(((b.puloAte - agora) / 600) * Math.PI) * 6);
    const tremor = agora < b.erroAte ? (Math.floor(t * 20) % 2 ? 1 : -1) : 0;
    const x = Math.round(b.x - 8) + tremor, y = Math.round(b.y) + bob + (b.pose === 'dorme' ? 3 : 0);
    const passo = b.andando ? Math.floor(t * 8) % 2 : 0;
    const pisca = Math.floor(t * 3) % 2 === 0;
    const erro = agora < b.erroAte || (cena.agora && cena.agora.alerta);
    const olho = erro ? (pisca ? '#ff3b3b' : '#7a1010') : b.pose === 'dorme' ? '#3a3f4f' : b.cor;

    r(x + 2, Math.round(b.y), 12, 2, 'rgba(0,0,0,.35)');
    r(x + 4, y - 5, 3, 5 - passo, '#4b5363'); r(x + 9, y - 5, 3, 4 + passo, '#4b5363');
    r(x + 3, y - 1 - passo, 5, 1, '#2b2f3a'); r(x + 8, y - 2 + passo, 5, 1, '#2b2f3a');
    r(x + 2, y - 14, 12, 9, '#8a94a6'); r(x + 2, y - 14, 12, 1, b.cor);
    r(x + 7, y - 11, 3, 3, b.pose === 'trabalha' || b.andando ? (pisca ? b.cor : '#fff') : '#4b5363');
    r(x + 1, y - 24, 14, 10, '#c9d1dc'); r(x + 1, y - 24, 14, 1, '#e2e8f0');
    r(x + 3, y - 21, 10, 4, '#1a1f2b');
    const ex = b.dir > 0 ? 1 : -1;
    if (b.pose === 'dorme') { r(x + 4, y - 19, 3, 1, olho); r(x + 9, y - 19, 3, 1, olho); }
    else { r(x + 5 + ex, y - 20, 2, 2, olho); r(x + 9 + ex, y - 20, 2, 2, olho); }
    r(x + 7, y - 28, 2, 4, '#8a94a6'); r(x + 6, y - 30, 4, 2, pisca && b.pose !== 'dorme' ? b.cor : '#6b7280');

    const frente = b.dir > 0 ? x + 14 : x - 4;
    if (agora < b.comemoraAte) { r(x - 1, y - 21, 2, 7, '#7a8396'); r(x + 15, y - 21, 2, 7, '#7a8396'); }
    else if (b.pose === 'trabalha') { const dig = Math.floor(t * 10) % 2; r(frente, y - 12 + dig, 6, 2, '#7a8396'); r(frente + (b.dir > 0 ? -1 : 3), y - 10 - dig, 6, 2, '#6b7386'); }
    else if (b.carrega) { r(frente, y - 13, 6, 2, '#7a8396'); envelope(b.dir > 0 ? x + 15 : x - 7, y - 19); }
    else { r(x, y - 13 + passo, 2, 6, '#7a8396'); r(x + 14, y - 13 + (1 - passo), 2, 6, '#7a8396'); }

    // crachá: nome na cor do robô e o cargo embaixo
    ctx.font = `4px ${FONTE}`;
    const lc = Math.ceil(ctx.measureText(b.nome).width) + 4;
    r(Math.round(b.x - lc / 2), y - 39, lc, 7, 'rgba(11,14,23,.75)');
    texto(b.nome, b.x, y - 34, 4, b.cor, 'center');
    const bl = b.balao && agora < b.balao.ate ? b.balao : null;
    if (bl) balao(b.x, y - 42, bl.texto, bl.cor);
    else texto(b.cargo, b.x, y - 41, 3, '#b4bbcc', 'center');
  }

  // ---------- comportamento ----------
  function estadoDaFrente(chave) {
    const a = cena.agora || {};
    const parado = !a.modo || a.modo === 'desligado' || /fora da janela/i.test(a.fazendo || '');
    const conteudoRecente = Date.now() - cena.ultimoConteudo < 3 * 60 * 1000;
    const ativo = !a.alerta && (cena.ocupada === chave || (chave === 'fabrica' && conteudoRecente));
    return { ativo, dormindo: !ativo && parado && chave !== 'fabrica' };
  }

  function falar(b, txt, ms = 4000, cor) { b.balao = { texto: txt, ate: agoraMs() + ms, cor }; }
  const PAPOS = ['☕ pausa pro café', '🔧 conferindo a mesa', '👀 de olho no feed', '⏳ esperando o ciclo', '🤖 bip bop', '📈 bora vender'];

  function escolherPasseio(b) {
    const s = Math.random();
    if (s < 0.25) return { x: CAFE.x - 14 + Math.random() * 10, y: CAFE.y + Math.random() * 10, fala: '☕ pausa pro café' };
    if (s < 0.45) { const e = ESTACOES[b.chave]; return { x: e.cx + 26, y: 152, fala: '🔧 conferindo a mesa' }; }
    return { x: 20 + Math.random() * 440, y: 150 + Math.random() * 38, fala: Math.random() < 0.35 ? PAPOS[Math.floor(Math.random() * PAPOS.length)] : null };
  }

  function atualizarRobo(b, dt) {
    const agora = agoraMs();
    const st = estadoDaFrente(b.chave);
    const a = cena.agora || {};
    let alvo;
    if (a.alerta) { alvo = { x: 240 + (robos.indexOf(b) - 1.5) * 24, y: 168 }; if (!b.balao || agora > b.balao.ate) falar(b, '🚨 conta errada no Chrome!', 3000, '#ff3b3b'); }
    else if (st.ativo) {
      const e = ESTACOES[b.chave];
      alvo = { x: e.cx + 26, y: 152 };
      const txt = b.chave === 'fabrica' && !cena.ocupada ? (cena.ultimoConteudoTxt || 'produzindo conteúdo') : (a.fazendo || 'trabalhando');
      if (!b.balao || agora > b.balao.ate || b.balao.trabalho) b.balao = { texto: `${e.emoji} ${corta(txt, 46)}`, ate: agora + 1500, trabalho: true };
    } else if (st.dormindo) {
      alvo = b.base;
      if (b.balao && b.balao.trabalho) b.balao = null;
    } else {
      if (b.balao && b.balao.trabalho) b.balao = null;
      if (!b.alvo || b.alvo.dorme || b.alvo.trabalho) b.alvo = null;
      if (!b.alvo && agora > b.espera) b.alvo = escolherPasseio(b);
      alvo = b.alvo;
    }
    if (alvo && st.ativo) alvo = { ...alvo, trabalho: true };
    if (alvo && st.dormindo) alvo = { ...alvo, dorme: true };

    b.andando = false;
    if (alvo) {
      const dx = alvo.x - b.x, dy = alvo.y - b.y, dist = Math.hypot(dx, dy);
      const vel = st.ativo || a.alerta ? 46 : 26;
      if (dist > 1.5) {
        b.andando = true; b.pose = 'anda';
        b.x += (dx / dist) * Math.min(dist, vel * dt); b.y += (dy / dist) * Math.min(dist, vel * dt);
        if (Math.abs(dx) > 0.5) b.dir = dx > 0 ? 1 : -1;
      } else if (st.ativo) { b.pose = 'trabalha'; b.dir = -1; }
      else if (st.dormindo) {
        b.pose = 'dorme';
        if (Math.random() < dt * 0.8) emitir({ tipo: 'z', x: b.x + 4, y: b.y - 28, vx: 6, vy: -9, g: 0, cor: '#c9d1dc', vida: 2.4 });
      } else if (!a.alerta && b.alvo) {
        b.pose = 'parado';
        if (b.alvo.fala) falar(b, b.alvo.fala, 2500);
        b.espera = agora + 2500 + Math.random() * 5000; b.alvo = null;
      } else b.pose = 'parado';
    }
    if (b.carrega && agora > b.carrega) b.carrega = 0;
  }

  // ---------- efeitos ----------
  function emitir(p) { if (cena.particulas.length < 200) cena.particulas.push({ vida: 1.6, idade: 0, g: 60, tam: 2, ...p }); }
  function desenharParticulas(dt) {
    cena.particulas = cena.particulas.filter((p) => (p.idade += dt) < p.vida);
    for (const p of cena.particulas) {
      p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.tipo === 'coracao') coracao(p.x, p.y, p.cor);
      else if (p.tipo === 'z') letraZ(p.x, p.y, p.cor);
      else if (p.tipo === 'envelope') envelope(p.x, p.y);
      else if (p.tipo === 'texto') texto(p.texto, p.x, p.y, 6, p.cor, 'center');
      else r(p.x, p.y, p.tam, p.tam, p.cor);
    }
  }

  function estacaoDoTexto(txt) {
    const s = String(txt || '');
    if (/prospec|procurando leads|hashtag|qualific/i.test(s)) return 'mina';
    if (/curt|coment|seguin|segue|seguir|engaj/i.test(s)) return 'engajamento';
    if (/v[ií]deo|reel|roteiro|quadro|tiktok|carross|publica/i.test(s)) return 'fabrica';
    if (/DM|mensag|abordag|r[ée]plica|follow|Direct|conversa|envi/i.test(s)) return 'correio';
    return null;
  }
  function estacaoDoItem(i) {
    if (i.cat === 'dm') return 'correio';
    if (i.cat === 'engajamento') return 'engajamento';
    if (i.cat === 'conteudo') return 'fabrica';
    if (i.cat === 'lead') return /Direct|respondeu/i.test(i.titulo) ? 'correio' : 'mina';
    if (i.cat === 'erro') return estacaoDoTexto(`${i.titulo} ${i.texto}`);
    return null;
  }

  function efeito(i) {
    const chave = estacaoDoItem(i);
    if (!chave) return;
    const b = robos.find((x) => x.chave === chave);
    const agora = agoraMs();
    if (i.nivel === 'erro') { b.erroAte = agora + 8000; falar(b, `⚠️ ${corta(i.texto || i.titulo, 46)}`, 8000, '#ff3b3b'); return; }
    b.puloAte = agora + 600; b.comemoraAte = agora + 1500;
    falar(b, `${ESTACOES[chave].emoji} ${corta(i.texto || i.titulo, 46)}`, 6000, b.cor);
    const hx = b.x, hy = b.y - 30;
    if (chave === 'correio') {
      if (/respondeu/i.test(i.titulo)) { cena.bandeiraAte = agora + 15000; emitir({ tipo: 'texto', texto: 'RESPOSTA!', x: hx, y: hy - 22, vx: 0, vy: -10, g: 0, cor: '#4ade80', vida: 2.5 }); }
      else { emitir({ tipo: 'envelope', x: hx, y: hy, vx: 50, vy: -70, g: 0, vida: 2.4 }); emitir({ tipo: 'texto', texto: '+1 DM', x: hx, y: hy - 18, vx: 0, vy: -12, g: 0, cor: '#60a5fa', vida: 2 }); }
    } else if (chave === 'engajamento') {
      for (let k = 0; k < 7; k++) emitir({ tipo: 'coracao', x: hx - 6 + k * 2, y: hy, vx: -25 + Math.random() * 50, vy: -20 - Math.random() * 25, g: 0, cor: k % 2 ? '#ff5c8a' : '#fb7185', vida: 2.2 });
    } else if (chave === 'mina') {
      for (let k = 0; k < 12; k++) emitir({ x: hx, y: hy + 10, vx: -50 + Math.random() * 100, vy: -60 - Math.random() * 30, g: 120, cor: k % 3 ? '#fb923c' : '#f2d330', tam: 3, vida: 1.3 });
      emitir({ tipo: 'texto', texto: '+LEAD', x: hx, y: hy - 18, vx: 0, vy: -12, g: 0, cor: '#fb923c', vida: 2 });
    } else if (chave === 'fabrica') {
      for (let k = 0; k < 16; k++) emitir({ x: hx, y: hy + 6, vx: -50 + Math.random() * 100, vy: -60 - Math.random() * 30, g: 110, cor: '#f2d330', vida: 1.2 });
    }
  }

  // ---------- laço ----------
  function quadro(ms) {
    requestAnimationFrame(quadro);
    if (canvas.offsetParent === null) { cena.ultimoQuadro = ms; return; } // tela escondida: não desenha
    if (reduzir && ms - cena.ultimoQuadro < 250) return;
    const dt = Math.min(0.1, (ms - (cena.ultimoQuadro || ms)) / 1000);
    cena.ultimoQuadro = ms;
    const t = ms / 1000;
    ctx.setTransform(S, 0, 0, S, 0, 0); ctx.imageSmoothingEnabled = false;
    parede(t); piso();
    const est = Object.fromEntries(Object.keys(ESTACOES).map((k) => [k, estadoDaFrente(k)]));
    estacaoRadar(t, est.mina.ativo); estacaoCorreio(t, est.correio.ativo); estacaoEngajamento(t, est.engajamento.ativo); estacaoFabrica(t, est.fabrica.ativo, dt); lounge(t);
    for (const b of robos) atualizarRobo(b, dt);
    [...robos].sort((a, b) => a.y - b.y).forEach((b) => desenharRobo(b, t));
    desenharParticulas(dt);
    const hora = new Date().getHours();
    if (hora < 6 || hora >= 18) { ctx.fillStyle = 'rgba(10,12,40,.18)'; ctx.fillRect(0, 0, W, H); }
    if (cena.agora && cena.agora.alerta && Math.floor(t * 2) % 2 === 0) { ctx.fillStyle = 'rgba(255,40,40,.14)'; ctx.fillRect(0, 0, W, H); }
  }

  // clicar num robô: ele acena e a lista do Ao vivo filtra pela frente dele
  canvas.addEventListener('click', (ev) => {
    const ret = canvas.getBoundingClientRect();
    const x = ((ev.clientX - ret.left) / ret.width) * W, y = ((ev.clientY - ret.top) / ret.height) * H;
    const b = robos.find((rb) => Math.abs(rb.x - x) < 11 && y < rb.y + 3 && y > rb.y - 34);
    if (!b) return;
    b.puloAte = agoraMs() + 600;
    falar(b, `👋 oi, sou ${b.nome[0]}${b.nome.slice(1).toLowerCase()}! cuido de ${{ mina: 'achar leads', correio: 'DMs e Direct', engajamento: 'curtir e seguir', fabrica: 'vídeos e posts' }[b.chave]}`, 3500, b.cor);
    const chip = document.querySelector(`#aovivo-filtros .chip[data-cat="${ESTACOES[b.chave].filtro}"]`);
    if (chip) chip.click();
  });
  canvas.addEventListener('mousemove', (ev) => {
    const ret = canvas.getBoundingClientRect();
    const x = ((ev.clientX - ret.left) / ret.width) * W, y = ((ev.clientY - ret.top) / ret.height) * H;
    canvas.style.cursor = robos.some((rb) => Math.abs(rb.x - x) < 11 && y < rb.y + 3 && y > rb.y - 34) ? 'pointer' : 'default';
  });

  window.cenaAoVivo = {
    // chamado pelo quadro Ao vivo a cada 8 s; `novos` vazio na primeira carga
    atualizar(agora, itens, novos) {
      cena.agora = agora;
      cena.ocupada = agora && agora.ocupado ? (estacaoDoTexto(agora.fazendo) || 'correio') : null;
      for (const i of itens || []) {
        const q = Date.parse(i.quando) || 0;
        if (i.cat === 'conteudo' && q > cena.ultimoConteudo) { cena.ultimoConteudo = q; cena.ultimoConteudoTxt = i.titulo; }
      }
      (novos || []).slice(0, 6).forEach((i, k) => setTimeout(() => efeito(i), k * 900));
    },
  };
  requestAnimationFrame(quadro);
})();
