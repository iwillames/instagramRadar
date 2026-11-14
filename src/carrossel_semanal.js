'use strict';
// ============================================================
// Programação semanal de carrossel (pedido do Isaac, 17/10/2026: "monte programação de carrossel" e
// "gere os carrosséis falando sobre nosso sistema wilprintflow"). Duas séries, cada uma com sua vaga na semana:
//  - custo:   custo real de uma peça do CATALOGO (padrão domingo 12:00). A conta sai da calculadora (mesma
//             fórmula do app e do Direct); nenhuma IA escreve número.
//  - sistema: o que o WilPrintFlow faz, em SISTEMA (padrão quarta 12:00). Só entra funcionalidade conferida no
//             código do app (mesma base de src/reels_funcionalidades.js) e nada do que ela NÃO faz.
// Sem repetir (rascunho descartado conta). As lâminas são desenhadas pela função carrossel-imagem do app
// (Supabase): texto exato, sem crédito. Na véspera, monta o rascunho, confere e manda a prévia ao Telegram.
// Só passa para AGENDADO com o OK do Isaac no botão; sem OK, não sai.
// Config (tabela config), por série (prefixo carrossel_semanal ou carrossel_sistema): <prefixo> (1/0),
// <prefixo>_dia (0 = domingo … 6 = sábado), <prefixo>_hora ('HH:MM'); carrossel_semanal_antecedencia_h vale para as duas.
// ============================================================
const { db, agora, obterConfig, definirConfig } = require('./db');
const calcMod = require('./calculadora');

const FUNCAO_LAMINA = 'https://ukormfbgbtyvezucymug.supabase.co/functions/v1/carrossel-imagem';
const HASHTAGS = '#impressao3d #impressora3d #printfarm #3dprintingbrasil #maker3d #precificacao #empreendedorismo';
const HASHTAGS_SISTEMA = '#impressao3d #impressora3d #printfarm #3dprintingbrasil #maker3d #gestao #empreendedorismo';
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MAX_FALHAS = 3;

// Peças da série de custo, alternando pequena e grande. Peso e tempo são exemplos coerentes com FDM em 0,2 mm; o resto
// da conta usa os padrões da calculadora. Fora da série já saíram a peça de 100 g em 4 h (#54) e o vaso de 300 g em 9 h (#63).
const CATALOGO = [
  { chave: 'chaveiro', nome: 'chaveiro', masc: true, peso_g: 10, horas: 1, nicho: 'BRINDES E CHAVEIROS' },
  { chave: 'luminaria', nome: 'luminária', masc: false, peso_g: 180, horas: 10, nicho: 'DECORAÇÃO' },
  { chave: 'miniatura', nome: 'miniatura', masc: false, peso_g: 30, horas: 3, nicho: 'MINIATURAS E COLECIONÁVEIS' },
  { chave: 'capacete-cosplay', nome: 'capacete de cosplay', masc: true, peso_g: 900, horas: 40, nicho: 'COSPLAY' },
  { chave: 'suporte-celular', nome: 'suporte de celular', masc: true, peso_g: 60, horas: 3, nicho: 'UTILIDADES' },
  { chave: 'busto', nome: 'busto decorativo', masc: true, peso_g: 450, horas: 20, nicho: 'ESTÁTUAS E BUSTOS' },
  { chave: 'topo-de-bolo', nome: 'topo de bolo', masc: true, peso_g: 25, horas: 2, nicho: 'FESTAS' },
  { chave: 'organizador', nome: 'organizador de gaveta', masc: true, peso_g: 220, horas: 8, nicho: 'ORGANIZAÇÃO' },
  { chave: 'peca-reposicao', nome: 'peça de reposição', masc: false, peso_g: 40, horas: 2, nicho: 'PEÇAS TÉCNICAS' },
  { chave: 'dragao-articulado', nome: 'dragão articulado', masc: true, peso_g: 120, horas: 7, nicho: 'BRINQUEDOS ARTICULADOS' },
  { chave: 'porta-canetas', nome: 'porta-canetas', masc: true, peso_g: 80, horas: 4, nicho: 'PRESENTES' },
  { chave: 'letreiro', nome: 'letreiro personalizado', masc: true, peso_g: 150, horas: 6, nicho: 'LETREIROS E PLACAS' },
];

// Carrosséis do sistema. Fatos conferidos no código do app (projeto Lovable 9a34d941…) em 09/10 e 17/10/2026:
// src/lib/quoteReview.ts (30/20/10%), src/components/PrinterStoppedAlert.tsx (30 s, só com o app aberto, erro/pausa/
// offline), src/hooks/useAlerts.ts (vence em até 3 dias), src/components/PrintersKpiBar.tsx ("Tudo termina às", nuvem
// da Bambu); o resto vem de FUNCIONALIDADES em src/reels_funcionalidades.js. Oferta conferida no site em 17/10/2026:
// "14 dias grátis, sem cartão", "Sem fidelidade ... Cancele quando quiser".
const FECHO_SISTEMA = { tipo: 'fecho', titulo: 'Teste grátis\npor 14 dias',
  linha: 'Sem cartão de crédito e sem fidelidade.\nCancele quando quiser.',
  selo: 'wilprintflowapp.online/cadastro', rodape: '@willprintflow · sistema para quem vive de impressão 3D' };
const SISTEMA = [
  { chave: 'visao-geral', tema: 'o que o WilPrintFlow faz por quem vive de impressão 3D',
    laminas: [
      { tipo: 'capa', chapeu: 'SISTEMA PARA IMPRESSÃO 3D', titulo: 'Sua impressão 3D\nainda vive\nde planilha?',
        linha: 'Veja o que o WilPrintFlow faz por você.\nArrasta pro lado.', selo: 'Preço, cotação, produção e financeiro' },
      { tipo: 'item', chapeu: '1 · PREÇO', titulo: 'Custo real da peça', valor: '5 custos',
        linha: 'Filamento, purga, energia, máquina e falhas.\nA margem que você define dá o preço.' },
      { tipo: 'item', chapeu: '2 · COTAÇÃO', titulo: 'Aviso antes do prejuízo', valor: '30%',
        linha: 'Margem abaixo de 30% gera alerta.\nPreço abaixo do custo pede confirmação.' },
      { tipo: 'item', chapeu: '3 · PRODUÇÃO', titulo: 'Cotação vira produção', valor: '1 botão',
        linha: 'Os itens da cotação viram ordens de produção\nde uma vez, sem duplicar.' },
      { tipo: 'item', chapeu: '4 · FINANCEIRO', titulo: 'Quem te deve, numa tela', valor: '3 dias',
        linha: 'Contas a receber que vencem em até 3 dias\nou já venceram aparecem como alerta.' },
      { tipo: 'item', chapeu: '5 · IMPRESSORAS', titulo: 'Impressora parada?', valor: '30 s',
        linha: 'Com o WilPrintFlow aberto, ele confere suas\nBambu Lab a cada 30 s e avisa erro ou pausa.' },
    ],
    legenda: [
      'Sua impressão 3D ainda vive de planilha e caderno?',
      '',
      'O que o WilPrintFlow faz por quem vende impressão 3D:',
      '• Custo real da peça: filamento, purga, energia, máquina e falhas',
      '• Cotação conferida: margem abaixo de 30% gera alerta e preço abaixo do custo pede confirmação',
      '• Cotação que vira ordem de produção com um botão',
      '• Quem te deve, numa tela, com alerta de conta que vence em até 3 dias',
      '• Suas Bambu Lab acompanhadas pela nuvem da Bambu, com aviso de impressora parada enquanto o sistema está aberto',
    ] },
  { chave: 'preco-e-cotacao', tema: 'preço e cotação sem prejuízo',
    laminas: [
      { tipo: 'capa', chapeu: 'PRECIFICAÇÃO', titulo: 'Você sabe\nquanto lucra\nem cada peça?',
        linha: 'Quatro jeitos do WilPrintFlow proteger\nsua margem. Arrasta pro lado.', selo: 'Custo real, margem, cotação e atacado' },
      { tipo: 'item', chapeu: 'CUSTO REAL', titulo: 'Filamento não é tudo', valor: '5 custos',
        linha: 'Filamento, purga, energia, máquina e falhas.\nVocê vê quanto estava subestimando.' },
      { tipo: 'item', chapeu: 'MARGEM', titulo: 'A margem dá o preço', valor: '×3 · ×4',
        linha: 'Digite a margem e o preço muda na hora.\nAtalhos: ×3 para revenda e ×4 para venda direta.' },
      { tipo: 'item', chapeu: 'COTAÇÃO CONFERIDA', titulo: 'Abaixo do custo?\nEle avisa.', valor: '30 · 20 · 10%',
        linha: 'Alerta de margem abaixo de 30%, desconto\nacima de 20% e brindes acima de 10%.' },
      { tipo: 'item', chapeu: 'ATACADO', titulo: 'Desconto sem prejuízo', valor: '1 a 100 un.',
        linha: 'Simule faixas de 1, 10, 25, 50 e 100 peças:\na faixa no prejuízo fica em vermelho.' },
    ],
    legenda: [
      'Você sabe quanto lucra em cada peça que vende?',
      '',
      'Quatro jeitos do WilPrintFlow proteger a sua margem:',
      '• Custo real: filamento, purga, energia, máquina e falhas, e quanto você estava subestimando',
      '• Margem: digite a margem e o preço muda na hora, com atalhos ×3 (revenda) e ×4 (venda direta)',
      '• Cotação conferida antes de salvar: margem abaixo de 30%, desconto acima de 20% e brindes acima de 10% geram alerta, e preço abaixo do custo pede confirmação',
      '• Atacado: simule 1, 10, 25, 50 e 100 peças e veja em vermelho a faixa que dá prejuízo',
    ] },
  { chave: 'financeiro', tema: 'o financeiro de quem vende impressão 3D',
    laminas: [
      { tipo: 'capa', chapeu: 'FINANCEIRO DO MAKER', titulo: 'Fiado esquecido\né lucro perdido.',
        linha: 'Como o WilPrintFlow cuida do seu dinheiro.\nArrasta pro lado.', selo: 'Recebíveis, acertos, lojas e compras' },
      { tipo: 'item', chapeu: 'VALORES EM ABERTO', titulo: 'Quem te deve, numa tela', valor: '3 dias',
        linha: 'Contas a receber, lojas e produção não cobrada,\npor cliente. Alerta 3 dias antes de vencer.' },
      { tipo: 'item', chapeu: 'ACERTO COM O CLIENTE', titulo: 'Acerto com recibo na mão', valor: 'Recibo A4',
        linha: 'Junta ordens e cotações do cliente, gera\na conta a receber e imprime o recibo.' },
      { tipo: 'item', chapeu: 'PEÇAS EM LOJAS', titulo: 'Consignação sob controle', valor: 'Comissão',
        linha: 'Você lança vendido, devolvido e quebra por\nitem; a comissão da loja já sai descontada.' },
      { tipo: 'item', chapeu: 'NOTA DE COMPRA', titulo: 'Filamento entra pelo XML', valor: 'XML',
        linha: 'Lê a NF-e de compra, soma ao estoque, recalcula\no custo médio e lança no caixa ou a pagar.' },
    ],
    legenda: [
      'Fiado esquecido é lucro perdido.',
      '',
      'Como o WilPrintFlow cuida do dinheiro de quem vende impressão 3D:',
      '• Valores em aberto por cliente: contas a receber, peças em lojas e produção ainda não cobrada, com vencidos em vermelho',
      '• Alerta de conta que vence em até 3 dias ou já venceu',
      '• Acerto com o cliente: junta ordens e cotações, gera a conta a receber e imprime o recibo',
      '• Peças consignadas em lojas: você lança vendido, devolvido e quebra, e a comissão da loja sai descontada',
      '• Nota de compra pelo XML: soma ao estoque, recalcula o custo médio e lança no caixa ou em contas a pagar',
    ] },
  { chave: 'producao', tema: 'produção organizada do pedido à entrega',
    laminas: [
      { tipo: 'capa', chapeu: 'PRODUÇÃO 3D', titulo: 'Pedido fechado,\nprodução na fila.',
        linha: 'Como o WilPrintFlow organiza a sua produção.\nArrasta pro lado.', selo: 'Ordens, datas e impressoras' },
      { tipo: 'item', chapeu: 'ORDEM DE PRODUÇÃO', titulo: 'Cotação vira produção', valor: '1 botão',
        linha: 'Cria as ordens dos itens da cotação de uma vez\ne sugere a baixa da matéria-prima ao concluir.' },
      { tipo: 'item', chapeu: 'DATAS QUE VENDEM', titulo: 'Comece antes,\nentregue a tempo', valor: 'Risco de atraso',
        linha: 'Planos por produto para datas comemorativas,\ncom horas necessárias contra as disponíveis.' },
      { tipo: 'item', chapeu: 'BAMBU LAB', titulo: 'Suas Bambu Lab\nno celular', valor: 'Tudo termina às 18:40',
        linha: 'Progresso, tempo restante, camada e temperaturas,\nlidos da nuvem da Bambu.' },
      { tipo: 'item', chapeu: 'IMPRESSORA PARADA', titulo: 'Parou?\nVocê fica sabendo.', valor: '30 s',
        linha: 'Com o WilPrintFlow aberto, confere as Bambu Lab\na cada 30 s e avisa erro, pausa ou queda.' },
    ],
    legenda: [
      'Pedido fechado no Direct e esquecido na fila? Não mais.',
      '',
      'Como o WilPrintFlow organiza a produção de quem vende impressão 3D:',
      '• Um botão transforma os itens da cotação em ordens de produção, sem duplicar',
      '• Ao concluir a ordem, ele sugere a baixa da matéria-prima pela ficha técnica',
      '• Planos para as datas comemorativas, com horas necessárias contra as disponíveis e aviso de risco de atraso',
      '• Bambu Lab pela nuvem da Bambu: progresso, tempo restante e a hora em que tudo termina',
      '• Aviso de impressora parada (erro, pausa ou queda) enquanto o sistema está aberto',
    ] },
];

// Promessas que o sistema NÃO cumpre (campo "cuidado" de src/reels_funcionalidades.js): se aparecerem, não sai
const PROIBIDOS = [
  [/\bemit\w*|\bemiss[aã]o\b/i, 'o sistema não emite nota fiscal'],
  [/whats|e-?mail|\bsms\b|\bpush\b|notifica/i, 'alerta é só dentro do app'],
  [/qualquer (impressora|marca)|todas as marcas/i, 'monitor é só Bambu Lab'],
  [/pausar|iniciar a impress|inicia a impress|controla\w* a impressora/i, 'não controla a impressora'],
  [/\bIA\b|intelig[eê]ncia artificial/, 'a conferência da cotação não é IA'],
  [/fatiador|slicer/i, 'não lê o tempo do fatiador'],
  [/cobra o cliente|cobrança autom/i, 'não cobra o cliente sozinho'],
];

const SERIES = {
  custo: { nome: 'custo real', prefixo: 'carrossel_semanal', dia: 0, hora: '12:00', catalogo: CATALOGO },
  sistema: { nome: 'sistema', prefixo: 'carrossel_sistema', dia: 3, hora: '12:00', catalogo: SISTEMA },
};

let d = null; // dependências injetadas pelo servidor: { agente, telegram, obterPublicacao }
let emExecucao = false;
const brl = calcMod.brl;
const fmt = (v) => String(v).replace('.', ',');
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (nivel, texto) => { try { d.agente.registrar(nivel, 'carrossel_semanal', texto); } catch { console.log('[carrossel_semanal]', texto); } };
const avisar = (texto, opcoes) => { try { return d.telegram.enviar(texto, opcoes).catch(() => false); } catch { return Promise.resolve(false); } };
const dataLocal = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
const quando = (dt) => `${DIAS[dt.getDay()]} ${dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
const todo = (dia) => `${dia === 0 || dia === 6 ? 'todo' : 'toda'} ${DIAS[dia]}`;
const serieValida = (s) => (SERIES[s] ? s : 'custo');

function cfg(serie = 'custo') {
  const S = SERIES[serieValida(serie)];
  const dia = Number(obterConfig(`${S.prefixo}_dia`, String(S.dia)));
  const hora = obterConfig(`${S.prefixo}_hora`, S.hora);
  return {
    serie: serieValida(serie),
    ligado: obterConfig(S.prefixo, '1') === '1',
    dia: Number.isInteger(dia) && dia >= 0 && dia <= 6 ? dia : S.dia,
    hora: /^\d{1,2}:\d{2}$/.test(hora) ? hora : S.hora,
    antecedencia_h: Number(obterConfig('carrossel_semanal_antecedencia_h', '26')) || 26,
  };
}

// ---------------------------------------------------------------
// Roteiros (determinísticos)
// ---------------------------------------------------------------
const TEXTOS = ['chapeu', 'titulo', 'linha', 'valor', 'antes', 'destaque', 'selo', 'rodape'];
const textosDe = (l) => TEXTOS.map((k) => l[k]).filter(Boolean);
const urlLamina = (l, i, n) => `${FUNCAO_LAMINA}?d=${Buffer.from(JSON.stringify({ ...l, i, n }), 'utf8').toString('base64url')}`;

function roteiroCusto(peca) {
  const r = calcMod.calcular({ peso_g: peca.peso_g, horas: peca.horas });
  const e = r.entradas;
  // As parcelas na tela precisam somar o custo real da tela: a de falhas absorve o centavo do arredondamento
  // (17/10/2026: o vaso mostrava 36,00 + 3,60 + 1,28 + 18,00 + 2,94 = 61,82 com custo real de 61,83).
  const falha = Math.round((r.real - r.filamento - r.purga - r.energia - r.maquina) * 100) / 100;
  if (Math.abs(falha - r.falha) > 0.011) throw new Error(`ajuste de arredondamento grande demais nas falhas (${falha} × ${r.falha})`);
  const g = fmt(e.peso_g);
  const hTxt = `${fmt(e.horas)} ${Number(e.horas) === 1 ? 'hora' : 'horas'}`;
  const seu = peca.masc ? 'Seu' : 'Sua';
  const um = peca.masc ? 'Um' : 'Uma';
  // "\n" quebra a linha onde a frase pede; sem ele a função quebra no meio e chegou a separar "R$" do valor
  const laminas = [
    { tipo: 'capa', chapeu: peca.nicho, titulo: `${seu} ${peca.nome}\nde ${g} g custa\n${brl(r.filamento)}?`,
      linha: 'Só se você contar apenas o filamento.\nArrasta pro lado.', selo: `${g} g · ${fmt(e.horas)} h de impressão` },
    { tipo: 'item', chapeu: 'CUSTO 1 DE 5', titulo: 'Filamento', valor: brl(r.filamento),
      linha: `${g} g a ${brl(e.preco_kg)} o quilo.\nÉ o único custo que quase todo mundo conta.` },
    { tipo: 'item', chapeu: 'CUSTO 2 DE 5', titulo: 'Purga e desperdício', valor: `+ ${brl(r.purga)}`,
      linha: `${fmt(e.purga_pct)}% do filamento vira torre de purga,\nskirt e peça descartada.` },
    { tipo: 'item', chapeu: 'CUSTO 3 DE 5', titulo: 'Energia', valor: `+ ${brl(r.energia)}`,
      linha: `${hTxt} de impressora ligada, ${fmt(e.watts)} W em média.\nTarifa de ${brl(e.tarifa_kwh)} o kWh.` },
    { tipo: 'item', chapeu: 'CUSTO 4 DE 5', titulo: 'Desgaste da máquina', valor: `+ ${brl(r.maquina)}`,
      linha: `Bico, mesa, correias e ventoinhas se gastam:\n${brl(e.custo_hora_maquina)} por hora impressa.` },
    { tipo: 'item', chapeu: 'CUSTO 5 DE 5', titulo: 'Falhas', valor: `+ ${brl(falha)}`,
      linha: `${fmt(e.falha_pct)}% das impressões dão errado\ne precisam ser refeitas.` },
    { tipo: 'total', antes: `Só o filamento: ${brl(r.filamento)}`, valor: brl(r.real), destaque: `${r.diff_pct}% a mais`,
      linha: `Preço justo com ${fmt(e.margem_pct)}% de margem: ${brl(r.venda)}.` },
    { tipo: 'fecho', titulo: 'Faça a conta da sua\npeça em 30 segundos',
      linha: 'De graça, sem cadastro e sem cartão.\nColoca o peso, as horas e a sua tarifa de energia.',
      selo: 'wilprintflowapp.online/calculadora', rodape: '@willprintflow · sistema para quem vive de impressão 3D' },
  ];
  const legenda = [
    `${seu} ${peca.nome} de ${g} g custa ${brl(r.filamento)}? Só se você contar apenas o filamento.`,
    '',
    `${um} ${peca.nome} de ${g} g que leva ${hTxt} na máquina:`,
    `• Filamento: ${brl(r.filamento)}`,
    `• Purga e desperdício (${fmt(e.purga_pct)}%): ${brl(r.purga)}`,
    `• Energia (${hTxt} a ${fmt(e.watts)} W): ${brl(r.energia)}`,
    `• Desgaste da máquina (${brl(e.custo_hora_maquina)} por hora): ${brl(r.maquina)}`,
    `• Falhas (${fmt(e.falha_pct)}%): ${brl(falha)}`,
    '',
    `Custo real: ${brl(r.real)}, ${r.diff_pct}% a mais do que só o filamento. Com ${fmt(e.margem_pct)}% de margem, o preço justo é ${brl(r.venda)}.`,
    '',
    'Quanto você cobra numa peça assim? Conta aqui nos comentários.',
    '',
    'A calculadora do WilPrintFlow faz essa conta de graça, sem cadastro, em 30 segundos. Link na bio.',
    '',
    'Salva pra consultar na hora de orçar. 📌',
    '',
    HASHTAGS,
  ].join('\n');
  const urls = laminas.map((l, i) => urlLamina(l, i + 1, laminas.length));
  return { serie: 'custo', peca, tema: `${peca.nome} de ${g} g em ${hTxt}`, entradas: e, calc: r, falha, laminas, urls, legenda };
}

function roteiroSistema(item) {
  const laminas = [...item.laminas, FECHO_SISTEMA];
  const legenda = [...item.legenda, '',
    'Teste grátis por 14 dias, sem cartão e sem fidelidade. Link na bio.', '',
    'Salva pra mostrar pra quem ainda controla tudo no caderno. 📌', '', HASHTAGS_SISTEMA].join('\n');
  const urls = laminas.map((l, i) => urlLamina(l, i + 1, laminas.length));
  return { serie: 'sistema', peca: item, tema: item.tema, entradas: {}, laminas, urls, legenda };
}

const montar = (serie, peca) => (serie === 'sistema' ? roteiroSistema(peca) : roteiroCusto(peca));

// Mesma estimativa de largura e quebra de linha da função carrossel-imagem do app
// (supabase/functions/carrossel-imagem/index.ts, widthOf/wrap/text). Mudou lá, muda aqui.
function larguraEstimada(valor, tam) {
  return [...valor].reduce((s, c) => s + tam * (/[ilI.,:;!|' ]/.test(c) ? 0.28 : /[MW@%]/.test(c) ? 0.9 : /[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ0-9]/.test(c) ? 0.68 : 0.55), 0);
}
function quebrar(valor, tam, maxL) {
  const linhas = [];
  for (const par of valor.split(/\r?\n/)) {
    let linha = '';
    for (const palavra of par.split(/\s+/)) {
      if (!palavra) continue;
      const cand = linha ? `${linha} ${palavra}` : palavra;
      if (larguraEstimada(cand, tam) <= maxL) { linha = cand; continue; }
      if (linha) { linhas.push(linha); linha = ''; }
      for (const letra of palavra) { if (linha && larguraEstimada(`${linha}${letra}`, tam) > maxL) { linhas.push(linha); linha = ''; } linha += letra; }
    }
    linhas.push(linha);
  }
  return linhas;
}
function linhasNaLamina(valor, tam, maxL, maxA) {
  let t = tam; let ls = quebrar(valor, t, maxL);
  while ((ls.length * t * 1.15 > maxA || ls.some((l) => larguraEstimada(l, t) > maxL)) && t > 18) { t -= 2; ls = quebrar(valor, t, maxL); }
  return ls;
}
// [tamanho da fonte, largura máxima, altura máxima] de cada campo, como em draw() da função
const CAIXAS = {
  capa: { chapeu: [30, 936, 90], titulo: [92, 936, 450], linha: [38, 936, 190], selo: [34, 876, 68] },
  item: { chapeu: [28, 936, 80], titulo: [72, 936, 190], valor: [120, 872, 120], linha: [36, 936, 170] },
  total: { chapeu: [28, 936, 70], antes: [56, 936, 95], valor: [150, 872, 155], destaque: [40, 572, 66], linha: [36, 936, 145] },
  fecho: { titulo: [78, 936, 245], linha: [38, 936, 135], selo: [38, 724, 76], rodape: [32, 936, 165] },
};

// Vale para as duas séries: nada de acento quebrado, texto dentro do limite da função e a quebra de linha não deixa
// "R$" nem unidade longe do número. Custo: todo R$ é valor da conta e as parcelas somam o custo real.
// Sistema: nenhum R$ e nenhuma das promessas de PROIBIDOS.
function conferir(rot) {
  const problemas = [];
  const todos = [rot.legenda, ...rot.laminas.flatMap(textosDe)].join('\n');
  if (/�|\?\?/.test(todos)) problemas.push('texto com caractere corrompido');
  for (const l of rot.laminas) for (const t of textosDe(l)) if (t.length > 320) problemas.push(`texto acima de 320 caracteres: ${t.slice(0, 40)}…`);
  if (rot.legenda.length > 2200) problemas.push('legenda acima de 2.200 caracteres');
  rot.laminas.forEach((l, i) => {
    for (const [campo, [tam, maxL, maxA]] of Object.entries(CAIXAS[l.tipo] || {})) {
      if (!l[campo]) continue;
      const ls = linhasNaLamina(l[campo], tam, maxL, maxA).map((x) => x.trim());
      if (ls.some((x) => /R\$$/.test(x))) problemas.push(`lâmina ${i + 1}: "R$" ficaria separado do valor (${campo})`);
      if (ls.slice(1).some((x) => /^(g|h|W|kWh|%)(\s|[.,?]|$)/.test(x))) problemas.push(`lâmina ${i + 1}: número ficaria separado da unidade (${campo})`);
    }
  });
  if (rot.serie === 'custo') {
    const { calc: r, falha, entradas: e } = rot;
    const permitidos = [r.filamento, r.purga, r.energia, r.maquina, falha, r.real, r.venda, e.preco_kg, e.custo_hora_maquina, e.tarifa_kwh];
    for (const m of todos.matchAll(/R\$\s?([\d.,]+)/g)) {
      const v = calcMod.numero(m[1]);
      if (v === null || !permitidos.some((p) => Math.abs(p - v) < 0.005)) problemas.push(`valor fora da conta: ${m[0]}`);
    }
    if (Math.round((r.filamento + r.purga + r.energia + r.maquina + falha) * 100) !== Math.round(r.real * 100)) problemas.push('as parcelas não somam o custo real');
  } else {
    if (/R\$/.test(todos)) problemas.push('carrossel do sistema com valor em R$ (preço só pelo site)');
    for (const [re, motivo] of PROIBIDOS) { const m = todos.match(re); if (m) problemas.push(`"${m[0]}": ${motivo}`); }
  }
  return problemas;
}

// A Meta baixa a lâmina pela URL na hora de publicar: confere agora que ela abre como PNG 1080 × 1350
async function conferirImagem(url) {
  for (let t = 1; t <= 3; t++) {
    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(30000) });
      const buf = Buffer.from(await resp.arrayBuffer());
      if (resp.ok && buf.length > 20000 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(16) === 1080 && buf.readUInt32BE(20) === 1350) return true;
    } catch { /* tenta de novo: a função às vezes demora no primeiro acesso */ }
    await dormir(3000 * t);
  }
  return false;
}

// ---------------------------------------------------------------
// Agenda
// ---------------------------------------------------------------
const SERIE_SQL = "COALESCE(json_extract(entradas, '$.serie'), 'custo')";
const pecasUsadas = (serie) => db.prepare(`SELECT json_extract(entradas, '$.peca') AS peca FROM carrosseis WHERE json_extract(entradas, '$.origem') = 'semanal' AND ${SERIE_SQL} = ?`).all(serie).map((x) => x.peca);
const proximaPeca = (serie) => { const usadas = pecasUsadas(serie); return SERIES[serie].catalogo.find((p) => !usadas.includes(p.chave)) || null; };
const daSerie = () => db.prepare(`SELECT id, tema, publicacao_id, json_extract(entradas, '$.peca') AS peca, ${SERIE_SQL} AS serie, json_extract(entradas, '$.horario') AS horario FROM carrosseis WHERE json_extract(entradas, '$.origem') = 'semanal' ORDER BY id`).all();
const nomePeca = (serie, p) => (serie === 'sistema' ? p.tema : `${p.nome} de ${fmt(p.peso_g)} g em ${fmt(p.horas)} h`);

function horarioDaSemana(c, base) {
  const [hh, mm] = c.hora.split(':').map(Number);
  const dt = new Date(base); dt.setHours(hh, mm, 0, 0);
  dt.setDate(dt.getDate() + ((c.dia - dt.getDay() + 7) % 7));
  if (dt.getTime() <= base.getTime()) dt.setDate(dt.getDate() + 7);
  return dt;
}
// A vaga da semana está tomada se a programação já cuidou do dia ou se há outro carrossel nele (ex.: o vaso #63 em 18/10)
function vagaTomada(dt) {
  if (obterConfig(`carrossel_semanal_slot_${dataLocal(dt)}`)) return true;
  const ini = new Date(dt); ini.setHours(0, 0, 0, 0);
  const fim = new Date(ini); fim.setDate(fim.getDate() + 1);
  return Boolean(db.prepare(`SELECT id FROM publicacoes WHERE tipo = 'CAROUSEL' AND status NOT IN ('CANCELADO', 'ERRO')
    AND COALESCE(publicado_em, agendar_para) >= ? AND COALESCE(publicado_em, agendar_para) < ? LIMIT 1`).get(ini.toISOString(), fim.toISOString()));
}
function proximoHorario(serie = 'custo', base = new Date()) {
  let dt = horarioDaSemana(cfg(serie), base);
  for (let i = 0; i < 8 && vagaTomada(dt); i++) dt.setDate(dt.getDate() + 7);
  return dt;
}

async function preparar(serie, horario) {
  if (emExecucao) return { pulado: 'já estou preparando um carrossel' };
  emExecucao = true;
  const dia = dataLocal(horario);
  try {
    const peca = proximaPeca(serie);
    if (!peca) {
      if (!obterConfig(`${SERIES[serie].prefixo}_catalogo_acabou`)) {
        definirConfig(`${SERIES[serie].prefixo}_catalogo_acabou`, agora());
        log('aviso', `Acabou o catálogo da série ${SERIES[serie].nome} do carrossel semanal; nada foi preparado.`);
        avisar(`🖼 <b>Carrossel semanal (${esc(SERIES[serie].nome)})</b>: acabou o catálogo. Me diga os próximos temas para a série continuar.`, { essencial: true });
      }
      return { pulado: `acabou o catálogo da série ${SERIES[serie].nome}` };
    }
    const rot = montar(serie, peca);
    const problemas = conferir(rot);
    if (problemas.length) throw new Error(problemas.join('; '));
    for (const [i, url] of rot.urls.entries()) {
      if (!(await conferirImagem(url))) throw new Error(`a lâmina ${i + 1} não abriu como PNG 1080 × 1350 na função carrossel-imagem do app`);
    }
    // Rascunho com o horário já marcado: só o botão de aprovar passa para AGENDADO
    const pub = db.prepare(`INSERT INTO publicacoes(tipo, imagem_url, imagens, legenda, agendar_para, status, criado_em, atualizado_em)
      VALUES('CAROUSEL', ?, ?, ?, ?, 'RASCUNHO', ?, ?)`).run(rot.urls[0], JSON.stringify(rot.urls), rot.legenda, horario.toISOString(), agora(), agora());
    const pubId = Number(pub.lastInsertRowid);
    const laminas = rot.laminas.map((l, i) => ({ n: i + 1, textos: textosDe(l), url: rot.urls[i], tentativas: 0, supervisao: null, reprovada: false }));
    const car = db.prepare(`INSERT INTO carrosseis(tema, entradas, status, laminas, legenda, publicacao_id, creditos, criado_em, atualizado_em)
      VALUES(?, ?, 'PRONTO', ?, ?, ?, 0, ?, ?)`).run(`semanal · ${rot.tema}`,
      JSON.stringify({ ...rot.entradas, peca: peca.chave, origem: 'semanal', serie, horario: horario.toISOString(), gerador: 'carrossel-imagem (app)' }),
      JSON.stringify(laminas), rot.legenda, pubId, agora(), agora());
    definirConfig(`carrossel_semanal_slot_${dia}`, String(pubId));
    log('info', `Carrossel semanal (${SERIES[serie].nome}) pronto: ${rot.tema} (rascunho #${pubId}, carrossel #${Number(car.lastInsertRowid)}) para ${quando(horario)}; esperando o OK do Isaac`);
    await enviarPrevia(pubId, rot, horario);
    return { ok: true, serie, publicacao: pubId, carrossel: Number(car.lastInsertRowid), peca: peca.chave, horario: horario.toISOString() };
  } catch (e) {
    const n = Number(obterConfig(`carrossel_semanal_falhas_${dia}`, '0')) + 1;
    definirConfig(`carrossel_semanal_falhas_${dia}`, String(n));
    definirConfig('carrossel_semanal_ultima_falha', agora());
    log('erro', `Carrossel semanal (${SERIES[serie].nome}) de ${dia} falhou (tentativa ${n} de ${MAX_FALHAS}): ${e.message}`);
    if (n >= MAX_FALHAS) avisar(`⚠️ <b>Carrossel semanal</b> de ${esc(quando(horario))} não ficou pronto em ${MAX_FALHAS} tentativas: ${esc(e.message)}\nTente de novo com /carrossel_semanal_agora ${serie}.`, { essencial: true });
    return { erro: e.message };
  } finally { emExecucao = false; }
}

const botoes = (pubId, horario) => [
  [{ text: `✅ Aprovar: sai ${quando(horario)}`, callback_data: `carsem:${pubId}` }],
  [{ text: '🗑 Não publicar', callback_data: `descartar:${pubId}` }],
];

async function enviarPrevia(pubId, rot, horario) {
  const tg = d && d.telegram;
  if (!tg || !tg.chatPareado || !tg.chatPareado()) return false;
  // As lâminas vão num álbum só (antes, uma mensagem por lâmina); essencial: ele precisa ver para aprovar
  try { await tg.enviarAlbum(rot.urls, '', { essencial: true }); } catch { /* a prévia com os botões segue mesmo sem as fotos */ }
  return tg.enviar(`🖼 <b>Carrossel da semana · ${esc(SERIES[rot.serie].nome)}</b> · ${esc(rot.tema)} · rascunho #${pubId}\nSai <b>${esc(quando(horario))}</b> no Instagram, só com o seu OK. Sem crédito gasto.\n\n${esc(rot.legenda.slice(0, 900))}`, { botoes: botoes(pubId, horario) });
}

function aprovar(pubId) {
  if (!daSerie().some((c) => c.publicacao_id === pubId)) return { erro: `O #${pubId} não é da programação semanal de carrossel.` };
  const p = d.obterPublicacao(pubId);
  if (!p) return { erro: `O rascunho #${pubId} não existe mais.` };
  if (p.status !== 'RASCUNHO') return { erro: `O #${pubId} não está esperando aprovação (está ${p.status}).` };
  // Aprovado depois do horário: sai em 5 minutos
  const alvo = new Date(Math.max(Date.parse(p.agendar_para || '') || 0, Date.now() + 5 * 60000));
  db.prepare("UPDATE publicacoes SET status = 'AGENDADO', agendar_para = ?, erro = NULL, atualizado_em = ? WHERE id = ? AND status = 'RASCUNHO'").run(alvo.toISOString(), agora(), p.id);
  log('info', `Carrossel semanal #${p.id} aprovado pelo Isaac; sai ${quando(alvo)}`);
  return { ok: true, horario: alvo };
}

// Lembrete 3 h antes se ainda não houve OK, e aviso do resultado depois que a fila publica
function acompanhar() {
  for (const c of daSerie()) {
    if (!c.publicacao_id) continue;
    const p = d.obterPublicacao(c.publicacao_id);
    if (!p) continue;
    const marca = `carrossel_semanal_aviso_${p.id}`;
    const tema = c.tema.replace(/^semanal · /, '');
    if (p.status === 'RASCUNHO' && p.agendar_para) {
      const h = new Date(p.agendar_para);
      if (Date.now() >= h.getTime() - 3 * 3600000 && Date.now() < h.getTime() && !obterConfig(marca)) {
        definirConfig(marca, 'lembrete');
        avisar(`⏰ <b>Carrossel da semana</b> (${esc(tema)}, #${p.id}) ainda espera o seu OK para sair ${esc(quando(h))}.`, { botoes: botoes(p.id, h) });
      }
    } else if (p.status === 'PUBLICADO' && obterConfig(marca) !== 'publicado') {
      definirConfig(marca, 'publicado');
      avisar(`✅ <b>Carrossel da semana publicado</b> · ${esc(tema)}\n${esc(p.permalink || `publicação #${p.id}`)}`);
    } else if (p.status === 'ERRO' && obterConfig(marca) !== 'erro') {
      definirConfig(marca, 'erro');
      avisar(`⚠️ <b>Carrossel da semana não saiu</b> (#${p.id}): ${esc(p.erro || 'erro sem detalhe')}`, { essencial: true });
    }
  }
}

async function verificar() {
  const res = {};
  for (const serie of Object.keys(SERIES)) {
    const c = cfg(serie);
    if (!c.ligado) { res[serie] = { pulado: 'desligada' }; continue; }
    const horario = proximoHorario(serie);
    if (Date.now() < horario.getTime() - c.antecedencia_h * 3600000) { res[serie] = { pulado: 'ainda não é hora de preparar' }; continue; }
    const dia = dataLocal(horario);
    if (Number(obterConfig(`carrossel_semanal_falhas_${dia}`, '0')) >= MAX_FALHAS) { res[serie] = { pulado: `${MAX_FALHAS} falhas para ${dia}` }; continue; }
    if (Date.now() - (Date.parse(obterConfig('carrossel_semanal_ultima_falha', '')) || 0) < 30 * 60000) { res[serie] = { pulado: 'esperando 30 min depois de uma falha' }; continue; }
    res[serie] = await preparar(serie, horario);
  }
  return res;
}

// Prepara já o do próximo horário livre da série, sem esperar a véspera (zera as falhas daquele dia)
function prepararAgora(serie = 'custo') {
  const s = serieValida(serie);
  const horario = proximoHorario(s);
  definirConfig(`carrossel_semanal_falhas_${dataLocal(horario)}`, '0');
  return preparar(s, horario);
}

function estado() {
  const serie = daSerie().map((x) => { const p = x.publicacao_id && d ? d.obterPublicacao(x.publicacao_id) : null; return { carrossel: x.id, serie: x.serie, tema: x.tema, peca: x.peca, horario: x.horario, publicacao: x.publicacao_id, status: p ? p.status : null, permalink: p ? p.permalink : null }; });
  const series = {};
  for (const s of Object.keys(SERIES)) {
    const c = cfg(s);
    const horario = proximoHorario(s);
    const usadas = pecasUsadas(s);
    series[s] = { ...c, nome: SERIES[s].nome, proximo_horario: horario.toISOString(),
      prepara_a_partir_de: new Date(horario.getTime() - c.antecedencia_h * 3600000).toISOString(),
      proxima: proximaPeca(s), restantes: SERIES[s].catalogo.filter((p) => !usadas.includes(p.chave)).map((p) => p.chave), total: SERIES[s].catalogo.length };
  }
  return { series, esperando_ok: serie.filter((x) => x.status === 'RASCUNHO'), serie, em_execucao: emExecucao };
}

// Prévia de todos os carrosséis das duas séries, sem gravar nada (conferência antes de ligar e depois de mexer nos catálogos)
const roteiros = () => Object.keys(SERIES).flatMap((s) => SERIES[s].catalogo.map((p) => {
  const r = montar(s, p);
  return { serie: s, peca: p.chave, tema: r.tema, problemas: conferir(r), urls: r.urls, legenda: r.legenda, laminas: r.laminas };
}));

// ---------------------------------------------------------------
// Telegram
// ---------------------------------------------------------------
const semAcento = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function registrarTelegram() {
  const tg = d.telegram;
  if (!tg || !tg.registrarComando) return;
  tg.registrarCallback('carsem', ({ chatId, valor }) => {
    const r = aprovar(Number(valor));
    return tg.enviar(r.ok ? `✅ Carrossel #${esc(valor)} aprovado: sai ${esc(quando(r.horario))} no Instagram.` : `⚠️ ${esc(r.erro)}`, { chatId });
  });
  tg.registrarComando('carrossel_semanal', ({ chatId, args }) => {
    let a = semAcento(args || '').trim();
    let serie = null;
    const m0 = a.match(/^(custo|sistema)\b\s*/);
    if (m0) { serie = m0[1]; a = a.slice(m0[0].length).trim(); }
    if (a && !serie) return tg.enviar('Diga a série: /carrossel_semanal custo|sistema liga|desliga|DIA HH:MM\nEx.: /carrossel_semanal sistema quarta 12:00', { chatId });
    if (a === 'liga' || a === 'desliga') {
      definirConfig(SERIES[serie].prefixo, a === 'liga' ? '1' : '0');
      log('info', `Carrossel semanal (${SERIES[serie].nome}) ${a === 'liga' ? 'ligado' : 'desligado'} pelo Telegram`);
    } else if (a) {
      const m = a.match(/^(\S+)\s+(\d{1,2}):(\d{2})$/);
      const dia = m ? DIAS.map(semAcento).findIndex((x) => x.startsWith(m[1].slice(0, 3))) : -1;
      if (!m || dia < 0 || Number(m[2]) > 23 || Number(m[3]) > 59) return tg.enviar('Use: /carrossel_semanal custo|sistema [liga | desliga | DIA HH:MM]\nEx.: /carrossel_semanal custo domingo 12:00', { chatId });
      definirConfig(`${SERIES[serie].prefixo}_dia`, String(dia));
      definirConfig(`${SERIES[serie].prefixo}_hora`, `${m[2].padStart(2, '0')}:${m[3]}`);
      log('info', `Carrossel semanal (${SERIES[serie].nome}) passou para ${todo(dia)} às ${m[2].padStart(2, '0')}:${m[3]}`);
    }
    const e = estado();
    const linhas = ['🖼 <b>Carrossel semanal</b> · a prévia chega aqui na véspera e só sai com o seu OK'];
    for (const [s, x] of Object.entries(e.series)) {
      linhas.push('', `<b>${esc(x.nome)}</b>: ${x.ligado ? '🟢 ligada' : '⚪ desligada'} · ${todo(x.dia)} às ${esc(x.hora)}`,
        `Próximo: <b>${esc(quando(new Date(x.proximo_horario)))}</b> · ${x.proxima ? esc(nomePeca(s, x.proxima)) : 'catálogo acabou'}`,
        `Faltam ${x.restantes.length} de ${x.total}`);
    }
    for (const x of e.esperando_ok) linhas.push('', `⏳ Esperando o seu OK: #${x.publicacao} · ${esc(String(x.tema).replace(/^semanal · /, ''))} · ${esc(quando(new Date(x.horario)))}`);
    linhas.push('', 'Mudar: /carrossel_semanal custo|sistema DIA HH:MM · liga · desliga', 'Preparar já: /carrossel_semanal_agora custo|sistema');
    return tg.enviar(linhas.join('\n'), { chatId });
  }, { ajuda: '[custo|sistema liga|desliga|DIA HH:MM] · programação semanal de carrossel (prévia aqui, só sai com o seu OK)', secao: 'Criar conteúdo' });
  tg.registrarComando('carrossel_semanal_agora', ({ chatId, args }) => {
    const serie = serieValida(semAcento(args || '').trim() || 'custo');
    const h = proximoHorario(serie);
    const peca = proximaPeca(serie);
    if (!peca) return tg.enviar(`Acabou o catálogo da série ${esc(SERIES[serie].nome)}.`, { chatId });
    return tg.pedirConfirmacao(`🖼 Preparar já o carrossel (${esc(SERIES[serie].nome)}) de <b>${esc(quando(h))}</b>?\n${esc(nomePeca(serie, peca))} · sem crédito\nA prévia chega aqui e só sai com o seu OK.`, async () => {
      const r = await prepararAgora(serie);
      if (r.erro) return tg.enviar(`⚠️ Não consegui preparar: ${esc(r.erro)}`, { chatId });
      if (r.pulado) return tg.enviar(`Nada feito: ${esc(r.pulado)}.`, { chatId });
      return true;
    }, { chatId, rotulo: 'Preparar' });
  }, { ajuda: '[custo|sistema] · prepara já o carrossel do próximo horário da série (prévia com botão de aprovar)', secao: 'Criar conteúdo' });
}

function iniciar(deps) {
  d = deps;
  registrarTelegram();
  const rodada = () => {
    verificar().catch((e) => log('erro', `Carrossel semanal: ${e.message}`));
    try { acompanhar(); } catch (e) { log('erro', `Carrossel semanal (acompanhamento): ${e.message}`); }
  };
  setTimeout(rodada, 90000).unref();
  setInterval(rodada, 5 * 60000).unref();
}

module.exports = { iniciar, estado, prepararAgora, aprovar, roteiroCusto, roteiroSistema, roteiros, conferir, proximoHorario, CATALOGO, SISTEMA };
