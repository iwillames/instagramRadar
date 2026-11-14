'use strict';
// ============================================================
// Telegram · criação de conteúdo e campanha emergencial
// Tudo que gasta crédito, publica ou dispara DM pede confirmação por botão.
// ============================================================
const { db, agora, obterConfig, definirConfig } = require('./db');
const orcamento = require('./orcamento');
const funcionalidades = require('./reels_funcionalidades');

let tg = null; let s = null; // telegram core e serviços do servidor
const esc = (t) => tg.esc(t);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const MODELO_REEL = 'veo3_1_lite';
const MODELO_HUMOR = 'veo3_1_lite_som';

// ---------------- utilidades ----------------
async function custoVideo(modelo) {
  try { const m = s.hfMcp.modeloVideo(modelo); const [img, vid] = await Promise.all([s.hfMcp.custo('generate_image', { model: s.hfMcp.MODELO_IMAGEM, prompt: 'preflight', aspect_ratio: '9:16', quality: 'high' }), s.hfMcp.custo('generate_video', { model: m.modeloId || m.id, prompt: 'preflight', aspect_ratio: '9:16', ...m.params })]); return (img.creditos || 0) + (vid.creditos || 0); }
  catch { return null; }
}
async function saldo() { try { return (await s.hfMcp.saldo()).creditos; } catch { return null; } }
function botoesPublicacao(pubId, { temVideo = true, soTikTok = false } = {}) {
  // Linha TikTok Negócio: o padrão é SÓ TikTok (vídeo de bancada rende pouco no Instagram e dois Reels no mesmo dia se matam — análise de 19/09/2026)
  if (soTikTok && temVideo) return [
    [{ text: '🎵 Publicar só no TikTok', callback_data: `pubtt:${pubId}` }],
    [{ text: '🚀 Nos dois', callback_data: `pubdois:${pubId}` }, { text: '🗑 Descartar', callback_data: `descartar:${pubId}` }],
  ];
  return [
    temVideo ? [{ text: '🚀 Publicar nos dois', callback_data: `pubdois:${pubId}` }, { text: '📸 Só Instagram', callback_data: `pubig:${pubId}` }, { text: '🎵 Só TikTok', callback_data: `pubtt:${pubId}` }] : [{ text: '🚀 Publicar no Instagram', callback_data: `pubig:${pubId}` }],
    [{ text: '🕢 Agendar hoje 19:30', callback_data: `agendar:${pubId}` }, { text: '🗑 Descartar', callback_data: `descartar:${pubId}` }],
  ];
}
function legendaCurta(t, n = 700) { const x = String(t || ''); return x.length > n ? `${x.slice(0, n)}…` : x; }

// Mostra um vídeo pronto (quadro + vídeo + legenda) com os botões de publicar
async function mostrarPrevia({ chatId, video, publicacao, titulo, soTikTok = false }) {
  const leg = `🎬 <b>${esc(titulo || video.tema || 'Vídeo')}</b> · vídeo #${video.id}${publicacao ? ` · rascunho #${publicacao.id}` : ''}\n\n${esc(legendaCurta(publicacao ? publicacao.legenda : ''))}`;
  // Uma mensagem só: a mídia já leva a legenda e os botões (antes eram duas)
  if (publicacao) {
    const rodape = `\n\n${soTikTok ? 'Linha pensada para o TikTok: o padrão é publicar só lá. ' : ''}<i>Editar legenda: /legenda ${publicacao.id} novo texto</i>`;
    const texto = `🎬 <b>${esc(titulo || video.tema || 'Vídeo')}</b> · vídeo #${video.id} · rascunho #${publicacao.id}\n\n${esc(legendaCurta(publicacao.legenda, 550))}${rodape}`;
    const botoes = botoesPublicacao(publicacao.id, { soTikTok });
    if (video.video_url) return tg.enviarMidia('video', video.video_url, texto, { chatId, botoes });
    if (video.imagem_url) return tg.enviarMidia('foto', video.imagem_url, texto, { chatId, botoes });
    return tg.enviar(texto, { chatId, botoes });
  }
  if (video.video_url) await tg.enviarMidia('video', video.video_url, leg.slice(0, 1000), { chatId, essencial: true });
  else if (video.imagem_url) await tg.enviarMidia('foto', video.imagem_url, leg.slice(0, 1000), { chatId, essencial: true });
  return tg.enviar(`Vídeo #${video.id} pronto, sem rascunho. Use /videos para preparar a publicação.`, { chatId, essencial: true });
}

// Acompanha uma execução da Fábrica de Reels e avisa no fim
async function acompanharExecucao(execId, chatId) {
  const inicio = Date.now(); let ultimoNo = null;
  while (Date.now() - inicio < 45 * 60000) {
    await dormir(20000);
    const e = s.grafo.obter(execId);
    if (!e) return tg.enviar(`⚠️ Execução #${execId} sumiu.`, { chatId });
    if (e.no_atual && e.no_atual !== ultimoNo) {
      ultimoNo = e.no_atual;
      const no = (e.estado && e.estado.nos || []).find((n) => n.id === e.no_atual);
      if (['video', 'publicar'].includes(e.no_atual)) await tg.enviar(`⏳ #${execId}: ${esc(no ? no.titulo : e.no_atual)}…`, { chatId });
    }
    if (e.status === 'EXECUTANDO') continue;
    if (e.status !== 'CONCLUIDO') return tg.enviar(`⚠️ Execução #${execId} terminou com <b>${esc(e.status)}</b>: ${esc(e.erro || '')}`, { chatId });
    const r = (e.estado && e.estado.resultado) || {};
    const video = r.video_id ? s.obterVideo(r.video_id) : null;
    const pub = r.publicacao ? s.obterPublicacao(r.publicacao) : null;
    if (pub && pub.status === 'PUBLICADO') {
      return tg.enviar(`✅ <b>Reel publicado</b> · ${esc(r.tema || '')}\n📸 ${esc(pub.permalink || 'Instagram sem link')}\n🎵 TikTok: ${esc(pub.tiktok_status || (r.tiktok && r.tiktok.erro) || '-')}`, { chatId });
    }
    if (video) return mostrarPrevia({ chatId, video, publicacao: pub, titulo: r.tema });
    return tg.enviar(`✅ Execução #${execId} concluída.`, { chatId });
  }
  return tg.enviar(`⌛ Execução #${execId} passou de 45 min. Veja em /execucoes.`, { chatId });
}

// Acompanha um vídeo avulso até ficar pronto
async function acompanharVideo(videoId, chatId, aoTerminar) {
  const inicio = Date.now();
  while (Date.now() - inicio < 30 * 60000) {
    await dormir(20000);
    const v = s.obterVideo(videoId);
    if (!v) return tg.enviar(`⚠️ Vídeo #${videoId} sumiu.`, { chatId });
    if (v.status === 'GERANDO') continue;
    if (v.status !== 'PRONTO') return tg.enviar(`⚠️ Vídeo #${videoId} terminou com ${esc(v.status)}: ${esc(v.erro || '')}`, { chatId });
    return aoTerminar(v);
  }
  return tg.enviar(`⌛ Vídeo #${videoId} passou de 30 min gerando. Veja em /videos.`, { chatId });
}

// ---------------- conteúdo ----------------
async function cmdDores({ chatId }) {
  const dores = s.fabrica.listarDores();
  const linhas = dores.map((d) => `${d.reels.length ? '🎬' : '▫️'} <b>${esc(d.chave)}</b> · ${esc(d.titulo)}`);
  const sem = dores.filter((d) => !d.reels.length).slice(0, 6);
  const botoes = sem.map((d) => [{ text: `🎥 Gerar Reel: ${d.titulo.slice(0, 40)}`, callback_data: `reel:${d.chave.slice(0, 50)}` }]);
  return tg.enviar(`🧭 <b>Dores do público</b> (🎬 já tem Reel)\n\n${linhas.join('\n')}\n\n<i>Tema livre: /criar descrição · Humor com personagens: /humor situação</i>`, { chatId, botoes: botoes.length ? botoes : null });
}

async function confirmarReel({ chatId, dorChave, publicar, titulo }) {
  const [custo, credito] = await Promise.all([custoVideo(MODELO_REEL), saldo()]);
  const texto = `🎥 <b>Gerar Reel</b>: ${esc(titulo)}\n\nA IA escreve o roteiro (com supervisor), gera quadro e vídeo na Higgsfield e ${publicar ? '<b>publica direto no Instagram e TikTok</b>' : 'te manda a prévia para aprovar antes de publicar'}.\n💳 Custo aproximado: ${custo ?? '?'} créditos · saldo ${credito ?? '?'}\n⏱ Leva de 5 a 15 minutos.`;
  return tg.pedirConfirmacao(texto, async () => {
    const execId = s.fabrica.iniciarReel({ dor_chave: dorChave, modelo: MODELO_REEL, publicar });
    await tg.enviar(`▶️ Fábrica iniciada (execução #${execId}). Aviso a cada etapa importante.`, { chatId });
    acompanharExecucao(execId, chatId).catch((e) => tg.enviar(`⚠️ ${esc(e.message)}`, { chatId }));
  }, { chatId, rotulo: publicar ? 'Gerar e publicar' : 'Gerar prévia' });
}

async function cmdReel({ chatId, args }) {
  const d = args ? s.fabrica.listarDores().find((x) => x.chave === args.trim()) : s.fabrica.proximaDor();
  if (!d) return tg.enviar(args ? `Não achei a dor "${esc(args)}". Veja /dores.` : 'Todas as dores já têm Reel. Use /criar tema livre.', { chatId });
  return confirmarReel({ chatId, dorChave: d.chave, publicar: false, titulo: d.titulo });
}

// Lote de Reels de funcionalidade: um de cada vez (não disputa a Higgsfield), sempre como rascunho,
// e cada prévia chega aqui com os botões — nada é publicado sem o OK do Isaac (pedido de 09/10/2026)
let loteAtivo = null;
async function loteFuncionalidades({ quantidade = 3, chatId = null } = {}) {
  if (loteAtivo) throw new Error(`Já há um lote em andamento (${loteAtivo.feitos}/${loteAtivo.total})`);
  if (!tg || !tg.chatPareado()) throw new Error('Telegram não pareado: sem ele não há como aprovar antes de publicar');
  const fila = funcionalidades.pendentes().slice(0, Math.max(1, Math.min(6, Number(quantidade) || 3)));
  if (!fila.length) throw new Error('Todas as funcionalidades já têm Reel');
  loteAtivo = { total: fila.length, feitos: 0, itens: fila.map((f) => f.titulo) };
  await tg.enviar(`🧩 <b>Lote de Reels de funcionalidade</b> · ${fila.length} vídeo(s), um de cada vez\n${fila.map((f, i) => `${i + 1}. ${esc(f.titulo)}`).join('\n')}\n\nCada prévia chega aqui com os botões. <b>Nada sai sem o seu OK.</b>`, { chatId });
  (async () => {
    try {
      for (const f of fila) {
        const custo = await custoVideo(MODELO_REEL);
        const orc = await orcamento.estado(s.hfMcp).catch(() => null);
        if (orc && orc.disponivel_hoje !== null && custo && orc.disponivel_hoje < custo) {
          await tg.enviar(`⛔ Lote parado: ${orc.disponivel_hoje} créditos livres hoje e o vídeo custa ~${custo} (a reserva do diário fica intacta). Faltaram: ${esc(fila.slice(loteAtivo.feitos).map((x) => x.titulo).join(', '))}.`, { chatId });
          return;
        }
        const execId = s.fabrica.iniciarReel({ dor_chave: f.dor_chave, modelo: MODELO_REEL, publicar: false });
        await tg.enviar(`▶️ ${loteAtivo.feitos + 1}/${loteAtivo.total} · <b>${esc(f.titulo)}</b> (execução #${execId}, ~${custo ?? '?'} créditos)`, { chatId });
        await acompanharExecucao(execId, chatId);
        loteAtivo.feitos += 1;
      }
      await tg.enviar(`✅ Lote concluído: ${loteAtivo.feitos} prévia(s) enviadas. Faltam ${funcionalidades.pendentes().length} funcionalidade(s) sem Reel.\n<i>Dica: não publique dois Reels no mesmo dia do vídeo diário (19:30) — use /agendar ID HH:MM DD/MM.</i>`, { chatId });
    } catch (e) {
      await tg.enviar(`⚠️ Lote interrompido: ${esc(e.message)}`, { chatId });
    } finally { loteAtivo = null; }
  })();
  return { iniciado: true, itens: fila.map((f) => f.titulo) };
}

async function cmdLoteFuncoes({ chatId, args }) {
  const pend = funcionalidades.pendentes();
  if (!pend.length) return tg.enviar('Todas as funcionalidades já têm Reel.', { chatId });
  const n = Math.max(1, Math.min(6, Number(args) || 3));
  const custo = await custoVideo(MODELO_REEL);
  return tg.pedirConfirmacao(`🧩 Gerar <b>${Math.min(n, pend.length)}</b> Reel(s) de funcionalidade (rascunho com prévia aqui)?\n${pend.slice(0, n).map((f) => `• ${esc(f.titulo)}`).join('\n')}\n💳 ~${custo ?? '?'} créditos cada · ${pend.length} funcionalidade(s) sem Reel`,
    () => loteFuncionalidades({ quantidade: n, chatId }).catch((e) => tg.enviar(`⚠️ ${esc(e.message)}`, { chatId })), { chatId, rotulo: 'Gerar lote' });
}

// Carrossel de custo real pronto: lâminas na ordem + legenda + botões (nada sai sem o OK do Isaac)
async function previaCarrossel(c, chatId = null) {
  if (!tg || !tg.chatPareado() || !c) return;
  if (!c.publicacao_id) return tg.enviar(`⚠️ Carrossel #${c.id} terminou com <b>${esc(c.status)}</b>: ${esc(c.erro || '')} · ${c.creditos ?? 0} créditos`, { chatId });
  const laminas = c.laminas || [];
  for (const l of laminas) {
    if (!l.url) continue;
    const aviso = l.reprovada ? `\n⚠️ Supervisor: ${(l.supervisao && l.supervisao.problemas || []).join('; ').slice(0, 300)}` : '';
    await tg.enviarMidia('foto', l.url, `${l.n}/${laminas.length}${aviso}`.slice(0, 1000), { chatId });
  }
  const pub = s.obterPublicacao(c.publicacao_id);
  const revisar = c.status === 'REVISAR' ? '\n⚠️ <b>Revise os números das lâminas</b>: o supervisor reprovou alguma ou não conseguiu conferir.' : '';
  return tg.enviar(`🖼 <b>Carrossel #${c.id}</b> · ${esc(c.tema || '')} · ${c.creditos} créditos · rascunho #${c.publicacao_id}${revisar}\n\n${esc(legendaCurta(pub ? pub.legenda : c.legenda))}`, { chatId, botoes: botoesPublicacao(c.publicacao_id, { temVideo: false }) });
}

async function cmdCarrossel({ chatId, args }) {
  const [peso, horas] = String(args || '').replace(/,/g, '.').split(/\s+/).filter(Boolean).map(Number);
  const corpo = {};
  if (peso) corpo.peso_g = peso;
  if (horas) corpo.horas = horas;
  const rot = s.carrossel.roteiroCustoPeca(corpo);
  return tg.pedirConfirmacao(`🖼 <b>Carrossel de custo real</b> · ${esc(rot.tema)}\n${rot.laminas.length} lâminas · até ${s.carrossel.TETO_CREDITOS_PADRAO} créditos · a prévia chega aqui antes de publicar.\n<i>Outra peça: /carrossel PESO_G HORAS</i>`, async () => {
    const c = s.carrossel.criar(corpo);
    await tg.enviar(`▶️ Carrossel #${c.id} em geração (lâmina por lâmina, com supervisor). Leva uns 10 minutos.`, { chatId });
    s.carrossel.gerar(c.id).then((r) => previaCarrossel(r, chatId)).catch((e) => tg.enviar(`⚠️ ${esc(e.message)}`, { chatId }));
  }, { chatId, rotulo: 'Gerar carrossel' });
}

function criarDorLivre(texto) {
  const chave = `tg-${Date.now().toString(36)}`;
  const ordem = (db.prepare('SELECT MAX(ordem) m FROM dores').get().m || 0) + 1;
  db.prepare('INSERT INTO dores(chave, ordem, titulo, frase, evidencias, resolve_com, segmentos, criado_em) VALUES(?,?,?,?,?,?,?,?)')
    .run(chave, ordem, String(texto).slice(0, 120), String(texto).slice(0, 300), 'Pedido pelo Isaac via Telegram', null, JSON.stringify(['geral']), agora());
  return chave;
}
async function cmdCriar({ chatId, args }) {
  if (!args) return tg.enviar('Use: /criar descrição do tema\nEx.: /criar cliente que some depois do orçamento', { chatId });
  return confirmarReel({ chatId, dorChave: criarDorLivre(args), publicar: false, titulo: args });
}
async function cmdUrgente({ chatId, args }) {
  if (!args) return tg.enviar('Use: /urgente tema do Reel — gera e publica direto nos dois canais, sem prévia.', { chatId });
  return confirmarReel({ chatId, dorChave: criarDorLivre(args), publicar: true, titulo: args });
}

const ESQUEMA_HUMOR = {
  type: 'object',
  properties: {
    titulo: { type: 'string' },
    roteiro_resumo: { type: 'string', description: 'Roteiro em português com tempos (0-3 s, 3-6 s, 6-8 s), falas entre aspas, até 600 caracteres' },
    prompt_imagem: { type: 'string', description: 'Prompt em INGLÊS do quadro inicial 9:16, estilo animação 3D de filme familiar (Pixar-like), personagens: BICO (impressora 3D preta e laranja com olhos e boca na telinha) e o maker (rapaz cansado de avental laranja); paleta laranja/preto/branco; faixa preta no rodapé com "WilPrintFlow" em laranja legível; nenhum outro texto' },
    prompt_video: { type: 'string', description: 'Prompt em INGLÊS da cena de 8 s, plano único, câmera parada, com áudio nativo e falas em PORTUGUÊS DO BRASIL entre aspas, marcadas por tempo; sem música; faixa da marca parada' },
    legenda: { type: 'string', description: 'Legenda do Instagram: gancho engraçado, 2–3 frases, pergunta final que leva ao custo/processo, 6–7 hashtags (#impressao3d #impressora3d #printfarm #3dprintingbrasil #maker3d #humor3d + 1 do tema). Sem vender explicitamente' },
    titulo_tiktok: { type: 'string', description: 'Gancho + #impressao3d #humor3d, no máximo 150 caracteres' },
  },
  required: ['titulo', 'roteiro_resumo', 'prompt_imagem', 'prompt_video', 'legenda', 'titulo_tiktok'],
  additionalProperties: false,
};
async function cmdHumor({ chatId, args }) {
  if (!args) return tg.enviar('Use: /humor situação engraçada\nEx.: /humor o bico entupiu na véspera da entrega do lote', { chatId });
  if (!s.ia.disponivel()) return tg.enviar('IA indisponível para escrever o roteiro.', { chatId });
  await tg.enviar('✍️ Escrevendo o roteiro…', { chatId });
  const r = await s.ia.gerarJson({
    system: 'Você é roteirista de vídeos curtos de humor do WilPrintFlow para Instagram e TikTok, sobre situações engraçadas que quem vive de impressão 3D reconhece. Vídeos de 8 segundos com personagens animados que falam português do Brasil.',
    prompt: `Situação pedida pelo Isaac: ${args}\n\nEscreva UM vídeo de 8 s, com no máximo 3 falas curtas, virada cômica no final. Responda no formato pedido.`,
    schema: ESQUEMA_HUMOR, maxTokens: 3000, effort: 'medium',
  });
  if (String(r.titulo_tiktok).length > 150) r.titulo_tiktok = String(r.titulo_tiktok).slice(0, 150);
  const [custo, credito] = await Promise.all([custoVideo(MODELO_HUMOR), saldo()]);
  return tg.pedirConfirmacao(`😂 <b>${esc(r.titulo)}</b>\n\n${esc(r.roteiro_resumo)}\n\n<b>Legenda</b>\n${esc(legendaCurta(r.legenda, 900))}\n\n💳 ${custo ?? '?'} créditos (Veo 3.1 Lite com fala) · saldo ${credito ?? '?'}`, async () => {
    const id = s.criarVideo({ tema: `Humor · ${r.titulo}`, prompt_imagem: r.prompt_imagem, prompt_video: r.prompt_video, modelo: MODELO_HUMOR });
    await tg.enviar(`▶️ Vídeo #${id} em geração. Te mando a prévia quando ficar pronto.`, { chatId });
    acompanharVideo(id, chatId, async (v) => {
      const pub = await s.publicarReelNosDois(v.id, { legenda: r.legenda, titulo_tiktok: r.titulo_tiktok, publicar_agora: false });
      db.prepare('UPDATE publicacoes SET tiktok_titulo=? WHERE id=?').run(r.titulo_tiktok, pub.id);
      definirConfig(`telegram_musica_pub_${pub.id}`, 'nenhuma'); // humor com fala: TikTok sem música por cima
      return mostrarPrevia({ chatId, video: v, publicacao: pub, titulo: r.titulo });
    }).catch((e) => tg.enviar(`⚠️ ${esc(e.message)}`, { chatId }));
  }, { chatId, rotulo: 'Gerar vídeo' });
}

const ESQUEMA_POST = {
  type: 'object',
  properties: {
    prompt_imagem: { type: 'string', description: 'Prompt em INGLÊS de imagem quadrada 1:1 para post estático: cena de impressão 3D, paleta laranja/preto/branco, faixa preta no rodapé com "WilPrintFlow" em laranja; até 1 frase curta em português na arte, se ajudar' },
    legenda: { type: 'string', description: 'Legenda do Instagram em português com gancho, mensagem pedida, CTA e 5–7 hashtags de impressão 3D' },
  },
  required: ['prompt_imagem', 'legenda'],
  additionalProperties: false,
};
async function cmdPost({ chatId, args }) {
  if (!args) return tg.enviar('Use: /post mensagem do post\nEx.: /post teste grátis estendido até domingo para quem imprime pra vender', { chatId });
  await tg.enviar('🖼 Criando a arte e a legenda…', { chatId });
  const r = await s.ia.gerarJson({ system: 'Você cria posts estáticos do WilPrintFlow (SaaS de gestão para quem vive de impressão 3D).', prompt: `Mensagem do post pedida pelo Isaac: ${args}`, schema: ESQUEMA_POST, maxTokens: 2000, effort: 'low' });
  const img = await s.hfMcp.gerarImagem({ prompt: r.prompt_imagem, aspecto: '1:1' });
  const ins = db.prepare("INSERT INTO publicacoes(tipo, imagem_url, legenda, status, criado_em, atualizado_em) VALUES('IMAGE',?,?,'RASCUNHO',?,?)").run(img.url, r.legenda, agora(), agora());
  const pubId = Number(ins.lastInsertRowid);
  await tg.enviarMidia('foto', img.url, `🖼 Rascunho #${pubId}\n\n${esc(legendaCurta(r.legenda, 800))}`, { chatId });
  return tg.enviar(`Publicar o post #${pubId}?\n<i>Editar legenda: /legenda ${pubId} novo texto</i>`, { chatId, botoes: botoesPublicacao(pubId, { temVideo: false }) });
}

async function cmdVideos({ chatId }) {
  const itens = db.prepare('SELECT id, tema, modelo, status, publicacao_id, erro, criado_em FROM videos ORDER BY id DESC LIMIT 8').all();
  if (!itens.length) return tg.enviar('Nenhum vídeo ainda.', { chatId });
  const botoes = itens.filter((v) => v.status === 'PRONTO' && !v.publicacao_id).slice(0, 5).map((v) => [{ text: `📝 Preparar publicação do #${v.id}`, callback_data: `prepvideo:${v.id}` }]);
  return tg.enviar('🎞 <b>Últimos vídeos</b>\n\n' + itens.map((v) => `<b>#${v.id}</b> ${esc(v.status)} · ${esc(v.tema || '')}${v.publicacao_id ? ` · pub #${v.publicacao_id}` : ''}${v.erro ? `\n⚠️ ${esc(v.erro.slice(0, 100))}` : ''}`).join('\n'), { chatId, botoes: botoes.length ? botoes : null });
}

async function cmdRascunhos({ chatId }) {
  const itens = db.prepare("SELECT id, tipo, status, agendar_para, substr(legenda,1,120) legenda FROM publicacoes WHERE status IN ('RASCUNHO','AGENDADO','PARA_APP','ERRO') ORDER BY id DESC LIMIT 6").all();
  if (!itens.length) return tg.enviar('📝 Nenhum rascunho ou agendamento.', { chatId });
  for (const p of itens) {
    await tg.enviar(`📝 <b>#${p.id}</b> ${esc(p.tipo)} · ${esc(p.status)}${p.agendar_para ? ` · ${new Date(p.agendar_para).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : ''}\n${esc(String(p.legenda || '').replace(/\s+/g, ' '))}`, { chatId, botoes: botoesPublicacao(p.id, { temVideo: p.tipo === 'REELS' }) });
  }
  return true;
}

async function cmdLegenda({ chatId, args }) {
  const m = String(args).match(/^#?(\d+)\s+([\s\S]+)$/);
  if (!m) return tg.enviar('Use: /legenda ID novo texto da legenda', { chatId });
  const p = s.obterPublicacao(m[1]);
  if (!p) return tg.enviar(`Publicação #${m[1]} não existe.`, { chatId });
  if (p.status === 'PUBLICADO') return tg.enviar('Essa publicação já saiu; a legenda não pode mais ser trocada por aqui.', { chatId });
  if (m[2].length > 2200) return tg.enviar('Legenda acima de 2.200 caracteres.', { chatId });
  db.prepare('UPDATE publicacoes SET legenda=?, atualizado_em=? WHERE id=?').run(m[2], agora(), p.id);
  return tg.enviar(`✅ Legenda do #${p.id} atualizada.`, { chatId, botoes: botoesPublicacao(p.id, { temVideo: p.tipo === 'REELS' }) });
}

async function cmdAgendar({ chatId, args }) {
  const m = String(args).match(/^#?(\d+)\s+(\d{1,2}):(\d{2})(?:\s+(\d{1,2})\/(\d{1,2}))?$/);
  if (!m) return tg.enviar('Use: /agendar ID HH:MM [DD/MM]\nEx.: /agendar 21 19:30 · /agendar 21 12:00 18/09', { chatId });
  const p = s.obterPublicacao(m[1]);
  if (!p || p.status === 'PUBLICADO') return tg.enviar(`Publicação #${m[1]} não existe ou já saiu.`, { chatId });
  const d = new Date(); if (m[4]) { d.setMonth(Number(m[5]) - 1, Number(m[4])); }
  d.setHours(Number(m[2]), Number(m[3]), 0, 0);
  if (d.getTime() < Date.now()) return tg.enviar('Esse horário já passou.', { chatId });
  db.prepare("UPDATE publicacoes SET status='AGENDADO', agendar_para=?, erro=NULL, atualizado_em=? WHERE id=?").run(d.toISOString(), agora(), p.id);
  return tg.enviar(`🕢 #${p.id} agendado para ${d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} no Instagram.${p.tipo === 'REELS' ? '\nDepois de sair, use /tiktok ' + p.id + ' para levar ao TikTok.' : ''}`, { chatId });
}

async function publicarTikTok(pubId, chatId) {
  const p = s.obterPublicacao(pubId);
  if (!p || !p.video_url) return tg.enviar('Só Reels com vídeo vão para o TikTok.', { chatId });
  const titulo = String(p.tiktok_titulo || String(p.legenda || '').split('\n').filter(Boolean)[0] || '').slice(0, s.hfMcp.TIKTOK_TITULO_MAX);
  const musica = obterConfig(`telegram_musica_pub_${p.id}`) || 'auto';
  let t;
  try { t = await s.hfMcp.tiktokPublicarVideo({ videoUrl: p.video_url, titulo, musica, clima: 'calmo' }); }
  catch (e) { if (e && e.precisaHumano) return tiktokManual(pubId, chatId); throw e; }
  db.prepare('UPDATE publicacoes SET tiktok_publish_id=?, tiktok_status=?, tiktok_titulo=?, tiktok_musica=?, tiktok_em=?, tiktok_erro=NULL, atualizado_em=? WHERE id=?').run(t.publish_id, t.status, titulo, t.musica, agora(), agora(), p.id);
  return tg.enviar(`🎵 TikTok do #${p.id}: ${esc(t.status)}${t.musica ? ` · ♪ ${esc(t.musica)}` : ' · som original'}`, { chatId });
}
// TikTok manual (19/09/2026): a Higgsfield passou a exigir revisão humana na publicação. O Radar manda o vídeo e a legenda prontos.
async function tiktokManual(pubId, chatId = null) {
  const p = s.obterPublicacao(pubId);
  if (!p || !p.video_url) return false;
  const titulo = String(p.tiktok_titulo || String(p.legenda || '').split('\n').filter(Boolean)[0] || '').slice(0, s.hfMcp.TIKTOK_TITULO_MAX);
  db.prepare("UPDATE publicacoes SET tiktok_status='MANUAL', tiktok_titulo=?, tiktok_erro=NULL, atualizado_em=? WHERE id=?").run(titulo, agora(), p.id);
  // Uma mensagem só (antes eram três): vídeo + legenda para copiar + botões
  return tg.enviarMidia('video', p.video_url, `🎵 <b>Para o TikTok</b> · publicação #${p.id}\nSalve o vídeo e publique no app do TikTok com esta legenda (toque para copiar):\n\n<code>${esc(titulo)}</code>`, { chatId, botoes: [[{ text: '✅ Já publiquei no TikTok', callback_data: `ttok:${p.id}` }, { text: '⏭ Não vou publicar', callback_data: `ttno:${p.id}` }]] });
}

async function cmdTiktok({ chatId, args }) {
  const id = Number(String(args).replace('#', ''));
  if (!id) return tg.enviar('Use: /tiktok ID da publicação', { chatId });
  return tg.pedirConfirmacao(`Publicar o #${id} no TikTok?`, () => publicarTikTok(id, chatId), { chatId, rotulo: 'Publicar no TikTok' });
}

async function publicarPub(pubId, { tiktok }, chatId) {
  const p = s.obterPublicacao(pubId);
  if (!p) return tg.enviar(`Publicação #${pubId} não existe.`, { chatId });
  if (p.status === 'PUBLICADO') return tg.enviar(`#${pubId} já foi publicada: ${esc(p.permalink || '')}`, { chatId });
  await tg.enviar(`⏳ Publicando #${pubId} no Instagram…`, { chatId });
  try { const r = await s.publicarAgora(pubId); await tg.enviar(`✅ Instagram: ${esc(r.permalink || 'publicado')}`, { chatId }); }
  catch (e) { return tg.enviar(`⚠️ Instagram falhou: ${esc(e.message)}`, { chatId }); }
  if (tiktok && p.video_url) { try { await publicarTikTok(pubId, chatId); } catch (e) { await tg.enviar(`⚠️ TikTok falhou: ${esc(e.message)}`, { chatId }); } }
  return true;
}

async function cmdSaldo({ chatId }) {
  const c = await saldo();
  const [reel, humor] = await Promise.all([custoVideo(MODELO_REEL), custoVideo(MODELO_HUMOR)]);
  return tg.enviar(`💳 Higgsfield: <b>${c ?? '?'}</b> créditos\nReel da fábrica ≈ ${reel ?? '?'} · Humor com fala ≈ ${humor ?? '?'} · Post estático ≈ 2`, { chatId });
}
async function cmdExecucoes({ chatId }) {
  const itens = s.grafo.listar(6);
  if (!itens.length) return tg.enviar('Nenhuma execução da fábrica.', { chatId });
  return tg.enviar('🏭 <b>Fábrica de Reels</b>\n\n' + itens.map((e) => `#${e.id} ${esc(e.status)}${e.no_atual ? ` · em ${esc(e.no_atual)}` : ''}${e.erro ? `\n⚠️ ${esc(String(e.erro).slice(0, 120))}` : ''}`).join('\n'), { chatId });
}

// ---------------- campanha emergencial ----------------
const SEGMENTOS = {
  respondeu: { rotulo: 'leads que responderam', sql: "status IN ('RESPONDEU','TRIAL')" },
  contatados: { rotulo: 'leads contatados sem resposta', sql: "status = 'CONTATADO'" },
  quentes: { rotulo: 'leads quentes ainda não abordados', sql: "status = 'NOVO' AND classificacao = 'QUENTE' AND eh_business = 1" },
  todos: { rotulo: 'contatados + responderam', sql: "status IN ('CONTATADO','RESPONDEU','TRIAL')" },
};
function personalizar(texto, lead) {
  const nome = String(lead.nome || lead.username).split(/[|•·\-–]/)[0].trim().split(' ').slice(0, 3).join(' ');
  return String(texto).replace(/\{nome\}/gi, nome).replace(/\{usuario\}/gi, `@${lead.username}`);
}
async function cmdDmLote({ chatId, args }) {
  const m = String(args).match(/^(\w+)\s*\|\s*([\s\S]+)$/);
  if (!m || !SEGMENTOS[m[1]]) return tg.enviar(`Use: /dm_lote segmento | texto\nSegmentos: ${Object.entries(SEGMENTOS).map(([k, v]) => `<b>${k}</b> (${v.rotulo})`).join(', ')}\nUse {nome} no texto para personalizar.\nEx.: /dm_lote respondeu | Oi, {nome}! Liberamos 30 dias de teste grátis até domingo…`, { chatId });
  const seg = SEGMENTOS[m[1]]; const texto = m[2].trim();
  if (texto.length > 900) return tg.enviar('Texto acima de 900 caracteres.', { chatId });
  const leadsSeg = db.prepare(`SELECT id, username, nome FROM leads WHERE ${seg.sql}
    AND NOT EXISTS (SELECT 1 FROM envios e WHERE e.lead_id = leads.id AND e.tipo='campanha' AND (e.status IN ('PENDENTE','APROVADO','ENVIANDO') OR e.criado_em >= datetime('now','-7 day')))
    ORDER BY atualizado_em DESC LIMIT 50`).all();
  if (!leadsSeg.length) return tg.enviar(`Nenhum lead em "${esc(seg.rotulo)}" disponível (quem recebeu campanha nos últimos 7 dias fica de fora).`, { chatId });
  const exemplos = leadsSeg.slice(0, 2).map((l) => `→ @${esc(l.username)}: <i>${esc(personalizar(texto, l).slice(0, 250))}</i>`).join('\n');
  const cfg = s.agente.obterCfg();
  return tg.pedirConfirmacao(`📣 <b>DM em lote</b> · ${esc(seg.rotulo)}\n${leadsSeg.length} lead(s) (máx. 50 por lote)\n\n${exemplos}\n\nAs DMs entram na fila como <b>aprovadas</b> e saem no ritmo do agente (teto ${cfg.max_dia}/dia, intervalo ${cfg.intervalo_min} min). Para acelerar: /limite_dm e /disparar.`, async () => {
    const ins = db.prepare('INSERT INTO envios(lead_id, username, tipo, texto, motivo, status, gerado_por, criado_em) VALUES(?,?,?,?,?,?,?,?)');
    for (const l of leadsSeg) ins.run(l.id, l.username, 'campanha', personalizar(texto, l), `Campanha via Telegram (${m[1]})`, 'APROVADO', 'manual', agora());
    s.agente.registrar('info', 'telegram', `Isaac criou campanha de DM para ${leadsSeg.length} lead(s) (${m[1]}) pelo Telegram`);
    return tg.enviar(`✅ ${leadsSeg.length} DM(s) de campanha na fila. Acompanhe com /fila. Cancelar tudo: /cancelar_lote`, { chatId });
  }, { chatId, rotulo: `Enfileirar ${leadsSeg.length} DMs` });
}
async function cmdCancelarLote({ chatId }) {
  const n = db.prepare("SELECT COUNT(*) n FROM envios WHERE tipo='campanha' AND status IN ('PENDENTE','APROVADO')").get().n;
  if (!n) return tg.enviar('Nenhuma DM de campanha na fila.', { chatId });
  return tg.pedirConfirmacao(`Cancelar ${n} DM(s) de campanha que ainda não saíram?`, () => {
    const r = db.prepare("UPDATE envios SET status='CANCELADO', erro='cancelado pelo Isaac (Telegram)' WHERE tipo='campanha' AND status IN ('PENDENTE','APROVADO')").run();
    return tg.enviar(`✖️ ${r.changes} DM(s) de campanha canceladas.`, { chatId });
  }, { chatId, rotulo: 'Cancelar lote' });
}
async function cmdDisparar({ chatId }) {
  const cfg = s.agente.obterCfg(); const st = s.agente.status();
  if (!st.fila.APROVADO) return tg.enviar('Nenhuma DM aprovada na fila.', { chatId });
  return tg.pedirConfirmacao(`🚀 <b>Disparar agora</b> ${st.fila.APROVADO} DM(s) aprovada(s)?\nIgnora janela e intervalo, mas respeita o teto do dia (${st.enviados_hoje}/${cfg.max_dia}) e faz pausas de 30 a 75 s entre envios.`, () => {
    s.agente.enviarTodos();
    return tg.enviar('▶️ Disparo iniciado. Avisos de erro chegam aqui; acompanhe com /status.', { chatId });
  }, { chatId, rotulo: 'Disparar' });
}
async function cmdLimiteDm({ chatId, args }) {
  const n = Number(args);
  if (!Number.isInteger(n) || n < 1 || n > 40) return tg.enviar('Use: /limite_dm N (de 1 a 40). Hoje: ' + s.agente.obterCfg().max_dia, { chatId });
  const aplicar = () => { s.agente.salvarCfg({ max_dia: n }, 'Telegram'); return tg.enviar(`✅ Teto diário de DMs: <b>${n}</b>.`, { chatId }); };
  if (n > 20) return tg.pedirConfirmacao(`⚠️ ${n} DMs por dia é muito para uma conta pequena e aumenta o risco de bloqueio do Instagram. Confirma?`, aplicar, { chatId, rotulo: `Usar ${n}/dia` });
  return aplicar();
}
async function cmdRitmo({ chatId, args }) {
  const n = Number(args);
  if (!Number.isInteger(n) || n < 5 || n > 90) return tg.enviar('Use: /ritmo MINUTOS entre DMs (5 a 90). Hoje: ' + s.agente.obterCfg().intervalo_min, { chatId });
  s.agente.salvarCfg({ intervalo_min: n }, 'Telegram');
  return tg.enviar(`✅ Intervalo entre DMs: <b>${n} min</b> (com variação de 0,7x a 1,5x).`, { chatId });
}
async function cmdJanela({ chatId, args }) {
  if (!/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(args)) return tg.enviar('Use: /janela HH:MM-HH:MM. Hoje: ' + s.agente.obterCfg().janela, { chatId });
  s.agente.salvarCfg({ janela: args }, 'Telegram');
  return tg.enviar(`✅ Janela do agente: <b>${esc(args)}</b>.`, { chatId });
}

async function cmdPanico({ chatId }) {
  return tg.pedirConfirmacao('🛑 <b>PARAR TUDO</b>\n\n• agente desligado (DMs, respostas, prospecção)\n• curtidas, comentários e seguir desligados\n• publicações agendadas voltam a rascunho\n• Reels em produção são cancelados\n\nPara voltar ao estado anterior: /retomar', () => {
    const cfg = s.agente.obterCfg();
    const agendadas = db.prepare("SELECT id FROM publicacoes WHERE status='AGENDADO'").all().map((p) => p.id);
    definirConfig('telegram_panico_backup', JSON.stringify({ em: agora(), modo: cfg.modo, engajar: cfg.engajar, seguir: cfg.seguir, agendadas }));
    s.agente.salvarCfg({ modo: 'desligado', engajar: 0, seguir: 0 }, 'Telegram');
    if (agendadas.length) db.prepare(`UPDATE publicacoes SET status='RASCUNHO', atualizado_em=? WHERE id IN (${agendadas.map(() => '?').join(',')})`).run(agora(), ...agendadas);
    const canceladas = s.grafo.ativas().filter((id) => s.grafo.cancelar(id)).length;
    s.agente.registrar('aviso', 'telegram', `PARADA DE EMERGÊNCIA pelo Telegram: agente, engajamento e seguir desligados; ${agendadas.length} agendamento(s) suspensos; ${canceladas} Reel(s) cancelados.`);
    return tg.enviar(`🛑 Tudo parado.\n• ${agendadas.length} agendamento(s) suspensos\n• ${canceladas} Reel(s) em produção cancelados\n\nUse /retomar para voltar como estava.`, { chatId });
  }, { chatId, rotulo: 'PARAR TUDO' });
}
async function cmdRetomar({ chatId }) {
  let b = null; try { b = JSON.parse(obterConfig('telegram_panico_backup') || 'null'); } catch { b = null; }
  if (!b) return tg.enviar('Não há parada de emergência para desfazer. Use /piloto, /engajar_on e /seguir_on.', { chatId });
  return tg.pedirConfirmacao(`▶️ Voltar ao estado de antes da parada (${new Date(b.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })})?\nAgente: ${esc(b.modo)} · engajar ${b.engajar ? 'ligado' : 'desligado'} · seguir ${b.seguir ? 'ligado' : 'desligado'} · ${b.agendadas.length} agendamento(s).`, () => {
    s.agente.salvarCfg({ modo: b.modo, engajar: b.engajar, seguir: b.seguir }, 'Telegram');
    let reag = 0;
    for (const id of b.agendadas) { const p = s.obterPublicacao(id); if (p && p.status === 'RASCUNHO' && p.agendar_para && Date.parse(p.agendar_para) > Date.now()) { db.prepare("UPDATE publicacoes SET status='AGENDADO', atualizado_em=? WHERE id=?").run(agora(), id); reag++; } }
    definirConfig('telegram_panico_backup', '');
    s.agente.registrar('info', 'telegram', 'Isaac retomou a operação após a parada de emergência (Telegram)');
    return tg.enviar(`▶️ Retomado. ${reag} agendamento(s) reativados${b.agendadas.length > reag ? ` (${b.agendadas.length - reag} com horário vencido ficaram em rascunho: /rascunhos)` : ''}.`, { chatId });
  }, { chatId, rotulo: 'Retomar' });
}

async function cmdCampanha({ chatId }) {
  return tg.enviar([
    '🚨 <b>Kit de campanha emergencial</b>',
    '',
    '<b>1. Frear ou soltar a operação</b>',
    '/panico · para tudo de uma vez · /retomar · volta como estava',
    '',
    '<b>2. Conteúdo rápido</b>',
    '/post mensagem · arte + legenda em ~1 min, com prévia',
    '/urgente tema · Reel gerado e publicado direto nos dois canais',
    '/rascunhos · publicar, agendar ou descartar o que está pronto',
    '',
    '<b>3. Falar com os leads</b>',
    '/dm_lote segmento | texto · DM para respondeu, contatados, quentes ou todos',
    '/limite_dm N · /ritmo MIN · /janela HH:MM-HH:MM',
    '/disparar · envia já as DMs aprovadas',
    '/cancelar_lote · cancela DMs de campanha que não saíram',
    '',
    '<b>4. Medir</b>',
    '/status · /publicacoes · /respostas · /relatorio',
  ].join('\n'), { chatId });
}

// ---------------- botões ----------------
function registrarBotoes() {
  tg.registrarCallback('reel', ({ chatId, valor }) => { const d = s.fabrica.listarDores().find((x) => x.chave.startsWith(valor)); return d ? confirmarReel({ chatId, dorChave: d.chave, publicar: false, titulo: d.titulo }) : tg.enviar('Dor não encontrada.', { chatId }); });
  tg.registrarCallback('pubdois', ({ chatId, valor }) => tg.pedirConfirmacao(`Publicar o #${valor} no Instagram e no TikTok agora?`, () => publicarPub(Number(valor), { tiktok: true }, chatId), { chatId, rotulo: 'Publicar nos dois' }));
  tg.registrarCallback('pubtt', ({ chatId, valor }) => tg.pedirConfirmacao(`Publicar o #${valor} só no TikTok agora? (não vai para o Instagram)`, async () => { await publicarTikTok(Number(valor), chatId); db.prepare("UPDATE publicacoes SET status='SO_TIKTOK', atualizado_em=? WHERE id=? AND status IN ('RASCUNHO','AGENDADO')").run(agora(), Number(valor)); return true; }, { chatId, rotulo: 'Só TikTok' }));
  tg.registrarCallback('ttok', ({ chatId, valor }) => { db.prepare("UPDATE publicacoes SET tiktok_status='PUBLICADO_MANUAL', tiktok_em=?, atualizado_em=? WHERE id=?").run(agora(), agora(), Number(valor)); return tg.enviar(`✅ Anotado: #${valor} publicado no TikTok por você. A leitura das 18:05 vai casar as visualizações.`, { chatId }); });
  tg.registrarCallback('ttno', ({ chatId, valor }) => { db.prepare("UPDATE publicacoes SET tiktok_status='NAO_PUBLICADO', atualizado_em=? WHERE id=?").run(agora(), Number(valor)); return tg.enviar(`Ok, #${valor} fica só no Instagram.`, { chatId }); });
  tg.registrarCallback('pubig', ({ chatId, valor }) => tg.pedirConfirmacao(`Publicar o #${valor} só no Instagram agora?`, () => publicarPub(Number(valor), { tiktok: false }, chatId), { chatId, rotulo: 'Publicar' }));
  tg.registrarCallback('agendar', ({ chatId, valor }) => cmdAgendar({ chatId, args: `${valor} 19:30` }));
  tg.registrarCallback('descartar', ({ chatId, valor }) => {
    const r = db.prepare("UPDATE publicacoes SET status='CANCELADO', atualizado_em=? WHERE id=? AND status <> 'PUBLICADO'").run(agora(), Number(valor));
    return tg.enviar(r.changes ? `🗑 Rascunho #${valor} descartado.` : `#${valor} já foi publicado ou não existe.`, { chatId });
  });
  tg.registrarCallback('prepvideo', async ({ chatId, valor }) => {
    const v = s.obterVideo(valor);
    if (!v || v.status !== 'PRONTO') return tg.enviar('Vídeo não está pronto.', { chatId });
    const pub = await s.publicarReelNosDois(v.id, { legenda: '', publicar_agora: false });
    return tg.enviar(`📝 Rascunho #${pub.id} criado sem legenda. Defina com /legenda ${pub.id} texto e depois publique.`, { chatId, botoes: botoesPublicacao(pub.id) });
  });
}

function iniciar(telegram, servicos) {
  tg = telegram; s = servicos;
  const C = 'Criar conteúdo'; const E = 'Campanha emergencial';
  tg.registrarComando('dores', cmdDores, { ajuda: 'dores do público e Reels feitos (botões para gerar)', secao: C });
  tg.registrarComando('reel', cmdReel, { ajuda: '[dor] · Reel da próxima dor, com prévia antes de publicar', secao: C });
  tg.registrarComando('carrossel', cmdCarrossel, { ajuda: '[peso_g horas] · carrossel de custo real (8 lâminas), com prévia antes de publicar', secao: C });
  tg.registrarComando('lote_funcoes', cmdLoteFuncoes, { ajuda: '[N] · lote de Reels das funcionalidades do sistema, sem repetir, com prévia antes de publicar', secao: C });
  tg.registrarComando('criar', cmdCriar, { ajuda: 'tema · Reel sobre um tema livre, com prévia', secao: C });
  tg.registrarComando('humor', cmdHumor, { ajuda: 'situação · vídeo com personagens e fala, roteiro para aprovar', secao: C });
  tg.registrarComando('post', cmdPost, { ajuda: 'mensagem · post estático (arte + legenda), com prévia', secao: C });
  tg.registrarComando('videos', cmdVideos, { ajuda: 'últimos vídeos gerados', secao: C });
  // Clipes reais enviados pelo Isaac no chat (vídeo do celular das impressoras)
  tg.registrarComando('clipes', async ({ chatId }) => {
    const itens = db.prepare('SELECT id, descricao, tamanho, duracao, usado_em, criado_em FROM clipes ORDER BY id DESC LIMIT 15').all();
    if (!itens.length) return tg.enviar('Nenhum clipe ainda. Mande um vídeo curto das impressoras aqui no chat (até 20 MB) que eu guardo.', { chatId });
    return tg.enviar(['🎥 <b>Clipes reais</b>', ...itens.map((c) => `#${c.id} · ${c.duracao ? `${c.duracao} s · ` : ''}${Math.round((c.tamanho || 0) / 1048576 * 10) / 10} MB${c.usado_em ? ' · publicado' : ''}${c.descricao ? ` · "${esc(c.descricao.slice(0, 60))}"` : ''}`), '', '<i>/publicar_clipe ID legenda do Instagram → prévia com botões</i>'].join('\n'), { chatId });
  }, { ajuda: 'clipes reais guardados (mande um vídeo no chat para adicionar)', secao: C });
  tg.registrarComando('publicar_clipe', async ({ chatId, args }) => {
    const m = String(args || '').trim().match(/^(\d+)\s+([\s\S]{10,})$/);
    if (!m) return tg.enviar('Use: /publicar_clipe ID legenda do Instagram (a legenda precisa ter pelo menos 10 caracteres).', { chatId });
    const clipe = db.prepare('SELECT * FROM clipes WHERE id=?').get(Number(m[1]));
    if (!clipe) return tg.enviar(`Clipe #${m[1]} não existe. Veja /clipes.`, { chatId });
    if (!s.hfMcp.conectado()) return tg.enviar('Higgsfield (MCP) desconectada: preciso dela para hospedar o vídeo.', { chatId });
    await tg.enviar(`⏳ Subindo o clipe #${clipe.id} para hospedagem e preparando o rascunho…`, { chatId });
    try {
      let url = clipe.hf_url;
      if (!url) { const up = await s.hfMcp.enviarArquivo(clipe.arquivo, 'video/mp4'); url = up.url; db.prepare('UPDATE clipes SET hf_media_id=?, hf_url=? WHERE id=?').run(up.media_id, up.url, clipe.id); }
      const legenda = m[2].trim();
      const r = db.prepare(`INSERT INTO videos(tema, prompt_imagem, prompt_video, modelo, imagem_url, video_url, status, etapa, legenda, criado_em, atualizado_em)
        VALUES(?,?,?,?,NULL,?,'PRONTO',NULL,?,?,?)`).run(`Clipe real #${clipe.id}${clipe.descricao ? ` · ${clipe.descricao.slice(0, 60)}` : ''}`, null, 'clipe real gravado pelo Isaac (sem geração)', 'clipe', url, legenda, agora(), agora());
      const videoId = Number(r.lastInsertRowid);
      db.prepare('UPDATE clipes SET video_id=? WHERE id=?').run(videoId, clipe.id);
      await aoVideoPronto(videoId);
    } catch (e) {
      return tg.enviar(`⚠️ Não consegui preparar o clipe: ${esc(e.message)}`, { chatId });
    }
  }, { ajuda: 'ID legenda · sobe um clipe real e abre a prévia com os botões de publicar', secao: C });
  tg.registrarComando('rascunhos', cmdRascunhos, { ajuda: 'publicar, agendar ou descartar rascunhos', secao: C });
  tg.registrarComando('legenda', cmdLegenda, { ajuda: 'ID texto · troca a legenda de um rascunho', secao: C });
  tg.registrarComando('agendar', cmdAgendar, { ajuda: 'ID HH:MM [DD/MM] · agenda no Instagram', secao: C });
  tg.registrarComando('tiktok', cmdTiktok, { ajuda: 'ID · leva uma publicação ao TikTok', secao: C });
  tg.registrarComando('saldo', cmdSaldo, { ajuda: 'créditos da Higgsfield e custo por vídeo', secao: C });
  tg.registrarComando('execucoes', cmdExecucoes, { ajuda: 'andamento da Fábrica de Reels', secao: C });
  tg.registrarComando('campanha', cmdCampanha, { ajuda: 'kit completo de campanha emergencial', secao: E });
  tg.registrarComando('panico', cmdPanico, { ajuda: 'para tudo (agente, engajamento, agendamentos)', secao: E });
  tg.registrarComando('retomar', cmdRetomar, { ajuda: 'desfaz a parada de emergência', secao: E });
  tg.registrarComando('urgente', cmdUrgente, { ajuda: 'tema · Reel gerado e publicado direto', secao: E });
  tg.registrarComando('dm_lote', cmdDmLote, { ajuda: 'segmento | texto · DM em lote com {nome}', secao: E });
  tg.registrarComando('cancelar_lote', cmdCancelarLote, { ajuda: 'cancela DMs de campanha pendentes', secao: E });
  tg.registrarComando('disparar', cmdDisparar, { ajuda: 'envia já as DMs aprovadas', secao: E });
  tg.registrarComando('limite_dm', cmdLimiteDm, { ajuda: 'N · teto diário de DMs', secao: E });
  tg.registrarComando('ritmo', cmdRitmo, { ajuda: 'MIN · intervalo entre DMs', secao: E });
  tg.registrarComando('janela', cmdJanela, { ajuda: 'HH:MM-HH:MM · horário do agente', secao: E });
  registrarBotoes();
}

// Vídeo criado pelo painel/API ficou pronto: vira rascunho (com a legenda dada na criação) e vai ao Telegram com os botões de publicar
async function aoVideoPronto(videoId) {
  const v = s.obterVideo(videoId);
  if (!v || v.status !== 'PRONTO' || !tg.chatPareado()) return;
  let pub = v.publicacao_id ? s.obterPublicacao(v.publicacao_id) : null;
  if (!pub) pub = await s.publicarReelNosDois(v.id, { legenda: v.legenda || '', titulo_tiktok: v.titulo_tiktok || undefined, publicar_agora: false });
  await mostrarPrevia({ video: v, publicacao: pub, titulo: `${v.tema || 'Vídeo'} — pronto para aprovar`, soTikTok: /^TikTok Negócio/.test(v.tema || '') });
  if (!v.legenda) await tg.enviar(`⚠️ Sem legenda: defina com /legenda ${pub.id} texto antes de publicar.`, { essencial: true });
}

module.exports = { iniciar, aoVideoPronto, tiktokManual, loteFuncionalidades, previaCarrossel };
