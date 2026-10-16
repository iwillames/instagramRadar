'use strict';
// ============================================================
// Trials e assinaturas do app WilPrintFlow, no topo da Visão geral (16/10/2026, pedido do Isaac).
// O Radar lê só TOTAIS na edge function `radar-metricas` do app (Lovable/Supabase), protegida pelo
// segredo RADAR_METRICAS_TOKEN de lá = `app_metricas_token` daqui (tela Configurações). Nenhum dado
// pessoal trafega: a função devolve contagens agrupadas, trials por dia e cadastros por dia.
// Regras de leitura (conferidas no stripe-webhook do app em 16/10/2026):
//  - assinatura paga = status 'active' COM assinatura no Stripe; 'active' sem Stripe (conta interna ou
//    cortesia) aparece à parte e não infla o número;
//  - trial vencido continua com status 'trial' (só o trial_end passou); 'expired' = assinatura encerrada;
//  - com Stripe e status fora de active/trial/expired (past_due, unpaid, incomplete) = pagamento com problema.
// ============================================================
const { obterConfig, definirConfig, agora } = require('./db');
const funilMod = require('./funil');

const URL_PADRAO = 'https://ukormfbgbtyvezucymug.supabase.co/functions/v1/radar-metricas';
const INTERVALO_MIN = Number(process.env.APP_METRICAS_INTERVALO_MIN || 30);
const VELHO_MIN = 180; // leitura mais velha que isso deixa o indicador em alerta

const url = () => obterConfig('app_metricas_url') || process.env.APP_METRICAS_URL || URL_PADRAO;
const token = () => obterConfig('app_metricas_token') || process.env.APP_METRICAS_TOKEN || '';
const configurado = () => Boolean(token());
const lerJson = (chave) => { try { return JSON.parse(obterConfig(chave) || 'null'); } catch { return null; } };

// Dia civil de São Paulo (AAAA-MM-DD), o mesmo fuso que a função usa para agrupar.
const diaSP = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
function somaPeriodo(porDia, dias) {
  const desde = diaSP(new Date(Date.now() - (dias - 1) * 86400000));
  return Object.entries(porDia || {}).reduce((s, [d, n]) => s + (d >= desde ? Number(n) || 0 : 0), 0);
}

function validar(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.assinaturas) || !d.trials_por_dia || typeof d.trials_por_dia !== 'object') {
    throw new Error('O app respondeu num formato inesperado (faltam assinaturas/trials_por_dia)');
  }
  return d;
}

let emAndamento = null;
function atualizar() {
  if (!configurado()) return Promise.reject(new Error('Falta a senha do app: Configurações → App WilPrintFlow'));
  if (emAndamento) return emAndamento;
  emAndamento = (async () => {
    try {
      const r = await fetch(url(), { headers: { 'x-radar-token': token() }, signal: AbortSignal.timeout(20000) });
      let j = null; try { j = JSON.parse(await r.text()); } catch { j = null; }
      if (r.status === 401) throw new Error('O app recusou a senha (401): ela precisa ser igual nos dois lados');
      if (r.status === 503) throw new Error('O app ainda não tem o segredo RADAR_METRICAS_TOKEN (503)');
      if (r.status === 404) throw new Error('A função radar-metricas não existe no app (404)');
      if (!r.ok) throw new Error(`O app respondeu HTTP ${r.status}${j && j.error ? `: ${j.error}` : ''}`);
      const dados = validar(j);
      definirConfig('app_metricas_ultimo', JSON.stringify({ dados, obtido_em: agora() }));
      definirConfig('app_metricas_erro', '');
      // O funil passa a usar os cadastros reais; antes dependia de uma sessão do Claude mandar à mão.
      if (dados.cadastros_por_dia && typeof dados.cadastros_por_dia === 'object') funilMod.salvarCadastrosApp(dados.cadastros_por_dia);
      // Versão 2 (16/10/2026): quem está no teste e AUTORIZOU o Direct, só com o @ e o estágio (src/trials.js)
      if (Array.isArray(dados.trials_contato)) {
        try { require('./trials').sincronizar(dados.trials_contato); }
        catch (e) { console.error('[app-metricas] trials_contato:', e.message); }
      }
      return dados;
    } catch (e) {
      const mensagem = e.name === 'TimeoutError' ? 'O app não respondeu em 20 s' : e.message;
      definirConfig('app_metricas_erro', JSON.stringify({ mensagem, em: agora() }));
      throw new Error(mensagem);
    } finally { emAndamento = null; }
  })();
  return emAndamento;
}

function resumo({ dias = 30 } = {}) {
  const ultimo = lerJson('app_metricas_ultimo');
  const base = { configurado: configurado(), dias, erro: lerJson('app_metricas_erro'), obtido_em: ultimo ? ultimo.obtido_em : null };
  if (!ultimo) return { ...base, dados: false };
  const d = ultimo.dados;
  const g = d.assinaturas;
  const soma = (filtro, campo = 'total') => g.filter(filtro).reduce((s, x) => s + (Number(x[campo]) || 0), 0);
  const ehTrial = (x) => x.status === 'trial';
  const paga = (x) => x.status === 'active' && x.tem_stripe;
  const idadeMin = Math.round((Date.now() - Date.parse(ultimo.obtido_em)) / 60000);
  const porPlano = {};
  for (const x of g.filter(paga)) porPlano[x.plano || 'sem plano'] = (porPlano[x.plano || 'sem plano'] || 0) + (Number(x.total) || 0);
  return {
    ...base,
    dados: true,
    idade_min: idadeMin,
    desatualizado: idadeMin > VELHO_MIN,
    gerado_em: d.gerado_em || null,
    trials: {
      iniciados_periodo: somaPeriodo(d.trials_por_dia, dias),
      iniciados_total: Object.values(d.trials_por_dia).reduce((s, n) => s + (Number(n) || 0), 0),
      em_trial_agora: soma(ehTrial, 'trial_vigente'),
      vencidos_sem_assinar: soma(ehTrial) - soma(ehTrial, 'trial_vigente'),
    },
    assinaturas: {
      pagas: soma(paga),
      por_plano: porPlano,
      cancelam_no_fim: soma(paga, 'cancela_no_fim'),
      com_problema: soma((x) => x.tem_stripe && !['active', 'trial', 'expired'].includes(x.status)),
      sem_stripe: soma((x) => x.status === 'active' && !x.tem_stripe),
      encerradas: soma((x) => x.status === 'expired'),
    },
    cadastros: { periodo: somaPeriodo(d.cadastros_por_dia, dias), total: d.usuarios_total ?? null },
  };
}

// Lê o app a cada 30 min (APP_METRICAS_INTERVALO_MIN; 0 desliga). Falha não derruba nada: fica em app_metricas_erro.
function iniciar() {
  if (INTERVALO_MIN <= 0) return;
  const rodar = () => { if (configurado()) atualizar().catch((e) => console.error('[app-metricas]', e.message)); };
  setTimeout(rodar, 20000);
  setInterval(rodar, INTERVALO_MIN * 60000);
}

module.exports = { atualizar, resumo, iniciar, configurado, url, token, URL_PADRAO };
