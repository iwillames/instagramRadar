// ---------------------------------------------------------------
// Ao vivo · WILPRINTFLOW HQ (16/10/2026: o quadro antigo mostrava 4 robôs; o Isaac pediu um cenário vivo
// para apresentar a clientes). Prédio em corte, um andar por time, robôs que andam até o "ponto de ação".
// Só desenho: lê `robos` e `agora` do mesmo /api/atividades do quadro Ao vivo e não dispara nada no agente.
// Canvas (pixel art, ~20 quadros/s) + camada HTML por cima para o que precisa ser legível e clicável:
// nome, balão, rótulos dos andares, placar. Modo apresentação: tela cheia e nenhum dado pessoal.
// ---------------------------------------------------------------
(() => {
  const sala = document.getElementById('sala-robos');
  if (!sala) return;
  const reduzir = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const QUADRO_MS = 1000 / 20; // ~20 quadros/s: anda liso e gasta pouco
  const VEL = 34; // passos do robô, em pixels lógicos por segundo
  const CHAVE_APRESENTACAO = 'radar.sala.apresentacao';

  // ---------- mapa do prédio (de cima para baixo) ----------
  // Robô fora do mapa (a lista é dinâmica) ganha mesa no andar da área dele.
  const ANDARES = [
    { id: 'cobertura', rotulo: 'Cobertura · estratégia e reunião', parede: '#1d2740', robos: ['rei', 'fio', 'dado', 'tele', 'gil'], esquerda: ['mapa', 'radio'], direita: ['servidor', 'funil', 'reuniao'] },
    { id: 'estudio', rotulo: '2º andar · estúdio de conteúdo', parede: '#291f2e', robos: ['teo', 'eco', 'tok', 'bia'], esquerda: ['camera', 'fundo'], direita: ['ring', 'metricas'] },
    { id: 'escritorio', rotulo: '1º andar · relacionamento', parede: '#1c2133', robos: ['dento', 'duda', 'rui', 'jev', 'luna', 'iris', 'mel', 'lia', 'nina', 'beto', 'ze'], esquerda: ['antena', 'luneta'], direita: ['caixa', 'lab', 'mural'] },
    { id: 'terreo', rotulo: 'Térreo · recepção e copa', parede: '#23262f', robos: ['pipo', 'max'], esquerda: ['porta', 'caixas'], direita: ['placar', 'copa'] },
  ];
  const ANDAR_DA_AREA = { instagram: 'escritorio', bastidores: 'cobertura' };
  // largura de cada objeto e onde o robô para diante dele (dx a partir da esquerda, virado para dir)
  const PROPS = {
    mapa: { w: 26, dx: 13, dir: 1 }, radio: { w: 22, dx: 19, dir: -1 }, servidor: { w: 22, dx: 4, dir: 1 }, funil: { w: 28, dx: 14, dir: 1 },
    camera: { w: 26, dx: 5, dir: 1 }, fundo: { w: 30 }, ring: { w: 24, dx: 12, dir: 1 }, metricas: { w: 26, dx: 13, dir: 1 },
    antena: { w: 26, dx: 11, dir: 1 }, luneta: { w: 20, dx: 17, dir: -1 }, caixa: { w: 20, dx: 10, dir: 1 }, lab: { w: 20, dx: 16, dir: -1 }, mural: { w: 26, dx: 13, dir: 1 },
    porta: { w: 22, dx: 16, dir: -1 }, caixas: { w: 18 }, placar: { w: 50 }, copa: { w: 70 }, reuniao: { w: 83 },
  };
  // ponto de ação de quem está trabalhando (mesmo andar e mesma fileira; senão trabalha na mesa)
  const ALVO = {
    dento: 'luneta', duda: 'antena', luna: 'antena', fox: 'antena', rui: 'caixa', jev: 'caixa', mel: 'caixa', iris: 'lab',
    lia: 'mural', nina: 'mural', beto: 'mural', ze: 'mural',
    teo: 'camera', eco: 'camera', tok: 'ring', bia: 'metricas',
    rei: 'funil', gil: 'funil', fio: 'mapa', dado: 'servidor', tele: 'radio',
    pipo: 'porta', max: 'elevador',
  };
  const CARGA = { duda: 'envelope', luna: 'envelope', fox: 'envelope', mel: 'envelope', rui: 'envelope', pipo: 'caixa', max: 'pasta', rei: 'prancheta', gil: 'prancheta', dado: 'tablet', bia: 'tablet', jev: 'tablet' };
  const OCIOSOS = ['digita', 'olha', 'cafe', 'digita', 'olha', 'estica'];

  // Clique no robô → chip da linha do tempo onde caem as atividades dele (categorias de src/atividades.js).
  // RUI fica em Leads porque "monitorar" e os "@x respondeu" entram como lead; quem não tem chip vai para Tudo.
  const FILTRO = {
    duda: 'dm', luna: 'dm', iris: 'dm', fox: 'dm',
    dento: 'lead', rui: 'lead', jev: 'lead', fio: 'lead', mel: 'lead',
    nina: 'engajamento', lia: 'engajamento', beto: 'engajamento', ze: 'engajamento',
    teo: 'conteudo', eco: 'conteudo', tok: 'conteudo', bia: 'conteudo', pipo: 'conteudo',
  };
  const NOME_FILTRO = { dm: 'DMs', lead: 'Leads', engajamento: 'Engajamento', conteudo: 'Conteúdo' };
  // título do item da linha do tempo → robô que fez (pulo e balão quando algo novo chega)
  const ROBO_DO_TITULO = {
    DM: 'duda', Direct: 'rui', 'Prospecção': 'dento', 'Follow-up': 'fox', Retomada: 'luna', 'Acompanhamento do teste': 'iris',
    'Segundo toque': 'beto', 'Robô de fontes': 'fio', 'Análise do funil': 'gil', Jev: 'jev', Seguir: 'nina', Engajamento: 'lia', 'Comentário confirmado': 'lia',
    'Comentários nos nossos posts': 'ze', 'Fábrica de Reels': 'teo', 'Vídeo diário': 'teo', 'TikTok Negócio': 'tok',
    TikTok: 'bia', 'Relatório': 'rei', Telegram: 'tele',
  };
  const ESTADO_TXT = { trabalhando: 'Trabalhando agora', esperando: 'Esperando a vez', fora_do_horario: 'Fora do horário', pausado: 'Pausado', erro: 'Com erro' };
  // Modo apresentação: no lugar de `fazendo`/`ultimo.texto` (têm @ de lead e trecho de DM), frases genéricas [agora, feito]
  const FRASES = {
    dento: ['procurando leads novos', 'achou um lead novo'], duda: ['enviando uma DM', 'enviou uma DM'], rui: ['lendo o Direct', 'leu o Direct'],
    nina: ['seguindo um perfil', 'seguiu um perfil'], lia: ['curtindo um post', 'curtiu um post'], beto: ['dando o segundo toque', 'deu o segundo toque'],
    ze: ['respondendo um comentário', 'respondeu um comentário'], luna: ['retomando uma conversa', 'retomou uma conversa'],
    iris: ['acompanhando quem está no teste', 'acompanhou um teste'], mel: ['enviando um e-mail', 'enviou um e-mail'],
    fio: ['testando hashtags', 'testou hashtags'], max: ['coletando os dados da conta', 'coletou os dados'], dado: ['lendo as métricas do app', 'leu as métricas'],
    pipo: ['publicando um post', 'publicou um post'], teo: ['gravando o vídeo do dia', 'terminou um vídeo'], eco: ['ouvindo a fala da Lara', 'conferiu uma fala'], tok: ['preparando um TikTok', 'preparou um TikTok'],
    bia: ['lendo as métricas do TikTok', 'leu as métricas'], rei: ['montando o relatório', 'fechou o relatório'], tele: ['avisando pelo Telegram', 'mandou um aviso'],
    gil: ['analisando o funil', 'analisou o funil'], jev: ['entendendo uma resposta', 'entendeu uma resposta'], fox: ['fazendo follow-up', 'fez um follow-up'],
  };
  const frase = (id, i) => (FRASES[id] || ['trabalhando', 'terminou uma tarefa'])[i];

  const st = {
    robos: [], porId: new Map(), sim: new Map(), agora: null, cartao: null, selecionado: null, porRobo: false,
    raf: 0, ultimoQuadro: 0, visivel: true, ponteiro: 'mouse', timerFecha: 0, assinatura: '',
    apresentacao: false, telaCheia: false, particulas: [], elevador: { y: null, alvo: null, espera: 0 }, ativos: new Set(), marcas: [],
  };
  try { st.apresentacao = localStorage.getItem(CHAVE_APRESENTACAO) === '1'; } catch { st.apresentacao = false; }
  let L = null; // layout atual (recalculado ao mudar a largura, a lista de robôs ou quem está pausado)

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const corta = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
  const corValida = (c) => (/^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : '#94a3b8');
  const ruido = (x, y) => { const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return n - Math.floor(n); };
  // no modo apresentação nada de @, link ou nome de pessoa passa, nem nos números do dia
  const limpar = (s) => String(s || '').replace(/https?:\/\/\S+/g, '').replace(/@[\w.]+/g, 'um perfil').replace(/\b(?:o\s+)?Isaac\b/g, 'o dono').trim();
  function haQuanto(iso) {
    const m = (Date.now() - Date.parse(iso)) / 60000;
    if (!Number.isFinite(m)) return '';
    if (m < 1) return 'agora';
    if (m < 60) return `há ${Math.round(m)} min`;
    if (m < 1440) return `há ${Math.round(m / 60)} h`;
    return `há ${Math.round(m / 1440)} d`;
  }

  // ---------- esqueleto ----------
  sala.innerHTML = `
    <div class="sala-topo" id="sala-topo">
      <span class="sala-resumo" id="sala-resumo">carregando os robôs…</span>
      <span class="sala-acoes" id="sala-acoes"></span>
    </div>
    <div class="sala-palco" id="sala-palco">
      <canvas class="sala-canvas" aria-hidden="true"></canvas>
      <div class="sala-camada" id="sala-camada"><div class="sala-rotulos" id="sala-rotulos"></div></div>
    </div>
    <div class="sala-cartao" id="sala-cartao" role="tooltip" hidden></div>`;
  const topo = sala.querySelector('#sala-topo');
  const palco = sala.querySelector('#sala-palco');
  const tela = sala.querySelector('.sala-canvas');
  const camada = sala.querySelector('#sala-camada');
  const rotulos = sala.querySelector('#sala-rotulos');
  const cartao = sala.querySelector('#sala-cartao');
  const tctx = tela.getContext('2d');
  const buf = document.createElement('canvas'); // desenho em 1 px lógico; a tela amplia sem suavizar
  const g = buf.getContext('2d');
  const px = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };

  // ---------- layout ----------
  function montarLayout(cw) {
    // largura lógica pela tela: no celular o prédio fica estreito e as mesas quebram em fileiras (rolagem só vertical)
    const W = Math.round(Math.min(512, Math.max(180, cw / 1.6)));
    const M = W >= 360 ? 8 : 3, PAR = 3, POCO = W >= 360 ? 22 : 14;
    const x0 = M, x1 = W - M, xi0 = x0 + PAR, xs1 = x1 - PAR, xs0 = xs1 - POCO, xi1 = xs0 - 2;
    const IW = xi1 - xi0, CEU = 40, LAJE = 4, CAB = 9, LINHA = 50, RUA = 14, MESA_MIN = 32, MESA_MAX = 44;
    const presentes = new Set(st.robos.map((r) => r.id));
    const conhecidos = new Set(ANDARES.flatMap((a) => a.robos));
    const pausados = st.robos.filter((r) => r.estado === 'pausado' && !r.reuniao).map((r) => r.id);
    // sala de reunião (17/10/2026): quem está na reunião senta na mesa da cobertura enquanto ela acontece
    const naReuniao = st.robos.filter((r) => r.reuniao).map((r) => r.id);
    const lay = { W, M, POCO, x0, x1, xi0, xi1, xs0, xs1, IW, CEU, LAJE, andares: [], mesas: new Map(), alvos: new Map(), copa: new Map(), reuniao: new Map(), paradas: [], placar: null, relogio: null };
    let y = CEU;
    for (const a of ANDARES) {
      const ids = [...a.robos.filter((id) => presentes.has(id)),
        ...st.robos.filter((r) => !conhecidos.has(r.id) && (ANDAR_DA_AREA[r.area] || 'cobertura') === a.id).map((r) => r.id)];
      const itens = [...a.esquerda.map((p) => ({ p })), ...ids.map((id) => ({ id })), ...a.direita.map((p) => ({ p }))]
        .map((i) => ({ ...i, w: i.id ? MESA_MIN : i.p === 'copa' ? 40 + Math.max(2, pausados.length) * 15 : i.p === 'reuniao' ? 44 + Math.max(3, naReuniao.length) * 20 : PROPS[i.p].w }));
      const linhas = [];
      let atual = [], usado = 0;
      for (const it of itens) {
        if (atual.length && usado + it.w > IW) { linhas.push(atual); atual = []; usado = 0; }
        atual.push(it); usado += it.w;
      }
      if (atual.length) linhas.push(atual);
      const andar = { ...a, topo: y, linhas: [] };
      y += LAJE + CAB;
      linhas.forEach((ln, li) => {
        const chao = y + LINHA, key = `${a.id}:${li}`;
        const nm = ln.filter((i) => i.id).length;
        let sobra = IW - ln.reduce((s, i) => s + i.w, 0);
        if (nm) { const cresce = Math.max(0, Math.min(sobra, nm * (MESA_MAX - MESA_MIN))); ln.forEach((i) => { if (i.id) i.w += cresce / nm; }); sobra -= cresce; }
        const vao = Math.max(0, sobra) / (ln.length + 1);
        let x = xi0 + vao;
        for (const i of ln) {
          i.x = x; i.chao = chao; i.key = key;
          if (i.id) lay.mesas.set(i.id, { x: Math.round(x + i.w / 2), chao, key, andar: a.id });
          else {
            const pr = PROPS[i.p];
            if (pr.dx != null) lay.alvos.set(`${a.id}:${i.p}`, { x: Math.round(x + pr.dx), dir: pr.dir || 1, key });
            if (i.p === 'copa') pausados.forEach((id, k) => lay.copa.set(id, { x: Math.round(x + 22 + k * 15), chao: chao - 3, key }));
            if (i.p === 'reuniao') naReuniao.forEach((id, k) => lay.reuniao.set(id, { x: Math.round(x + 20 + k * 20), chao: chao - 3, key, dir: k < naReuniao.length / 2 ? 1 : -1 }));
            if (i.p === 'placar') lay.placar = { x: x + 3, y: chao - 44, w: i.w - 6, h: 24 };
            if (i.p === 'caixas') lay.relogio = { x: x + i.w / 2, y: chao - 38 };
          }
          x += i.w + vao;
        }
        andar.linhas.push({ chao, key, itens: ln });
        y = chao;
      });
      andar.base = y;
      lay.paradas.push(y);
      lay.andares.push(andar);
    }
    lay.baseY = y;
    lay.H = y + RUA;
    const ultima = lay.andares[lay.andares.length - 1];
    lay.alvos.set('terreo:elevador', { x: xs0 - 6, dir: 1, key: ultima.linhas[ultima.linhas.length - 1].key });
    // quem divide o mesmo ponto de ação (time do mural, DUDA/LUNA na antena) fica lado a lado, não empilhado
    const grupos = {};
    for (const [id, m] of lay.mesas) { const a = ALVO[id]; if (a) (grupos[a === 'elevador' ? a : `${m.andar}:${a}`] ||= []).push(id); }
    lay.desloc = new Map();
    for (const ids of Object.values(grupos)) ids.forEach((id, i) => lay.desloc.set(id, Math.round((i - (ids.length - 1) / 2) * 11)));
    return lay;
  }

  function aplicarLayout() {
    const cw = sala.clientWidth;
    if (!cw) return;
    L = montarLayout(cw);
    const altLivre = st.telaCheia ? sala.clientHeight - topo.offsetHeight - 8 : Infinity;
    const k = Math.min(cw / L.W, altLivre / L.H);
    L.k = k;
    palco.style.width = `${Math.floor(L.W * k)}px`;
    palco.style.height = `${Math.floor(L.H * k)}px`;
    camada.style.setProperty('--k', k.toFixed(4));
    buf.width = L.W; buf.height = L.H;
    const dpr = window.devicePixelRatio || 1;
    tela.width = Math.round(L.W * k * dpr); tela.height = Math.round(L.H * k * dpr);
    st.elevador = { y: null, alvo: null, espera: 0 };
    for (const s of st.sim.values()) s.key = null; // reancora todo mundo na casa nova
    montarRotulos();
    desenharTudo();
  }
  function relayoutSePreciso() {
    const ass = `${sala.clientWidth}|${st.telaCheia}|${st.robos.map((r) => r.id).join(',')}|${st.robos.filter((r) => r.estado === 'pausado').map((r) => r.id).join(',')}|${st.robos.filter((r) => r.reuniao).map((r) => r.id).join(',')}`;
    if (ass !== st.assinatura) { st.assinatura = ass; aplicarLayout(); }
  }

  // rótulos fixos (andares, letreiro, placar): posição em pixels lógicos × --k no CSS
  function montarRotulos() {
    const pos = (x, y, extra = '') => `style="--x: ${x.toFixed(1)}; --y: ${y.toFixed(1)};${extra}"`;
    rotulos.innerHTML = [
      `<span class="sala-letreiro" ${pos(L.W / 2, L.CEU - 17)}>WILPRINTFLOW <b>HQ</b></span>`,
      ...L.andares.map((a) => `<span class="sala-andar" ${pos(L.xi0 + 2, a.topo + L.LAJE + 0.5)}>${esc(a.rotulo)}</span>`),
      L.placar ? `<span class="sala-placar" id="sala-placar" ${pos(L.placar.x, L.placar.y, ` --w: ${L.placar.w.toFixed(1)}; --h: ${L.placar.h};`)} title="Placar do dia: DMs a frio contra o teto de hoje, curtidas, seguidos e fila pronta"></span>` : '',
    ].join('');
    atualizarPlacar();
  }
  function atualizarPlacar() {
    const el = rotulos.querySelector('#sala-placar');
    if (!el) return;
    const hj = (st.agora && st.agora.hoje) || {};
    // a frio contra o teto de hoje (o mesmo número do medidor ao lado); servidor antigo cai no total
    const linhas = [
      `DM   ${hj.dms_frio ?? hj.dms ?? 0}/${hj.teto_frio ?? hj.dms_max ?? 0}`,
      `CURT ${hj.curtidas ?? 0}/${hj.curtidas_max ?? 0}`,
      `SEG  ${hj.seguidos ?? 0}/${hj.seguidos_max ?? 0}`,
      `FILA ${(hj.fila && hj.fila.APROVADO) || 0}`,
    ];
    const html = linhas.map((l) => `<span>${esc(l)}</span>`).join('');
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  // ---------- robôs: estado de simulação + botão na camada ----------
  const estadoDe = (s, r) => (Date.now() < s.fx.erro ? 'erro' : (ESTADO_TXT[r.estado] ? r.estado : 'esperando'));
  function simDe(r) {
    let s = st.sim.get(r.id);
    if (!s) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'robo';
      el.dataset.id = r.id;
      el.innerHTML = '<span class="robo-balao" hidden><span></span></span><span class="robo-tag"><i class="robo-luz" aria-hidden="true"></i><b></b></span>';
      camada.appendChild(el);
      s = { el, x: null, y: 0, dir: 1, fase: 'casa', ciclo: false, ate: 0, pose: 'olha', idle: 'olha', idleAte: 0, carga: null, emCasa: true, naCopa: false, key: null, alvoAtivo: null, t0: Math.random() * 10, ultEmissao: 0, lado: '', tx: '', fx: { pulo: 0, comemora: 0, erro: 0, balao: null } };
      st.sim.set(r.id, s);
    }
    return s;
  }
  function balaoDe(r, s) {
    const ap = st.apresentacao;
    if (s.fx.balao && Date.now() < s.fx.balao.ate) return s.fx.balao;
    if (r.reuniao === 'falando') return { tipo: 'trabalho', texto: ap ? 'falando na reunião' : String(r.fazendo || 'na reunião').replace(/^na reunião: /, '🗣 ') };
    if (r.reuniao === 'presente' && estadoDe(s, r) !== 'erro') return null; // na mesa de reunião só quem fala tem balão
    if (estadoDe(s, r) === 'erro') return { tipo: 'erro', texto: ap ? '⚠️ algo falhou; vai tentar de novo' : `⚠️ ${r.ultimo && r.ultimo.nivel === 'erro' ? r.ultimo.texto : `com erro · ${r.hoje || 'veja a linha do tempo'}`}` };
    if (r.estado === 'trabalhando') return { tipo: 'trabalho', texto: ap ? frase(r.id, 0) : (r.fazendo && r.fazendo !== 'trabalhando' ? r.fazendo : frase(r.id, 0)) };
    return null;
  }
  function atualizarRoboDom(r) {
    const s = simDe(r), est = estadoDe(s, r);
    s.el.className = `robo est-${est}${st.selecionado === r.id ? ' selecionado' : ''}${s.lado ? ` lado-${s.lado}` : ''}`;
    s.el.style.setProperty('--cor', corValida(r.cor));
    s.el.querySelector('.robo-tag b').textContent = r.nome || r.id;
    const hoje = st.apresentacao ? limpar(r.hoje) : r.hoje;
    s.el.setAttribute('aria-label', `${r.nome}, ${r.cargo}: ${ESTADO_TXT[est].toLowerCase()}${hoje ? `. Hoje: ${hoje}` : ''}`);
    const b = balaoDe(r, s), el = s.el.querySelector('.robo-balao');
    el.hidden = !b;
    // o span de dentro corta em 2 linhas; o de fora fica livre para a ponta do balão
    if (b) { el.firstChild.textContent = corta(b.texto, 90); el.className = `robo-balao balao-${b.tipo}`; }
  }
  // posição do botão acompanha o robô (só mexe no DOM quando muda)
  function posicionarCamada() {
    const k = L.k;
    for (const r of st.robos) {
      const s = st.sim.get(r.id);
      if (!s || s.x == null) continue;
      const tx = `translate(${((s.x - 10) * k).toFixed(1)}px, ${((s.y - 34) * k).toFixed(1)}px)`;
      if (tx !== s.tx) { s.el.style.transform = tx; s.tx = tx; }
      const lado = s.x < L.W * 0.2 ? 'esq' : s.x > L.W * 0.8 ? 'dir' : '';
      if (lado !== s.lado) { s.el.classList.toggle('lado-esq', lado === 'esq'); s.el.classList.toggle('lado-dir', lado === 'dir'); s.lado = lado; }
    }
  }

  // ---------- simulação ----------
  function andar(s, tx, dt) {
    const d = tx - s.x;
    if (Math.abs(d) <= 0.5) { s.x = tx; return true; }
    s.dir = d > 0 ? 1 : -1;
    s.pose = 'anda';
    s.x += s.dir * Math.min(Math.abs(d), VEL * dt);
    return false;
  }
  function passoRobo(r, s, dt) {
    const mesa = L.mesas.get(r.id);
    if (!mesa) return;
    const est = estadoDe(s, r), agora = Date.now(), anima = !reduzir.matches;
    const naReu = r.reuniao ? L.reuniao.get(r.id) : null;
    const naCopa = !naReu && est === 'pausado' ? L.copa.get(r.id) : null;
    const casa = naReu || naCopa || { x: mesa.x - 4, chao: mesa.chao, key: mesa.key };
    // pausado vai dormir na copa, quem vai à reunião senta na mesa dela e quem volta vai à própria mesa: sem caminhada
    if (s.key !== casa.key || s.naCopa !== Boolean(naCopa) || s.naReuniao !== Boolean(naReu) || s.x == null) {
      Object.assign(s, { x: casa.x, key: casa.key, naCopa: Boolean(naCopa), naReuniao: Boolean(naReu), fase: 'casa', ciclo: false, carga: null, alvoAtivo: null });
    }
    s.y = casa.chao;
    if (naCopa) { s.emCasa = true; s.pose = 'dorme'; return; }
    if (naReu) { s.emCasa = true; s.x = casa.x; s.dir = naReu.dir; s.pose = r.reuniao === 'falando' ? 'acao' : 'olha'; return; }
    const nomeAlvo = ALVO[r.id];
    const alvo = nomeAlvo && L.alvos.get(nomeAlvo === 'elevador' ? 'terreo:elevador' : `${mesa.andar}:${nomeAlvo}`);
    if (est === 'trabalhando' && anima && alvo && alvo.key === casa.key) {
      // ciclo de quem trabalha: mesa → vai ao ponto de ação (com a carga) → age → volta
      if (!s.ciclo) { s.ciclo = true; s.fase = 'casa'; s.ate = agora + 800; }
      if (s.fase === 'casa') {
        s.emCasa = true; s.pose = 'digita'; s.x = casa.x;
        if (agora > s.ate) { s.fase = 'ida'; s.carga = CARGA[r.id] || null; }
      } else if (s.fase === 'ida') {
        s.emCasa = false;
        const ax = Math.max(L.xi0 + 8, Math.min(L.xi1 - 8, alvo.x + (L.desloc.get(r.id) || 0)));
        if (andar(s, ax, dt)) { s.fase = 'acao'; s.dir = alvo.dir; s.ate = agora + 3200 + Math.random() * 2500; }
      } else if (s.fase === 'acao') {
        s.emCasa = false; s.pose = 'acao'; s.dir = alvo.dir; s.alvoAtivo = nomeAlvo;
        emitirAcao(r, s, nomeAlvo, agora);
        if (agora > s.ate) { s.fase = 'volta'; s.carga = null; s.alvoAtivo = null; }
      } else {
        s.emCasa = false; s.carga = null;
        if (andar(s, casa.x, dt)) { s.fase = 'casa'; s.emCasa = true; s.ate = agora + 2500 + Math.random() * 3000; }
      }
    } else {
      s.ciclo = false; s.alvoAtivo = null; s.carga = null;
      if (Math.abs(s.x - casa.x) > 0.5) {
        if (anima) { s.emCasa = false; andar(s, casa.x, dt); return; }
        s.x = casa.x;
      }
      s.x = casa.x; s.emCasa = true;
      if (est === 'trabalhando') s.pose = 'digita';
      else if (est === 'esperando') {
        if (agora > s.idleAte) { s.idle = OCIOSOS[Math.floor(Math.random() * OCIOSOS.length)]; s.idleAte = agora + 3000 + Math.random() * 5000; }
        s.pose = anima ? s.idle : 'olha';
      } else s.pose = 'olha'; // erro e fora do horário ficam diante do monitor
    }
    if (s.emCasa && agora < s.fx.comemora) s.pose = 'comemora';
  }
  function atualizarElevador(dt) {
    const e = st.elevador, p = L.paradas, terreo = p[p.length - 1];
    if (e.y == null) e.y = terreo;
    if (reduzir.matches) return;
    const max = st.sim.get('max');
    if (max && (max.fase === 'ida' || max.fase === 'acao') && max.ciclo) e.alvo = terreo; // MAX chama o elevador
    if (e.alvo == null && Date.now() > e.espera) e.alvo = p[Math.floor(Math.random() * p.length)];
    if (e.alvo != null) {
      const d = e.alvo - e.y;
      if (Math.abs(d) < 0.5) { e.y = e.alvo; e.alvo = null; e.espera = Date.now() + 4000 + Math.random() * 6000; }
      else e.y += Math.sign(d) * Math.min(Math.abs(d), 26 * dt);
    }
  }

  // ---------- partículas ----------
  function emitir(p) { if (st.particulas.length < 160 && !reduzir.matches) st.particulas.push({ idade: 0, vida: 1.4, g: 0, cor: '#fb923c', tipo: 'px', ...p }); }
  function emitirAcao(r, s, alvo, agora) {
    if (agora - s.ultEmissao < 480) return;
    s.ultEmissao = agora;
    const x = s.x, y = s.y, cor = corValida(r.cor), d = s.dir;
    const mapa = {
      antena: () => emitir({ tipo: 'envelope', x: x + 6 * d, y: y - 24, vx: -4, vy: -16, vida: 1.6 }),
      luneta: () => emitir({ tipo: 'brilho', x: x - 14 - Math.random() * 6, y: y - 40 - Math.random() * 4, vx: 0, vy: 0, vida: 0.6, cor: '#fde68a' }),
      caixa: () => emitir({ tipo: 'envelope', x: x - 3, y: y - 30, vx: -8 + Math.random() * 16, vy: -10, g: 30, vida: 1 }),
      lab: () => emitir({ tipo: 'bolha', x: x - 9 + Math.random() * 3, y: y - 20, vx: 0, vy: -10, vida: 1.2, cor: '#86efac' }),
      mural: () => emitir({ tipo: r.id === 'nina' ? 'mais' : r.id === 'ze' ? 'balao' : 'coracao', x: x - 2 + Math.random() * 6, y: y - 44, vx: -5 + Math.random() * 10, vy: -12, vida: 1.4, cor: r.id === 'beto' ? '#f2d330' : '#f472b6' }),
      ring: () => emitir({ tipo: 'nota', x: x + 8, y: y - 30, vx: 6, vy: -12, vida: 1.4, cor: Math.random() < 0.5 ? '#25f4ee' : '#ff2d55' }),
      metricas: () => emitir({ tipo: 'brilho', x: x - 6 + Math.random() * 12, y: y - 46, vx: 0, vy: -4, vida: 0.7, cor: '#25f4ee' }),
      funil: () => emitir({ tipo: 'brilho', x: x - 6 + Math.random() * 12, y: y - 46, vx: 0, vy: -4, vida: 0.7, cor: '#f2d330' }),
      mapa: () => { for (let k = 0; k < 3; k++) emitir({ x: x - 4 + Math.random() * 8, y: y - 34, vx: -20 + Math.random() * 40, vy: -20, g: 60, vida: 0.7, cor: k % 2 ? '#fb923c' : '#f2d330' }); },
      servidor: () => emitir({ tipo: 'brilho', x: x + 10 + Math.random() * 8, y: y - 34 + Math.random() * 20, vx: 0, vy: 0, vida: 0.4, cor: '#4ade80' }),
      radio: () => emitir({ tipo: 'aviao', x: x - 8, y: y - 30, vx: -12, vy: -14, vida: 1.8, cor: '#60a5fa' }),
      porta: () => emitir({ tipo: 'caixa', x: x - 14, y: y - 12, vx: -14, vy: 0, vida: 1.1 }),
      elevador: () => emitir({ tipo: 'pasta', x: x + 6, y: y - 15, vx: 14, vy: 0, vida: 0.7 }),
      camera: () => {},
    };
    (mapa[alvo] || (() => emitir({ tipo: 'brilho', x, y: y - 36, vx: 0, vy: -6, vida: 0.6, cor })))();
  }
  function desenharParticulas(dt) {
    st.particulas = st.particulas.filter((p) => (p.idade += dt) < p.vida);
    for (const p of st.particulas) {
      p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      g.globalAlpha = Math.max(0.15, 1 - (p.idade / p.vida) * 0.8);
      const { x, y, cor } = p;
      if (p.tipo === 'envelope') envelope(x, y);
      else if (p.tipo === 'coracao') coracao(x, y, cor);
      else if (p.tipo === 'mais') { px(x, y + 1, 3, 1, cor); px(x + 1, y, 1, 3, cor); }
      else if (p.tipo === 'balao') { px(x, y, 6, 4, '#e5e7eb'); px(x + 1, y + 4, 1, 1, '#e5e7eb'); px(x + 1, y + 1, 1, 1, '#6b7280'); px(x + 3, y + 1, 1, 1, '#6b7280'); }
      else if (p.tipo === 'nota') { px(x, y, 1, 4, cor); px(x - 2, y + 3, 3, 2, cor); px(x + 1, y, 2, 1, cor); }
      else if (p.tipo === 'aviao') { px(x, y, 5, 1, cor); px(x + 1, y - 1, 3, 1, cor); px(x + 2, y + 1, 2, 1, '#bfdbfe'); }
      else if (p.tipo === 'bolha') px(x, y, 2, 2, cor);
      else if (p.tipo === 'caixa') { px(x, y, 7, 6, '#c08a52'); px(x, y + 2, 7, 1, '#8a5a2b'); }
      else if (p.tipo === 'pasta') { px(x, y, 6, 6, '#f2d330'); px(x, y - 1, 3, 1, '#f2d330'); }
      else if (p.tipo === 'brilho') { px(x - 1, y, 3, 1, cor); px(x, y - 1, 1, 3, cor); }
      else if (p.tipo === 'z') letraZ(x, y, cor);
      else px(x, y, 1, 1, cor);
    }
    g.globalAlpha = 1;
  }

  // ---------- pincéis ----------
  function envelope(x, y) { px(x, y, 8, 6, '#f5f5f5'); px(x, y, 8, 1, '#d4d4d4'); px(x + 1, y + 1, 1, 1, '#c9c9c9'); px(x + 2, y + 2, 4, 1, '#c9c9c9'); px(x + 6, y + 1, 1, 1, '#c9c9c9'); }
  function coracao(x, y, c) { px(x, y, 2, 1, c); px(x + 3, y, 2, 1, c); px(x - 1, y + 1, 7, 2, c); px(x, y + 3, 5, 1, c); px(x + 1, y + 4, 3, 1, c); px(x + 2, y + 5, 1, 1, c); }
  function letraZ(x, y, c) { px(x, y, 4, 1, c); px(x + 2, y + 1, 1, 1, c); px(x + 1, y + 2, 1, 1, c); px(x, y + 3, 4, 1, c); }
  function caixote(x, y, w, h) { px(x, y, w, h, '#c08a52'); px(x, y, w, 1, '#d6a36b'); px(x + Math.floor(w / 2), y, 1, h, '#8a5a2b'); }
  function ondas(x, y, tt, cor) {
    for (let k = 0; k < 2; k++) {
      const raio = 3 + ((tt * 10 + k * 5) % 10);
      g.globalAlpha = 1 - (raio - 3) / 10;
      for (let a = -0.9; a <= 0.9; a += 0.3) px(x + Math.sin(a) * raio, y - Math.cos(a) * raio, 1, 1, cor);
    }
    g.globalAlpha = 1;
  }

  // dia, fim de tarde e noite pela hora real
  function periodo() { const h = new Date().getHours(); return h >= 6 && h < 17 ? 'dia' : (h >= 17 && h < 19) || h === 5 ? 'tarde' : 'noite'; }
  const CEUS = { dia: ['#4aa8ec', '#a7dcfb'], tarde: ['#5b3b8c', '#f2708a', '#fdba74'], noite: ['#060a1c', '#1a2350'] };
  const JANELA = { dia: '#8fd0f8', tarde: '#f6a28a', noite: '#101a3d' };
  function janela(x, y, w, h, per, t) {
    px(x - 1, y - 1, w + 2, h + 2, '#3a3f55'); px(x, y, w, h, JANELA[per]);
    if (per === 'dia') px(x + 2, y + 2, Math.min(6, w - 4), 2, '#d6efff');
    if (per === 'noite' && ruido(x, y) > 0.3) px(x + 2 + Math.floor(ruido(y, x) * (w - 4)), y + 2, 1, 1, Math.floor(t + x) % 3 ? '#e0e7ff' : '#7c87b8');
    px(x + Math.floor(w / 2), y, 1, h, '#3a3f55');
  }
  function ceu(t, per) {
    const c = CEUS[per], grd = g.createLinearGradient(0, 0, 0, L.H);
    c.forEach((cor, i) => grd.addColorStop(i / (c.length - 1), cor));
    g.fillStyle = grd; g.fillRect(0, 0, L.W, L.H);
    const an = !reduzir.matches;
    if (per === 'noite') {
      for (let i = 0; i < 40; i++) { const sx = ruido(i, 1) * L.W, sy = ruido(i, 2) * 34; if (!an || (Math.floor(t * 1.5 + i) % 5)) px(sx, sy, 1, 1, i % 4 ? '#c7d2fe' : '#ffffff'); }
      const lx = L.W * 0.86; px(lx, 8, 7, 7, '#e9edf7'); px(lx + 4, 7, 5, 6, CEUS.noite[0]);
    } else {
      const sx = per === 'dia' ? L.W * 0.12 : L.W * 0.82, sy = per === 'dia' ? 8 : 24;
      px(sx, sy, 9, 9, per === 'dia' ? '#ffe066' : '#fb923c'); px(sx - 1, sy + 2, 11, 5, per === 'dia' ? '#ffe066' : '#fb923c');
      for (let k = 0; k < 3; k++) { const nx = ((an ? t * 3 : 0) + k * 170) % (L.W + 60) - 30, ny = 6 + k * 9; px(nx, ny, 18, 4, '#ffffff'); px(nx + 4, ny - 2, 9, 2, '#ffffff'); }
    }
  }
  function rua(t) {
    px(0, L.baseY, L.W, 3, '#4b5363'); px(0, L.baseY, L.W, 1, '#6b7280');
    px(0, L.baseY + 3, L.W, L.H - L.baseY - 3, '#1f2430');
    for (let x = 4; x < L.W; x += 24) px(x, L.baseY + 8, 10, 1, '#4b5363');
  }
  function telhado(t) {
    const { x0, x1, CEU, W, xs0, POCO } = L, an = !reduzir.matches;
    px(x0 - 2, CEU - 3, x1 - x0 + 4, 3, '#2b2f3a'); px(x0 - 2, CEU - 3, x1 - x0 + 4, 1, '#fb923c');
    // caixa d'água
    px(x0 + 6, CEU - 17, 16, 11, '#4b5363'); px(x0 + 6, CEU - 17, 16, 1, '#6b7280'); px(x0 + 8, CEU - 6, 2, 3, '#2b2f3a'); px(x0 + 18, CEU - 6, 2, 3, '#2b2f3a');
    // letreiro (o texto vem da camada HTML)
    const lw = Math.min(96, W - 70), lx = Math.round(W / 2 - lw / 2);
    px(lx + 6, CEU - 10, 2, 7, '#2b2f3a'); px(lx + lw - 8, CEU - 10, 2, 7, '#2b2f3a');
    px(lx - 1, CEU - 25, lw + 2, 16, '#fb923c'); px(lx, CEU - 24, lw, 14, '#0a0d16');
    // casa de máquinas do elevador + antena com luz
    px(xs0 - 2, CEU - 11, POCO + 4, 8, '#2b2f3a');
    const ax = xs0 + Math.floor(POCO / 2);
    px(ax, CEU - 30, 1, 19, '#9aa3b2'); px(ax - 2, CEU - 22, 5, 1, '#9aa3b2');
    px(ax - 1, CEU - 32, 3, 2, !an || Math.floor(t * 1.2) % 2 ? '#ef4444' : '#5c1010');
  }
  function andarFundo(a, per, t) {
    const { xi0, IW, x0, x1, LAJE } = L;
    px(x0, a.topo, x1 - x0, LAJE, '#3a3f55'); px(x0, a.topo, x1 - x0, 1, '#4b5363');
    px(xi0, a.topo + LAJE, IW, a.base - a.topo - LAJE, a.parede);
    for (const ln of a.linhas) {
      // janelas só onde a parede está livre (quadros e telas ficam na frente)
      const ocupado = ln.itens.filter((i) => i.p && ['mapa', 'funil', 'metricas', 'mural', 'caixa', 'placar', 'antena', 'fundo', 'reuniao'].includes(i.p)).map((i) => [i.x - 4, i.x + i.w + 4]);
      for (let x = xi0 + 10; x + 22 < xi0 + IW; x += 58) if (!ocupado.some(([e, d]) => x + 22 > e && x < d)) janela(x, ln.chao - 44, 22, 14, per, t);
      px(xi0, ln.chao - 2, IW, 2, '#5a3d24'); px(xi0, ln.chao - 2, IW, 1, '#7a5534');
    }
    px(x0, a.topo, 3, a.base - a.topo, '#2b2f3a'); px(x1 - 3, a.topo, 3, a.base - a.topo, '#2b2f3a');
  }
  function poco(t) {
    const { xs0, POCO, CEU, baseY, paradas } = L, e = st.elevador;
    px(xs0 - 2, CEU, 2, baseY - CEU, '#2b2f3a');
    px(xs0, CEU, POCO, baseY - CEU, '#12151c');
    px(xs0 + 2, CEU, 1, baseY - CEU, '#232838'); px(xs0 + POCO - 3, CEU, 1, baseY - CEU, '#232838');
    const ey = Math.round(e.y ?? baseY);
    px(xs0 + Math.floor(POCO / 2), CEU, 1, ey - 28 - CEU, '#4b5363');
    px(xs0 + 2, ey - 28, POCO - 4, 28, '#9aa3b2'); px(xs0 + 3, ey - 27, POCO - 6, 26, '#e5e7eb'); px(xs0 + 3, ey - 27, POCO - 6, 2, '#fb923c');
    const parado = e.alvo == null;
    for (const p of paradas) {
      const aqui = parado && Math.abs(ey - p) < 1;
      px(xs0 + Math.floor(POCO / 2) - 2, p - 32, 5, 2, aqui ? '#fb923c' : '#3a3f55'); // luz do andar
      if (!aqui) { px(xs0 + 1, p - 28, POCO - 2, 28, '#6b7280'); px(xs0 + Math.floor(POCO / 2), p - 28, 1, 28, '#4b5363'); px(xs0 + 1, p - 28, POCO - 2, 1, '#9aa3b2'); }
    }
  }
  function relogio() {
    if (!L.relogio) return;
    const { x, y } = L.relogio, d = new Date();
    const cx = Math.round(x), cy = Math.round(y);
    for (let a = 0; a < 16; a++) { const an = (a / 16) * Math.PI * 2; px(cx + Math.cos(an) * 5, cy + Math.sin(an) * 5, 1, 1, '#9aa3b2'); }
    px(cx - 4, cy - 4, 9, 9, '#f8fafc'); px(cx, cy, 1, 1, '#111827');
    const linha = (ang, tam, cor) => { for (let r = 1; r <= tam; r++) px(cx + Math.sin(ang) * r, cy - Math.cos(ang) * r, 1, 1, cor); };
    linha(((d.getHours() % 12) + d.getMinutes() / 60) / 12 * Math.PI * 2, 2, '#111827');
    linha(d.getMinutes() / 60 * Math.PI * 2, 4, '#fb923c');
  }

  // objetos de cada andar; `ativo` = algum robô está agindo nele agora
  function prop(i, ativo, t, per) {
    const x = Math.round(i.x), c = i.chao, w = Math.round(i.w), an = !reduzir.matches, pisca = (f) => !an || Math.floor(t * f) % 2;
    switch (i.p) {
      case 'mapa': // cortiça com as hashtags
        px(x + 1, c - 44, w - 2, 20, '#6b4a2f'); px(x + 2, c - 43, w - 4, 18, '#c08a52');
        for (let k = 0; k < 6; k++) { const hx = x + 4 + (k % 3) * 7, hy = c - 40 + Math.floor(k / 3) * 8; px(hx, hy + 1, 5, 1, '#3a2b20'); px(hx, hy + 3, 5, 1, '#3a2b20'); px(hx + 1, hy, 1, 5, '#3a2b20'); px(hx + 3, hy, 1, 5, '#3a2b20'); }
        if (ativo && pisca(3)) px(x + w - 6, c - 41, 3, 3, '#fb923c');
        break;
      case 'radio':
        px(x + 1, c - 12, 14, 2, '#7a5534'); px(x + 2, c - 10, 2, 10, '#5a3d24'); px(x + 12, c - 10, 2, 10, '#5a3d24');
        px(x + 3, c - 19, 10, 7, '#374151'); px(x + 4, c - 18, 4, 4, '#111827'); px(x + 9, c - 17, 3, 1, '#f2d330');
        px(x + 11, c - 27, 1, 8, '#9aa3b2'); px(x + 10, c - 28, 3, 1, ativo && pisca(4) ? '#60a5fa' : '#6b7280');
        if (ativo && an) ondas(x + 11, c - 29, t, '#60a5fa');
        break;
      case 'servidor':
        px(x + 9, c - 34, 12, 34, '#111827'); px(x + 9, c - 34, 12, 1, '#374151');
        for (let k = 0; k < 6; k++) {
          px(x + 11, c - 31 + k * 5, 8, 3, '#1f2937');
          const on = an ? Math.floor(t * (ativo ? 9 : 2) + k * 1.7) % 3 : k % 2;
          px(x + 17, c - 30 + k * 5, 1, 1, on ? '#4ade80' : '#14532d'); px(x + 15, c - 30 + k * 5, 1, 1, on === 1 ? '#fb923c' : '#3b1d0a');
        }
        break;
      case 'funil': // quadro com o funil de vendas
        px(x + 1, c - 46, w - 2, 22, '#9ca3af'); px(x + 2, c - 45, w - 4, 20, '#f3f4f6');
        [20, 15, 10, 5].forEach((lw, k) => px(x + Math.round(w / 2 - lw / 2), c - 43 + k * 4, lw, 3, k === 3 && ativo && pisca(3) ? '#4ade80' : ['#fb923c', '#f59e0b', '#f97316', '#ea580c'][k]));
        break;
      case 'camera':
        px(x + 15, c - 18, 1, 18, '#4b5363'); px(x + 11, c - 6, 1, 6, '#4b5363'); px(x + 19, c - 6, 1, 6, '#4b5363');
        px(x + 10, c - 25, 12, 8, '#1f2937'); px(x + 22, c - 23, 3, 4, '#374151'); px(x + 12, c - 27, 4, 2, '#374151');
        if (ativo && pisca(2)) px(x + 11, c - 24, 2, 2, '#ef4444');
        break;
      case 'fundo': { // fundo infinito laranja + a impressora 3D (o mundo do cliente)
        px(x + 2, c - 47, w - 4, 3, '#9a3412'); px(x + 3, c - 44, w - 6, 42, '#fb923c'); px(x + 3, c - 44, w - 6, 1, '#fdba74');
        if (st.ativos.has('camera') && pisca(2)) { g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(x + 3, c - 44, w - 6, 42); }
        const ix = x + Math.round(w / 2) - 6;
        px(ix, c - 8, 12, 2, '#374151'); px(ix + 2, c - 6, 2, 6, '#374151'); px(ix + 8, c - 6, 2, 6, '#374151');
        px(ix, c - 22, 2, 14, '#1f2937'); px(ix + 10, c - 22, 2, 14, '#1f2937'); px(ix, c - 22, 12, 2, '#1f2937');
        px(ix + 5, c - 19, 2, 2, '#c9d1dc'); px(ix + 4, c - 12, 4, 4, '#f8fafc');
        break;
      }
      case 'ring': {
        const rx = x + 12, ry = c - 28;
        for (let a = 0; a < 26; a++) { const ang = (a / 26) * Math.PI * 2; px(rx + Math.cos(ang) * 8, ry + Math.sin(ang) * 8, 1, 1, ativo ? '#fff7d6' : '#9ca3af'); }
        px(rx, ry + 8, 1, c - ry - 8, '#4b5363'); px(rx - 4, c - 1, 9, 1, '#4b5363');
        break;
      }
      case 'metricas':
        px(x + 1, c - 46, w - 2, 20, '#111827'); px(x + 2, c - 45, w - 4, 18, '#0b1220');
        for (let k = 0; k < 5; k++) { const hb = 3 + ((k * 5 + (ativo && an ? Math.floor(t * 3) : 0)) % 12); px(x + 4 + k * 4, c - 28 - hb, 3, hb, k % 2 ? '#ff2d55' : '#25f4ee'); }
        break;
      case 'antena': // janela + a caixa de correio do Instagram
        janela(x + 3, c - 44, w - 6, 18, per, t);
        px(x + 19, c - 14, 2, 14, '#6b7280');
        px(x + 15, c - 21, 10, 7, '#e1306c'); px(x + 15, c - 21, 3, 7, '#833ab4'); px(x + 22, c - 21, 3, 7, '#f77737'); px(x + 17, c - 19, 6, 1, '#3b0d1a');
        if (ativo && an) ondas(x + 20, c - 23, t, '#f472b6');
        break;
      case 'luneta':
        px(x + 10, c - 12, 1, 12, '#6b7280'); px(x + 6, c - 4, 1, 4, '#6b7280'); px(x + 14, c - 4, 1, 4, '#6b7280');
        for (let k = 0; k <= 9; k++) px(x + 14 - k, c - 13 - Math.round(k * 0.6), 3, 2, k > 6 ? '#e5e7eb' : '#c9d1dc');
        px(x + 3, c - 21, 2, 3, ativo && pisca(3) ? '#fde68a' : '#60a5fa');
        break;
      case 'caixa': // escaninho de mensagens
        px(x + 2, c - 38, w - 4, 16, '#5a3d24');
        for (let k = 0; k < 6; k++) { const cx = x + 3 + (k % 3) * 5, cy = c - 37 + Math.floor(k / 3) * 7; px(cx, cy, 4, 6, '#3a2b20'); if ((k + (ativo && an ? Math.floor(t * 3) : 0)) % 3) px(cx, cy + 2, 4, 3, '#f5f5f5'); }
        break;
      case 'lab':
        px(x + 2, c - 11, 14, 2, '#9ca3af'); px(x + 3, c - 9, 1, 9, '#6b7280'); px(x + 14, c - 9, 1, 9, '#6b7280');
        px(x + 7, c - 19, 2, 3, '#e5e7eb'); px(x + 5, c - 16, 6, 5, '#e5e7eb'); px(x + 6, c - 15, 4, 3, '#4ade80');
        break;
      case 'mural': { // celular gigante com o feed
        px(x + 5, c - 47, 16, 31, '#0a0a0a');
        px(x + 6, c - 46, 14, 10, '#833ab4'); px(x + 6, c - 36, 14, 10, '#e1306c'); px(x + 6, c - 26, 14, 9, '#f77737');
        const bate = ativo && an && Math.floor(t * 6) % 2;
        coracao(x + 11 - bate, c - 36 - bate, '#ffffff');
        break;
      }
      case 'porta':
        px(x + 2, c - 30, 14, 30, '#3a3f55');
        if (ativo) { px(x + 3, c - 29, 12, 29, JANELA[per]); px(x + 3, c - 29, 3, 29, '#7c4a24'); } else { px(x + 3, c - 29, 12, 29, '#7c4a24'); px(x + 13, c - 15, 1, 2, '#f2d330'); }
        px(x + 1, c - 33, 16, 3, '#fb923c');
        break;
      case 'caixas':
        caixote(x + 2, c - 9, 11, 9); caixote(x + 5, c - 16, 9, 7); caixote(x + 3, c - 21, 6, 5);
        break;
      case 'placar': // telão da recepção (o texto vem da camada HTML)
        px(x + 1, c - 46, w - 2, 28, '#0a0d16'); px(x + 2, c - 45, w - 4, 26, '#0f1a12'); px(x + Math.round(w / 2) - 1, c - 18, 2, 18, '#374151'); px(x + Math.round(w / 2) - 6, c - 1, 12, 1, '#374151');
        break;
      case 'copa': {
        px(x + 2, c - 22, 9, 22, '#1f2937'); px(x + 3, c - 20, 7, 5, '#111827'); px(x + 4, c - 19, 2, 1, '#4ade80'); px(x + 5, c - 10, 3, 3, '#e5e7eb');
        const sx = x + 14, sw = w - 24;
        px(sx, c - 15, sw, 9, '#9a3412'); px(sx, c - 15, sw, 1, '#c2410c');
        for (const r of st.robos) { const s = st.sim.get(r.id); if (s && s.naCopa) desenharRobo(r, s, t); }
        px(sx, c - 7, sw, 4, '#c2410c'); px(sx - 2, c - 11, 3, 9, '#7c2d12'); px(sx + sw - 1, c - 11, 3, 9, '#7c2d12');
        px(x + w - 8, c - 6, 6, 6, '#7c4a24');
        for (const [dx, dy] of [[1, -5], [3, -10], [5, -6], [2, -13], [6, -11]]) px(x + w - 9 + dx, c - 6 + dy, 3, 5, '#3f8f3a');
        break;
      }
      case 'reuniao': { // quadro com as metas na parede + mesa comprida; quem está na reunião senta atrás dela
        const sentados = st.robos.filter((r) => { const s = st.sim.get(r.id); return s && s.naReuniao; });
        const qx = x + 4, qw = Math.min(30, w - 8);
        px(qx, c - 47, qw, 18, '#9ca3af'); px(qx + 1, c - 46, qw - 2, 16, '#f8fafc');
        [16, 11, 6].forEach((lw, k) => px(qx + Math.round(qw / 2 - lw / 2), c - 44 + k * 4, lw, 2, ['#fb923c', '#f59e0b', '#ea580c'][k]));
        if (sentados.length && pisca(2)) px(qx + qw - 5, c - 45, 3, 3, '#4ade80');
        const mx = x + 6, mw = w - 12;
        if (!sentados.length) for (let k = 0; k < 3; k++) { px(mx + 8 + k * 16, c - 19, 9, 8, '#374151'); px(mx + 8 + k * 16, c - 19, 9, 1, '#4b5363'); }
        for (const r of sentados) desenharRobo(r, st.sim.get(r.id), t);
        px(mx, c - 12, mw, 3, '#7a5534'); px(mx, c - 12, mw, 1, '#9a6f45');
        px(mx + 2, c - 9, 2, 9, '#5a3d24'); px(mx + mw - 4, c - 9, 2, 9, '#5a3d24');
        for (let k = 0; k < Math.max(3, sentados.length); k++) px(mx + 12 + k * 20, c - 13, 4, 1, k % 2 ? '#e5e7eb' : '#fb923c');
        break;
      }
      default: break;
    }
  }

  function mesa(m, r, s, est, t) {
    const x = m.x, c = m.chao, an = !reduzir.matches, cor = corValida(r.cor), pisca = (f) => !an || Math.floor(t * f) % 2;
    const ocupada = s && s.emCasa && !s.naCopa && !s.naReuniao;
    if (!ocupada) { px(x - 10, c - 19, 9, 8, '#374151'); px(x - 10, c - 19, 9, 1, '#4b5363'); } // cadeira vazia
    px(x - 13, c - 11, 26, 2, '#7a5534'); px(x - 13, c - 11, 26, 1, '#9a6f45');
    px(x - 12, c - 9, 24, 9, '#5a3d24'); px(x - 12, c - 9, 24, 1, '#4a321d'); px(x - 12, c - 2, 24, 1, cor);
    px(x - 9, c - 12, 10, 1, '#2b2f3a');
    // monitor: a tela também conta o estado
    px(x + 3, c - 21, 10, 8, '#2b2f3a'); px(x + 7, c - 13, 2, 2, '#2b2f3a');
    if (est === 'trabalhando') { px(x + 4, c - 20, 8, 6, '#0b1220'); for (let k = 0; k < 3; k++) px(x + 5, c - 19 + ((k * 2 + (an ? Math.floor(t * 4) : 0)) % 6), 2 + ((k * 3) % 5), 1, cor); }
    else if (est === 'erro') { px(x + 4, c - 20, 8, 6, pisca(3) ? '#4a0f0f' : '#2a0a0a'); if (pisca(3)) { px(x + 7, c - 19, 2, 3, '#ff5252'); px(x + 7, c - 15, 2, 1, '#ff5252'); } }
    else if (est === 'fora_do_horario') px(x + 4, c - 20, 8, 6, '#0b1430');
    else if (est === 'pausado') px(x + 4, c - 20, 8, 6, '#0d0f14');
    else { px(x + 4, c - 20, 8, 6, '#04210f'); px(x + 5, c - 18, 5, 1, '#14532d'); if (pisca(1.2)) px(x + 5, c - 16, 2, 1, '#4ade80'); }
    // luz do posto no painel da mesa (vermelha piscando = erro)
    const luz = est === 'trabalhando' ? (pisca(2.5) ? '#fb923c' : '#7c2d12') : est === 'erro' ? (pisca(3) ? '#ff4d4d' : '#5c1010') : est === 'fora_do_horario' ? '#3b5bdb' : est === 'pausado' ? '#3a3f4f' : '#4ade80';
    if ((est === 'trabalhando' || est === 'erro') && luz !== '#7c2d12' && luz !== '#5c1010') { g.fillStyle = est === 'erro' ? 'rgba(255,77,77,.35)' : 'rgba(251,146,60,.35)'; g.fillRect(x - 11, c - 8, 6, 4); }
    px(x - 10, c - 7, 4, 2, luz);
  }

  function desenharRobo(r, s, t) {
    const est = estadoDe(s, r), cor = corValida(r.cor), an = !reduzir.matches, agora = Date.now(), tt = t + s.t0;
    let x = Math.round(s.x);
    const y = Math.round(s.y);
    let bob = 0;
    if (s.pose === 'anda' && an) bob = Math.floor(tt * 8) % 2 ? -1 : 0;
    if (an && agora < s.fx.pulo) bob -= Math.round(Math.sin(((s.fx.pulo - agora) / 700) * Math.PI) * 4);
    if (an && est === 'erro' && s.emCasa && Math.floor(tt) % 3 === 0) x += Math.floor(tt * 14) % 2 ? 1 : -1; // tremida de quem falhou
    const yb = y + bob + (s.emCasa && est === 'fora_do_horario' ? 1 : 0);
    const passo = s.pose === 'anda' && an ? Math.floor(tt * 8) % 2 : 0;
    const dir = s.dir || 1, B = '#7a8396', B2 = '#6b7386';
    if (!s.emCasa) px(x - 6, y, 12, 1, 'rgba(0,0,0,.35)');
    px(x - 4, yb - 5, 3, 5 - passo, '#4b5363'); px(x + 1, yb - 5, 3, 4 + passo, '#4b5363');
    px(x - 6, yb - 14, 12, 9, '#8a94a6'); px(x - 6, yb - 14, 12, 1, cor);
    px(x - 1, yb - 11, 3, 3, est === 'trabalhando' ? (!an || Math.floor(tt * 4) % 2 ? cor : '#4b5363') : est === 'erro' ? '#ff4d4d' : '#4b5363');
    px(x - 7, yb - 24, 14, 10, '#c9d1dc'); px(x - 7, yb - 24, 14, 1, '#e2e8f0');
    px(x - 8, yb - 21, 1, 4, cor); px(x + 7, yb - 21, 1, 4, cor);
    px(x - 5, yb - 22, 10, 5, '#1a1f2b');
    if (s.pose === 'dorme' || (an && est === 'esperando' && (tt % 4.3) < 0.18)) { px(x - 4, yb - 19, 3, 1, '#4b5363'); px(x + 1, yb - 19, 3, 1, '#4b5363'); }
    else if (est === 'fora_do_horario') { px(x - 4, yb - 19, 2, 1, '#4c5f9e'); px(x + 2, yb - 19, 2, 1, '#4c5f9e'); }
    else {
      const olho = est === 'erro' ? (!an || Math.floor(tt * 3) % 2 ? '#ff3b3b' : '#9b1c1c') : cor;
      const ex = ['olha', 'digita'].includes(s.pose) ? 1 : ['anda', 'acao'].includes(s.pose) ? dir : 0;
      px(x - 4 + ex, yb - 21, 2, 2, olho); px(x + 2 + ex, yb - 21, 2, 2, olho);
    }
    px(x - 1, yb - 28, 2, 4, '#8a94a6');
    const luz = est === 'trabalhando' ? (!an || Math.floor(tt * 2.5) % 2 ? '#fb923c' : '#7c2d12') : est === 'erro' ? (!an || Math.floor(tt * 3) % 2 ? '#ff4d4d' : '#5c1010') : est === 'fora_do_horario' ? '#3b5bdb' : est === 'pausado' ? '#4b5363' : '#4ade80';
    px(x - 2, yb - 30, 4, 2, luz);
    // braços
    const dig = an ? Math.floor(tt * 10) % 2 : 0;
    switch (s.pose) {
      case 'digita': px(x - 8, yb - 14, 2, 2, B); px(x - 7, yb - 13 + dig, 5, 1, B2); px(x + 6, yb - 14, 2, 2, B); px(x + 2, yb - 12 - dig, 5, 1, B2); break;
      case 'cafe':
        px(x - 8, yb - 13, 2, 6, B); px(x + 6, yb - 19, 2, 6, B); px(x + 3, yb - 22, 4, 4, '#e5e7eb'); px(x + 4, yb - 22, 2, 1, '#6b4a2f');
        if (an && Math.floor(tt * 2) % 2) px(x + 4, yb - 25 - (Math.floor(tt * 6) % 2), 1, 2, '#cbd5e1');
        break;
      case 'estica': case 'comemora':
        px(x - 9, yb - 26, 2, 10, B); px(x + 7, yb - 26, 2, 10, B);
        if (s.pose === 'comemora') { px(x - 10, yb - 27, 3, 2, '#9aa3b2'); px(x + 7, yb - 27, 3, 2, '#9aa3b2'); }
        break;
      case 'acao': px(dir > 0 ? x + 6 : x - 12, yb - 17 + dig, 6, 2, B); px(dir > 0 ? x - 8 : x + 6, yb - 13, 2, 6, B); break;
      case 'dorme': px(x - 8, yb - 12, 2, 4, B); px(x + 6, yb - 12, 2, 4, B); break;
      default: px(x - 8, yb - 13 + passo, 2, 6, B); px(x + 6, yb - 13 + 1 - passo, 2, 6, B);
    }
    // o que leva na mão
    if (s.carga) {
      const hx = dir > 0 ? x + 7 : x - 15, hy = yb - 16;
      if (s.carga === 'envelope') envelope(hx, hy);
      else if (s.carga === 'caixa') caixote(hx, hy - 1, 9, 8);
      else if (s.carga === 'pasta') { px(hx, hy - 1, 8, 8, '#f2d330'); px(hx, hy - 2, 4, 1, '#f2d330'); px(hx + 1, hy + 1, 6, 1, '#ca8a04'); }
      else if (s.carga === 'prancheta') { px(hx, hy - 2, 7, 9, '#e5e7eb'); px(hx + 2, hy - 3, 3, 2, '#6b7280'); px(hx + 1, hy + 1, 5, 1, '#9ca3af'); px(hx + 1, hy + 3, 4, 1, '#9ca3af'); }
      else if (s.carga === 'tablet') { px(hx, hy - 2, 7, 9, '#1f2937'); px(hx + 1, hy - 1, 5, 7, cor); }
    }
    // marcas (desenhadas por cima de tudo, depois das luzes do andar)
    st.marcas.push({ x, yb, est, dorme: s.pose === 'dorme', emCasa: s.emCasa, tt });
  }
  function desenharMarcas() {
    const an = !reduzir.matches;
    for (const m of st.marcas) {
      const { x, yb, tt } = m;
      if (m.dorme) {
        for (let k = 0; k < 3; k++) {
          const f = an ? (tt * 0.45 + k / 3) % 1 : k / 3;
          g.globalAlpha = 1 - f * 0.8; letraZ(x + 7 + f * 8, yb - 24 - f * 12, '#c9d1dc'); g.globalAlpha = 1;
        }
      } else if (m.est === 'erro') {
        if (!an || Math.floor(tt * 3) % 2) { px(x + 10, yb - 31, 2, 5, '#ff4d4d'); px(x + 10, yb - 25, 2, 2, '#ff4d4d'); }
      } else if (m.est === 'fora_do_horario' && m.emCasa) {
        ['.##', '#..', '#..', '.##'].forEach((l, j) => [...l].forEach((ch, i) => { if (ch === '#') px(x - 13 + i, yb - 32 + j, 1, 1, '#e9edf7'); }));
      }
    }
  }

  // ---------- quadro ----------
  function desenharCena(t, dt) {
    if (!L) return;
    const per = periodo();
    for (const r of st.robos) passoRobo(r, simDe(r), dt);
    atualizarElevador(dt);
    st.ativos = new Set([...st.sim.values()].map((s) => s.alvoAtivo).filter(Boolean));
    st.marcas = [];
    ceu(t, per); rua(t); telhado(t);
    for (const a of L.andares) andarFundo(a, per, t);
    relogio();
    poco(t);
    const andando = [];
    for (const a of L.andares) {
      for (const ln of a.linhas) {
        for (const i of ln.itens) {
          if (i.p) { prop(i, st.ativos.has(i.p) || (i.p === 'porta' && st.ativos.has('porta')), t, per); continue; }
          const r = st.porId.get(i.id), s = st.sim.get(i.id), m = L.mesas.get(i.id);
          if (!r || !s || !m) continue;
          const est = estadoDe(s, r);
          if (s.emCasa && !s.naCopa && !s.naReuniao) desenharRobo(r, s, t); else if (!s.naCopa && !s.naReuniao) andando.push([r, s]);
          mesa(m, r, s, est, t);
        }
      }
    }
    for (const [r, s] of andando) desenharRobo(r, s, t);
    desenharParticulas(dt);
    // fora do horário: o andar inteiro com a luz baixa
    for (const a of L.andares) {
      const doAndar = st.robos.filter((r) => { const m = L.mesas.get(r.id); return m && m.andar === a.id && r.estado !== 'pausado'; });
      if (doAndar.length && doAndar.every((r) => r.estado === 'fora_do_horario')) { g.fillStyle = 'rgba(4,8,30,.45)'; g.fillRect(L.xi0, a.topo + L.LAJE, L.IW, a.base - a.topo - L.LAJE); }
    }
    desenharMarcas();
    if (st.agora && st.agora.alerta && (reduzir.matches || Math.floor(t * 2) % 2 === 0)) { g.fillStyle = 'rgba(255,40,40,.14)'; g.fillRect(0, 0, L.W, L.H); }
    tctx.imageSmoothingEnabled = false;
    tctx.drawImage(buf, 0, 0, tela.width, tela.height);
    posicionarCamada();
  }
  const podeAnimar = () => !reduzir.matches && !document.hidden && st.visivel && Boolean(L) && st.robos.length > 0;
  function quadro(ms) {
    st.raf = 0;
    if (!podeAnimar()) return;
    st.raf = requestAnimationFrame(quadro);
    if (st.ultimoQuadro && ms - st.ultimoQuadro < QUADRO_MS) return;
    const dt = st.ultimoQuadro ? Math.min(0.2, (ms - st.ultimoQuadro) / 1000) : 0;
    st.ultimoQuadro = ms;
    desenharCena(ms / 1000, dt);
  }
  function ligarLaco() { if (!st.raf && podeAnimar()) { st.ultimoQuadro = 0; st.raf = requestAnimationFrame(quadro); } }
  function desenharTudo() { desenharCena(performance.now() / 1000, 0); }

  if ('IntersectionObserver' in window) new IntersectionObserver((ents) => { st.visivel = ents.some((e) => e.isIntersecting); ligarLaco(); }).observe(sala);
  if ('ResizeObserver' in window) new ResizeObserver(() => { if (st.robos.length) relayoutSePreciso(); }).observe(sala);
  else window.addEventListener('resize', () => { if (st.robos.length) relayoutSePreciso(); });
  document.addEventListener('visibilitychange', () => { sala.classList.toggle('pausada', document.hidden); ligarLaco(); }); // pausa também o CSS
  if (reduzir.addEventListener) reduzir.addEventListener('change', () => { desenharTudo(); ligarLaco(); });
  // sem animação o relógio e o céu ainda acompanham a hora
  setInterval(() => { if (reduzir.matches && L && !document.hidden) desenharTudo(); }, 30000);

  // ---------- topo: resumo e modo apresentação ----------
  function atualizarResumo() {
    const resumo = sala.querySelector('#sala-resumo');
    if (!st.robos.length) return;
    const n = (e) => st.robos.filter((r) => r.estado === e).length;
    const pa = n('pausado'), fora = n('fora_do_horario');
    const partes = [
      ['trabalhando', n('trabalhando'), 'trabalhando'],
      ['esperando', n('esperando'), 'esperando'],
      ...(fora ? [['fora_do_horario', fora, 'fora do horário']] : []), // só aparece quando há alguém fora da janela
      ['pausado', pa, pa === 1 ? 'pausado' : 'pausados'],
      ['erro', n('erro'), 'com erro'],
    ];
    const html = partes.map(([k, q, t]) => `<span class="sala-resumo-item est-${k}${q ? '' : ' zero'}"><i aria-hidden="true"></i><b>${q}</b> ${t}</span>`).join('<span class="sala-sep" aria-hidden="true">·</span>');
    if (resumo.innerHTML !== html) resumo.innerHTML = html;
  }
  function atualizarAcoes() {
    const el = sala.querySelector('#sala-acoes');
    const total = st.robos.length ? `<span class="sala-total">${st.robos.length} robôs</span>` : '';
    let html;
    if (!st.apresentacao) html = `${total}<button type="button" class="sala-btn" data-acao="apresentar" title="Tela cheia sem nenhum dado pessoal (sem @, nomes ou trechos de DM), para mostrar a clientes">📽️ Modo apresentação</button>`;
    else if (st.telaCheia) html = '<span class="sala-selo">🔒 Apresentação: sem dados pessoais</span><button type="button" class="sala-btn" data-acao="sair-tela">Sair da tela cheia (Esc)</button>';
    else html = '<span class="sala-selo" title="Os balões e o cartão mostram só frases genéricas e números do dia; a linha do tempo fica escondida">🔒 Modo apresentação</span><button type="button" class="sala-btn" data-acao="tela-cheia">⛶ Tela cheia</button><button type="button" class="sala-btn sala-btn-sec" data-acao="desligar">Desligar</button>';
    if (el.innerHTML !== html) el.innerHTML = html;
  }
  function aplicarModo() {
    sala.classList.toggle('apresentacao', st.apresentacao);
    const card = document.getElementById('aovivo');
    if (card) card.classList.toggle('modo-apresentacao', st.apresentacao); // a linha do tempo tem @ e trechos de DM
    for (const r of st.robos) atualizarRoboDom(r);
    if (st.cartao) mostrarCartao(st.cartao.id, st.cartao.fixo);
    atualizarAcoes();
  }
  function salvarModo() { try { localStorage.setItem(CHAVE_APRESENTACAO, st.apresentacao ? '1' : '0'); } catch { /* sem armazenamento: vale só nesta aba */ } }
  const elTelaCheia = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  function entrarTelaCheia() {
    const fn = sala.requestFullscreen || sala.webkitRequestFullscreen;
    if (!fn) return;
    try { const p = fn.call(sala); if (p && p.catch) p.catch(() => {}); } catch { /* navegador recusou: segue sem tela cheia */ }
  }
  function sairTelaCheia() {
    if (!elTelaCheia()) return;
    const fn = document.exitFullscreen || document.webkitExitFullscreen;
    try { const p = fn && fn.call(document); if (p && p.catch) p.catch(() => {}); } catch { /* já saiu */ }
  }
  sala.querySelector('#sala-acoes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-acao]');
    if (!b) return;
    const acao = b.dataset.acao;
    if (acao === 'apresentar') { st.apresentacao = true; salvarModo(); aplicarModo(); entrarTelaCheia(); }
    else if (acao === 'tela-cheia') entrarTelaCheia();
    else if (acao === 'sair-tela') sairTelaCheia();
    else if (acao === 'desligar') { st.apresentacao = false; salvarModo(); sairTelaCheia(); aplicarModo(); }
  });
  // Esc só sai da tela cheia: os dados continuam escondidos até alguém clicar em "Desligar"
  const aoMudarTelaCheia = () => { st.telaCheia = elTelaCheia() === sala; esconderCartao(); atualizarAcoes(); relayoutSePreciso(); };
  document.addEventListener('fullscreenchange', aoMudarTelaCheia);
  document.addEventListener('webkitfullscreenchange', aoMudarTelaCheia);

  // ---------- cartão (mouse, foco ou toque) ----------
  function htmlCartao(r, s) {
    const est = estadoDe(s, r), cor = corValida(r.cor), ap = st.apresentacao;
    const filtro = FILTRO[r.id] || '';
    const verbo = st.ponteiro === 'touch' ? 'Toque' : 'Clique';
    const agoraTxt = r.estado === 'trabalhando' ? (ap ? frase(r.id, 0) : (r.fazendo && r.fazendo !== 'trabalhando' ? r.fazendo : frase(r.id, 0))) : '';
    const ult = !r.ultimo ? '<span class="sala-cartao-nada">sem registro recente</span>'
      : ap ? `${esc(frase(r.id, 1))} <small>${haQuanto(r.ultimo.quando)}</small>`
        : `${esc(corta(r.ultimo.texto, 170))} <small>${haQuanto(r.ultimo.quando)}</small>`;
    const hoje = ap ? limpar(r.hoje) : r.hoje, proximo = ap ? limpar(r.proximo) : r.proximo;
    const pe = ap ? '' : `<div class="sala-cartao-pe">${filtro ? `${verbo} para ver só <b>${NOME_FILTRO[filtro]}</b> na linha do tempo` : `${verbo} para ver a linha do tempo inteira`}</div>`;
    return `<div class="sala-cartao-cab"><span aria-hidden="true">${esc(r.icone || '🤖')}</span><b style="color: ${cor}">${esc(r.nome)}</b>
        <span class="sala-cartao-est est-${est}"><i aria-hidden="true"></i>${ESTADO_TXT[est]}</span></div>
      <div class="sala-cartao-cargo">${esc(r.cargo)}</div>
      <dl>
        ${agoraTxt ? `<dt>Agora</dt><dd>${esc(corta(agoraTxt, 170))}</dd>` : ''}
        <dt>Hoje</dt><dd>${esc(hoje || '–')}</dd>
        <dt>Última ação</dt><dd>${ult}</dd>
        <dt>Próximo</dt><dd>${esc(proximo || '–')}</dd>
      </dl>${pe}`;
  }
  function mostrarCartao(id, fixo) {
    const r = st.porId.get(id), s = st.sim.get(id);
    if (!r || !s) return;
    clearTimeout(st.timerFecha);
    if (st.cartao && st.cartao.id !== id) { const ant = st.sim.get(st.cartao.id); if (ant) ant.el.removeAttribute('aria-describedby'); }
    st.cartao = { id, fixo };
    cartao.innerHTML = htmlCartao(r, s);
    cartao.hidden = false;
    s.el.setAttribute('aria-describedby', 'sala-cartao');
    posicionarCartao();
  }
  function esconderCartao() {
    clearTimeout(st.timerFecha);
    if (!st.cartao) return;
    const s = st.sim.get(st.cartao.id);
    if (s) s.el.removeAttribute('aria-describedby');
    st.cartao = null;
    cartao.hidden = true;
  }
  // cartão é position: fixed (escapa do overflow da sala e funciona em tela cheia); abaixo do robô ou acima se não couber
  function posicionarCartao() {
    if (!st.cartao) return;
    const s = st.sim.get(st.cartao.id);
    if (!s) return esconderCartao();
    const rr = s.el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    if (rr.bottom < 0 || rr.top > vh || !rr.width) return esconderCartao();
    const w = cartao.offsetWidth, h = cartao.offsetHeight;
    const left = Math.max(8, Math.min(vw - w - 8, rr.left + rr.width / 2 - w / 2));
    let top = rr.bottom + 6;
    if (top + h > vh - 8 && rr.top - h - 6 > 8) top = rr.top - h - 6;
    cartao.style.left = `${Math.round(left)}px`;
    cartao.style.top = `${Math.round(top)}px`;
  }

  // ---------- interação ----------
  function marcarSelecionado() { for (const [id, s] of st.sim) s.el.classList.toggle('selecionado', id === st.selecionado); }
  function filtrar(id) {
    const desfaz = st.selecionado === id; // segundo clique no mesmo robô desfaz o filtro
    st.selecionado = desfaz ? null : id;
    marcarSelecionado();
    const cat = desfaz ? '' : (FILTRO[id] || '');
    const chip = document.querySelector(`#aovivo-filtros .chip[data-cat="${cat}"]`);
    if (chip) { st.porRobo = true; chip.click(); st.porRobo = false; }
  }
  const filtros = document.getElementById('aovivo-filtros');
  if (filtros) filtros.addEventListener('click', (e) => { if (!st.porRobo && e.target.closest('.chip')) { st.selecionado = null; marcarSelecionado(); } });

  camada.addEventListener('pointerdown', (e) => { st.ponteiro = e.pointerType || 'mouse'; }, true);
  camada.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = e.target.closest('.robo');
    if (!el) return;
    clearTimeout(st.timerFecha);
    if (!st.cartao || st.cartao.id !== el.dataset.id) mostrarCartao(el.dataset.id, false);
  });
  camada.addEventListener('pointerout', (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = e.target.closest('.robo');
    if (!el || el.contains(e.relatedTarget)) return;
    if (st.cartao && !st.cartao.fixo) st.timerFecha = setTimeout(esconderCartao, 150);
  });
  camada.addEventListener('focusin', (e) => { const el = e.target.closest('.robo'); if (el && el.matches(':focus-visible')) mostrarCartao(el.dataset.id, false); });
  camada.addEventListener('focusout', (e) => { const el = e.target.closest('.robo'); if (el && st.cartao && !st.cartao.fixo && st.cartao.id === el.dataset.id && !el.matches(':hover')) esconderCartao(); });
  camada.addEventListener('click', (e) => {
    const el = e.target.closest('.robo');
    if (!el) return;
    const id = el.dataset.id, s = st.sim.get(id);
    // toque (e qualquer clique na apresentação) abre e fecha o cartão; fora da apresentação o clique também filtra
    if (st.apresentacao || st.ponteiro === 'touch' || st.ponteiro === 'pen') {
      if (st.cartao && st.cartao.id === id && st.cartao.fixo) esconderCartao(); else mostrarCartao(id, true);
    }
    if (s) { s.fx.pulo = Date.now() + 700; if (reduzir.matches) desenharTudo(); }
    if (!st.apresentacao) filtrar(id);
  });
  document.addEventListener('pointerdown', (e) => { if (st.cartao && st.cartao.fixo && !e.target.closest('.robo')) esconderCartao(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') esconderCartao(); });
  window.addEventListener('scroll', () => { if (st.cartao) posicionarCartao(); }, { passive: true, capture: true });

  // ---------- efeitos do que acabou de chegar ----------
  function roboDoItem(i) {
    const id = String(i.id || '');
    if (id.startsWith('resp:')) return 'rui';
    if (id.startsWith('pub:')) return 'pipo';
    if (id.startsWith('vid:')) return 'teo';
    if (id.startsWith('col:')) return 'max';
    if (id.startsWith('eng:')) return 'lia';
    return ROBO_DO_TITULO[i.titulo] || null;
  }
  function efeito(i) {
    const id = roboDoItem(i), r = st.porId.get(id), s = st.sim.get(id);
    if (!r || !s) return;
    const agora = Date.now(), erro = i.nivel === 'erro', ms = erro ? 8000 : 6000, ap = st.apresentacao;
    if (erro) {
      s.fx.erro = agora + ms;
      s.fx.balao = { tipo: 'erro', texto: ap ? '⚠️ algo falhou; vai tentar de novo' : `⚠️ ${i.texto || i.titulo}`, ate: agora + ms };
    } else {
      s.fx.pulo = agora + 700; s.fx.comemora = agora + 1600;
      s.fx.balao = { tipo: 'feito', texto: ap ? `✓ ${frase(id, 1)}` : `${i.icone || '✓'} ${i.texto || i.titulo}`, ate: agora + ms };
      if (s.x != null) for (let k = 0; k < 12; k++) emitir({ x: s.x, y: s.y - 30, vx: -30 + Math.random() * 60, vy: -30 - Math.random() * 25, g: 70, vida: 0.9, cor: k % 3 ? corValida(r.cor) : '#f2d330' });
    }
    atualizarRoboDom(r);
    if (reduzir.matches) desenharTudo();
    setTimeout(() => { const rr = st.porId.get(id); if (rr) atualizarRoboDom(rr); if (reduzir.matches) desenharTudo(); }, ms + 50);
  }

  window.cenaAoVivo = {
    // chamado pelo quadro Ao vivo a cada 8 s; `novos` vazio na primeira carga; `robos` vem do mesmo /api/atividades
    atualizar(agora, itens, novos, robos) {
      st.agora = agora || null;
      sala.classList.toggle('alerta', Boolean(agora && agora.alerta));
      if (Array.isArray(robos)) {
        st.robos = robos.filter((r) => r && r.id);
        st.porId = new Map(st.robos.map((r) => [r.id, r]));
        for (const [id, s] of st.sim) if (!st.porId.has(id)) { s.el.remove(); st.sim.delete(id); }
        for (const r of st.robos) atualizarRoboDom(r);
      } else if (!st.robos.length) sala.querySelector('#sala-resumo').textContent = 'o servidor ainda não mandou a lista de robôs';
      atualizarResumo();
      atualizarAcoes();
      relayoutSePreciso();
      atualizarPlacar();
      if (st.cartao) mostrarCartao(st.cartao.id, st.cartao.fixo);
      if (!st.raf) desenharTudo(); // nunca deixa o prédio em branco, mesmo sem animação
      ligarLaco();
      (novos || []).slice(0, 6).forEach((i, k) => setTimeout(() => efeito(i), k * 900));
    },
  };
  aplicarModo();
})();
