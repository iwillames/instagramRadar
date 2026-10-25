'use strict';
// ============================================================
// ECO, o revisor de falas da Lara (24/10/2026, pedido do Isaac: "alguns vídeos não saem legal a pronúncia e a fala,
// quero que só publique após essa verificação"). Trabalhador = Wan 2.7 gera o vídeo; supervisor = este módulo, com
// contexto separado: transcreve o áudio no próprio PC (Whisper medium em src/transcrever_fala.py, ~20 s, custo zero)
// SEM mostrar o roteiro ao Whisper, e compara palavra por palavra com a fala roteirizada (lara.falas).
// Critérios (o de cima vence): (1) tem fala; (2) nenhuma palavra do roteiro trocada ou faltando; (3) a marca dita
// como "Uíl Print Flôu" (o Whisper escreve Wil/Will/Wheel Print Flow; "ePrintflow" = ela engoliu o "Uíl");
// (4) nenhuma palavra do roteiro dita sem clareza; (5) palavra a mais só passa se for artigo ou conectivo.
// Medido nos 9 vídeos da Lara até 24/10: pegou "a impressora" no lugar de "uma impressora" (cap. 1) e "ePrintflow"
// (#70, já publicado); aprovou os outros sete. Sotaque (Brasil × Portugal) e entonação a transcrição NÃO mede: isso
// continua no ouvido do Isaac, na prévia do Telegram.
// ============================================================
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { obterConfig } = require('./db');

const SCRIPT = path.join(__dirname, 'transcrever_fala.py');
// Abaixo disso a palavra do roteiro saiu embolada; nos 9 vídeos medidos a menor palavra certa ficou em 0,50
const PROB_MINIMA = 0.35;
// Palavra a mais que não muda o sentido ("Chegou o filamento" no vídeo #76) vira aviso, não reprova
const FUNCIONAIS = new Set(['o', 'a', 'os', 'as', 'e', 'de', 'do', 'da', 'que', 'ai', 'ne', 'ta', 'ah', 'eh']);
// O Whisper escreve número em algarismo ("100 chaveiros"); o roteiro, por extenso. Os dois lados viram algarismo.
const NUMEROS = { zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,
  dez: 10, onze: 11, doze: 12, treze: 13, catorze: 14, quatorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18,
  dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
  cem: 100, cento: 100, duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300, quinhentos: 500, mil: 1000 };
// Mesmo som dito, grafia diferente na transcrição ("pra amanhã" saiu "para amanhã")
const EQUIVALENTES = { para: 'pra', estava: 'tava', esta: 'ta' };
// Sequências que valem uma palavra só (testadas juntando até 3 palavras seguidas, sem espaço)
const JUNCOES = [
  { re: /^(?:w|u)h?[a-z]{0,3}l{1,2}printfl[a-z]{0,2}$/, vira: 'wilprintflow' },   // "Uíl Print Flôu"
  { re: /^(?:pe|p)(?:ele|l)a$/, vira: 'pla' },                                    // "pê-ele-á"
  { re: /^ze$/, vira: 'z' },                                                       // "zê"
];
const MARCA = 'wilprintflow';

const semAcento = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '');
const limpa = (t) => String(t).replace(/[.,!?;:"“”…]+/g, '').trim();

// palavras [{p, prob}] → palavras normalizadas {t, prob, orig}, com marca, siglas e números juntados
function normalizar(palavras) {
  const ts = [];
  for (const w of palavras) {
    for (const t of semAcento(w.p).toLowerCase().replace(/-/g, ' ').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean)) {
      const n = NUMEROS[t];
      ts.push({ t: n != null ? String(n) : (EQUIVALENTES[t] || t), prob: w.prob ?? 1, orig: limpa(w.p) });
    }
  }
  const out = [];
  for (let i = 0; i < ts.length; i++) {
    let junta = null;
    // menor pedaço primeiro: "WilPrintFlow e" não pode virar uma palavra só com o "e"
    for (let n = 1; n <= Math.min(3, ts.length - i) && !junta; n++) {
      const pedaco = ts.slice(i, i + n);
      const j = JUNCOES.find((x) => x.re.test(pedaco.map((x) => x.t).join('')));
      if (j) junta = { n, item: { t: j.vira, prob: Math.min(...pedaco.map((x) => x.prob)), orig: [...new Set(pedaco.map((x) => x.orig))].join(' ') } };
    }
    if (junta) { out.push(junta.item); i += junta.n - 1; } else out.push(ts[i]);
  }
  // "trinta e cinco", "cento e vinte" → um número só (o Whisper escreve 35, 120)
  for (let i = 0; i + 2 < out.length; i++) {
    const [a, e, b] = out.slice(i, i + 3);
    if (/^\d+$/.test(a.t) && e.t === 'e' && /^\d+$/.test(b.t) && Number(a.t) > Number(b.t) && Number(a.t) % 10 === 0) {
      out.splice(i, 3, { t: String(Number(a.t) + Number(b.t)), prob: Math.min(a.prob, b.prob), orig: `${a.orig} e ${b.orig}` });
      i--;
    }
  }
  return out;
}

// Alinhamento palavra a palavra (distância de edição) → igual / troca / falta / sobra
function alinhar(esp, dis) {
  const custo = (i, j) => (esp[i - 1].t === dis[j - 1].t ? 0 : 1);
  const D = Array.from({ length: esp.length + 1 }, (_, i) => Array.from({ length: dis.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= esp.length; i++) for (let j = 1; j <= dis.length; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + custo(i, j));
  const ops = [];
  let i = esp.length, j = dis.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && D[i][j] === D[i - 1][j - 1] + custo(i, j)) { ops.unshift({ tipo: custo(i, j) ? 'troca' : 'igual', esp: esp[i - 1], dis: dis[j - 1] }); i--; j--; }
    else if (i > 0 && D[i][j] === D[i - 1][j] + 1) { ops.unshift({ tipo: 'falta', esp: esp[i - 1] }); i--; }
    else { ops.unshift({ tipo: 'sobra', dis: dis[j - 1] }); j--; }
  }
  return ops;
}

// falas: ["frase do roteiro", ...]; transcricao: { palavras: [{p, prob}] }
function comparar(falas, transcricao) {
  const esperado = normalizar(falas.join(' ').split(/\s+/).filter(Boolean).map((p) => ({ p, prob: 1 })));
  const disse = normalizar((transcricao && transcricao.palavras) || []);
  const problemas = [], avisos = [];
  if (!disse.length) problemas.push('não há fala no áudio');
  else {
    const ops = alinhar(esperado, disse);
    // marca errada costuma vir em pedaços ("Vil" "Print" "Flow"): as sobras coladas nela entram na mesma mensagem
    const usado = new Set();
    ops.forEach((o, k) => {
      if (o.tipo === 'igual' || !o.esp || o.esp.t !== MARCA) return;
      let a = k, b = k;
      while (a > 0 && ops[a - 1].tipo === 'sobra') a--;
      while (b < ops.length - 1 && ops[b + 1].tipo === 'sobra') b++;
      const saiu = ops.slice(a, b + 1).filter((x) => x.dis).map((x) => x.dis.orig).join(' ');
      for (let x = a; x <= b; x++) usado.add(x);
      problemas.push(saiu ? `a marca saiu "${saiu}" (o certo é "Uíl Print Flôu")` : 'a marca WilPrintFlow não aparece na fala');
    });
    ops.forEach((o, k) => {
      if (usado.has(k)) return;
      if (o.tipo === 'troca') problemas.push(`trocou "${o.esp.orig}" por "${o.dis.orig}"`);
      else if (o.tipo === 'falta') problemas.push(`faltou "${o.esp.orig}"`);
      else if (o.tipo === 'sobra') (FUNCIONAIS.has(o.dis.t) ? avisos : problemas).push(`disse "${o.dis.orig}" a mais`);
      else if (o.esp.t !== MARCA && o.dis.prob < PROB_MINIMA) problemas.push(`"${o.dis.orig}" saiu pouco clara`);
    });
  }
  return { aprovado: problemas.length === 0, problemas, avisos };
}

// Um Whisper por vez: cada um ocupa ~2 GB de RAM no PC do Radar
let fila = Promise.resolve();
let emCurso = 0;
function transcrever(url) {
  const tarefa = fila.then(() => transcreverAgora(url));
  fila = tarefa.catch(() => {});
  return tarefa;
}

async function baixar(url, arq) {
  let ultimoErro = null;
  // logo depois de gerar, o CDN às vezes ainda não tem o arquivo (mesmo caso do ia.fonteImagem)
  for (let t = 1; t <= 3; t++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      fs.writeFileSync(arq, Buffer.from(await r.arrayBuffer()));
      return;
    } catch (e) { ultimoErro = e; await new Promise((ok) => setTimeout(ok, 5000 * t)); }
  }
  throw new Error(`não consegui baixar o vídeo (${ultimoErro.message})`);
}

async function transcreverAgora(url) {
  const pasta = path.join(os.tmpdir(), 'radar-fala');
  fs.mkdirSync(pasta, { recursive: true });
  const arq = path.join(pasta, `${crypto.createHash('sha1').update(url).digest('hex').slice(0, 16)}.mp4`);
  try {
    await baixar(url, arq);
    const python = obterConfig('python') || 'python';
    const modelo = obterConfig('revisor_fala_modelo') || 'medium';
    return await new Promise((ok, falha) => execFile(python, [SCRIPT, arq, modelo],
      { timeout: 300000, maxBuffer: 4 * 1024 * 1024, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } },
      (e, stdout, stderr) => {
        const linha = String(stdout || '').trim().split('\n').pop();
        let j = null; try { j = JSON.parse(linha); } catch { j = null; }
        if (j && !j.erro) return ok(j);
        falha(new Error((j && j.erro) || String(stderr || (e && e.message) || 'sem resposta do Whisper').trim().split('\n').pop().slice(0, 200)));
      }));
  } finally { try { fs.unlinkSync(arq); } catch { /* já apagado */ } }
}

// Confere a fala de um vídeo. Falhou a conferência (sem Python, sem vídeo...) = NÃO aprovado: só publica conferido.
async function revisar(falas, videoUrl) {
  const esperado = (falas || []).join(' ').trim();
  const base = { aprovado: false, conferido: false, avisos: [], esperado, disse: '' };
  if (!esperado) return { ...base, problemas: ['o episódio não tem fala roteirizada para conferir'] };
  if (!videoUrl) return { ...base, problemas: ['o vídeo não tem endereço'] };
  const t0 = Date.now();
  emCurso++;
  try {
    const tr = await transcrever(videoUrl);
    return { ...comparar(falas, tr), conferido: true, esperado, disse: tr.texto || '', ms: Date.now() - t0 };
  } catch (e) {
    return { ...base, problemas: [`não consegui ouvir o vídeo: ${e.message}`], ms: Date.now() - t0 };
  } finally { emCurso--; }
}

const estado = () => ({ revisando: emCurso > 0 });

module.exports = { revisar, comparar, normalizar, estado };
