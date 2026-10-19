'use strict';
// ============================================================
// Série "Coisas que só quem imprime em 3D entende" (relatorios/roteiros-humor-3d.md).
// O vídeo diário segue esta fila, um episódio por dia, em vez de clonar o Reel campeão:
// em 18/09/2026 o "campeão" tinha virado quatro versões da mesma piada (falha no fim da impressão)
// e o Isaac descartou o rascunho por tema repetido e efeito exagerado (peça derretendo, placa caindo).
// Formato que rende (Humor 04 = 2.453 views): animação 3D estilo filme de família com o BICO,
// a impressora-personagem, e o maker. Uma fala curta, música, e a graça vem da expressão, não de destruição.
// ============================================================
const { db, obterConfig, definirConfig } = require('./db');

const ESTILO = 'Estilo visual fixo da série: quadro vertical 9:16 de filme de animação 3D de alta qualidade (tipo Pixar), engraçado e acolhedor. Personagens fixos: BICO, uma impressora 3D de desenho, estrutura preta com detalhes laranja, um visor frontal pequeno que mostra dois olhos expressivos de desenho, bico laranja aceso; e o maker, jovem cansado e simpático de avental laranja. Oficina pequena de impressão 3D, paleta laranja, preto e branco, faixa preta no rodapé com "WilPrintFlow" em laranja, parada.';
const CONTENCAO = 'EFEITOS CONTIDOS (ordem do Isaac): nada derrete, nada explode, nenhuma peça, placa ou objeto cai, voa ou é arrastado. A impressora não se deforma. Movimentos pequenos e plausíveis. A graça vem das expressões dos olhos do BICO, da reação do maker e do tempo de comédia. IMPORTANTE: no prompt_video NÃO escreva essa lista de proibições nem em forma negativa (modelo de vídeo ignora negação e pode ser induzido pela palavra). Descreva só o que acontece, de forma positiva: "the printer stays perfectly still and intact, the part stays in place on the bed, calm small movements, only eyes and posture change".';

// Episódios ainda não usados (já foram ao ar: espaguete das 3 da manhã, "faltam 10 minutos", "é só plástico", "faltava 1%")
const EPISODIOS = [
  { chave: 'imprime-rapidinho', titulo: 'Imprime rapidinho pra mim?', dor: 'todo pedido é urgente e o prazo não cabe na máquina',
    cena: 'O maker segura o celular com a mensagem "Imprime rapidinho pra mim? É pra hoje 🙏" bem legível. Ao lado, o visor do BICO mostra os olhos arregalados e, embaixo, "11 h 42 min". O BICO olha para o celular, depois para a câmera, sem acreditar. O maker suspira e apoia a testa na mão.',
    fala: 'Rapidinho? Onze horas.', quem: 'BICO', texto_tela: '"Imprime rapidinho pra mim?"', clima: 'energico', cta: true,
    gancho: 'Na impressão 3D não existe "rapidinho". Existe fila.' },
  { chave: 'faltaram-duas-camadas', titulo: 'Faltaram duas camadas', dor: 'o filamento acaba no pior momento porque ninguém calculou o consumo do pedido',
    cena: 'Uma peça laranja quase pronta sobre a mesa do BICO, visivelmente sem o topo. No suporte, o carretel está vazio, só o papelão girando devagar. O BICO olha para o carretel vazio, depois para a peça, e os olhos ficam tristes. O maker aparece com um rolo novo na mão, tarde demais, e para no meio do passo.',
    fala: 'Acabou. Faltavam duas.', quem: 'BICO', texto_tela: 'O filamento acabou faltando 2 camadas.', clima: 'calmo', cta: true,
    gancho: 'Sempre acaba no pior momento.' },
  { chave: 'primeira-camada', titulo: 'Só vou olhar a primeira camada', dor: null,
    cena: 'O maker agachado, com o rosto a um palmo da mesa do BICO, hipnotizado pela primeira camada laranja sendo desenhada. Os olhos dele vão de um lado para o outro acompanhando o bico, como em jogo de tênis. Os olhos do BICO acompanham o maker, achando graça. Ao fundo, fora de foco, um prato de jantar esfriando na mesa.',
    fala: 'Só a primeira camada…', quem: 'o maker, sussurrando', texto_tela: '40 minutos depois:', clima: 'calmo', cta: false,
    gancho: 'Primeira camada é melhor que série.' },
  { chave: 'comprei-pra-economizar', titulo: 'Comprei pra economizar', dor: 'ninguém sabe se a impressora dá dinheiro ou só gasta',
    cena: 'Estante atrás do BICO lotada de rolos de filamento de várias cores, bicos de reposição, uma mesa reserva e uma caixa de upgrade. No centro da bancada, solitário, um único suporte de celular laranja impresso. O maker olha o suportezinho, depois a estante cheia, e coça a cabeça. O BICO faz cara de inocente, olhando para o lado.',
    fala: 'Era pra economizar.', quem: 'o maker', texto_tela: '"Vou comprar uma impressora 3D pra economizar." 6 meses depois:', clima: 'energico', cta: true,
    gancho: 'O suporte de celular mais caro do Brasil.' },
  { chave: 'arqueologia-de-suporte', titulo: 'Arqueologia de suporte', dor: 'o tempo de acabamento nunca entra no preço',
    cena: 'O maker, com um alicate de bico e um pincelzinho, limpa com todo cuidado os suportes de uma peça laranja, como um arqueólogo limpando um fóssil; tem uma lupa e farelo de plástico na bancada e um curativo em um dedo. O BICO assiste de lado, com os olhos meio fechados de tédio, e boceja.',
    fala: 'Seis horas tirando suporte.', quem: 'o maker', texto_tela: 'Imprimir: 6 horas. Tirar o suporte: 6 horas também.', clima: 'energico', cta: true,
    gancho: 'Ninguém cobra por essa parte, e deveria.' },
  { chave: 'nivelar-a-mesa', titulo: 'Nivelando a mesa pela décima vez', dor: null,
    cena: 'O maker, concentradíssimo, passa uma folha de papel entre o bico e a mesa do BICO, ajustando um parafuso de nivelamento com a outra mão, língua de fora. Na bancada, uma pilha de folhas de papel amassadas. O BICO revira os olhos no visor e olha para a câmera com paciência de santo.',
    fala: 'De novo? Tá nivelado!', quem: 'BICO', texto_tela: 'Nivelando a mesa. Pela décima vez hoje.', clima: 'energico', cta: false,
    gancho: 'A folha de papel é a ferramenta mais usada da oficina.' },

  // Segunda leva (19/09/2026): mesma receita dos três que passaram de 750 de alcance — BICO + maker, uma fala, 8 s, perrengue de identificação
  { chave: 'so-mais-uma-impressora', titulo: 'Só mais uma impressora', dor: 'ninguém sabe se a próxima máquina se paga',
    cena: 'O maker entra na oficina abraçado a uma caixa grande de impressora nova, com um sorriso culpado. Na bancada já há duas impressoras paradas ao lado do BICO. O BICO olha para a caixa, depois para as duas máquinas paradas, depois para a câmera, com uma sobrancelha levantada no visor.',
    fala: 'Essa vai se pagar. Juro.', quem: 'o maker', texto_tela: '"Só mais uma impressora e eu dou conta."', clima: 'energico', cta: true,
    gancho: 'A terceira impressora nunca é a última.' },
  { chave: 'cliente-mandou-foto', titulo: 'O cliente mandou o "arquivo"', dor: 'pedido sem especificação vira retrabalho e prazo furado',
    cena: 'O maker olha o celular com uma mensagem legível: "Segue o arquivo 👍" e, embaixo, a miniatura de uma foto tremida de um desenho feito à caneta num guardanapo. Ele vira o celular devagar para o BICO. O BICO aproxima os olhos do visor, aperta os olhos tentando entender, e desiste.',
    fala: 'Isso é um guardanapo.', quem: 'BICO', texto_tela: 'Cliente: "te mandei o arquivo 3D"', clima: 'energico', cta: true,
    gancho: 'O STL mais famoso do Brasil: a foto do guardanapo.' },
  { chave: 'secar-filamento', titulo: 'O filamento pegou umidade', dor: null,
    cena: 'O maker segura um rolo de filamento laranja perto do ouvido, de olhos fechados, concentrado como quem escuta uma concha do mar. Ao lado, um secador de filamento aceso e um potinho de sílica. O BICO observa com cara de quem já viu essa cena muitas vezes e suspira no visor.',
    fala: 'Tá estalando. Pegou umidade.', quem: 'o maker', texto_tela: 'Todo maker vira meteorologista.', clima: 'calmo', cta: false,
    gancho: 'Quem nunca escutou o rolo pra saber se tá úmido?' },
  { chave: 'frete-mais-caro', titulo: 'O frete custa mais que a peça', dor: 'o preço da peça ignora embalagem, frete e taxa do marketplace',
    cena: 'Sobre a bancada, um chaveiro laranja minúsculo ao lado de uma caixa de papelão enorme cheia de plástico-bolha. O maker segura uma calculadora e olha da pecinha para a caixa, confuso. O BICO olha a caixa gigante de cima a baixo no visor, impressionado.',
    fala: 'O frete custou mais que a peça.', quem: 'o maker', texto_tela: 'Peça: R$ 12. Frete e embalagem: R$ 27.', clima: 'energico', cta: true,
    gancho: 'Vender barato e pagar o frete do próprio bolso: quem nunca?' },
  { chave: 'primeira-venda', titulo: 'A primeira venda', dor: null,
    cena: 'O maker olha o celular, que mostra a notificação legível "Pagamento recebido 💸", e fica paralisado de boca aberta. Depois olha para o BICO com os olhos brilhando. O BICO arregala os olhos no visor e pisca duas vezes, emocionado, com um coraçãozinho laranja aparecendo no canto do visor.',
    fala: 'Vendemos a primeira!', quem: 'o maker', texto_tela: 'A primeira venda a gente nunca esquece.', clima: 'energico', cta: false,
    gancho: 'Marca quem estava com você na primeira venda.' },
  { chave: 'orcamento-de-cabeca', titulo: 'Orçamento de cabeça', dor: 'orçar de cabeça na frente do cliente é dar desconto sem saber',
    cena: 'O maker olha para cima, contando nos dedos, murmurando, enquanto o celular na outra mão mostra a mensagem legível "Quanto fica?". Acima da cabeça dele flutuam números laranja desencontrados: "80 g", "4 h", "R$ ???". O BICO acompanha os números com os olhos, de um lado para o outro, e fica tonto.',
    fala: 'Uns trinta? Acho.', quem: 'o maker', texto_tela: '"Quanto fica?" — calculando de cabeça:', clima: 'energico', cta: true,
    gancho: 'Todo "uns trinta" é um desconto que você não sabia que deu.' },
];

const usados = () => { try { return JSON.parse(obterConfig('serie_humor_usados') || '{}'); } catch { return {}; } };
function proximo() { const u = usados(); return EPISODIOS.find((e) => !u[e.chave]) || null; }
function marcarUsado(chave, info = {}) { const u = usados(); u[chave] = { em: new Date().toISOString(), ...info }; definirConfig('serie_humor_usados', JSON.stringify(u)); }
function desmarcar(chave) { const u = usados(); delete u[chave]; definirConfig('serie_humor_usados', JSON.stringify(u)); }
function fila() { const u = usados(); return EPISODIOS.map((e) => ({ chave: e.chave, titulo: e.titulo, fala: e.fala, cta: e.cta, usado: u[e.chave] || null })); }

// "Dor" e instruções extras para o roteirista (ia.redigirRoteiro) escrever exatamente este episódio
function paraRoteirista(ep) {
  const dor = { chave: `humor-${ep.chave}`, titulo: ep.titulo, frase: ep.gancho, evidencias: 'Série de humor aprovada pelo Isaac (relatorios/roteiros-humor-3d.md)', resolve_com: ep.cta ? ep.dor : null, segmentos: ['geral'] };
  const extra = [
    `EPISÓDIO DA SÉRIE DE HUMOR (siga à risca, não troque a piada): "${ep.titulo}".`,
    ESTILO,
    `CENA: ${ep.cena}`,
    `FALA ÚNICA, dita devagar por ${ep.quem}, em português do Brasil claro: "${ep.fala}". A mesma frase aparece como legenda curta em branco na tela. Nenhuma outra fala.`,
    `TEXTO GRANDE NA TELA (em português, legível, já no quadro inicial): ${ep.texto_tela}`,
    CONTENCAO,
    'Som: ambiente da oficina (ventoinha, motores de passo) com música de fundo instrumental suave do início ao fim, sem voz cantada.',
    // 19/09/2026: 3.500 contas alcançadas viraram só +6 seguidores e 0 comentários; falta o convite
    'CONVITE PARA SEGUIR: no último segundo do vídeo aparece na tela, em branco e pequeno, acima da faixa preta, o texto "Segue pra ver o próximo 👀". Ele surge parado, sem animação chamativa, e NÃO é falado. Inclua esse texto já previsto no prompt_imagem como elemento que só aparece no fim (descreva-o no prompt_video, no último trecho).',
    ep.cta
      ? `Legenda do Instagram: abre com "${ep.gancho}", pede para marcar um amigo, liga a piada à dor real (${ep.dor}) em UMA frase e fecha com "Teste grátis no link da bio". Tom de riso, não de propaganda.`
      : `Legenda do Instagram: só a piada e o pedido para marcar quem faz isso ("${ep.gancho}"). SEM chamada para o produto neste episódio: é de engajamento puro.`,
    'A legenda do Instagram TERMINA com uma pergunta direta que pede comentário, ligada à piada (ex.: "Qual foi o prazo mais absurdo que já te pediram?"), na última linha antes das hashtags.',
    'titulo_tiktok: a situação como pergunta ou POV + "marca quem já passou por isso" + 2 ou 3 hashtags do nicho.',
  ].join('\n');
  return { dor, extra };
}

// Placar da série: cada episódio publicado com as métricas do Instagram e do TikTok, mais a média dos outros Reels para comparar
function placar({ dias = 30 } = {}) {
  const desde = new Date(Date.now() - dias * 86400000).toISOString();
  const u = usados();
  const idsSerie = new Set(Object.values(u).map((x) => Number(x.pub_id)).filter(Boolean));
  let linhas = [];
  try {
    linhas = db.prepare(`SELECT p.id pub_id, p.publicado_em, p.permalink, p.tiktok_views, v.tema, v.modelo,
        m.alcance, m.visualizacoes, m.curtidas, m.comentarios, m.salvos, m.compartilhamentos
      FROM publicacoes p JOIN midias m ON m.id = p.media_id LEFT JOIN videos v ON v.publicacao_id = p.id
      WHERE p.tipo = 'REELS' AND p.status = 'PUBLICADO' AND p.teste IS NULL AND p.publicado_em >= ? ORDER BY p.publicado_em DESC`).all(desde);
  } catch { linhas = []; }
  // conta como "receita BICO" os episódios da fila e os vídeos de personagem anteriores a ela
  const ehSerie = (l) => idsSerie.has(l.pub_id) || /personagens com fala|^Diário · /i.test(l.tema || '');
  const fmt = (l) => ({ ...l, serie: ehSerie(l), reassistidas: l.alcance ? Math.round((l.visualizacoes / l.alcance) * 100) / 100 : null, interacoes: (l.curtidas || 0) + (l.comentarios || 0) + (l.salvos || 0) + (l.compartilhamentos || 0) });
  const todos = linhas.map(fmt);
  const media = (arr, k) => (arr.length ? Math.round(arr.reduce((s, x) => s + (x[k] || 0), 0) / arr.length) : 0);
  const serie = todos.filter((x) => x.serie); const outros = todos.filter((x) => !x.serie);
  let seguidores = [];
  try { seguidores = db.prepare('SELECT data, seguidores, alcance FROM conta_snapshots WHERE seguidores IS NOT NULL AND data >= ? ORDER BY data', desde.slice(0, 10)).all(); } catch { seguidores = []; }
  const ganho = seguidores.length > 1 ? seguidores[seguidores.length - 1].seguidores - seguidores[0].seguidores : null;
  return {
    dias, episodios: serie, outros_reels: outros.length,
    media_serie: { alcance: media(serie, 'alcance'), visualizacoes: media(serie, 'visualizacoes'), interacoes: media(serie, 'interacoes'), comentarios: media(serie, 'comentarios') },
    media_outros: { alcance: media(outros, 'alcance'), visualizacoes: media(outros, 'visualizacoes'), interacoes: media(outros, 'interacoes'), comentarios: media(outros, 'comentarios') },
    seguidores: { serie: seguidores, ganho_no_periodo: ganho },
    fila_restante: EPISODIOS.filter((e) => !u[e.chave]).length, proximo: proximo() ? proximo().titulo : null,
  };
}

module.exports = { placar, EPISODIOS, proximo, marcarUsado, desmarcar, fila, paraRoteirista, ESTILO, CONTENCAO };
