'use strict';
// ============================================================
// Lara Layer, a influenciadora de IA da marca (aprovada pelo Isaac em 16/10/2026: "gostei da Lara, vamos usar";
// pediu também falas sobre o WilPrintFlow e as funcionalidades). Alterna com o BICO no vídeo diário (src/video_diario.js).
// Identidade fixa: cabelo longo ondulado castanho com UMA mecha laranja, óculos pretos, moletom preto com cordões e
// punhos laranja, camiseta branca, pingente de bico de impressora; estúdio claro com impressoras e carretéis laranja.
// Toda cena parte da referência dela na Higgsfield (REFERENCIA) para manter o rosto. O Veo 3.1 Lite RECUSA essa imagem
// (falso "nsfw" em 16/10, créditos devolvidos): os vídeos dela saem no Wan 2.7 (12 créditos/8 s, fala sincronizada).
// Falas sobre o sistema só com o que está conferido no código do app (src/reels_funcionalidades.js: o_que_faz/cuidado).
// ============================================================
const { obterConfig, definirConfig } = require('./db');

const REFERENCIA = '862ff307-5e64-4bca-b81a-bf0e4d91d878';   // quadro dela com a roupa da marca (job da Higgsfield)
const FOLHA = '8003ecf2-0636-4978-9599-683cdeb812f8';        // folha de personagem (rosto e corpo)
const IMAGEM_URL = 'https://d8j0ntlcm91z4.cloudfront.net/user_3HgL5zXiLd2z2OjbGgMTBJxoAj6/hf_20261016_143534_862ff307-5e64-4bca-b81a-bf0e4d91d878.png';
const MODELO = 'wan2_7_lara';

const QUEM = 'the SAME woman as the reference image (long wavy dark-brown hair with ONE bright orange streak on the front, black rectangular glasses, black hoodie with orange drawstrings and orange cuffs over a white t-shirt, small silver pendant shaped like a 3D printer nozzle)';
const ESTUDIO = 'her modern 3D printing studio: 3D printers working, shelves with orange, black and white filament spools, small orange printed figures';
const PRONUNCIA = 'When she says the brand name "WilPrintFlow", pronounce it in Brazilian Portuguese as "Uíl Print Flôu".';
// Falas (16/10/2026, pedido do Isaac: "quero atenção às falas"): sotaque brasileiro, ritmo natural, palavra por palavra do roteiro
const FALA = 'She speaks natural Brazilian Portuguese with a Brazilian accent (from Brazil, never European Portuguese), at a relaxed conversational pace, and says EXACTLY the quoted words, without adding, skipping or changing any word.';
// Luz (17/10/2026, o Isaac achou os vídeos escuros): sempre claro, mesmo em cena de noite (as luzes do estúdio acesas)
const LUZ = 'Bright, evenly lit, colorful image: soft natural daylight with white walls; if the scene happens at night, the studio lights are fully on. Never a dark, dim or moody image.';
// Música (25/10/2026): o Wan 2.7 ignorava o "Music: ..." e os vídeos saíam sem emoção; agora a voz sai limpa e a música
// entra na edição (src/musica_lara.js). O "Music: ..." dos episódios fica como intenção e sai do prompt em promptVideo.
const FINAL = `Handheld creator-style framing. ${LUZ} No background music: only her clear voice and quiet room sound. No text on screen, no subtitles, no logos.`;
const HASH = '#impressao3d #impressora3d #maker #empreendedorismo';

// cena = quadro inicial (gerado a partir da referência); video = o que acontece e a fala; legenda fecha com pergunta
const EPISODIOS = [
  // `fala` dos episódios que vieram prontos: conferida palavra por palavra na transcrição de 16/10/2026
  { chave: 'dica-mesa', titulo: 'Peça soltando da mesa', tipo: 'dica',
    fala: 'Peça soltando da mesa? Lava a placa com detergente. A gordura do dedo é a vilã.',
    video_url: 'https://d8j0ntlcm91z4.cloudfront.net/user_3HgL5zXiLd2z2OjbGgMTBJxoAj6/hf_20261016_144050_d4f323a2-02f2-4659-9a83-081dc4a1b1b5.mp4',
    legenda: `Peça soltando da mesa no meio da impressão? Antes de culpar a impressora, lava a placa com detergente neutro e água morna. A gordura dos dedos é a vilã mais comum da primeira camada.\n\nQual truque você usa pra peça não soltar? Conta aqui 👇\n\n${HASH} #dicasimpressao3d`,
    titulo_tiktok: 'Peça soltando da mesa? Faz isso antes de culpar a impressora #impressao3d #dicas3d #maker' },
  { chave: 'faz-por-dez', titulo: 'Faz por dez?', tipo: 'preco',
    fala: 'Faz por dez? Dez! A máquina trabalhou seis horas! Ela também precisa comer, sabia?',
    video_url: 'https://d8j0ntlcm91z4.cloudfront.net/user_3HgL5zXiLd2z2OjbGgMTBJxoAj6/hf_20261016_144433_2b57043a-f922-40cb-8890-9ae749f35511.mp4',
    legenda: `"Faz por dez?" A peça levou seis horas de máquina. Energia, desgaste e as falhas no caminho entram na conta, mesmo quando o cliente só enxerga o plástico.\n\nQual foi o desconto mais absurdo que já te pediram? 👇\n\nO WilPrintFlow calcula o custo real de cada peça: link da bio.\n\n${HASH} #precificacao`,
    titulo_tiktok: 'Faz por dez? A máquina trabalhou 6 horas 😅 marca quem já ouviu isso #impressao3d #maker #precificacao' },
  // (18/10/2026, "pode passar": a série do sistema vem logo depois do "faz por dez"; a historinha segue junta depois dela)
  // Série "o sistema por dentro" (pedido do Isaac, 18/10/2026: "o influencer falar sobre o nosso sistema, das qualidades
  // das funcionalidades e os problemas que ele resolve"). Cada episódio = UMA dor do maker → a funcionalidade que resolve.
  // Fatos e limites de src/reels_funcionalidades.js (o_que_faz/cuidado, lidos no código do app em 09/10/2026); cobre o que
  // os episódios acima ainda não cobriam. Cena sempre no estúdio dela (promptImagem já põe o ESTUDIO).
  { chave: 'sistema-num-lugar', titulo: 'Tudo num lugar só', tipo: 'sistema',
    cena: 'She sits at her desk with a closed laptop and a messy paper notebook full of scribbles beside a crumpled printed spreadsheet, looking at the camera like a friend about to tell a secret.',
    video: `She pushes the notebook and the crumpled spreadsheet aside, opens the laptop, looks at the camera with a confident smile and says in Brazilian Portuguese: "Preço, pedidos, produção e quem me deve: tudo no WilPrintFlow, sem planilha." ${PRONUNCIA} Music: light upbeat track that builds on the last words.`,
    legenda: `Planilha de custo, caderno de pedidos, anotação de quem já pagou... O WilPrintFlow junta o preço de cada peça, as cotações, a fila de produção e o que falta receber num lugar só, online.\n\nQual dessas partes mais te dá dor de cabeça hoje? 👇\n\nTeste grátis de 14 dias: link da bio.\n\n${HASH} #gestao`,
    titulo_tiktok: 'Preço, pedidos, produção e fiado num lugar só 🧡 #impressao3d #empreendedorismo' },
  { chave: 'preco-pela-margem', titulo: 'O preço sai da margem', tipo: 'sistema',
    cena: 'She holds two identical small orange 3D printed pieces, one in each hand, in front of an open laptop (screen not readable), with a doubtful face.',
    video: `She puts one piece down, looks at the camera with a relieved smile and says in Brazilian Portuguese: "Eu chutava o preço. No WilPrintFlow, digito a margem e o preço aparece." ${PRONUNCIA} Music: hesitant plucks that turn into a cheerful beat.`,
    legenda: `No cadastro do produto, o WilPrintFlow soma o filamento, as matérias-primas da ficha técnica e os custos que você lança (energia, mão de obra, embalagem e fixos). Você digita a margem e o preço de venda é recalculado na hora.\n\nVocê define o preço pela margem ou pelo que o concorrente cobra? 👇\n\nTeste grátis de 14 dias: link da bio.\n\n${HASH} #precificacao`,
    titulo_tiktok: 'Parei de chutar o preço: digito a margem e pronto 💸 #impressao3d #precificacao' },
  { chave: 'cotacao-vira-producao', titulo: 'Pedido fechado, produção na fila', tipo: 'sistema',
    cena: 'She reads a message on her phone at her desk with a satisfied smile, a laptop open beside her (screen not readable), 3D printers waiting behind her.',
    video: `She lowers the phone, turns to the camera and says in Brazilian Portuguese: "Pedido fechado no Direct? No WilPrintFlow, a cotação vira ordem de produção." ${PRONUNCIA} Music: quick confident beat.`,
    legenda: `Cliente fechou no Direct e o pedido ficou só na conversa? No WilPrintFlow, o botão Produzir OP cria as ordens de produção a partir dos itens da cotação de uma vez, sem duplicar. Quando a ordem termina, ele sugere a baixa das matérias-primas e, na venda direta, já gera a conta a receber.\n\nVocê já esqueceu de produzir um pedido que estava fechado? 👇\n\nTeste grátis de 14 dias: link da bio.\n\n${HASH} #gestao`,
    titulo_tiktok: 'Fechou no Direct? A cotação já vira produção 📦 #impressao3d #empreendedorismo' },
  { chave: 'nota-de-compra', titulo: 'Chegou filamento, estoque em dia', tipo: 'sistema',
    cena: 'She opens a cardboard box full of new filament spools (orange, black and white) on her desk, a laptop open beside her (screen not readable).',
    video: `She lifts a spool out of the box, looks at the camera and says in Brazilian Portuguese: "Chegou filamento? Subo a nota no WilPrintFlow e o estoque se atualiza." ${PRONUNCIA} Music: satisfying light beat.`,
    legenda: `Importando o XML da nota de compra, o WilPrintFlow lê fornecedor, itens, quantidades e valores, recusa nota repetida, soma ao estoque, recalcula o custo médio do material e lança no caixa ou em contas a pagar. Precisa do arquivo .xml da nota (PDF e foto não servem).\n\nVocê sabe quanto pagou, em média, no último quilo de filamento? 👇\n\nTeste grátis de 14 dias: link da bio.\n\n${HASH} #filamento`,
    titulo_tiktok: 'Chegou filamento? Estoque e custo em dia sem digitar tudo 🧵 #impressao3d #filamento' },
  { chave: 'natal-planejado', titulo: 'Natal começa antes', tipo: 'sistema',
    cena: 'She marks a date on a paper wall calendar with an orange marker (dates not readable), 3D printers working behind her and a few boxes of small printed ornaments starting to pile up.',
    video: `She caps the marker, turns to the camera with a calm smile and says in Brazilian Portuguese: "Natal chegando? Planejei no WilPrintFlow e comecei a imprimir semanas antes." ${PRONUNCIA} Music: gentle festive jingle.`,
    legenda: `O ProdFlow do WilPrintFlow traz as datas comemorativas e monta o plano por produto e quantidade, com a data para começar e o filamento total. A aba Capacidade compara as horas de máquina que o plano precisa com as que você tem e marca o risco de atraso. É estimativa pela velocidade média das suas impressoras.\n\nVocê já começou a produção de Natal? 👇\n\nTeste grátis de 14 dias: link da bio.\n\n${HASH} #natal`,
    titulo_tiktok: 'Natal chegando: comecei a imprimir semanas antes 🎄 #impressao3d #natal' },
  { chave: 'pecas-em-lojas', titulo: 'Peças consignadas em lojas', tipo: 'sistema',
    cena: 'She packs small orange 3D printed figures into a cardboard box to deliver to a shop, her phone in the other hand (screen not readable).',
    video: `She closes the box, looks at the camera and says in Brazilian Portuguese: "Peças na loja? No WilPrintFlow, vejo o que vendeu e quanto me devem." ${PRONUNCIA} Music: relaxed groove.`,
    legenda: `Para quem deixa peças em consignação: o WilPrintFlow controla os lotes de cada loja, com ciclo de cobrança. Você registra o vendido, o devolvido e a quebra; ele desconta a comissão da loja, lança os pagamentos e avisa quando um lote está perto de vencer.\n\nVocê vende em loja parceira ou só direto? 👇\n\nTeste grátis de 14 dias: link da bio.\n\n${HASH} #gestao`,
    titulo_tiktok: 'Peças em loja: quanto vendeu e quanto a loja me deve 🏪 #impressao3d #empreendedorismo' },
  { chave: 'acerto-com-recibo', titulo: 'Acerto com recibo', tipo: 'sistema',
    cena: 'She holds a paper bag of 3D printed pieces ready for a customer, with a printed receipt sheet on the desk (text not readable) and a laptop open beside it.',
    video: `She holds the bag toward the camera and says in Brazilian Portuguese: "No WilPrintFlow, junto os pedidos do cliente e o recibo sai na hora." ${PRONUNCIA} Music: light, friendly tune.`,
    legenda: `Cliente que pede toda semana vira bagunça na hora de acertar? O WilPrintFlow junta as ordens de produção e as cotações do cliente, gera a conta a receber, pode já dar baixa no caixa e emite um recibo com os itens, os valores e o saldo. O recibo sai em PDF; nota fiscal continua no seu emissor.\n\nComo você fecha a conta com cliente frequente? 👇\n\nTeste grátis de 14 dias: link da bio.\n\n${HASH} #gestao`,
    titulo_tiktok: 'Acerto com cliente sem confusão: recibo na hora 🧾 #impressao3d #empreendedorismo' },
  { chave: 'impressora-parada', titulo: 'Impressora parada', tipo: 'sistema',
    cena: 'She sits on a stool in her bright studio with a laptop on her lap, a red alert glow on the laptop screen (screen not readable), a 3D printer stopped behind her.',
    video: `She looks up from the laptop toward the camera, alert, and says in Brazilian Portuguese: "Impressora parada? Com o WilPrintFlow aberto, o aviso aparece na hora." ${PRONUNCIA} Music: soft beat interrupted by an alert sound, then calm again.`,
    legenda: `Com o WilPrintFlow aberto, ele confere suas Bambu Lab conectadas a cada 30 segundos e mostra um aviso grande quando uma impressora para no meio do trabalho (erro, pausa ou offline), com o nome do arquivo. Por enquanto vale só para Bambu Lab e só com o app aberto.\n\nQuantas horas de impressão você já perdeu sem saber que a máquina tinha parado? 👇\n\nTeste grátis de 14 dias: link da bio.\n\n${HASH} #bambulab`,
    titulo_tiktok: 'Impressora parou no meio? O aviso aparece na hora ⚠️ #bambulab #impressao3d' },
  { chave: 'cem-chaveiros-1', titulo: 'Cem chaveiros pra amanhã (cap. 1)', tipo: 'historinha',
    // o vídeo pronto (16/10) saiu "eu tenho A impressora só": o ECO reprova e o diário gera de novo com esta cena
    cena: 'She sits at her desk holding her phone with a big new order on the screen (screen not readable), a single 3D printer working behind her, eyes wide in comic panic.',
    video: 'She lowers the phone, looks at the camera with wide comic eyes and says in Brazilian Portuguese: "Primeira encomenda grande: cem chaveiros pra amanhã. Detalhe: eu tenho uma impressora só." She stresses the word "uma". Music: upbeat track that stops right before "Detalhe", then a short comic sting at the end.',
    video_url: 'https://d8j0ntlcm91z4.cloudfront.net/user_3HgL5zXiLd2z2OjbGgMTBJxoAj6/hf_20261016_144433_4b0b426a-3819-4424-b772-9767a5d0951e.mp4',
    legenda: `Capítulo 1: a primeira encomenda grande chegou. Cem chaveiros pra amanhã e uma impressora só.\n\nO que você faria no lugar da Lara? 👇\n\nSegue pra ver o capítulo 2 👀\n\n${HASH} #chaveiro3d`,
    titulo_tiktok: 'Cem chaveiros pra amanhã com UMA impressora 😳 capítulo 1 #impressao3d #maker' },
  { chave: 'cem-chaveiros-2', titulo: 'Cem chaveiros pra amanhã (cap. 2)', tipo: 'historinha',
    cena: 'It is 2 a.m.: the studio is dark, lit only by the 3D printer light and a desk lamp; she sits in front of a single working 3D printer holding a coffee mug, a small pile of printed keychains beside her, tired but stubborn.',
    video: 'She looks at the printer, then at the camera with tired comic eyes, and says slowly in Brazilian Portuguese: "Duas da manhã. Faltam setenta. Eu e ela não estamos mais nos falando." Music: quiet tense lo-fi that turns into a short comedic sad trombone at the end.',
    legenda: `Capítulo 2: duas da manhã e ainda faltam setenta chaveiros. Quem nunca virou a noite negociando com a impressora?\n\nComo você organiza a fila quando o pedido é maior que a máquina? 👇\n\nSegue pra ver o final 👀\n\n${HASH} #chaveiro3d`,
    titulo_tiktok: '2 da manhã, faltam 70 chaveiros 😵 capítulo 2 #impressao3d #maker' },
  { chave: 'cem-chaveiros-3', titulo: 'Cem chaveiros pra amanhã (final)', tipo: 'historinha',
    cena: 'Morning sunlight in the studio; she holds an open box full of colorful printed keychains, proud and exhausted, a laptop open on the desk beside her.',
    video: `She lifts the box toward the camera with a proud tired smile and says in Brazilian Portuguese: "Entreguei os cem. Agora, antes de aceitar, eu vejo a capacidade no WilPrintFlow." ${PRONUNCIA} Music: triumphant upbeat track.`,
    legenda: `Final: os cem chaveiros saíram. A lição ficou: antes de dizer sim, olha quantas horas de máquina cabem até o prazo. No WilPrintFlow, a aba Capacidade estima as horas que o plano precisa contra as que você tem e marca o risco de atraso.\n\nVocê já aceitou uma encomenda maior do que a impressora dava conta? 👇\n\nTeste grátis de 14 dias: link da bio.\n\n${HASH} #chaveiro3d`,
    titulo_tiktok: 'Final: entreguei os 100 chaveiros 🎉 a lição que ficou #impressao3d #maker' },
  { chave: 'cotacao-avisa', titulo: 'A cotação que avisa antes do prejuízo', tipo: 'sistema',
    cena: 'She sits at her desk in front of a laptop showing a pricing screen with a big red warning box (no readable text), one hand on her chest in relief.',
    video: `She turns from the laptop to the camera, relieved and amused, and says in Brazilian Portuguese: "O WilPrintFlow me avisou: esse preço tava abaixo do custo. Salvou meu mês." ${PRONUNCIA} Music: tense beat that resolves into a happy jingle.`,
    legenda: `Montei a cotação, apertei salvar e o WilPrintFlow me parou: preço abaixo do custo, quer mesmo salvar? Ele também avisa quando a margem fica abaixo de 30% ou o desconto passa de 20%, antes de você mandar pro cliente.\n\nVocê já vendeu alguma peça no prejuízo sem perceber? 👇\n\nTeste grátis de 14 dias: link da bio.\n\n${HASH} #precificacao`,
    titulo_tiktok: 'O sistema me avisou que eu ia vender no prejuízo 😳 #impressao3d #precificacao' },
  { chave: 'dica-fio', titulo: 'Teia de aranha na peça', tipo: 'dica',
    cena: 'She holds up a small orange 3D printed figure covered in thin plastic strings (stringing), making an amused disgusted face.',
    video: 'She pinches one of the plastic strings, raises an eyebrow and says in Brazilian Portuguese: "Teia de aranha na peça? Seca o filamento. A umidade é o fantasma do PLA." She pronounces "PLA" letter by letter the Brazilian way: "pê-ele-á". Music: spooky comedic theme that turns into a cheerful tune on the tip.',
    legenda: `Peça cheia de fiapos parecendo teia de aranha? Muitas vezes é filamento úmido. Uma secagem resolve antes de você mexer em mil configurações.\n\nVocê seca o seu filamento ou vai na fé? 👇\n\n${HASH} #dicasimpressao3d #filamento`,
    titulo_tiktok: 'Teia de aranha na peça? O culpado é esse 👻 #impressao3d #dicas3d' },
  { chave: 'quem-me-deve', titulo: 'Quem me deve, em uma tela', tipo: 'sistema',
    cena: 'She holds an old messy paper notebook full of scribbled names in one hand and a laptop in the other, comparing them with a skeptical look.',
    video: `She drops the paper notebook on the desk, turns the laptop to the camera and says in Brazilian Portuguese: "Quem me deve? Uma tela no WilPrintFlow, e o caderninho de fiado se aposentou." ${PRONUNCIA} Music: playful upbeat track.`,
    legenda: `Caderninho de fiado aposentado. No WilPrintFlow, o relatório de valores em aberto junta o que falta receber, o saldo das peças em lojas e as ordens ainda não cobradas, por cliente, com os vencidos em vermelho.\n\nVocê ainda controla quem te deve no caderno ou no WhatsApp? 👇\n\nTeste grátis de 14 dias: link da bio.\n\n${HASH}`,
    titulo_tiktok: 'Aposentei o caderninho de fiado 📒 #impressao3d #empreendedorismo' },
  { chave: 'bambu-no-celular', titulo: 'Minhas Bambu no celular', tipo: 'sistema',
    cena: 'She sits on a sofa away from the printers, relaxed, holding her phone and smiling at the screen (screen not readable).',
    video: `She shows the phone toward the camera and says in Brazilian Portuguese: "Minhas Bambu no celular: progresso, tempo restante e a hora que tudo termina." Music: calm, satisfying lo-fi.`,
    legenda: `Conectando a conta da Bambu Lab, o WilPrintFlow mostra o progresso, o tempo restante e a camada de cada impressora, quantas estão rodando e a hora em que tudo termina. Por enquanto vale só para Bambu Lab.\n\nQuantas impressoras você tem rodando agora? 👇\n\nTeste grátis de 14 dias: link da bio.\n\n${HASH} #bambulab`,
    titulo_tiktok: 'Minhas Bambu Lab no celular, sem ir até a oficina 📱 #bambulab #impressao3d' },
  { chave: 'dica-primeira-camada', titulo: 'Primeira camada feia', tipo: 'dica',
    cena: 'She leans over the build plate of a 3D printer holding a big magnifying glass over a messy first layer, theatrical detective pose.',
    video: 'She lowers the magnifying glass, looks at the camera and says in Brazilian Portuguese: "Primeira camada feia, peça inteira feia. Ajusta o Z antes de chorar." She pronounces "Z" the Brazilian way: "zê". Music: detective noir jazz that turns into an upbeat tune.',
    legenda: `A primeira camada é a fundação da peça. Se ela sai feia, o resto vem junto. Ajusta a altura do bico (o tal do Z offset) e só depois parte pro desespero.\n\nQual configuração de primeira camada nunca te deixou na mão? 👇\n\n${HASH} #dicasimpressao3d`,
    titulo_tiktok: 'Primeira camada feia = peça feia. Faz isso 🔍 #impressao3d #dicas3d' },
  { chave: 'atacado-sem-prejuizo', titulo: 'Desconto de atacado sem prejuízo', tipo: 'sistema',
    cena: 'She sits at the laptop reading a message on her phone with a raised eyebrow, a small pile of identical printed parts on the desk.',
    video: `She looks at the camera and says in Brazilian Portuguese: "Pediram desconto pra cem peças? O WilPrintFlow mostra em qual quantidade vira prejuízo." ${PRONUNCIA} Music: suspenseful beat that turns confident.`,
    legenda: `Pedido grande, desconto grande? No WilPrintFlow você simula as faixas (10, 25, 50, 100 peças) e vê o preço, o lucro e a margem de cada uma. A faixa que daria prejuízo fica em vermelho.\n\nQual o maior desconto que você já deu num pedido grande? 👇\n\nTeste grátis de 14 dias: link da bio.\n\n${HASH} #precificacao`,
    titulo_tiktok: 'Desconto pra 100 peças sem vender no prejuízo 📦 #impressao3d #precificacao' },
  { chave: 'custo-real', titulo: 'O custo real assustou', tipo: 'sistema',
    cena: 'She sits at the laptop with a printed piece in one hand, looking at the screen with wide surprised eyes.',
    video: `She turns to the camera, still surprised, and says in Brazilian Portuguese: "Botei o peso e as horas no WilPrintFlow. O custo real me assustou." ${PRONUNCIA} Music: dramatic sting, then a light comedic tune.`,
    legenda: `Só o filamento parece barato. Somando purga, energia, hora de máquina e a taxa de falhas, o custo real costuma ser bem maior. O WilPrintFlow mostra lado a lado "só filamento" e "custo real".\n\nVocê sabe o custo real da peça que mais vende? 👇\n\nTeste grátis de 14 dias: link da bio.\n\n${HASH} #precificacao`,
    titulo_tiktok: 'Coloquei o peso e as horas... o custo real assustou 😳 #impressao3d #precificacao' },
  { chave: 'prazo-uma-hora', titulo: 'Pronto em uma hora?', tipo: 'humor',
    cena: 'She holds her phone reading a message, one eyebrow raised, a 3D printer working slowly behind her.',
    video: 'An off-screen man\'s voice asks casually in Brazilian Portuguese: "Dá pra ficar pronto em uma hora?" She looks at the camera with a deadpan smile and answers in Brazilian Portuguese: "Dá. Se a peça tiver dez minutos de impressão." Music: cheerful beat that stops on the question, then a comedic drum hit after her answer.',
    legenda: `"Dá pra ficar pronto em uma hora?" Toda vez que alguém pergunta isso, uma impressora em algum lugar começa a rir.\n\nQual foi o prazo mais impossível que já te pediram? 👇\n\n${HASH}`,
    titulo_tiktok: 'Dá pra ficar pronto em 1 hora? 😂 marca quem já ouviu #impressao3d #maker' },
];

function promptImagem(ep) {
  return `Photorealistic vertical smartphone video still of ${QUEM}, in ${ESTUDIO}. ${ep.cena} ${LUZ} Expressive, charismatic creator energy, waist-up. No logos, no brand names, no readable text.`;
}
function promptVideo(ep) {
  return `Vertical realistic smartphone video. Character: ${QUEM}. Setting: ${ESTUDIO}. ${ep.video.replace(/\s*Music:[^.]*\./g, '')} ${FALA} ${FINAL}`;
}

const usados = () => { try { return JSON.parse(obterConfig('lara_usados') || '{}'); } catch { return {}; } };
// Episódio gerado antes do dia (anteciparLara em video_diario.js): o vídeo fica guardado e o diário usa sem gastar de novo
const prontos = () => { try { return JSON.parse(obterConfig('lara_prontos') || '{}'); } catch { return {}; } };
function guardarPronto(chave, info) { const p = prontos(); p[chave] = { em: new Date().toISOString(), ...info }; definirConfig('lara_prontos', JSON.stringify(p)); }
const comPronto = (e) => (e && !e.video_url && prontos()[e.chave] ? { ...e, video_url: prontos()[e.chave].video_url } : e);
// As falas roteirizadas do episódio (o que está entre aspas depois de "Portuguese:"), para o ECO conferir com a
// transcrição (src/revisor_fala.js); episódio que só tem o vídeo pronto traz a fala em `fala`
const falas = (e) => { const f = [...String(e.video || '').matchAll(/Portuguese:\s*"([^"]+)"/g)].map((m) => m[1]); return f.length ? f : (e.fala ? [e.fala] : []); };
function proximo() { const u = usados(); return comPronto(EPISODIOS.find((e) => !u[e.chave]) || null); }
function marcarUsado(chave, info = {}) { const u = usados(); u[chave] = { em: new Date().toISOString(), ...info }; definirConfig('lara_usados', JSON.stringify(u)); }
function fila() { const u = usados(); return EPISODIOS.map((e) => ({ chave: e.chave, titulo: e.titulo, tipo: e.tipo, pronto: Boolean(comPronto(e).video_url), usado: u[e.chave] || null })); }

module.exports = { REFERENCIA, FOLHA, IMAGEM_URL, MODELO, EPISODIOS, proximo, marcarUsado, fila, promptImagem, promptVideo, prontos, guardarPronto, falas };
