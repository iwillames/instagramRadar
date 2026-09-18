'use strict';
// ============================================================
// Ponte com a extensão do Chrome do agente (extensao/): fila de comandos com
// long-poll. A extensão pede o próximo comando, executa na aba do Instagram e
// devolve o resultado. Substitui o protocolo de depuração (que o Instagram
// detecta e responde com reCAPTCHA).
// ============================================================
const crypto = require('node:crypto');

const fila = [];               // comandos aguardando a extensão
const pendentes = new Map();   // id -> { resolve, reject, timer }
let esperando = null;          // resolve do long-poll em aberto
let ultimoPing = 0;            // último contato da extensão

function ativa() { return Date.now() - ultimoPing < 90000; }
function marcarContato() { ultimoPing = Date.now(); }

// A extensão chama GET /api/ponte/proximo; responde na hora se houver comando, senão espera até `esperaMs`
function proximo(esperaMs = 25000) {
  marcarContato();
  if (fila.length) return Promise.resolve(fila.shift());
  return new Promise((resolve) => {
    if (esperando) esperando(null); // só um poll por vez
    esperando = resolve;
    setTimeout(() => { if (esperando === resolve) { esperando = null; resolve(null); } }, esperaMs);
  });
}

function resultado({ id, ok, dados, erro }) {
  marcarContato();
  const p = pendentes.get(id);
  if (!p) return false;
  pendentes.delete(id);
  clearTimeout(p.timer);
  if (ok) p.resolve(dados); else p.reject(new Error(erro || 'falha na extensão'));
  return true;
}

// Enfileira um comando e espera o resultado
function executar(tipo, args = {}, { timeoutMs = 90000 } = {}) {
  const cmd = { id: crypto.randomUUID(), tipo, args };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendentes.delete(cmd.id);
      const i = fila.indexOf(cmd); if (i >= 0) fila.splice(i, 1);
      reject(new Error(`A extensão do Chrome não respondeu ao comando "${tipo}" em ${Math.round(timeoutMs / 1000)} s${ativa() ? '' : ' (extensão não está conectada ao Radar)'}`));
    }, timeoutMs);
    pendentes.set(cmd.id, { resolve, reject, timer });
    if (esperando) { const r = esperando; esperando = null; r(cmd); }
    else fila.push(cmd);
  });
}

function estado() {
  return { ativa: ativa(), ultimo_contato: ultimoPing ? new Date(ultimoPing).toISOString() : null, fila: fila.length, pendentes: pendentes.size };
}

module.exports = { proximo, resultado, executar, estado, ativa };
