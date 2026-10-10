'use strict';
// ============================================================
// Carrossel "custo real da peça" (27/09/2026)
// Roteiro montado EM CÓDIGO a partir da calculadora (mesma fórmula do app e do Direct): a IA de imagem só
// desenha, e o supervisor visual confere se cada número saiu exatamente igual ao calculado.
// Loop por lâmina: gerar -> supervisionar -> regenerar com a correção (até 3 tentativas).
// Hierarquia de critérios: texto exato > marca > legibilidade > estética. Teto de créditos por carrossel.
// Resultado: publicação CAROUSEL em RASCUNHO. Nada vai ao ar sem o clique "publicar agora" do Isaac.
// ============================================================
const fs = require('node:fs');
const path = require('node:path');
const { db, agora } = require('./db');
const calcMod = require('./calculadora');

const FORMATO = '4:5'; // único formato retrato aceito no carrossel do Instagram (entre 4:5 e 1,91:1)
const MAX_TENTATIVAS = 3;
const TETO_CREDITOS_PADRAO = 40; // ~2 créditos por imagem em qualidade alta
const CREDITOS_POR_IMAGEM = 2;
const HASHTAGS = '#impressao3d #impressora3d #printfarm #3dprintingbrasil #maker3d #precificacao #empreendedorismo';

function migrar() {
  db.exec(`CREATE TABLE IF NOT EXISTS carrosseis (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    tema           TEXT NOT NULL,
    entradas       TEXT,                 -- json: peso_g, horas e o que mais o Isaac informar
    status         TEXT NOT NULL,        -- GERANDO | PRONTO | REVISAR | ERRO | CANCELADO
    laminas        TEXT,                 -- json: [{ n, textos, prompt, url, job_id, tentativas, supervisao, reprovada }]
    legenda        TEXT,
    publicacao_id  INTEGER REFERENCES publicacoes(id) ON DELETE SET NULL,
    creditos       INTEGER NOT NULL DEFAULT 0,
    erro           TEXT,
    relatorio      TEXT,
    criado_em      TEXT NOT NULL,
    atualizado_em  TEXT NOT NULL
  )`);
  const pub = db.prepare('PRAGMA table_info(publicacoes)').all().map((c) => c.name);
  if (!pub.includes('imagens')) db.exec('ALTER TABLE publicacoes ADD COLUMN imagens TEXT'); // json com as URLs das lâminas, na ordem
}

// ---------------------------------------------------------------
// Roteiro (determinístico)
// ---------------------------------------------------------------
const brl = calcMod.brl;
const fmtNum = (v) => String(v).replace('.', ',');

const ESTILO = (n, total) => `Lâmina ${n} de ${total} de um carrossel do Instagram, formato retrato 4:5 (1080 x 1350 px). `
  + 'Design editorial flat, limpo e moderno, versão CLARA da marca WilPrintFlow: fundo branco ou cinza muito claro, '
  + 'laranja vibrante (#F28C28) como ÚNICA cor de destaque, textos em preto. Tipografia sans-serif grossa, muito grande '
  + 'e legível no celular, alinhada à esquerda, com margens generosas e bastante espaço em branco. '
  + `Faixa preta fina no rodapé com a palavra "WilPrintFlow" em laranja. Contador pequeno "${n}/${total}" no canto superior direito. `
  + 'Escreva SOMENTE os textos indicados entre aspas, exatamente como estão, caractere por caractere, em português do Brasil '
  + '(vírgula decimal, "R$" antes do valor). Nenhum outro texto, número, logotipo ou marca d\'água.';

function roteiroCustoPeca(entradasBrutas = {}) {
  const entradas = { peso_g: 100, horas: 4, ...entradasBrutas };
  const r = calcMod.calcular(entradas);
  const e = r.entradas;
  const g = fmtNum(Number(e.peso_g));
  const h = fmtNum(Number(e.horas));
  const hTxt = `${h} ${Number(e.horas) === 1 ? 'hora' : 'horas'}`;
  const bases = [
    { destaque: `Sua peça de ${g} g custa ${brl(r.filamento)}?`, apoio: 'Arrasta pro lado. A conta de verdade é outra.',
      visual: 'À direita, uma pequena peça impressa em 3D na cor laranja (um vaso geométrico facetado), com sombra suave, sem nenhum número ou texto nela.' },
    { destaque: brl(r.filamento), apoio: 'é só o filamento', detalhe: `${g} g a ${brl(e.preco_kg)} o quilo`,
      visual: 'Ilustração minimalista de um carretel de filamento laranja no canto inferior direito, sem texto.' },
    { destaque: `+ ${brl(r.purga)}`, apoio: 'de purga e desperdício', detalhe: `${fmtNum(e.purga_pct)}% vira purga, teste e sobra`,
      visual: 'Ilustração minimalista de pequenos fios de filamento descartados, em laranja e cinza, no canto inferior direito, sem texto.' },
    { destaque: `+ ${brl(r.energia)}`, apoio: 'de energia', detalhe: `${hTxt} a ${fmtNum(e.watts)} W`,
      visual: 'Ícone minimalista de um raio laranja no canto inferior direito, sem texto.' },
    { destaque: `+ ${brl(r.maquina)}`, apoio: 'de máquina', detalhe: `Bico, mesa e correias se gastam: ${brl(e.custo_hora_maquina)} por hora`,
      visual: 'Ilustração minimalista de uma impressora 3D de mesa, em traço preto com detalhes laranja, no canto inferior direito, sem texto.' },
    { destaque: `+ ${brl(r.falha)}`, apoio: 'de falhas', detalhe: `${fmtNum(e.falha_pct)}% das impressões dão errado`,
      visual: 'Ilustração minimalista de uma impressão 3D que falhou (fios emaranhados tipo espaguete) em laranja, no canto inferior direito, sem texto.' },
    { destaque: `Custo real: ${brl(r.real)}`, apoio: `${r.diff_pct}% a mais do que só o filamento`, detalhe: `Com ${fmtNum(e.margem_pct)}% de margem, o preço é ${brl(r.venda)}`,
      visual: 'O valor principal fica dentro de um bloco laranja com texto branco, para ser o elemento mais forte da lâmina. Sem ilustração.' },
    { destaque: 'Calcule a sua peça', apoio: 'Grátis, em 30 segundos, sem cadastro', detalhe: 'Link na bio',
      visual: 'Ilustração minimalista de um celular mostrando uma calculadora com a tela em branco e laranja, sem números nem texto na tela.' },
  ];
  const total = bases.length;
  const laminas = bases.map((b, i) => {
    const n = i + 1;
    const textos = [b.destaque, b.apoio, b.detalhe].filter(Boolean);
    const blocos = [
      `Texto principal, o maior da lâmina: "${b.destaque}".`,
      `Logo abaixo, em tamanho médio: "${b.apoio}".`,
      b.detalhe ? `Mais abaixo, em tamanho menor e cinza escuro: "${b.detalhe}".` : '',
    ].filter(Boolean).join(' ');
    return { n, textos, prompt: `${ESTILO(n, total)} ${blocos} ${b.visual}` };
  });
  const legenda = [
    `Sua peça de ${g} g custa ${brl(r.filamento)}? Só se você não contar a sua própria impressora.`,
    '',
    'A conta que quase ninguém faz:',
    `• Filamento: ${brl(r.filamento)}`,
    `• Purga e desperdício (${fmtNum(e.purga_pct)}%): ${brl(r.purga)}`,
    `• Energia (${hTxt} a ${fmtNum(e.watts)} W): ${brl(r.energia)}`,
    `• Máquina (desgaste de ${brl(e.custo_hora_maquina)} por hora): ${brl(r.maquina)}`,
    `• Falhas (${fmtNum(e.falha_pct)}%): ${brl(r.falha)}`,
    '',
    `Custo real: ${brl(r.real)}. ${r.diff_pct}% a mais do que só o filamento. Com ${fmtNum(e.margem_pct)}% de margem, o preço certo é ${brl(r.venda)}.`,
    '',
    'Quer fazer a conta da sua peça? A calculadora do WilPrintFlow é grátis, leva 30 segundos e não pede cadastro. Link na bio.',
    '',
    'Salva pra consultar na hora de orçar. 📌',
    '',
    HASHTAGS,
  ].join('\n');
  return { tema: `custo real de uma peça de ${g} g em ${hTxt}`, entradas: e, calc: r, laminas, legenda };
}

// Toda quantia em R$ do texto precisa ser um valor calculado ou uma entrada da conta (preço do quilo, custo/hora).
function conferirValores(texto, roteiro) {
  const { calc, entradas } = roteiro;
  const permitidos = [calc.filamento, calc.purga, calc.energia, calc.maquina, calc.falha, calc.real, calc.venda,
    Number(entradas.preco_kg), Number(entradas.custo_hora_maquina), Number(entradas.tarifa_kwh)];
  const divergentes = [];
  for (const m of String(texto).matchAll(/R\$\s?([\d.,]+)/g)) {
    const v = calcMod.numero(m[1]);
    if (v === null || !permitidos.some((p) => Math.abs(p - v) < 0.015)) divergentes.push(m[0]);
  }
  return { ok: divergentes.length === 0, divergentes };
}

// ---------------------------------------------------------------
// Estado
// ---------------------------------------------------------------
const ler = (id) => {
  const c = db.prepare('SELECT * FROM carrosseis WHERE id=?').get(Number(id));
  if (!c) return null;
  return { ...c, entradas: JSON.parse(c.entradas || '{}'), laminas: JSON.parse(c.laminas || '[]') };
};
const listar = (limite = 20) => db.prepare('SELECT id FROM carrosseis ORDER BY id DESC LIMIT ?').all(limite).map((x) => ler(x.id));
function salvar(id, campos) {
  const sets = []; const vals = [];
  for (const [k, v] of Object.entries(campos)) { sets.push(`${k}=?`); vals.push(typeof v === 'object' && v !== null ? JSON.stringify(v) : v); }
  sets.push('atualizado_em=?'); vals.push(agora(), Number(id));
  db.prepare(`UPDATE carrosseis SET ${sets.join(', ')} WHERE id=?`).run(...vals);
}

// Servidor caiu no meio da geração: a execução não volta sozinha (evita gastar crédito duas vezes).
function sanear() {
  db.prepare("UPDATE carrosseis SET status='ERRO', erro='Servidor reiniciado durante a geração; gere de novo.', atualizado_em=? WHERE status='GERANDO'").run(agora());
}

function criar({ peso_g, horas, preco_kg, watts, tarifa_kwh, custo_hora_maquina, purga_pct, falha_pct, margem_pct, teto_creditos } = {}) {
  const brutas = { peso_g, horas, preco_kg, watts, tarifa_kwh, custo_hora_maquina, purga_pct, falha_pct, margem_pct };
  const entradas = {};
  for (const [k, v] of Object.entries(brutas)) {
    if (v === undefined || v === null || v === '') continue;
    const n = calcMod.numero(v);
    if (n === null || n < 0) throw new Error(`Valor inválido para ${k}: ${v}`);
    entradas[k] = n;
  }
  if (entradas.peso_g !== undefined && !(entradas.peso_g > 0)) throw new Error('Peso precisa ser maior que zero.');
  if (entradas.horas !== undefined && !(entradas.horas > 0)) throw new Error('Horas precisam ser maiores que zero.');
  const emAndamento = db.prepare("SELECT id FROM carrosseis WHERE status='GERANDO'").get();
  if (emAndamento) throw new Error(`O carrossel #${emAndamento.id} ainda está sendo gerado; espere terminar.`);
  const rot = roteiroCustoPeca(entradas);
  const teto = Math.max(CREDITOS_POR_IMAGEM * rot.laminas.length, Number(teto_creditos) || TETO_CREDITOS_PADRAO);
  const laminas = rot.laminas.map((l) => ({ ...l, url: null, job_id: null, tentativas: 0, supervisao: null, reprovada: false }));
  const r = db.prepare(`INSERT INTO carrosseis(tema, entradas, status, laminas, legenda, creditos, criado_em, atualizado_em)
    VALUES(?,?,?,?,?,0,?,?)`).run(rot.tema, JSON.stringify({ ...rot.entradas, teto_creditos: teto }), 'GERANDO', JSON.stringify(laminas), rot.legenda, agora(), agora());
  return ler(r.lastInsertRowid);
}

// ---------------------------------------------------------------
// Geração (trabalhador -> supervisor, por lâmina)
// deps injetáveis para teste: { hf: { gerarImagem }, ia: { disponivel, supervisionarQuadro } }
// ---------------------------------------------------------------
async function gerar(id, deps = {}) {
  const hf = deps.hf || require('./higgsfield_mcp');
  const ia = deps.ia || require('./ia');
  const c = ler(id);
  if (!c) throw new Error(`Carrossel #${id} não encontrado`);
  const rot = roteiroCustoPeca(c.entradas);
  const teto = Number(c.entradas.teto_creditos) || TETO_CREDITOS_PADRAO;
  const laminas = c.laminas;
  let creditos = c.creditos || 0;
  let referencia = null; // job da capa aprovada: mantém o mesmo layout nas demais lâminas
  const supervisorLigado = ia.disponivel();

  // Guarda da legenda antes de gastar qualquer crédito
  const confLeg = conferirValores(c.legenda, rot);
  if (!confLeg.ok) { salvar(id, { status: 'ERRO', erro: `Legenda com valor fora da conta: ${confLeg.divergentes.join(', ')}` }); return ler(id); }

  try {
    for (const l of laminas) {
      if (l.url && !l.reprovada) { if (!referencia && l.job_id) referencia = l.job_id; continue; }
      let prompt = l.prompt;
      let melhor = null;
      for (let t = 1; t <= MAX_TENTATIVAS; t++) {
        if (creditos + CREDITOS_POR_IMAGEM > teto) throw new Error(`Teto de ${teto} créditos atingido na lâmina ${l.n}. Nada foi publicado.`);
        let img;
        try {
          img = await hf.gerarImagem({ prompt, aspecto: FORMATO, qualidade: 'high', referencias: referencia ? [referencia] : [] });
        } catch (e) {
          if (!referencia) throw e;
          // A referência às vezes é recusada; tenta sem ela antes de desistir da lâmina
          img = await hf.gerarImagem({ prompt, aspecto: FORMATO, qualidade: 'high' });
        }
        creditos += CREDITOS_POR_IMAGEM;
        l.tentativas = t;
        let sup = { aprovado: true, nota: null, problemas: ['supervisor indisponível: revise o texto das lâminas antes de publicar'], sugestao: '', descricao: '' };
        let supFalhou = false;
        if (supervisorLigado) {
          // Falha do supervisor não derruba o carrossel (em 09/10/2026 derrubou na lâmina 6 com 12 créditos gastos):
          // a lâmina fica para revisão humana e não gasta outra tentativa
          try { sup = await ia.supervisionarQuadro({ imagemUrl: img.url, promptOriginal: prompt, tema: rot.tema, versaoClara: true, tipo: 'lamina', formato: FORMATO, textosExatos: l.textos }); }
          catch (e) { supFalhou = true; sup = { aprovado: false, nota: null, problemas: [`supervisor falhou (${e.message}): confira os números desta lâmina`], sugestao: '', descricao: '' }; }
        }
        const tentativa = { url: img.url, job_id: img.job_id, supervisao: sup };
        if (!melhor || (sup.aprovado && !melhor.supervisao.aprovado) || ((sup.nota || 0) > (melhor.supervisao.nota || 0) && sup.aprovado === melhor.supervisao.aprovado)) melhor = tentativa;
        salvar(id, { laminas: laminas.map((x) => (x.n === l.n ? { ...x, url: melhor.url, job_id: melhor.job_id, supervisao: melhor.supervisao } : x)), creditos });
        if (sup.aprovado || supFalhou) break;
        prompt = `${l.prompt} CORREÇÃO OBRIGATÓRIA desta vez: ${sup.sugestao || (sup.problemas || []).join('; ')}`;
      }
      l.url = melhor.url; l.job_id = melhor.job_id; l.supervisao = melhor.supervisao;
      l.reprovada = !melhor.supervisao.aprovado;
      if (!referencia && !l.reprovada) referencia = l.job_id;
      salvar(id, { laminas, creditos });
    }
  } catch (e) {
    salvar(id, { status: 'ERRO', erro: String(e.message).slice(0, 500), laminas, creditos });
    return ler(id);
  }

  const reprovadas = laminas.filter((l) => l.reprovada).map((l) => l.n);
  const status = reprovadas.length || !supervisorLigado ? 'REVISAR' : 'PRONTO';
  const imagens = laminas.map((l) => l.url);
  const pub = db.prepare(`INSERT INTO publicacoes(tipo, imagem_url, imagens, legenda, status, criado_em, atualizado_em)
    VALUES('CAROUSEL',?,?,?,'RASCUNHO',?,?)`).run(imagens[0], JSON.stringify(imagens), c.legenda, agora(), agora());
  const relatorio = escreverRelatorio({ ...c, laminas, creditos, status, publicacao_id: Number(pub.lastInsertRowid) }, rot, reprovadas);
  salvar(id, { status, laminas, creditos, publicacao_id: Number(pub.lastInsertRowid), relatorio,
    erro: reprovadas.length ? `Lâminas reprovadas pelo supervisor após ${MAX_TENTATIVAS} tentativas: ${reprovadas.join(', ')}. Revise antes de publicar.` : null });
  return ler(id);
}

function escreverRelatorio(c, rot, reprovadas) {
  try {
    const dir = path.join(__dirname, '..', 'relatorios');
    fs.mkdirSync(dir, { recursive: true });
    const arq = path.join(dir, `carrossel-${c.id}-peca-${String(rot.entradas.peso_g).replace('.', '_')}g.md`);
    const linhas = [
      `# Carrossel #${c.id} — ${rot.tema}`, '',
      `Status: ${c.status} · créditos usados: ${c.creditos} · publicação #${c.publicacao_id} (RASCUNHO)`,
      reprovadas.length ? `\n**Atenção:** lâminas ${reprovadas.join(', ')} não passaram no supervisor. Revise antes de publicar.` : '', '',
      '## Conta (calculadora do app)', '',
      `Filamento ${brl(rot.calc.filamento)} · purga ${brl(rot.calc.purga)} · energia ${brl(rot.calc.energia)} · máquina ${brl(rot.calc.maquina)} · falhas ${brl(rot.calc.falha)}`,
      `Custo real ${brl(rot.calc.real)} (${rot.calc.diff_pct}% a mais) · venda com ${rot.entradas.margem_pct}% de margem ${brl(rot.calc.venda)}`, '',
      '## Lâminas', '',
      ...c.laminas.map((l) => `${l.n}. ${l.textos.join(' / ')}\n   - ${l.url || '(sem imagem)'}\n   - tentativas ${l.tentativas} · supervisor: ${l.supervisao ? `${l.supervisao.aprovado ? 'aprovado' : 'REPROVADO'} nota ${l.supervisao.nota ?? '?'}${(l.supervisao.problemas || []).length ? ` · ${(l.supervisao.problemas || []).join('; ')}` : ''}` : '—'}`),
      '', '## Legenda', '', rot.legenda, '',
    ];
    fs.writeFileSync(arq, linhas.join('\n'), 'utf8');
    return path.relative(path.join(__dirname, '..'), arq);
  } catch { return null; }
}

module.exports = { migrar, roteiroCustoPeca, conferirValores, criar, gerar, ler, listar, sanear, FORMATO, MAX_TENTATIVAS, TETO_CREDITOS_PADRAO };
