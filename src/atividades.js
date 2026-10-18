'use strict';
// ============================================================
// Atividades ao vivo do gestor: linha do tempo unificada do que o Radar
// está fazendo (DMs, respostas, curtidas, comentários, follows, vídeos,
// publicações, coletas, erros). Lê das tabelas existentes; nada é gravado.
// ============================================================
const { db } = require('./db');

const q = (sql, ...a) => { try { return db.prepare(sql).all(...a); } catch { return []; } };
const corta = (t, n = 220) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

// Categoria e ícone por ciclo do agente
const CICLOS = {
  enviar: { cat: 'dm', icone: '✉️', titulo: 'DM' },
  monitorar: { cat: 'lead', icone: '👀', titulo: 'Direct' },
  prospectar: { cat: 'lead', icone: '🔎', titulo: 'Prospecção' },
  followup: { cat: 'dm', icone: '🔁', titulo: 'Follow-up' },
  retomada: { cat: 'dm', icone: '🤝', titulo: 'Retomada' },
  trial: { cat: 'dm', icone: '🧪', titulo: 'Acompanhamento do teste' },
  segundo_toque: { cat: 'engajamento', icone: '👋', titulo: 'Segundo toque' },
  fontes: { cat: 'lead', icone: '🧭', titulo: 'Robô de fontes' },
  gil: { cat: 'comando', icone: '🔬', titulo: 'Análise do funil' },
  reuniao: { cat: 'comando', icone: '🗣', titulo: 'Reunião' },
  jev: { cat: 'lead', icone: '🧠', titulo: 'Jev' },
  seguir: { cat: 'engajamento', icone: '➕', titulo: 'Seguir' },
  engajar: { cat: 'engajamento', icone: '❤️', titulo: 'Engajamento' },
  grafo: { cat: 'conteudo', icone: '🏭', titulo: 'Fábrica de Reels' },
  telegram: { cat: 'comando', icone: '📱', titulo: 'Telegram' },
  comentarios: { cat: 'engajamento', icone: '💬', titulo: 'Comentários nos nossos posts' },
  confirmacao: { cat: 'engajamento', icone: '✅', titulo: 'Comentário confirmado' },
  video_diario: { cat: 'conteudo', icone: '🎬', titulo: 'Vídeo diário' },
  tiktok_negocio: { cat: 'conteudo', icone: '🎯', titulo: 'TikTok Negócio' },
  tiktok: { cat: 'conteudo', icone: '🎵', titulo: 'TikTok' },
  relatorio: { cat: 'comando', icone: '📊', titulo: 'Relatório' },
  config: { cat: 'comando', icone: '🎛', titulo: 'Configuração' },
  navegador: { cat: 'sistema', icone: '🌐', titulo: 'Chrome' },
  agendador: { cat: 'sistema', icone: '⏱', titulo: 'Agendador' },
};
// Linhas do agendador que só repetem outra atividade ou são ruído
const RUIDO = /^(Envio #\d+ concluído|Fila cheia|Prospecção: 0 posts|Seguiu \d+ lead|Monitoramento: 0 resposta)/;

function listar({ desde = null, limite = 60 } = {}) {
  const lim = Math.min(Math.max(1, Number(limite) || 60), 300);
  const dsd = desde ? String(desde) : null;
  const itens = [];
  const repetidos = new Map();

  for (const l of q(`SELECT id, nivel, ciclo, texto, criado_em FROM agente_log ${dsd ? 'WHERE criado_em > ?' : ''} ORDER BY id DESC LIMIT ?`, ...(dsd ? [dsd, lim] : [lim]))) {
    if (l.ciclo === 'agendador' && RUIDO.test(l.texto)) continue;
    const c = CICLOS[l.ciclo] || { cat: 'sistema', icone: '·', titulo: l.ciclo };
    const link = (String(l.texto).match(/https?:\/\/[^\s)]+/) || [])[0] || null;   // sem o ")" que fecha o texto do log
    const texto = l.texto.replace(/\s*\(https?:\/\/\S+\)\s*$/, '').replace(/\s*\((Seguindo|Following|Solicitado|Requested)[^)]*\)/, '').replace(/Ícone de seta para baixo/g, '');
    // Mesma mensagem repetida (ex.: conta errada no Chrome a cada ciclo) vira UMA linha com a contagem
    const chave = `${l.ciclo}|${texto}`;
    const anterior = repetidos.get(chave);
    if (anterior) { anterior.repeticoes = (anterior.repeticoes || 1) + 1; anterior.desde = l.criado_em; continue; }
    const item = { id: `log:${l.id}`, cat: l.nivel === 'erro' ? 'erro' : c.cat, nivel: l.nivel, icone: l.nivel === 'erro' ? '⚠️' : (l.nivel === 'aviso' ? '🟡' : c.icone), titulo: c.titulo, texto: corta(texto, 260), link, quando: l.criado_em };
    repetidos.set(chave, item);
    itens.push(item);
  }
  for (const r of q(`SELECT h.id, h.texto, h.criado_em, l.username FROM lead_historico h JOIN leads l ON l.id = h.lead_id WHERE h.tipo = 'resposta' ${dsd ? 'AND h.criado_em > ?' : ''} ORDER BY h.id DESC LIMIT ?`, ...(dsd ? [dsd, lim] : [lim]))) {
    itens.push({ id: `resp:${r.id}`, cat: 'lead', nivel: 'destaque', icone: '💬', titulo: `@${r.username} respondeu`, texto: corta(r.texto), link: `https://www.instagram.com/${r.username}/`, quando: r.criado_em });
  }
  for (const p of q(`SELECT id, tipo, permalink, publicado_em, tiktok_status, substr(legenda, 1, 90) legenda FROM publicacoes WHERE status = 'PUBLICADO' AND publicado_em IS NOT NULL ${dsd ? 'AND publicado_em > ?' : ''} ORDER BY publicado_em DESC LIMIT ?`, ...(dsd ? [dsd, lim] : [lim]))) {
    itens.push({ id: `pub:${p.id}`, cat: 'conteudo', nivel: 'info', icone: p.tipo === 'REELS' ? '🎬' : '🖼', titulo: `${p.tipo === 'REELS' ? 'Reel' : 'Post'} publicado${p.tiktok_status ? ` · TikTok ${p.tiktok_status}` : ''}`, texto: corta(p.legenda, 120), link: p.permalink, quando: p.publicado_em });
  }
  for (const v of q(`SELECT id, tema, status, erro, atualizado_em FROM videos WHERE status IN ('PRONTO','ERRO') ${dsd ? 'AND atualizado_em > ?' : ''} ORDER BY id DESC LIMIT ?`, ...(dsd ? [dsd, lim] : [lim]))) {
    itens.push({ id: `vid:${v.id}`, cat: v.status === 'ERRO' ? 'erro' : 'conteudo', nivel: v.status === 'ERRO' ? 'erro' : 'info', icone: v.status === 'ERRO' ? '⚠️' : '🎥', titulo: v.status === 'ERRO' ? `Vídeo #${v.id} falhou` : `Vídeo #${v.id} pronto`, texto: corta(v.status === 'ERRO' ? v.erro : v.tema, 160), link: null, quando: v.atualizado_em });
  }
  for (const c of q(`SELECT id, tipo, status, fim, erro FROM coletas WHERE fim IS NOT NULL ${dsd ? 'AND fim > ?' : ''} ORDER BY id DESC LIMIT ?`, ...(dsd ? [dsd, 20] : [20]))) {
    itens.push({ id: `col:${c.id}`, cat: c.status === 'ERRO' ? 'erro' : 'sistema', nivel: c.status === 'ERRO' ? 'erro' : 'info', icone: c.status === 'ERRO' ? '⚠️' : '📥', titulo: `Coleta ${c.tipo} ${c.status === 'OK' ? 'concluída' : c.status.toLowerCase()}`, texto: corta(c.erro || '', 160), link: null, quando: c.fim });
  }
  // Engajamentos que o log do agente não cobre (registrados à mão, ex.: comentários aprovados pelo Isaac)
  for (const e of q(`SELECT id, username, tipo, texto, status, erro, permalink, criado_em FROM engajamentos WHERE erro LIKE 'publicado manualmente%' ${dsd ? 'AND criado_em > ?' : ''} ORDER BY id DESC LIMIT ?`, ...(dsd ? [dsd, lim] : [lim]))) {
    itens.push({ id: `eng:${e.id}`, cat: 'engajamento', nivel: 'info', icone: e.tipo === 'comentario' ? '💭' : '❤️', titulo: `${e.tipo === 'comentario' ? 'Comentário' : 'Curtida'} em @${e.username}`, texto: corta(e.texto, 160), link: e.permalink, quando: e.criado_em });
  }

  itens.sort((a, b) => (b.quando || '').localeCompare(a.quando || ''));
  return itens.slice(0, lim);
}

// Comentários recebidos hoje nos nossos posts e quantos o gestor respondeu hoje (teto do piloto)
function comentariosNossosPosts(c) {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  const inicio = d.toISOString();
  const um = (sql, ...a) => { try { return db.prepare(sql).get(...a).n || 0; } catch { return 0; } };
  return {
    recebidos: um("SELECT COUNT(*) n FROM interacoes WHERE tipo = 'comentario' AND ocorrido_em >= ? AND lower(username) NOT IN ('willprintflow','iwi3dprint')", inicio),
    respondidos: um("SELECT COUNT(*) n FROM engajamentos WHERE tipo = 'resposta_comentario' AND status = 'OK' AND criado_em >= ?", inicio),
    respondidos_max: c.responder_max_dia ?? 20,
    responder_ligado: Number(c.responder_comentarios) === 1,
  };
}

// Situação instantânea: o que o gestor está fazendo agora e os contadores do dia
function agora(status) {
  const c = status.config || {};
  const ocupado = status.ocupado;
  const rotulos = { enviar: 'enviando uma DM', engajar: 'curtindo ou comentando um post', seguir: 'seguindo um lead', monitorar: 'lendo o Direct', prospectar: 'procurando leads novos', followup: 'preparando follow-ups' };
  // Conta errada no Chrome para o agente todo: isso vem antes de qualquer outro estado
  const ce = status.conta_errada;
  const hora = (t) => { try { return new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
  if (ce) {
    return { fazendo: `PARADO: o Chrome está logado em @${ce.username}, e não em @${c.conta} (desde ${hora(ce.desde)}). Troque a conta no Chrome.`, ocupado: false, alerta: true, modo: c.modo, chrome: Boolean(status.navegador && status.navegador.conectado), conta: status.conta_logada || null, lote: null, hoje: { dms: status.enviados_hoje, dms_max: c.max_dia, dms_frio: status.enviados_frio_hoje, teto_frio: status.teto_frio_hoje, replicas: status.replicas_hoje, replicas_max: c.resposta_max_dia, curtidas: status.curtidas_hoje, curtidas_max: c.curtir_max_dia, comentarios: status.comentarios_hoje, comentarios_max: c.comentar_max_dia, seguidos: status.seguidos_hoje, seguidos_max: c.seguir_max_dia, fila: status.fila, ...comentariosNossosPosts(c) } };
  }
  return {
    fazendo: ocupado ? (status.passo || rotulos[ocupado] || ocupado) : (c.modo === 'desligado' ? 'agente desligado' : (status.dentro_da_janela ? 'aguardando o próximo ciclo' : `fora da janela (${c.janela})`)),
    ocupado: Boolean(ocupado),
    modo: c.modo,
    chrome: Boolean(status.navegador && status.navegador.conectado),
    conta: status.conta_logada || null,
    lote: status.lote && status.lote.ativo ? status.lote : null,
    hoje: {
      // teto a frio do dia (max_dia × peso da semana) e réplicas com teto próprio: o medidor não mistura as duas coisas
      dms: status.enviados_hoje, dms_max: c.max_dia, dms_frio: status.enviados_frio_hoje, teto_frio: status.teto_frio_hoje, replicas: status.replicas_hoje, replicas_max: c.resposta_max_dia,
      curtidas: status.curtidas_hoje, curtidas_max: c.curtir_max_dia,
      comentarios: status.comentarios_hoje, comentarios_max: c.comentar_max_dia, seguidos: status.seguidos_hoje, seguidos_max: c.seguir_max_dia, fila: status.fila,
      ...comentariosNossosPosts(c),
    },
  };
}

module.exports = { listar, agora };
