'use strict';
// ============================================================
// Conteúdo pronto do WilPrintFlow: legendas para posts e respostas
// padrão para o Direct (usadas quando a IA não está configurada).
// ============================================================

const LINK = 'wilprintflow.com.br';

// Identidade visual para criativos (definida pelo Isaac em 12/09/2026):
// paleta laranja, preto e branco; tipografia limpa; textos em português sem erros.
const IDENTIDADE = {
  cores: ['laranja', 'preto', 'branco'],
  promptBase: 'Identidade visual WilPrintFlow: paleta laranja, preto e branco (sem roxo ou rosa), '
    + 'tipografia sans-serif limpa e legível, alto contraste, marca "WilPrintFlow" no rodapé, texto em português sem erros.',
};
const HASHTAGS = '#impressao3d #impressora3d #printfarm #3dprintingbrasil #maker3d';

const TEMPLATES = [
  {
    tema: 'custo por peça',
    legenda: `Quanto custa de verdade a peça que você vende?\n\nFilamento é só o começo. Energia, hora-máquina, desgaste do bico, falhas de impressão e o seu tempo entram na conta. Quem não calcula vende no chute e descobre no fim do mês que trabalhou de graça.\n\nO WilPrintFlow calcula o custo real de cada peça e mostra a margem antes de você fechar o orçamento.\n\nTeste grátis no link da bio.\n\n${HASHTAGS} #precificacao #empreendedorismo`,
  },
  {
    tema: 'fila de pedidos',
    legenda: `Pedido no WhatsApp, pedido no Direct, pedido no papelzinho…\n\nQuando a fila vive espalhada, alguém fica sem resposta e alguém recebe atrasado. E cliente que espera demais não volta.\n\nNo WilPrintFlow todos os pedidos entram numa fila só, com prazo, status e a impressora que vai rodar cada um.\n\nOrganize a produção. Teste grátis no link da bio.\n\n${HASHTAGS} #gestao #pedidos`,
  },
  {
    tema: 'retrabalho',
    legenda: `A impressão falhou faltando 2 horas pra entregar. Quem paga essa peça?\n\nSe a resposta é "eu", o retrabalho está saindo da sua margem: filamento perdido, hora-máquina perdida, prazo estourado.\n\nO WilPrintFlow registra cada tentativa e recalcula o custo real, pra você repassar o que precisa e ajustar o preço do próximo lote.\n\nTeste grátis no link da bio.\n\n${HASHTAGS} #falhadeimpressao`,
  },
  {
    tema: 'lote e atacado',
    legenda: `Lote de 200 chaveiros a R$ 4,00. Dá lucro ou dá trabalho?\n\nNo atacado, um centavo errado por unidade vira prejuízo no fim do lote. E a maioria orça olhando só o filamento.\n\nO WilPrintFlow calcula custo por peça e por lote, com hora-máquina e margem, em segundos.\n\nOrce com segurança. Teste grátis no link da bio.\n\n${HASHTAGS} #atacado #brindes`,
  },
  {
    tema: 'chega de planilha',
    legenda: `Sua print farm ainda roda na planilha?\n\nPlanilha não avisa que a impressora 3 está ociosa, não lembra o prazo do cliente e não calcula quanto sobrou de cada peça.\n\nO WilPrintFlow foi feito por quem imprime, pra quem imprime: pedidos, fila de produção e lucro por peça num só painel.\n\nChega de planilha. Teste grátis no link da bio.\n\n${HASHTAGS} #gestao`,
  },
];

function sugerirLegenda(indice = 0) {
  const n = TEMPLATES.length;
  const i = ((Number(indice) || 0) % n + n) % n;
  return { indice: i, total: n, ...TEMPLATES[i] };
}

// Resposta padrão para uma mensagem recebida no Direct (sem IA)
function respostaPadrao(textoRecebido, lead) {
  const t = String(textoRecebido || '').toLowerCase();
  const nome = lead && lead.nome ? lead.nome.split(' ')[0] : '';
  const oi = nome ? `Oi, ${nome}!` : 'Oi!';
  // Reescrito em 05/10/2026: o texto antigo inventava preço ("plano a partir do tamanho da operação") e
  // oferecia chamada, "acompanho o cadastro" e "te guio", que dependem do tempo do Isaac (ele não tem).
  // Agora só fatos do produto, o preço publicado, os links certos e a conta no Direct como próximo passo.
  const conta = 'me passa os números de uma peça que você já vende (peso em gramas, horas de impressão e quanto cobra) que eu faço a conta aqui e te devolvo o custo real, com purga, energia, desgaste e falhas.';
  if (/pre[çc]o|valor|quanto custa|plano|mensalidade/.test(t)) {
    return `${oi} É R$ 45 por mês, sem fidelidade, e antes disso você tem 14 dias grátis, acesso completo, sem cartão. Está tudo em https://wilprintflow.com.br: cadastrando uma impressora, o custo real de um pedido seu sai já no primeiro dia.`;
  }
  if (/link|site|onde|como (eu )?(testo|come[çc]o|cadastro)/.test(t)) {
    return `${oi} O cadastro é por aqui: https://wilprintflowapp.online/cadastro (14 dias grátis, acesso completo, sem cartão). O próprio sistema te guia para cadastrar a impressora e o primeiro pedido, e o custo real da peça sai na hora.`;
  }
  if (/planilha|excel|caderno|m[ée]todo|calcul|margem/.test(t)) {
    return `${oi} Boa, ter um método já te coloca à frente da maioria. Pra tirar a prova, ${conta}`;
  }
  if (/obrigad|valeu|show|legal|top/.test(t)) {
    return `${oi} Eu que agradeço! Se um dia quiser tirar a prova do seu preço, me manda o peso, as horas de impressão e quanto você cobra numa peça que eu faço a conta aqui.`;
  }
  return `${oi} Obrigado por responder! Pra te mostrar na prática, ${conta}`;
}

module.exports = { TEMPLATES, sugerirLegenda, respostaPadrao, LINK, IDENTIDADE };
