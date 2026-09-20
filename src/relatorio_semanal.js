'use strict';
// ============================================================
// Relatório semanal no Telegram (domingo 20:00; também /relatorio_semanal): o que rodou,
// o que rendeu nas duas redes, créditos gastos e o plano da semana. Pedido do Isaac, 18/09/2026.
// Só lê o banco; números vêm de consultas feitas na hora.
// ============================================================
const { db, obterConfig } = require('./db');
const orcamento = require('./orcamento');
const funilMod = require('./funil');

let d = null;
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const um = (sql, ...a) => { try { return db.prepare(sql).get(...a) || {}; } catch { return {}; } };
const todos = (sql, ...a) => { try { return db.prepare(sql).all(...a); } catch { return []; } };
const sinal = (n) => (n == null ? '?' : (n >= 0 ? `+${n}` : String(n)));

function dados(dias = 7) {
  const desde = new Date(Date.now() - dias * 86400000).toISOString();
  const dmsEnviadas = um("SELECT COUNT(*) n FROM envios WHERE status = 'ENVIADO' AND enviado_em >= ?", desde).n || 0;
  const abordagens = um("SELECT COUNT(*) n FROM envios WHERE status = 'ENVIADO' AND tipo = 'abordagem' AND enviado_em >= ?", desde).n || 0;
  const respostas = um("SELECT COUNT(DISTINCT lead_id) n FROM lead_historico WHERE tipo = 'resposta' AND criado_em >= ?", desde).n || 0;
  const leadsNovos = um('SELECT COUNT(*) n FROM leads WHERE criado_em >= ?', desde).n || 0;
  const quentes = um("SELECT COUNT(*) n FROM leads WHERE status IN ('RESPONDEU','TRIAL','CLIENTE') AND atualizado_em >= ?", desde).n || 0;
  const eng = um("SELECT SUM(tipo='curtida') curtidas, SUM(tipo='comentario') comentarios, SUM(tipo='resposta_comentario') respostas FROM engajamentos WHERE status='OK' AND criado_em >= ?", desde);
  const seguidos = um('SELECT COUNT(*) n FROM leads WHERE seguido_em >= ?', desde).n || 0;
  // Instagram: seguidores no início e no fim da semana
  const igFim = um('SELECT seguidores, data FROM conta_snapshots ORDER BY data DESC LIMIT 1');
  // sem snapshot de 7 dias atrás (conta nova no Radar), compara com o mais antigo que houver
  const igIni = um('SELECT seguidores, data FROM conta_snapshots WHERE data <= ? AND seguidores IS NOT NULL ORDER BY data DESC LIMIT 1', desde.slice(0, 10)).seguidores != null
    ? um('SELECT seguidores, data FROM conta_snapshots WHERE data <= ? AND seguidores IS NOT NULL ORDER BY data DESC LIMIT 1', desde.slice(0, 10))
    : um('SELECT seguidores, data FROM conta_snapshots WHERE seguidores IS NOT NULL ORDER BY data ASC LIMIT 1');
  const ttFim = um('SELECT seguidores, curtidas_total, coletado_em FROM tiktok_conta WHERE seguidores IS NOT NULL ORDER BY id DESC LIMIT 1');
  const ttIni = um('SELECT seguidores FROM tiktok_conta WHERE seguidores IS NOT NULL AND coletado_em <= ? ORDER BY id DESC LIMIT 1', desde).seguidores != null
    ? um('SELECT seguidores FROM tiktok_conta WHERE seguidores IS NOT NULL AND coletado_em <= ? ORDER BY id DESC LIMIT 1', desde)
    : um('SELECT seguidores FROM tiktok_conta WHERE seguidores IS NOT NULL ORDER BY id ASC LIMIT 1');
  const pubs = todos(`SELECT p.id, p.tipo, p.permalink, p.publicado_em, substr(p.legenda, 1, 70) gancho, m.visualizacoes ig_views, p.tiktok_views, p.tiktok_status
    FROM publicacoes p LEFT JOIN midias m ON m.id = p.media_id WHERE p.status = 'PUBLICADO' AND p.publicado_em >= ?
    ORDER BY (COALESCE(m.visualizacoes, 0) + COALESCE(p.tiktok_views, 0)) DESC`, desde);
  const gastos = todos("SELECT chave, valor FROM config WHERE chave LIKE 'orcamento_gasto_%' AND substr(chave, 16) >= ?", desde.slice(0, 10))
    .reduce((s, r) => s + (Number(r.valor) || 0), 0);
  return { dias, dmsEnviadas, abordagens, respostas, leadsNovos, quentes, curtidas: eng.curtidas || 0, comentarios: eng.comentarios || 0, respostasComentarios: eng.respostas || 0, seguidos,
    ig: { agora: igFim.seguidores ?? null, delta: igFim.seguidores != null && igIni.seguidores != null ? igFim.seguidores - igIni.seguidores : null },
    tt: { agora: ttFim.seguidores ?? null, delta: ttFim.seguidores != null && ttIni.seguidores != null ? ttFim.seguidores - ttIni.seguidores : null, curtidas: ttFim.curtidas_total ?? null },
    pubs, gastos };
}

async function montar() {
  const x = dados(7);
  const orc = await orcamento.estado(d.hfMcp);
  const cfg = d.agente.obterCfg();
  const top = x.pubs.slice(0, 3).map((p, i) => `${i + 1}. ${esc(String(p.gancho || '').replace(/\n/g, ' '))}… · IG ${p.ig_views ?? '?'} · TikTok ${p.tiktok_views ?? '?'}`);
  const semRender = x.pubs.filter((p) => (p.ig_views || 0) + (p.tiktok_views || 0) < 30).length;
  const linhas = [
    '📊 <b>Relatório da semana · Radar WilPrintFlow</b>',
    '',
    '<b>Prospecção</b>',
    `✉️ DMs enviadas: <b>${x.dmsEnviadas}</b> (${x.abordagens} abordagens) · 💬 leads que responderam: <b>${x.respostas}</b>`,
    `🔎 leads novos: ${x.leadsNovos} · 🔥 em conversa/trial/cliente: ${x.quentes}`,
    `❤️ ${x.curtidas} curtidas · 💭 ${x.comentarios} comentários · ➕ ${x.seguidos} seguidos · ↩️ ${x.respostasComentarios} respostas nos nossos posts`,
    '',
    '<b>Funil (30 dias)</b>',
    funilMod.funil({ dias: 30 }).etapas.map((e) => `${e.nome} ${e.n}${e.taxa === null ? '' : ` (${e.taxa}%)`}`).join(' → '),
    `🧪 Teste A/B: ${funilMod.testeAB().leitura}`,
    (() => { const c = funilMod.cadastrosApp({ dias: 7 }); return c ? `🆕 Cadastros reais no app (7 dias): <b>${c.total}</b> <i>(contagem de ${new Date(c.atualizado_em).toLocaleDateString('pt-BR')}; origem não identificada)</i>` : ''; })(),
    '',
    '<b>Audiência</b>',
    `📸 Instagram: <b>${x.ig.agora ?? '?'}</b> seguidores (${sinal(x.ig.delta)} na semana)`,
    `🎵 TikTok: <b>${x.tt.agora ?? '?'}</b> seguidores (${sinal(x.tt.delta)} na semana) · ${x.tt.curtidas ?? '?'} curtidas no total`,
    '',
    `<b>Conteúdo</b> · ${x.pubs.length} publicação(ões) na semana`,
    ...(top.length ? top : ['nenhuma publicação nos últimos 7 dias']),
    semRender ? `⚠️ ${semRender} publicação(ões) com menos de 30 visualizações somadas` : '',
    (() => { try { const p = require('./serie_humor').placar({ dias: 7 }); return p.episodios.length ? `🎭 Série de humor: ${p.episodios.length} episódio(s), alcance médio <b>${p.media_serie.alcance}</b> contra ${p.media_outros.alcance} dos outros Reels · fila com ${p.fila_restante}` : ''; } catch { return ''; } })(),
    '',
    '<b>Créditos</b>',
    `💳 gastos na semana: <b>${x.gastos}</b> · saldo ${orc.saldo ?? '?'} · renova dia ${orc.dia_renovacao} (faltam ${orc.dias_ate_renovacao} dias, média ${orc.media_por_dia ?? '?'}/dia)`,
    '',
    '<b>Plano da próxima semana</b>',
    `🎬 vídeo diário ${cfg.video_diario_publicar} (${cfg.video_diario_modelo}) · 🎯 TikTok Negócio ter/qui 12:30 e sáb 11:00 · ${Number(cfg.tiktok_negocio) === 1 ? 'ligado' : 'desligado'}`,
    `✉️ até ${cfg.max_dia} DMs/dia · ❤️ ${cfg.curtir_max_dia} curtidas · 💭 ${cfg.comentar_max_dia} comentários · ➕ ${cfg.seguir_max_dia} follows · janela ${cfg.janela}`,
  ].filter((l) => l !== '');
  return linhas.join('\n');
}

async function enviar(chatId = null) {
  const texto = await montar();
  try { d.agente.registrar('info', 'relatorio', 'Relatório semanal enviado ao Telegram'); } catch { /* ignora */ }
  return d.telegram.enviar(texto, chatId ? { chatId } : undefined);
}

function iniciar(deps) {
  d = deps;
  d.telegram.registrarComando('funil', ({ chatId }) => {
    const f = funilMod.funil({ dias: 30 }); const ab = funilMod.testeAB();
    const linhas = ['▽ <b>Funil do Direct · 30 dias</b>', ...f.etapas.map((e) => `${esc(e.nome)}: <b>${e.n}</b>${e.taxa === null ? '' : ` · ${e.taxa}% da etapa anterior`}`), '', '🧪 <b>Teste A/B de abertura</b>', esc(ab.leitura), ...ab.variantes.map((v) => `${esc(v.variante)}: ${v.enviadas} enviadas · ${v.responderam || 0} responderam · <b>${v.taxa}%</b>`), '', ...(f.em_conversa.slice(0, 8).map((l) => `💬 @${esc(l.username)} · ${esc(l.status)}${l.recebeu_link ? ' · recebeu o link' : ''}`))];
    return d.telegram.enviar(linhas.join('\n'), { chatId });
  }, { ajuda: 'funil do Direct (abordados → clientes) e resultado do teste A/B', secao: 'Relatórios' });
  d.telegram.registrarComando('relatorio_semanal', ({ chatId }) => enviar(chatId), { ajuda: 'relatório da semana (prospecção, audiência, conteúdo, créditos, plano)', secao: 'Relatórios' });
  setInterval(() => {
    const x = new Date();
    if (x.getDay() === 0 && x.getHours() === 20 && x.getMinutes() === 0) enviar().catch((e) => { try { d.agente.registrar('erro', 'relatorio', `Relatório semanal: ${e.message}`); } catch { /* ignora */ } });
  }, 60000).unref();
}

module.exports = { iniciar, montar, dados };
