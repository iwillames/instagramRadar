// BACKUP da versão 1 da cena (05/10/2026): oficina com 4 estações fixas, robôs parados.
// Para voltar a ela: copiar este arquivo por cima de public/aovivo-cena.js e,
// em style.css, trocar o aspect-ratio do #cena-canvas para 384 / 120.
// ---------------------------------------------------------------
// Ao vivo · oficina dos robôs (pixel-art estilo Minecraft)
// Só desenho: lê o mesmo /api/atividades do quadro Ao vivo e não dispara nada no agente.
// Quatro estações = quatro frentes do gestor. O robô da estação ocupada trabalha;
// cada atividade nova vira um efeito (envelope sai, corações sobem, minério pula).
// ---------------------------------------------------------------
(() => {
  const W = 384, H = 120, CHAO = 96;
  const canvas = document.getElementById('cena-canvas');
  if (!canvas) return;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const reduzir = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const ESTACOES = [
    { chave: 'mina', ox: 0, nome: '⛏️ Mina de leads' },
    { chave: 'correio', ox: 96, nome: '✉️ Correio do Direct' },
    { chave: 'engajamento', ox: 192, nome: '❤️ Engajamento' },
    { chave: 'fabrica', ox: 288, nome: '🖨️ Fábrica de conteúdo' },
  ];
  const cena = {
    agora: null, ocupada: null, ultimoConteudo: 0, particulas: [],
    erroAte: {}, bandeiraAte: 0, impressao: 4, ultimoQuadro: 0,
  };

  // ruído determinístico para a textura dos blocos (não pisca entre quadros)
  const ruido = (x, y) => { const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return n - Math.floor(n); };
  const r = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); };

  function bloco(x, y, base, claro, escuro, minerio) {
    r(x, y, 16, 16, base);
    for (let i = 0; i < 16; i += 2) for (let j = 0; j < 16; j += 2) {
      const n = ruido(x + i, y + j);
      if (n > 0.82) r(x + i, y + j, 2, 2, claro); else if (n < 0.14) r(x + i, y + j, 2, 2, escuro);
    }
    if (minerio) for (const [i, j] of [[3, 3], [9, 5], [5, 10], [11, 11]]) r(x + i, y + j, 2, 2, minerio);
  }

  function ceu(t) {
    const h = new Date().getHours();
    const noite = h < 6 || h >= 18;
    const g = ctx.createLinearGradient(0, 0, 0, CHAO);
    if (noite) { g.addColorStop(0, '#070b1c'); g.addColorStop(1, '#1b2448'); } else { g.addColorStop(0, '#5aa9f0'); g.addColorStop(1, '#a9dcff'); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, CHAO);
    if (noite) {
      for (let i = 0; i < 40; i++) {
        const x = Math.floor(ruido(i, 1) * W), y = Math.floor(ruido(i, 2) * 60);
        if (ruido(i, 3) + Math.sin(t * 2 + i) * 0.15 > 0.4) r(x, y, 1, 1, '#dfe6ff');
      }
      r(330, 10, 10, 10, '#e9edf7'); r(332, 12, 3, 3, '#c5cbe0');
    } else {
      r(330, 10, 12, 12, '#ffe066'); r(332, 12, 8, 8, '#fff3a8');
      for (let k = 0; k < 3; k++) {
        const x = ((t * 4 + k * 140) % (W + 60)) - 40, y = 14 + k * 9;
        r(x, y, 30, 6, '#ffffff'); r(x + 6, y - 4, 16, 4, '#ffffff');
      }
    }
  }

  function chao() {
    for (let x = 0; x < W; x += 16) {
      bloco(x, CHAO, '#8a5a35', '#9c6a42', '#6e4428');
      r(x, CHAO, 16, 4, '#5fa83a');
      for (let i = 0; i < 16; i += 2) if (ruido(x + i, 7) > 0.5) r(x + i, CHAO + 4, 2, 2, '#5fa83a');
      r(x, CHAO, 16, 1, '#7cc94c');
    }
  }

  // robô 12×21 px; (x, y) = canto esquerdo, linha dos pés
  function robo(x, y, o) {
    const pisca = Math.floor(o.t * 3) % 2 === 0;
    const olho = o.erro ? (pisca ? '#ff3b3b' : '#7a1010') : o.dormindo ? '#3a3f4f' : '#fb923c';
    if (o.dormindo) y += 2;
    r(x + 3, y - 3, 2, 3, '#4b5363'); r(x + 7, y - 3, 2, 3, '#4b5363');
    r(x + 2, y - 9, 8, 6, '#8a94a6'); r(x + 2, y - 9, 8, 1, '#a3adbf');
    r(x + 5, y - 7, 2, 2, o.ativo ? (pisca ? '#fb923c' : '#ffd29a') : '#4b5363');
    r(x + 1, y - 17, 10, 8, '#c9d1dc'); r(x + 1, y - 17, 10, 1, '#e2e8f0');
    r(x + 2, y - 15, 8, 3, '#1a1f2b');
    if (o.dormindo) { r(x + 3, y - 13, 2, 1, olho); r(x + 7, y - 13, 2, 1, olho); }
    else { r(x + 3, y - 14, 2, 1, olho); r(x + 7, y - 14, 2, 1, olho); }
    r(x + 5, y - 20, 1, 3, '#8a94a6'); r(x + 4, y - 21, 3, 1, o.ativo && pisca ? '#4ade80' : '#6b7280');
    r(x, y - 9, 2, 4, '#7a8396');
    if (o.erro) { r(x + 5, y - 30, 2, 5, '#ff3b3b'); r(x + 5, y - 24, 2, 2, '#ff3b3b'); }
  }

  function bracoDireito(x, y, pose) {
    if (pose === 'picareta-cima') {
      r(x + 10, y - 9, 2, 3, '#7a8396');
      for (let k = 0; k < 6; k++) r(x + 11 + Math.floor(k / 2), y - 10 - k, 1, 1, '#8b5a2b');
      r(x + 11, y - 18, 7, 2, '#a7b0bd');
    } else if (pose === 'picareta-baixo') {
      r(x + 10, y - 8, 2, 2, '#7a8396');
      r(x + 12, y - 8, 6, 1, '#8b5a2b');
      r(x + 17, y - 11, 2, 7, '#a7b0bd');
    } else if (pose === 'acena') {
      r(x + 10, y - 13, 2, 5, '#7a8396');
    } else {
      r(x + 10, y - 9, 2, 4, '#7a8396');
    }
  }

  function envelope(x, y) { r(x, y, 7, 5, '#f5f5f5'); r(x + 1, y + 1, 1, 1, '#c9c9c9'); r(x + 2, y + 2, 3, 1, '#c9c9c9'); r(x + 5, y + 1, 1, 1, '#c9c9c9'); }
  function coracao(x, y, c) { r(x, y, 2, 1, c); r(x + 3, y, 2, 1, c); r(x - 1, y + 1, 7, 2, c); r(x, y + 3, 5, 1, c); r(x + 1, y + 4, 3, 1, c); r(x + 2, y + 5, 1, 1, c); }
  function letraZ(x, y, c) { r(x, y, 3, 1, c); r(x + 1, y + 1, 1, 1, c); r(x, y + 2, 3, 1, c); }

  function emitir(p) { if (cena.particulas.length < 160) cena.particulas.push({ vida: 1.6, idade: 0, g: 60, tam: 2, ...p }); }

  function estacaoMina(ox, t, st) {
    bloco(ox + 44, CHAO - 16, '#7d7d7d', '#9a9a9a', '#5c5c5c', '#fb923c');
    bloco(ox + 44, CHAO - 32, '#7d7d7d', '#9a9a9a', '#5c5c5c', '#f2d330');
    bloco(ox + 60, CHAO - 16, '#7d7d7d', '#9a9a9a', '#5c5c5c', '#fb923c');
    // baú dos leads
    r(ox + 4, CHAO - 12, 14, 12, '#a0662b'); r(ox + 4, CHAO - 12, 14, 2, '#7a4a1c'); r(ox + 4, CHAO - 7, 14, 1, '#5a3510'); r(ox + 10, CHAO - 8, 2, 3, '#c9d1dc');
    const golpe = st.ativo && Math.floor(t * 4) % 2 === 0;
    const x = ox + 24;
    robo(x, CHAO + (st.ativo ? 0 : Math.round(Math.sin(t * 1.5))), { t, ...st });
    if (!st.dormindo) bracoDireito(x, CHAO, st.ativo ? (golpe ? 'picareta-baixo' : 'picareta-cima') : 'picareta-cima');
    if (st.ativo && golpe && Math.random() < 0.35) emitir({ x: ox + 44, y: CHAO - 10, vx: -20 + Math.random() * 30, vy: -40 - Math.random() * 30, cor: Math.random() < 0.3 ? '#fb923c' : '#9a9a9a', vida: 0.8 });
  }

  function estacaoCorreio(ox, t, st) {
    r(ox + 67, CHAO - 18, 3, 18, '#6b4423');
    r(ox + 60, CHAO - 28, 18, 11, '#c0392b'); r(ox + 60, CHAO - 28, 18, 2, '#e74c3c'); r(ox + 62, CHAO - 24, 8, 2, '#3b0d08');
    const bandeira = performance.now() < cena.bandeiraAte;
    if (bandeira) { r(ox + 78, CHAO - 34, 1, 10, '#555'); r(ox + 79, CHAO - 34, 5, 4, '#f2d330'); }
    else { r(ox + 78, CHAO - 24, 6, 1, '#555'); }
    const x = ox + 30;
    robo(x, CHAO + (st.ativo ? 0 : Math.round(Math.sin(t * 1.5 + 1))), { t, ...st });
    if (!st.dormindo) bracoDireito(x, CHAO, st.ativo ? 'carrega' : null);
    if (st.ativo) {
      const k = (Math.sin(t * 2.2) + 1) / 2;
      envelope(x + 12 + k * (ox + 60 - x - 14), CHAO - 12 - Math.sin(k * Math.PI) * 14);
    }
  }

  function estacaoEngajamento(ox, t, st) {
    bloco(ox + 56, CHAO - 16, '#6b3f22', '#7d4c2b', '#55301a');
    coracao(ox + 61, CHAO - 11, '#ff5c8a');
    const x = ox + 32;
    robo(x, CHAO + (st.ativo ? 0 : Math.round(Math.sin(t * 1.5 + 2))), { t, ...st });
    if (!st.dormindo) bracoDireito(x, CHAO, st.ativo && Math.floor(t * 3) % 2 === 0 ? 'acena' : null);
    if (st.ativo && Math.random() < 0.06) emitir({ tipo: 'coracao', x: ox + 60, y: CHAO - 20, vx: -8 + Math.random() * 16, vy: -25, g: 0, cor: '#ff5c8a', vida: 2 });
  }

  function estacaoFabrica(ox, t, st, dt) {
    const x0 = ox + 50;
    r(x0, CHAO - 30, 3, 30, '#2b2f3a'); r(x0 + 29, CHAO - 30, 3, 30, '#2b2f3a'); r(x0, CHAO - 30, 32, 3, '#2b2f3a');
    r(x0 + 3, CHAO - 4, 26, 2, '#4b5363');
    if (st.ativo) {
      cena.impressao += dt * 1.2;
      if (cena.impressao > 16) { cena.impressao = 2; for (let i = 0; i < 10; i++) emitir({ x: x0 + 16, y: CHAO - 20, vx: -30 + Math.random() * 60, vy: -40 - Math.random() * 20, cor: '#f2d330', vida: 0.9 }); }
    }
    const alt = Math.floor(cena.impressao);
    for (let i = 0; i < alt; i++) r(x0 + 11, CHAO - 5 - i, 10, 1, i % 2 ? '#fb923c' : '#f59e0b');
    const bico = st.ativo ? x0 + 14 + Math.sin(t * 5) * 6 : x0 + 4;
    const ny = CHAO - 10 - alt;
    r(x0 + 3, ny + 1, 26, 1, '#6b7280');
    r(bico, ny - 2, 4, 4, '#c9d1dc'); r(bico + 1, ny + 2, 2, 1, st.ativo ? '#fb923c' : '#6b7280');
    const x = ox + 22;
    robo(x, CHAO + (st.ativo ? 0 : Math.round(Math.sin(t * 1.5 + 3))), { t, ...st });
    if (!st.dormindo) bracoDireito(x, CHAO, st.ativo ? 'acena' : null);
  }

  function desenharParticulas(dt) {
    cena.particulas = cena.particulas.filter((p) => (p.idade += dt) < p.vida);
    for (const p of cena.particulas) {
      p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.tipo === 'coracao') coracao(p.x, p.y, p.cor);
      else if (p.tipo === 'z') letraZ(p.x, p.y, p.cor);
      else if (p.tipo === 'envelope') envelope(p.x, p.y);
      else r(p.x, p.y, p.tam, p.tam, p.cor);
    }
  }

  // estação ocupada agora: o agente diz em texto o que está fazendo
  function estacaoDoTexto(txt) {
    const s = String(txt || '');
    if (/prospec|procurando leads|hashtag|qualific/i.test(s)) return 'mina';
    if (/curt|coment|seguin|segue|engaj/i.test(s)) return 'engajamento';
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
    const est = estacaoDoItem(i);
    if (!est) return;
    const ox = ESTACOES.find((e) => e.chave === est).ox;
    if (i.nivel === 'erro') { cena.erroAte[est] = performance.now() + 8000; return; }
    if (est === 'correio') {
      if (/respondeu/i.test(i.titulo)) { cena.bandeiraAte = performance.now() + 15000; emitir({ tipo: 'envelope', x: ox + 20, y: 4, vx: 30, vy: 10, g: 20, vida: 1.6 }); }
      else emitir({ tipo: 'envelope', x: ox + 64, y: CHAO - 30, vx: 45, vy: -55, g: 0, vida: 2.2 });
    } else if (est === 'engajamento') {
      for (let k = 0; k < 6; k++) emitir({ tipo: 'coracao', x: ox + 58 + k * 2, y: CHAO - 20, vx: -20 + Math.random() * 40, vy: -20 - Math.random() * 25, g: 0, cor: k % 2 ? '#ff5c8a' : '#fb7185', vida: 2.2 });
    } else if (est === 'mina') {
      for (let k = 0; k < 10; k++) emitir({ x: ox + 52, y: CHAO - 24, vx: -50 + Math.random() * 40, vy: -50 - Math.random() * 30, cor: k % 3 ? '#fb923c' : '#f2d330', tam: 3, vida: 1.2 });
    } else if (est === 'fabrica') {
      for (let k = 0; k < 14; k++) emitir({ x: ox + 66, y: CHAO - 22, vx: -40 + Math.random() * 80, vy: -50 - Math.random() * 30, cor: '#f2d330', vida: 1.1 });
    }
  }

  function estadoDaEstacao(chave, agora) {
    const a = cena.agora || {};
    const parado = !a.modo || a.modo === 'desligado' || /fora da janela/i.test(a.fazendo || '');
    const conteudoRecente = agora - cena.ultimoConteudo < 3 * 60 * 1000;
    const ativo = !a.alerta && (cena.ocupada === chave || (chave === 'fabrica' && conteudoRecente));
    const semChrome = chave !== 'fabrica' && a.modo && !a.chrome;
    return {
      ativo,
      dormindo: !ativo && parado && chave !== 'fabrica',
      erro: Boolean(a.alerta) || semChrome || performance.now() < (cena.erroAte[chave] || 0),
    };
  }

  function quadro(ms) {
    requestAnimationFrame(quadro);
    if (canvas.offsetParent === null) return; // tela escondida: não desenha
    if (reduzir && ms - cena.ultimoQuadro < 250) return;
    const dt = Math.min(0.1, (ms - (cena.ultimoQuadro || ms)) / 1000);
    cena.ultimoQuadro = ms;
    const t = ms / 1000, agora = Date.now();
    ceu(t); chao();
    const est = Object.fromEntries(ESTACOES.map((e) => [e.chave, estadoDaEstacao(e.chave, agora)]));
    estacaoMina(0, t, est.mina);
    estacaoCorreio(96, t, est.correio);
    estacaoEngajamento(192, t, est.engajamento);
    estacaoFabrica(288, t, est.fabrica, dt);
    for (const [i, e] of ESTACOES.entries()) {
      if (est[e.chave].dormindo && Math.random() < dt * 0.7) emitir({ tipo: 'z', x: e.ox + 36 + (i === 3 ? -8 : 0), y: CHAO - 24, vx: 6, vy: -10, g: 0, cor: '#c9d1dc', vida: 2.4 });
    }
    desenharParticulas(dt);
    if (cena.agora && cena.agora.alerta && Math.floor(t * 2) % 2 === 0) { ctx.fillStyle = 'rgba(255,40,40,.12)'; ctx.fillRect(0, 0, W, H); }
  }

  function rotulos() {
    const el = document.getElementById('cena-rotulos');
    if (!el || !cena.agora) return;
    const h = cena.agora.hoje || {};
    const n = (v) => Number(v || 0).toLocaleString('pt-BR');
    const linhas = {
      mina: `fila ${n(h.fila && h.fila.APROVADO)} aprovada(s)`,
      correio: `${n(h.dms)}/${n(h.dms_max)} DMs hoje`,
      engajamento: `❤️ ${n(h.curtidas)}/${n(h.curtidas_max)} · ➕ ${n(h.seguidos)}/${n(h.seguidos_max)}`,
      fabrica: Date.now() - cena.ultimoConteudo < 3 * 60 * 1000 ? 'produzindo…' : 'vídeo diário 18:30',
    };
    const agora = Date.now();
    el.innerHTML = ESTACOES.map((e) => {
      const s = estadoDaEstacao(e.chave, agora);
      const cls = s.erro ? 'erro' : s.ativo ? 'ativo' : '';
      const estado = s.erro ? 'atenção' : s.ativo ? 'trabalhando' : s.dormindo ? 'dormindo' : 'esperando';
      return `<div class="cena-rotulo ${cls}"><b>${e.nome}</b><span>${estado} · ${linhas[e.chave]}</span></div>`;
    }).join('');
  }

  window.cenaAoVivo = {
    // chamado pelo quadro Ao vivo a cada 8 s; `novos` vazio na primeira carga
    atualizar(agora, itens, novos) {
      cena.agora = agora;
      cena.ocupada = agora && agora.ocupado ? (estacaoDoTexto(agora.fazendo) || 'correio') : null;
      for (const i of itens || []) {
        if (i.cat === 'conteudo' && i.quando) cena.ultimoConteudo = Math.max(cena.ultimoConteudo, Date.parse(i.quando) || 0);
      }
      for (const i of novos || []) efeito(i);
      rotulos();
    },
  };
  requestAnimationFrame(quadro);
})();
