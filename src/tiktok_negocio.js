'use strict';
// ============================================================
// Linha "Negócio de impressão 3D" para o TikTok (decisão do Isaac, 18/09/2026)
// Análise do TikTok: o que viraliza para o NOSSO comprador não é ASMR de brinquedo, e sim
// "quanto cobrar", "produtos que vendem e ninguém fala", "3 nichos pouco explorados",
// "quer começar um negócio?" — título com pergunta, lista de 3 na tela, fala direta com o maker,
// legenda pedindo comentário. Três vídeos por semana, nos picos (12:30 e sábado 11:00),
// dentro dos 3 extras do orçamento. Gera ~1 h antes do horário, manda a prévia ao Telegram com os
// botões de publicar e NADA vai ao ar sem o OK do Isaac (regra de 18/09: verificado 100%).
// ============================================================
const { db, agora, obterConfig, definirConfig } = require('./db');
const orcamento = require('./orcamento');

let d = null;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const log = (nivel, texto) => { try { d.agente.registrar(nivel, 'tiktok_negocio', texto); } catch { console.log('[tiktok_negocio]', texto); } };
const avisar = (texto, opcoes) => { try { return d.telegram.enviar(texto, opcoes).catch(() => {}); } catch { return null; } };
const hojeLocal = () => { const x = new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const hm = (s) => { const [h, m] = String(s || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
let emExecucao = false;

// Temas em rodízio (o gancho é a pergunta que o público digita na busca)
const TEMAS = [
  { chave: 'quanto-cobrar', titulo: 'Quanto cobrar por uma impressão 3D?', frase: 'Peso × preço do quilo não é preço, é chute: entra energia, desgaste, falha e o seu tempo.', lista: ['filamento é só uma parte do custo', 'energia e desgaste da máquina entram na conta', 'a peça que falhou também tem de ser paga'], resolve_com: 'o WilPrintFlow calcula o custo real por peça e mostra a margem antes de você mandar o preço',
    cena: 'a Brazilian maker at a workbench holding a freshly printed orange part next to a running 3D printer, a small kitchen scale and a phone with a calculator open', fala: 'Faz a conta antes de cobrar.' },
  { chave: 'produtos-que-vendem', titulo: 'Produtos de impressão 3D que vendem e quase ninguém fala', frase: 'Organizadores sob medida, acessórios de board game e adaptadores de acessibilidade têm demanda alta e pouca concorrência.', lista: ['organizadores sob medida para gaveta e cabo', 'acessórios para board game (cartas, peças)', 'adaptadores ergonômicos de acessibilidade'], resolve_com: 'com fila de produção e custo por peça você sabe qual desses dá lucro de verdade',
    cena: 'a Brazilian maker at a workbench with neatly arranged 3D printed drawer organizers, board game card holders and an ergonomic grip adapter, a 3D printer running behind', fala: 'Isso aqui vende muito.' },
  { chave: '3-nichos', titulo: '3 nichos pouco explorados na impressão 3D', frase: 'Todo mundo cai em vaso, action figure e chaveiro; o dinheiro está onde a personalização resolve um problema específico.', lista: ['peças de reposição para eletrodomésticos', 'suportes e gabaritos para oficinas', 'sinalização e brindes para pequenas empresas'], resolve_com: 'cada pedido vira orçamento com custo real e prazo, sem planilha',
    cena: 'a Brazilian maker in a small workshop showing a 3D printed replacement knob for an appliance, a tool holder jig and a small printed business sign, a 3D printer running behind', fala: 'O dinheiro está no nicho.' },
  { chave: 'comecar-negocio', titulo: 'Quer começar um negócio com impressão 3D?', frase: 'Uma impressora, um nicho e uma conta certa: quem começa cobrando por grama fecha em seis meses.', lista: ['escolha um nicho, não "qualquer coisa"', 'saiba o custo por hora da sua máquina', 'controle a fila para não prometer prazo no chute'], resolve_com: 'o WilPrintFlow faz a conta e a fila por você',
    cena: 'a young Brazilian entrepreneur at a home desk with a single 3D printer running, a notebook showing an order queue and a freshly printed orange part', fala: 'Comece com a conta certa.' },
];

// Roteiro montado em código, sem a API do Claude (pedido do Isaac, 03/10/2026). Tudo vem do tema;
// a conferência é humana, na prévia do Telegram. Fala única de até 6 palavras e música, como as regras de roteiro.
const HASHTAGS = '#impressao3d #impressora3d #impressao3dbrasil';
function roteiroSemIa(tema, duracao) {
  const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  return {
    tema: tema.titulo,
    versao_clara: false,
    prompt_imagem: `Photorealistic vertical 9:16 frame, real workshop. ${tema.cena}. Natural light, color palette strictly orange accents with black and white. Large bold Brazilian Portuguese text at the top of the frame: "${tema.titulo}". A black strip at the bottom with the brand name "WilPrintFlow" in orange, clearly legible.`,
    prompt_video: `One continuous shot, no cuts, ${duracao} seconds. Slow camera push-in. The 3D printer keeps printing with small realistic movements; the person picks up the printed part, looks at it, then looks at the camera. Near the end the person says one short line in clear, slow Brazilian Portuguese: "${tema.fala}". Soft instrumental background music from start to end, with subtle workshop ambient sound. The bottom black strip with "WilPrintFlow" stays still.`,
    legenda_instagram: `${tema.titulo}\n\n${tema.lista.map((l) => `🟠 ${maiuscula(l)}`).join('\n')}\n\n✅ ${maiuscula(tema.resolve_com)}.\n\nTeste grátis no link da bio: 14 dias, acesso completo, sem cartão.\n\nE você, como faz hoje? Comenta aí 👇\n\n${HASHTAGS}`,
    titulo_tiktok: `${tema.titulo} Comenta aí 👇 ${HASHTAGS}`.slice(0, 150),
  };
}

// Grade da semana: dia (0=domingo) → horário de publicação sugerido e modelo
const GRADE = {
  2: { publicar: '12:30', modelo: 'wan3_0', rotulo: 'destaque 12 s' },
  4: { publicar: '12:30', modelo: 'veo3_1_lite_som', rotulo: '8 s' },
  6: { publicar: '11:00', modelo: 'veo3_1_lite_som', rotulo: '8 s' },
};
const ANTECEDENCIA_MIN = 60;

function proximoTema() {
  const usados = TEMAS.map((t) => ({ t, em: obterConfig(`tiktok_negocio_tema_${t.chave}`) || '' }));
  usados.sort((a, b) => a.em.localeCompare(b.em)); // o mais antigo (ou nunca usado) primeiro
  return usados[0].t;
}

function slotDeHoje() {
  const cfg = d.agente.obterCfg();
  const g = GRADE[new Date().getDay()];
  if (!g) return null;
  return { ...g, publicar: cfg[`tiktok_negocio_${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'][new Date().getDay()]}`] || g.publicar };
}

async function executar({ forcar = false, temaChave = null, modelo = null } = {}) {
  const cfg = d.agente.obterCfg();
  const hoje = hojeLocal();
  if (emExecucao) return { pulado: 'já em execução' };
  const slot = slotDeHoje();
  if (!forcar) {
    if (Number(cfg.tiktok_negocio) !== 1) return { pulado: 'linha TikTok Negócio desligada' };
    if (!slot) return { pulado: 'hoje não tem vídeo desta linha' };
    if (obterConfig('tiktok_negocio_ultimo') === hoje) return { pulado: 'o de hoje já foi gerado' };
    const min = new Date().getHours() * 60 + new Date().getMinutes();
    if (min < hm(slot.publicar) - ANTECEDENCIA_MIN || min > hm(slot.publicar) + 90) return { pulado: 'fora da janela de geração' };
  }
  emExecucao = true;
  try {
    if (!d.hfMcp.conectado()) throw new Error('Higgsfield (MCP) desconectada');
    const tema = (temaChave && TEMAS.find((t) => t.chave === temaChave)) || proximoTema();
    const mod = modelo || (slot ? slot.modelo : 'veo3_1_lite_som');
    const m = d.hfMcp.modeloVideo(mod);
    const duracao = Number((m.params && m.params.duration) || 8);

    // custo e teto do mês (é um extra: usa só o que sobra da reserva dos diários)
    let custo = null;
    try { const [img, vid] = await Promise.all([d.hfMcp.custo('generate_image', { model: d.hfMcp.MODELO_IMAGEM, prompt: 'preflight', aspect_ratio: '9:16', quality: 'high' }), d.hfMcp.custo('generate_video', { model: m.modeloId || m.id, prompt: 'preflight', aspect_ratio: '9:16', ...m.params })]); custo = (img.creditos || 0) + (vid.creditos || 0); } catch { custo = null; }
    const orc = await orcamento.checar(d.hfMcp, custo ?? 0);
    // Adiado conta como "o de hoje já foi": sem isso o laço de 1 min repetia o aviso no Telegram a janela inteira (03/10/2026)
    if (!orc.ok) { if (!forcar) definirConfig('tiktok_negocio_ultimo', hoje); log('aviso', `TikTok Negócio adiado pelo orçamento: ${orc.motivo}`); avisar(`💳 <b>TikTok Negócio adiado</b>\n${esc(orc.motivo)}`); return { pulado: `orçamento: ${orc.motivo}` }; }

    definirConfig('tiktok_negocio_ultimo', hoje);
    definirConfig(`tiktok_negocio_tema_${tema.chave}`, agora());
    log('info', `TikTok Negócio: tema "${tema.titulo}" · ${duracao} s com ${mod} (${custo ?? '?'} créditos)`);
    avisar(`🎯 <b>TikTok Negócio</b> começou\nTema: <b>${esc(tema.titulo)}</b>\n${duracao} s · ${custo ?? '?'} créditos · publicação sugerida ${slot ? slot.publicar : 'quando aprovar'}\nVai chegar a prévia com os botões; nada sai sem o seu OK.`);

    // roteiro no formato TikTok (pergunta + lista de 3 + uma fala + música), montado em código: zero chamada ao Claude
    const roteiro = roteiroSemIa(tema, duracao);
    if (/�/.test(roteiro.legenda_instagram || '') || String(roteiro.legenda_instagram || '').includes('??')) throw new Error('legenda veio com caracteres corrompidos');

    // vídeo (a partir daqui gasta crédito) com a legenda já gravada; semIa = quadro sem supervisor de IA
    const videoId = d.criarVideo({ tema: `TikTok Negócio · ${roteiro.tema}`, prompt_imagem: roteiro.prompt_imagem, prompt_video: roteiro.prompt_video, modelo: mod, semIa: true });
    db.prepare('UPDATE videos SET legenda=?, titulo_tiktok=?, atualizado_em=? WHERE id=?').run(roteiro.legenda_instagram, roteiro.titulo_tiktok, agora(), videoId);
    orcamento.registrarGasto(custo ?? 0);
    definirConfig(`tiktok_negocio_video_${hoje}`, String(videoId));
    const inicio = Date.now(); let video = null;
    while (Date.now() - inicio < 35 * 60000) {
      await dormir(20000);
      video = d.obterVideo(videoId);
      if (video && video.status !== 'GERANDO') break;
    }
    if (!video || video.status !== 'PRONTO') throw new Error(`vídeo #${videoId} não ficou pronto (${video ? `${video.status}: ${video.erro || ''}` : 'tempo esgotado'})`);

    // prévia com botões: publicar nos dois / só Instagram / agendar / descartar — decisão do Isaac
    await d.aoVideoPronto(videoId);
    log('info', `TikTok Negócio: vídeo #${videoId} pronto e enviado ao Telegram para aprovação ("${tema.titulo}")`);
    return { ok: true, video_id: videoId, tema: tema.chave };
  } catch (e) {
    log('erro', `TikTok Negócio falhou: ${e.message}`);
    avisar(`⚠️ <b>TikTok Negócio</b> falhou: ${esc(e.message)}`);
    return { erro: e.message };
  } finally { emExecucao = false; }
}

function estado() {
  const cfg = d.agente.obterCfg();
  const hoje = hojeLocal();
  const vid = obterConfig(`tiktok_negocio_video_${hoje}`);
  return {
    ligado: Number(cfg.tiktok_negocio) === 1,
    grade: Object.entries(GRADE).map(([dia, g]) => ({ dia: ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'][dia], ...g })),
    slot_hoje: slotDeHoje(), feito_hoje: obterConfig('tiktok_negocio_ultimo') === hoje, em_execucao: emExecucao,
    proximo_tema: proximoTema().titulo, video_hoje: vid ? d.obterVideo(vid) : null,
    temas: TEMAS.map((t) => ({ chave: t.chave, titulo: t.titulo, usado_em: obterConfig(`tiktok_negocio_tema_${t.chave}`) || null })),
  };
}

function registrarTelegram() {
  const tg = d.telegram;
  tg.registrarComando('tiktok_negocio', async ({ chatId }) => {
    const e = estado();
    const linhas = [
      `🎯 <b>TikTok Negócio</b>: ${e.ligado ? 'ligado' : 'desligado'}`,
      ...e.grade.map((g) => `• ${g.dia} ${g.publicar} · ${g.rotulo}`),
      `Próximo tema: <b>${esc(e.proximo_tema)}</b>`,
      e.slot_hoje ? (e.feito_hoje ? 'Hoje: já gerado, veja a prévia acima' : `Hoje: gera às ${String(Math.floor((hm(e.slot_hoje.publicar) - ANTECEDENCIA_MIN) / 60)).padStart(2, '0')}:${String((hm(e.slot_hoje.publicar) - ANTECEDENCIA_MIN) % 60).padStart(2, '0')}`) : 'Hoje não tem vídeo desta linha',
      '<i>/tiktok_negocio_agora [tema] gera já (temas: quanto-cobrar, produtos-que-vendem, 3-nichos, comecar-negocio)</i>',
    ];
    return tg.enviar(linhas.join('\n'), { chatId });
  }, { ajuda: 'linha "Negócio de impressão 3D" para o TikTok (grade e próximo tema)', secao: 'Criar conteúdo' });
  tg.registrarComando('tiktok_negocio_agora', async ({ chatId, args }) => {
    const chave = String(args || '').trim() || null;
    const tema = chave ? TEMAS.find((t) => t.chave === chave) : proximoTema();
    if (!tema) return tg.enviar('Tema desconhecido. Use: quanto-cobrar, produtos-que-vendem, 3-nichos, comecar-negocio', { chatId });
    return tg.pedirConfirmacao(`Gerar agora o vídeo TikTok Negócio "${tema.titulo}" (8 s, ~14 créditos)? A prévia chega com os botões; nada sai sem o seu OK.`, async () => {
      executar({ forcar: true, temaChave: tema.chave, modelo: 'veo3_1_lite_som' }).catch(() => {});
      return tg.enviar('Gerando… aviso quando a prévia estiver pronta.', { chatId });
    }, { chatId, rotulo: 'Gerar' });
  }, { ajuda: '[tema] · gera já um vídeo desta linha (com confirmação)', secao: 'Criar conteúdo' });
}

function iniciar(deps) {
  d = deps;
  registrarTelegram();
  setInterval(() => { executar().catch((e) => log('erro', `TikTok Negócio: ${e.message}`)); }, 60000).unref();
}

module.exports = { iniciar, executar, estado, TEMAS, GRADE };
