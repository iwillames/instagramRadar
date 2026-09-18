'use strict';
// ============================================================
// Grafo: sequência de nós, cada um um loop trabalhador -> supervisor
//   nó = { id, titulo, executar(ctx, {rodada, correcao}) -> saída,
//          verificar?(ctx, saída) -> { aprovado, problemas[], sugestao, nota? },
//          maxRodadas (padrão 2), aoEstourar: 'parar' | 'seguir' (usa a melhor saída) }
// A execução é persistida em grafo_execucoes (estado nó a nó) e logada em agente_log.
// Sem verificar(): o nó é aceito na primeira rodada (etapas puramente mecânicas).
// ============================================================
const { db, agora } = require('./db');

function registrar(nivel, texto) {
  db.prepare('INSERT INTO agente_log(nivel, ciclo, texto, criado_em) VALUES(?,?,?,?)').run(nivel, 'grafo', String(texto).slice(0, 500), agora());
  (nivel === 'erro' ? console.error : console.log)(`[grafo] ${texto}`);
}

function salvar(id, campos) {
  const sets = Object.keys(campos).map((k) => `${k}=?`).join(', ');
  db.prepare(`UPDATE grafo_execucoes SET ${sets}, atualizado_em=? WHERE id=?`).run(...Object.values(campos).map((v) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : v)), agora(), id);
}

function obter(id) {
  const r = db.prepare('SELECT * FROM grafo_execucoes WHERE id=?').get(Number(id));
  if (!r) return null;
  return { ...r, entrada: parse(r.entrada), estado: parse(r.estado) };
}
function listar(limite = 20) {
  return db.prepare('SELECT * FROM grafo_execucoes ORDER BY id DESC LIMIT ?').all(limite).map((r) => ({ ...r, entrada: parse(r.entrada), estado: parse(r.estado) }));
}
const parse = (t) => { try { return t ? JSON.parse(t) : null; } catch { return null; } };

const emExecucao = new Map(); // id -> { cancelar: bool }

// Executa o grafo em segundo plano; devolve o id da execução na hora
function iniciar({ nome, nos, entrada = {}, contextoInicial = {} }) {
  const r = db.prepare('INSERT INTO grafo_execucoes(grafo, status, entrada, estado, criado_em, atualizado_em) VALUES(?,?,?,?,?,?)')
    .run(nome, 'EXECUTANDO', JSON.stringify(entrada), JSON.stringify({ nos: nos.map((n) => ({ id: n.id, titulo: n.titulo, status: 'PENDENTE', rodadas: 0 })) }), agora(), agora());
  const id = Number(r.lastInsertRowid);
  emExecucao.set(id, { cancelar: false });
  executar(id, { nome, nos, entrada, contextoInicial }).catch((e) => registrar('erro', `execução #${id} abortou: ${e.message}`));
  return id;
}

async function executar(id, { nome, nos, entrada, contextoInicial }) {
  const ctx = { ...contextoInicial, entrada, execucaoId: id };
  const estado = { nos: nos.map((n) => ({ id: n.id, titulo: n.titulo, status: 'PENDENTE', rodadas: 0 })) };
  registrar('info', `#${id} ${nome}: iniciado (${nos.length} nós)`);
  try {
    for (let i = 0; i < nos.length; i++) {
      const no = nos[i]; const e = estado.nos[i];
      if (emExecucao.get(id) && emExecucao.get(id).cancelar) { e.status = 'CANCELADO'; salvar(id, { status: 'CANCELADO', estado, no_atual: no.id }); registrar('aviso', `#${id} cancelado no nó ${no.id}`); return; }
      e.status = 'EXECUTANDO'; e.inicio = agora();
      salvar(id, { no_atual: no.id, estado });
      const max = no.maxRodadas || 2;
      let saida = null; let melhor = null; let melhorNota = -Infinity; let correcao = ''; let verif = null; let aprovado = false;
      for (let rodada = 1; rodada <= max; rodada++) {
        e.rodadas = rodada;
        try { saida = await no.executar(ctx, { rodada, correcao }); }
        catch (err) { e.status = 'ERRO'; e.erro = err.message; e.fim = agora(); salvar(id, { status: 'ERRO', estado, erro: `${no.id}: ${err.message}` }); registrar('erro', `#${id} nó ${no.id} falhou: ${err.message}`); return; }
        if (!no.verificar) { aprovado = true; melhor = saida; break; }
        try { verif = await no.verificar(ctx, saida); }
        catch (err) { registrar('aviso', `#${id} nó ${no.id}: supervisor indisponível (${err.message}); aceitando a saída`); aprovado = true; melhor = saida; break; }
        e.verificacao = verif;
        const nota = typeof verif.nota === 'number' ? verif.nota : (verif.aprovado ? 10 : 0);
        if (nota > melhorNota) { melhorNota = nota; melhor = saida; }
        registrar(verif.aprovado ? 'info' : 'aviso', `#${id} nó ${no.id} rodada ${rodada}: ${verif.aprovado ? 'APROVADO' : 'reprovado'}${typeof verif.nota === 'number' ? ` · nota ${verif.nota}/10` : ''}${verif.problemas && verif.problemas.length ? ` · ${verif.problemas.join('; ').slice(0, 200)}` : ''}`);
        if (verif.aprovado) { aprovado = true; melhor = saida; break; }
        correcao = [verif.sugestao, ...(verif.problemas || [])].filter(Boolean).join('; ');
        salvar(id, { estado });
      }
      if (!aprovado && (no.aoEstourar || 'parar') === 'parar') {
        e.status = 'REPROVADO'; e.fim = agora();
        salvar(id, { status: 'ERRO', estado, erro: `${no.id}: reprovado ${max}x pelo supervisor${verif ? ` — ${verif.sugestao || (verif.problemas || []).join('; ')}` : ''}` });
        registrar('erro', `#${id} parou: nó ${no.id} reprovado ${max}x`);
        return;
      }
      e.status = aprovado ? 'OK' : 'SEGUIU_COM_MELHOR'; e.fim = agora();
      e.saida = resumirSaida(melhor);
      ctx[no.id] = melhor;
      salvar(id, { estado });
    }
    estado.resultado = ctx.resultado || null;
    salvar(id, { status: 'CONCLUIDO', estado, no_atual: null });
    registrar('info', `#${id} ${nome}: CONCLUÍDO`);
  } finally { emExecucao.delete(id); }
}

// Guarda no estado uma versão enxuta da saída (sem prompts gigantes)
function resumirSaida(s) {
  if (s === null || s === undefined) return null;
  if (typeof s !== 'object') return s;
  const out = {};
  for (const [k, v] of Object.entries(s)) out[k] = typeof v === 'string' && v.length > 400 ? `${v.slice(0, 400)}…` : v;
  return out;
}

function cancelar(id) { const r = emExecucao.get(Number(id)); if (r) r.cancelar = true; return Boolean(r); }
function ativas() { return [...emExecucao.keys()]; }

module.exports = { iniciar, obter, listar, cancelar, ativas, registrar };
