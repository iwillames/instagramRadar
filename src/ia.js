'use strict';
// ============================================================
// IA (opcional) - classifica leads e escreve abordagens com a Claude API
// Requer ANTHROPIC_API_KEY no .env e o pacote @anthropic-ai/sdk instalado.
// Sem isso, o sistema segue funcionando só com as palavras-chave do ICP.
// ============================================================
const config = require('./config');
const calcMod = require('./calculadora');

let Anthropic = null;
try { Anthropic = require('@anthropic-ai/sdk'); } catch { Anthropic = null; }

let cliente = null;
// Texto cortado no meio de um emoji (slice em legenda/bio) deixa meio par substituto solto, o JSON fica
// inválido e a API responde 400 "no low surrogate in string" (18/09/2026, engajar @esimpressoes3d).
// Toda chamada passa por aqui: limpamos as strings do corpo inteiro antes de enviar.
function bemFormado(v) {
  if (typeof v === 'string') return v.toWellFormed ? v.toWellFormed().replace(/�/g, '') : v.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
  if (Array.isArray(v)) return v.map(bemFormado);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, bemFormado(x)]));
  return v;
}
function obterCliente() {
  if (!cliente) cliente = new Anthropic({ apiKey: config.ia.apiKey });
  return { messages: { create: (corpo, ...resto) => {
    const origem = origemDaChamada();
    return cliente.messages.create(bemFormado(semEffortSeHaiku(corpo)), ...resto).then((resp) => { registrarUso(origem, resp); return resp; });
  } } };
}

// Medição de gasto (03/10/2026): toda chamada grava modelo, tokens e custo estimado em ia_uso.
// Preço em US$ por milhão de tokens: [entrada, saída, leitura de cache, escrita de cache].
const PRECOS = { 'claude-sonnet-5-5': [2, 10, 0.2, 2.5], 'claude-haiku-4-5': [1, 5, 0.1, 1.25], 'claude-opus-5': [5, 25, 0.5, 6.25] };
const IGNORAR_NA_PILHA = /^(Object\.create|create|gerarJson|obterCliente|origemDaChamada|Promise|new Promise)$/;
function origemDaChamada() {
  for (const linha of String(new Error().stack || '').split('\n').slice(2)) {
    const m = linha.match(/at (?:async )?([\w$.]+) \(/);
    const nome = m ? m[1].replace(/^(Object|Module)\./, '') : '';
    if (nome && !IGNORAR_NA_PILHA.test(nome)) return nome;
  }
  return '?';
}
function registrarUso(origem, resp) {
  try {
    const u = resp.usage || {};
    const modelo = String(resp.model || '');
    const p = PRECOS[Object.keys(PRECOS).find((k) => modelo.startsWith(k))] || [0, 0, 0, 0];
    const custo = ((u.input_tokens || 0) * p[0] + (u.output_tokens || 0) * p[1] + (u.cache_read_input_tokens || 0) * p[2] + (u.cache_creation_input_tokens || 0) * p[3]) / 1e6;
    const { db, agora } = require('./db');
    db.prepare('INSERT INTO ia_uso(criado_em, origem, modelo, entrada, saida, cache_leitura, cache_escrita, custo_usd) VALUES(?,?,?,?,?,?,?,?)')
      .run(agora(), origem, modelo, u.input_tokens || 0, u.output_tokens || 0, u.cache_read_input_tokens || 0, u.cache_creation_input_tokens || 0, custo);
  } catch { /* medir nunca derruba a chamada */ }
}

// Resumo do gasto desde `desdeIso`, por origem e modelo (mais caro primeiro)
function resumoUso(desdeIso) {
  const { db } = require('./db');
  const linhas = db.prepare(`SELECT origem, modelo, COUNT(*) chamadas, SUM(entrada + cache_leitura + cache_escrita) entrada, SUM(saida) saida, SUM(custo_usd) custo
    FROM ia_uso WHERE criado_em >= ? GROUP BY origem, modelo ORDER BY custo DESC`).all(desdeIso);
  const total = linhas.reduce((t, l) => ({ chamadas: t.chamadas + l.chamadas, custo: t.custo + (l.custo || 0) }), { chamadas: 0, custo: 0 });
  return { desde: desdeIso, total, linhas };
}
// O Haiku 4.5 recusa output_config.effort (400); o resto do output_config (formato JSON) ele aceita.
function semEffortSeHaiku(corpo) {
  if (!/haiku/i.test(String(corpo.model || '')) || !corpo.output_config) return corpo;
  const { effort, ...resto } = corpo.output_config;
  const novo = { ...corpo, output_config: resto };
  if (!Object.keys(resto).length) delete novo.output_config;
  return novo;
}

function disponivel() {
  return Boolean(config.ia.ativa && config.ia.apiKey && Anthropic);
}
function motivoIndisponivel() {
  if (!config.ia.ativa) return 'IA desativada (IA_ATIVA=false).';
  if (!config.ia.apiKey) return 'ANTHROPIC_API_KEY não configurada no .env.';
  if (!Anthropic) return 'Pacote @anthropic-ai/sdk não instalado (rode: npm install).';
  return null;
}

const SISTEMA = `Você é analista de prospecção do WilPrintFlow, um SaaS brasileiro de gestão para quem imprime em 3D:
controle de pedidos, fila de impressão, custos e precificação por peça, print farm.
Cliente ideal (ICP): print farms, lojas de impressão 3D, makers que vendem sob encomenda ou em marketplaces
(Shopee, Elo7, Mercado Livre), pequenos empreendedores que recebem pedidos pelo WhatsApp/Direct.
Não são clientes: hobbistas que não vendem, canais de curso, revendedores de impressora, contas de software concorrente,
influenciadores grandes sem operação de venda.
Escreva sempre em português do Brasil. Seja direto e prático.`;

const ESQUEMA_LEAD = {
  type: 'object',
  properties: {
    classificacao: { type: 'string', enum: ['QUENTE', 'MORNO', 'FRIO', 'FORA'] },
    score: { type: 'integer', description: 'Inteiro de 0 a 100' },
    segmento: { type: 'string', description: 'Ex.: print farm, loja de action figures, maker sob encomenda, hobbista, curso, revenda' },
    motivo: { type: 'string', description: 'Uma ou duas frases justificando a classificação' },
    abordagem: { type: 'string', description: 'Mensagem curta de Direct (até 350 caracteres), pessoal, citando algo do perfil, sem parecer spam, terminando com uma pergunta' },
  },
  required: ['classificacao', 'score', 'segmento', 'motivo', 'abordagem'],
  additionalProperties: false,
};

function textoResposta(resp) {
  return (resp.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
}

async function classificarLead(lead) {
  if (!disponivel()) throw new Error(motivoIndisponivel());
  let posts = [];
  try { posts = typeof lead.posts_recentes === 'string' ? JSON.parse(lead.posts_recentes) : (lead.posts_recentes || []); } catch { posts = []; }
  const entrada = {
    username: lead.username,
    nome: lead.nome || null,
    biografia: lead.biografia || null,
    site: lead.site || null,
    seguidores: lead.seguidores ?? null,
    posts_publicados: lead.midias ?? null,
    conta_profissional: lead.eh_business === 1 ? 'sim' : lead.eh_business === 0 ? 'não' : 'desconhecido',
    origem: lead.origem,
    origem_detalhe: lead.origem_detalhe || null,
    legendas_recentes: posts.slice(0, 8).map((p) => String(p.caption || p.legenda || '').slice(0, 300)).filter(Boolean),
    score_por_palavras_chave: lead.score,
  };
  const resp = await obterCliente().messages.create({
    model: config.ia.modeloLeve,
    max_tokens: 2048,
    system: SISTEMA,
    output_config: { effort: config.ia.effort, format: { type: 'json_schema', schema: ESQUEMA_LEAD } },
    messages: [{
      role: 'user',
      content: 'Avalie este perfil do Instagram como potencial cliente do WilPrintFlow e responda no formato pedido.\n\n'
        + JSON.stringify(entrada, null, 2),
    }],
  });
  if (resp.stop_reason === 'refusal') throw new Error('A IA recusou avaliar este perfil.');
  const json = JSON.parse(textoResposta(resp));
  return { ...json, modelo: resp.model, uso: resp.usage };
}

// Fatos do produto que a IA pode afirmar (nada além disto)
const FATOS_PRODUTO = `O WilPrintFlow é um sistema online de gestão e precificação para quem imprime em 3D. O que ele faz:
- cadastro de impressoras com custo por hora (desgaste: valor ÷ vida útil em horas + manutenção) e energia (potência × tarifa × horas);
- cadastro de filamentos/resinas; cada pedido vira orçamento com custo real por peça e por lote (material, energia, hora-máquina, refugo) e margem;
- fila de produção por impressora com prazo e status; pedidos organizados (sem WhatsApp/planilha/post-it);
- teste grátis de 14 dias, com acesso completo e SEM cartão (o cartão só é pedido se a pessoa decidir assinar). Ainda NÃO entra automático: tempo de modelagem/preparo do arquivo. Não prometa prazo de suporte nem integrações.

PREÇO (liberado pelo Isaac em 18/09/2026; é o que está publicado em wilprintflow.com.br):
- Plano Básico: R$ 45 por mês, sem fidelidade, cancela quando quiser. Frase da casa: "menos que um rolo de filamento". Antes disso, 14 dias grátis com acesso completo e sem cartão.
- Cite o preço SÓ quando o lead perguntar quanto custa ou já estiver decidindo. Nunca na primeira DM e nunca como abertura de conversa.
- Este é o ÚNICO preço que existe. Não invente desconto, plano anual, preço por impressora ou por usuário, cupom nem condição especial: pedido de negociação é com o Isaac.
- O plano com agente de IA está em desenvolvimento e NÃO tem preço nem data; se perguntarem, diga que está em planejamento.

CONTA NO DIRECT (primeiro passo desde 05/10/2026): de 21 leads que receberam o link da calculadora, nenhum virou teste. Quando o lead contar como calcula o preço hoje ou disser que já tem método/planilha/margem, NÃO mande link: peça os números de UMA peça que ele já vende — peso em gramas, horas de impressão e quanto ele cobra — e diga que você faz a conta aqui e devolve o custo real. Pedido curto, uma frase, sem tom de formulário; esse pedido é a ÚNICA pergunta da mensagem (não junte outra pergunta, nem "me corrige se eu errei"). Quando ele mandar os números, o sistema faz a conta (você só escreve em volta) e o próximo passo é o teste grátis.

LINKS (regra do Isaac, 18/09/2026) — use exatamente estes, nunca outro:
- CALCULADORA → https://wilprintflowapp.online/calculadora (calculadora pública de custo real: a pessoa põe peso, horas de impressão e tarifa de energia e vê "custo só do filamento" contra "custo real", com purga, energia, hora-máquina e falhas; leva 30 segundos, NÃO pede cadastro nem e-mail). Use quando o lead preferir fazer a conta sozinho, quiser calcular várias peças ou já tiver recebido as contas daqui no Direct. O padrão para quem diz que já tem método é a CONTA NO DIRECT acima, sem link.
- Depois que o lead recebeu a conta de uma peça dele → https://wilprintflowapp.online/cadastro ("no sistema essa conta sai sozinha em cada pedido"), com os 14 dias grátis.
- Lead perguntou o PREÇO ou quer ver o produto por inteiro (telas, planos) → responda o preço na própria mensagem, conforme a seção PREÇO, e mande https://wilprintflow.com.br (o site explica o produto e tem o botão do teste).
- Lead disse que QUER TESTAR / pediu o acesso ou o cadastro → https://wilprintflowapp.online/cadastro (cadastro direto; desde 18/09/2026 a prévia do link mostra a arte do WilPrintFlow, não mais a do Lovable).
- Um link por mensagem. Sempre junto da frase "14 dias grátis, acesso completo, sem cartão" (pode variar a forma, não o conteúdo).
- NUNCA envie listawillprintflow.com.br: é a lista de espera de uma segunda fase (agentes que trabalham dentro do sistema), ainda não lançada, e não é o produto que vendemos hoje. Se o lead perguntar por agentes/IA dentro do sistema, diga que está em planejamento, sem prometer data.
- Primeira DM (abordagem) continua SEM link.`;

const REGRAS_DM = `Regras da primeira mensagem (abordagem):
- voz da marca ("somos o WilPrintFlow"), assinada "— Isaac" no fim;
- 350 a 550 caracteres; cite algo ESPECÍFICO e verdadeiro do perfil/post informado (nunca invente detalhes);
- uma dor concreta ligada ao que a pessoa faz (custo real, hora-máquina, refugo, pedidos/fila), em tom de quem entende a rotina, sem bajulação;
- se um vídeo for informado no contexto, cite-o pelo tema em uma frase ("publicamos um vídeo curto sobre isso…"), SEM link;
- nenhum link, nenhum preço, nenhuma promessa fora dos fatos do produto; termine com UMA pergunta aberta sobre como a pessoa faz hoje;
- português do Brasil natural, sem emojis em excesso (no máximo um).`;

// Teste A/B de abertura (aprovado pelo Isaac em 18/09/2026; taxa de resposta estava em 4,4%).
// A = controle (regras acima: observação → dor → quem somos → pergunta no fim).
// B = "pergunta primeiro": a pergunta fácil de responder vem logo no começo e a mensagem é mais curta.
const REGRAS_DM_B = `Regras da primeira mensagem (abordagem, VARIANTE B "pergunta primeiro"):
- voz da marca, assinada "— Isaac" no fim; 300 a 480 caracteres (mais curta que o normal);
- 1ª frase: uma observação ESPECÍFICA e verdadeira do post/perfil informado, em poucas palavras (nunca invente detalhes);
- 2ª frase: UMA pergunta concreta e fácil de responder sobre a operação da pessoa, ligada ao que ela mostrou (quanto tempo levou a peça, quantas saem por semana, como chegou no preço, como controla os pedidos);
- depois, em uma ou duas frases, por que você pergunta: "somos o WilPrintFlow" e a dor concreta que vemos em quem imprime pra vender (custo real, hora-máquina, refugo, fila de pedidos), sem bajulação e sem discurso de venda;
- NÃO feche com uma segunda pergunta; a única pergunta é a do começo;
- se um vídeo for informado no contexto, pode citá-lo pelo tema em meia frase, SEM link;
- nenhum link, nenhum preço, nenhuma promessa fora dos fatos do produto; português do Brasil natural, no máximo um emoji.`;
// C = "rotina dos pedidos" (10/11/2026, ainda só em dry-run: o agente não escolhe esta variante).
// Motivo medido em 30 dias: 124 leads responderam "já tenho meu método" e, de 20 contas feitas no Direct,
// 19 mostraram lucro (margem mediana 59%). A tese "você cobra abaixo do custo" não se sustenta com esse público;
// a C troca a dor de preço pela de tempo e organização (orçamento, pedidos, fila por impressora).
const REGRAS_DM_C = `Regras da primeira mensagem (abordagem, VARIANTE C "rotina dos pedidos"):
- voz da marca, assinada "— Isaac" no fim; 300 a 480 caracteres;
- 1ª frase: uma observação ESPECÍFICA e verdadeira do post/perfil informado, em poucas palavras (nunca invente detalhes);
- 2ª frase: UMA pergunta concreta e fácil de responder sobre a ROTINA dos pedidos da pessoa, ligada ao que ela mostrou (quantas encomendas toca ao mesmo tempo, onde anota os pedidos em andamento, quanto tempo leva para montar um orçamento quando o cliente pede, como sabe o que está em cada impressora);
- depois, em uma ou duas frases, por que você pergunta: "somos o WilPrintFlow" e a dor de organização que vemos em quem imprime pra vender (orçamento que toma tempo, pedido espalhado em conversa e caderno, prazo que aperta, fila por impressora), sem bajulação e sem discurso de venda;
- PROIBIDO nesta variante: perguntar como a pessoa chegou no preço ou quanto cobra; sugerir que ela cobra errado, abaixo do custo ou que esquece algum custo; falar em custo real, hora-máquina, refugo ou purga; citar vídeo, mesmo que um vídeo venha no contexto;
- NÃO feche com uma segunda pergunta; a única pergunta é a do começo;
- nenhum link, nenhum preço, nenhuma promessa fora dos fatos do produto; português do Brasil natural, no máximo um emoji.`;
const regrasDm = (variante) => (variante === 'C' ? REGRAS_DM_C : variante === 'B' ? REGRAS_DM_B : REGRAS_DM);

// Regras resumidas das skills cold-email e social (marketingskills, instaladas em 11/10/2026 a pedido do Isaac).
// Só o que vale para Direct e Reels, em poucas linhas: a skill inteira (~25 mil tokens) multiplicaria o custo de cada chamada.
const ESCRITA_HUMANA = `Escrita que não parece robô (vale para todo texto que sai para o público):
- fale do mundo da pessoa ("você", "sua peça", "seus pedidos") mais do que de nós; nunca abra com quem somos nem com "espero que esteja bem", "vi seu perfil e…", "me chamo…";
- o detalhe pessoal tem de levar à dor: se der para tirar a observação do começo e a mensagem continuar fazendo sentido, a observação está solta;
- cada frase precisa merecer o lugar; na dúvida, corte;
- PROIBIDO (marcas de texto de IA): contraste revelado ("não é X, é Y", "não porque X, mas porque Y"); lista de negações ("sem X, sem Y, sem Z"; uma ausência simples como "sem cartão" pode); pergunta que você mesmo responde ("O resultado? …") e revelação com dois-pontos ("O melhor: …"); frase que termina e emenda vírgula repetindo a mesma ideia; jargão e clichê ("alavancar", "solução completa", "revolucionar", "levar ao próximo nível", "diga adeus a", "a verdade é que", "vou ser sincero");
- travessão (—) só na assinatura "— Isaac"; no corpo use ponto ou vírgula;
- pedido de baixo atrito: uma pergunta que se responde em uma linha; nunca peça chamada ou reunião.`;

// Regras da skill social para Reels e TikTok (roteiro e legenda).
const REGRAS_SOCIAL = `Regras de vídeo curto e legenda:
- regra dos 3 segundos: o primeiro quadro já mostra a dor (gancho visual) e o texto na tela aparece no primeiro segundo; nada de introdução nem logo abrindo o vídeo;
- estrutura problema → solução: a dor no começo, o alívio no fim; muita gente assiste sem som, então a piada precisa funcionar só com a imagem e o texto na tela;
- legenda: primeira linha é o gancho com a frase que o público usa; parágrafos normais (nada de uma frase curta por linha o post inteiro); no máximo uma lista por legenda; emoji nunca como marcador de cada linha;
- sem isca de engajamento vazia ("Concorda?", "Leia de novo"); se pedir comentário, que seja uma pergunta real e concreta sobre a rotina do maker;
- link nunca no corpo da legenda do Instagram (derruba o alcance): o CTA é "link da bio".`;

// Regras resumidas das skills pricing e onboarding (marketingskills, instaladas em 16/10/2026 a pedido do Isaac).
// Preço: o valor se mede no que o lead perde (a conta da peça dele, a alternativa que ele usa hoje), nunca em desconto.
const REGRAS_PRECO = `Quando o lead perguntar o preço, disser que achou caro ou comparar com a planilha/caderno dele:
- se PERGUNTOU quanto custa: o preço vai na primeira frase (R$ 45 por mês, sem fidelidade, 14 dias grátis sem cartão), sem pedir desculpa por ele; o link depois do preço é o do cadastro se ele já recebeu aqui a conta de uma peça, e o do site se ainda não;
- se disse que ACHOU CARO: não repita o preço (ele já sabe); vá direto ao valor;
- valor é o que ELE perde, nunca o nosso custo nem concorrente: se ele já recebeu aqui a conta de uma peça, lembre a diferença daquela conta copiando os valores exatamente como estão na conversa (não multiplique, não projete por mês, não crie valor novo); sem conta feita, cite o que a planilha costuma deixar de fora (energia, desgaste da máquina, falha, purga), sem citar outro valor em reais além dos R$ 45;
- uma frase de valor basta; desconto, plano anual ou condição especial não existem (pedido de negociação é com o Isaac);
- quem diz que a planilha/método funciona e ainda não recebeu conta aqui: respeite o método e siga a CONTA NO DIRECT (peça os números de UMA peça para comparar com a planilha dele), sem link.`;

// Ativação de quem já tem conta (skill onboarding): o caminho mínimo até o valor, um passo por mensagem.
const REGRAS_ATIVACAO = `Lead que já tem conta ou está testando (disse que fez o cadastro, entrou no sistema ou está testando):
- o objetivo é ele ver dentro do sistema o custo real de UMA peça que ele já vende; o caminho mínimo é cadastrar a impressora (valor pago, vida útil, potência), depois o filamento, depois o primeiro orçamento com essa peça;
- diga só o PRÓXIMO passo desse caminho, de forma concreta, e pergunte em que ponto ele parou ou o que travou;
- se ele contar uma dúvida ou problema de uso, responda a ela primeiro; erro do sistema ou dúvida fora dos fatos do produto: diga que vai confirmar e volta;
- quem já tem conta não recebe o link do cadastro; não ofereça chamada nem configurar por ele (o próprio sistema guia o cadastro).`;

async function mensagemAbordagem(lead, contexto = '', variante = 'A') {
  if (!disponivel()) throw new Error(motivoIndisponivel());
  const resp = await obterCliente().messages.create({
    model: config.ia.modelo,
    max_tokens: 1024,
    system: `${SISTEMA}\n\n${FATOS_PRODUTO}\n\n${regrasDm(variante)}\n\n${ESCRITA_HUMANA}`,
    output_config: { effort: config.ia.effort },
    messages: [{
      role: 'user',
      content: `Escreva UMA mensagem de Direct para @${lead.username} (${lead.nome || 'sem nome'}).\n`
        + `Bio: ${lead.biografia || '-'}\nSeguidores: ${lead.seguidores ?? '-'}\nSegmento: ${lead.ia_segmento || '-'}\nStatus atual no funil: ${lead.status}\n`
        + (contexto ? `Contexto extra: ${contexto}\n` : '')
        + 'Responda apenas com a mensagem, sem título nem comentários.',
    }],
  });
  if (resp.stop_reason === 'refusal') throw new Error('A IA recusou escrever a mensagem.');
  return textoResposta(resp).trim();
}

// Supervisor: avalia um texto (abordagem ou réplica) com contexto separado de quem escreveu.
// Devolve { aprovado, motivo, problemas[], sugestao } — o chamador decide reescrever ou descartar.
const ESQUEMA_SUPERVISAO = {
  type: 'object',
  properties: {
    aprovado: { type: 'boolean' },
    lead_e_cliente: { type: 'boolean', description: 'O perfil descrito é mesmo alguém que imprime em 3D e vende (não fornecedor, curso, influenciador, hobby, outro ramo)?' },
    problemas: { type: 'array', items: { type: 'string' }, description: 'Lista objetiva do que está errado (vazia se aprovado)' },
    motivo: { type: 'string', description: 'Uma frase resumindo a decisão' },
    sugestao: { type: 'string', description: 'Se reprovado, instrução curta para o redator corrigir (não reescreva a mensagem)' },
  },
  required: ['aprovado', 'lead_e_cliente', 'problemas', 'motivo', 'sugestao'],
  additionalProperties: false,
};
async function supervisionar({ tipo, texto, lead, contexto = '', historico = [], variante = 'A', calculo = null }) {
  if (!disponivel()) throw new Error(motivoIndisponivel());
  const criterios = tipo === 'resposta'
    ? `Critérios para RÉPLICA no Direct: responde diretamente ao que o lead perguntou/disse — se a última mensagem do lead tem uma PERGUNTA, a resposta a ela precisa estar na primeira ou segunda frase (REPROVE réplica que devolve outra pergunta sem responder); se o lead contou como calcula o preço ou disse que já tem método, o próximo passo CERTO é pedir os números de UMA peça dele (peso, horas e quanto cobra) para fazer a conta ali no Direct, SEM link — APROVE isso, e REPROVE réplica que manda link da calculadora para esse lead em vez de pedir os números; se o lead mandou peso e horas de uma peça, a réplica traz a conta que o SISTEMA fez em código com a fórmula da calculadora (o que ele não informou, como tarifa ou preço do filamento, entra com valor padrão estimado): esses valores em R$ são conferidos em código antes do envio, então NÃO reprove por citar o custo real, o preço que ele cobra, o lucro/prejuízo ou por faltar parâmetro — avalie só tom, clareza e próximo passo (/cadastro com os 14 dias); valores em R$ que já estão numa mensagem NOSSA anterior com a conta da peça podem ser repetidos exatamente, mas REPROVE valor novo (multiplicação, projeção por mês, estimativa); se ele perguntou como funciona, pediu detalhe/preço ou mostrou interesse, a réplica precisa dar um próximo passo com UM dos três links permitidos: https://wilprintflowapp.online/cadastro (quem recebeu a conta de uma peça ou diz que quer testar), https://wilprintflow.com.br (quem pergunta preço ou quer ver o produto) ou https://wilprintflowapp.online/calculadora (quem prefere calcular sozinho); com site ou cadastro, citar os 14 dias sem cartão; quem disse que JÁ TEM CONTA ou está testando não recebe link de cadastro: o próximo passo é o próximo cadastro dentro do sistema (impressora → filamento → primeiro orçamento), e isso basta como próximo passo; REPROVE qualquer outro link, em especial listawillprintflow.com.br, e REPROVE réplica que descreve o sistema inteiro em vez de propor o passo pequeno; afirma só o que está nos fatos do produto (R$ 45 por mês e 14 dias grátis sem cartão SÃO fatos permitidos; REPROVE qualquer outro preço, desconto ou condição, e REPROVE preço citado sem o lead ter perguntado ou demonstrado interesse em contratar); sem inventar prazo, integração ou recurso; curta (até 450 caracteres); humana, sem parecer robô; termina com pergunta ou próximo passo claro (números de uma peça / teste grátis / próximo cadastro no sistema; nunca ofereça chamada ou atendimento do Isaac por iniciativa própria); português natural; REPROVE sempre texto que fala SOBRE a conversa (análise, plano, "não há o que enviar", instrução) em vez de ser a própria mensagem para o lead; se NÓS já pedimos os números de uma peça antes nesta conversa (está no histórico) e ele não mandou completo, o próximo passo CERTO é o link de /cadastro ou da calculadora: APROVE, e REPROVE pedir os números (ou "faltou o peso") de novo; quando o lead recusou com educação ou disse que já tem método e não quer, REPROVE insistência (pedir números de novo, empurrar teste): o certo é um agradecimento curto ou nada.\n\n${REGRAS_PRECO}\n\n${REGRAS_ATIVACAO}`
    : tipo === 'trial'
    ? `Critérios para ACOMPANHAMENTO DE TESTE (a pessoa está no teste grátis e AUTORIZOU o contato pelo Direct): (1) REPROVE qualquer cobrança, pressão, urgência falsa, desconto ou tom de vendedor insistente; REPROVE vigilância, que é citar o que a pessoa fez ou deixou de fazer DENTRO do sistema ("vi que você não cadastrou…", "você fez 3 orçamentos"); dizer que ela está no teste e em que fase (começo, metade, reta final) é permitido; uma dica curta do próximo passo, dita como sugestão, também é permitida e não é "tom de instrutor"; (2) só fatos do produto e do contexto do teste informado; nenhum link; (3) a pergunta ligada ao toque informado no contexto: T1 = como está / se travou (com o próximo passo em uma frase se ainda não chegou ao primeiro orçamento), uma pergunta; T2 = como está sendo e o que queria fazer no sistema e ainda não dá, pode ser uma pergunta em duas partes; T3 = o que achou do valor de R$ 45 por mês e se quer continuar; T4 = depois do fim do teste, o que faltou, sem pressão; (4) curta (até 400 caracteres); no T1 assinada "— Isaac" e com quem fala ("Isaac, do WilPrintFlow") no começo, salvo se já houver conversa anterior; (5) humana, sem marcas de IA; REPROVE texto que fala sobre a conversa em vez de ser a mensagem. Funcional vale mais que perfeito: não reprove por estilo uma mensagem que já cumpre 1 a 4.\n\n${REGRAS_TRIAL}`
    : `Critérios para ABORDAGEM (primeira DM): ${regrasDm(variante)}\nAlém disso: o lead precisa ser cliente potencial (imprime em 3D E vende); o gancho precisa corresponder a algo real do perfil/post informado; não pode repetir o mesmo texto genérico ("dá pra ver que vocês vendem de verdade") sem detalhe concreto; sem link; assinatura presente.`;
  // 16/10/2026: o Haiku reprovava a conta da peça "por faltar tarifa" mesmo com o critério acima, e a réplica
  // ia para a fila do Isaac. Agora ele recebe a conta feita em código, com os valores já conferidos.
  const blocoCalculo = calculo && calculo.parcial
    ? `\nCONTA PARCIAL FEITA PELO SISTEMA (o lead deu só as horas): máquina + energia + falhas dessas ${calculo.entradas.horas} h = ${calcMod.brl(calculo.real)} (máquina ${calcMod.brl(calculo.maquina)}, energia ${calcMod.brl(calculo.energia)}, falhas ${calcMod.brl(calculo.falha)}), conferidos em código; NÃO reprove por eles nem por faltar o peso.\n`
    : calculo
    ? `\nCONTA FEITA PELO SISTEMA (em código, com a fórmula da calculadora; os valores em R$ do texto já foram conferidos contra ela; NÃO reprove por eles nem por faltar tarifa, preço do filamento ou outro parâmetro, que entram com valor padrão):\n${calcMod.blocoParaIA(calculo)}\n`
    : '';
  // 16/10/2026: na varredura das respostas perdidas o redator é mandado pedir desculpa pela demora e o supervisor
  // reprovava justamente isso; 7 de 9 conversas caíram no template e ficaram paradas o dia inteiro na fila do Isaac.
  const blocoAtraso = tipo === 'resposta' && lead && lead.__atrasada
    ? '\nATRASO: a mensagem do lead ficou dias sem resposta nossa. Um pedido de desculpa curto pela demora no começo é OBRIGATÓRIO aqui: NÃO reprove por ele (reprove só se for longo ou explicar o motivo).\n'
    : '';
  const resp = await obterCliente().messages.create({
    model: config.ia.modeloLeve,
    max_tokens: 1024,
    system: `Você é o SUPERVISOR de qualidade das mensagens de prospecção do WilPrintFlow. Você não escreveu o texto; avalie com rigor e sem simpatia pelo redator. Aprove só o que passaria por uma mensagem escrita por um vendedor humano atencioso. Reprove texto com as marcas de IA listadas abaixo (contraste revelado, pergunta autorrespondida, lista de negações, jargão, travessão fora da assinatura).\n\n${FATOS_PRODUTO}\n\n${ESCRITA_HUMANA}`,
    output_config: { effort: config.ia.effort, format: { type: 'json_schema', schema: ESQUEMA_SUPERVISAO } },
    messages: [{
      role: 'user',
      content: `${criterios}\n\nPERFIL DO LEAD:\n${JSON.stringify({ username: lead.username, nome: lead.nome, bio: lead.biografia, seguidores: lead.seguidores, conta_profissional: lead.eh_business === 1, origem: lead.origem, post_ou_contexto: contexto }, null, 1)}\n`
        + (historico.length ? `\nCONVERSA ATÉ AQUI:\n${historico.map((m) => `${m.lado === 'nos' ? 'NÓS' : 'LEAD'}: ${m.texto}`).join('\n')}\n` : '')
        + blocoCalculo
        + blocoAtraso
        + (tipo === 'resposta' && lead && lead.__variante === 'C' && !calculo
          ? `\nCRITÉRIO QUE VENCE OS DEMAIS NESTA CONVERSA: ${REGRAS_REPLICA_C}\nAPROVE a réplica que segue isso (inclusive o link de /cadastro logo depois de o lead contar como organiza os pedidos, sem pedir números) e REPROVE a que pede os números de uma peça ou fala de preço errado sem o lead ter puxado o assunto.\n`
          : '')
        + `\nTEXTO A AVALIAR:\n"""${texto}"""`,
    }],
  });
  if (resp.stop_reason === 'refusal') throw new Error('A IA recusou supervisionar.');
  return JSON.parse(textoResposta(resp));
}

// Sugere a próxima resposta numa conversa do Direct, como vendedor consultivo
// O lead quer falar com uma pessoa? (ordem do Isaac, 18/09/2026: o agente responde sozinho e só o aciona quando o lead realmente quer falar com ele)
// Desde 02/10/2026 é por palavra-chave, sem IA: era uma chamada a mais em toda réplica. Só olha o que o
// lead escreveu depois da nossa última mensagem. Curiosidade ("como funciona?", "quanto custa?") não aciona.
const SINAIS_ESCALADA = [
  { re: /\b(lig(a|ar|ue|ação|acao)|telefone|celular|whats|zap|reuni[aã]o|chamada|videochamada|meet|call)\b/i, motivo: 'pediu ligação, telefone, WhatsApp ou reunião', urgencia: 'alta' },
  { re: /\b(falar|conversar) com (algu[eé]m|uma pessoa|o dono|o respons[aá]vel|o isaac|voc[eê]s? pessoalmente)|\b(humano|atendente)\b/i, motivo: 'quer falar com uma pessoa', urgencia: 'alta' },
  { re: /\b(quero (assinar|contratar|fechar|comprar)|vou (assinar|contratar|fechar)|como (fa[cç]o pra|eu) (assino|assinar|pago|pagar|contrato|contratar)|forma de pagamento|boleto|pix|nota fiscal|cnpj)\b/i, motivo: 'quer contratar ou pagar', urgencia: 'alta' },
  { re: /\b(desconto|negoci|parcel|plano anual|mais barato|condi[cç][aã]o especial|cupom)/i, motivo: 'quer negociar preço ou condição', urgencia: 'normal' },
  { re: /\b(reclam|golpe|spam|cancel|reembolso|devolu|procon|absurdo|n[aã]o funciona|deu erro|bug)/i, motivo: 'reclamação ou problema', urgencia: 'alta' },
];
async function detectarEscalada({ lead, historico = [] }) {
  const ultimaNossa = historico.map((m) => m.lado).lastIndexOf('nos');
  const doLead = historico.slice(ultimaNossa + 1).filter((m) => m.lado !== 'nos').map((m) => String(m.texto || '')).join('\n');
  const achado = doLead && SINAIS_ESCALADA.find((s) => s.re.test(doLead));
  if (!achado) return { escalar: false, motivo: 'nenhum sinal de que quer falar com uma pessoa', resumo: '', urgencia: 'normal' };
  return { escalar: true, motivo: achado.motivo, resumo: `@${lead.username} escreveu: "${doLead.slice(0, 220)}"`, urgencia: achado.urgencia };
}

const ESQUEMA_PECA = {
  type: 'object',
  properties: {
    peso_g: { type: 'string' }, horas: { type: 'string' }, preco_kg: { type: 'string' },
    watts: { type: 'string' }, tarifa_kwh: { type: 'string' }, custo_hora_maquina: { type: 'string' },
    purga_pct: { type: 'string' }, falha_pct: { type: 'string' }, margem_pct: { type: 'string' }, preco_cobrado: { type: 'string' },
  },
  required: ['peso_g', 'horas', 'preco_kg', 'watts', 'tarifa_kwh', 'custo_hora_maquina', 'purga_pct', 'falha_pct', 'margem_pct', 'preco_cobrado'],
  additionalProperties: false,
};

// Lê da conversa os dados da peça que o LEAD informou. Só extrai: não calcula, não chuta.
// Campo que o lead não disse volta como string vazia, e o padrão da calculadora entra no lugar.
async function extrairDadosPeca(mensagens) {
  if (!disponivel()) return {};
  const conversa = (mensagens || []).slice(-8).map((m) => `${m.minha ? 'NÓS' : 'LEAD'}: ${m.texto}`).join('\n');
  const bruto = await gerarJson({
    system: `${SISTEMA}\n\nVocê só EXTRAI números que o lead escreveu sobre UMA peça de impressão 3D. Nunca calcule preço, nunca estime o que ele não disse. O que o lead não disse volta como string vazia.\nTEMPO: sempre em horas decimais, convertendo o que ele escreveu — "45 minutos" vira "0.75", "1h30" vira "1.5", "2 horas e meia" vira "2.5", "um dia" vira "24". Esta é a única conversão permitida.\nPESO: sempre em gramas — "0,5 kg" da peça vira "500". Cuidado: "meio quilo de filamento" é o rolo, não a peça; na dúvida, deixe vazio.`,
    prompt: `CONVERSA:\n${conversa}\n\nExtraia, apenas se o LEAD tiver dito: peso da peça em gramas (peso_g), tempo de impressão em horas (horas), preço do filamento por quilo (preco_kg), potência da impressora em watts (watts), tarifa de energia por kWh (tarifa_kwh), custo por hora de máquina (custo_hora_maquina), purga em % (purga_pct), taxa de falha em % (falha_pct), margem de lucro em % (margem_pct) e o preço que ele COBRA do cliente por essa peça, em reais (preco_cobrado; não confunda com o preço do filamento). Responda no formato pedido.`,
    schema: ESQUEMA_PECA, maxTokens: 1024,
  });
  const limpo = {};
  for (const [k, v] of Object.entries(bruto || {})) { const n = calcMod.numero(v); if (n !== null && n > 0) limpo[k] = n; }
  return limpo;
}

// Mensagem de segurança, escrita por código: usada quando a IA insiste em números que não são os nossos.
function mensagemCalculoSegura(r, nome) {
  const ola = nome ? `${String(nome).split(' ')[0]}, ` : '';
  const fim = 'No sistema essa conta sai sozinha em cada pedido: 14 dias grátis, acesso completo, sem cartão: https://wilprintflowapp.online/cadastro';
  if (r.cobrado) {
    const saldo = r.lucro >= 0 ? `sobra ${calcMod.brl(r.lucro)} de lucro real por peça` : `fica um prejuízo de ${calcMod.brl(Math.abs(r.lucro))} por peça`;
    return `${ola}fiz a conta aqui com os seus números: o custo real da peça é ${calcMod.brl(r.real)}, contando filamento, purga, energia, desgaste da máquina e as falhas. Cobrando ${calcMod.brl(r.cobrado)}, ${saldo}. ${fim}`;
  }
  return `${ola}fiz a conta aqui com os seus números: só o filamento dá ${calcMod.brl(r.filamento)}, mas o custo real da peça é ${calcMod.brl(r.real)} — ${r.diff_pct}% a mais, contando purga, energia, desgaste da máquina e as falhas. Com ${r.entradas.margem_pct}% de margem, o preço de venda fica ${calcMod.brl(r.venda)}. ${fim}`;
}

// Conversa com quem está no TESTE GRÁTIS e autorizou o Direct (16/10/2026, pedido do Isaac): ouvir a experiência
// e seguir até a venda sem forçar e sem espantar.
const REGRAS_TRIAL = `Conversa com quem está no TESTE GRÁTIS do WilPrintFlow e autorizou o contato pelo Direct no cadastro:
- objetivo: saber como está a experiência e, sem forçar, chegar à assinatura; a pessoa não pode se sentir cobrada nem vigiada (não diga que "viu" o que ela fez dentro do sistema; fale do passo, não do monitoramento);
- uma pergunta por mensagem, curta, no tom de quem quer ouvir; agradeça o que ela contar;
- ao longo da conversa, nunca tudo de uma vez: como está sendo usar o sistema; o que achou das funções que já usou; o que achou do valor (R$ 45 por mês, sem fidelidade); se tem algo que ela queria muito usar e o sistema ainda não tem; o que melhoraria a experiência;
- se ela travou num passo, ajude primeiro com o próximo passo (impressora → filamento → primeiro orçamento) e só depois pergunte opinião;
- crítica ou pedido de função: agradeça e diga que vai direto para o Isaac (é verdade: fica registrado e ele recebe); não prometa que vai existir nem prazo;
- perto do fim do teste, se ela gostou: para continuar é R$ 45 por mês, sem fidelidade; pergunte se quer seguir; quem quiser assinar é passado ao Isaac; nunca pressão, urgência falsa ou desconto;
- se os DADOS DO TESTE trouxerem e-mails já recebidos, não repita o que o e-mail disse (a pessoa já leu a dica ou a pergunta): no Direct, siga por outro ângulo, mais de conversa ("deu certo?", "travou em algo?");
- sem link (ela já tem conta); português natural, no máximo um emoji.`;

// Texto que fala SOBRE a conversa em vez de falar COM o lead (análise, plano, "nenhuma mensagem para enviar").
// 16/10/2026: um desses passou no supervisor; nunca pode sair como DM.
function pareceMeta(t) {
  const s = String(t || '').trim();
  if (!s) return false;
  return /^(nenhuma (mensagem|resposta)|n[aã]o (h[aá]|tem) (nada|o que)( a)? (responder|enviar|dizer)|sem (necessidade de )?(resposta|r[eé]plica)|n[aã]o (vou|precisa|devo|é preciso) (responder|enviar|mandar))/i.test(s)
    || /(se (ela|ele) voltar|a pergunta [ée] s[oó] esta|qualquer resposta a mais seria|mensagem para enviar agora|\[instru[cç][aã]o interna)/i.test(s);
}

// Conta de peça que NÓS já mandamos (a instrução interna da 2ª rodada do supervisor não conta)
const ehContaNossa = (m) => Boolean(m.minha) && /custo real/i.test(m.texto || '') && /R\$/.test(m.texto || '') && !String(m.texto || '').startsWith('[instrução interna');
// Só o que veio depois da última conta mandada pode trazer uma peça NOVA. 16/10/2026: com peso e horas na conversa,
// toda réplica seguinte refazia a mesma conta, até para "quanto custa?", e ignorava a pergunta.
function mensagensParaConta(mensagens) {
  const lista = mensagens || [];
  let ultima = -1;
  lista.forEach((m, i) => { if (ehContaNossa(m)) ultima = i; });
  return lista.slice(ultima + 1);
}

// `saida` (opcional) recebe a conta feita, para o supervisor saber que os valores em R$ são do sistema.
// Réplica de quem recebeu a abertura C (10/11/2026): a conversa segue na rotina dos pedidos, sem pedir os números da peça.
const REGRAS_REPLICA_C = "ROTINA DOS PEDIDOS (este lead recebeu a abertura que pergunta como ele organiza os pedidos; a conversa é sobre tempo e organização, não sobre preço): NÃO peça os números de uma peça, NÃO sugira que ele cobra errado e NÃO puxe para custo real, hora-máquina ou refugo, a não ser que ELE traga o assunto de preço (aí valem as regras normais). Se ele contou como organiza os pedidos (caderno, conversa, planilha, de cabeça) ou reclamou de tempo, prazo ou bagunça: reconheça em meia frase o que ele disse, diga em UMA frase o que o sistema faz para isso, só com os fatos do produto (cada pedido vira orçamento e entra na fila da impressora, com prazo e status), e dê o próximo passo https://wilprintflowapp.online/cadastro com \"14 dias grátis, acesso completo, sem cartão\". Depois do link não faça outra pergunta. Se ele disse que já se organiza bem, que são poucos pedidos ou que não precisa: responda exatamente SEM_RESPOSTA (ou um agradecimento de uma linha se ele perguntou algo). Se ele perguntou QUANTO CUSTA: a mensagem é só o preço na primeira frase (R$ 45 por mês, sem fidelidade, 14 dias grátis, acesso completo, sem cartão) e o link https://wilprintflow.com.br; não acrescente a explicação da fila de pedidos. Se ele perguntou COMO FUNCIONA: explique em uma ou duas frases com os fatos do produto e mande https://wilprintflowapp.online/cadastro com os 14 dias grátis.";

async function responderConversa(conversa, mensagens, lead, saida = {}) {
  if (!disponivel()) throw new Error(motivoIndisponivel());
  const historico = (mensagens || []).slice(-12).map((m) => `${m.minha ? 'EU (WilPrintFlow)' : `LEAD (@${conversa.participante_username || '?'})`}: ${m.texto}`).join('\n');
  // Entregar valor antes de pedir qualquer coisa: se o lead deu peso e tempo da peça, o número sai pronto
  // na resposta. A conta é feita aqui, no código, com a fórmula da calculadora do app; a IA só escreve o texto.
  // Limite do Isaac (26/09/2026): o Direct não vira calculadora de graça. Duas peças por lead;
  // quem insistir recebe o link da calculadora, que faz quantas quiser sem ocupar o agente.
  const calculosFeitos = (mensagens || []).filter(ehContaNossa).length;
  const novas = mensagensParaConta(mensagens);
  // Só conta pedido feito numa RÉPLICA (depois da 1ª mensagem dele): a pergunta da abordagem não é o pedido da conta
  const primeiraDoLead = (mensagens || []).findIndex((m) => !m.minha);
  const jaPediuNumeros = primeiraDoLead >= 0 && (mensagens || []).slice(primeiraDoLead + 1).some((m) => m.minha && !ehContaNossa(m)
    && !String(m.texto || '').startsWith('[instrução interna') && /peso|gramas|horas de impress|quanto (voc[eê] )?cobra/i.test(m.texto || ''));
  let calc = null, blocoCalc = '';
  if (calculosFeitos >= calcMod.LIMITE_CALCULOS) {
    blocoCalc = `\n\nLIMITE DE CÁLCULO: este lead já recebeu ${calculosFeitos} peças calculadas aqui no Direct. NÃO calcule mais nenhuma peça e NÃO cite nenhum valor em reais desta vez. Diga, sem soar ríspido, que para calcular várias peças a nossa calculadora resolve na hora, de graça e sem cadastro (mande o link dela), e que dentro do sistema esse cálculo sai sozinho em cada pedido, com o histórico guardado. Termine com uma pergunta sobre a operação dele.`;
  } else if (novas.some((m) => !m.minha)) try {
    const dados = await extrairDadosPeca(novas);
    if (calcMod.temDadosMinimos(dados)) {
      calc = calcMod.calcular(dados);
      blocoCalc = `\n\nENTREGA DE VALOR: o lead deu os dados de uma peça dele. Entregue o número NESTA mensagem, antes de qualquer link: é isso que mostra o valor do sistema. Depois convide para o teste grátis com https://wilprintflowapp.online/cadastro ("no sistema essa conta sai sozinha em cada pedido"), com "14 dias grátis, acesso completo, sem cartão".\n${calcMod.blocoParaIA(calc)}`;
    } else if (Number(dados.horas) > 0 && jaPediuNumeros) {
      // Só as horas (sem o peso): máquina + energia dessas horas já é um número dele, sem pedir mais nada
      calc = { ...calcMod.calcular({ ...dados, peso_g: 0 }), parcial: true };
      blocoCalc = `\n\nCONTA PARCIAL: o lead deu as horas (${calc.entradas.horas} h) mas não o peso. Entregue NESTA mensagem o custo de máquina e energia dessas horas, já com a margem de falha: ${calcMod.brl(calc.real)} (máquina ${calcMod.brl(calc.maquina)}, energia ${calcMod.brl(calc.energia)}, falhas ${calcMod.brl(calc.falha)}, valores estimados de custo/hora e tarifa), e diga que o filamento entra por cima disso. NÃO peça o peso de novo. Próximo passo: https://wilprintflowapp.online/cadastro ("no sistema você coloca o peso e a conta sai completa em cada pedido"), com "14 dias grátis, acesso completo, sem cartão".`;
    }
  } catch (e) { calc = null; blocoCalc = ''; }
  // 16/10/2026: 26 conversas pararam depois de pedirmos "peso, horas e quanto cobra"; várias mandaram só parte
  // ("4 horas", "72 h num lote de 30") e o agente pediu de novo. O pedido de números vale UMA vez por conversa.
  if (!blocoCalc && jaPediuNumeros) {
    blocoCalc = '\n\nVOCÊ JÁ PEDIU OS NÚMEROS DE UMA PEÇA NESTA CONVERSA e ele não mandou completo. NÃO peça de novo (nem "faltou o peso"). Responda ao que ele disse, aproveite o número que ele deu se der, e dê o próximo passo com link: https://wilprintflowapp.online/cadastro ("lá você coloca peso e horas e a conta sai sozinha em cada pedido"), com "14 dias grátis, acesso completo, sem cartão"; ou a calculadora https://wilprintflowapp.online/calculadora se ele preferir fazer a conta sozinho. Exceção: se ele recusou ou encerrou, siga a regra (6).';
  }
  // Abertura C sem conta feita: este bloco substitui o pedido de números e vence a seção CONTA NO DIRECT
  if (lead && lead.__variante === 'C' && !calc) blocoCalc = `\n\n${REGRAS_REPLICA_C}\nEsta seção vence os passos (2), (3) e (4) acima e a seção CONTA NO DIRECT.`;
  if (lead && lead.__atrasada) blocoCalc += '\n\nATRASO: esta mensagem dele ficou dias sem resposta nossa. Comece com um pedido de desculpa curto e natural pela demora (sem explicar o motivo) e siga normalmente.';
  // Quem está no teste e autorizou o Direct: a conversa segue as regras do acompanhamento, com o estágio do teste
  const blocoTrial = lead && lead.__trial
    ? `\n\n${REGRAS_TRIAL}\nDADOS DO TESTE DESTA PESSOA (use só para escolher o próximo passo; não recite): ${JSON.stringify(lead.__trial)}`
    : '';
  const resp = await obterCliente().messages.create({
    model: config.ia.modelo,
    max_tokens: 1024,
    system: `${SISTEMA}\n\n${FATOS_PRODUTO}\n\n${REGRAS_PRECO}\n\n${REGRAS_ATIVACAO}${blocoTrial}\n\n${ESCRITA_HUMANA}`,
    output_config: { effort: config.ia.effort },
    messages: [{
      role: 'user',
      content: 'Você é o vendedor do WilPrintFlow respondendo no Direct do Instagram. Escreva APENAS a próxima mensagem minha, curta (até 450 caracteres), humana, sem parecer robô.\n'
        // Regra do Isaac (18/09/2026): lead que pergunta quer resposta, não outra pergunta. @solid.vic3d perguntou "como funciona?" e a réplica desviou.
        + 'ORDEM OBRIGATÓRIA: (1) responda PRIMEIRO, de forma concreta, ao que o lead perguntou ou afirmou na última mensagem. Se perguntou "como funciona?", explique em uma ou duas frases o que o sistema faz, só com os fatos do produto. '
        + '(2) Só depois ligue isso à dor dele (custo real, hora-máquina, refugo, fila de pedidos). '
        + '(3) Dê o PRÓXIMO PASSO MENOR POSSÍVEL: se ele disse como calcula hoje ou que já tem método, peça os números de UMA peça que ele vende (peso, horas de impressão e quanto cobra) para você fazer a conta aqui, SEM link (seção CONTA NO DIRECT); depois que ele recebeu a conta, o cadastro (/cadastro); o cadastro direto também para quem disser que quer testar; o site para quem perguntar preço ou quiser ver o produto; a calculadora só para quem preferir calcular sozinho. Quando o link for o do cadastro ou o do site, cite "14 dias grátis, acesso completo, sem cartão". Não descreva o sistema inteiro: uma frase sobre o que ele resolve basta. '
        + '(5) Se o lead pedir para falar com uma pessoa, pedir ligação, telefone, WhatsApp ou reunião, ou disser que quer fechar/negociar: diga que o Isaac, fundador do WilPrintFlow, vai falar com ele pessoalmente aqui no Direct em breve e pergunte o melhor horário. Nunca informe telefone, e-mail ou WhatsApp, e não marque horário por conta própria. '
        + '(6) Se a última mensagem do lead só agradece, se despede ou recusa com educação, sem pergunta, e qualquer resposta a mais soaria insistência, responda exatamente SEM_RESPOSTA e nada mais. Fora isso, o que você escrever é a própria mensagem que vai para o lead: nunca comente a conversa nem explique o que faria. '
        + '(4) Termine com UMA pergunta aberta sobre a operação dele — se a mensagem pede os números de uma peça, ESSE pedido é a pergunta final; não acrescente outra. Se ele perguntar quanto custa, responda direto com o preço da seção PREÇO (R$ 45 por mês, 14 dias grátis sem cartão) antes de qualquer outra coisa. Nunca invente outro preço, desconto, prazo, integração ou recurso; se não souber, diga que confirma e volta.\n\n'
        + `Dados do lead: ${JSON.stringify({ nome: lead && lead.nome, bio: lead && lead.biografia, segmento: lead && lead.ia_segmento, seguidores: lead && lead.seguidores })}\n\nConversa até aqui:\n${historico}`
        + blocoCalc,
    }],
  });
  if (resp.stop_reason === 'refusal') throw new Error('A IA recusou responder esta conversa.');
  let texto = textoResposta(resp).trim();
  // DM longa não é lida: passou de 450, uma única passada para encurtar mantendo a ordem (resposta → dor → teste → pergunta)
  if (texto.length > 450) {
    const curto = await obterCliente().messages.create({
      model: config.ia.modelo, max_tokens: 1024, system: `${SISTEMA}\n\n${FATOS_PRODUTO}`, output_config: { effort: config.ia.effort },
      messages: [{ role: 'user', content: `Encurte esta mensagem de Direct para NO MÁXIMO 420 caracteres, sem perder: a resposta ao que o lead perguntou (primeiro), o link que estiver no texto (copie-o exatamente, sem trocar) e a menção aos 14 dias sem cartão, e a pergunta final. Sem fórmulas nem parênteses técnicos. Responda só com a mensagem.\n\n"""${texto}"""` }],
    });
    const t2 = textoResposta(curto).trim();
    if (t2 && t2.length < texto.length) texto = t2;
  }
  // Trava anti-divergência: se a mensagem trouxer qualquer valor em R$ que não seja um dos calculados
  // (ou o preço do sistema), ela não sai como está. Uma tentativa de correção; se insistir, vai a
  // mensagem escrita por código, onde os números são os nossos por construção.
  if (calc) {
    // Duas exigências: nenhum valor estranho E o custo real presente. Nos valores baixos (chaveiro de 15 g)
    // a IA tende a falar só de margem e engolir o número que é justamente o nosso argumento.
    let conf = calcMod.conferir(texto, calc);
    if (conf.ok && !texto.includes(calcMod.brl(calc.real))) conf = { ok: false, divergentes: [`faltou o custo real ${calcMod.brl(calc.real)}`] };
    if (!conf.ok) {
      try {
        const corrigido = await obterCliente().messages.create({
          model: config.ia.modelo, max_tokens: 1024, system: `${SISTEMA}\n\n${FATOS_PRODUTO}`, output_config: { effort: config.ia.effort },
          messages: [{ role: 'user', content: `Esta mensagem de Direct trouxe valores em dinheiro que NÃO são os calculados pelo sistema: ${conf.divergentes.join(', ')}. Reescreva mantendo o mesmo tom e tamanho, usando SOMENTE estes valores, copiados exatamente:\n${calcMod.blocoParaIA(calc)}\n\nResponda só com a mensagem.\n\n"""${texto}"""` }],
        });
        const t3 = textoResposta(corrigido).trim();
        if (t3 && calcMod.conferir(t3, calc).ok && t3.includes(calcMod.brl(calc.real))) { texto = t3; conf = { ok: true, divergentes: [] }; }
      } catch (e) { /* cai na mensagem segura abaixo */ }
    }
    if (!conf.ok) texto = mensagemCalculoSegura(calc, lead && lead.nome);
  }
  saida.calc = calc;
  return texto;
}

// Mensagem de acompanhamento de teste (trabalhador; o supervisor é supervisionar({ tipo: 'trial' })).
const TOQUES_TRIAL = {
  T1: 'PRIMEIRA mensagem de acompanhamento, em três frases curtas: (1) quem fala e por quê: "aqui é o Isaac, do WilPrintFlow" e que é sobre o teste que a pessoa começou (se já houver conversa anterior com ela, sem se reapresentar, só retome); (2) se ela ainda não chegou ao primeiro orçamento, o próximo passo do caminho em UMA frase simples, como sugestão ("se quiser começar, …"), sem explicar fórmula; se já está usando, pule esta frase; (3) UMA pergunta: como está sendo ou se travou em algo. 180 a 320 caracteres. Termine com "— Isaac".',
  T2: 'Segunda mensagem, no meio do teste. Uma pergunta em duas partes ligadas: como está sendo usar o sistema e se tem alguma coisa que ela queria muito fazer nele e ainda não dá. Pode dizer que está na metade do teste; não cite o que ela fez ou deixou de fazer dentro do sistema. Até 300 caracteres, sem assinatura.',
  T4: 'O teste terminou há poucos dias e a pessoa não continuou. Sem pressão: pergunte com leveza o que faltou para o sistema servir para ela; se ela quiser voltar, a assinatura é R$ 45 por mês, sem fidelidade (diga só se couber naturalmente). Até 300 caracteres, sem assinatura.',
  T3: 'Reta final do teste. Pergunte com leveza o que ela achou do valor (R$ 45 por mês, sem fidelidade) e se quer continuar; se algo impedir, o que melhoraria. Não diga quantos dias faltam (soa contagem regressiva). Sem pressão, sem urgência falsa, sem desconto. Até 350 caracteres, sem assinatura.',
};
async function mensagemTrial({ lead, trial, toque, historico = [], correcao = '', reprovado = '' }) {
  if (!disponivel()) throw new Error(motivoIndisponivel());
  const conversa = historico.slice(-10).map((m) => `${m.lado === 'nos' ? 'NÓS' : 'PESSOA'}: ${m.texto}`).join('\n');
  const resp = await obterCliente().messages.create({
    model: config.ia.modelo,
    max_tokens: 1024,
    system: `${SISTEMA}\n\n${FATOS_PRODUTO}\n\n${REGRAS_ATIVACAO}\n\n${REGRAS_TRIAL}\n\n${ESCRITA_HUMANA}`,
    output_config: { effort: config.ia.effort },
    messages: [{
      role: 'user',
      content: `Escreva UMA mensagem de Direct para @${lead.username}${lead.nome ? ` (${lead.nome})` : ''}, que está no teste grátis e autorizou o contato.\n`
        + `TOQUE ${toque}: ${TOQUES_TRIAL[toque]}\n`
        + `DADOS DO TESTE (para escolher o passo; não recite): ${JSON.stringify(trial)}\n`
        + (conversa ? `CONVERSA ANTERIOR NO DIRECT:\n${conversa}\n` : 'Ainda não há conversa com essa pessoa no Direct.\n')
        + (correcao ? `\nA versão abaixo foi reprovada pelo revisor. Corrija: ${correcao}\nVersão reprovada: """${reprovado}"""\n` : '')
        + '\nResponda apenas com a mensagem, sem título nem comentários.',
    }],
  });
  if (resp.stop_reason === 'refusal') throw new Error('A IA recusou escrever a mensagem.');
  return textoResposta(resp).trim();
}

async function resumoExecutivo(relatorio) {
  if (!disponivel()) throw new Error(motivoIndisponivel());
  const resp = await obterCliente().messages.create({
    model: config.ia.modeloLeve,
    max_tokens: 2048,
    system: SISTEMA,
    output_config: { effort: config.ia.effort },
    messages: [{
      role: 'user',
      content: 'Com base neste relatório (JSON) do Instagram do WilPrintFlow, escreva uma leitura executiva em até 8 linhas: '
        + 'o que avançou na audiência, o que travou, quais leads merecem contato hoje e a próxima ação. Sem cabeçalhos.\n\n'
        + JSON.stringify(relatorio),
    }],
  });
  if (resp.stop_reason === 'refusal') throw new Error('A IA recusou gerar o resumo.');
  return textoResposta(resp).trim();
}

// Supervisor visual do quadro inicial de um Reel (antes de gastar créditos no vídeo)
const ESQUEMA_QUADRO = {
  type: 'object',
  properties: {
    aprovado: { type: 'boolean' },
    nota: { type: 'integer', description: 'Qualidade geral como peça de marketing, inteiro de 0 a 10' },
    problemas: { type: 'array', items: { type: 'string' } },
    sugestao: { type: 'string', description: 'Instrução curta para regenerar o quadro (o que mudar no prompt); vazia se aprovado' },
    descricao: { type: 'string', description: 'Uma frase descrevendo o que a imagem mostra' },
  },
  required: ['aprovado', 'nota', 'problemas', 'sugestao', 'descricao'],
  additionalProperties: false,
};
// Imagem vai em base64: desde 09/10/2026 a API recusa baixar a URL da Higgsfield (CloudFront) por causa do robots.txt,
// e o supervisor visual caía em "indisponível" e aprovava tudo sem olhar. Logo depois de gerada, a imagem às vezes
// ainda não está no CDN: tenta de novo algumas vezes. Não cai para URL (a API recusa sempre).
async function fonteImagem(url) {
  let ultimo = null;
  for (let t = 1; t <= 5; t++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const tipo = (r.headers.get('content-type') || '').split(';')[0].trim();
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 3.7 * 1024 * 1024) throw new Error(`imagem de ${Math.round(buf.length / 1048576)} MB, acima do limite`);
      const media = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(tipo) ? tipo
        : buf[0] === 0x89 ? 'image/png' : buf[0] === 0xff ? 'image/jpeg' : 'image/webp';
      return { type: 'base64', media_type: media, data: buf.toString('base64') };
    } catch (e) { ultimo = e; await new Promise((r) => setTimeout(r, 4000 * t)); }
  }
  throw new Error(`não consegui baixar a imagem para o supervisor (${ultimo && ultimo.message})`);
}

async function supervisionarQuadro({ imagemUrl, promptOriginal, tema, versaoClara = false, tipo = 'quadro', formato = '9:16', textosExatos = [] }) {
  if (!disponivel()) throw new Error(motivoIndisponivel());
  // Lâmina de carrossel (27/09/2026): o que decide é o texto sair EXATO (números em reais), não a cena.
  if (tipo === 'lamina') return supervisionarLamina({ imagemUrl, promptOriginal, tema, versaoClara, formato, textosExatos });
  const criterios = `Critérios (todos precisam passar):
1. Paleta da marca: laranja como cor de destaque, preto e branco como base${versaoClara ? ' (versão CLARA: fundo branco/cinza-claro)' : ' (versão escura permitida)'}; sem outras cores dominantes.
2. Faixa preta no rodapé com "WilPrintFlow" legível e grafado corretamente (dois L, um P maiúsculo, um F maiúsculo).
3. Qualquer texto visível em português do Brasil, legível e sem letras inventadas; nada em inglês.
4. Sem elementos sobrepostos ou cortados de forma estranha, sem mãos/objetos deformados evidentes, sem marca d'água.
5. A cena corresponde ao tema pedido ("${tema}") e ao prompt; o objeto principal é uma peça impressa em 3D reconhecível.
6. Formato vertical 9:16 (retrato) e composição que funciona como primeiro quadro de um Reel.
Critério "uau" (subjetivo, só desempata): a imagem chamaria atenção no feed? Reprove só por falhas objetivas (1–6); use a nota para o subjetivo.`;
  const resp = await obterCliente().messages.create({
    model: config.ia.modeloLeve,
    max_tokens: 1024,
    system: 'Você é o supervisor visual de criativos do WilPrintFlow (SaaS de precificação e gestão para quem imprime em 3D). Avalie a imagem com rigor e responda no formato pedido.',
    output_config: { effort: config.ia.effort, format: { type: 'json_schema', schema: ESQUEMA_QUADRO } },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: await fonteImagem(imagemUrl) },
        { type: 'text', text: `${criterios}\n\nPROMPT USADO PARA GERAR:\n${promptOriginal}` },
      ],
    }],
  });
  if (resp.stop_reason === 'refusal') throw new Error('A IA recusou avaliar a imagem.');
  return JSON.parse(textoResposta(resp));
}

// Supervisor de lâmina de carrossel. Hierarquia: texto exato > marca > legibilidade > estética.
// Um número errado numa lâmina de custo derruba a credibilidade do post inteiro, então texto errado reprova sempre.
async function supervisionarLamina({ imagemUrl, promptOriginal, tema, versaoClara, formato, textosExatos }) {
  const lista = (textosExatos || []).map((t) => `  • "${t}"`).join('\n');
  const criterios = `Critérios (todos precisam passar):
1. TEXTO EXATO: cada texto abaixo aparece na imagem exatamente como escrito, letra por letra e número por número (vírgula decimal, "R$", "%" e "g" incluídos). Qualquer dígito trocado, letra inventada, palavra faltando ou texto extra com número REPROVA.
${lista || '  (sem textos obrigatórios)'}
2. Nenhum outro valor em reais, porcentagem ou número aparece além dos listados (exceto o contador de lâminas no formato "N/M").
3. Paleta da marca: laranja como destaque, preto e branco como base${versaoClara ? ' (versão CLARA: fundo branco ou cinza muito claro)' : ''}; sem outras cores dominantes.
4. Faixa preta no rodapé com "WilPrintFlow" legível e grafado corretamente (dois L, P e F maiúsculos).
5. Texto em português do Brasil, grande e legível no celular; hierarquia clara (o número principal é o maior elemento).
6. Formato ${formato} (retrato), sem elementos cortados nas bordas, sem marca d'água, sem objetos deformados.
Critério "uau" (só desempata): a lâmina faria a pessoa passar para a próxima? Reprove só por falhas objetivas (1–6); use a nota para o subjetivo.`;
  const resp = await obterCliente().messages.create({
    model: config.ia.modeloLeve,
    max_tokens: 1024,
    system: 'Você é o supervisor visual de carrosséis do WilPrintFlow (SaaS de precificação para quem imprime em 3D). Leia cada texto da imagem com atenção, compare caractere por caractere com a lista e responda no formato pedido.',
    output_config: { effort: config.ia.effort, format: { type: 'json_schema', schema: ESQUEMA_QUADRO } },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: await fonteImagem(imagemUrl) },
        { type: 'text', text: `Tema do carrossel: ${tema}

${criterios}

PROMPT USADO PARA GERAR:
${promptOriginal}` },
      ],
    }],
  });
  if (resp.stop_reason === 'refusal') throw new Error('A IA recusou avaliar a imagem.');
  return JSON.parse(textoResposta(resp));
}

// ---------------------------------------------------------------
// Chamada genérica com saída JSON validada por esquema (usada pelos nós do grafo)
// ---------------------------------------------------------------
async function gerarJson({ system, prompt, schema, maxTokens = 4096, effort }) {
  if (!disponivel()) throw new Error(motivoIndisponivel());
  const resp = await obterCliente().messages.create({
    model: config.ia.modeloLeve, max_tokens: maxTokens, system,
    output_config: { effort: effort || config.ia.effort, format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: prompt }],
  });
  if (resp.stop_reason === 'refusal') throw new Error('A IA recusou a tarefa.');
  return JSON.parse(textoResposta(resp));
}

// Redator de roteiro de Reel (trabalhador) e seu supervisor (contexto separado)
const IDENTIDADE_VIDEO = `Identidade visual do WilPrintFlow: paleta estritamente laranja (destaque), preto e branco; faixa preta no rodapé com a marca "WilPrintFlow" em laranja, legível; todo texto visível em português do Brasil; formato vertical 9:16; a cena sempre mostra uma peça impressa em 3D reconhecível e, de preferência, uma impressora 3D. Nada de texto grande dentro do vídeo (a IA não garante letras): a mensagem vai na legenda.`;
const ESQUEMA_ROTEIRO = {
  type: 'object',
  properties: {
    tema: { type: 'string', description: 'Título curto do Reel, ex.: "Pedido no post-it"' },
    gancho: { type: 'string', description: 'Frase-gancho em 1–2 linhas, literal como o público fala' },
    versao_clara: { type: 'boolean', description: 'true = cena clara (fundo branco/cinza), false = escura' },
    prompt_imagem: { type: 'string', description: 'Prompt em INGLÊS para o quadro inicial 9:16 fotorrealista, descrevendo a cena, luz, paleta laranja/preto/branco, textos visíveis em português, e a faixa preta no rodapé com "WilPrintFlow" em laranja' },
    prompt_video: { type: 'string', description: 'Prompt em INGLÊS do movimento de câmera/cena para animar o quadro (plano único, sem cortes, faixa do rodapé parada). Fala: nenhuma ou UMA só, de até 6 palavras, dita devagar, com a mesma frase escrita na tela; descreva a voz (ex.: "clear slow Brazilian Portuguese, one short line"). SEMPRE peça música de fundo instrumental suave do início ao fim (ex.: "soft instrumental background music throughout, no vocals"), junto do som ambiente' },
    legenda_instagram: { type: 'string', description: 'Legenda completa: gancho, contexto em 1–2 frases, lista de 3–5 itens com emoji, frase de fechamento, CTA "Teste grátis no link da bio", hashtags (#impressao3d #impressora3d #printfarm #3dprintingbrasil #maker3d + 1–2 do tema). Até 900 caracteres' },
    titulo_tiktok: { type: 'string', description: 'Legenda do TikTok, diferente da do Instagram: a dor como PERGUNTA direta ao maker + pedido de comentário ("comenta aí", "qual é o seu?") + 2–3 hashtags entre #impressao3d #impressora3d #impressao3dbrasil #filamento3d #3dprinting. NO MÁXIMO 150 caracteres' },
    clima_musica: { type: 'string', enum: ['calmo', 'tenso', 'energico'] },
    justificativa: { type: 'string', description: 'Uma frase: por que essa cena traduz a dor' },
  },
  required: ['tema', 'gancho', 'versao_clara', 'prompt_imagem', 'prompt_video', 'legenda_instagram', 'titulo_tiktok', 'clima_musica', 'justificativa'],
  additionalProperties: false,
};
async function redigirRoteiro({ dor, reelsAnteriores = [], correcao = '', extra = '', duracaoSeg = null }) {
  const duracao = duracaoSeg ? `${duracaoSeg} s` : '5–10 s';
  return gerarJson({
    system: `${SISTEMA}\n\n${FATOS_PRODUTO}\n\n${IDENTIDADE_VIDEO}\n\n${REGRAS_SOCIAL}\n\n${ESCRITA_HUMANA}\nVocê é o roteirista dos Reels do WilPrintFlow: vídeos de ${duracao}, uma dor por vídeo, cena concreta que quem imprime em 3D reconhece na hora.
FALA: o áudio destes modelos só sai claro com pouquíssimo texto falado. No máximo UMA fala por vídeo, de até 6 palavras, dita devagar por UM personagem, e a MESMA frase tem de aparecer escrita na tela (legenda curta). Nada de diálogo entre dois personagens, nada de duas falas seguidas. Sem fala é sempre uma opção melhor do que fala corrida: prefira som ambiente (impressora, bancada) e o texto na tela contando a piada.
EFEITOS CONTIDOS: nada derrete, explode, cai, voa ou é arrastado; a impressora não se deforma. Movimentos pequenos e plausíveis; a graça vem da expressão e do tempo de comédia (em 18/09/2026 o Isaac descartou um vídeo por peça derretendo e placa caindo). IMPORTANTE: no prompt_video NÃO escreva essa lista de proibições nem em forma negativa (modelo de vídeo ignora negação e pode ser induzido pela palavra). Descreva só o que acontece, de forma positiva: "the printer stays perfectly still and intact, the part stays in place on the bed, calm small movements, only eyes and posture change".
MÚSICA: todo prompt_video pede música de fundo instrumental suave do início ao fim, sem voz, junto do som ambiente — vídeo sem música soa vazio (ordem do Isaac, 18/09/2026).`,
    prompt: `Escreva o roteiro de UM Reel sobre esta dor do público:\n${JSON.stringify(dor, null, 1)}\n\n`
      + (reelsAnteriores.length ? `Reels já publicados (não repita cena nem gancho): ${reelsAnteriores.map((r) => `"${r.frase}"`).join('; ')}\n` : '')
      + (extra ? `\n${extra}\n` : '')
      + (duracaoSeg ? `\nO vídeo terá ${duracaoSeg} segundos: o prompt_video deve descrever um plano contínuo com 2 ou 3 momentos de movimento/ação que preencham esse tempo, sem cortes.\n` : '')
      + (correcao ? `\nO supervisor reprovou a versão anterior. Corrija: ${correcao}\n` : '')
      + '\nRegras: gancho com a frase que o público usa nas buscas; cena única e física (bancada, peça, impressora, celular, balança, post-its…); legenda com a estrutura pedida e o CTA do teste grátis; título do TikTok ≤ 150 caracteres. Responda no formato pedido.',
    schema: ESQUEMA_ROTEIRO,
  });
}
const ESQUEMA_SUPERVISAO_ROTEIRO = {
  type: 'object',
  properties: {
    aprovado: { type: 'boolean' },
    // sem minimum/maximum: a API de saída estruturada recusa esses campos e o supervisor inteiro falhava em silêncio (descoberto em 18/09/2026)
    nota: { type: 'integer', description: 'Inteiro de 0 a 10' },
    problemas: { type: 'array', items: { type: 'string' } },
    sugestao: { type: 'string' },
  },
  required: ['aprovado', 'nota', 'problemas', 'sugestao'],
  additionalProperties: false,
};
async function supervisionarRoteiro({ roteiro, dor, reelsAnteriores = [], excecoes = '' }) {
  return gerarJson({
    system: `Você é o SUPERVISOR de roteiros de Reels do WilPrintFlow. Não escreveu o roteiro; avalie com rigor.\n\n${FATOS_PRODUTO}\n\n${IDENTIDADE_VIDEO}\n\n${REGRAS_SOCIAL}`,
    prompt: `Critérios (todos precisam passar):
1. O gancho traduz a DOR informada com a linguagem do público (não genérico, não slogan de empresa).
2. A cena é física, concreta e filmável em um plano único; mostra peça impressa em 3D; combina com a dor.
3. prompt_imagem em inglês, com paleta laranja/preto/branco, faixa preta "WilPrintFlow" no rodapé, textos visíveis em português; prompt_video sem cortes, com música de fundo instrumental suave pedida explicitamente; no máximo UMA fala de até 6 palavras, dita devagar, com a mesma frase escrita na tela (reprove diálogo entre personagens ou duas ou mais falas: o áudio sai embolado).
4. Legenda: começa pelo gancho, tem lista de 3–5 itens, fechamento, CTA "Teste grátis no link da bio" e hashtags; afirma só fatos do produto (nada inventado); ≤ 900 caracteres.
5. titulo_tiktok ≤ 150 caracteres contando hashtags.
5b. Legenda sem marcas de texto de IA (contraste "não é X, é Y", pergunta autorrespondida, uma frase por linha o post inteiro, emoji como marcador) e sem link no corpo.
6. Não repete cena/gancho de Reels anteriores.
Nota 0–10 pelo potencial de o público se reconhecer na cena (só desempate; reprove apenas por falha objetiva).
${excecoes ? `\nEXCEÇÕES VÁLIDAS PARA ESTE ROTEIRO (prevalecem sobre os critérios acima): ${excecoes}\n` : ''}

DOR:\n${JSON.stringify(dor, null, 1)}\n\nREELS ANTERIORES: ${reelsAnteriores.map((r) => `"${r.frase}"`).join('; ') || 'nenhum'}\n\nROTEIRO A AVALIAR:\n${JSON.stringify(roteiro, null, 1)}`,
    schema: ESQUEMA_SUPERVISAO_ROTEIRO,
  });
}

module.exports = {
  detectarEscalada, disponivel, extrairDadosPeca, ehContaNossa, mensagensParaConta, mensagemTrial, pareceMeta, resumoUso, mensagemCalculoSegura, motivoIndisponivel, classificarLead, mensagemAbordagem, responderConversa, resumoExecutivo, supervisionar, supervisionarQuadro, gerarJson, redigirRoteiro, supervisionarRoteiro, FATOS_PRODUTO };
