'use strict';
// ============================================================
// Orçamento de créditos Higgsfield: gastar o pacote do mês até a renovação,
// sem acabar antes nem sobrar crédito parado (pedido do Isaac, 18/09/2026).
//
// Regra: o vídeo diário é sagrado. Reservamos o custo dele para cada dia que
// ainda falta até a renovação; o que passa disso é o que pode ser gasto hoje
// com extras (Reel destaque de 12 s, testes, refações).
//   disponivel_hoje = saldo − (dias_restantes − 1) × custo_do_video_diario − reserva_minima
// ============================================================
const { obterConfig, definirConfig } = require('./db');

const PADRAO = { dia_renovacao: 15, custo_diario: 14, reserva_min: 30 };

function num(chave, padrao) {
  const v = Number(obterConfig(`orcamento_${chave}`));
  return Number.isFinite(v) && v > 0 ? v : padrao;
}

// Dias que ainda contam com o vídeo diário: hoje + os que faltam até a véspera da renovação
function diasAteRenovacao(agora = new Date()) {
  const dia = num('dia_renovacao', PADRAO.dia_renovacao);
  const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
  let proxima = new Date(hoje.getFullYear(), hoje.getMonth(), dia);
  if (proxima <= hoje) proxima = new Date(hoje.getFullYear(), hoje.getMonth() + 1, dia);
  return Math.max(1, Math.round((proxima - hoje) / 86400000));
}

// Situação do orçamento agora (saldo vem da Higgsfield; se ela não responder, devolve saldo null)
async function estado(hfMcp) {
  let saldo = null;
  try { saldo = (await hfMcp.saldo()).creditos; } catch { saldo = null; }
  const dias = diasAteRenovacao();
  const custoDiario = num('custo_diario', PADRAO.custo_diario);
  const reserva = num('reserva_min', PADRAO.reserva_min);
  const reservaDiarios = (dias - 1) * custoDiario;
  const disponivel = saldo === null ? null : Math.max(0, saldo - reservaDiarios - reserva);
  return {
    saldo, dias_ate_renovacao: dias, dia_renovacao: num('dia_renovacao', PADRAO.dia_renovacao),
    custo_diario: custoDiario, reserva_minima: reserva, reservado_para_diarios: reservaDiarios,
    disponivel_hoje: disponivel, media_por_dia: saldo === null ? null : Math.floor(saldo / dias),
  };
}

// Pode gastar `custo` agora? `ehDiario` = é o próprio vídeo diário (usa a reserva dele).
async function checar(hfMcp, custo, { ehDiario = false } = {}) {
  const e = await estado(hfMcp);
  if (e.saldo === null) return { ok: true, motivo: 'saldo indisponível: seguiu sem travar', ...e };
  // A reserva mínima segura só os extras: o vídeo diário pode usar o saldo até o fim
  const teto = ehDiario ? e.saldo : e.disponivel_hoje;
  if (custo > teto) {
    return {
      ok: false,
      motivo: ehDiario
        ? `saldo ${e.saldo} não cobre o vídeo diário (${custo} créditos)`
        : `custo ${custo} acima do disponível de hoje (${teto}): o saldo ${e.saldo} está reservado para ${e.dias_ate_renovacao - 1} vídeos diários até a renovação (dia ${e.dia_renovacao})`,
      teto, ...e,
    };
  }
  return { ok: true, teto, ...e };
}

// Depois de gastar, guarda quanto saiu no dia (só para o relatório do painel/Telegram)
function registrarGasto(creditos) {
  const hoje = new Date().toISOString().slice(0, 10);
  const chave = `orcamento_gasto_${hoje}`;
  definirConfig(chave, String(Number(obterConfig(chave) || 0) + Number(creditos || 0)));
}
function gastoHoje() {
  return Number(obterConfig(`orcamento_gasto_${new Date().toISOString().slice(0, 10)}`) || 0);
}

module.exports = { estado, checar, registrarGasto, gastoHoje, diasAteRenovacao };
