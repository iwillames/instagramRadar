'use strict';
// ============================================================
// Radar Instagram · WilPrintFlow — painel (JavaScript puro)
// ============================================================
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const estado = {
  status: null, tela: 'visao', icp: null, hashtags: [], relatorio: null, pollTimer: null,
  leadsFiltro: { status: '', classificacao: '', origem: '', ordem: 'score', q: '' },
};

// ---------------------------------------------------------------
// Utilitários
// ---------------------------------------------------------------
async function api(caminho, opcoes = {}) {
  const resp = await fetch(caminho, {
    method: opcoes.metodo || 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: opcoes.body !== undefined ? JSON.stringify(opcoes.body) : undefined,
  });
  const texto = await resp.text();
  let json;
  try { json = JSON.parse(texto); } catch { json = { erro: texto }; }
  if (!resp.ok) throw new Error(json.erro || `HTTP ${resp.status}`);
  return json;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n === null || n === undefined || n === '' ? '–' : Number(n).toLocaleString('pt-BR'));
const sinal = (n) => (n === null || n === undefined ? '–' : (n > 0 ? `+${fmt(n)}` : fmt(n)));
const clsDelta = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');
const dataBr = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '–');
const dataHoraBr = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–');
function relativo(iso) {
  if (!iso) return '–';
  const m = (Date.now() - Date.parse(iso)) / 60000;
  if (m < 1) return 'agora';
  if (m < 60) return `${Math.round(m)} min`;
  if (m < 1440) return `${Math.round(m / 60)} h`;
  return `${Math.round(m / 1440)} d`;
}
const corta = (t, n = 140) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
function toast(msg, tipo = '') {
  const el = document.createElement('div');
  el.className = `toast ${tipo}`;
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 4500);
}
async function tentar(fn, msgOk) {
  try { const r = await fn(); if (msgOk) toast(msgOk, 'ok'); return r; }
  catch (e) { toast(e.message, 'erro'); throw e; }
}
const badge = (v, extra = '') => (v ? `<span class="badge ${esc(v)} ${extra}">${esc(v)}</span>` : '');
const linkIg = (u) => `https://www.instagram.com/${encodeURIComponent(String(u || ''))}/`;
const tipoMidia = (t) => ({ IMAGE: 'foto', VIDEO: 'reel/vídeo', CAROUSEL_ALBUM: 'carrossel' }[t] || t || '');
const tipoInt = (t) => ({ comentario: 'comentário', marcacao: 'marcação', mencao: 'menção', mensagem: 'mensagem' }[t] || t);
const rotuloStatus = (s) => ({ NOVO: 'Novos', CONTATADO: 'Contatados', RESPONDEU: 'Responderam', TRIAL: 'Em trial', CLIENTE: 'Clientes', DESCARTADO: 'Descartados' }[s] || s);
const rotuloOrigem = (o) => ({ comentario: 'comentou', marcacao: 'marcou', mencao: 'mencionou', mensagem: 'mandou DM', hashtag: 'hashtag', manual: 'manual', demo: 'demo' }[o] || o);
function classDe(score) {
  const l = (estado.icp && estado.icp.limiares) || { quente: 60, morno: 35, frio: 15 };
  return score >= l.quente ? 'QUENTE' : score >= l.morno ? 'MORNO' : score >= l.frio ? 'FRIO' : 'FORA';
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ---------------------------------------------------------------
// Navegação
// ---------------------------------------------------------------
function navegar(tela) {
  estado.tela = tela;
  $$('.nav-item').forEach((b) => b.classList.toggle('ativo', b.dataset.tela === tela));
  $$('.tela').forEach((s) => s.classList.toggle('ativa', s.id === `tela-${tela}`));
  carregarTela(tela);
}
$$('.nav-item').forEach((b) => b.addEventListener('click', () => navegar(b.dataset.tela)));
async function carregarTela(tela) {
  const fn = { visao: carregarVisao, monitoramento: carregarMonitoramento, leads: carregarLeads, agente: carregarAgente, publicacoes: carregarPublicacoes, videos: carregarVideos, conversas: carregarConversas, funil: carregarFunil, reuniao: () => carregarReuniao(), relatorio: carregarRelatorio, config: async () => { await carregarConfig(); await carregarHfMcp(); carregarTiktok(); } }[tela];
  if (fn) await fn().catch((e) => toast(e.message, 'erro'));
}

// ---------------------------------------------------------------
// Status (topo da barra lateral, alertas, badges)
// ---------------------------------------------------------------
async function carregarStatus() {
  const s = await api('/api/status');
  estado.status = s;
  const con = $('#conexao');
  con.className = `conexao ${s.modo === 'REAL' ? 'ok' : s.modo === 'DEMO' ? 'demo' : 'erro'}`;
  $('#conexao-titulo').textContent = s.modo === 'REAL' ? `@${s.conta.username}` : s.modo === 'DEMO' ? 'Demonstração' : 'Não conectado';
  $('#conexao-sub').textContent = s.modo === 'REAL'
    ? (s.token.dias_restantes === null ? 'token sem expiração'
      : s.token.dias_restantes >= 1 ? `token válido por ${s.token.dias_restantes} dias`
        : `token expira em ${s.token.horas_restantes} h`)
    : s.modo === 'DEMO' ? 'dados fictícios' : 'configure o token';
  const btn = $('#btn-coletar');
  btn.disabled = Boolean(s.coleta_em_execucao) || s.modo !== 'REAL';
  btn.innerHTML = s.coleta_em_execucao ? '<span class="spin"></span>Coletando…' : 'Coletar agora';
  $('#coleta-info').textContent = s.ultima_coleta
    ? `Última coleta: ${dataHoraBr(s.ultima_coleta.inicio)} · ${s.ultima_coleta.status}`
    : (s.modo === 'REAL' ? 'Nenhuma coleta ainda' : 'Conecte a conta para coletar');

  const nm = s.contadores.interacoes_pendentes + s.contadores.posts_quentes_nao_vistos;
  const bm = $('#badge-monitor'); bm.hidden = !nm; bm.textContent = nm;
  const bl = $('#badge-leads'); bl.hidden = !s.contadores.leads_quentes_novos; bl.textContent = s.contadores.leads_quentes_novos;
  const bp = $('#badge-pub'); bp.hidden = !s.contadores.publicacoes_agendadas; bp.textContent = s.contadores.publicacoes_agendadas;
  const nv = (s.contadores.videos_gerando || 0) + (s.contadores.videos_prontos || 0);
  const bv = $('#badge-videos'); bv.hidden = !nv; bv.textContent = nv;
  const bc = $('#badge-conv'); bc.hidden = !s.contadores.conversas_nao_lidas; bc.textContent = s.contadores.conversas_nao_lidas;

  $('#alertas').innerHTML = s.alertas.map((a) =>
    `<div class="alerta ${a.nivel}">${a.nivel === 'erro' ? '🔴' : a.nivel === 'aviso' ? '🟡' : 'ℹ️'} ${esc(a.texto)}</div>`).join('');

  if (s.coleta_em_execucao && !estado.pollTimer) {
    estado.pollTimer = setInterval(async () => {
      await carregarStatus().catch(() => {});
      if (!estado.status.coleta_em_execucao) {
        clearInterval(estado.pollTimer); estado.pollTimer = null;
        toast('Coleta concluída', 'ok');
        carregarTela(estado.tela);
      }
    }, 5000);
  }
  return s;
}
$('#btn-coletar').addEventListener('click', () => tentar(async () => {
  await api('/api/coletar', { metodo: 'POST', body: { tipo: 'completa' } });
  await carregarStatus();
}, 'Coleta iniciada').catch(() => {}));

// ---------------------------------------------------------------
// Ao vivo · atividades do gestor (Visão geral)
// ---------------------------------------------------------------
const aoVivo = { itens: [], desde: null, timer: null, filtro: '', maximo: 80, abertos: new Set(), ultimaOk: 0, falhou: false, agoraHtml: '' };
const AOVIVO_MODOS = { autonomo: 'Autônomo', copiloto: 'Copiloto', desligado: 'Desligado' };
const horaCurta = (iso) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
const haQuanto = (iso) => { const r = relativo(iso); return r === 'agora' || r === '–' ? r : `há ${r}`; };
const aoVivoPassa = (i, f) => !f || i.cat === f || (f === 'erro' && i.nivel === 'erro');
// "Hoje", "Ontem" ou a data: os 80 itens guardados podem atravessar a meia-noite
function aoVivoDia(iso) {
  const d = new Date(iso), meiaNoite = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dias = Math.round((meiaNoite(new Date()) - meiaNoite(d)) / 86400000);
  return dias === 0 ? 'Hoje' : dias === 1 ? 'Ontem' : d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
}
function aoVivoItem(i, novo) {
  const nivel = ['erro', 'aviso', 'destaque'].includes(i.nivel) ? i.nivel : '';
  const tag = { erro: 'falha', aviso: 'atenção' }[nivel];
  // o log às vezes deixa o ")" do texto grudado no fim do link; e só http(s) vira link
  const link = i.link ? String(i.link).replace(/[).,;]+$/, '') : '';
  const linkOk = /^https?:\/\//i.test(link);
  const desde = i.desde ? `${aoVivoDia(i.desde) === aoVivoDia(i.quando) ? '' : `${aoVivoDia(i.desde).toLowerCase()} `}${horaCurta(i.desde)}` : '';
  const cls = ['aovivo-item', nivel && `nivel-${nivel}`, novo && 'novo', aoVivo.abertos.has(i.id) && 'aberto'].filter(Boolean).join(' ');
  return `<div class="${cls}" data-cat="${esc(i.cat)}" data-id="${esc(i.id)}">
    <time class="aovivo-hora" datetime="${esc(i.quando || '')}">${horaCurta(i.quando)}<small data-quando="${esc(i.quando || '')}">${haQuanto(i.quando)}</small></time>
    <span class="aovivo-bolha" aria-hidden="true">${esc(i.icone || '·')}</span>
    <div class="aovivo-corpo">
      <div class="aovivo-titulo">${esc(i.titulo)}${tag ? `<span class="aovivo-tag">${tag}</span>` : ''}</div>
      ${i.texto ? `<div class="aovivo-texto">${esc(i.texto)}</div>` : ''}
      <div class="aovivo-extra">${i.repeticoes ? `<span class="aovivo-rep" title="a mesma mensagem se repetiu">repetiu ${fmt(i.repeticoes)}×${desde ? ` desde ${desde}` : ''}</span>` : ''}${linkOk ? `<a href="${esc(link)}" target="_blank" rel="noopener">abrir ↗</a>` : ''}<span class="aovivo-mais"></span></div>
    </div>
  </div>`;
}
function aoVivoVazio() {
  const n = aoVivo.itens.length;
  const nome = { dm: 'DMs', lead: 'leads', engajamento: 'engajamento', conteudo: 'conteúdo' }[aoVivo.filtro] || aoVivo.filtro;
  const [ico, titulo, sub] = !n && aoVivo.falhou ? ['📡', 'Sem conexão com o Radar', 'Tentando de novo a cada 8 s.']
    : !n ? ['🤖', 'Nenhuma atividade ainda', 'Assim que o gestor fizer algo, aparece aqui.']
      : aoVivo.filtro === 'erro' ? ['✅', 'Nenhuma falha', `Nada deu errado nas últimas ${fmt(n)} atividades.`]
        : ['🗂️', `Nada de ${nome} por enquanto`, `Nenhuma atividade dessa frente entre as últimas ${fmt(n)}.`];
  return `<div class="aovivo-vazio"><span class="aovivo-vazio-ico">${ico}</span><b>${titulo}</b><small>${sub}</small></div>`;
}
// contagem por frente nos chips (sobre os itens guardados no quadro, não o dia inteiro)
function aoVivoContar() {
  const n = aoVivo.itens.length;
  $$('#aovivo-filtros .chip').forEach((c) => {
    const qtd = aoVivo.itens.filter((i) => aoVivoPassa(i, c.dataset.cat || '')).length;
    const el = $('.aovivo-n', c); if (el) el.textContent = n ? fmt(qtd) : '';
    c.classList.toggle('tem-erro', c.dataset.cat === 'erro' && qtd > 0);
    c.title = n ? `${fmt(qtd)} entre as últimas ${fmt(n)} atividades` : '';
  });
}
function aoVivoRender(novos = new Set()) {
  const lista = $('#aovivo-lista');
  aoVivoContar();
  const visiveis = aoVivo.itens.filter((i) => aoVivoPassa(i, aoVivo.filtro));
  if (!visiveis.length) { lista.innerHTML = aoVivoVazio(); return; }
  // agrupa por dia e hora cheia: o ritmo do gestor ao longo do dia aparece de relance
  const grupos = [];
  for (const i of visiveis) {
    const chave = i.quando ? `${aoVivoDia(i.quando)} · ${new Date(i.quando).getHours()}h` : 'Sem horário';
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.chave === chave) ultimo.itens.push(i); else grupos.push({ chave, itens: [i] });
  }
  lista.innerHTML = grupos.map((g) => `<div class="aovivo-grupo"><span>${esc(g.chave)}</span><small>${g.itens.length} ${g.itens.length === 1 ? 'atividade' : 'atividades'}</small></div>${g.itens.map((i) => aoVivoItem(i, novos.has(i.id))).join('')}`).join('');
  // texto cortado em 3 linhas ganha "ver tudo" (clique no item abre e fecha)
  $$('.aovivo-item', lista).forEach((it) => {
    const t = $('.aovivo-texto', it);
    it.classList.toggle('cortado', Boolean(t) && (it.classList.contains('aberto') || t.scrollHeight > t.clientHeight + 1));
  });
}
function aoVivoEstado(a) {
  if (a.alerta) return ['alerta', '🚨', 'Atenção'];
  if (a.ocupado) return ['ocupado', '⚙️', 'Trabalhando agora'];
  if (a.modo === 'desligado') return ['parado', '⏸️', 'Agente desligado'];
  if (/fora da janela/i.test(a.fazendo || '')) return ['parado', '🌙', 'Fora do horário'];
  return ['ocioso', '💤', 'Em espera'];
}
// Medidor do dia na cor da frente (as mesmas dos robôs da cena); cheio = teto do dia atingido
function aoVivoMedidor({ ico, rotulo, v, max, cor, dica = '', pe = '', largo = false, desligado = false, avisaTeto = true }) {
  const val = Number(v) || 0, teto = Number(max) || 0;
  const pct = teto > 0 ? Math.min(100, Math.round((val / teto) * 100)) : 0;
  const cheio = teto > 0 && val >= teto;
  const rodape = desligado ? `desligado${pe ? ` · ${pe}` : ''}` : (cheio && avisaTeto ? '✓ teto do dia atingido' : pe);
  return `<div class="aovivo-medidor${largo ? ' largo' : ''}${cheio && avisaTeto ? ' cheio' : ''}${desligado ? ' off' : ''}" style="--cor: var(--${cor}); --cor-soft: var(--${cor}-soft)"${dica ? ` title="${esc(dica)}"` : ''}>
    <div class="aovivo-medidor-topo"><span>${ico} ${esc(rotulo)}</span><span class="aovivo-medidor-val"><b>${fmt(val)}</b>${teto ? ` / ${fmt(teto)}` : ''}</span></div>
    <div class="aovivo-trilho" role="progressbar" aria-label="${esc(rotulo)}" aria-valuemin="0" aria-valuemax="${teto}" aria-valuenow="${val}"><span style="width: ${pct}%"></span></div>
    ${rodape ? `<div class="aovivo-medidor-pe">${rodape}</div>` : ''}
  </div>`;
}
function aoVivoAgora(a) {
  const h = a.hoje || {}, fila = h.fila || {};
  const [cls, ico, estadoTxt] = aoVivoEstado(a);
  const mostraFazendo = a.fazendo && a.fazendo.toLowerCase() !== estadoTxt.toLowerCase();
  const faltam = (v, m) => (Number(m) > Number(v || 0) ? `faltam ${fmt(Number(m) - Number(v || 0))}` : '');
  const html = `
    <div class="aovivo-status ${cls}" role="status">
      <span class="aovivo-luz" aria-hidden="true"><span>${ico}</span></span>
      <div class="aovivo-status-txt">
        <div class="aovivo-estado">${estadoTxt}</div>
        ${mostraFazendo ? `<div class="aovivo-fazendo">${esc(a.fazendo)}</div>` : ''}
        ${a.lote ? `<div class="aovivo-lote">Lote em andamento: ${fmt(a.lote.enviados || 0)} enviada(s)${a.lote.erros ? ` · ${fmt(a.lote.erros)} com erro` : ''}</div>` : ''}
      </div>
    </div>
    <div class="aovivo-pilulas">
      <span class="aovivo-pilula modo-${esc(a.modo || 'nenhum')}" title="modo do agente">🤖 ${esc(AOVIVO_MODOS[a.modo] || a.modo || '–')}</span>
      <span class="aovivo-pilula ${a.chrome ? 'ok' : 'erro'}" title="Chrome do agente com a extensão"><i></i>${a.chrome ? `Chrome${a.conta ? ` @${esc(a.conta)}` : ''}` : 'Chrome desconectado'}</span>
    </div>
    <div class="aovivo-medidores">
      ${h.teto_frio != null
        ? aoVivoMedidor({ ico: '✉️', rotulo: 'DMs a frio hoje', v: h.dms_frio, max: h.teto_frio, cor: 'azul', largo: true, pe: `+ ${fmt(h.replicas ?? 0)} réplica(s) a quem escreveu (teto próprio: ${fmt(h.replicas_max ?? 0)})`, dica: `Abordagens, follow-ups e retomadas contra o teto a frio de hoje (${fmt(h.dms_max)} × peso do dia da semana). Réplicas não entram nesse teto.` })
        : aoVivoMedidor({ ico: '✉️', rotulo: 'DMs enviadas hoje', v: h.dms, max: h.dms_max, cor: 'azul', largo: true, avisaTeto: false, pe: 'inclui réplicas, follow-ups e retomadas', dica: 'Todas as DMs que saíram hoje. O número da direita é o teto a frio (agente_max_dia): réplicas não contam nele, e o teto de hoje pode ser menor pelo peso do dia da semana.' })}
      ${aoVivoMedidor({ ico: '❤️', rotulo: 'Curtidas', v: h.curtidas, max: h.curtidas_max, cor: 'av-rosa', pe: faltam(h.curtidas, h.curtidas_max) })}
      ${aoVivoMedidor({ ico: '➕', rotulo: 'Seguidos', v: h.seguidos, max: h.seguidos_max, cor: 'av-rosa', pe: faltam(h.seguidos, h.seguidos_max) })}
      ${aoVivoMedidor({ ico: '💭', rotulo: 'Comentários', v: h.comentarios, max: h.comentarios_max, cor: 'av-rosa', pe: faltam(h.comentarios, h.comentarios_max), dica: 'comentários que o gestor fez hoje em posts de leads' })}
      ${aoVivoMedidor({ ico: '↩️', rotulo: 'Respostas', v: h.respondidos, max: h.respondidos_max, cor: 'av-rosa', desligado: !h.responder_ligado, pe: `${fmt(h.recebidos ?? 0)} recebido(s) hoje`, dica: 'respostas do gestor aos comentários que chegaram hoje nos nossos posts' })}
    </div>
    <div class="aovivo-fila"><span class="aovivo-fila-rot">📬 Fila de envio</span><span><b>${fmt(fila.APROVADO || 0)}</b> pronta(s) para sair</span>${fila.PENDENTE ? `<button class="aovivo-link" data-ir="agente" title="abrir a tela Agente"><b>${fmt(fila.PENDENTE)}</b> aguardam sua aprovação →</button>` : '<span>nada aguardando aprovação</span>'}</div>`;
  // só redesenha quando algo mudou: assim o pulso do status não reinicia a cada 8 s
  if (aoVivo.agoraHtml !== html) { $('#aovivo-agora').innerHTML = html; aoVivo.agoraHtml = html; }
}
// "atualizado às…" no cabeçalho; sem resposta do servidor, o quadro diz que está parado em vez de fingir que está vivo
function aoVivoSinc(ok) {
  const el = $('#aovivo-sinc'); if (!el) return;
  const hms = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  if (ok) aoVivo.ultimaOk = Date.now();
  aoVivo.falhou = !ok;
  el.classList.toggle('falha', !ok);
  el.textContent = ok ? `atualizado às ${hms(aoVivo.ultimaOk)}` : `sem conexão${aoVivo.ultimaOk ? ` · última leitura às ${hms(aoVivo.ultimaOk)}` : ''}`;
}
async function aoVivoAtualizar() {
  if (estado.tela !== 'visao') return;
  let d;
  try {
    d = await api(`/api/atividades?limite=${aoVivo.desde ? 40 : 60}${aoVivo.desde ? `&desde=${encodeURIComponent(aoVivo.desde)}` : ''}`);
  } catch {
    aoVivoSinc(false);
    $('#aovivo-pulso').classList.remove('ligado');
    if (!aoVivo.itens.length) aoVivoRender();
    return;
  }
  aoVivoSinc(true);
  aoVivoAgora(d.agora);
  $$('#aovivo-lista [data-quando]').forEach((el) => { el.textContent = haQuanto(el.dataset.quando); });
  const conhecidos = new Set(aoVivo.itens.map((i) => i.id));
  const novos = d.itens.filter((i) => !conhecidos.has(i.id));
  // sala dos robôs: estado de cada robô a cada ciclo; efeitos só para o que chegou depois da primeira carga
  if (window.cenaAoVivo) window.cenaAoVivo.atualizar(d.agora, d.itens, aoVivo.desde ? novos : [], d.robos);
  if (novos.length) {
    const primeiraCarga = !aoVivo.desde;
    aoVivo.itens = [...novos, ...aoVivo.itens].sort((x, y) => (y.quando || '').localeCompare(x.quando || '')).slice(0, aoVivo.maximo);
    aoVivoRender(primeiraCarga ? new Set() : new Set(novos.map((i) => i.id)));
    if (aoVivo.desde && novos.some((i) => i.nivel === 'erro')) toast('Nova falha do gestor: veja o quadro Ao vivo', 'erro');
  } else if (!aoVivo.desde) aoVivoRender();
  // próximo ciclo só pede o que aconteceu depois do item mais recente (com folga de 2 min para relógios diferentes)
  const maisRecente = aoVivo.itens[0] && aoVivo.itens[0].quando;
  aoVivo.desde = maisRecente ? new Date(Date.parse(maisRecente) - 120000).toISOString() : null;
  $('#aovivo-pulso').classList.toggle('ligado', d.agora.chrome && d.agora.modo !== 'desligado');
}
function aoVivoIniciar() {
  if (aoVivo.timer) clearInterval(aoVivo.timer);
  aoVivoAtualizar().catch(() => {});
  aoVivo.timer = setInterval(() => {
    if (estado.tela !== 'visao') { clearInterval(aoVivo.timer); aoVivo.timer = null; return; }
    aoVivoAtualizar().catch(() => {});
  }, 8000);
}
$('#aovivo-filtros').addEventListener('click', (ev) => {
  const b = ev.target.closest('.chip'); if (!b) return;
  aoVivo.filtro = b.dataset.cat || '';
  $$('#aovivo-filtros .chip').forEach((c) => { c.classList.toggle('ativo', c === b); c.setAttribute('aria-pressed', String(c === b)); });
  aoVivoRender();
});
// clique num item com texto cortado abre/fecha o texto inteiro (links seguem normais)
$('#aovivo-lista').addEventListener('click', (ev) => {
  if (ev.target.closest('a')) return;
  const it = ev.target.closest('.aovivo-item.cortado'); if (!it) return;
  if (String(window.getSelection ? window.getSelection() : '')) return; // está selecionando texto para copiar
  const aberto = it.classList.toggle('aberto');
  if (aberto) aoVivo.abertos.add(it.dataset.id); else aoVivo.abertos.delete(it.dataset.id);
});

// ---------------------------------------------------------------
// Visão geral
// ---------------------------------------------------------------
function kpi(rotulo, valor, delta) {
  return `<div class="kpi"><div class="rotulo">${rotulo}</div><div class="valor">${valor}</div><div class="delta">${delta || ''}</div></div>`;
}
// Trials e assinaturas do app WilPrintFlow (lidos pelo servidor na função radar-metricas do app).
// Falha aqui não pode travar o resto da Visão geral: cada parte se vira sozinha.
async function carregarAppMetricas(dias, forcar = false) {
  const caixa = $('#kpis-app'), fonte = $('#app-fonte');
  let m;
  try {
    m = forcar ? await api(`/api/app-metricas/atualizar?dias=${dias}`, { metodo: 'POST', body: {} }) : await api(`/api/app-metricas?dias=${dias}`);
  } catch (e) {
    if (forcar) toast(e.message, 'erro');
    m = await api(`/api/app-metricas?dias=${dias}`).catch(() => null);
  }
  if (!m) { caixa.innerHTML = ''; fonte.innerHTML = ''; return; }
  if (!m.configurado || !m.dados) {
    caixa.innerHTML = `<div class="kpi kpi-largo"><div class="rotulo">Trials e assinaturas do app</div>
      <div class="delta">${m.configurado ? `Ainda sem leitura do app${m.erro ? `: <span class="neg">${esc(m.erro.mensagem)}</span>` : '.'}` : 'Falta ligar o Radar ao app WilPrintFlow.'}
      <button class="btn btn-mini" data-ir="config">Configurar</button>${m.configurado ? ' <button class="btn btn-mini" id="btn-app-atualizar">atualizar</button>' : ''}</div></div>`;
    fonte.innerHTML = '';
    return;
  }
  const t = m.trials, a = m.assinaturas;
  const notasAss = [
    a.cancelam_no_fim ? `<span class="neg">${fmt(a.cancelam_no_fim)} cancela${a.cancelam_no_fim > 1 ? 'm' : ''} no fim do período</span>` : '',
    a.com_problema ? `<span class="neg">${fmt(a.com_problema)} com pagamento pendente</span>` : '',
    a.sem_stripe ? `+${fmt(a.sem_stripe)} ativa${a.sem_stripe > 1 ? 's' : ''} sem Stripe (interna)` : '',
  ].filter(Boolean);
  const planos = Object.entries(a.por_plano || {}).map(([p, n]) => `${esc(p)}: ${fmt(n)}`).join(' · ');
  caixa.innerHTML = [
    kpi(`Trials iniciados · ${m.dias}d`, fmt(t.iniciados_periodo), `${fmt(m.cadastros.periodo)} cadastro${m.cadastros.periodo === 1 ? '' : 's'} novo${m.cadastros.periodo === 1 ? '' : 's'} · ${fmt(t.iniciados_total)} desde o início`),
    kpi('Em trial agora', fmt(t.em_trial_agora), `${fmt(t.vencidos_sem_assinar)} venceram sem assinar`),
    kpi('Assinaturas pagas', fmt(a.pagas), notasAss.join(' · ') || planos || 'pagantes no Stripe'),
  ].join('');
  const alerta = m.erro ? ` · <span class="neg">última leitura falhou: ${esc(m.erro.mensagem)}</span>` : (m.desatualizado ? ' · <span class="neg">dado velho</span>' : '');
  fonte.innerHTML = `Dados do app WilPrintFlow · lidos ${dataHoraBr(m.obtido_em)} (há ${relativo(m.obtido_em)})${alerta} · <a href="#" id="btn-app-atualizar">atualizar</a>`;
}
document.addEventListener('click', async (ev) => {
  if (!ev.target.closest('#btn-app-atualizar')) return;
  ev.preventDefault();
  await carregarAppMetricas(Number($('#visao-dias').value), true);
});

async function carregarVisao() {
  aoVivoIniciar();
  const dias = Number($('#visao-dias').value);
  carregarAppMetricas(dias);
  const [d, rel] = await Promise.all([api(`/api/dashboard?dias=${dias}`), api('/api/relatorio?dias=7')]);
  const a = d.audiencia;
  $('#visao-sub').textContent = d.perfil
    ? `@${d.perfil.username}${d.perfil.biography ? ` · ${corta(d.perfil.biography, 90)}` : ''}`
    : 'Evolução da audiência e do conteúdo';
  $('#kpis').innerHTML = [
    kpi('Seguidores', fmt(a.seguidores),
      a.delta_7d !== null
        ? `<span class="${clsDelta(a.delta_1d)}">${sinal(a.delta_1d)}</span> 24h · <span class="${clsDelta(a.delta_7d)}">${sinal(a.delta_7d)}</span> 7d · <span class="${clsDelta(a.delta_30d)}">${sinal(a.delta_30d)}</span> 30d`
        : `<span class="${clsDelta(a.novos_seguidores_periodo)}">+${fmt(a.novos_seguidores_periodo)}</span> novos em 7d · histórico do total começa hoje`),
    kpi('Alcance · 7d', fmt(a.alcance_periodo),
      a.alcance_var_pct !== null ? `<span class="${clsDelta(a.alcance_var_pct)}">${sinal(a.alcance_var_pct)}%</span> vs 7 dias anteriores` : 'contas alcançadas'),
    kpi('Visitas ao perfil · 7d', fmt(a.visitas_perfil_periodo),
      a.visitas_var_pct !== null ? `<span class="${clsDelta(a.visitas_var_pct)}">${sinal(a.visitas_var_pct)}%</span> vs anterior` : ''),
    kpi('Cliques no site · 7d', fmt(a.cliques_site_periodo), 'link da bio'),
    kpi('Visualizações · 7d', fmt(a.visualizacoes_periodo), 'posts, reels e stories'),
    kpi('Posts publicados', fmt(a.midias), `${fmt(d.midias.length)} com engajamento monitorado`),
  ].join('');

  const seg = d.snapshots.filter((s) => s.seguidores !== null && s.seguidores !== undefined);
  const novos = d.snapshots.filter((s) => s.novos_seguidores !== null && s.novos_seguidores !== undefined);
  if (seg.length >= 2) {
    $('#graf-seguidores').innerHTML = graficoLinha($('#graf-seguidores'), seg.map((s) => ({ x: s.data, y: s.seguidores })));
    $('#graf-seg-legenda').textContent = `total · ${dataBr(seg[0].data)} → ${dataBr(seg.at(-1).data)}`;
  } else if (novos.length) {
    // Sem histórico do total ainda: mostra os novos seguidores por dia informados pela API
    $('#graf-seguidores').innerHTML = graficoBarras($('#graf-seguidores'), novos.map((s) => ({ x: s.data, y: s.novos_seguidores })));
    $('#graf-seg-legenda').textContent = `novos seguidores por dia · ${fmt(novos.reduce((t, s) => t + s.novos_seguidores, 0))} no período`;
  } else {
    $('#graf-seguidores').innerHTML = graficoLinha($('#graf-seguidores'), []);
    $('#graf-seg-legenda').textContent = '';
  }
  const alc = d.snapshots.filter((s) => s.alcance !== null && s.alcance !== undefined);
  $('#graf-alcance').innerHTML = graficoBarras($('#graf-alcance'), alc.map((s) => ({ x: s.data, y: s.alcance })));
  $('#graf-alc-legenda').textContent = alc.length ? `média ${fmt(Math.round(alc.reduce((t, s) => t + s.alcance, 0) / alc.length))}/dia` : '';

  $('#top-posts').innerHTML = d.top_midias.length ? d.top_midias.map((m, i) => `
    <div class="item"><div class="rank">${i + 1}</div><div class="corpo">
      <div class="titulo">${esc(corta(m.legenda, 90)) || '(sem legenda)'} <span class="tag">${esc(tipoMidia(m.tipo))}</span></div>
      <div class="meta"><span>♥ ${fmt(m.curtidas)}</span><span>💬 ${fmt(m.comentarios)}</span>${m.alcance ? `<span>alcance ${fmt(m.alcance)}</span>` : ''}${m.salvos ? `<span>salvos ${fmt(m.salvos)}</span>` : ''}<span>${dataBr(m.publicado_em)}</span>${m.permalink ? `<a href="${esc(m.permalink)}" target="_blank" rel="noopener">abrir ↗</a>` : ''}</div>
    </div></div>`).join('') : '<div class="vazio">Nenhuma mídia coletada ainda.</div>';

  const itens = [];
  for (const l of rel.leads.quentes_para_contato.slice(0, 5)) {
    itens.push(`<div class="item compacto"><div class="corpo"><div class="titulo">${badge('QUENTE')} <a href="#" data-lead="${l.id}">@${esc(l.username)}</a> <span class="muted">${esc(l.ia_segmento || rotuloOrigem(l.origem))}</span></div></div><button class="btn btn-mini" data-lead="${l.id}">abrir</button></div>`);
  }
  for (const i of rel.interacoes.pendentes.slice(0, 5)) {
    itens.push(`<div class="item compacto pendente"><div class="corpo"><div class="titulo">responder @${esc(i.username || '?')}</div><div class="texto">${esc(corta(i.texto, 100))}</div></div><button class="btn btn-mini" data-ir="monitoramento">ver</button></div>`);
  }
  for (const l of rel.leads.seguimento_atrasado.slice(0, 3)) {
    itens.push(`<div class="item compacto"><div class="corpo"><div class="titulo">${badge(l.status)} follow-up @${esc(l.username)}</div><div class="texto">${esc(l.proximo_passo || `sem contato desde ${dataBr(l.ultimo_contato)}`)}</div></div><button class="btn btn-mini" data-lead="${l.id}">abrir</button></div>`);
  }
  $('#hoje').innerHTML = itens.length ? itens.join('') : '<div class="vazio">Tudo em dia. Nenhuma pendência.</div>';
}
$('#visao-dias').addEventListener('change', carregarVisao);

// Gráficos em SVG puro
function graficoLinha(el, pontos) {
  if (pontos.length < 2) return '<div class="vazio">Sem histórico suficiente. Faça algumas coletas.</div>';
  const W = Math.max(320, el.clientWidth || 600), H = 220, P = { t: 14, r: 16, b: 28, l: 48 };
  const ys = pontos.map((p) => p.y);
  let min = Math.min(...ys), max = Math.max(...ys);
  if (max === min) { max += 1; min -= 1; }
  const pad = (max - min) * 0.15; min -= pad; max += pad;
  const x = (i) => P.l + (i / (pontos.length - 1)) * (W - P.l - P.r);
  const y = (v) => P.t + (1 - (v - min) / (max - min)) * (H - P.t - P.b);
  const d = pontos.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ');
  const area = `${d} L${x(pontos.length - 1).toFixed(1)},${H - P.b} L${x(0).toFixed(1)},${H - P.b} Z`;
  const grade = [0, 0.5, 1].map((f) => { const v = min + (max - min) * f; return `<line class="grade" x1="${P.l}" x2="${W - P.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="eixo" x="${P.l - 6}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end">${fmt(Math.round(v))}</text>`; }).join('');
  const passo = Math.ceil(pontos.length / 6);
  const eixoX = pontos.map((p, i) => ((i % passo === 0 && i < pontos.length - 2) || i === pontos.length - 1)
    ? `<text class="eixo" x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="middle">${p.x.slice(8, 10)}/${p.x.slice(5, 7)}</text>` : '').join('');
  const u = pontos.length - 1;
  return `<svg viewBox="0 0 ${W} ${H}"><defs>
    <linearGradient id="gradLinha" x1="0" x2="1"><stop offset="0" stop-color="#F9CE34"/><stop offset=".5" stop-color="#EE2A7B"/><stop offset="1" stop-color="#6228D7"/></linearGradient>
    <linearGradient id="gradArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#EE2A7B" stop-opacity=".35"/><stop offset="1" stop-color="#EE2A7B" stop-opacity="0"/></linearGradient></defs>
    ${grade}<path class="area" d="${area}"/><path class="linha" d="${d}"/>
    <circle class="ponto" cx="${x(u).toFixed(1)}" cy="${y(pontos[u].y).toFixed(1)}" r="4"><title>${pontos[u].x}: ${fmt(pontos[u].y)}</title></circle>${eixoX}</svg>`;
}
function graficoBarras(el, pontos) {
  if (!pontos.length) return '<div class="vazio">Sem dados de alcance.</div>';
  const W = Math.max(320, el.clientWidth || 600), H = 220, P = { t: 14, r: 16, b: 28, l: 48 };
  const max = Math.max(1, ...pontos.map((p) => p.y));
  const larg = (W - P.l - P.r) / pontos.length;
  const y = (v) => P.t + (1 - v / max) * (H - P.t - P.b);
  const grade = [0, 0.5, 1].map((f) => { const v = max * f; return `<line class="grade" x1="${P.l}" x2="${W - P.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="eixo" x="${P.l - 6}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end">${fmt(Math.round(v))}</text>`; }).join('');
  const barras = pontos.map((p, i) => `<rect class="barra" x="${(P.l + i * larg + larg * 0.15).toFixed(1)}" y="${y(p.y).toFixed(1)}" width="${Math.max(1, larg * 0.7).toFixed(1)}" height="${Math.max(0, H - P.b - y(p.y)).toFixed(1)}" rx="2"><title>${p.x}: ${fmt(p.y)}</title></rect>`).join('');
  const passo = Math.ceil(pontos.length / 6);
  const eixoX = pontos.map((p, i) => ((i % passo === 0 && i < pontos.length - 2) || i === pontos.length - 1)
    ? `<text class="eixo" x="${(P.l + i * larg + larg / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${p.x.slice(8, 10)}/${p.x.slice(5, 7)}</text>` : '').join('');
  return `<svg viewBox="0 0 ${W} ${H}">${grade}${barras}${eixoX}</svg>`;
}

// ---------------------------------------------------------------
// Monitoramento
// ---------------------------------------------------------------
async function carregarMonitoramento() {
  const hashtags = await api('/api/hashtags');
  estado.hashtags = hashtags;
  const lim = estado.status && estado.status.limites && estado.status.limites.hashtags_7d;
  $('#hashtags-limite').textContent = lim ? `${lim.usadas}/30 hashtags na janela de 7 dias` : '';
  $('#hashtags').innerHTML = hashtags.length ? hashtags.map((h) => `
    <div class="item compacto">
      <label class="chk" title="${h.ativa ? 'monitorando' : 'pausada'}"><input type="checkbox" data-toggle="${h.id}" ${h.ativa ? 'checked' : ''}/></label>
      <div class="corpo">
        <div class="titulo">#${esc(h.tag)} ${h.quentes_nao_vistos ? `<span class="badge MORNO">${h.quentes_nao_vistos} aderentes novos</span>` : ''}${h.erro ? `<span class="badge ERRO" title="${esc(h.erro)}">erro</span>` : ''}</div>
        <div class="meta"><span>${fmt(h.total_posts)} posts</span><span>${fmt(h.posts_quentes)} aderentes</span><span>+${fmt(h.novos_24h)} em 24h</span><span>${h.ultima_coleta ? `coleta há ${relativo(h.ultima_coleta)}` : 'nunca coletada'}</span></div>
      </div>
      <button class="btn btn-mini btn-ghost" data-remover="${h.id}" title="remover">✕</button>
    </div>`).join('') : '<div class="vazio">Adicione hashtags para monitorar.</div>';
  const sel = $('#posts-hashtag');
  const atual = sel.value;
  sel.innerHTML = `<option value="">Todas as hashtags</option>${hashtags.map((h) => `<option value="${h.id}">#${esc(h.tag)}</option>`).join('')}`;
  sel.value = atual;
  await Promise.all([carregarPosts(), carregarInteracoes()]);
}
async function carregarPosts() {
  const q = new URLSearchParams({
    hashtag_id: $('#posts-hashtag').value, min_score: $('#posts-score').value,
    apenas_novos: $('#posts-novos').checked ? '1' : '0', q: $('#posts-busca').value, limite: 150,
  });
  const posts = await api(`/api/posts?${q}`);
  $('#posts').innerHTML = posts.length ? posts.map((p) => `
    <div class="item ${p.visto ? '' : 'pendente'}"><div class="corpo">
      <div class="titulo"><span class="score">${p.score_icp}</span> ${badge(classDe(p.score_icp))} <span class="tag">#${esc(p.tag)}</span>${p.origem === 'top' ? ' <span class="tag">top</span>' : ''}${p.lead_username ? ` <span class="badge neutro">lead @${esc(p.lead_username)}</span>` : ''}</div>
      <div class="texto">${esc(corta(p.legenda, 260))}</div>
      <div class="meta">${p.termos.length ? `<span>${p.termos.map((t) => `<span class="tag">${esc(t)}</span>`).join(' ')}</span>` : ''}<span>${dataBr(p.publicado_em)}</span>${p.curtidas !== null && p.curtidas !== undefined ? `<span>♥ ${fmt(p.curtidas)}</span>` : ''}${p.mencoes.length ? `<span>cita ${p.mencoes.map((m) => `@${esc(m)}`).join(', ')}</span>` : ''}</div>
      <div class="acoes">${p.permalink ? `<a class="btn btn-mini" href="${esc(p.permalink)}" target="_blank" rel="noopener">abrir post ↗</a>` : ''}<button class="btn btn-mini" data-post-lead="${esc(p.id)}">criar lead</button>${p.visto ? '' : `<button class="btn btn-mini btn-ghost" data-post-visto="${esc(p.id)}">marcar visto</button>`}</div>
    </div></div>`).join('') : '<div class="vazio">Nenhum post com esses filtros.</div>';
}
async function carregarInteracoes() {
  const its = await api(`/api/interacoes?pendentes=${$('#int-pendentes').checked ? 1 : 0}&limite=60`);
  $('#interacoes').innerHTML = its.length ? its.map((i) => `
    <div class="item ${i.respondido ? '' : 'pendente'}"><div class="corpo">
      <div class="titulo"><span class="tag">${esc(tipoInt(i.tipo))}</span> <a href="${linkIg(i.username)}" target="_blank" rel="noopener">@${esc(i.username || '?')}</a> ${badge(i.lead_ia || i.lead_classificacao)} ${i.lead_status ? badge(i.lead_status) : ''}</div>
      <div class="texto">${esc(corta(i.texto, 240))}</div>
      ${i.resposta ? `<div class="texto muted">↳ ${esc(i.resposta)}</div>` : ''}
      <div class="meta"><span>${dataHoraBr(i.ocorrido_em)}</span>${i.permalink ? `<a href="${esc(i.permalink)}" target="_blank" rel="noopener">abrir ↗</a>` : ''}${i.lead_id ? `<a href="#" data-lead="${i.lead_id}">ver lead</a>` : ''}</div>
      ${i.respondido ? '' : `<div class="acoes">${i.tipo === 'comentario' ? `<button class="btn btn-mini" data-responder="${esc(i.id)}">responder</button>` : ''}<button class="btn btn-mini btn-ghost" data-respondido="${esc(i.id)}">marcar respondido</button></div>`}
    </div></div>`).join('') : '<div class="vazio">Nenhuma interação pendente.</div>';
}
$('#form-hashtag').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const v = $('#nova-hashtag').value.trim();
  if (!v) return;
  await tentar(() => api('/api/hashtags', { metodo: 'POST', body: { tag: v } }), 'Hashtag adicionada').catch(() => {});
  $('#nova-hashtag').value = '';
  carregarMonitoramento();
});
['#posts-hashtag', '#posts-score', '#posts-novos'].forEach((s) => $(s).addEventListener('change', carregarPosts));
$('#posts-busca').addEventListener('input', debounce(carregarPosts, 300));
$('#posts-marcar-vistos').addEventListener('click', async () => {
  await api('/api/posts/marcar-vistos', { metodo: 'POST', body: { hashtag_id: $('#posts-hashtag').value || null } });
  carregarPosts(); carregarStatus();
});
$('#int-pendentes').addEventListener('change', carregarInteracoes);
document.addEventListener('change', async (ev) => {
  const t = ev.target.closest('[data-toggle]');
  if (t) await api(`/api/hashtags/${t.dataset.toggle}`, { metodo: 'PATCH', body: { ativa: t.checked } });
});

// Ações delegadas (listas)
document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-lead],[data-ir],[data-remover],[data-post-lead],[data-post-visto],[data-responder],[data-respondido],[data-coleta]');
  if (!el) return;
  try {
    if (el.dataset.lead) { ev.preventDefault(); return abrirLead(Number(el.dataset.lead)); }
    if (el.dataset.ir) return navegar(el.dataset.ir);
    if (el.dataset.remover) {
      if (!confirm('Remover esta hashtag e os posts coletados dela?')) return;
      await api(`/api/hashtags/${el.dataset.remover}`, { metodo: 'DELETE' });
      toast('Hashtag removida'); return carregarMonitoramento();
    }
    if (el.dataset.postLead) {
      const u = prompt('Informe o @ do autor do post (abra o post para conferir):');
      if (!u) return;
      const lead = await api(`/api/posts/${encodeURIComponent(el.dataset.postLead)}/lead`, { metodo: 'POST', body: { username: u } });
      toast('Lead criado', 'ok'); await carregarPosts(); return abrirLead(lead.id);
    }
    if (el.dataset.postVisto) {
      await api(`/api/posts/${encodeURIComponent(el.dataset.postVisto)}`, { metodo: 'PATCH', body: { visto: true } });
      carregarStatus(); return carregarPosts();
    }
    if (el.dataset.responder) {
      const t = prompt('Resposta ao comentário:');
      if (!t) return;
      const r = await api(`/api/interacoes/${encodeURIComponent(el.dataset.responder)}/responder`, { metodo: 'POST', body: { texto: t } });
      toast(r.resultado && r.resultado.simulado ? 'Resposta registrada (modo demonstração: nada foi enviado)' : 'Resposta publicada', 'ok');
      carregarStatus(); return carregarInteracoes();
    }
    if (el.dataset.respondido) {
      await api(`/api/interacoes/${encodeURIComponent(el.dataset.respondido)}`, { metodo: 'PATCH', body: { respondido: true } });
      carregarStatus(); return carregarInteracoes();
    }
    if (el.dataset.coleta) {
      await api('/api/coletar', { metodo: 'POST', body: { tipo: el.dataset.coleta } });
      toast(`Coleta "${el.dataset.coleta}" iniciada`, 'ok'); return carregarStatus();
    }
  } catch (e) { toast(e.message, 'erro'); }
});

// ---------------------------------------------------------------
// Leads
// ---------------------------------------------------------------
async function carregarLeads() {
  const f = estado.leadsFiltro;
  f.classificacao = $('#leads-class').value; f.origem = $('#leads-origem').value; f.ordem = $('#leads-ordem').value; f.q = $('#leads-busca').value;
  const q = new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v)));
  const d = await api(`/api/leads?${q}`);
  const ordem = ['', 'NOVO', 'CONTATADO', 'RESPONDEU', 'TRIAL', 'CLIENTE', 'DESCARTADO'];
  const total = Object.values(d.por_status).reduce((a, b) => a + b, 0);
  $('#leads-status').innerHTML = ordem.map((s) =>
    `<button class="chip ${f.status === s ? 'ativo' : ''}" data-status="${s}">${s ? rotuloStatus(s) : 'Todos'}<b>${s ? (d.por_status[s] || 0) : total}</b></button>`).join('');
  $$('#leads-status .chip').forEach((c) => c.addEventListener('click', () => { f.status = c.dataset.status; carregarLeads(); }));
  $('#leads-total').textContent = `${d.total} lead(s)`;
  $('#tabela-leads tbody').innerHTML = d.itens.length ? d.itens.map((l) => `
    <tr data-lead="${l.id}">
      <td><div class="lead-nome">@${esc(l.username)}${l.nome ? ` <span class="muted">${esc(l.nome)}</span>` : ''}<small>${esc(corta(l.biografia || l.ia_motivo || '', 90))}</small></div></td>
      <td>${badge(l.ia_classificacao || l.classificacao)}${l.ia_classificacao ? ' <span class="badge ia">IA</span>' : ''}</td>
      <td><span class="score">${l.ia_score ?? l.score}</span></td>
      <td><span class="tag">${esc(rotuloOrigem(l.origem))}</span></td>
      <td>${l.eh_business === 0 ? '<span class="muted">pessoal</span>' : fmt(l.seguidores)}</td>
      <td>${badge(l.status)}</td>
      <td class="muted">${relativo(l.atualizado_em)}</td>
    </tr>`).join('') : '<tr><td colspan="7" class="vazio">Nenhum lead com esses filtros.</td></tr>';
}
['#leads-class', '#leads-origem', '#leads-ordem'].forEach((s) => $(s).addEventListener('change', carregarLeads));
$('#leads-busca').addEventListener('input', debounce(carregarLeads, 300));
$('#form-lead').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const u = $('#novo-lead').value.trim();
  if (!u) return;
  try {
    const l = await api('/api/leads', { metodo: 'POST', body: { username: u } });
    toast('Lead adicionado', 'ok'); $('#novo-lead').value = '';
    carregarLeads(); abrirLead(l.id);
  } catch (e) { toast(e.message, 'erro'); }
});

// Drawer de detalhe do lead
async function abrirLead(id) {
  const d = await api(`/api/leads/${id}`);
  const l = d.lead;
  const inicial = String(l.nome || l.username).trim().charAt(0).toUpperCase();
  const STATUS = ['NOVO', 'CONTATADO', 'RESPONDEU', 'TRIAL', 'CLIENTE', 'DESCARTADO'];
  $('#drawer-conteudo').innerHTML = `
    <div class="drawer-top">
      <div class="perfil-cab">
        <div class="avatar">${l.foto_url ? `<img src="${esc(l.foto_url)}" alt="" referrerpolicy="no-referrer"/>` : esc(inicial)}</div>
        <div>
          <h3>@${esc(l.username)}</h3>
          <div class="muted">${esc(l.nome || '')}${l.eh_business === 0 ? ' · conta pessoal' : l.eh_business === 1 ? ' · conta profissional' : ''}</div>
          <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">${badge(l.classificacao)}${l.ia_classificacao ? ` ${badge(l.ia_classificacao)} <span class="badge ia">IA ${l.ia_score}</span>` : ''} ${badge(l.status)}</div>
        </div>
      </div>
      <button class="fechar" id="drawer-fechar" aria-label="fechar">×</button>
    </div>
    <div class="numeros"><div><b>${fmt(l.seguidores)}</b>seguidores</div><div><b>${fmt(l.seguindo)}</b>seguindo</div><div><b>${fmt(l.midias)}</b>posts</div><div><b>${l.score}</b>score ICP</div></div>
    ${l.biografia ? `<p class="texto" style="white-space:pre-wrap">${esc(l.biografia)}</p>` : ''}
    ${l.site ? `<p style="margin-top:6px"><a href="${esc(l.site)}" target="_blank" rel="noopener">${esc(l.site)}</a></p>` : ''}
    <div class="linha wrap" style="margin-top:12px">
      <a class="btn btn-mini" href="${linkIg(l.username)}" target="_blank" rel="noopener">abrir no Instagram ↗</a>
      <button class="btn btn-mini" data-acao="enriquecer">atualizar perfil (API)</button>
      <button class="btn btn-mini" data-acao="ia">classificar com IA</button>
      <button class="btn btn-mini" data-acao="abordagem">gerar abordagem</button>
      <button class="btn btn-mini btn-perigo" data-acao="excluir">excluir</button>
    </div>
    <div class="secao"><h4>Funil</h4>
      <div class="linha wrap">
        <select class="select" id="lead-status">${STATUS.map((s) => `<option value="${s}" ${s === l.status ? 'selected' : ''}>${rotuloStatus(s)}</option>`).join('')}</select>
        <input class="input" id="lead-proximo" placeholder="próximo passo" value="${esc(l.proximo_passo || '')}" style="flex:1"/>
      </div>
      <textarea class="input" id="lead-obs" rows="3" placeholder="observações" style="margin-top:8px">${esc(l.observacoes || '')}</textarea>
      <div class="linha" style="margin-top:8px"><input class="input" id="lead-nota" placeholder="registrar contato ou nota (ex.: enviei DM apresentando o trial)"/><button class="btn" data-acao="salvar">Salvar</button></div>
      <div class="muted" style="margin-top:6px">Origem: ${esc(rotuloOrigem(l.origem))}${l.origem_detalhe ? ` · ${esc(l.origem_detalhe)}` : ''} · criado ${dataBr(l.criado_em)}${l.ultimo_contato ? ` · último contato ${dataBr(l.ultimo_contato)}` : ''}${l.enriquecido_em ? ` · perfil atualizado ${dataBr(l.enriquecido_em)}` : ''}</div>
    </div>
    ${l.ia_motivo || l.ia_abordagem ? `<div class="secao"><h4>Análise da IA${l.ia_segmento ? ` · ${esc(l.ia_segmento)}` : ''}</h4>
      ${l.ia_motivo ? `<p class="texto">${esc(l.ia_motivo)}</p>` : ''}
      ${l.ia_abordagem ? `<div class="abordagem" id="abordagem" style="margin-top:8px">${esc(l.ia_abordagem)}</div><div class="linha" style="margin-top:6px"><button class="btn btn-mini" data-acao="copiar">copiar mensagem</button></div>` : ''}</div>` : ''}
    <div class="secao"><h4>Por que este score</h4><div class="sinais">${l.sinais.length ? l.sinais.map((s) => `<div><b>${s.pontos > 0 ? '+' : ''}${s.pontos}</b> ${esc(s.tipo)}: ${esc((s.termos || []).join(', '))}</div>`).join('') : '<div class="muted">Sem sinais ainda. Atualize o perfil pela API.</div>'}</div></div>
    ${l.posts_recentes.length ? `<div class="secao"><h4>Posts recentes</h4><div class="lista compacta">${l.posts_recentes.slice(0, 6).map((p) => `<div class="item compacto"><div class="corpo"><div class="texto">${esc(corta(p.caption || p.legenda, 140))}</div><div class="meta"><span>♥ ${fmt(p.like_count)}</span><span>💬 ${fmt(p.comments_count)}</span><span>${dataBr(p.timestamp)}</span>${p.permalink ? `<a href="${esc(p.permalink)}" target="_blank" rel="noopener">abrir ↗</a>` : ''}</div></div></div>`).join('')}</div></div>` : ''}
    ${d.interacoes.length ? `<div class="secao"><h4>Interações</h4><div class="lista compacta">${d.interacoes.map((i) => `<div class="item compacto"><div class="corpo"><div class="texto"><span class="tag">${esc(tipoInt(i.tipo))}</span> ${esc(corta(i.texto, 160))}</div><div class="meta"><span>${dataHoraBr(i.ocorrido_em)}</span>${i.permalink ? `<a href="${esc(i.permalink)}" target="_blank" rel="noopener">abrir ↗</a>` : ''}</div></div></div>`).join('')}</div></div>` : ''}
    ${d.posts.length ? `<div class="secao"><h4>Posts de hashtag vinculados</h4><div class="lista compacta">${d.posts.map((p) => `<div class="item compacto"><div class="corpo"><div class="texto"><span class="score">${p.score_icp}</span> <span class="tag">#${esc(p.tag)}</span> ${esc(corta(p.legenda, 140))}</div><div class="meta">${p.permalink ? `<a href="${esc(p.permalink)}" target="_blank" rel="noopener">abrir ↗</a>` : ''}</div></div></div>`).join('')}</div></div>` : ''}
    <div class="secao"><h4>Histórico</h4><div class="hist">${d.historico.map((h) => `<div>${esc(h.texto)}<small>${esc(h.tipo)} · ${dataHoraBr(h.criado_em)}</small></div>`).join('') || '<div class="muted">Sem registros.</div>'}</div></div>`;
  $('#drawer').hidden = false; $('#drawer-fundo').hidden = false;
  $('#drawer-fechar').onclick = fecharDrawer;
  $$('#drawer [data-acao]').forEach((b) => b.addEventListener('click', () => acaoLead(id, b.dataset.acao, b)));
}
function fecharDrawer() {
  if ($('#drawer').hidden) return;
  $('#drawer').hidden = true; $('#drawer-fundo').hidden = true;
  if (estado.tela === 'leads') carregarLeads();
  carregarStatus();
}
$('#drawer-fundo').addEventListener('click', fecharDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharDrawer(); });
async function acaoLead(id, acao, btn) {
  try {
    if (acao === 'salvar') {
      await api(`/api/leads/${id}`, { metodo: 'PATCH', body: {
        status: $('#lead-status').value, proximo_passo: $('#lead-proximo').value,
        observacoes: $('#lead-obs').value, contato: $('#lead-nota').value || undefined,
      } });
      toast('Lead salvo', 'ok'); return abrirLead(id);
    }
    if (acao === 'excluir') {
      if (!confirm('Excluir este lead?')) return;
      await api(`/api/leads/${id}`, { metodo: 'DELETE' });
      toast('Lead excluído'); return fecharDrawer();
    }
    if (acao === 'copiar') {
      await navigator.clipboard.writeText($('#abordagem').textContent);
      return toast('Mensagem copiada', 'ok');
    }
    const rotulo = btn.textContent;
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span>aguarde';
    try {
      if (acao === 'enriquecer') await api(`/api/leads/${id}/enriquecer`, { metodo: 'POST', body: {} });
      if (acao === 'ia') await api(`/api/leads/${id}/ia`, { metodo: 'POST', body: {} });
      if (acao === 'abordagem') await api(`/api/leads/${id}/abordagem`, { metodo: 'POST', body: {} });
      toast('Concluído', 'ok'); await abrirLead(id);
    } catch (e) {
      btn.disabled = false; btn.textContent = rotulo; throw e;
    }
  } catch (e) { toast(e.message, 'erro'); }
}

// ---------------------------------------------------------------
// Publicações
// ---------------------------------------------------------------
let sugestaoLegenda = 0;
const rotuloPub = (s) => ({ RASCUNHO: 'Rascunho', AGENDADO: 'Agendado', PUBLICANDO: 'Publicando', PUBLICADO: 'Publicado', ERRO: 'Erro', CANCELADO: 'Cancelado', PARA_APP: 'Para postar no app' }[s] || s);
function paraDatetimeLocal(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
async function carregarPublicacoes() {
  const [lista, lim] = await Promise.all([api('/api/publicacoes'), api('/api/publicacoes/limite').catch(() => null)]);
  $('#pub-limite').textContent = lim && lim.total !== null ? `Cota da Meta: ${lim.usado ?? '?'} de ${lim.total} posts por ${lim.janela_horas || 24} h` : '';
  $('#publicacoes').innerHTML = lista.length ? lista.map((p) => `
    <div class="item"><img class="thumb" src="${esc(p.imagem_url || '')}" alt="" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'"/>
      <div class="corpo">
        <div class="titulo">${badge(p.status)} <span class="tag">${p.tipo === 'REELS' ? 'Reels' : p.tipo === 'CAROUSEL' ? `Carrossel · ${imagensPub(p).length} lâminas` : 'Foto'}</span>${p.container_status ? ` <span class="tag" title="status do container na Meta">container ${esc(p.container_status)}</span>` : ''}</div>
        <div class="texto">${esc(corta(p.legenda, 200)) || '(sem legenda)'}</div>
        ${p.tipo === 'CAROUSEL' ? `<div class="laminas">${imagensPub(p).map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener" title="lâmina ${i + 1}"><img src="${esc(u)}" alt="lâmina ${i + 1}" referrerpolicy="no-referrer" loading="lazy"/></a>`).join('')}</div>` : ''}
        <div class="meta">${p.agendar_para ? `<span>${p.status === 'PUBLICADO' ? 'agendado para' : 'sai em'} ${dataHoraBr(p.agendar_para)}</span>` : ''}${p.publicado_em ? `<span>publicado ${dataHoraBr(p.publicado_em)}</span>` : ''}${p.permalink ? `<a href="${esc(p.permalink)}" target="_blank" rel="noopener">ver no Instagram ↗</a>` : ''}${p.erro ? `<span class="neg">${esc(corta(p.erro, 160))}</span>` : ''}
          ${p.tiktok_publish_id ? `<span class="tag">TikTok: ${esc(p.tiktok_status || 'enviado')}${p.tiktok_musica ? ` · ♪ ${esc(corta(p.tiktok_musica, 40))}` : ''}</span>` : (p.tiktok_status === 'ERRO' ? `<span class="neg">TikTok: ${esc(corta(p.tiktok_erro, 120))}</span>` : '')}</div>
        <div class="acoes">
          ${['RASCUNHO', 'AGENDADO', 'ERRO'].includes(p.status) ? `<button class="btn btn-mini" data-pub="${p.id}" data-acao="publicar">publicar agora</button>` : ''}
          ${p.video_url && ['RASCUNHO', 'AGENDADO', 'ERRO'].includes(p.status) ? `<button class="btn btn-mini btn-primario" data-pub="${p.id}" data-acao="para-app">preparar p/ app (áudio em alta)</button>` : ''}
          ${p.status === 'PARA_APP' ? `<a class="btn btn-mini" href="/api/publicacoes/${p.id}/mp4" download="reel-${p.id}.mp4">baixar MP4</a><button class="btn btn-mini" data-pub="${p.id}" data-acao="copiar-legenda">copiar legenda</button><button class="btn btn-mini" data-pub="${p.id}" data-acao="link-celular">link p/ celular</button><button class="btn btn-mini btn-primario" data-pub="${p.id}" data-acao="publicado-app">marcar como publicado no app</button><button class="btn btn-mini btn-ghost" data-pub="${p.id}" data-acao="voltar-rascunho">voltar p/ API</button>` : ''}
          ${p.video_url && /cloudfront\.net|higgsfield/.test(p.video_url) && !p.tiktok_publish_id ? `<button class="btn btn-mini" data-pub="${p.id}" data-acao="tiktok">publicar no TikTok</button>` : ''}
          ${p.tiktok_publish_id && !/COMPLETE/i.test(p.tiktok_status || '') ? `<button class="btn btn-mini btn-ghost" data-pub="${p.id}" data-acao="tiktok-status">status TikTok</button>` : ''}
          ${p.status === 'RASCUNHO' || p.status === 'ERRO' ? `<button class="btn btn-mini btn-ghost" data-pub="${p.id}" data-acao="testar">testar</button>` : ''}
          ${p.status === 'AGENDADO' ? `<button class="btn btn-mini btn-ghost" data-pub="${p.id}" data-acao="cancelar">cancelar</button>` : ''}
          ${p.status !== 'PUBLICADO' && p.status !== 'PUBLICANDO' ? `<button class="btn btn-mini btn-ghost" data-pub="${p.id}" data-acao="editar">editar</button><button class="btn btn-mini btn-perigo" data-pub="${p.id}" data-acao="excluir">excluir</button>` : ''}
        </div>
      </div></div>`).join('') : '<div class="vazio">Nenhuma publicação ainda. Crie a primeira ao lado.</div>';
  carregarCarrosseis().catch(() => {});
}

// Carrossel de custo real: prévia do roteiro (sem custo) -> geração com supervisor -> rascunho na fila
const rotuloCar = (s) => ({ GERANDO: 'Gerando', PRONTO: 'Pronto', REVISAR: 'Revisar', ERRO: 'Erro', CANCELADO: 'Cancelado' }[s] || s);
let carPolling = null;
async function carregarCarrosseis() {
  const r = await api('/api/carrosseis');
  const aviso = !r.mcp ? 'Conecte a conta Higgsfield (MCP) em Configurações para gerar as lâminas.' : (!r.ia ? 'IA indisponível: as lâminas sairão sem supervisor e ficarão para revisar.' : '');
  $('#car-info').textContent = aviso || 'Custo estimado: 16 créditos (2 por lâmina), teto de 40 com as regenerações.';
  $('#car-gerar').disabled = !r.mcp || r.carrosseis.some((c) => c.status === 'GERANDO');
  $('#carrosseis').innerHTML = r.carrosseis.map((c) => {
    const feitas = c.laminas.filter((l) => l.url).length;
    return `<div class="item"><div class="corpo">
      <div class="titulo"><span class="tag car-${c.status.toLowerCase()}">${rotuloCar(c.status)}</span> <b>#${c.id}</b> ${esc(c.tema)}</div>
      <div class="meta"><span>${feitas}/${c.laminas.length} lâminas</span><span>${c.creditos} créditos</span>${c.publicacao_id ? `<span>virou o rascunho #${c.publicacao_id} na fila</span>` : ''}${c.erro ? `<span class="neg">${esc(corta(c.erro, 200))}</span>` : ''}</div>
      <div class="laminas">${c.laminas.map((l) => l.url
        ? `<a href="${esc(l.url)}" target="_blank" rel="noopener" title="lâmina ${l.n}: ${esc(l.textos.join(' / '))}${l.supervisao ? ` · supervisor ${l.supervisao.aprovado ? 'aprovou' : 'REPROVOU'} (nota ${l.supervisao.nota ?? '?'})` : ''}"><img class="${l.reprovada ? 'reprovada' : ''}" src="${esc(l.url)}" alt="lâmina ${l.n}" referrerpolicy="no-referrer" loading="lazy"/></a>`
        : `<span class="lamina-vazia">${l.n}</span>`).join('')}</div>
    </div></div>`;
  }).join('') || '<div class="vazio">Nenhum carrossel gerado ainda.</div>';
  const gerando = r.carrosseis.some((c) => c.status === 'GERANDO');
  if (gerando && !carPolling) carPolling = setInterval(() => { if (!document.hidden) carregarCarrosseis().catch(() => {}); }, 15000);
  if (!gerando && carPolling) { clearInterval(carPolling); carPolling = null; carregarPublicacoes(); }
}
const entradasCarrossel = () => ({ peso_g: $('#car-peso').value, horas: $('#car-horas').value });
$('#car-previa').addEventListener('click', async () => {
  try {
    const e = entradasCarrossel();
    const r = await api(`/api/carrosseis/roteiro?peso_g=${encodeURIComponent(e.peso_g)}&horas=${encodeURIComponent(e.horas)}`);
    const el = $('#car-roteiro'); el.hidden = false;
    el.innerHTML = `<ol>${r.laminas.map((l) => `<li>${l.textos.map((t, i) => (i === 0 ? `<b>${esc(t)}</b>` : esc(t))).join(' · ')}</li>`).join('')}</ol>
      <details><summary>Legenda</summary><pre>${esc(r.legenda)}</pre></details>`;
  } catch (err) { toast(err.message, 'erro'); }
});
$('#form-carrossel').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const e = entradasCarrossel();
  if (!confirm(`Gerar o carrossel da peça de ${e.peso_g} g em ${e.horas} h?\n\n• 8 lâminas na Higgsfield (cerca de 16 créditos; teto de 40 com as regenerações)\n• Supervisor confere cada número\n• Vira rascunho na fila: nada é publicado sem o seu clique`)) return;
  try {
    const c = await api('/api/carrosseis', { metodo: 'POST', body: e });
    toast(`Carrossel #${c.id} em geração. Leva alguns minutos.`, 'ok');
    carregarCarrosseis();
  } catch (err) { toast(err.message, 'erro'); }
});
function imagensPub(p) {
  try { const l = JSON.parse(p.imagens || '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
}
const separarUrls = (t) => String(t || '').split(/[\s,]+/).map((u) => u.trim()).filter(Boolean);
function lerFormPublicacao() {
  const tipo = $('#pub-tipo').value;
  const url = $('#pub-midia-url').value.trim();
  const base = { tipo, legenda: $('#pub-legenda').value, agendar_para: $('#pub-quando').value ? new Date($('#pub-quando').value).toISOString() : null };
  if (tipo === 'CAROUSEL') return { ...base, imagens: separarUrls(url) };
  return { ...base, imagem_url: tipo === 'IMAGE' ? url : null, video_url: tipo === 'REELS' ? url : null };
}
function limparFormPublicacao() {
  $('#pub-midia-url').value = ''; $('#pub-legenda').value = ''; $('#pub-quando').value = '';
  $('#pub-preview').hidden = true; $('#pub-contador').textContent = '0 / 2200';
  delete $('#form-publicacao').dataset.editando;
}
$('#pub-legenda').addEventListener('input', () => { const n = $('#pub-legenda').value.length; const el = $('#pub-contador'); el.textContent = `${n} / 2200`; el.className = n > 2200 ? 'neg' : 'muted'; });
$('#pub-midia-url').addEventListener('input', () => {
  const tipo = $('#pub-tipo').value;
  const url = tipo === 'CAROUSEL' ? (separarUrls($('#pub-midia-url').value)[0] || '') : $('#pub-midia-url').value.trim();
  const ok = (tipo === 'IMAGE' || tipo === 'CAROUSEL') && /^https?:\/\//.test(url);
  $('#pub-preview').hidden = !ok;
  if (ok) $('#pub-preview img').src = url;
});
$('#pub-sugerir').addEventListener('click', async () => {
  const s = await api(`/api/publicacoes/sugerir-legenda?i=${sugestaoLegenda++}`);
  $('#pub-legenda').value = s.legenda; $('#pub-legenda').dispatchEvent(new Event('input'));
  toast(`Legenda ${s.indice + 1}/${s.total}: ${s.tema}`, 'ok');
});
async function salvarPublicacao(status) {
  const dados = { ...lerFormPublicacao(), status };
  const editando = $('#form-publicacao').dataset.editando;
  if (editando) return api(`/api/publicacoes/${editando}`, { metodo: 'PATCH', body: dados });
  return api('/api/publicacoes', { metodo: 'POST', body: dados });
}
$('#form-publicacao').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try {
    if (!$('#pub-quando').value) return toast('Defina data e hora para agendar, ou salve como rascunho', 'erro');
    const p = await salvarPublicacao('AGENDADO');
    toast(`Publicação #${p.id} agendada para ${dataHoraBr(p.agendar_para)}`, 'ok');
    limparFormPublicacao(); carregarPublicacoes(); carregarStatus();
  } catch (e) { toast(e.message, 'erro'); }
});
$$('#form-publicacao [data-pub-acao]').forEach((b) => b.addEventListener('click', async (ev) => {
  const acao = b.dataset.pubAcao;
  if (acao === 'agendar') return; // submit
  ev.preventDefault();
  try {
    if (acao === 'rascunho') {
      const p = await salvarPublicacao('RASCUNHO');
      toast(`Rascunho #${p.id} salvo`, 'ok'); limparFormPublicacao(); return carregarPublicacoes();
    }
    if (acao === 'testar') {
      const p = await salvarPublicacao('RASCUNHO');
      b.disabled = true; b.innerHTML = '<span class="spin"></span>testando na Meta';
      try {
        const r = await api(`/api/publicacoes/${p.id}/testar`, { metodo: 'POST', body: {} });
        toast(`Container criado (${r.container_id}) · status ${r.status_code || 'em processamento'}. Nada foi publicado.`, r.status_code === 'ERROR' ? 'erro' : 'ok');
      } finally { b.disabled = false; b.textContent = 'Testar sem publicar'; }
      $('#form-publicacao').dataset.editando = p.id;
      return carregarPublicacoes();
    }
  } catch (e) { toast(e.message, 'erro'); }
}));
document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-pub]');
  if (!el) return;
  const id = el.dataset.pub; const acao = el.dataset.acao;
  try {
    if (acao === 'publicar') {
      if (!confirm('Publicar agora no Instagram? Esta ação aparece no perfil e não pode ser desfeita pelo painel.')) return;
      el.disabled = true; el.innerHTML = '<span class="spin"></span>publicando';
      const p = await api(`/api/publicacoes/${id}/publicar`, { metodo: 'POST', body: {} });
      toast(`Publicado! ${p.permalink || ''}`, 'ok');
    } else if (acao === 'testar') {
      el.disabled = true; el.innerHTML = '<span class="spin"></span>testando';
      const r = await api(`/api/publicacoes/${id}/testar`, { metodo: 'POST', body: {} });
      toast(`Container ${r.container_id}: ${r.status_code || 'em processamento'}. Nada publicado.`, r.status_code === 'ERROR' ? 'erro' : 'ok');
    } else if (acao === 'tiktok') {
      const p = (await api('/api/publicacoes')).find((x) => String(x.id) === String(id));
      const tk = await api('/api/tiktok');
      if (!tk.disponivel) { toast(tk.motivo || 'Conecte a conta TikTok em Configurações', 'erro'); return; }
      const max = tk.titulo_max || 150;
      const sugestao = String(p.legenda || '').split('\n').filter(Boolean)[0] || '';
      const tags = (String(p.legenda || '').match(/#\S+/g) || []).slice(0, 3).join(' ');
      let titulo = prompt(`Título/legenda do TikTok (até ${max} caracteres, hashtags contam):`, `${sugestao} ${tags}`.trim().slice(0, max));
      if (titulo === null) return;
      titulo = titulo.trim();
      if (!titulo) return toast('Título vazio', 'erro');
      if (titulo.length > max) return toast(`Título com ${titulo.length} caracteres; máximo ${max}`, 'erro');
      const clima = prompt('Clima da música (calmo, tenso ou energico) — ou "nenhuma" para sem música:', 'calmo');
      if (clima === null) return;
      const musica = /nenhuma/i.test(clima) ? 'nenhuma' : 'auto';
      if (!confirm(`Publicar no TikTok (conta ${tk.contas[0] && tk.contas[0].name})?\n\n• Público, comentários/dueto/stitch liberados\n• Conteúdo da própria marca + selo de IA\n• Música: ${musica === 'nenhuma' ? 'sem música' : `automática (${clima})`}\n\nAo publicar você aceita a "Music Usage Confirmation" do TikTok.`)) return;
      el.disabled = true; el.innerHTML = '<span class="spin"></span>publicando no TikTok';
      const r = await api(`/api/publicacoes/${id}/tiktok`, { metodo: 'POST', body: { titulo, musica, clima: musica === 'nenhuma' ? undefined : clima.trim().toLowerCase() } });
      toast(`TikTok: ${r.status}${r.musica ? ` · ♪ ${r.musica}` : ''}`, 'ok');
    } else if (acao === 'para-app') {
      if (!confirm('Preparar este Reel para postar pelo app do Instagram? O Radar entrega o MP4 e a legenda; você escolhe um áudio em alta no app e posta. A publicação pela API fica suspensa.')) return;
      await api(`/api/publicacoes/${id}`, { metodo: 'PATCH', body: { status: 'PARA_APP' } });
      toast('Pronto: baixe o MP4, copie a legenda e poste no app com o áudio em alta. Depois clique em "marcar como publicado no app".', 'ok');
    } else if (acao === 'copiar-legenda') {
      const p = (await api('/api/publicacoes')).find((x) => String(x.id) === String(id));
      try { await navigator.clipboard.writeText(p.legenda || ''); toast('Legenda copiada', 'ok'); }
      catch { prompt('Copie a legenda:', p.legenda || ''); }
      return;
    } else if (acao === 'link-celular') {
      const r = await api('/api/rede');
      const links = (r.ips || []).map((ip) => `http://${ip}:${r.porta}/api/publicacoes/${id}/mp4`);
      prompt('No celular (mesma rede Wi-Fi), abra este endereço para baixar o MP4:', links[0] || 'sem IP de rede detectado');
      return;
    } else if (acao === 'publicado-app') {
      const link = prompt('Cole o link do Reel publicado no Instagram (opcional):', '');
      if (link === null) return;
      await api(`/api/publicacoes/${id}/publicado-no-app`, { metodo: 'POST', body: { permalink: link.trim() } });
      toast('Marcada como publicada pelo app', 'ok');
    } else if (acao === 'voltar-rascunho') {
      await api(`/api/publicacoes/${id}`, { metodo: 'PATCH', body: { status: 'RASCUNHO' } });
    } else if (acao === 'tiktok-status') {
      const r = await api(`/api/publicacoes/${id}/tiktok`);
      toast(`TikTok: ${r.status}`, 'ok');
    } else if (acao === 'cancelar') {
      await api(`/api/publicacoes/${id}`, { metodo: 'PATCH', body: { status: 'CANCELADO' } });
    } else if (acao === 'excluir') {
      if (!confirm('Excluir esta publicação da fila?')) return;
      await api(`/api/publicacoes/${id}`, { metodo: 'DELETE' });
    } else if (acao === 'editar') {
      const p = (await api('/api/publicacoes')).find((x) => String(x.id) === String(id));
      if (!p) return;
      $('#pub-tipo').value = p.tipo; $('#pub-midia-url').value = p.tipo === 'CAROUSEL' ? imagensPub(p).join(' ') : (p.imagem_url || p.video_url || ''); $('#pub-legenda').value = p.legenda || '';
      $('#pub-quando').value = paraDatetimeLocal(p.agendar_para); $('#form-publicacao').dataset.editando = p.id;
      $('#pub-midia-url').dispatchEvent(new Event('input')); $('#pub-legenda').dispatchEvent(new Event('input'));
      toast(`Editando publicação #${p.id}: salve como rascunho ou agende de novo`);
      return;
    }
    carregarPublicacoes(); carregarStatus();
  } catch (e) { toast(e.message, 'erro'); carregarPublicacoes(); }
});

// ---------------------------------------------------------------
// Vídeos (Higgsfield)
// ---------------------------------------------------------------
let roteiroAtual = 0;
let videosTimer = null;
const rotuloVideo = (s) => ({ GERANDO: 'Gerando', PRONTO: 'Pronto', ERRO: 'Erro' }[s] || s);

let videosOrigem = null;
async function carregarVideos() {
  const d = await api('/api/videos');
  videosOrigem = d.origem || null;
  const aviso = $('#video-aviso');
  if (!d.disponivel) {
    aviso.hidden = false;
    aviso.innerHTML = `🟡 ${esc(d.motivo || 'Higgsfield não configurada.')} Vá em <b>Configurações → Conta Higgsfield</b> e clique em "Conectar conta Higgsfield".`;
  } else aviso.hidden = true;
  $('#video-estado').textContent = d.origem === 'mcp' ? 'conta Higgsfield conectada (créditos do plano)' : (d.origem === 'api' ? 'API Cloud (saldo separado)' : '');
  if (d.origem === 'mcp') {
    api('/api/videos/saldo').then((s) => { if (s.creditos !== null) $('#video-estado').textContent = `conta Higgsfield: ${fmt(s.creditos)} créditos · plano ${s.plano || '?'}`; }).catch(() => {});
  }
  const sel = $('#video-modelo');
  const ids = (d.modelos || []).map((m) => (typeof m === 'string' ? m : m.id)).join('|');
  if (sel.dataset.ids !== ids) {
    sel.dataset.ids = ids;
    sel.innerHTML = (d.modelos || []).map((m) => { const id = typeof m === 'string' ? m : m.id; const rot = typeof m === 'string' ? m : m.rotulo; return `<option value="${esc(id)}" ${id === d.modelo_padrao ? 'selected' : ''}>${esc(rot)}</option>`; }).join('');
  }
  $('#videos').innerHTML = d.itens.length ? d.itens.map((v) => `
    <div class="item"><div class="corpo">
      <div class="titulo">${badge(v.status)} <span class="tag">${esc(v.modelo)}</span>${v.tema ? ` <span class="tag">${esc(v.tema)}</span>` : ''}${v.status === 'GERANDO' && v.etapa ? ` <span class="muted"><span class="spin"></span>${v.etapa === 'imagem' ? 'gerando quadro inicial' : 'animando'}</span>` : ''}${v.publicacao_id ? ' <span class="badge neutro">virou Reel</span>' : ''}</div>
      <div class="texto">${esc(corta(v.prompt_video, 160))}</div>
      ${v.imagem_url ? `<div class="pub-preview" style="max-height:150px;margin-top:8px"><img src="${esc(v.imagem_url)}" alt="" referrerpolicy="no-referrer"/></div>` : ''}
      ${v.erro ? `<div class="meta"><span class="neg">${esc(corta(v.erro, 200))}</span></div>` : ''}
      <div class="meta"><span>${dataHoraBr(v.criado_em)}</span>${v.video_url ? `<a href="${esc(v.video_url)}" target="_blank" rel="noopener">abrir MP4 ↗</a>` : ''}</div>
      <div class="acoes">
        ${v.status === 'PRONTO' && !v.publicacao_id ? `<button class="btn btn-mini" data-video="${v.id}" data-acao="reel">usar como Reel</button>` : ''}
        <button class="btn btn-mini btn-perigo" data-video="${v.id}" data-acao="excluir">excluir</button>
      </div>
    </div></div>`).join('') : '<div class="vazio">Nenhum vídeo ainda.</div>';

  carregarFabrica().catch(() => {});
  // enquanto houver geração em andamento, atualiza sozinho
  const gerando = d.itens.some((v) => v.status === 'GERANDO');
  clearInterval(videosTimer); videosTimer = null;
  if (gerando && estado.tela === 'videos') videosTimer = setInterval(() => carregarVideos().catch(() => {}), 15000);
}

// Fábrica de Reels (grafo)
let fabTimer = null;
async function carregarFabrica() {
  const d = await api('/api/fabrica').catch(() => null);
  if (!d) return;
  const selDor = $('#fab-dor');
  if (selDor.options.length <= 1) selDor.innerHTML = '<option value="">Próxima dor sem Reel</option>' + d.dores.map((x) => `<option value="${esc(x.chave)}">${x.ordem}. ${esc(x.titulo)}${x.reels.length ? ' ✔' : ''}</option>`).join('');
  const selMod = $('#fab-modelo');
  if (!selMod.options.length) selMod.innerHTML = [['veo3_1_lite', 'Veo 3.1 Lite · 8 s (~10 cr.)'], ['kling3_0_turbo', 'Kling Turbo · 5 s (~12 cr.)'], ['kling3_0_10s', 'Kling Pro · 10 s com som (~27 cr.)'], ['wan3_0', 'Wan 3.0 · 12 s com áudio (~44 cr.)']].map(([v, r]) => `<option value="${v}">${r}</option>`).join('');
  $('#fab-gerar').disabled = !(d.ia && d.mcp) || d.ativas.length > 0;
  $('#fab-gerar').textContent = d.ativas.length ? 'Gerando…' : (d.proxima ? `Gerar próximo Reel (${d.proxima.ordem}. ${d.proxima.titulo})` : 'Gerar Reel');
  $('#fab-execucoes').innerHTML = d.execucoes.length ? d.execucoes.map((e) => {
    const nos = (e.estado && e.estado.nos) || [];
    const res = e.estado && e.estado.resultado;
    return `<div class="item compacto"><div class="corpo">
      <div class="titulo">${badge(e.status === 'CONCLUIDO' ? 'OK' : e.status === 'EXECUTANDO' ? 'EXECUTANDO' : 'ERRO')} #${e.id} ${res && res.tema ? esc(res.tema) : (e.entrada && e.entrada.dor_chave ? esc(e.entrada.dor_chave) : 'próxima dor')} <span class="muted">${dataHoraBr(e.criado_em)}</span></div>
      <div class="meta">${nos.map((n) => `<span class="tag" title="${esc(n.verificacao ? (n.verificacao.problemas || []).join('; ') : '')}">${n.status === 'OK' ? '✔' : n.status === 'EXECUTANDO' ? '⏳' : n.status === 'PENDENTE' ? '·' : '✖'} ${esc(n.titulo)}${n.rodadas > 1 ? ` (${n.rodadas}x)` : ''}${n.verificacao && typeof n.verificacao.nota === 'number' ? ` ${n.verificacao.nota}/10` : ''}</span>`).join(' ')}</div>
      ${e.erro ? `<div class="meta"><span class="neg">${esc(corta(e.erro, 200))}</span></div>` : ''}
      ${res ? `<div class="meta">${res.permalink ? `<a href="${esc(res.permalink)}" target="_blank" rel="noopener">Instagram ↗</a>` : ''}${res.tiktok ? `<span>TikTok: ${esc(res.tiktok.ok ? res.tiktok.status : res.tiktok.erro)}</span>` : ''}<span>${esc(res.relatorio || '')}</span></div>` : ''}
      ${e.status === 'EXECUTANDO' ? `<div class="acoes"><button class="btn btn-mini btn-ghost" data-fab-cancelar="${e.id}">cancelar</button></div>` : ''}
    </div></div>`;
  }).join('') : '<div class="vazio">Nenhuma execução ainda.</div>';
  clearInterval(fabTimer); fabTimer = null;
  if (d.ativas.length && estado.tela === 'videos') fabTimer = setInterval(() => carregarFabrica().catch(() => {}), 15000);
}
$('#fab-gerar').addEventListener('click', async () => {
  const dor = $('#fab-dor').value; const modelo = $('#fab-modelo').value; const publicar = $('#fab-publicar').checked;
  if (!confirm(`Rodar a Fábrica de Reels agora?\n\n• Dor: ${dor || 'próxima sem Reel'}\n• Modelo: ${modelo}\n• ${publicar ? 'PUBLICA nos dois canais ao final' : 'só prepara o rascunho'}\n\nConsome créditos da Higgsfield (quadro + vídeo, até 3 quadros se o supervisor reprovar) e chamadas de IA.`)) return;
  await tentar(() => api('/api/fabrica/reel', { metodo: 'POST', body: { dor_chave: dor || null, modelo, publicar } }), 'Fábrica iniciada — acompanhe abaixo');
  carregarFabrica();
});
document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-fab-cancelar]');
  if (!el) return;
  await api(`/api/fabrica/execucoes/${el.dataset.fabCancelar}/cancelar`, { metodo: 'POST' }); carregarFabrica();
});

$('#video-roteiro').addEventListener('click', async () => {
  const r = await api(`/api/videos/roteiro?i=${roteiroAtual++}`);
  $('#video-prompt-imagem').value = r.imagem;
  $('#video-prompt').value = r.video;
  $('#video-imagem-url').value = '';
  toast(`Roteiro ${r.indice + 1}/${r.total}: ${r.tema}`, 'ok');
});

$('#form-video').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const btn = ev.submitter || $('#form-video button[type=submit]');
  const corpo = {
    prompt_imagem: $('#video-prompt-imagem').value.trim(),
    imagem_url: $('#video-imagem-url').value.trim(),
    prompt_video: $('#video-prompt').value.trim(),
    modelo: $('#video-modelo').value,
  };
  if (!corpo.prompt_video) return toast('Descreva a animação', 'erro');
  if (!corpo.imagem_url && !corpo.prompt_imagem) return toast('Descreva o quadro inicial ou informe a URL de uma imagem', 'erro');
  try {
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span>conferindo custo'; }
    let pergunta = 'Gerar este vídeo na Higgsfield? A geração consome créditos da sua conta.';
    if (videosOrigem === 'mcp') {
      try {
        const c = await api('/api/videos/custo', { metodo: 'POST', body: { modelo: corpo.modelo, imagem_url: corpo.imagem_url } });
        pergunta = `Custo estimado: ${c.total} crédito(s) (${c.imagem || 0} imagem + ${c.video || 0} vídeo, modelo ${c.modelo}). Gerar agora?`;
        $('#video-custo-info').textContent = `Último preflight: ${c.total} crédito(s) · ${c.modelo}`;
      } catch (e) { pergunta = `Não consegui estimar o custo (${e.message}). Gerar mesmo assim?`; }
    }
    if (btn) { btn.disabled = false; btn.textContent = 'Gerar vídeo'; }
    if (!confirm(pergunta)) return;
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span>enviando'; }
    const v = await api('/api/videos', { metodo: 'POST', body: corpo });
    toast(`Vídeo #${v.id} em geração. Leva alguns minutos.`, 'ok');
    carregarVideos(); carregarStatus();
  } catch (e) { toast(e.message, 'erro'); }
  finally { if (btn) { btn.disabled = false; btn.textContent = 'Gerar vídeo'; } }
});

document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-video]');
  if (!el) return;
  const id = el.dataset.video;
  try {
    if (el.dataset.acao === 'excluir') {
      if (!confirm('Excluir este vídeo da biblioteca? O arquivo na Higgsfield não é apagado.')) return;
      await api(`/api/videos/${id}`, { metodo: 'DELETE' });
    } else if (el.dataset.acao === 'reel') {
      const legenda = prompt('Legenda do Reel (deixe vazio para preencher depois no painel):', '');
      if (legenda === null) return;
      const agora = legenda.trim() && confirm('Publicar AGORA no Instagram (API) e no TikTok (trilha em alta automática)?\n\nCancelar = só salva como rascunho para revisar em Publicações.');
      let clima = 'calmo';
      if (agora) { const c = prompt('Clima da trilha do TikTok (calmo, tenso ou energico):', 'calmo'); if (c === null) return; clima = c.trim().toLowerCase() || 'calmo'; }
      el.disabled = true; el.innerHTML = '<span class="spin"></span>publicando';
      const r = await api(`/api/videos/${id}/reel`, { metodo: 'POST', body: { legenda, publicar_agora: Boolean(agora), clima } });
      if (agora) {
        const ig = r.instagram && r.instagram.ok ? `Instagram ✔ ${r.instagram.permalink || ''}` : `Instagram ✖ ${r.instagram ? r.instagram.erro : ''}`;
        const tk = r.tiktok && r.tiktok.ok ? `TikTok ✔ ${r.tiktok.status}${r.tiktok.musica ? ` · ♪ ${r.tiktok.musica}` : ''}` : `TikTok ✖ ${r.tiktok ? r.tiktok.erro : ''}`;
        toast(`${ig} · ${tk}`, r.instagram && r.instagram.ok && r.tiktok && r.tiktok.ok ? 'ok' : 'erro');
      } else toast(`Reel #${(r.publicacao || r).id} salvo como rascunho em Publicações.`, 'ok');
      navegar('publicacoes'); return;
    }
    carregarVideos(); carregarStatus();
  } catch (e) { toast(e.message, 'erro'); }
});

// ---------------------------------------------------------------
// Agente de prospecção
// ---------------------------------------------------------------
let agenteTimer = null;
const rotuloModo = (m) => ({ desligado: 'Desligado', copiloto: 'Copiloto', autonomo: 'Autônomo' }[m] || m);
// ---------------------------------------------------------------
// Funil de vendas do Direct + teste A/B de abertura
// ---------------------------------------------------------------
async function carregarFunil() {
  const sel = document.getElementById('funil-dias');
  if (sel && !sel.dataset.ligado) { sel.dataset.ligado = '1'; sel.addEventListener('change', carregarFunil); }
  const d = await api(`/api/funil?dias=${sel ? sel.value : 30}`);
  const topo = Math.max(1, d.funil.etapas[0].n);
  document.getElementById('funil-etapas').innerHTML = d.funil.etapas.map((e) => `
    <div class="funil-linha"><div class="funil-nome">${esc(e.nome)}</div>
      <div class="funil-barra"><span style="width:${Math.max(2, Math.round((e.n / topo) * 100))}%"></span></div>
      <div class="funil-num"><b>${e.n}</b>${e.taxa === null ? '' : ` <span class="muted">${e.taxa}% da etapa anterior</span>`}</div></div>`).join('');
  const ca = d.funil.cadastros_app;
  document.getElementById('funil-nota').textContent = `${d.funil.followups} follow-up(s) no período. ` + (ca ? `Cadastros reais no app no período: ${ca.total} (${ca.por_dia.slice(0, 6).map((x) => `${x.dia.slice(8)}/${x.dia.slice(5, 7)}: ${x.cadastros}`).join(' · ')}), atualizado em ${new Date(ca.atualizado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}. Não dá para saber quais vieram do Direct; trial e cliente de um lead específico continuam marcados à mão.` : 'Trial e cliente são marcados à mão no lead: o Radar ainda não enxerga os cadastros do sistema.');
  const ab = d.ab;
  document.getElementById('funil-ab').innerHTML = `<p><b>${esc(ab.leitura)}</b></p>
    <table class="tabela"><thead><tr><th>Variante</th><th>Enviadas</th><th>Responderam</th><th>Taxa</th><th>Tamanho médio</th></tr></thead><tbody>
    ${ab.variantes.map((v) => `<tr><td>${esc(v.variante === 'A' ? 'A · dor primeiro (controle)' : v.variante === 'B' ? 'B · pergunta primeiro' : v.variante === 'C' ? 'C · rotina dos pedidos' : v.variante === 'T' ? 'T · template sem IA' : v.variante)}</td><td>${v.enviadas}</td><td>${v.responderam || 0}</td><td><b>${v.taxa}%</b></td><td>${v.tamanho_medio || '-'} car.</td></tr>`).join('')}
    </tbody></table><p class="muted">Na fila: ${ab.na_fila.map((f) => `${esc(f.variante)} ${f.n}`).join(' · ') || 'nada'}. Cada lead fica sempre na mesma variante (id par = A, ímpar = B).</p>`;
  document.getElementById('funil-conversa').innerHTML = d.funil.em_conversa.map((l) => `
    <div class="item compacto"><div class="corpo"><div class="titulo">@${esc(l.username)} ${badge(l.status)} ${l.recebeu_link ? '<span class="tag">recebeu o link</span>' : '<span class="tag">sem link ainda</span>'}</div>
      <div class="texto">${esc(l.ultima_resposta || '')}</div></div><a class="btn btn-mini" href="https://www.instagram.com/${esc(l.username)}/" target="_blank" rel="noopener">perfil ↗</a></div>`).join('') || '<div class="vazio">Nenhum lead em conversa ainda.</div>';
}

// ---------------------------------------------------------------
// Sala de reunião dos robôs (17/10/2026): conversa, ata do REI, propostas para o Isaac aprovar e metas em acompanhamento
// ---------------------------------------------------------------
const reu = { atual: null, timer: 0 };
const ROTULO_REU = { ANDAMENTO: 'acontecendo', CONCLUIDA: 'concluída', ERRO: 'com erro' };
const ROTULO_PROP = { PROPOSTA: 'esperando você', APROVADA: 'aprovada', APLICADA: 'aprovada e aplicada', RECUSADA: 'recusada', REPROVADA: 'barrada pelo supervisor', ARQUIVADA: 'passou, o REI não escolheu', CONCLUIDA: 'tarefa feita', ERRO: 'erro ao aplicar' };
const corReu = (c) => (/^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : '#94a3b8');

async function carregarReuniao(id = null) {
  clearTimeout(reu.timer);
  const sel = $('#reu-lista');
  if (!sel.dataset.ligado) {
    sel.dataset.ligado = '1';
    sel.addEventListener('change', () => { reu.atual = Number(sel.value) || null; carregarReuniao(reu.atual); });
    $('#reu-convocar').addEventListener('click', convocarReuniao);
    $('#reu-propostas').addEventListener('click', decidirProposta);
  }
  const lista = await api('/api/reunioes');
  const pendentes = lista.reunioes.reduce((s, r) => s + ((r.propostas.find((p) => p.status === 'PROPOSTA') || {}).n || 0), 0);
  const bd = $('#badge-reuniao'); bd.hidden = !pendentes; bd.textContent = pendentes;
  sel.innerHTML = lista.reunioes.map((r) => `<option value="${r.id}">#${r.id} · ${dataHoraBr(r.criado_em)} · ${esc(ROTULO_REU[r.status] || r.status)}</option>`).join('') || '<option value="">nenhuma reunião ainda</option>';
  const andamento = lista.andamento;
  // tema da parte 2 (modelo de negócio): vazio = o próximo do rodízio
  const selTema = $('#reu-tema');
  const temaEscolhido = selTema.value;
  selTema.innerHTML = `<option value="">Tema: ${esc(lista.proximo_tema || 'rodízio')} (rodízio)</option>` + (lista.temas || []).map((t) => `<option value="${esc(t.chave)}">Tema: ${esc(t.nome)}</option>`).join('');
  selTema.value = temaEscolhido;
  $('#reu-convocar').disabled = Boolean(andamento);
  const alvo = id || reu.atual || (andamento && andamento.reuniao_id) || (lista.reunioes[0] && lista.reunioes[0].id);
  if (alvo) { reu.atual = alvo; sel.value = String(alvo); desenharReuniao(await api(`/api/reunioes/${alvo}`)); }
  else desenharReuniao(null);
  const box = $('#reu-andamento');
  box.hidden = !andamento;
  if (andamento) box.innerHTML = `<b>Reunião #${andamento.reuniao_id} acontecendo</b> · ${esc(andamento.etapa)} · <span class="muted">${esc(String(andamento.falando || '').toUpperCase())}: ${esc(corta(andamento.fala, 160))}</span>`;
  $('#reu-metas').innerHTML = lista.metas.map((m) => `
    <div class="item compacto"><div class="corpo"><div class="titulo">#${m.id} ${esc(m.titulo)}</div>
      <div class="texto">${esc(m.indicador_nome)}: começou em <b>${m.valor_inicial ?? '–'}</b>, agora <b>${m.valor_agora ?? '–'}</b>, meta <b>${m.alvo}</b> · ${esc(m.situacao)}</div></div></div>`).join('') || '<div class="vazio">Nenhuma meta aprovada ainda.</div>';
  $('#reu-tarefas').innerHTML = lista.tarefas.map((t) => `
    <div class="item compacto"><div class="corpo"><div class="titulo">#${t.id} ${esc(t.titulo)} <span class="tag">${esc(ROTULO_PROP[t.status] || t.status)}</span></div>
      <div class="texto">${esc(t.tarefa)}</div></div></div>`).join('') || '<div class="vazio">Nenhuma tarefa aprovada. As tarefas aprovadas também ficam em relatorios/tarefas-da-reuniao.md.</div>';
  // enquanto os robôs conversam, a tela acompanha
  if (andamento && estado.tela === 'reuniao') reu.timer = setTimeout(() => carregarReuniao(reu.atual), 4000);
}

const SECAO_REU = { operacao: 'Parte 1 · operação do funil', abertura: 'Parte 2 · modelo de negócio', ideias: 'Rodada 1 · cada um traz uma alternativa', debate: 'Rodada 2 · debate: cada um responde à ideia de outro', resposta: 'Rodada 3 · os autores respondem às críticas' };
const POSICAO_REU = { apoio: 'apoia', contra: 'contra', melhoro: 'melhora' };

function desenharReuniao(r) {
  const rel = $('#reu-relatorio');
  if (!r) {
    $('#reu-info').textContent = ''; rel.hidden = true;
    $('#reu-propostas').innerHTML = '<div class="vazio">Nenhuma reunião ainda. Convoque a primeira: os robôs leem os números da semana, debatem o modelo de negócio e trazem decisões para você.</div>';
    $('#reu-conversa').innerHTML = ''; $('#reu-ata').textContent = ''; $('#reu-modelo').innerHTML = '';
    return;
  }
  $('#reu-info').textContent = `Reunião #${r.id} · ${dataHoraBr(r.criado_em)} · ${r.origem}${r.custo_usd != null ? ` · US$ ${Number(r.custo_usd).toFixed(3)}` : ''}`;
  rel.hidden = r.status === 'ANDAMENTO'; rel.href = `/api/reunioes/${r.id}/relatorio`;
  // a conversa ganha um título a cada parte/rodada
  let secao = '';
  $('#reu-conversa').innerHTML = (r.falas || []).map((f) => {
    const s = f.parte === 'modelo' ? f.rodada : 'operacao';
    const titulo = s !== secao ? `<div class="reu-secao">${esc(SECAO_REU[s] || s)}${s === 'abertura' && r.tema ? `: ${esc(r.tema)}` : ''}</div>` : '';
    secao = s;
    const quem = f.rodada === 'debate' && f.responde_a
      ? `<b>${esc(f.nome)}</b> → <b class="reu-alvo">${esc(f.responde_a)}</b> <span class="tag reu-pos-${esc(f.posicao)}">${esc(POSICAO_REU[f.posicao] || f.posicao)} · ideia ${esc(f.ideia_n)}</span>`
      : `<b>${esc(f.nome)}</b> <span class="muted">${esc(f.cargo || '')}</span>`;
    const ideia = f.rodada === 'ideias' && f.ideia ? `<div class="reu-ideia">💡 Ideia ${esc(f.ideia_n)}: <b>${esc(f.ideia.titulo)}</b><br><span class="muted">${esc(f.ideia.hipotese)}</span></div>`
      : f.rodada === 'resposta' && f.ideia ? `<div class="reu-ideia">✏️ Ideia ${esc(f.ideia_n)} ajustada: <b>${esc(f.ideia.titulo)}</b></div>`
        : f.proposta ? `<div class="reu-ideia">💡 ${esc(f.proposta.titulo)}</div>` : '';
    return `${titulo}
    <div class="reu-fala${f.erro ? ' erro' : ''}" style="--cor:${corReu(f.cor)}">
      <div class="reu-quem">${quem}</div>
      <p>${esc(f.texto)}</p>${ideia}
      ${f.numeros_fora_da_pauta ? `<span class="tag">número fora da pauta: ${esc(f.numeros_fora_da_pauta.join(', '))}</span>` : ''}
    </div>`;
  }).join('') || (r.status === 'ANDAMENTO' ? '<div class="vazio">Os robôs estão lendo a pauta…</div>' : '<div class="vazio">Sem falas.</div>');
  $('#reu-ata').textContent = r.status === 'ERRO' ? `A reunião não terminou: ${r.erro || 'erro'}` : (r.ata || (r.status === 'ANDAMENTO' ? 'O REI fecha a ata no fim da conversa.' : ''));
  const m = r.modelo;
  const listaReu = (titulo, itens) => (itens && itens.length ? `<div class="reu-bloco"><b>${titulo}</b><ul>${itens.join('')}</ul></div>` : '');
  $('#reu-modelo').innerHTML = !m ? `<p class="muted">${r.status === 'ANDAMENTO' ? 'O debate começa depois da parte 1.' : 'Esta reunião não teve a parte 2 (veio antes de 19/10 ou estava desligada).'}</p>`
    : m.erro ? `<p><b>${esc(m.tema)}</b>: o debate não terminou (${esc(m.erro)}).</p>`
      : !m.resumo ? `<p class="muted"><b>${esc(m.tema)}</b>: os robôs estão debatendo…</p>`
        : `<p class="reu-tema"><b>${esc(m.tema)}</b> · <span class="muted">${esc(m.pergunta)}</span></p><p class="reu-ata">${esc(m.resumo)}</p>`
          + listaReu('Consensos', (m.consensos || []).map((c) => `<li>${esc(c)}</li>`))
          + listaReu('Divergências', (m.divergencias || []).map((d) => `<li><b>${esc(d.ponto)}</b>: a favor, ${esc(d.a_favor)}; contra, ${esc(d.contra)}</li>`))
          + listaReu('Descartadas', (m.descartadas || []).map((d) => `<li><b>${esc(d.ideia)}</b>: ${esc(d.motivo)}</li>`))
          + listaReu('Dados que faltam', (m.dados_que_faltam || []).map((d) => `<li>${esc(d)}</li>`));
  const props = r.propostas || [];
  const cartao = (p) => {
    const mudanca = p.tipo === 'config'
      ? `<div class="reu-linha">⚙️ <b>Ao aprovar, muda sozinho:</b> <code>${esc(p.chave)}</code> ${esc(p.config_atual ?? '–')} → <b>${esc(p.valor)}</b></div>`
      : `<div class="reu-linha">📝 <b>Vira tarefa para o Claude Code:</b> ${esc(p.tarefa)}</div>`;
    const botoes = p.status === 'PROPOSTA'
      ? `<div class="acoes"><button class="btn btn-primario btn-mini" data-decidir="aprovar" data-id="${p.id}">${p.tipo === 'config' ? 'Aprovar e aplicar' : 'Aprovar'}</button><button class="btn btn-mini" data-decidir="recusar" data-id="${p.id}">Recusar</button></div>` : '';
    return `<div class="item reu-prop ${p.status === 'PROPOSTA' ? 'pendente' : ''}"><div class="corpo">
      <div class="titulo">#${p.id} ${esc(p.titulo)} <span class="tag">${p.parte === 'modelo' ? '🧭 modelo de negócio · ideia de' : 'funil · de'} ${esc(p.proponente)}</span> <span class="tag reu-st-${esc(p.status)}">${esc(ROTULO_PROP[p.status] || p.status)}</span></div>
      ${p.hipotese ? `<div class="reu-linha">💡 <b>Hipótese:</b> ${esc(p.hipotese)}</div>` : ''}
      <div class="reu-linha"><b>Por quê:</b> ${esc(p.porque)}</div>
      ${p.executa ? `<div class="reu-linha">👷 <b>Quem executa:</b> ${esc(p.executa)}</div>` : ''}
      <div class="reu-linha">🎯 <b>Meta:</b> ${esc(p.indicador_nome)} de <b>${p.valor_atual ?? '–'}</b> para <b>${p.alvo}</b> em ${p.prazo_dias} dias</div>
      ${mudanca}
      <div class="reu-linha muted">⚠️ Risco: ${esc(p.risco || '–')} · Supervisor: ${esc(p.supervisao || '–')}</div>
      ${p.resultado ? `<div class="reu-linha">Resultado: ${esc(p.resultado)}</div>` : ''}
      ${botoes}</div></div>`;
  };
  // as que o supervisor barrou ou o REI não escolheu ficam recolhidas: o que importa é o que espera decisão
  const fora = props.filter((p) => ['REPROVADA', 'ARQUIVADA'].includes(p.status));
  const principais = props.filter((p) => !fora.includes(p));
  $('#reu-propostas').innerHTML = (principais.map(cartao).join('') || `<div class="vazio">${r.status === 'ANDAMENTO' ? 'As propostas aparecem quando o REI fechar a ata.' : 'Nenhuma proposta passou pelo supervisor nesta reunião.'}</div>`)
    + (fora.length ? `<details class="reu-outras"><summary>Outras ideias da reunião (${fora.length}): barradas pelo supervisor ou não escolhidas pelo REI</summary><div class="lista">${fora.map(cartao).join('')}</div></details>` : '');
}

async function convocarReuniao() {
  const b = $('#reu-convocar'); b.disabled = true;
  try {
    const r = await api('/api/reunioes/convocar', { metodo: 'POST', body: { tema: $('#reu-tema').value || null } });
    reu.atual = r.id; toast(`Reunião #${r.id} convocada: os robôs estão conversando${r.tema ? ` (modelo de negócio: ${r.tema})` : ''}`, 'ok');
  }
  catch (e) { toast(e.message, 'erro'); }
  await carregarReuniao(reu.atual);
}

// Dois toques para decidir: o primeiro arma o botão por 4 s (aprovar configuração muda o agente na hora)
async function decidirProposta(ev) {
  const b = ev.target.closest('[data-decidir]');
  if (!b) return;
  if (!b.dataset.armado) {
    b.dataset.armado = '1'; b.dataset.texto = b.textContent; b.textContent = 'Confirmar?';
    setTimeout(() => { if (b.isConnected) { delete b.dataset.armado; b.textContent = b.dataset.texto; } }, 4000);
    return;
  }
  b.disabled = true;
  try {
    const p = await api(`/api/reunioes/propostas/${b.dataset.id}/decidir`, { metodo: 'POST', body: { decisao: b.dataset.decidir } });
    toast(p.status === 'APLICADA' ? `Aprovada e aplicada: ${p.chave} = ${p.valor}` : p.status === 'APROVADA' ? 'Aprovada: virou tarefa para o Claude Code' : p.status === 'RECUSADA' ? 'Proposta recusada' : `Proposta #${p.id}: ${p.resultado || p.status}`, p.status === 'ERRO' ? 'erro' : 'ok');
  } catch (e) { toast(e.message, 'erro'); }
  await carregarReuniao(reu.atual);
}

async function carregarAgente() {
  const [d, envios] = await Promise.all([api('/api/agente'), api('/api/envios?limite=80')]);
  const c = d.config;
  const aviso = $('#agente-aviso');
  const avisos = [];
  if (!d.navegador.chrome) avisos.push('Chrome não encontrado nesta máquina (defina CHROME_EXE no .env).');
  if (d.navegador.conectado && !d.conta_logada) avisos.push('O Chrome do agente está aberto mas sem login no Instagram: entre na conta na janela e clique em "Abrir Chrome do agente" de novo.');
  if (!d.ia) avisos.push('Sem ANTHROPIC_API_KEY: as abordagens e réplicas saem de templates (bons, mas genéricos). Com a chave, a IA escreve sob medida para cada perfil.');
  if (c.modo === 'autonomo') avisos.push(`Modo autônomo ligado: o agente envia sozinho até ${c.max_dia} DMs/dia entre ${c.janela.replace('-', ' e ')}${Number(c.responder_auto) === 1 ? ' e responde leads sem revisão' : ''}.`);
  aviso.hidden = !avisos.length;
  aviso.innerHTML = avisos.map((a) => `<div>${esc(a)}</div>`).join('');
  $('#agente-kpis').innerHTML = [
    ['Modo', rotuloModo(c.modo), d.ocupado ? `ocupado: ${d.ocupado}` : (d.dentro_da_janela ? 'dentro da janela' : `fora da janela ${c.janela}`)],
    ['Chrome', d.navegador.conectado ? 'conectado' : 'fechado', d.conta_logada ? `@${d.conta_logada}` : 'sem login'],
    ['Enviadas hoje', `${d.enviados_hoje}/${d.teto_frio_hoje ?? c.max_dia}`, d.ultimo_envio ? `última há ${relativo(d.ultimo_envio)}` : 'nenhuma ainda'],
    ['Fila', `${d.fila.PENDENTE} p/ aprovar`, `${d.fila.APROVADO} aprovadas aguardando envio`],
    ['Ciclos', d.ultimo_prospectar ? `prospectou há ${relativo(d.ultimo_prospectar)}` : 'nunca prospectou', d.ultimo_monitorar ? `leu respostas há ${relativo(d.ultimo_monitorar)}` : 'nunca leu respostas'],
    ['Seguindo leads', `${d.seguidos_hoje ?? 0}/${c.seguir_max_dia ?? 10} hoje`, `${d.a_seguir ?? 0} contatados ainda não seguidos`],
    ['Aquecimento', `${d.curtidas_hoje ?? 0}/${c.curtir_max_dia ?? 30} curtidas · ${d.comentarios_hoje ?? 0}/${c.comentar_max_dia ?? 8} comentários`, Number(c.engajar) === 1 ? (d.ultimo_engajamento ? `último: @${d.ultimo_engajamento.username} há ${relativo(d.ultimo_engajamento.criado_em)}` : 'ligado, aguardando o primeiro') : 'desligado'],
  ].map(([r, v, s]) => `<div class="kpi"><div class="rotulo">${esc(r)}</div><div class="valor" style="font-size:20px">${esc(v)}</div><div class="delta">${esc(s)}</div></div>`).join('');
  const b = $('#badge-agente'); b.hidden = !d.fila.PENDENTE; b.textContent = d.fila.PENDENTE;

  // formulário (só preenche se o usuário não estiver editando)
  if (document.activeElement && $('#form-agente').contains(document.activeElement)) { /* mantém */ } else {
    $('#ag-modo').value = c.modo; $('#ag-max-dia').value = c.max_dia; $('#ag-intervalo').value = c.intervalo_min; $('#ag-janela').value = c.janela;
    $('#ag-prospectar').value = c.prospectar_cada_min; $('#ag-monitorar').value = c.monitorar_cada_min; $('#ag-max-fila').value = c.max_fila;
    $('#ag-conta').value = c.conta || ''; $('#ag-dias').value = c.dias_post;
    $('#ag-responder-auto').checked = Number(c.responder_auto) === 1; $('#ag-visivel').checked = Number(c.visivel) !== 0;
  }

  $('#agente-fila-info').textContent = envios.length ? `${envios.length} registro(s)` : '';
  $('#fila-aprovar-todos').disabled = !d.fila.PENDENTE;
  $('#fila-enviar-todos').disabled = !d.fila.APROVADO || (d.lote && d.lote.ativo);
  $('#agente-piloto').textContent = c.modo === 'autonomo' ? 'Desligar piloto (voltar ao copiloto)' : 'Ligar piloto automático';
  $('#agente-piloto').classList.toggle('btn-perigo', c.modo === 'autonomo');
  const lote = $('#agente-lote');
  if (d.lote) { lote.hidden = false; lote.textContent = `Lote "enviar todos": ${d.lote.enviados} enviado(s), ${d.lote.erros} erro(s)${d.lote.ativo ? ' — em andamento (pausa de 30–75 s entre envios)' : ` — concluído${d.lote.parado ? `: ${d.lote.parado}` : ''}`}`; }
  else lote.hidden = true;
  if (d.lote && d.lote.ativo && !agenteTimer) setTimeout(() => carregarAgente().catch(() => {}), 15000);
  $('#envios').innerHTML = envios.length ? envios.map((e) => {
    const editavel = ['PENDENTE', 'APROVADO', 'ERRO', 'CANCELADO'].includes(e.status);
    return `<div class="item ${e.status === 'PENDENTE' ? 'pendente' : ''}" data-envio-item="${e.id}"><div class="corpo">
      <div class="titulo">${badge(e.status)} ${e.tipo === 'resposta' ? '<span class="badge resposta">resposta</span>' : (e.tipo === 'followup' ? '<span class="badge ia">follow-up · Reel</span>' : (e.tipo === 'retomada' ? '<span class="badge resposta">retomada · qui/sáb manhã</span>' : (e.tipo === 'trial' ? '<span class="badge resposta">acompanhamento do teste</span>' : '')))}
        <a href="${linkIg(e.username)}" target="_blank" rel="noopener">@${esc(e.username)}</a>
        ${e.lead_nome ? `<span class="muted">${esc(corta(e.lead_nome, 40))}</span>` : ''}
        ${e.classificacao ? badge(e.classificacao) : ''} ${e.seguidores !== null && e.seguidores !== undefined ? `<span class="muted">${fmt(e.seguidores)} seg.</span>` : ''}
        <span class="badge ${e.gerado_por === 'ia' ? 'ia' : 'neutro'}">${esc(e.gerado_por)}</span></div>
      ${e.motivo ? `<div class="meta"><span>${esc(corta(e.motivo, 180))}</span></div>` : ''}
      ${editavel ? `<textarea class="input envio-texto" data-envio-texto="${e.id}">${esc(e.texto)}</textarea>` : `<div class="texto">${esc(e.texto)}</div>`}
      ${e.erro ? `<div class="meta"><span class="neg">${esc(corta(e.erro, 200))}</span></div>` : ''}
      <div class="meta"><span>${dataHoraBr(e.criado_em)}</span>${e.enviado_em ? `<span>enviada ${dataHoraBr(e.enviado_em)}</span>` : ''}${e.thread ? `<a href="${esc(e.thread)}" target="_blank" rel="noopener">abrir conversa ↗</a>` : ''}${e.tentativas ? `<span>${e.tentativas} tentativa(s)</span>` : ''}</div>
      <div class="acoes">
        ${e.status === 'PENDENTE' ? `<button class="btn btn-mini btn-primario" data-envio="${e.id}" data-acao="aprovar">Aprovar</button>` : ''}
        ${['PENDENTE', 'APROVADO', 'ERRO'].includes(e.status) ? `<button class="btn btn-mini" data-envio="${e.id}" data-acao="enviar">Enviar agora</button>` : ''}
        ${editavel && e.status !== 'CANCELADO' ? `<button class="btn btn-mini" data-envio="${e.id}" data-acao="salvar">Salvar texto</button>` : ''}
        ${e.status === 'APROVADO' ? `<button class="btn btn-mini" data-envio="${e.id}" data-acao="pendente">Voltar p/ revisão</button>` : ''}
        ${['PENDENTE', 'APROVADO', 'ERRO'].includes(e.status) ? `<button class="btn btn-mini btn-perigo" data-envio="${e.id}" data-acao="cancelar">Cancelar</button>` : ''}
        ${e.status === 'CANCELADO' ? `<button class="btn btn-mini" data-envio="${e.id}" data-acao="pendente">Reativar</button>` : ''}
        ${['CANCELADO', 'ERRO'].includes(e.status) ? `<button class="btn btn-mini btn-perigo" data-envio="${e.id}" data-acao="excluir">Excluir</button>` : ''}
      </div>
    </div></div>`;
  }).join('') : '<div class="vazio">Fila vazia. Clique em "Prospectar agora" ou aguarde o ciclo automático.</div>';

  $('#agente-log').innerHTML = (d.log || []).length ? d.log.map((l) => `<div class="log-linha ${esc(l.nivel)}"><span class="hora">${dataHoraBr(l.criado_em)}</span><span class="tag">${esc(l.ciclo || '')}</span><span>${esc(l.texto)}</span></div>`).join('') : '<div class="vazio">Sem atividade ainda.</div>';

  clearInterval(agenteTimer); agenteTimer = null;
  if (estado.tela === 'agente') agenteTimer = setInterval(() => { if (estado.tela === 'agente') carregarAgente().catch(() => {}); else clearInterval(agenteTimer); }, 30000);
}

$('#form-agente').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const corpo = {
    modo: $('#ag-modo').value, max_dia: $('#ag-max-dia').value, intervalo_min: $('#ag-intervalo').value, janela: $('#ag-janela').value.trim(),
    prospectar_cada_min: $('#ag-prospectar').value, monitorar_cada_min: $('#ag-monitorar').value, max_fila: $('#ag-max-fila').value,
    conta: $('#ag-conta').value.trim().replace(/^@/, ''), dias_post: $('#ag-dias').value,
    responder_auto: $('#ag-responder-auto').checked ? 1 : 0, visivel: $('#ag-visivel').checked ? 1 : 0,
  };
  if (corpo.modo === 'autonomo' && !confirm(`Ligar o modo AUTÔNOMO? O agente vai enviar DMs sozinho (até ${corpo.max_dia} por dia, janela ${corpo.janela})${corpo.responder_auto ? ' e responder leads sem revisão' : ''}. Você assume o risco de restrições do Instagram por automação.`)) return;
  await tentar(() => api('/api/agente/config', { metodo: 'POST', body: corpo }), 'Configuração do agente salva');
  carregarAgente();
});

async function executarCiclo(ciclo, botao, rotulo) {
  const original = botao.textContent;
  botao.disabled = true; botao.innerHTML = `<span class="spin"></span>${rotulo}`;
  try {
    const r = await api('/api/agente/executar', { metodo: 'POST', body: { ciclo } });
    const res = r.resultado || r;
    if (ciclo === 'abrir') toast(r.conta_logada ? `Chrome pronto, logado como @${r.conta_logada}` : 'Chrome aberto: faça login no Instagram na janela e clique de novo', r.conta_logada ? 'ok' : 'erro');
    else if (ciclo === 'prospectar') toast(`Prospecção: ${res.analisados} posts analisados, ${res.novos_leads} leads novos, ${res.abordagens} abordagens na fila, ${res.descartados} descartados`, 'ok');
    else if (ciclo === 'monitorar') toast(`Respostas: ${res.respostas_novas} nova(s), ${res.replicas} réplica(s) na fila${res.ignoradas && res.ignoradas.length ? `; ignoradas: ${res.ignoradas.slice(0, 3).join(', ')}` : ''}`, 'ok');
    else if (ciclo === 'followup') toast(`Follow-ups: ${res.criados} criado(s) de ${res.candidatos} lead(s) sem resposta`, 'ok');
    else if (ciclo === 'seguir') toast(res.seguidos ? `Seguiu ${res.seguidos} lead` : (res.pulado || 'ninguém para seguir'), res.seguidos ? 'ok' : '');
    else toast(res.enviado ? `DM #${res.enviado} enviada para @${res.username}` : (res.pulado || res.erro || 'ok'), res.erro ? 'erro' : 'ok');
  } catch (e) { toast(e.message, 'erro'); }
  finally { botao.disabled = false; botao.textContent = original; carregarAgente().catch(() => {}); }
}
$('#fila-aprovar-todos').addEventListener('click', async () => {
  if (!confirm('Aprovar TODAS as mensagens pendentes da fila? Elas passam a ser enviadas pelo agente no ritmo configurado.')) return;
  const r = await tentar(() => api('/api/envios/aprovar-todos', { metodo: 'POST' }));
  toast(`${r.aprovados} aprovada(s)`, 'ok'); carregarAgente();
});
$('#fila-enviar-todos').addEventListener('click', async () => {
  if (!confirm('Enviar AGORA todas as mensagens aprovadas, uma a uma (pausa aleatória de 30–75 s entre elas)? Ignora a janela de horário e o intervalo mínimo; mantém o teto diário.')) return;
  await tentar(() => api('/api/envios/enviar-todos', { metodo: 'POST' }), 'Lote iniciado — acompanhe abaixo');
  carregarAgente();
});
$('#agente-piloto').addEventListener('click', async () => {
  const ligar = !/Desligar/.test($('#agente-piloto').textContent);
  if (ligar && !confirm('Ligar o PILOTO AUTOMÁTICO?\n\n• Modo autônomo: prospecta, aprova e envia sozinho dentro dos limites (DMs/dia, intervalo, janela)\n• Responde leads sozinho (réplicas sem revisão)\n• Aprova agora tudo que está pendente\n\nVocê assume o risco de restrições do Instagram por automação.')) return;
  const r = await tentar(() => api('/api/agente/piloto', { metodo: 'POST', body: { ligar } }), ligar ? `Piloto ligado${''}` : 'De volta ao copiloto');
  if (ligar && r.aprovados) toast(`${r.aprovados} pendente(s) aprovada(s) pelo piloto`, 'ok');
  carregarAgente();
});
$('#agente-abrir').addEventListener('click', (ev) => executarCiclo('abrir', ev.currentTarget, 'abrindo'));
$('#agente-prospectar').addEventListener('click', (ev) => executarCiclo('prospectar', ev.currentTarget, 'prospectando (1–3 min)'));
$('#agente-monitorar').addEventListener('click', (ev) => executarCiclo('monitorar', ev.currentTarget, 'lendo o Direct'));
$('#agente-followup').addEventListener('click', (ev) => executarCiclo('followup', ev.currentTarget, 'montando follow-ups'));
$('#agente-seguir').addEventListener('click', (ev) => executarCiclo('seguir', ev.currentTarget, 'seguindo (1 por vez)'));

document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-envio]');
  if (!el) return;
  const id = el.dataset.envio; const acao = el.dataset.acao;
  const ta = $(`[data-envio-texto="${id}"]`);
  const texto = ta ? ta.value.trim() : undefined;
  try {
    if (acao === 'aprovar') await api(`/api/envios/${id}`, { metodo: 'PATCH', body: { status: 'APROVADO', ...(texto !== undefined ? { texto } : {}) } });
    else if (acao === 'salvar') { await api(`/api/envios/${id}`, { metodo: 'PATCH', body: { texto } }); toast('Texto salvo', 'ok'); }
    else if (acao === 'pendente') await api(`/api/envios/${id}`, { metodo: 'PATCH', body: { status: 'PENDENTE' } });
    else if (acao === 'cancelar') await api(`/api/envios/${id}`, { metodo: 'PATCH', body: { status: 'CANCELADO' } });
    else if (acao === 'excluir') await api(`/api/envios/${id}`, { metodo: 'DELETE' });
    else if (acao === 'enviar') {
      if (!confirm('Enviar esta DM agora pelo Chrome do agente?')) return;
      if (texto !== undefined) await api(`/api/envios/${id}`, { metodo: 'PATCH', body: { texto } });
      el.disabled = true; el.innerHTML = '<span class="spin"></span>enviando';
      const r = await api(`/api/envios/${id}/enviar`, { metodo: 'POST' });
      toast(`Enviada: ${r.thread}`, 'ok');
    }
    carregarAgente(); carregarStatus();
  } catch (e) { toast(e.message, 'erro'); carregarAgente().catch(() => {}); }
});

// ---------------------------------------------------------------
// Conversas (Direct)
// ---------------------------------------------------------------
let conversaAtiva = null;
async function carregarConversas() {
  const d = await api('/api/conversas');
  const aviso = $('#conv-aviso');
  if (d.disponivel === false) {
    aviso.hidden = false;
    aviso.innerHTML = '🟡 A Meta recusou o acesso ao Direct: o token precisa das permissões <b>instagram_manage_messages</b> e <b>pages_manage_metadata</b>. '
      + 'Adicione-as no app e na configuração de login, gere um token novo e cole em Configurações. Em modo desenvolvimento, só contas de teste conseguem conversar; leads reais exigem App Review.';
  } else aviso.hidden = true;
  $('#conv-total').textContent = d.itens.length ? `${d.itens.length} conversa(s)` : '';
  $('#conversas').innerHTML = d.itens.length ? d.itens.map((c) => `
    <div class="item compacto conversa ${conversaAtiva === c.id ? 'ativa' : ''}" data-conv="${esc(c.id)}">
      <div class="corpo">
        <div class="titulo">@${esc(c.participante_username || c.participante_id || '?')} ${badge(c.lead_ia || c.lead_classificacao)} ${c.lead_status ? badge(c.lead_status) : ''} ${c.nao_lidas ? `<span class="nao-lidas">${c.nao_lidas}</span>` : ''}</div>
        <div class="texto">${c.ultima_de === 'nos' ? '<span class="muted">você:</span> ' : ''}${esc(corta(c.ultima_mensagem, 90))}</div>
        <div class="meta"><span>${dataHoraBr(c.ultima_em)}</span>${c.lead_id ? `<a href="#" data-lead="${c.lead_id}">ver lead</a>` : ''}</div>
      </div>
    </div>`).join('') : `<div class="vazio">${d.disponivel === false ? 'Sem acesso ao Direct ainda.' : 'Nenhuma conversa sincronizada. Clique em "Sincronizar Direct".'}</div>`;
}
async function abrirConversa(id) {
  conversaAtiva = id;
  const d = await api(`/api/conversas/${encodeURIComponent(id)}/mensagens`);
  const c = d.conversa;
  $('#chat-cab').innerHTML = `<h3>@${esc(c.participante_username || c.participante_id || '?')}</h3><span class="muted">${d.lead ? `${esc(d.lead.nome || '')} · ${badge(d.lead.ia_classificacao || d.lead.classificacao)} ${badge(d.lead.status)}` : ''}</span>`;
  $('#chat-msgs').innerHTML = d.mensagens.length ? d.mensagens.map((m) => `<div class="msg ${m.minha ? 'minha' : ''}">${esc(m.texto || '[anexo]')}<small>${m.minha ? 'você' : `@${esc(m.de_username || '')}`} · ${dataHoraBr(m.enviada_em)}${m.origem === 'radar' ? ' · via Radar' : ''}</small></div>`).join('') : '<div class="vazio">Sem mensagens.</div>';
  $('#chat-msgs').scrollTop = $('#chat-msgs').scrollHeight;
  $('#form-chat').hidden = false; $('#chat-fonte').textContent = '';
  $$('#conversas .conversa').forEach((el) => el.classList.toggle('ativa', el.dataset.conv === id));
  carregarStatus();
}
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-conv]');
  if (el && !ev.target.closest('[data-lead]')) abrirConversa(el.dataset.conv).catch((e) => toast(e.message, 'erro'));
});
$('#conv-sincronizar').addEventListener('click', async () => {
  const b = $('#conv-sincronizar'); b.disabled = true; b.innerHTML = '<span class="spin"></span>sincronizando';
  try {
    const r = await api('/api/conversas/sincronizar', { metodo: 'POST', body: {} });
    if (r.permissao_faltando) toast('Sem permissão de mensagens no token atual. Veja o aviso na tela.', 'erro');
    else if (r.erros.length) toast(r.erros[0], 'erro');
    else toast(`${r.conversas} conversa(s), ${r.novas_mensagens} nova(s) mensagem(ns)`, 'ok');
  } catch (e) { toast(e.message, 'erro'); }
  finally { b.disabled = false; b.textContent = 'Sincronizar Direct'; carregarConversas(); }
});
$('#chat-sugerir').addEventListener('click', async () => {
  if (!conversaAtiva) return;
  const b = $('#chat-sugerir'); b.disabled = true; b.innerHTML = '<span class="spin"></span>pensando';
  try {
    const r = await api(`/api/conversas/${encodeURIComponent(conversaAtiva)}/sugerir`, { metodo: 'POST', body: {} });
    $('#chat-texto').value = r.texto; $('#chat-fonte').textContent = r.fonte === 'ia' ? 'sugestão da IA' : 'resposta padrão (IA desativada)';
  } catch (e) { toast(e.message, 'erro'); }
  finally { b.disabled = false; b.textContent = 'Sugerir resposta'; }
});
$('#form-chat').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (!conversaAtiva) return;
  const texto = $('#chat-texto').value.trim();
  if (!texto) return;
  if (!confirm('Enviar esta mensagem pelo Direct da conta?')) return;
  try {
    await api(`/api/conversas/${encodeURIComponent(conversaAtiva)}/enviar`, { metodo: 'POST', body: { texto } });
    $('#chat-texto').value = ''; toast('Mensagem enviada', 'ok');
    await abrirConversa(conversaAtiva); carregarConversas();
  } catch (e) { toast(e.message, 'erro'); }
});

// ---------------------------------------------------------------
// Relatório
// ---------------------------------------------------------------
async function carregarRelatorio() {
  const dias = $('#rel-dias').value;
  const r = await api(`/api/relatorio?dias=${dias}`);
  estado.relatorio = r;
  const a = r.audiencia;
  const tabela = (linhas) => `<table>${linhas.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>`;
  $('#relatorio').innerHTML = `
    <div class="grid-2">
      <div class="card rel-secao"><h3>Audiência · ${r.periodo_dias} dia(s)</h3>${tabela([
        ['Seguidores', `${fmt(a.seguidores)} <span class="muted">(<span class="${clsDelta(a.delta_1d)}">${sinal(a.delta_1d)}</span> 24h · <span class="${clsDelta(a.delta_7d)}">${sinal(a.delta_7d)}</span> 7d · <span class="${clsDelta(a.delta_30d)}">${sinal(a.delta_30d)}</span> 30d)</span>`],
        ['Alcance', `${fmt(a.alcance_periodo)}${a.alcance_var_pct !== null ? ` <span class="${clsDelta(a.alcance_var_pct)}">${sinal(a.alcance_var_pct)}%</span>` : ''}`],
        ['Visualizações', fmt(a.visualizacoes_periodo)],
        ['Visitas ao perfil', `${fmt(a.visitas_perfil_periodo)}${a.visitas_var_pct !== null ? ` <span class="${clsDelta(a.visitas_var_pct)}">${sinal(a.visitas_var_pct)}%</span>` : ''}`],
        ['Cliques no site', fmt(a.cliques_site_periodo)],
        ['Interações', fmt(a.interacoes_periodo)],
        ['Posts publicados', fmt(r.conteudo.posts_no_periodo)],
      ])}</div>
      <div class="card rel-secao"><h3>Funil de prospecção</h3>
        ${tabela(['NOVO', 'CONTATADO', 'RESPONDEU', 'TRIAL', 'CLIENTE', 'DESCARTADO'].map((s) => [badge(s), fmt(r.leads.funil[s] || 0)]))}
        <h4>Novos leads no período</h4>
        ${tabela(['QUENTE', 'MORNO', 'FRIO', 'FORA'].map((c) => [badge(c), fmt(r.leads.novos_por_classificacao[c] || 0)]))}
      </div>
    </div>
    <div class="grid-2">
      <div class="card rel-secao"><h3>Leads quentes para contatar</h3>
        <div class="lista compacta">${r.leads.quentes_para_contato.map((l) => `<div class="item compacto"><div class="corpo"><div class="titulo"><a href="#" data-lead="${l.id}">@${esc(l.username)}</a> <span class="score">${l.ia_score ?? l.score}</span> <span class="muted">${esc(l.ia_segmento || rotuloOrigem(l.origem))}</span></div></div></div>`).join('') || '<div class="vazio">Nenhum lead quente aguardando contato.</div>'}</div>
        ${r.leads.seguimento_atrasado.length ? `<h4>Follow-up atrasado</h4><div class="lista compacta">${r.leads.seguimento_atrasado.map((l) => `<div class="item compacto"><div class="corpo"><div class="titulo">${badge(l.status)} <a href="#" data-lead="${l.id}">@${esc(l.username)}</a></div><div class="meta"><span>último contato ${dataBr(l.ultimo_contato)}</span>${l.proximo_passo ? `<span>${esc(l.proximo_passo)}</span>` : ''}</div></div></div>`).join('')}</div>` : ''}
      </div>
      <div class="card rel-secao"><h3>Interações sem resposta</h3>
        <div class="lista compacta">${r.interacoes.pendentes.slice(0, 10).map((i) => `<div class="item compacto pendente"><div class="corpo"><div class="titulo"><span class="tag">${esc(tipoInt(i.tipo))}</span> @${esc(i.username || '?')} ${badge(i.lead_classificacao)}</div><div class="texto">${esc(corta(i.texto, 120))}</div></div></div>`).join('') || '<div class="vazio">Tudo respondido.</div>'}</div>
      </div>
    </div>
    <div class="grid-2">
      <div class="card rel-secao"><h3>Conteúdo que mais engajou</h3>
        <div class="lista compacta">${r.conteudo.top_posts.map((p, i) => `<div class="item compacto"><div class="rank">${i + 1}</div><div class="corpo"><div class="texto">${esc(corta(p.legenda, 100))}</div><div class="meta"><span>♥ ${fmt(p.curtidas)}</span><span>💬 ${fmt(p.comentarios)}</span>${p.alcance ? `<span>alcance ${fmt(p.alcance)}</span>` : ''}${p.permalink ? `<a href="${esc(p.permalink)}" target="_blank" rel="noopener">abrir ↗</a>` : ''}</div></div></div>`).join('') || '<div class="vazio">Sem mídias.</div>'}</div>
      </div>
      <div class="card rel-secao"><h3>Hashtags</h3>
        ${tabela(r.monitoramento.hashtags.map((h) => [`#${esc(h.tag)}`, `${fmt(h.posts_quentes)} aderentes / ${fmt(h.total_posts)} posts · +${fmt(h.novos_periodo)} no período`]))}
        <p class="muted" style="margin-top:8px">Limite da Meta: ${r.monitoramento.limite_hashtags.usadas}/30 hashtags na janela de 7 dias.</p>
      </div>
    </div>
    <p class="muted">Gerado em ${new Date(r.gerado_em).toLocaleString('pt-BR')}${r.conta.modo_demo ? ' · dados de demonstração' : ''}</p>`;
}
$('#rel-dias').addEventListener('change', carregarRelatorio);
$('#rel-copiar').addEventListener('click', async () => {
  try {
    const md = await (await fetch(`/api/relatorio.md?dias=${$('#rel-dias').value}`)).text();
    await navigator.clipboard.writeText(md);
    toast('Relatório copiado em Markdown', 'ok');
  } catch (e) { toast(e.message, 'erro'); }
});
$('#rel-ia').addEventListener('click', async () => {
  const el = $('#rel-ia-texto');
  el.hidden = false; el.innerHTML = '<span class="spin"></span>Gerando leitura executiva…';
  try {
    const r = await api('/api/relatorio/ia', { metodo: 'POST', body: { dias: Number($('#rel-dias').value) } });
    el.textContent = r.resumo;
  } catch (e) { el.textContent = e.message; }
});

// ---------------------------------------------------------------
// Configurações
// ---------------------------------------------------------------
function resumoColeta(k) {
  const r = k.resumo || {};
  const partes = [];
  if (r.conta && !r.conta.erro) partes.push(`conta: ${r.conta.midias ?? 0} mídias`);
  if (r.hashtags && !r.hashtags.erro) partes.push(`hashtags: +${r.hashtags.novos_posts ?? 0} posts, +${r.hashtags.novos_leads ?? 0} leads`);
  if (r.interacoes && !r.interacoes.erro) partes.push(`interações: +${r.interacoes.novos_comentarios ?? 0}`);
  if (r.leads && !r.leads.erro) partes.push(`enriquecidos: ${r.leads.enriquecidos ?? 0}`);
  if (r.ia && !r.ia.erro && r.ia.classificados !== undefined) partes.push(`IA: ${r.ia.classificados}`);
  for (const [k2, v] of Object.entries(r)) if (v && v.erro) partes.push(`${k2}: ${v.erro}`);
  if (k.erro) partes.push(`erro: ${k.erro}`);
  return partes.join(' · ') || '–';
}
async function carregarConfig() {
  const [c, icp, coletas] = await Promise.all([api('/api/config'), api('/api/icp'), api('/api/coletas')]);
  estado.icp = icp;
  const diasToken = c.token_expira_em ? Math.round((Date.parse(c.token_expira_em) - Date.now()) / 86400000) : null;
  $('#cfg-conexao').innerHTML = `<dl class="defs">
    <dt>Status</dt><dd>${c.modo === 'REAL' ? '<span class="badge CLIENTE">conectado</span>' : c.modo === 'DEMO' ? '<span class="badge MORNO">demonstração</span>' : '<span class="badge ERRO">não conectado</span>'}</dd>
    <dt>Conta</dt><dd>${c.ig_username ? `@${esc(c.ig_username)}${c.ig_user_id ? ` <span class="muted">(id ${esc(c.ig_user_id)})</span>` : ' <span class="muted">(demonstração)</span>'}` : '–'}</dd>
    <dt>Página</dt><dd>${esc(c.pagina || '–')}</dd>
    <dt>Token</dt><dd>${c.token_mascarado ? `${esc(c.token_mascarado)} · origem: ${esc(c.token_origem)}` : 'não informado'}</dd>
    <dt>Validade</dt><dd>${c.token_expira_em ? `${dataBr(c.token_expira_em)} <span class="${diasToken <= 10 ? 'neg' : ''}">(${diasToken} dias)</span>` : (c.token_mascarado ? 'não expira ou desconhecida' : '–')}</dd>
    <dt>API</dt><dd>${esc(c.api_modo)} · ${esc(c.versao)} · app id/secret ${c.tem_app_creds ? 'configurados' : '<span class="neg">ausentes (sem renovação automática)</span>'}</dd>
  </dl>`;
  $('#cfg-coleta').innerHTML = `<dl class="defs">
    <dt>Automática</dt><dd>${c.intervalo_min > 0 ? `a cada ${c.intervalo_min} min enquanto o servidor estiver aberto` : 'desativada (COLETA_INTERVALO_MIN=0)'}</dd>
    <dt>Agendador</dt><dd class="muted">node scripts/coletar.js completa</dd>
    <dt>Banco</dt><dd class="muted">${esc(c.banco)}</dd>
  </dl>`;
  $('#cfg-coletas').innerHTML = coletas.length ? coletas.slice(0, 10).map((k) => `
    <div class="item compacto"><div class="corpo"><div class="titulo">${badge(k.status)} ${esc(k.tipo)} <span class="muted">${dataHoraBr(k.inicio)}</span></div><div class="meta">${esc(resumoColeta(k))}</div></div></div>`).join('')
    : '<div class="vazio">Nenhuma coleta registrada.</div>';
  $('#icp-palavras').value = icp.palavras.map((p) => `${p.termo}:${p.peso}`).join('\n');
  $('#icp-negativas').value = icp.negativas.map((p) => `${p.termo}:${p.peso}`).join('\n');
  $('#icp-quente').value = icp.limiares.quente; $('#icp-morno').value = icp.limiares.morno; $('#icp-frio').value = icp.limiares.frio;
  $('#icp-seg-min').value = icp.seguidoresMin; $('#icp-seg-max').value = icp.seguidoresMax;
  $('#cfg-extras').innerHTML = `<dl class="defs">
    <dt>IA</dt><dd>${c.ia.disponivel ? `<span class="badge CLIENTE">ativa</span> ${esc(c.ia.modelo)}` : `<span class="badge neutro">inativa</span> <span class="muted">${esc(c.ia.motivo || '')}</span>`}</dd>
    <dt>Higgsfield</dt><dd>${c.higgsfield && c.higgsfield.disponivel ? `<span class="badge CLIENTE">ativa</span> ${esc(c.higgsfield.mascarado || '')} · ${esc(c.higgsfield.modelo)} · origem: ${esc(c.higgsfield.origem || '')}` : `<span class="badge neutro">inativa</span> <span class="muted">${esc((c.higgsfield && c.higgsfield.motivo) || '')}</span>`}</dd>
    <dt>Webhook</dt><dd>${c.webhook.configurado ? `token definido · caminho ${esc(c.webhook.caminho)} (exige URL pública)` : '<span class="muted">não configurado: comentários e marcações são lidos a cada coleta</span>'}</dd>
  </dl>`;
  await mostrarAppMetricasConfig(c.app_metricas);
}

// App WilPrintFlow: a senha é gerada aqui no navegador, copiada para o Lovable e só então salva no Radar.
async function mostrarAppMetricasConfig(cfg) {
  const m = await api('/api/app-metricas?dias=30').catch(() => null);
  $('#cfg-app-url').value = cfg.url || cfg.url_padrao;
  const leitura = !m || !m.obtido_em ? 'nenhuma ainda' : `${dataHoraBr(m.obtido_em)} (há ${relativo(m.obtido_em)})`;
  $('#cfg-app-metricas').innerHTML = `<dl class="defs">
    <dt>Status</dt><dd>${cfg.configurado ? (m && m.erro ? '<span class="badge ERRO">com erro</span>' : '<span class="badge CLIENTE">ligado</span>') : '<span class="badge neutro">sem senha</span>'}</dd>
    <dt>Senha</dt><dd>${cfg.configurado ? `salva (${fmt(cfg.tamanho_senha)} caracteres)` : '–'}</dd>
    <dt>Última leitura</dt><dd>${leitura}</dd>
    ${m && m.erro ? `<dt>Erro</dt><dd class="neg">${esc(m.erro.mensagem)} <span class="muted">(${dataHoraBr(m.erro.em)})</span></dd>` : ''}
  </dl>`;
}
$('#btn-app-token-gerar').addEventListener('click', async () => {
  const c = await api('/api/config').catch(() => null);
  if (c && c.app_metricas.configurado && !confirm('Já existe uma senha salva. Gerar outra? A atual para de valer assim que você salvar a nova; cole a nova no Lovable também.')) return;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const senha = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const campo = $('#cfg-app-token');
  campo.value = senha; campo.type = 'text';
  toast('Senha gerada. Copie, cole no Lovable (RADAR_METRICAS_TOKEN) e depois clique em Salvar e testar.', 'ok');
});
$('#btn-app-token-copiar').addEventListener('click', async () => {
  const v = $('#cfg-app-token').value.trim();
  if (!v) return toast('Gere ou cole a senha primeiro', 'erro');
  try { await navigator.clipboard.writeText(v); toast('Senha copiada', 'ok'); }
  catch { $('#cfg-app-token').type = 'text'; $('#cfg-app-token').select(); toast('Não consegui copiar sozinho: a senha está selecionada, use Ctrl+C', 'erro'); }
});
$('#form-app-metricas').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const body = { url: $('#cfg-app-url').value.trim() };
  const senha = $('#cfg-app-token').value.trim();
  if (senha) body.token = senha;
  const c = await api('/api/config').catch(() => null);
  if (!senha && !(c && c.app_metricas.configurado)) return toast('Gere ou cole a senha antes de salvar', 'erro');
  try {
    const r = await api('/api/config/app-metricas', { metodo: 'POST', body });
    $('#cfg-app-token').value = ''; $('#cfg-app-token').type = 'password';
    toast(r.teste.ok ? 'Ligado: trials e assinaturas já aparecem na Visão geral' : `Salvo, mas o teste falhou: ${r.teste.erro}`, r.teste.ok ? 'ok' : 'erro');
    carregarConfig();
  } catch (e) { toast(e.message, 'erro'); }
});
$('#btn-app-metricas-remover').addEventListener('click', async () => {
  if (!confirm('Remover a senha do app e os números guardados? O indicador some da Visão geral.')) return;
  await api('/api/config/app-metricas', { metodo: 'DELETE' });
  toast('Ligação com o app removida'); carregarConfig();
});
$('#form-token').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const token = $('#cfg-token').value.trim();
  if (!token) return toast('Cole o token antes de conectar', 'erro');
  try {
    const r = await api('/api/config/token', { metodo: 'POST', body: { token } });
    toast(`Conta @${r.conta.username} conectada${r.contas.length > 1 ? ` (${r.contas.length} contas disponíveis; defina IG_USER_ID para trocar)` : ''}`, 'ok');
    $('#cfg-token').value = '';
    await carregarStatus(); carregarConfig();
  } catch (e) { toast(e.message, 'erro'); }
});
$('#form-app-secret').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const secret = $('#cfg-app-secret').value.trim();
  if (!secret) return toast('Cole o segredo do app antes de salvar', 'erro');
  try {
    const r = await api('/api/config/app', { metodo: 'POST', body: { app_secret: secret } });
    $('#cfg-app-secret').value = '';
    if (r.renovado && r.renovado.ok) toast(`Segredo salvo · token convertido, válido até ${dataBr(r.renovado.expira_em)}`, 'ok');
    else if (r.renovado) toast(`Segredo salvo, mas o token não foi convertido: ${r.renovado.erro}`, 'erro');
    else toast('Segredo salvo', 'ok');
    await carregarStatus(); carregarConfig();
  } catch (e) { toast(e.message, 'erro'); }
});
$('#btn-validar-token').addEventListener('click', async () => {
  try {
    const v = await api('/api/config/token/validar', { metodo: 'POST', body: { token: $('#cfg-token').value.trim() || undefined } });
    toast(v.valido
      ? `Token válido${v.expira_em ? ` até ${dataBr(v.expira_em)}` : ' (sem expiração)'}${v.escopos && v.escopos.length ? ` · ${v.escopos.length} permissões` : ''}`
      : `Token inválido: ${v.motivo}`, v.valido ? 'ok' : 'erro');
  } catch (e) { toast(e.message, 'erro'); }
});
$('#btn-renovar-token').addEventListener('click', async () => {
  try { await api('/api/config/token/renovar', { metodo: 'POST', body: {} }); toast('Token renovado', 'ok'); carregarStatus(); carregarConfig(); }
  catch (e) { toast(e.message, 'erro'); }
});
$('#btn-desconectar').addEventListener('click', async () => {
  if (!confirm('Remover o token salvo no painel?')) return;
  await api('/api/config/token', { metodo: 'DELETE' });
  toast('Conta desconectada'); carregarStatus(); carregarConfig();
});
$('#form-icp').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const parse = (t) => t.split(/\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const i = l.lastIndexOf(':');
    return i > 0 ? { termo: l.slice(0, i).trim(), peso: Number(l.slice(i + 1)) } : null;
  }).filter((p) => p && p.termo && Number.isFinite(p.peso));
  try {
    await api('/api/icp', { metodo: 'PUT', body: {
      palavras: parse($('#icp-palavras').value), negativas: parse($('#icp-negativas').value),
      limiares: { quente: $('#icp-quente').value, morno: $('#icp-morno').value, frio: $('#icp-frio').value },
      seguidoresMin: $('#icp-seg-min').value, seguidoresMax: $('#icp-seg-max').value,
    } });
    const r = await api('/api/leads/recalcular', { metodo: 'POST', body: {} });
    toast(`ICP salvo · ${r.recalculados} leads recalculados`, 'ok');
    carregarConfig(); carregarStatus();
  } catch (e) { toast(e.message, 'erro'); }
});
$('#icp-restaurar').addEventListener('click', async () => {
  if (!confirm('Restaurar as palavras-chave e limiares padrão?')) return;
  await api('/api/icp/restaurar', { metodo: 'POST', body: {} });
  await api('/api/leads/recalcular', { metodo: 'POST', body: {} });
  toast('ICP restaurado', 'ok'); carregarConfig();
});
$('#form-higgsfield').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const cred = $('#cfg-hf').value.trim();
  if (!cred) return toast('Cole as credenciais no formato KEY_ID:KEY_SECRET', 'erro');
  try {
    const r = await api('/api/config/higgsfield', { metodo: 'POST', body: { credenciais: cred } });
    $('#cfg-hf').value = '';
    toast(r.disponivel ? 'Higgsfield ativa. Já dá para gerar vídeos na tela Vídeos.' : `Salvo, mas indisponível: ${r.motivo}`, r.disponivel ? 'ok' : 'erro');
    carregarConfig(); carregarStatus();
  } catch (e) { toast(e.message, 'erro'); }
});
// Conta Higgsfield via MCP (OAuth no navegador)
async function carregarHfMcp() {
  try {
    const e = await api('/api/higgsfield-mcp');
    $('#hf-mcp-estado').textContent = e.conectado ? `conectada (login em ${dataHoraBr(e.obtido_em)}${e.tem_refresh ? ', renova sozinha' : ''})` : 'não conectada';
    $('#btn-hf-mcp-conectar').textContent = e.conectado ? 'Reconectar' : 'Conectar conta Higgsfield';
    $('#btn-hf-mcp-desconectar').hidden = !e.conectado;
  } catch (err) { $('#hf-mcp-estado').textContent = err.message; }
}
$('#btn-hf-mcp-conectar').addEventListener('click', async () => {
  try {
    const r = await api('/api/higgsfield-mcp/login', { metodo: 'POST' });
    const aba = window.open(r.url, '_blank', 'noopener');
    if (!aba) toast('Bloqueado pelo navegador: permita pop-ups ou abra a URL manualmente', 'erro');
    toast('Autorize o Radar na aba que abriu (conta higgsfield.ai). Volto a conferir em instantes.', 'ok');
    let n = 0;
    const t = setInterval(async () => {
      n++;
      const e = await api('/api/higgsfield-mcp').catch(() => null);
      if (e && e.conectado) { clearInterval(t); toast('Conta Higgsfield conectada', 'ok'); carregarHfMcp(); }
      else if (n > 60) clearInterval(t);
    }, 3000);
  } catch (e) { toast(e.message, 'erro'); }
});
async function carregarTiktok() {
  try {
    const t = await api('/api/tiktok');
    const ativa = (t.contas || []).find((c) => c.status === 'active');
    $('#tiktok-estado').textContent = ativa ? `TikTok: conta "${ativa.name}" conectada (desde ${dataHoraBr(ativa.connected_at)})` : `TikTok: ${t.motivo || 'nenhuma conta conectada'}`;
    $('#btn-tiktok-conectar').textContent = ativa ? 'Conectar outra conta' : 'Conectar TikTok';
  } catch (e) { $('#tiktok-estado').textContent = `TikTok: ${e.message}`; }
}
$('#btn-tiktok-conectar').addEventListener('click', async () => {
  try {
    const r = await api('/api/tiktok/conectar', { metodo: 'POST' });
    const aba = window.open(r.url, '_blank', 'noopener');
    if (!aba) toast('Bloqueado pelo navegador: permita pop-ups ou abra a URL manualmente', 'erro');
    toast('Autorize na aba do TikTok (vale ~10 min). Depois clique de novo em Configurações para atualizar.', 'ok');
  } catch (e) { toast(e.message, 'erro'); }
});
$('#btn-hf-mcp-desconectar').addEventListener('click', async () => {
  if (!confirm('Desconectar a conta Higgsfield do Radar?')) return;
  await api('/api/higgsfield-mcp', { metodo: 'DELETE' });
  toast('Conta desconectada'); carregarHfMcp();
});
$('#btn-hf-remover').addEventListener('click', async () => {
  if (!confirm('Remover as credenciais da Higgsfield salvas no painel?')) return;
  await api('/api/config/higgsfield', { metodo: 'DELETE' });
  toast('Credenciais removidas'); carregarConfig();
});
$('#form-publicar').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (!confirm('Publicar esta imagem no Instagram agora?')) return;
  try {
    const r = await api('/api/publicar', { metodo: 'POST', body: { imagem_url: $('#pub-url').value, legenda: $('#pub-legenda').value } });
    toast(`Publicado (id ${r.media_id})`, 'ok'); $('#pub-url').value = ''; $('#pub-legenda').value = '';
  } catch (e) { toast(e.message, 'erro'); }
});
$('#btn-demo').addEventListener('click', async () => {
  try {
    const r = await api('/api/demo/semear', { metodo: 'POST', body: {} });
    toast(`Demonstração carregada: ${r.leads} leads, ${r.posts_hashtag} posts, ${r.interacoes} interações`, 'ok');
    await carregarStatus(); navegar('visao');
  } catch (e) { toast(e.message, 'erro'); }
});
$('#btn-demo-limpar').addEventListener('click', async () => {
  if (!confirm('Apagar todos os dados coletados? O token e o ICP permanecem.')) return;
  await api('/api/demo/limpar', { metodo: 'POST', body: {} });
  toast('Dados apagados'); await carregarStatus(); carregarTela(estado.tela);
});

// ---------------------------------------------------------------
// Início
// ---------------------------------------------------------------
(async function iniciar() {
  try {
    await carregarStatus();
    estado.icp = await api('/api/icp');
  } catch (e) { toast(e.message, 'erro'); }
  navegar('visao');
  setInterval(() => carregarStatus().catch(() => {}), 60000);
})();
