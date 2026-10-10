'use strict';
// ============================================================
// Reels de funcionalidade (pedido do Isaac, 09/10/2026): um Reel por funcionalidade
// forte do WilPrintFlow, sem repetir, e NADA vai ao ar sem o OK dele no Telegram.
// A lista foi extraída do código do app (projeto Lovable "WILPRINTFLOW") em 09/10/2026:
// só entra o que existe no código; "cuidado" diz o que NÃO se pode afirmar.
// Cada item vira uma dor "func-<chave>" na tabela dores; a Fábrica de Reels gera o
// rascunho e a prévia chega no Telegram com os botões de publicar/agendar/descartar.
// ============================================================
const { db, agora } = require('./db');

const PREFIXO = 'func-';
const ORDEM_BASE = 100; // depois das dores do ranking

// Ordem = valor de venda para maker/print farm (dinheiro e tempo primeiro)
const FUNCIONALIDADES = [
  { chave: 'custo-real-da-peca', titulo: 'Custo real da peça', segmentos: ['geral', 'lote', 'personalizado'],
    dor: 'Cobro só o filamento e acho que estou lucrando',
    o_que_faz: 'A calculadora soma filamento (preço/kg ÷ 1000 × gramas), purga (% do filamento), energia (W/1000 × horas × tarifa), máquina (custo/hora × horas) e taxa de falha (% sobre o subtotal); mostra "só filamento" × "custo real" e quanto você estava subestimando em %, e aplica a margem para sugerir o preço.',
    cena: 'Maker na bancada pesa uma peça impressa numa balança pequena, olha o celular, franze a testa, depois sorri, aumenta o preço na etiqueta de papel e cola na peça.',
    frase_tela: 'Seu custo não é só o filamento',
    evidencias: ['src/pages/QuoteCalculatorPage.tsx', 'src/pages/CalculadoraPublicaPage.tsx'],
    cuidado: 'custo/hora de máquina, potência, tarifa, purga e taxa de falha são digitados pelo usuário (com padrões); o sistema NÃO calcula desgaste por vida útil, NÃO lê o tempo do fatiador e tempo de modelagem não entra.' },
  { chave: 'preco-pela-margem', titulo: 'Preço sai da margem', segmentos: ['geral', 'lote'],
    dor: 'Chuto o preço no olho e não sei minha margem',
    o_que_faz: 'No cadastro do produto, o custo soma filamento, matérias-primas da ficha técnica, energia, mão de obra, embalagem e custos fixos; ao digitar a margem %, o preço de venda é recalculado na hora (custo × (1 + margem)); há atalhos de preço de revenda (×3) e venda direta (×4).',
    cena: 'Maker segura duas peças iguais, uma em cada mão, olha o celular apoiado ao lado da impressora e troca a etiqueta de preço de uma delas com cara de alívio.',
    frase_tela: 'Digite a margem. O preço aparece.',
    evidencias: ['src/pages/ProductsPage.tsx', 'SPEC.md R11/R13'],
    cuidado: 'energia, mão de obra, embalagem e custos fixos no produto são valores em R$ digitados, não calculados.' },
  { chave: 'conferente-de-cotacao', titulo: 'Cotação que avisa antes do prejuízo', segmentos: ['geral', 'personalizado', 'lote'],
    dor: 'Dei desconto demais e só percebi depois que paguei pra trabalhar',
    o_que_faz: 'Antes de salvar, a cotação é conferida por regras: preço abaixo do custo ou zerado vira erro e pede confirmação; margem abaixo de 30%, desconto acima de 20%, estoque insuficiente (diz quantas faltam produzir) e brindes acima de 10% geram alerta.',
    cena: 'Maker digita no celular, para, a luz vermelha da tela ilumina o rosto, apaga e digita de novo, sorri e manda a mensagem para o cliente.',
    frase_tela: 'Abaixo do custo? O sistema avisa.',
    evidencias: ['src/lib/quoteReview.ts', 'src/pages/QuotesPage.tsx'],
    cuidado: 'não bloqueia de vez (o usuário pode confirmar e salvar); depende do custo cadastrado no produto; os limites 30/20/10% são fixos; não é IA.' },
  { chave: 'quem-me-deve', titulo: 'Quem me deve, em uma tela', segmentos: ['geral', 'personalizado'],
    dor: 'Esqueço quem me deve e o dinheiro some no fiado',
    o_que_faz: 'O relatório Valores em Aberto junta contas a receber não pagas, saldo de comodato em lojas e ordens de produção ainda não cobradas; mostra o total por cliente, vencidos em vermelho, e imprime em PDF; alertas no app avisam contas que vencem em até 3 dias ou já venceram.',
    cena: 'Maker fecha um caderno cheio de anotações riscadas, empurra para o lado e passa o dedo na tela do celular com cara de quem achou o dinheiro.',
    frase_tela: 'Fiado esquecido é lucro perdido',
    evidencias: ['src/pages/reports/OpenBalancesReportPage.tsx', 'src/hooks/useAlerts.ts'],
    cuidado: 'não cobra o cliente sozinho (sem WhatsApp, e-mail ou boleto); alertas são dentro do app, não notificação push; só mostra o que foi lançado.' },
  { chave: 'acerto-com-recibo', titulo: 'Acerto com recibo', segmentos: ['personalizado', 'lote'],
    dor: 'Na hora de acertar com o cliente vira bagunça de papel e ninguém concorda no valor',
    o_que_faz: 'O acerto junta ordens de produção e cotações do cliente, gera a conta a receber e pode já dar baixa no caixa; emite recibo A4 com itens, valores acertados e saldo atual.',
    cena: 'Maker entrega uma sacola com peças impressas a um cliente no balcão, os dois olham uma folha impressa, apertam as mãos e sorriem.',
    frase_tela: 'Acerto fechado, recibo na mão',
    evidencias: ['src/pages/ClientSettlementsPage.tsx', 'src/components/QuoteSettlementDialog.tsx', 'SPEC.md R16'],
    cuidado: 'recibo NÃO é nota fiscal; é impressão/PDF pelo navegador.' },
  { chave: 'monitor-bambu', titulo: 'Suas Bambu Lab no celular', segmentos: ['tecnico', 'lote', 'geral'],
    dor: 'Saio de casa sem saber se a impressão terminou ou deu problema',
    o_que_faz: 'Conectando a conta Bambu Lab, o sistema lê da nuvem da Bambu o progresso %, o tempo restante, a camada atual/total, temperaturas de bico e mesa e cores do AMS; mostra quantas estão imprimindo, a próxima a liberar e "tudo termina às HH:MM".',
    cena: 'Maker no mercado, carrinho ao lado, olha o celular e sorri; a impressora em casa termina a última camada tranquila.',
    frase_tela: 'Tudo termina às 18h. Você já sabe.',
    evidencias: ['src/pages/PrintersPage.tsx', 'src/components/PrintersKpiBar.tsx', 'supabase/functions/bambu-sync'],
    cuidado: 'SÓ Bambu Lab (outras marcas têm status marcado à mão); não controla a impressora (não pausa nem inicia); depende da conexão com a nuvem da Bambu.' },
  { chave: 'alerta-impressora-parada', titulo: 'Alerta de impressora parada', segmentos: ['tecnico', 'lote'],
    dor: 'A impressora travou e eu perdi horas de produção sem saber',
    o_que_faz: 'Com o WilPrintFlow aberto, a cada 30 s confere as Bambu Lab conectadas e mostra um aviso grande "Impressora parada!" com o motivo (erro, pausada ou offline durante a impressão) e o arquivo.',
    cena: 'Maker no sofá à noite com o celular aberto; a luz da tela muda para vermelho no rosto, ele levanta e vai até a impressora.',
    frase_tela: 'Parou? Você fica sabendo.',
    evidencias: ['src/components/PrinterStoppedAlert.tsx'],
    cuidado: 'só com o app aberto (não é notificação push, SMS nem WhatsApp, e não avisa com o app fechado); só Bambu Lab conectada.' },
  { chave: 'cotacao-vira-producao', titulo: 'Cotação vira ordem de produção', segmentos: ['personalizado', 'lote', 'geral'],
    dor: 'Fecho o pedido no Direct e depois esqueço de produzir ou produzo errado',
    o_que_faz: 'O botão "Produzir OP" cria as ordens de produção a partir dos itens da cotação de uma vez, sem duplicar; ao concluir a OP, sugere a baixa das matérias-primas pela ficha técnica e, em venda direta, gera a conta a receber.',
    cena: 'Maker lê um pedido no celular, toca a tela, e a impressora ao lado começa a imprimir; depois uma caixa é fechada com a peça pronta.',
    frase_tela: 'Pedido fechado, produção na fila',
    evidencias: ['src/pages/QuotesPage.tsx', 'src/pages/ProductionPage.tsx', 'SPEC.md R14/R15'],
    cuidado: 'a OP NÃO manda arquivo para a impressora nem inicia impressão; a baixa de matéria-prima pede confirmação.' },
  { chave: 'simulacao-atacado', titulo: 'Desconto de atacado sem prejuízo', segmentos: ['lote'],
    dor: 'Cliente pede 50 peças com desconto e eu não sei se ainda sobra lucro',
    o_que_faz: 'Simula faixas de quantidade (1, 10, 25, 50, 100 com descontos editáveis) e mostra preço unitário, receita, custo, lucro e margem de cada faixa; marca em vermelho a faixa em que você venderia no prejuízo.',
    cena: 'Maker olha uma pilha de peças iguais saindo da impressora, conta nos dedos, confere o celular e acena positivo com a cabeça.',
    frase_tela: 'Desconto de atacado sem prejuízo',
    evidencias: ['src/pages/QuoteCalculatorPage.tsx'],
    cuidado: 'o custo unitário é o mesmo em todas as faixas (não calcula ganho de escala); é simulação, não grava a cotação sozinha.' },
  { chave: 'nota-fiscal-xml', titulo: 'Nota de compra entra pelo XML', segmentos: ['lote', 'geral'],
    dor: 'Compro filamento e nunca sei quanto paguei de verdade nem quanto tenho',
    o_que_faz: 'Importa o XML da NF-e de compra: lê fornecedor, itens, quantidades e valores, recusa nota repetida, soma ao estoque de matéria-prima, recalcula o custo médio e lança no caixa (à vista) ou em contas a pagar (a prazo).',
    cena: 'Entregador deixa uma caixa de rolos de filamento; maker abre, empilha os rolos na prateleira e dá um toque no celular, satisfeito.',
    frase_tela: 'Chegou filamento? Estoque e custo em dia',
    evidencias: ['src/components/NfeXmlImporter.tsx', 'src/pages/GoodsReceiptsPage.tsx'],
    cuidado: 'só arquivo .xml (não lê PDF/DANFE nem foto, não busca na SEFAZ); NÃO emite nota fiscal.' },
  { chave: 'comodato-em-lojas', titulo: 'Peças consignadas em lojas', segmentos: ['lote', 'personalizado'],
    dor: 'Deixo peças em loja e não sei quantas venderam nem quanto a loja me deve',
    o_que_faz: 'Controla lotes enviados a cada loja com ciclo de cobrança; registra vendido, devolvido e quebra por item, desconta a comissão % da loja, lança pagamentos e avisa lote perto de vencer.',
    cena: 'Maker arruma peças impressas numa prateleira de loja, a lojista conta as que sobraram e os dois conferem juntos no celular.',
    frase_tela: 'Sua peça na loja, seu dinheiro no controle',
    evidencias: ['src/pages/ConsignmentPage.tsx', 'src/hooks/useAlerts.ts'],
    cuidado: 'vendas da loja são informadas à mão (sem integração com o caixa da loja); não confundir com programa de parceiros do WilPrintFlow.' },
  { chave: 'planejamento-datas', titulo: 'Produção planejada para as datas que vendem', segmentos: ['lote', 'geral'],
    dor: 'Lembro do Dia das Mães quando já não dá tempo de imprimir',
    o_que_faz: 'O ProdFlow traz datas comemorativas e cria planos por produto e quantidade com antecedência (data de início e filamento total); a aba Capacidade estima horas e dias úteis necessários contra os disponíveis e marca "risco de atraso".',
    cena: 'Maker marca uma data num calendário de parede com caneta laranja, vira para as impressoras e começa a imprimir semanas antes, com peças se acumulando em caixas.',
    frase_tela: 'Comece antes. Entregue a tempo.',
    evidencias: ['src/pages/ProdFlowPage.tsx', 'src/lib/defaultCommemorativeDates.ts'],
    cuidado: 'é estimativa por velocidade média em g/h, não pelo tempo do fatiador; não agenda impressões nem divide entre impressoras sozinho.' },
];

const eFuncionalidade = (chave) => String(chave || '').startsWith(PREFIXO);
const porChave = (chave) => FUNCIONALIDADES.find((f) => `${PREFIXO}${f.chave}` === chave) || null;

function semear() {
  const ins = db.prepare('INSERT OR IGNORE INTO dores(chave, ordem, titulo, frase, evidencias, resolve_com, segmentos, criado_em) VALUES(?,?,?,?,?,?,?,?)');
  FUNCIONALIDADES.forEach((f, i) => ins.run(`${PREFIXO}${f.chave}`, ORDEM_BASE + i, `Funcionalidade: ${f.titulo}`, f.dor, (f.evidencias || []).join(', '), f.o_que_faz, JSON.stringify(f.segmentos || ['geral']), agora()));
}

// Funcionalidades que ainda não têm Reel (rascunho descartado também conta: não repete)
function pendentes() {
  const usadas = new Set(db.prepare('SELECT DISTINCT dor_chave FROM reels_catalogo WHERE dor_chave LIKE ?').all(`${PREFIXO}%`).map((r) => r.dor_chave));
  return FUNCIONALIDADES.map((f) => ({ ...f, dor_chave: `${PREFIXO}${f.chave}` })).filter((f) => !usadas.has(f.dor_chave));
}

// Instruções extras para o redator e exceções para o supervisor (fatos verificados no código)
function contexto(chave) {
  const f = porChave(chave);
  if (!f) return null;
  return {
    extra: `ESTE REEL APRESENTA UMA FUNCIONALIDADE DO SISTEMA: "${f.titulo}".
O que ela faz (verificado no código do app): ${f.o_que_faz}
NÃO afirme: ${f.cuidado || '-'}
Gancho: a dor do público ("${f.dor}"); a legenda mostra como essa funcionalidade resolve, em 3–5 itens concretos.
Cena: mostre o EFEITO no dia do maker, nunca uma tela de app com texto (o modelo de vídeo erra texto de interface). Ideia: ${f.cena}
Frase sugerida na tela: "${f.frase_tela}".`,
    excecoes: `Este é um Reel de FUNCIONALIDADE. Os fatos abaixo foram verificados no código do app em 09/10/2026 e podem ser afirmados mesmo que não estejam na lista de fatos do produto: ${f.o_que_faz} Continua proibido afirmar: ${f.cuidado || '-'}`,
  };
}

module.exports = { FUNCIONALIDADES, PREFIXO, eFuncionalidade, semear, pendentes, contexto };
