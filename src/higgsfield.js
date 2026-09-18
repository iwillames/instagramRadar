'use strict';
// ============================================================
// Higgsfield - geração de vídeo para os Reels do WilPrintFlow
// Docs: https://docs.higgsfield.ai/docs
//
// Chamada direta à API atual (https://api.higgsfield.ai, OpenAPI em docs.higgsfield.ai).
// O @higgsfield/client 0.2.x aponta para o host antigo (platform.higgsfield.ai),
// que devolve "Unavailable model" para o Soul; por isso não usamos o SDK.
// Autenticação: `Authorization: Key ID:SECRET`. Corpo JSON plano.
// Polling em GET /requests/{request_id}/status até completed|failed|nsfw|canceled.
//
// Fluxo do produto: imagem na identidade da marca (laranja/preto/branco)
// -> DoP image2video anima a cena -> MP4 público -> Radar publica como Reel.
// ============================================================
const config = require('./config');
const { IDENTIDADE } = require('./conteudo');
const { obterConfig } = require('./db');

const BASE = process.env.HF_BASE_URL || 'https://api.higgsfield.ai';
// Soul: text2image. DoP: image2video em três níveis (custo/qualidade).
const ENDPOINT_IMAGEM = '/higgsfield-ai/soul/standard';
const ENDPOINT_VIDEO = (modelo) => `/higgsfield-ai/dop/${String(modelo).replace(/^dop-/, '')}`;
const MODELOS = ['dop-lite', 'dop-turbo', 'dop-standard'];

// Credenciais: tela Configurações (banco) > .env / arquivo chaves/higgsfield.txt
function credenciais() {
  return (obterConfig('hf_credenciais') || config.higgsfield.lerCredenciais() || '').trim();
}
function disponivel() { return Boolean(credenciais()); }
function motivoIndisponivel() {
  if (!credenciais()) {
    return 'Credenciais da Higgsfield não informadas: cole em Configurações ou em chaves/higgsfield.txt (KEY_ID e KEY_SECRET, gerados no Higgsfield Cloud).';
  }
  return null;
}

// ---------------------------------------------------------------
// Roteiros de vídeo do produto (o prompt de vídeo descreve a ANIMAÇÃO da cena)
// ---------------------------------------------------------------
const ROTEIROS = [
  {
    tema: 'print farm em produção',
    imagem: 'Vertical 9:16. Bancada de print farm com três impressoras 3D FDM pretas alinhadas, imprimindo peças '
      + 'laranjas. Oficina organizada, prateleiras com bobinas de filamento ao fundo, iluminação quente. '
      + 'Faixa preta no rodapé com a marca "WilPrintFlow" em laranja. Fotografia realista, alto contraste.',
    video: 'Câmera desliza lentamente para a direita passando pelas três impressoras enquanto os bicos se movem '
      + 'imprimindo camada por camada. Movimento suave e contínuo, sem cortes.',
  },
  {
    tema: 'peça nascendo camada por camada',
    imagem: 'Vertical 9:16. Close macro do bico de uma impressora 3D preta depositando filamento laranja, '
      + 'formando um vaso em espiral sobre a mesa de impressão. Fundo preto desfocado, luz lateral quente. '
      + 'Fotografia realista de produto, alto contraste.',
    video: 'Câmera aproxima devagar no bico enquanto a peça cresce camada por camada. Movimento macro suave, '
      + 'leve foco respirando.',
  },
  {
    tema: 'do pedido à entrega',
    imagem: 'Vertical 9:16. Mesa de trabalho vista de cima: celular mostrando uma conversa de pedido, ao lado um '
      + 'tablet com uma lista de pedidos organizada em laranja e preto, e duas peças impressas em 3D laranjas '
      + 'embaladas para envio. Fundo preto, luz suave. Fotografia realista cenital.',
    video: 'Câmera desce lentamente sobre a mesa enquanto uma mão coloca a última peça embalada ao lado das outras. '
      + 'Movimento cenital suave.',
  },
  {
    tema: 'custo por peça',
    imagem: 'Vertical 9:16. Peça impressa em 3D laranja sobre uma bancada preta, ao lado de uma calculadora e de '
      + 'uma bobina de filamento. Ao fundo, desfocada, uma impressora 3D trabalhando. Iluminação de estúdio, '
      + 'alto contraste, fotografia realista de produto.',
    video: 'Câmera gira lentamente ao redor da peça, mantendo o foco nela, com a impressora desfocada ao fundo. '
      + 'Movimento orbital curto e elegante.',
  },
];

function sugerirRoteiro(indice = 0) {
  const n = ROTEIROS.length;
  const i = ((Number(indice) || 0) % n + n) % n;
  return { indice: i, total: n, ...ROTEIROS[i] };
}

function comIdentidade(prompt) {
  return `${prompt}\n\n${IDENTIDADE.promptBase}`;
}

// ---------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------
class ErroHiggsfield extends Error {
  constructor(mensagem, { http = null, detalhe = null } = {}) {
    super(mensagem);
    this.name = 'ErroHiggsfield';
    this.http = http;
    this.detalhe = detalhe;
  }
}

function resumirDetalhe(json) {
  if (!json) return '';
  const d = json.detail !== undefined ? json.detail : json;
  if (Array.isArray(d)) {
    return d.map((e) => `${(e.loc || []).join('.')}: ${e.msg || JSON.stringify(e)}`).join('; ').slice(0, 300);
  }
  return (typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 300);
}

async function http(metodo, caminho, corpo, { timeoutMs = 60000 } = {}) {
  const cred = credenciais();
  if (!cred) throw new ErroHiggsfield(motivoIndisponivel());
  let resp;
  try {
    resp = await fetch(`${BASE}${caminho}`, {
      method: metodo,
      headers: { Authorization: `Key ${cred}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new ErroHiggsfield(`Falha de rede ao chamar a Higgsfield: ${e.message}`);
  }
  const texto = await resp.text();
  let json;
  try { json = JSON.parse(texto); } catch { json = { raw: texto }; }
  if (!resp.ok) {
    const detalhe = resumirDetalhe(json);
    if (/not_enough_credits/i.test(detalhe)) {
      throw new ErroHiggsfield('Sem créditos na Higgsfield Cloud (API). Os créditos da API são separados do plano do site: adicione saldo em cloud.higgsfield.ai › Billing e tente de novo.', { http: resp.status, detalhe: json });
    }
    const mapa = { 401: 'credenciais inválidas', 402: 'créditos insuficientes', 403: 'acesso negado', 422: 'pedido inválido', 429: 'limite de requisições' };
    throw new ErroHiggsfield(`Higgsfield HTTP ${resp.status}${mapa[resp.status] ? ` (${mapa[resp.status]})` : ''}: ${detalhe}`, { http: resp.status, detalhe: json });
  }
  return json;
}

// Cria a requisição e aguarda até o estado final
async function submeterEAguardar(endpoint, corpo, { maxMs = 8 * 60000, intervaloMs = 3000 } = {}) {
  const inicial = await http('POST', endpoint, corpo);
  if (!inicial || !inicial.request_id) {
    throw new ErroHiggsfield(`A Higgsfield não devolveu request_id: ${JSON.stringify(inicial).slice(0, 200)}`);
  }
  const inicio = Date.now();
  let atual = inicial;
  while (!['completed', 'failed', 'nsfw', 'canceled'].includes(atual.status)) {
    if (Date.now() - inicio > maxMs) {
      throw new ErroHiggsfield(`Tempo esgotado aguardando a Higgsfield (request ${inicial.request_id}, último status: ${atual.status}).`);
    }
    await new Promise((r) => setTimeout(r, intervaloMs));
    try {
      atual = await http('GET', `/requests/${inicial.request_id}/status`);
    } catch (e) {
      if (!e.http || e.http < 500) throw e; // erro 5xx: tenta de novo
    }
  }
  if (atual.status === 'nsfw') throw new ErroHiggsfield('A Higgsfield classificou o pedido como conteúdo sensível e não gerou.');
  if (atual.status === 'canceled') throw new ErroHiggsfield(`A geração foi cancelada na Higgsfield (request ${inicial.request_id}).`, { detalhe: atual });
  if (atual.status === 'failed') {
    const motivo = atual.error ? ` Motivo: ${typeof atual.error === 'string' ? atual.error : JSON.stringify(atual.error).slice(0, 200)}` : '';
    throw new ErroHiggsfield(`A geração falhou na Higgsfield (request ${inicial.request_id}).${motivo}`, { detalhe: atual });
  }
  return atual;
}

// ---------------------------------------------------------------
// Geração
// ---------------------------------------------------------------
// Quadro inicial na identidade da marca (text2image Soul)
// Proporções aceitas pelo Soul. Reels são 9:16.
// Resolução: a API em produção aceita '720p' | '1080p' (o OpenAPI publicado diz 2K/4K, mas devolve 422).
const TAMANHOS = ['9:16', '16:9', '1:1', '4:5', '5:4', '3:4', '4:3', '2:3', '3:2', '21:9'];
async function gerarImagem({ prompt, proporcao = '9:16', qualidade = '1080p', seed }) {
  if (!TAMANHOS.includes(proporcao)) throw new ErroHiggsfield(`Proporção inválida: ${proporcao}. Use uma destas: ${TAMANHOS.join(', ')}.`);
  const corpo = {
    prompt: comIdentidade(prompt),
    aspect_ratio: proporcao,
    resolution: qualidade === '720p' ? '720p' : '1080p',
    num_images: 1,
  };
  if (seed !== undefined && seed !== null) corpo.seed = Number(seed);
  const r = await submeterEAguardar(ENDPOINT_IMAGEM, corpo, { maxMs: 4 * 60000 });
  const url = r.images && r.images[0] && r.images[0].url;
  if (!url) throw new ErroHiggsfield('A Higgsfield não devolveu a URL da imagem.', { detalhe: r });
  return { url, request_id: r.request_id };
}

// Anima uma imagem pública e devolve o MP4 (image2video DoP)
async function gerarVideo({ prompt, imagemUrl, modelo = 'dop-turbo', seed, enhance = true }) {
  if (!/^https?:\/\//.test(String(imagemUrl || ''))) {
    throw new ErroHiggsfield('Informe a URL pública da imagem de origem (o DoP anima uma imagem, não gera do zero).');
  }
  if (!MODELOS.includes(modelo)) throw new ErroHiggsfield(`Modelo inválido: ${modelo}. Use ${MODELOS.join(', ')}.`);
  const corpo = {
    prompt: String(prompt || '').trim(),
    image_url: imagemUrl,
    enhance_prompt: Boolean(enhance),
  };
  if (seed !== undefined && seed !== null) corpo.seed = Number(seed);
  const r = await submeterEAguardar(ENDPOINT_VIDEO(modelo), corpo, { maxMs: 10 * 60000, intervaloMs: 5000 });
  const url = r.video && r.video.url;
  if (!url) throw new ErroHiggsfield('A Higgsfield não devolveu a URL do vídeo.', { detalhe: r });
  return { url, request_id: r.request_id, status: r.status };
}

module.exports = {
  disponivel, motivoIndisponivel, credenciais, gerarImagem, gerarVideo,
  ROTEIROS, sugerirRoteiro, MODELOS, TAMANHOS, ENDPOINT_VIDEO, ENDPOINT_IMAGEM, ErroHiggsfield,
};
