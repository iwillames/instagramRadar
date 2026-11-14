'use strict';
// ============================================================
// Vídeo diário do piloto automático (pedido do Isaac, 17/09/2026)
//  1. atualiza as métricas e escolhe o Reel publicado com mais visualizações nos últimos 30 dias
//  2. a IA escreve um roteiro NOVO na mesma pegada (mesma dor, mesmo estilo, cena diferente) — com supervisor
//  3. gera o vídeo de 10 a 15 s (teste; padrão Kling 3.0 Pro 10 s com som)
//  4. agenda o Instagram no horário fixo e, assim que sair, publica no TikTok
//  5. manda a prévia no Telegram com botão para cancelar antes do horário, e confirma os links no fim
// Só roda com o piloto automático ligado (modo autônomo + video_diario = 1).
// ============================================================
const { db, agora, obterConfig, definirConfig } = require('./db');
const orcamento = require('./orcamento');
const serie = require('./serie_humor');
const lara = require('./lara');
const revisor = require('./revisor_fala');
const musicaLara = require('./musica_lara');

let d = null; // dependências injetadas pelo servidor
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const diaLocal = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
const hojeLocal = () => diaLocal(new Date());
const hm = (s) => { const [h, m] = String(s || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const minutosAgora = () => { const x = new Date(); return x.getHours() * 60 + x.getMinutes(); };
const log = (nivel, texto) => { try { d.agente.registrar(nivel, 'video_diario', texto); } catch { console.log('[video_diario]', texto); } };
const avisar = (texto, opcoes) => { try { return d.telegram.enviar(texto, opcoes).catch(() => {}); } catch { return null; } };
let emExecucao = false;

// Reel campeão de visualizações (publicado há pelo menos 24 h, para comparar com justiça)
function temaCampeao() {
  const desde = new Date(Date.now() - 30 * 86400000).toISOString();
  const maduro = new Date(Date.now() - 24 * 3600000).toISOString();
  // Visualizações somadas das duas redes (TikTok lido pela extensão; sem coleta conta 0)
  const r = db.prepare(`SELECT p.id AS pub_id, p.legenda, p.permalink, p.publicado_em, (COALESCE(m.visualizacoes, 0) + COALESCE(p.tiktok_views, 0)) AS visualizacoes, m.visualizacoes AS visualizacoes_instagram, p.tiktok_views AS visualizacoes_tiktok, m.alcance,
      v.id AS video_id, v.tema, v.prompt_imagem, v.prompt_video,
      (SELECT dor_chave FROM reels_catalogo rc WHERE rc.publicacao_id = p.id OR rc.video_id = v.id OR rc.permalink = p.permalink LIMIT 1) AS dor_chave
    FROM publicacoes p JOIN midias m ON m.id = p.media_id LEFT JOIN videos v ON v.publicacao_id = p.id
    WHERE p.tipo = 'REELS' AND p.status = 'PUBLICADO' AND p.teste IS NULL AND p.publicado_em >= ? AND p.publicado_em <= ? AND m.visualizacoes IS NOT NULL
    ORDER BY (COALESCE(m.visualizacoes, 0) + COALESCE(p.tiktok_views, 0)) DESC LIMIT 1`).get(desde, maduro);
  return r || null;
}

function dorDoCampeao(c) {
  const dores = d.fabrica.listarDores();
  const achada = c.dor_chave ? dores.find((x) => x.chave === c.dor_chave) : null;
  if (achada) return achada;
  const gancho = String(c.legenda || c.tema || '').split('\n').find((l) => l.trim()) || c.tema || 'Reel campeão';
  return { chave: `campeao-${c.pub_id}`, titulo: String(c.tema || gancho).slice(0, 120), frase: gancho.slice(0, 300), evidencias: `Reel #${c.pub_id} com ${c.visualizacoes} visualizações`, resolve_com: null, segmentos: ['geral'] };
}

function horarioPublicacao(cfg) {
  const alvo = new Date(); const min = hm(cfg.video_diario_publicar);
  alvo.setHours(Math.floor(min / 60), min % 60, 0, 0);
  if (alvo.getTime() < Date.now() + 5 * 60000) return new Date(Date.now() + 5 * 60000); // passou do horário: sai em 5 min
  return alvo;
}

async function executar({ forcar = false } = {}) {
  const cfg = d.agente.obterCfg();
  const hoje = hojeLocal();
  if (emExecucao) return { pulado: 'já em execução' };
  if (obterConfig('video_diario_ultimo') === hoje) return { pulado: 'vídeo de hoje já foi feito' };
  // vídeo da Lara segurado pelo ECO e liberado depois pelo Isaac pode já ocupar o horário de hoje (agendarLara)
  if (obterConfig(`video_diario_pub_${hoje}`)) return { pulado: 'já há vídeo diário agendado para hoje' };
  const chaveTent = `video_diario_tentativas_${hoje}`;
  const tentativas = Number(obterConfig(chaveTent) || 0);
  if (!forcar) {
    if (cfg.modo !== 'autonomo' || Number(cfg.video_diario) !== 1) return { pulado: 'piloto ou vídeo diário desligado' };
    const agoraMin = minutosAgora();
    if (agoraMin < hm(cfg.video_diario_hora) || agoraMin > hm(cfg.video_diario_publicar) + 120) return { pulado: 'fora do horário do vídeo diário' };
    // falhou antes de gerar o vídeo? tenta de novo no máximo 3 vezes, com 30 min entre tentativas
    const ultimaTent = Date.parse(obterConfig('video_diario_ultima_tentativa') || 0) || 0;
    if (tentativas >= 3) return { pulado: '3 tentativas hoje; fica para amanhã' };
    if (Date.now() - ultimaTent < 30 * 60000) return { pulado: 'aguardando 30 min para tentar de novo' };
  }
  emExecucao = true;
  definirConfig(chaveTent, String(tentativas + 1));
  definirConfig('video_diario_ultima_tentativa', agora());
  try {
    // Alternância (16/10/2026, o Isaac aprovou a Lara Layer): um dia a influenciadora da marca, no outro o BICO.
    // Desde 17/10 (video_diario_so_lara = 1) é só ela: acabando a fila, o dia fica sem vídeo e o Isaac é avisado.
    const soLara = Number(cfg.video_diario_lara) === 1 && Number(cfg.video_diario_so_lara) === 1;
    const epLara = Number(cfg.video_diario_lara) === 1 && (soLara || obterConfig('video_diario_ultimo_tipo') !== 'lara') ? lara.proximo() : null;
    if (epLara) return await executarLara(epLara, cfg, hoje);
    if (soLara) {
      definirConfig('video_diario_ultimo', hoje);
      log('aviso', 'Vídeo diário só com a Lara, mas a fila de episódios dela acabou: hoje fica sem vídeo.');
      avisar('🎬 <b>Vídeo diário</b>: acabou a fila de episódios da Lara e hoje ficou sem vídeo. Me passe os próximos temas ou volte a alternar com o BICO (video_diario_so_lara = 0).', { essencial: true });
      return { pulado: 'fila da Lara acabou' };
    }
    if (!d.ia.disponivel()) throw new Error('IA indisponível');
    if (!d.hfMcp.conectado()) throw new Error('Higgsfield (MCP) desconectada');
    const modelo = cfg.video_diario_modelo || 'kling3_0_10s';
    const m = d.hfMcp.modeloVideo(modelo);
    const duracao = Number((m.params && m.params.duration) || 10);

    // 1) métricas frescas e tema campeão
    try { await d.coleta.coletarConta(); } catch (e) { log('aviso', `Não consegui atualizar as métricas antes de escolher o tema: ${e.message}`); }
    const episodio = serie.proximo();
    const campeao = temaCampeao() || (episodio ? { visualizacoes: 0, permalink: '', tema: episodio.titulo, legenda: '' } : null);
    if (!campeao) throw new Error('nenhum Reel com visualizações nos últimos 30 dias para usar de referência');
    const doEpisodio = episodio ? serie.paraRoteirista(episodio) : null;
    const dor = doEpisodio ? doEpisodio.dor : dorDoCampeao(campeao);

    // 2) créditos
    let saldo = null; let custo = null;
    try { saldo = (await d.hfMcp.saldo()).creditos; } catch { saldo = null; }
    try { const [img, vid] = await Promise.all([d.hfMcp.custo('generate_image', { model: d.hfMcp.MODELO_IMAGEM, prompt: 'preflight', aspect_ratio: '9:16', quality: 'high' }), d.hfMcp.custo('generate_video', { model: m.modeloId || m.id, prompt: 'preflight', aspect_ratio: '9:16', ...m.params })]); custo = (img.creditos || 0) + (vid.creditos || 0); } catch { custo = null; }
    // Teto do mês: o vídeo diário tem reserva própria até a renovação (src/orcamento.js)
    const orc = await orcamento.checar(d.hfMcp, custo ?? 0, { ehDiario: true });
    if (!orc.ok) { log('aviso', `Vídeo diário adiado pelo orçamento: ${orc.motivo}`); avisar(`💳 <b>Vídeo diário adiado</b>
${esc(orc.motivo)}`); return { pulado: `orçamento: ${orc.motivo}` }; }
    if (episodio) { log('info', `Série de humor: episódio "${episodio.titulo}" (${custo ?? '?'} créditos)`); avisar(`🎬 <b>Vídeo diário</b> começou\nSérie de humor: <b>${esc(episodio.titulo)}</b>\nFala única: “${esc(episodio.fala)}” · ${custo ?? '?'} créditos (saldo ${saldo ?? '?'})`); }
    else log('info', `Tema campeão: "${campeao.tema || dor.titulo}" com ${campeao.visualizacoes} visualizações (${campeao.permalink}); gerando vídeo de ${duracao} s com ${modelo} (${custo ?? '?'} créditos)`);
    if (!episodio) avisar(`🎬 <b>Vídeo diário</b> começou\nTema campeão: <b>${esc(campeao.tema || dor.titulo)}</b> · ${campeao.visualizacoes} visualizações\nNovo vídeo de ${duracao} s na mesma pegada · ${custo ?? '?'} créditos (saldo ${saldo ?? '?'})`);

    // 3) roteiro na mesma pegada, com supervisor (até 2 rodadas)
    const reelsAnteriores = d.fabrica.listarReels();
    const ultimosTemas = db.prepare("SELECT tema FROM videos WHERE tema IS NOT NULL ORDER BY id DESC LIMIT 6").all().map((v) => v.tema).join(' | ');
    const extraCampeao = `MESMA PEGADA do Reel que mais deu visualização (${campeao.visualizacoes} views): mantenha a mesma dor, o mesmo tom e o mesmo estilo visual, mas crie uma CENA NOVA e um gancho diferente.\nSe o campeão tinha diálogo, NÃO copie isso: vale a regra de fala (no máximo uma fala curta, ou nenhuma).\nLegenda do campeão: ${String(campeao.legenda || '').slice(0, 700)}\n${campeao.prompt_imagem ? `Prompt de imagem do campeão (referência de estilo): ${String(campeao.prompt_imagem).slice(0, 700)}` : ''}\n${campeao.prompt_video ? `Prompt de vídeo do campeão (referência de ritmo): ${String(campeao.prompt_video).slice(0, 400)}` : ''}\nNÃO repita tema nem cena dos últimos vídeos (${ultimosTemas}); em especial, chega de "a impressão falhou no final / 99% / espaguete".\n${serie.CONTENCAO}`;
    const extra = doEpisodio ? doEpisodio.extra : extraCampeao;
    let roteiro = null; let correcao = '';
    for (let rodada = 1; rodada <= 2; rodada++) {
      roteiro = await d.ia.redigirRoteiro({ dor, reelsAnteriores, correcao, extra, duracaoSeg: duracao });
      if (String(roteiro.titulo_tiktok || '').length > 150) roteiro.titulo_tiktok = String(roteiro.titulo_tiktok).slice(0, 150);
      let v = null;
      const excecoes = episodio ? `é um episódio da série de humor em animação 3D estilo filme de família, com os personagens BICO e o maker: o estilo animado é o correto (não exija fotorrealismo) e a "cena física" é a da oficina animada; a piada e a fala única ("${episodio.fala}") são fixas.${episodio.cta ? '' : ' Este episódio é de engajamento puro: a legenda NÃO deve ter chamada para o produto nem "Teste grátis".'} Reprove se houver qualquer coisa derretendo, explodindo, caindo, voando ou sendo arrastada.` : '';
      try { v = await d.ia.supervisionarRoteiro({ roteiro, dor, reelsAnteriores, excecoes }); } catch (e) { v = { aprovado: true }; log('aviso', `Supervisor de roteiro FALHOU (roteiro seguiu sem conferência): ${e.message}`); }
      if (v.aprovado) break;
      correcao = [v.sugestao, ...(v.problemas || [])].filter(Boolean).join('; ');
      log('aviso', `Supervisor reprovou o roteiro (rodada ${rodada}): ${correcao.slice(0, 200)}`);
    }

    // 4) vídeo — a partir daqui gasta crédito: marca o dia como feito para nunca gerar dois
    definirConfig('video_diario_ultimo', hoje);
    definirConfig('video_diario_ultimo_tipo', 'bico');
    if (episodio) serie.marcarUsado(episodio.chave, { dia: hoje });
    const videoId = d.criarVideo({ tema: `Diário · ${roteiro.tema}`, prompt_imagem: `${roteiro.prompt_imagem}${roteiro.versao_clara ? ' LIGHT version: white/light-grey background, orange accents.' : ''}`, prompt_video: roteiro.prompt_video, modelo });
    const inicio = Date.now(); let video = null;
    while (Date.now() - inicio < 35 * 60000) {
      await dormir(20000);
      video = d.obterVideo(videoId);
      if (video && video.status !== 'GERANDO') break;
    }
    orcamento.registrarGasto(custo ?? 0);
    if (!video || video.status !== 'PRONTO') throw new Error(`vídeo #${videoId} não ficou pronto (${video ? `${video.status}: ${video.erro || ''}` : 'tempo esgotado'})`);

    // 5) agenda o Instagram e marca para o TikTok logo depois
    const quando = horarioPublicacao(cfg);
    const pub = await d.publicarReelNosDois(videoId, { legenda: roteiro.legenda_instagram, titulo_tiktok: roteiro.titulo_tiktok, agendar_para: quando.toISOString(), publicar_agora: false });
    db.prepare('UPDATE publicacoes SET tiktok_titulo=? WHERE id=?').run(roteiro.titulo_tiktok, pub.id);
    definirConfig(`video_diario_pub_${hoje}`, String(pub.id));
    if (episodio) serie.marcarUsado(episodio.chave, { dia: hoje, video_id: videoId, pub_id: pub.id });
    db.prepare('INSERT OR REPLACE INTO reels_catalogo(chave, dor_chave, permalink, tiktok_publish_id, dor, frase, segmentos, video_id, publicacao_id, criado_em) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(`diario-${videoId}`, dor.chave, null, null, dor.titulo, String(roteiro.gancho || '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/\.$/, ''), JSON.stringify(dor.segmentos || ['geral']), videoId, pub.id, agora());
    log('info', `Vídeo diário #${videoId} pronto e agendado (publicação #${pub.id}) para ${quando.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} no Instagram; TikTok em seguida`);
    const legendaPrevia = `🎬 <b>Vídeo diário pronto</b> · ${esc(roteiro.tema)}\nSai às <b>${quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</b> no Instagram e em seguida no TikTok.\n\n${esc(String(roteiro.legenda_instagram || '').slice(0, 600))}`;
    try { await d.telegram.enviarMidia('video', video.video_url, legendaPrevia.slice(0, 1000), { botoes: [[{ text: '✖️ Cancelar a publicação de hoje', callback_data: `descartar:${pub.id}` }]] }); } catch { /* opcional */ }
    return { ok: true, video: videoId, publicacao: pub.id, horario: quando.toISOString() };
  } catch (e) {
    log('erro', `Vídeo diário falhou: ${e.message}`);
    return { erro: e.message };
  } finally { emExecucao = false; }
}

// Episódio da Lara Layer (src/lara.js). Episódio já gerado entra pronto, sem crédito; os outros saem do quadro feito
// a partir da referência dela (mantém o rosto) e do Wan 2.7. Antes de agendar, o ECO (src/revisor_fala.js) confere
// a fala contra o roteiro (24/10/2026, pedido do Isaac: "só publique após essa verificação"): reprovou → gera de novo
// UMA vez; reprovou outra vez (ou não deu para conferir) → nada é agendado e o Isaac decide no Telegram.
// Aprovado: o mesmo caminho de antes (agenda no horário fixo, prévia com botão de cancelar, TikTok manual depois).
const CUSTO_LARA = 13; // Wan 2.7 de 8 s (12) + quadro (0,25)
const NOVAS_TENTATIVAS = 1;
const logEco = (nivel, texto) => { try { d.agente.registrar(nivel, 'revisor_fala', texto); } catch { console.log('[revisor_fala]', texto); } };

async function executarLara(ep, cfg, hoje) {
  if (!d.hfMcp.conectado()) throw new Error('Higgsfield (MCP) desconectada');
  const marcarDia = () => { definirConfig('video_diario_ultimo', hoje); definirConfig('video_diario_ultimo_tipo', 'lara'); };
  let videoId;
  if (ep.video_url) {
    const r = db.prepare(`INSERT INTO videos(tema, prompt_imagem, prompt_video, modelo, imagem_url, video_url, status, etapa, criado_em, atualizado_em)
      VALUES(?,?,?,?,?,?,'PRONTO',NULL,?,?)`).run(`Lara · ${ep.titulo}`, null, null, 'wan2_7 (MCP)', lara.IMAGEM_URL, ep.video_url, agora(), agora());
    videoId = Number(r.lastInsertRowid);
    marcarDia();
    log('info', `Lara Layer: episódio "${ep.titulo}" (já gerado; sem crédito)`);
  } else {
    // a partir do orçamento aprovado gasta crédito: marca o dia para nunca gerar dois
    const g = await gerarLara(ep, { ehDiario: true, antesDeGastar: () => {
      marcarDia();
      log('info', `Lara Layer: gerando "${ep.titulo}" (~${CUSTO_LARA} créditos)`);
      avisar(`🎬 <b>Vídeo diário</b> começou\nLara Layer: <b>${esc(ep.titulo)}</b> · ~${CUSTO_LARA} créditos`);
    } });
    if (g.pulado) { log('aviso', `Lara adiada pelo orçamento: ${g.pulado}`); avisar(`💳 <b>Vídeo diário (Lara) adiado</b>\n${esc(g.pulado)}`); return { pulado: `orçamento: ${g.pulado}` }; }
    videoId = g.videoId;
  }
  let revisao = await revisarLara(ep, videoId);
  for (let n = 1; !revisao.aprovado && revisao.conferido && n <= NOVAS_TENTATIVAS && ep.cena && ep.video; n++) {
    logEco('aviso', `Reprovei a fala de "${ep.titulo}" (vídeo #${videoId}): ${revisao.problemas.join('; ')}. Gerando de novo.`);
    let g;
    try { g = await gerarLara(ep, { ehDiario: true }); } catch (e) { logEco('erro', `A nova tentativa de "${ep.titulo}" falhou: ${e.message}`); break; }
    if (g.pulado) { logEco('aviso', `Sem crédito para gerar "${ep.titulo}" de novo: ${g.pulado}`); break; }
    videoId = g.videoId;
    revisao = await revisarLara(ep, videoId);
  }
  if (!revisao.aprovado) return segurarLara(ep, videoId, revisao, hoje);
  return agendarLara(ep, videoId, cfg, { revisao });
}

// Gera um episódio (quadro com a referência dela + Wan 2.7) e espera ficar pronto; { pulado } se o orçamento barrar
async function gerarLara(ep, { ehDiario = false, antesDeGastar = null } = {}) {
  const orc = await orcamento.checar(d.hfMcp, CUSTO_LARA, { ehDiario });
  if (!orc.ok) return { pulado: orc.motivo };
  if (antesDeGastar) antesDeGastar();
  const videoId = d.criarVideo({ tema: `Lara · ${ep.titulo}`, prompt_imagem: lara.promptImagem(ep), prompt_video: lara.promptVideo(ep), modelo: lara.MODELO, semIa: true, referencias: [lara.REFERENCIA] });
  const inicio = Date.now(); let v = null;
  while (Date.now() - inicio < 35 * 60000) {
    await dormir(20000);
    v = d.obterVideo(videoId);
    if (v && v.status !== 'GERANDO') break;
  }
  orcamento.registrarGasto(CUSTO_LARA);
  if (!v || v.status !== 'PRONTO') throw new Error(`vídeo da Lara #${videoId} não ficou pronto (${v ? `${v.status}: ${v.erro || ''}` : 'tempo esgotado'})`);
  return { videoId };
}

// Confere a fala e guarda o laudo (os 40 últimos, por vídeo) para o painel e para os botões do Telegram
const revisoes = () => { try { return JSON.parse(obterConfig('lara_revisoes') || '{}'); } catch { return {}; } };
async function revisarLara(ep, videoId) {
  const v = d.obterVideo(videoId);
  const r = await revisor.revisar(lara.falas(ep), v && v.video_url);
  const todas = revisoes();
  todas[videoId] = { chave: ep.chave, em: agora(), aprovado: r.aprovado, conferido: r.conferido, problemas: r.problemas, avisos: r.avisos, disse: r.disse };
  definirConfig('lara_revisoes', JSON.stringify(Object.fromEntries(Object.entries(todas).slice(-40))));
  if (r.aprovado) logEco('info', `Fala de "${ep.titulo}" conferida (vídeo #${videoId}): “${r.disse}”${r.avisos.length ? ` · ${r.avisos.join('; ')}` : ''}`);
  else logEco(r.conferido ? 'aviso' : 'erro', `Fala de "${ep.titulo}" reprovada (vídeo #${videoId}): ${r.problemas.join('; ')}${r.disse ? ` · ela disse “${r.disse}”` : ''}`);
  return r;
}

// Reprovado: nada é agendado. O episódio sai da fila (não gasta de novo amanhã) e o Isaac decide pelos botões.
async function segurarLara(ep, videoId, r, dia) {
  lara.marcarUsado(ep.chave, { dia, video_id: videoId, revisao: 'SEGURADO' });
  definirConfig(`lara_segurado_${videoId}`, JSON.stringify({ chave: ep.chave, dia }));
  log('aviso', `Lara Layer: "${ep.titulo}" (vídeo #${videoId}) segurado pelo ECO; nada agendado`);
  const texto = `🎙 <b>ECO segurou o vídeo da Lara</b> · ${esc(ep.titulo)}
${r.conferido ? 'A fala não bateu com o roteiro' : 'Não consegui conferir a fala'}, então <b>nada foi agendado</b>.

Roteiro: “${esc(r.esperado)}”
Ela disse: “${esc(r.disse || '—')}”
${r.problemas.slice(0, 4).map((p) => `• ${esc(p)}`).join('\n')}`;
  const botoes = [[{ text: '✅ Publicar mesmo assim', callback_data: `lfpub:${videoId}` }]];
  if (ep.cena && ep.video) botoes.push([{ text: `🔁 Gerar de novo (~${CUSTO_LARA} créditos)`, callback_data: `lfnova:${videoId}` }]);
  botoes.push([{ text: '⏭ Pular este episódio', callback_data: `lfpula:${videoId}` }]);
  const v = d.obterVideo(videoId);
  if (v && v.video_url) { try { await d.telegram.enviarMidia('video', v.video_url, texto.slice(0, 1000), { botoes }); } catch { /* opcional */ } }
  else avisar(texto, { botoes });
  return { segurado: true, lara: ep.chave, video: videoId, problemas: r.problemas };
}

// Próximo horário do diário sem outro vídeo diário marcado (hoje, se o dia ainda não tem; senão o dia seguinte livre)
function horarioLivre(cfg) {
  for (let k = 0; k < 7; k++) {
    const x = new Date(Date.now() + k * 86400000);
    const dia = diaLocal(x);
    if (obterConfig(`video_diario_pub_${dia}`)) continue;
    if (k === 0) return { dia, quando: horarioPublicacao(cfg) };
    const min = hm(cfg.video_diario_publicar); x.setHours(Math.floor(min / 60), min % 60, 0, 0);
    return { dia, quando: x };
  }
  throw new Error('os próximos 7 dias já têm vídeo diário agendado');
}

async function agendarLara(ep, videoId, cfg, { revisao = null } = {}) {
  const video = d.obterVideo(videoId);
  const { dia, quando } = horarioLivre(cfg);
  // Música de fundo (25/10/2026): a publicação leva o vídeo com música; o registro do vídeo guarda o original (o do ECO).
  // Com a fala aprovada, o ECO confere de novo com a música; falhou qualquer coisa → sai sem música, com aviso.
  const musica = await musicaLara.comMusica({ videoUrl: video.video_url, nome: `video-${videoId}`, falas: revisao ? lara.falas(ep) : null, hfMcp: d.hfMcp });
  if (musica.erro) log('aviso', `Lara #${videoId} sai sem música: ${musica.erro}`);
  const pub = await d.publicarReelNosDois(videoId, { legenda: ep.legenda, titulo_tiktok: ep.titulo_tiktok, agendar_para: quando.toISOString(), publicar_agora: false });
  db.prepare('UPDATE publicacoes SET tiktok_titulo=? WHERE id=?').run(ep.titulo_tiktok, pub.id);
  if (musica.url) db.prepare('UPDATE publicacoes SET video_url=?, atualizado_em=? WHERE id=?').run(musica.url, agora(), pub.id);
  definirConfig(`video_diario_pub_${dia}`, String(pub.id));
  lara.marcarUsado(ep.chave, { dia, video_id: videoId, pub_id: pub.id, revisao: revisao ? 'APROVADO' : 'LIBERADO_PELO_ISAAC' });
  const quandoTxt = dia === hojeLocal() ? `às <b>${quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</b>` : `em <b>${quando.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</b>`;
  log('info', `Lara Layer #${videoId} pronta e agendada (publicação #${pub.id}) para ${quando.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} no Instagram; TikTok em seguida`);
  const restam = lara.fila().filter((e) => !e.usado).length;
  const eco = revisao ? `🎙 ECO conferiu a fala: “${esc(revisao.disse)}”${revisao.avisos.length ? ` (${esc(revisao.avisos.join('; '))})` : ''}` : '🎙 Liberado por você sem a aprovação do ECO.';
  const som = musica.url ? `🎵 Música de fundo: ${esc(musica.trilha)}` : musica.erro ? `🎵 Saiu sem música: ${esc(musica.erro)}` : '';
  const previa = `🎬 <b>Vídeo diário pronto · Lara Layer</b> · ${esc(ep.titulo)}
Sai ${quandoTxt} no Instagram e em seguida no TikTok.
${eco}${som ? `\n${som}` : ''}
Fila da Lara: ${restam} episódio(s) depois deste${restam <= 2 ? ' ⚠️ hora de escrever os próximos' : ''}.

${esc(String(ep.legenda).slice(0, 480))}`;
  try { await d.telegram.enviarMidia('video', musica.url || video.video_url, previa.slice(0, 1000), { botoes: [[{ text: '✖️ Cancelar esta publicação', callback_data: `descartar:${pub.id}` }]] }); } catch { /* opcional */ }
  return { ok: true, lara: ep.chave, video: videoId, publicacao: pub.id, horario: quando.toISOString(), musica: musica.trilha || null };
}

// Depois que o Instagram publica o vídeo diário, leva ao TikTok e confirma os dois links
async function levarAoTikTok() {
  const pubs = db.prepare(`SELECT p.* FROM publicacoes p WHERE p.status = 'PUBLICADO' AND p.tiktok_status IS NULL AND p.video_url IS NOT NULL
      AND p.id IN (SELECT CAST(valor AS INTEGER) FROM config WHERE chave LIKE 'video_diario_pub_%') LIMIT 2`).all();
  for (const p of pubs) {
    const titulo = String(p.tiktok_titulo || String(p.legenda || '').split('\n').filter(Boolean)[0] || '').slice(0, d.hfMcp.TIKTOK_TITULO_MAX);
    try {
      db.prepare("UPDATE publicacoes SET tiktok_status='PUBLICANDO', atualizado_em=? WHERE id=?").run(agora(), p.id);
      const t = await d.hfMcp.tiktokPublicarVideo({ videoUrl: p.video_url, titulo, musica: 'auto', clima: 'calmo' });
      db.prepare('UPDATE publicacoes SET tiktok_publish_id=?, tiktok_status=?, tiktok_titulo=?, tiktok_musica=?, tiktok_em=?, tiktok_erro=NULL, atualizado_em=? WHERE id=?').run(t.publish_id, t.status, titulo, t.musica, agora(), agora(), p.id);
      log('info', `Vídeo diário (publicação #${p.id}) publicado nos dois: Instagram ${p.permalink} · TikTok ${t.status}`);
      avisar(`✅ <b>Vídeo diário publicado nas duas redes</b>\n📸 Instagram: ${esc(p.permalink || 'publicado')}\n🎵 TikTok: ${esc(t.status)}${t.musica ? ` · ♪ ${esc(t.musica)}` : ''}`);
    } catch (e) {
      if (e && e.precisaHumano && d.tiktokManual) { await d.tiktokManual(p.id); log('info', `Vídeo diário (publicação #${p.id}) no ar no Instagram ${p.permalink}; o TikTok agora exige publicação manual: vídeo e legenda enviados ao Telegram`); continue; }
      db.prepare("UPDATE publicacoes SET tiktok_status='ERRO', tiktok_erro=?, atualizado_em=? WHERE id=?").run(String(e.message).slice(0, 300), agora(), p.id);
      log('erro', `Vídeo diário (publicação #${p.id}) saiu no Instagram mas falhou no TikTok: ${e.message}`);
    }
  }
}

function estado() {
  const cfg = d.agente.obterCfg();
  const hoje = hojeLocal();
  const pubId = obterConfig(`video_diario_pub_${hoje}`);
  return {
    ligado: cfg.modo === 'autonomo' && Number(cfg.video_diario) === 1,
    hora_geracao: cfg.video_diario_hora, hora_publicacao: cfg.video_diario_publicar, modelo: cfg.video_diario_modelo,
    feito_hoje: obterConfig('video_diario_ultimo') === hoje, em_execucao: emExecucao,
    publicacao_hoje: pubId ? d.obterPublicacao(pubId) : null,
    campeao: temaCampeao(),
    serie: { proximo: serie.proximo(), fila: serie.fila() },
    lara: { ligada: Number(cfg.video_diario_lara) === 1, so_ela: Number(cfg.video_diario_lara) === 1 && Number(cfg.video_diario_so_lara) === 1,
      vez_dela: Number(cfg.video_diario_lara) === 1 && (Number(cfg.video_diario_so_lara) === 1 || obterConfig('video_diario_ultimo_tipo') !== 'lara'), proximo: lara.proximo(), fila: lara.fila(),
      revisoes: Object.entries(revisoes()).slice(-10).reverse().map(([video, r]) => ({ video: Number(video), ...r })), musica: musicaLara.estado() },
    revisor: revisor.estado(),
  };
}

function registrarTelegram() {
  const tg = d.telegram;
  if (!tg || !tg.registrarComando) return;
  tg.registrarComando('orcamento', async ({ chatId }) => {
    const e = await orcamento.estado(d.hfMcp);
    const linhas = [
      '💳 <b>Orçamento de créditos</b>',
      `Saldo: <b>${e.saldo ?? '?'}</b> · renova dia ${e.dia_renovacao} (faltam ${e.dias_ate_renovacao} dias)`,
      `Média para fechar o mês: <b>${e.media_por_dia ?? '?'}</b>/dia`,
      `Reservado para os vídeos diários: ${e.reservado_para_diarios} (${e.custo_diario} × ${e.dias_ate_renovacao - 1})`,
      `Livre para extras hoje: <b>${e.disponivel_hoje ?? '?'}</b> (reserva mínima ${e.reserva_minima})`,
      `Gasto de hoje: ${orcamento.gastoHoje()}`,
    ];
    return d.telegram.enviar(linhas.join('\n'), { chatId });
  }, { ajuda: 'saldo, teto do dia e quanto falta para a renovação', secao: 'Criar conteúdo' });

  tg.registrarComando('serie', async ({ chatId }) => {
    const p = serie.placar({ dias: 30 });
    const eps = p.episodios.slice(0, 8).map((e) => `• ${esc(String(e.tema || '').replace(/^Diário · /, '').slice(0, 38))}: alcance <b>${e.alcance ?? '?'}</b> · ${e.visualizacoes ?? '?'} views (${e.reassistidas ?? '?'}×) · ♥${e.curtidas || 0} 💬${e.comentarios || 0}${e.tiktok_views != null ? ` · TikTok ${e.tiktok_views}` : ''}`);
    const linhas = ['🎭 <b>Placar da série de humor</b> (30 dias)', ...eps, '', `Média da série: alcance <b>${p.media_serie.alcance}</b> · ${p.media_serie.visualizacoes} views · ${p.media_serie.interacoes} interações`, `Média dos outros ${p.outros_reels} Reels: alcance ${p.media_outros.alcance} · ${p.media_outros.visualizacoes} views`, `Seguidores no período: ${p.seguidores.ganho_no_periodo == null ? '?' : (p.seguidores.ganho_no_periodo >= 0 ? '+' : '') + p.seguidores.ganho_no_periodo}`, `Fila: ${p.fila_restante} episódio(s) · próximo: ${esc(p.proximo || 'acabou')}`];
    return d.telegram.enviar(linhas.join('\n'), { chatId });
  }, { ajuda: 'placar da série de humor: alcance, views e seguidores por episódio', secao: 'Relatórios' });

  tg.registrarComando('video_diario', async ({ chatId }) => {
    const e = estado();
    const c = e.campeao;
    const p = e.publicacao_hoje;
    return tg.enviar([
      '🎬 <b>Vídeo diário</b>',
      `Situação: ${e.ligado ? '🟢 ligado no piloto' : '⚪ desligado'} · gera às ${esc(e.hora_geracao)} e publica às ${esc(e.hora_publicacao)} · modelo ${esc(e.modelo)}`,
      c ? `Tema campeão agora: <b>${esc(c.tema || String(c.legenda || '').split('\n')[0])}</b> · ${c.visualizacoes} visualizações` : 'Ainda não há Reel com visualizações para usar de referência.',
      e.em_execucao ? '⏳ Gerando agora…' : (e.feito_hoje ? `✅ Hoje já foi feito${p ? `: publicação #${p.id} · ${esc(p.status)}${p.permalink ? ` · ${esc(p.permalink)}` : ''}${p.tiktok_status ? ` · TikTok ${esc(p.tiktok_status)}` : ''}` : ''}` : '⏱ Hoje ainda não foi feito.'),
      '',
      'Gerar o de hoje agora: /video_diario_agora',
    ].join('\n'), { chatId });
  }, { ajuda: 'situação do vídeo diário do piloto', secao: 'Criar conteúdo' });
  tg.registrarComando('video_diario_agora', async ({ chatId }) => {
    if (obterConfig('video_diario_ultimo') === hojeLocal()) return tg.enviar('O vídeo diário de hoje já foi feito. Veja /video_diario.', { chatId });
    const c = temaCampeao();
    const l = estado().lara;
    const tema = l.vez_dela && l.proximo ? `Lara Layer: <b>${esc(l.proximo.titulo)}</b>` : `Tema campeão: <b>${esc(c ? (c.tema || String(c.legenda || '').split('\n')[0]) : '?')}</b>${c ? ` · ${c.visualizacoes} visualizações` : ''}`;
    return tg.pedirConfirmacao(`🎬 Gerar agora o vídeo diário?\n${tema}\nVídeo de 8 a 10 s, publicado às ${esc(d.agente.obterCfg().video_diario_publicar)} no Instagram e depois no TikTok (se já passou do horário, sai em 5 min).`, async () => {
      tg.enviar('▶️ Vídeo diário iniciado. Te mando a prévia quando ficar pronto.', { chatId });
      executar({ forcar: true }).then((r) => { if (r && r.erro) tg.enviar(`⚠️ Vídeo diário falhou: ${esc(r.erro)}`, { chatId }); });
    }, { chatId, rotulo: 'Gerar agora' });
  }, { ajuda: 'gera já o vídeo diário (com confirmação)', secao: 'Criar conteúdo' });

  // Botões do vídeo da Lara segurado pelo ECO (segurarLara). Cada vídeo segurado vale uma decisão só.
  const segurado = (videoId) => { try { return JSON.parse(obterConfig(`lara_segurado_${videoId}`) || 'null'); } catch { return null; } };
  const decidir = (fn) => async ({ chatId, valor }) => {
    const id = Number(valor);
    const s = segurado(id);
    const ep = s && lara.EPISODIOS.find((e) => e.chave === s.chave);
    if (!ep) return tg.enviar('Esse vídeo da Lara não está mais segurado (já foi decidido).', { chatId });
    return fn({ chatId, id, s, ep });
  };
  tg.registrarCallback('lfpub', decidir(async ({ chatId, id, s, ep }) => {
    definirConfig(`lara_segurado_${id}`, null);
    logEco('info', `O Isaac liberou "${ep.titulo}" (vídeo #${id}) sem a aprovação do ECO`);
    let r;
    try { r = await agendarLara(ep, id, d.agente.obterCfg()); } catch (e) { definirConfig(`lara_segurado_${id}`, JSON.stringify(s)); throw e; }
    return tg.enviar(`✅ "${esc(ep.titulo)}" liberado: publicação #${r.publicacao} agendada (a prévia com o botão de cancelar veio acima).`, { chatId });
  }));
  tg.registrarCallback('lfpula', decidir(async ({ chatId, id, s, ep }) => {
    definirConfig(`lara_segurado_${id}`, null);
    lara.marcarUsado(ep.chave, { dia: s.dia, video_id: id, revisao: 'PULADO' });
    logEco('info', `O Isaac pulou "${ep.titulo}" (vídeo #${id})`);
    return tg.enviar(`⏭ "${esc(ep.titulo)}" pulado. O próximo vídeo diário segue com o episódio seguinte da fila.`, { chatId });
  }));
  let refazendo = false;
  tg.registrarCallback('lfnova', decidir(async ({ chatId, id, s, ep }) => {
    if (!ep.cena || !ep.video) return tg.enviar(`"${esc(ep.titulo)}" não tem roteiro de cena para gerar de novo: publique mesmo assim ou pule.`, { chatId });
    if (refazendo) return tg.enviar('Já estou gerando outro vídeo da Lara; espere o resultado.', { chatId });
    definirConfig(`lara_segurado_${id}`, null);
    refazendo = true;
    (async () => {
      const g = await gerarLara(ep);
      if (g.pulado) { definirConfig(`lara_segurado_${id}`, JSON.stringify(s)); return tg.enviar(`💳 Não gerei de novo: ${esc(g.pulado)}. O vídeo #${id} continua segurado (os botões dele seguem valendo).`, { chatId }); }
      const revisao = await revisarLara(ep, g.videoId);
      if (revisao.aprovado) return agendarLara(ep, g.videoId, d.agente.obterCfg(), { revisao });
      return segurarLara(ep, g.videoId, revisao, s.dia);
    })().catch((e) => {
      definirConfig(`lara_segurado_${id}`, JSON.stringify(s));
      logEco('erro', `Gerar de novo "${ep.titulo}" falhou: ${e.message}`);
      tg.enviar(`⚠️ Gerar de novo falhou: ${esc(e.message)}. O vídeo #${id} continua segurado.`, { chatId });
    }).finally(() => { refazendo = false; });
    return tg.enviar(`🔁 Gerando "${esc(ep.titulo)}" de novo (~${CUSTO_LARA} créditos). O ECO confere a fala e te mando o resultado.`, { chatId });
  }));
}

function iniciar(deps) {
  d = deps;
  registrarTelegram();
  setInterval(() => {
    executar().catch((e) => log('erro', `Vídeo diário: ${e.message}`));
    levarAoTikTok().catch((e) => log('erro', `Vídeo diário (TikTok): ${e.message}`));
  }, 60000).unref();
}

// Episódio da Lara gerado ANTES do dia (16/10/2026, pedido do Isaac: testar o caminho e conferir a fala antes da estreia).
// Mesmo quadro com a referência dela + Wan 2.7 do diário; pronto, o vídeo fica em lara_prontos e o diário usa ele no dia
// sem gastar de novo. Vai ao Telegram com a fala roteirizada para o Isaac ouvir e conferir. Nada é publicado aqui.
let antecipando = null;
async function anteciparLara(chave) {
  const ep = lara.EPISODIOS.find((e) => e.chave === chave);
  if (!ep) throw new Error(`episódio "${chave}" não existe`);
  if (ep.video_url || lara.prontos()[chave]) throw new Error(`"${ep.titulo}" já tem vídeo pronto`);
  if (antecipando) throw new Error(`já estou gerando "${antecipando}"`);
  if (!d.hfMcp.conectado()) throw new Error('Higgsfield (MCP) desconectada');
  const custo = 13; // Wan 2.7 de 8 s (12) + quadro
  const orc = await orcamento.checar(d.hfMcp, custo);
  if (!orc.ok) throw new Error(`orçamento: ${orc.motivo}`);
  antecipando = ep.titulo;
  const videoId = d.criarVideo({ tema: `Lara · ${ep.titulo}`, prompt_imagem: lara.promptImagem(ep), prompt_video: lara.promptVideo(ep), modelo: lara.MODELO, semIa: true, referencias: [lara.REFERENCIA] });
  log('info', `Lara Layer: gerando "${ep.titulo}" antes do dia (~${custo} créditos, vídeo #${videoId})`);
  (async () => {
    let v = null; const inicio = Date.now();
    while (Date.now() - inicio < 35 * 60000) { await dormir(20000); v = d.obterVideo(videoId); if (v && v.status !== 'GERANDO') break; }
    orcamento.registrarGasto(custo);
    if (!v || v.status !== 'PRONTO') {
      log('erro', `Lara Layer: "${ep.titulo}" antecipado não ficou pronto (${v ? `${v.status}: ${v.erro || ''}` : 'tempo esgotado'})`);
      avisar(`⚠️ <b>Lara Layer</b>: o episódio "${esc(ep.titulo)}" não ficou pronto (${esc(v ? v.erro || v.status : 'tempo esgotado')}).`);
      return;
    }
    // ECO confere já aqui: vídeo reprovado não é guardado (no dia dele o diário gera de novo e confere outra vez)
    const r = await revisarLara(ep, videoId);
    if (r.aprovado) {
      lara.guardarPronto(chave, { video_url: v.video_url, video_id: videoId });
      log('info', `Lara Layer: "${ep.titulo}" pronto e guardado para o dia dele (vídeo #${videoId})`);
    } else log('aviso', `Lara Layer: "${ep.titulo}" antecipado reprovado pelo ECO; não guardei (vídeo #${videoId})`);
    const laudo = r.aprovado
      ? `🎙 ECO conferiu a fala: “${esc(r.disse)}”${r.avisos.length ? ` (${esc(r.avisos.join('; '))})` : ''}\n\nFica guardado para o dia dele; nada foi publicado. O sotaque o ECO não mede: confere com o som ligado.`
      : `🎙 <b>ECO reprovou a fala</b>\nRoteiro: “${esc(r.esperado)}”\nEla disse: “${esc(r.disse || '—')}”\n${r.problemas.slice(0, 4).map((p) => `• ${esc(p)}`).join('\n')}\n\nNão guardei: no dia dele o diário gera de novo e o ECO confere outra vez.`;
    try { await d.telegram.enviarMidia('video', v.video_url, `🎬 <b>Lara Layer · episódio antecipado</b>\n${esc(ep.titulo)}\n\n${laudo}`.slice(0, 1000), { essencial: true }); } catch { /* opcional */ }
  })().catch((e) => log('erro', `Lara Layer antecipada: ${e.message}`)).finally(() => { antecipando = null; });
  return { ok: true, chave, video: videoId, custo };
}

// Dry-run do ECO (POST /api/lara/revisar): confere a fala de um vídeo contra o roteiro do episódio, sem agendar nem guardar
async function conferirFala({ chave, video_id, video_url } = {}) {
  const ep = lara.EPISODIOS.find((e) => e.chave === chave);
  if (!ep) throw new Error(`episódio "${chave}" não existe`);
  const pronto = lara.prontos()[chave];
  const url = video_url || (video_id ? (d.obterVideo(video_id) || {}).video_url : null) || (pronto && pronto.video_url) || ep.video_url || null;
  return { chave, video_url: url, ...(await revisor.revisar(lara.falas(ep), url)) };
}
// Teste da música de fundo num vídeo da Lara: simular = só o arquivo local; sem simular sobe e o ECO confere com a
// música (nada é agendado). O rodízio de trechos só anda no caminho de verdade (sem simular).
async function testarMusica({ chave, video_id, video_url, simular = true } = {}) {
  const ep = chave ? lara.EPISODIOS.find((e) => e.chave === chave) : null;
  if (chave && !ep) throw new Error(`episódio "${chave}" não existe`);
  const pronto = chave ? lara.prontos()[chave] : null;
  const url = video_url || (video_id ? (d.obterVideo(video_id) || {}).video_url : null) || (pronto && pronto.video_url) || (ep && ep.video_url) || null;
  if (!url) throw new Error('informe video_url, video_id ou a chave de um episódio com vídeo');
  return { chave, video_url: url, ...(await musicaLara.comMusica({ videoUrl: url, nome: `teste-${chave || video_id || 'url'}`, falas: ep && !simular ? lara.falas(ep) : null, hfMcp: d.hfMcp, simular })) };
}

module.exports = { iniciar, executar, estado, temaCampeao, anteciparLara, conferirFala, testarMusica };
