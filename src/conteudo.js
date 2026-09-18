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
  if (/pre[çc]o|valor|quanto custa|plano|mensalidade/.test(t)) {
    return `${oi} Tem plano a partir do tamanho da sua operação (quantidade de impressoras e pedidos). O melhor é começar pelo teste grátis em ${LINK}: você cadastra as máquinas, lança 2 ou 3 pedidos reais e vê o custo por peça na prática. Quer que eu te ajude a configurar numa chamada rápida de 15 minutos?`;
  }
  if (/link|site|onde|como (eu )?(testo|come[çc]o|cadastro)/.test(t)) {
    return `${oi} O teste grátis está em ${LINK}. Leva uns 10 minutos pra cadastrar as impressoras e o primeiro pedido. Se travar em algo, me chama aqui que eu te guio.`;
  }
  if (/planilha|excel|caderno|whatsapp/.test(t)) {
    return `${oi} É exatamente essa transição que o WilPrintFlow resolve: os pedidos saem do WhatsApp e da planilha e entram numa fila com prazo, custo e margem. Quantas impressoras você tem rodando hoje? Assim te digo o melhor jeito de começar.`;
  }
  if (/obrigad|valeu|show|legal|top/.test(t)) {
    return `${oi} Eu que agradeço. Se quiser, te libero o teste grátis em ${LINK} e acompanho o cadastro das primeiras peças. Quantas impressoras você tem hoje?`;
  }
  return `${oi} Obrigado por responder! Pra eu te orientar direito: quantas impressoras você tem rodando e como você controla os pedidos hoje (WhatsApp, planilha, caderno)? Com isso te mostro em 2 minutos como o WilPrintFlow encaixaria na sua operação. Teste grátis em ${LINK}.`;
}

module.exports = { TEMPLATES, sugerirLegenda, respostaPadrao, LINK, IDENTIDADE };
