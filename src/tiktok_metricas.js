'use strict';
// ============================================================
// Métricas do TikTok (pedido do Isaac, 18/09/2026): a extensão lê o perfil PÚBLICO da nossa conta
// numa aba própria (só leitura, nunca mexe na sessão) e traz as visualizações de cada vídeo.
// Cada vídeo é casado com a publicação do Radar pelo título usado no TikTok; assim o vídeo diário
// escolhe o "campeão" somando Instagram + TikTok, e o Telegram/painel mostram o que rende lá.
// ============================================================
const { db, agora, obterConfig } = require('./db');
const navegador = require('./navegador');

let d = null;
const log = (nivel, texto) => { try { d.agente.registrar(nivel, 'tiktok', texto); } catch { console.log('[tiktok]', texto); } };
const usuario = () => String(obterConfig('tiktok_usuario') || 'iwilprintflow').replace(/^@/, '');
const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
let emExecucao = false;
let ultimaColeta = 0;

// Casa cada vídeo do TikTok com a publicação do Radar: as 6 primeiras palavras do título publicado aparecem na descrição
function casarPublicacoes() {
  const pubs = db.prepare("SELECT id, tiktok_titulo, legenda, tiktok_em FROM publicacoes WHERE tiktok_status = 'PUBLISH_COMPLETE' AND tiktok_video_id IS NULL").all();
  const livres = db.prepare('SELECT video_id, descricao, visualizacoes FROM tiktok_metricas WHERE publicacao_id IS NULL').all();
  let casados = 0;
  for (const p of pubs) {
    // Do mais específico (12 palavras) ao mais curto (6): dois vídeos podem começar com a mesma frase
    const palavras = norm(p.tiktok_titulo || String(p.legenda || '').split('\n')[0]).split(' ');
    let alvo = null;
    for (const n of [12, 9, 6]) {
      const chave = palavras.slice(0, n).join(' ');
      if (chave.length < 12) break;
      const cands = livres.filter((v) => norm(v.descricao).includes(chave));
      if (cands.length === 1) { alvo = cands[0]; break; }
    }
    if (!alvo) continue;
    db.prepare('UPDATE tiktok_metricas SET publicacao_id=? WHERE video_id=?').run(p.id, alvo.video_id);
    db.prepare('UPDATE publicacoes SET tiktok_video_id=?, tiktok_views=?, tiktok_views_em=? WHERE id=?').run(alvo.video_id, alvo.visualizacoes, agora(), p.id);
    livres.splice(livres.indexOf(alvo), 1); casados++;
  }
  return casados;
}

async function coletar({ origem = 'agendador' } = {}) {
  if (emExecucao) return { pulado: 'já em execução' };
  emExecucao = true;
  try {
    const perfil = await navegador.tiktokPerfil(usuario());
    if (!perfil || !Array.isArray(perfil.videos) || !perfil.videos.length) throw new Error('perfil sem vídeos legíveis');
    const t = agora();
    const up = db.prepare(`INSERT INTO tiktok_metricas(video_id, url, descricao, visualizacoes, fixado, primeira_coleta, coletado_em) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(video_id) DO UPDATE SET url=excluded.url, descricao=CASE WHEN excluded.descricao <> '' THEN excluded.descricao ELSE tiktok_metricas.descricao END,
        visualizacoes=COALESCE(excluded.visualizacoes, tiktok_metricas.visualizacoes), fixado=excluded.fixado, coletado_em=excluded.coletado_em`);
    for (const v of perfil.videos) up.run(v.video_id, v.url, v.descricao || '', v.visualizacoes, v.fixado ? 1 : 0, t, t);
    db.prepare('INSERT INTO tiktok_conta(usuario, seguidores, curtidas_total, videos, coletado_em) VALUES(?,?,?,?,?)').run(perfil.usuario || usuario(), perfil.seguidores, perfil.curtidas_total, perfil.videos.length, t);
    // atualiza as views das publicações já casadas e tenta casar as novas
    db.prepare(`UPDATE publicacoes SET tiktok_views = (SELECT visualizacoes FROM tiktok_metricas m WHERE m.video_id = publicacoes.tiktok_video_id), tiktok_views_em = ? WHERE tiktok_video_id IS NOT NULL`).run(t);
    const casados = casarPublicacoes();
    ultimaColeta = Date.now();
    const total = perfil.videos.reduce((s, v) => s + (v.visualizacoes || 0), 0);
    log('info', `TikTok @${perfil.usuario || usuario()}: ${perfil.videos.length} vídeos, ${total} visualizações no total, ${perfil.seguidores ?? '?'} seguidores${casados ? `, ${casados} vídeo(s) casado(s) com publicações` : ''} (${origem})`);
    return { ok: true, videos: perfil.videos.length, total, seguidores: perfil.seguidores, casados };
  } catch (e) {
    log('aviso', `TikTok: não consegui ler as métricas (${e.message})`);
    return { erro: e.message };
  } finally { emExecucao = false; }
}

function resumo() {
  const conta = db.prepare('SELECT * FROM tiktok_conta WHERE seguidores IS NOT NULL ORDER BY id DESC LIMIT 1').get() || null;
  const anterior = db.prepare("SELECT * FROM tiktok_conta WHERE coletado_em < datetime('now', '-1 day') ORDER BY id DESC LIMIT 1").get() || null;
  const videos = db.prepare(`SELECT m.*, p.id AS pub_id, p.permalink AS instagram_permalink FROM tiktok_metricas m LEFT JOIN publicacoes p ON p.id = m.publicacao_id ORDER BY m.visualizacoes DESC`).all();
  return { usuario: usuario(), conta, seguidores_24h: conta && anterior && conta.seguidores != null && anterior.seguidores != null ? conta.seguidores - anterior.seguidores : null, ultima_coleta: conta ? conta.coletado_em : null, videos };
}

function registrarTelegram() {
  d.telegram.registrarComando('tiktok_metricas', async ({ chatId }) => {
    if (Date.now() - ultimaColeta > 6 * 3600000) await coletar({ origem: 'telegram' });
    const r = resumo();
    const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const top = r.videos.slice(0, 5).map((v, i) => `${i + 1}. ${v.visualizacoes ?? '?'} views · ${esc((v.descricao || '').slice(0, 60))}${v.pub_id ? ` <i>(#${v.pub_id})</i>` : ''}`);
    return d.telegram.enviar([`🎵 <b>TikTok @${esc(r.usuario)}</b>`, r.conta ? `Seguidores: <b>${r.conta.seguidores ?? '?'}</b>${r.seguidores_24h != null ? ` (${r.seguidores_24h >= 0 ? '+' : ''}${r.seguidores_24h} em 24 h)` : ''} · vídeos: ${r.conta.videos}` : 'Ainda sem coleta', 'Mais vistos:', ...top].join('\n'), { chatId });
  }, { ajuda: 'seguidores e vídeos mais vistos no TikTok', secao: 'Relatórios' });
}

// UMA leitura por dia, 18:05 (antes de o vídeo diário escolher o tema). Cargas repetidas do perfil fazem o TikTok
// responder "Algo deu errado" na grade e mostrar checagem anti-robô (18/09: 8 cargas em 30 min); /tiktok_metricas no Telegram só relê se a última leitura tiver mais de 6 h
function iniciar(deps) {
  d = deps;
  registrarTelegram();
  setInterval(() => {
    const x = new Date();
    if (x.getHours() === 18 && x.getMinutes() === 5) coletar().catch(() => {});
  }, 60000).unref();
}

module.exports = { iniciar, coletar, resumo };
