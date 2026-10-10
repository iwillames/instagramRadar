'use strict';
// ============================================================
// Fábrica de Reels — grafo: dor -> roteiro (redator+supervisor) -> vídeo
// (quadro com supervisor visual + animação) -> publicar nos dois -> catálogo
// -> relatório. Um clique gera o próximo Reel da série de dores.
// ============================================================
const fs = require('node:fs');
const path = require('node:path');
const { db, agora, obterConfigJson } = require('./db');
const grafo = require('./grafo');
const iaMod = require('./ia');
const hfMcp = require('./higgsfield_mcp');
const funcionalidades = require('./reels_funcionalidades');

// Ranking da pesquisa de 14/09/2026 (relatorios/roteiro-reel-02-*.md tem as fontes)
const DORES_SEMENTE = [
  { chave: 'quanto-cobrar', ordem: 1, titulo: 'Não sabe quanto cobrar', frase: 'Quanto cobrar por uma impressão 3D?', evidencias: 'STLFLIX BR 385 mil views; Cotrim 13D 22 mil; fórum reprapbr sem consenso desde 2013', resolve_com: 'precificação com margem', segmentos: ['geral'] },
  { chave: 'pagando-pra-trabalhar', ordem: 2, titulo: 'Vende no prejuízo e não sabe (cobra só o filamento)', frase: 'Se você cobra só o filamento, você está pagando pra trabalhar.', evidencias: '3D Geek Show 22 mil views; Zoom Digital "doando mão de obra"; WePrinter "o prejuízo aparece no fim do mês"', resolve_com: 'custo real por peça', segmentos: ['geral', 'lote', 'personalizado'] },
  { chave: 'preco-no-olho', ordem: 3, titulo: 'Preço no olho, margem invisível', frase: 'Vendo no Mercado Livre e na Shopee e não sei se lucrei.', evidencias: 'Printora e Custos3D usam a frase; "Quanto dá pra lucrar com chaveiros?" 11 mil', resolve_com: 'custo e margem por pedido', segmentos: ['lote', 'geral'] },
  { chave: 'hora-maquina', ordem: 4, titulo: 'Hora-máquina e desgaste', frase: 'Duas peças de 80 g: uma leva 4 horas, a outra 16. Cobrar por grama cobra igual.', evidencias: 'Zoom Digital; Clube 3D Brasil (R$ 6/h máquina); Galpão das Máquinas (bico, mesa, correias)', resolve_com: 'taxa de hora-máquina por impressora', segmentos: ['tecnico', 'geral'] },
  { chave: 'guerra-de-precos', ordem: 5, titulo: 'Guerra de preços / "é só plástico"', frase: 'O cliente vê dez opções por R$ 15, R$ 12, R$ 10 e acha caro.', evidencias: 'Clube 3D Brasil "fugir da guerra de preços"; OQueImporta3D "justificar o preço sem se desculpar"', resolve_com: 'custo real como argumento de preço', segmentos: ['lote', 'personalizado'] },
  { chave: 'pedido-no-post-it', ordem: 6, titulo: 'Pedido perdido no WhatsApp / planilha que mente', frase: 'Orçamento num arquivo, cliente no WhatsApp, pedido num post-it.', evidencias: 'WePrinter, Printora, Printbases; 3DManager: 30% já perderam pedido por não anotar', resolve_com: 'pedidos organizados', segmentos: ['personalizado', 'lote', 'geral'] },
  { chave: 'tudo-urgente', ordem: 7, titulo: 'Tudo é urgente — fila sem prazo', frase: 'Impressora parada na pior hora e cliente pressionando prazo.', evidencias: 'Zoom Digital "farm sem caos"; Clube 3D: atrasou uma semana, cliente cancelou e avisou o grupo do bairro', resolve_com: 'fila de produção com prazo por máquina', segmentos: ['tecnico', 'lote', 'geral'] },
  { chave: 'falha-come-o-lucro', ordem: 8, titulo: 'Falha/refugo que come o lucro', frase: 'Uma impressão que falha come o lucro de várias. E quase ninguém coloca isso no preço.', evidencias: 'Zoom Digital "quanto custa uma impressão ruim"; CaniveteMEI reserva 7% para falhas', resolve_com: 'refugo dentro do custo', segmentos: ['resina', 'geral'] },
  { chave: 'da-dinheiro', ordem: 9, titulo: 'Impressão 3D dá dinheiro ou é ilusão?', frase: 'Investi R$ 10 mil em impressoras e não sei se o negócio se paga.', evidencias: 'STLFLIX 155 mil; Ateliê Júpiter 102 mil; Leandro Fellipe 78 mil; Marcos Cruz 61 mil', resolve_com: 'enxergar o resultado por pedido', segmentos: ['geral'] },
  { chave: 'filamento-acaba', ordem: 10, titulo: 'Filamento acaba do nada', frase: 'O filamento acaba do nada — ou você compra demais e prende dinheiro em estoque.', evidencias: 'Custos3D, Printora, WePrinter (landing pages)', resolve_com: 'consumo por peça (parcial)', segmentos: ['lote', 'geral'] },
];
// Reels já publicados antes da fábrica existir (mantém o catálogo do agente coerente)
const REELS_SEMENTE = [
  { chave: 'pagando', dor_chave: 'pagando-pra-trabalhar', permalink: 'https://www.instagram.com/reel/DdSaynLGv5N/', dor: 'cobrar só o filamento e pagar pra trabalhar', frase: 'se você cobra só o filamento, está pagando pra trabalhar', segmentos: ['geral', 'lote', 'personalizado'] },
  { chave: 'falha', dor_chave: 'falha-come-o-lucro', permalink: 'https://www.instagram.com/reel/DdScTZpjCeA/', dor: 'a impressão que falha come o lucro de várias', frase: 'uma impressão que falha come o lucro de várias — e quase ninguém coloca isso no preço', segmentos: ['resina', 'geral'] },
  { chave: 'hora', dor_chave: 'hora-maquina', permalink: 'https://www.instagram.com/reel/DdSfFk0gkRd/', dor: 'hora-máquina: 80 g em 4 h ou em 16 h', frase: 'duas peças de 80 g, uma leva 4 horas e a outra 16 — cobrar por grama cobra igual as duas', segmentos: ['tecnico', 'geral'] },
  { chave: 'postit', dor_chave: 'pedido-no-post-it', permalink: 'https://www.instagram.com/reel/DdSgdK8AvO1/', dor: 'pedido no post-it e no WhatsApp', frase: 'orçamento num arquivo, cliente no WhatsApp, pedido num post-it', segmentos: ['personalizado', 'lote', 'geral'] },
  { chave: 'quanto', dor_chave: 'quanto-cobrar', permalink: 'https://www.instagram.com/reel/DdU22LWlLfe/', dor: 'quanto cobrar por uma impressão 3D', frase: 'quanto cobrar por uma impressão 3D? se a resposta é peso × preço do quilo, você ainda não sabe', segmentos: ['geral'] },
];

function semear() {
  const insD = db.prepare('INSERT OR IGNORE INTO dores(chave, ordem, titulo, frase, evidencias, resolve_com, segmentos, criado_em) VALUES(?,?,?,?,?,?,?,?)');
  for (const d of DORES_SEMENTE) insD.run(d.chave, d.ordem, d.titulo, d.frase, d.evidencias, d.resolve_com, JSON.stringify(d.segmentos), agora());
  const insR = db.prepare('INSERT OR IGNORE INTO reels_catalogo(chave, dor_chave, permalink, dor, frase, segmentos, criado_em) VALUES(?,?,?,?,?,?,?)');
  for (const r of REELS_SEMENTE) insR.run(r.chave, r.dor_chave, r.permalink, r.dor, r.frase, JSON.stringify(r.segmentos), agora());
  funcionalidades.semear();
}

function listarDores() {
  return db.prepare('SELECT * FROM dores ORDER BY ordem').all().map((d) => ({ ...d, segmentos: JSON.parse(d.segmentos || '[]'), reels: db.prepare('SELECT chave, permalink FROM reels_catalogo WHERE dor_chave=?').all(d.chave) }));
}
function listarReels() {
  return db.prepare('SELECT * FROM reels_catalogo ORDER BY criado_em').all().map((r) => ({ ...r, segmentos: JSON.parse(r.segmentos || '[]') }));
}
// Funcionalidades ficam fora da fila de dores: só saem pelo lote (/lote_funcoes), que avisa no Telegram antes de publicar
function proximaDor() {
  return listarDores().find((d) => !d.reels.length && !funcionalidades.eFuncionalidade(d.chave)) || null;
}

// Ligações com o servidor (evita require circular): criarVideo, aguardarVideo, publicarNosDois
let liga = null;
function configurar(fns) { liga = fns; }

const slug = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

function nosDoReel({ modelo, publicar }) {
  return [
    {
      id: 'dor', titulo: 'Escolher a dor', maxRodadas: 1,
      executar: (ctx) => {
        const chave = ctx.entrada.dor_chave;
        const d = chave ? listarDores().find((x) => x.chave === chave) : proximaDor();
        if (!d) throw new Error(chave ? `Dor "${chave}" não existe` : 'Todas as dores do ranking já têm Reel — cadastre novas dores');
        return d;
      },
    },
    {
      id: 'roteiro', titulo: 'Roteiro (redator IA + supervisor)', maxRodadas: 2, aoEstourar: 'seguir',
      // Reel de funcionalidade (dor "func-*") leva os fatos verificados no código do app ao redator e ao supervisor
      executar: (ctx, { correcao }) => iaMod.redigirRoteiro({ dor: ctx.dor, reelsAnteriores: listarReels(), correcao, extra: (funcionalidades.contexto(ctx.dor.chave) || {}).extra || '' }),
      verificar: async (ctx, roteiro) => {
        const v = await iaMod.supervisionarRoteiro({ roteiro, dor: ctx.dor, reelsAnteriores: listarReels(), excecoes: (funcionalidades.contexto(ctx.dor.chave) || {}).excecoes || '' });
        if (String(roteiro.titulo_tiktok || '').length > hfMcp.TIKTOK_TITULO_MAX) { v.aprovado = false; (v.problemas = v.problemas || []).push(`titulo_tiktok com ${roteiro.titulo_tiktok.length} caracteres (máx. 150)`); }
        return v;
      },
    },
    {
      id: 'video', titulo: 'Quadro (supervisor visual) + vídeo', maxRodadas: 1,
      executar: async (ctx) => {
        const r = ctx.roteiro;
        const id = liga.criarVideo({ tema: r.tema, prompt_imagem: `${r.prompt_imagem}${r.versao_clara ? ' LIGHT version: white/light-grey background, orange accents.' : ''}`, prompt_video: r.prompt_video, modelo });
        grafo.registrar('info', `#${ctx.execucaoId} vídeo #${id} em geração (${modelo})`);
        const v = await liga.aguardarVideo(id, 25 * 60000);
        if (v.status !== 'PRONTO') throw new Error(`vídeo #${id} terminou com ${v.status}: ${v.erro || ''}`);
        return { video_id: id, video_url: v.video_url, imagem_url: v.imagem_url, supervisao: v.supervisao };
      },
    },
    {
      id: 'publicar', titulo: publicar ? 'Publicar nos dois (Instagram + TikTok)' : 'Preparar publicação (rascunho)', maxRodadas: 1,
      executar: async (ctx) => {
        const r = ctx.roteiro;
        const res = await liga.publicarNosDois(ctx.video.video_id, { legenda: r.legenda_instagram, titulo_tiktok: r.titulo_tiktok, clima: r.clima_musica, publicar_agora: Boolean(publicar) });
        if (publicar && res.instagram && !res.instagram.ok && res.tiktok && !res.tiktok.ok) throw new Error(`falhou nos dois: IG ${res.instagram.erro} · TT ${res.tiktok.erro}`);
        return res;
      },
    },
    {
      id: 'catalogo', titulo: 'Registrar no catálogo do agente', maxRodadas: 1,
      executar: (ctx) => {
        const r = ctx.roteiro; const pub = ctx.publicar.publicacao || ctx.publicar;
        const chave = `${slug(ctx.dor.chave)}-${ctx.video.video_id}`;
        db.prepare('INSERT OR REPLACE INTO reels_catalogo(chave, dor_chave, permalink, tiktok_publish_id, dor, frase, segmentos, video_id, publicacao_id, criado_em) VALUES(?,?,?,?,?,?,?,?,?,?)')
          .run(chave, ctx.dor.chave, pub && pub.permalink || null, pub && pub.tiktok_publish_id || null, ctx.dor.titulo, r.gancho.replace(/\s+/g, ' ').trim().toLowerCase().replace(/\.$/, ''), JSON.stringify(ctx.dor.segmentos || ['geral']), ctx.video.video_id, pub && pub.id || null, agora());
        return { chave };
      },
    },
    {
      id: 'relatorio', titulo: 'Relatório em relatorios/', maxRodadas: 1,
      executar: (ctx) => {
        const r = ctx.roteiro; const pub = ctx.publicar.publicacao || ctx.publicar; const dir = path.join(__dirname, '..', 'relatorios');
        const arquivo = path.join(dir, `reel-auto-${ctx.video.video_id}-${slug(ctx.dor.chave)}.md`);
        const md = `# Reel automático · ${r.tema} · ${new Date().toLocaleDateString('pt-BR')}\n\nGerado pela Fábrica de Reels (grafo #${ctx.execucaoId}).\n\n## Dor\n**${ctx.dor.titulo}** — "${ctx.dor.frase}"\nEvidências: ${ctx.dor.evidencias || '-'}\n\n## Gancho\n> ${r.gancho}\n\n## Cena\n${r.justificativa}\n\n- Prompt imagem: ${r.prompt_imagem}\n- Prompt vídeo: ${r.prompt_video}\n- Versão clara: ${r.versao_clara ? 'sim' : 'não'} · Modelo: ${modelo}\n- Supervisão visual: ${(ctx.video.supervisao || '-').replace(/\n/g, ' | ')}\n\n## Legenda (Instagram)\n${r.legenda_instagram}\n\n## TikTok\n${r.titulo_tiktok} (clima ${r.clima_musica})\n\n## Publicação\n- Vídeo #${ctx.video.video_id}: ${ctx.video.video_url}\n- Instagram: ${pub && pub.permalink ? pub.permalink : (publicar ? (ctx.publicar.instagram && ctx.publicar.instagram.erro) || '-' : 'rascunho #' + (pub && pub.id))}\n- TikTok: ${ctx.publicar.tiktok ? (ctx.publicar.tiktok.ok ? `${ctx.publicar.tiktok.status} · ♪ ${ctx.publicar.tiktok.musica || ''}` : ctx.publicar.tiktok.erro) : '-'}\n`;
        fs.writeFileSync(arquivo, md, 'utf8');
        ctx.resultado = { video_id: ctx.video.video_id, publicacao: pub && pub.id, permalink: pub && pub.permalink, tiktok: ctx.publicar.tiktok, relatorio: path.basename(arquivo), dor: ctx.dor.chave, tema: r.tema };
        return { arquivo: path.basename(arquivo) };
      },
    },
  ];
}

function iniciarReel({ dor_chave = null, modelo = 'veo3_1_lite', publicar = true } = {}) {
  if (!liga) throw new Error('Fábrica não configurada');
  if (!iaMod.disponivel()) throw new Error('A fábrica precisa da IA (ANTHROPIC_API_KEY)');
  if (!hfMcp.conectado()) throw new Error('Conecte a conta Higgsfield (MCP) em Configurações');
  return grafo.iniciar({ nome: 'reel', nos: nosDoReel({ modelo, publicar }), entrada: { dor_chave, modelo, publicar } });
}

module.exports = { semear, listarDores, listarReels, proximaDor, configurar, iniciarReel, DORES_SEMENTE };
