'use strict';
// ============================================================
// Sala de reunião (17/10/2026, pedido do Isaac: "uma sala de reunião onde as skills e agentes poderão conversar,
// traçar metas e objetivos para eu aprovar as novas decisões e rumos que devemos tomar para vender ainda mais").
// Trabalhador: cada robô fala da sua área, vendo a pauta e o que os outros já disseram (Haiku, uma chamada curta por
// fala); as skills de marketing entram como consultoras; o REI fecha a ata com até 3 propostas.
// Supervisor: chamada separada que reprova proposta sem número da pauta ou que fura regra; o código confere de novo
// (indicador conhecido, alvo na direção certa, configuração da lista permitida e dentro dos limites, % e US$ da pauta).
// Critérios (vence o de cima): (1) segurança da conta e regras do projeto; (2) verdade: número só da pauta;
// (3) mexe no gargalo de vendas; (4) meta medível em código; (5) custo.
// Teto: cada robô propõe uma vez e o supervisor avalia uma vez; reprovada fica no registro (REPROVADA, sem botão).
// O REI não escreve proposta: escolhe até 3 entre as aprovadas (as outras aprovadas ficam ARQUIVADAS).
// O Isaac decide (tela Reunião ou botões no Telegram): aprovar configuração aplica pela salvarCfg ("Configuração
// alterada (reunião #N)"); aprovar tarefa grava em relatorios/tarefas-da-reuniao.md para a próxima sessão do Claude Code.
// Toda segunda 09:00 (depois do GIL, 08:30), pelo botão "Convocar reunião" ou /reuniao no Telegram.
//
// PARTE 2, modelo de negócio (19/10/2026, pedido do Isaac: "quero que eles conversem entre si buscando alternativas e
// melhorias no nosso modelo de negócio, e me gerem relatórios das conversas e decisões planejadas"). Um tema por
// reunião, em rodízio (TEMAS_MODELO; "/reuniao <tema>" escolhe outro). Pauta própria lida em código (como os leads
// precificam hoje, intenções classificadas pelo Jev, resposta por segmento e porte, o app, a oferta, o que o app faz e
// não faz). Três rodadas de conversa: (1) cada robô traz UMA alternativa; (2) debate: cada um responde à ideia de OUTRO,
// pelo nome (apoio / contra / melhoro); (3) os autores das ideias mais criticadas respondem às críticas. O REI fecha
// consensos, divergências, descartes, dados que faltam e até 3 planos de teste; supervisor + código conferem cada plano
// (número só das pautas, nada de preço novo inventado, nada que dependa do Isaac à mão); aprovado vira tarefa.
// RELATÓRIO: ao fim de cada reunião e a cada decisão do Isaac, relatorios/reunioes/reuniao-<id>-<data>.md (as duas
// conversas, decisões planejadas e por quê) e relatorios/reunioes/decisoes-planejadas.md (todas as decisões e em que pé
// estão); o HTML vai ao Telegram como documento e abre em GET /api/reunioes/:id/relatorio. Parte 2 desliga com
// reuniao_modelo = 0. ~US$ 0,08 a parte 1 + ~US$ 0,15 a parte 2 (Haiku).
// ============================================================
const fs = require('fs');
const path = require('path');
const { db, agora, obterConfig, definirConfig } = require('./db');
const gil = require('./gil');
const fontes = require('./fontes');
const appMetricas = require('./app_metricas');
const relatorioSemanal = require('./relatorio_semanal');
const jev = require('./jev');
const ia = require('./ia');
const funilMod = require('./funil');
const { FUNCIONALIDADES } = require('./reels_funcionalidades');
const { FICHAS } = require('./robos');
const corDe = (id) => (FICHAS.find((f) => f.id === id) || {}).cor || (id === 'skills' ? '#4ade80' : '#94a3b8');

let deps = null;   // { agente, telegram }
let emAndamento = null;   // estado da reunião que está acontecendo, para a tela e para a sala do Ao vivo

const um = (sql, ...a) => { try { return db.prepare(sql).get(...a) || {}; } catch { return {}; } };
const todos = (sql, ...a) => { try { return db.prepare(sql).all(...a); } catch { return []; } };
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const arred = (v, c = 2) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10 ** c) / 10 ** c);
const json = (t, padrao) => { try { return t ? JSON.parse(t) : padrao; } catch { return padrao; } };
const diasAtras = (d) => new Date(Date.now() - d * 86400000).toISOString();
const ARQ_TAREFAS = path.join(__dirname, '..', 'relatorios', 'tarefas-da-reuniao.md');
const PASTA_RELATORIOS = path.join(__dirname, '..', 'relatorios', 'reunioes');
const ARQ_DECISOES = path.join(PASTA_RELATORIOS, 'decisoes-planejadas.md');

// ---------------------------------------------------------------
// Indicadores: toda meta aponta para um destes, e o código mede (nunca a IA)
// ---------------------------------------------------------------
const etapaGil = (g, chave) => { const e = (g.etapas || []).find((x) => x.chave === chave); return e ? e.taxa : null; };
const INDICADORES = {
  taxa_resposta: { nome: 'Abordados → responderam (7 dias, %)', melhor: 'maior', ler: (g) => etapaGil(g, 'resposta') },
  taxa_proximo_passo: { nome: 'Responderam → receberam o próximo passo (7 dias, %)', melhor: 'maior', ler: (g) => etapaGil(g, 'proximo_passo') },
  taxa_cadastro: { nome: 'Receberam o link ou clicaram no site → cadastros (7 dias, %)', melhor: 'maior', ler: (g) => etapaGil(g, 'cadastro') },
  taxa_assinatura: { nome: 'Testes → assinaturas pagas (7 dias, %)', melhor: 'maior', ler: (g) => etapaGil(g, 'assinatura') },
  taxa_perfil_site: { nome: 'Visitas ao perfil → cliques no site (7 dias, %)', melhor: 'maior', ler: (g) => etapaGil(g, 'perfil_site') },
  abordados_7d: { nome: 'Leads abordados (7 dias)', melhor: 'maior', ler: (g) => (g.atual ? g.atual.abordados : null) },
  cadastros_7d: { nome: 'Cadastros no app (7 dias)', melhor: 'maior', ler: (g) => (g.atual ? g.atual.cadastros : null) },
  assinaturas_pagas: { nome: 'Assinaturas pagas (total)', melhor: 'maior', ler: (g) => (g.atual ? g.atual.pagas : null) },
  replicas_pendentes: { nome: 'Réplicas esperando o Isaac (agora)', melhor: 'menor', ler: () => um("SELECT COUNT(*) n FROM envios WHERE tipo='resposta' AND status='PENDENTE'").n || 0 },
  custo_ia_7d: { nome: 'Gasto com a API do Claude (7 dias, US$)', melhor: 'menor', ler: () => arred(um("SELECT SUM(custo_usd) c FROM ia_uso WHERE criado_em >= ? AND modelo LIKE 'claude%'", diasAtras(7)).c || 0) },
  // 19/10/2026, para os planos do modelo de negócio (teste grátis)
  em_teste_agora: { nome: 'Pessoas no teste grátis agora', melhor: 'maior', ler: () => { try { const a = appMetricas.resumo({ dias: 7 }); return a.dados ? a.trials.em_trial_agora : null; } catch { return null; } } },
};
function lerIndicadores() {
  const g = gil.analisar();
  return Object.fromEntries(Object.entries(INDICADORES).map(([k, i]) => [k, i.ler(g)]));
}

// ---------------------------------------------------------------
// Configurações que uma proposta aprovada pode mudar sozinha (o resto vira tarefa). Limites = os de segurança do
// projeto: nada de modo, teto de DMs, escada, janelas, intervalo, conta, envio automático de retomada/trial.
// ---------------------------------------------------------------
const CONFIG_PERMITIDA = {
  prospectar_lote: { desc: 'posts analisados por rodada de prospecção', min: 5, max: 15 },
  prospectar_cada_min: { desc: 'minutos entre rodadas de prospecção', min: 60, max: 240 },
  max_fila: { desc: 'máximo de abordagens esperando na fila', min: 20, max: 60 },
  aquecer_horas: { desc: 'horas entre seguir/curtir o lead e mandar a DM', min: 2, max: 24 },
  followup_dias: { desc: 'dias depois da abordagem, para quem NUNCA respondeu, até o segundo toque (curtida + comentário)', min: 2, max: 7 },
  curtir_max_dia: { desc: 'curtidas por dia', min: 10, max: 60 },
  comentar_max_dia: { desc: 'comentários por dia', min: 4, max: 30 },
  seguir_max_dia: { desc: 'perfis seguidos por dia', min: 5, max: 30 },
  retomada_max_dia: { desc: 'retomadas por dia (nascem PENDENTES para o Isaac)', min: 1, max: 8 },
  peso_semana: { desc: 'peso do teto a frio por dia, dom→sáb, 7 números de 0,3 a 1 separados por vírgula', formato: 'peso' },
  retomada_dias_semana: { desc: 'dias da retomada, 0=dom … 6=sáb, separados por vírgula', formato: 'dias' },
  abertura: { desc: 'abertura das DMs a frio (A = dor primeiro, B = pergunta primeiro)', valores: ['A', 'B'] },
  teste_ab: { desc: 'teste A/B de abertura (1 liga, 0 desliga)', valores: ['0', '1'] },
  // video_diario_lara saiu em 19/10/2026: desde 17/10 o diário é só da Lara por decisão do Isaac, e 0 viraria "só BICO"
};
function validarConfig(chave, valor) {
  const c = CONFIG_PERMITIDA[chave];
  if (!c) return `a chave "${chave}" não está na lista de configurações permitidas (vira tarefa)`;
  const v = String(valor ?? '').trim();
  if (c.valores) return c.valores.includes(v) ? null : `${chave} aceita só ${c.valores.join(' ou ')}`;
  if (c.formato === 'peso') {
    const p = v.split(',').map(Number);
    return p.length === 7 && p.every((x) => Number.isFinite(x) && x >= 0.3 && x <= 1) ? null : 'peso_semana: 7 números de 0,3 a 1 (o peso nunca passa de 1)';
  }
  if (c.formato === 'dias') return /^[0-6](,[0-6])*$/.test(v) ? null : 'retomada_dias_semana: dias de 0 a 6 separados por vírgula';
  const n = Number(v);
  if (!Number.isInteger(n)) return `${chave} precisa de um número inteiro`;
  return n >= c.min && n <= c.max ? null : `${chave} vai de ${c.min} a ${c.max}`;
}

// ---------------------------------------------------------------
// Pauta: tudo que os robôs podem citar, lido em código agora
// ---------------------------------------------------------------
function faixaHora(h) { return h < 9 ? 'antes das 9' : h < 12 ? '09–12' : h < 15 ? '12–15' : h < 18 ? '15–18' : '18 em diante'; }
function respostaPor(campo) {
  // abordagens dos últimos 30 dias e se o lead respondeu depois delas (hora e dia de São Paulo)
  const linhas = todos(`SELECT CAST(strftime(?, enviado_em, '-3 hours') AS INTEGER) k, COUNT(*) n,
      SUM(EXISTS (SELECT 1 FROM lead_historico h WHERE h.lead_id=e.lead_id AND h.tipo='resposta' AND h.criado_em >= e.enviado_em)) r
    FROM envios e WHERE tipo='abordagem' AND status='ENVIADO' AND enviado_em >= ? GROUP BY k`, campo, diasAtras(30));
  const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const grupos = {};
  for (const l of linhas) {
    const nome = campo === '%H' ? faixaHora(l.k) : DIAS[l.k];
    const gr = (grupos[nome] ||= { quando: nome, abordados: 0, responderam: 0 });
    gr.abordados += l.n; gr.responderam += l.r || 0;
  }
  return Object.values(grupos).map((x) => ({ ...x, taxa: pct(x.responderam, x.abordados) }));
}
function decisoesAnteriores(ind) {
  return todos("SELECT * FROM reuniao_propostas WHERE status IN ('APROVADA','APLICADA','CONCLUIDA') ORDER BY id DESC LIMIT 12").map((p) => {
    const i = INDICADORES[p.indicador];
    const inicial = Number(p.valor_inicial ?? p.valor_atual);
    const agoraV = ind[p.indicador];
    const dias = p.decidido_em ? Math.floor((Date.now() - Date.parse(p.decidido_em)) / 86400000) : 0;
    const bateu = agoraV != null && (i && i.melhor === 'menor' ? agoraV <= p.alvo : agoraV >= p.alvo);
    const situacao = bateu ? 'meta atingida' : dias >= (p.prazo_dias || 14) ? 'prazo vencido sem atingir' : `em andamento (${dias} de ${p.prazo_dias} dias)`;
    return { id: p.id, titulo: p.titulo, tipo: p.tipo, indicador: p.indicador, valor_inicial: Number.isFinite(inicial) ? inicial : null, alvo: p.alvo, valor_agora: agoraV, situacao };
  });
}
function montarPauta() {
  const g = gil.analisar();
  const ind = Object.fromEntries(Object.entries(INDICADORES).map(([k, i]) => [k, i.ler(g)]));
  const cfg = deps && deps.agente ? deps.agente.obterCfg() : {};
  const d7 = diasAtras(7);
  const replicas7 = todos("SELECT gerado_por, status, COUNT(*) n FROM envios WHERE tipo='resposta' AND criado_em >= ? GROUP BY gerado_por, status", d7);
  const somaR = (f) => replicas7.filter(f).reduce((s, x) => s + x.n, 0);
  const ativas = fontes.rendimento().filter((h) => h.ativa);
  let am = { dados: false }; try { am = appMetricas.resumo({ dias: 7 }); } catch { /* sem leitura do app: os campos ficam nulos */ }
  const ativ = um('SELECT COUNT(*) n, SUM(impressoras > 0) com_impressora, SUM(orcamentos > 0) com_orcamento FROM trials_app');
  const sem = relatorioSemanal.dados(7);
  const usoOrigens = todos("SELECT origem, ROUND(SUM(custo_usd), 3) c FROM ia_uso WHERE criado_em >= ? AND modelo LIKE 'claude%' GROUP BY origem ORDER BY c DESC LIMIT 5", d7);
  const mesIni = new Date(); mesIni.setDate(1); mesIni.setHours(0, 0, 0, 0);
  const jv = jev.resumo({ dias: 7 });
  return {
    periodo: g.periodo,
    funil: {
      etapas: g.etapas.map((e) => ({ etapa: e.titulo, taxa_pct: e.taxa, semana_anterior_pct: e.taxa_anterior, meta_pct: e.meta, base: e.base })),
      gargalo: g.gargalo ? { etapa: g.gargalo.titulo, taxa_pct: g.gargalo.taxa, meta_pct: g.gargalo.meta, acao_sugerida_pelo_gil: g.gargalo.acao } : null,
      semana: g.atual, semana_anterior: g.anterior,
    },
    conversas: {
      replicas_esperando_isaac: ind.replicas_pendentes,
      retomadas_esperando_isaac: um("SELECT COUNT(*) n FROM envios WHERE tipo='retomada' AND status='PENDENTE'").n || 0,
      replicas_7d_enviadas: somaR((x) => x.status === 'ENVIADO'),
      replicas_7d_em_template: somaR((x) => x.gerado_por === 'template'),
      replicas_7d_sem_resposta_porque_lead_encerrou: somaR((x) => x.status === 'CANCELADO' && x.gerado_por === 'ia'),
      replicas_7d_seguradas_pelo_supervisor: um("SELECT COUNT(*) n FROM envios WHERE tipo='resposta' AND criado_em >= ? AND motivo LIKE '%revisar antes de enviar%'", d7).n || 0,
    },
    prospeccao: {
      abordagens_na_fila: um("SELECT COUNT(*) n FROM envios WHERE tipo='abordagem' AND status='APROVADO'").n || 0,
      teto_dms_frio_por_dia: Number(cfg.max_dia) || null,
      leads_descartados_7d: um("SELECT COUNT(*) n FROM leads WHERE status='DESCARTADO' AND atualizado_em >= ?", d7).n || 0,
      resposta_por_horario_30d: respostaPor('%H'),
      resposta_por_dia_da_semana_30d: respostaPor('%w'),
      hashtags_que_mais_respondem: ativas.filter((h) => h.abordados >= 3).sort((a, b) => (b.taxa_resposta || 0) - (a.taxa_resposta || 0)).slice(0, 5)
        .map((h) => ({ tag: h.tag, abordados: h.abordados, responderam: h.responderam, taxa_pct: h.taxa_resposta })),
      hashtags_sem_resposta: ativas.filter((h) => h.abordados >= 5 && !h.responderam).map((h) => ({ tag: h.tag, abordados: h.abordados })).slice(0, 5),
    },
    conteudo: {
      alcance_7d: g.atual.alcance ?? null, visitas_perfil_7d: g.atual.visitas ?? null, cliques_site_7d: g.atual.cliques ?? null,
      seguidores_instagram: sem.ig, seguidores_tiktok: sem.tt,
      publicacoes_7d: sem.pubs.slice(0, 5).map((p) => ({ gancho: String(p.gancho || '').replace(/\s+/g, ' ').slice(0, 60), views_instagram: p.ig_views ?? null, views_tiktok: p.tiktok_views ?? null })),
    },
    teste_gratis: {
      em_teste_agora: am.dados ? am.trials.em_trial_agora : null,
      testes_vencidos_sem_assinar: am.dados ? am.trials.vencidos_sem_assinar : null,
      assinaturas_pagas: am.dados ? am.assinaturas.pagas : null,
      cadastros_7d: am.dados ? am.cadastros.periodo : null,
      // só quem autorizou o contato pelo Direct no app; a ativação de TODOS os testes o Radar ainda não recebe
      dos_que_autorizaram_o_direct: { pessoas: ativ.n || 0, com_impressora_cadastrada: ativ.com_impressora || 0, com_orcamento_feito: ativ.com_orcamento || 0 },
      ativacao_de_todos_os_testes: 'sem dado no Radar (a radar-metricas não manda quantos cadastraram impressora ou fizeram orçamento)',
      o_que_disseram_que_falta: todos("SELECT substr(falta, 1, 90) f FROM trial_feedback WHERE falta IS NOT NULL AND falta <> '' ORDER BY id DESC LIMIT 3").map((r) => r.f),
    },
    custos: {
      ia_7d_usd: ind.custo_ia_7d,
      ia_mes_usd: arred(um("SELECT SUM(custo_usd) c FROM ia_uso WHERE criado_em >= ? AND modelo LIKE 'claude%'", mesIni.toISOString()).c || 0),
      limite_mensal_usd: Number(obterConfig('ia_limite_mensal_usd')) || 30,
      ia_7d_por_funcao: usoOrigens.map((o) => ({ funcao: o.origem, usd: o.c })),
    },
    jev: { decisoes_7d: jv.decisoes, confianca_alta_pct: jv.confianca_alta_pct, divergencias_com_o_radar: jv.divergencias.length },
    configuracao_atual: Object.fromEntries(Object.keys(CONFIG_PERMITIDA).map((k) => [k, cfg[k]])),
    decisoes_anteriores: decisoesAnteriores(ind),
    indicadores_agora: ind,
  };
}

// Valores que um texto pode citar: todo número da pauta. % e US$ fora dela = inventado (mesma ideia de calcMod.valoresNovos).
function numerosDaPauta(pauta) {
  const s = new Set();
  for (const m of JSON.stringify(pauta).matchAll(/-?\d+(?:\.\d+)?/g)) s.add(Number(m[0]));
  return [...s];
}
const numeroBr = (t) => Number(String(t).replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
function numerosInventados(texto, permitidos) {
  const novos = [];
  for (const m of String(texto || '').matchAll(/(\d+(?:[.,]\d+)?)\s*%|US\$\s?(\d+(?:[.,]\d+)?)|R\$\s?(\d+(?:[.,]\d+)?)/g)) {
    const v = numeroBr(m[1] || m[2] || m[3]);
    if (!Number.isFinite(v)) continue;
    if (!permitidos.some((p) => Math.abs(p - v) <= 0.051 || Math.abs(Math.round(p) - v) < 0.001)) novos.push(m[0].trim());
  }
  return novos;
}

// ---------------------------------------------------------------
// Participantes e textos de sistema
// ---------------------------------------------------------------
const PARTICIPANTES = [
  { id: 'gil', nome: 'GIL', cargo: 'analista do funil', foco: 'o funil inteiro e o gargalo da semana; você abre a reunião dizendo onde as vendas vazam' },
  { id: 'dento', nome: 'DENTO', cargo: 'prospecção', foco: 'quem a gente aborda: hashtags que trazem quem responde, horário e dia da semana, fila de abordagens' },
  { id: 'rui', nome: 'RUI', cargo: 'conversas no Direct', foco: 'o que acontece depois que o lead responde: réplicas, o que fica esperando o Isaac, quem recebe o próximo passo (link de cadastro)' },
  { id: 'iris', nome: 'ÍRIS', cargo: 'acompanhamento do teste grátis', foco: 'cadastros, quem está testando, ativação (impressora → filamento → primeiro orçamento) e assinatura' },
  { id: 'teo', nome: 'TEO', cargo: 'conteúdo (vídeo diário da Lara, carrosséis, TikTok)', foco: 'alcance, visitas ao perfil e cliques no site que o conteúdo traz' },
  { id: 'dado', nome: 'DADO', cargo: 'custos e dados', foco: 'gasto com IA e se cada gasto se paga em venda; o que medir melhor' },
  { id: 'skills', nome: 'SKILLS', cargo: 'consultoras de marketing (preço, prospecção a frio, e-mail de ativação, redes sociais)', foco: 'avaliar o que foi dito pelas boas práticas abaixo e apontar a proposta que mais vende', consultora: true },
];
const MODERADOR = { id: 'rei', nome: 'REI' };
// Resumo das skills instaladas (pricing, prospecting, emails, social): o que as consultoras levam para a mesa
const BOAS_PRATICAS = `BOAS PRÁTICAS DAS SKILLS (consultoras):
- Preço: valor antes de preço; quem acha caro precisa ver o prejuízo nos números DELE; nunca desconto; preço único R$ 45/mês, 14 dias grátis sem cartão.
- Prospecção a frio: gancho específico do perfil, UMA pergunta, sem link na primeira mensagem; o segundo toque não é DM (curtida + comentário).
- Ativação do teste: o momento "uau" é ver o custo real de uma peça num orçamento; o caminho é impressora → filamento → primeiro orçamento; um passo por mensagem.
- Redes sociais: os 3 primeiros segundos decidem; um Reel por dia; a legenda fecha com pergunta; o link fica na bio.`;
// 17/10/2026, 1ª reunião de teste: RUI e as SKILLS acharam que menos retomadas "zeram as réplicas" e o DENTO quis
// abordar mais na quarta mexendo nos dias da retomada. Sem o vocabulário, cada um usa a palavra que quer.
const GLOSSARIO = `COMO O RADAR FUNCIONA (não confunda):
- Abordagem: 1ª DM a frio para um lead novo. Quantas saem por dia = teto a frio × peso_semana do dia; os horários são fixos.
- Réplica: nossa resposta a quem escreveu. Sai sozinha quando a IA escreve e o supervisor aprova; vai para a fila do Isaac quando o supervisor reprova 2 vezes, quando a IA está fora ou quando falta dado. Nenhuma configuração da lista esvazia essa fila: diminuir a fila exige mudar o código (tarefa).
- Retomada: UMA mensagem a quem respondeu e a conversa parou (3 a 30 dias); só nos dias de retomada_dias_semana, de manhã; nasce PENDENTE para o Isaac aprovar. Mexer na retomada não muda abordagem nem réplica.
- Próximo passo: mensagem nossa com o link do site ou do /cadastro (teste grátis) para quem respondeu.
- Segundo toque: curtida + comentário no post de quem foi abordado e NUNCA respondeu (sem DM). Quem já respondeu não recebe segundo toque: para essa pessoa só existem a réplica e a retomada.
- Teste grátis: 14 dias no app; a assinatura paga é a venda.
- JÁ EXISTE (não proponha de novo): a réplica pede os números de UMA peça a quem diz que já tem método e faz a conta no Direct; o link de teste é sempre /cadastro com 14 dias grátis; o vídeo diário é só da Lara desde 17/10 (decisão do Isaac, para medir as views só com ela); os Reels de teste da Lara (até 3 versões por dia, só para quem não segue) começaram em 19/10.`;
const REGRAS = `REGRAS DA REUNIÃO:
- Proposta não pode depender de trabalho manual do Isaac (aprovar fila, responder à mão, revisar um por um): ele não tem tempo. Proponha a mudança no sistema que resolve sem ele.
- A ação tem de mexer no indicador por um caminho que existe (veja COMO O RADAR FUNCIONA); explique esse caminho no "porque".
- Meta realista: uma taxa não mais que dobra no prazo; prefira 14 a 28 dias.
- Use SÓ números que estão na PAUTA. Nunca invente número, estimativa ou porcentagem. Se falta um dado, diga que falta.
- Fale como numa reunião: 2 a 4 frases curtas (até 80 palavras), primeira pessoa, direto, em português do Brasil. Pode concordar ou discordar de quem falou antes, pelo nome. Cite a etapa pelo nome ("responderam → próximo passo"), nunca "pauta 3". Não faça conta nova (divisão, custo por cadastro): cite os números como estão.
- Traga um ponto NOVO da SUA área, com um número da sua parte da pauta. Concordar com alguém cabe em meia frase; depois siga para o seu ponto. Não repita a proposta de outro robô (diga que apoia, pelo nome, e fique sem proposta) nem o número que já foi dito.
- No máximo UMA proposta, e só se ela mexe num número da pauta. Sem proposta (tem=false) é melhor que proposta fraca ou repetida.
- Proposta de configuração (tipo "config"): só as chaves da lista CONFIGURAÇÕES PERMITIDAS, dentro dos limites, com o valor novo em "valor". Qualquer outra mudança (código, texto das mensagens, tela do app, regra nova) é tipo "tarefa", descrita em "tarefa" numa frase que um programador consiga executar.
- PROIBIDO propor: ligar ou desligar o modo autônomo; subir o teto de DMs por dia ou a escada; mexer nas janelas de horário ou no intervalo entre envios; mandar uma segunda DM para quem não respondeu; link na primeira mensagem; desconto ou preço diferente de R$ 45; ligação, reunião ou atendimento individual do Isaac (ele não tem tempo: o onboarding é pelo sistema); qualquer coisa que arrisque a conta do Instagram.
- A meta usa um INDICADOR da lista, com "alvo" numérico (na direção certa) e "prazo_dias" de 7 a 28.`;
function listaConfig() { return Object.entries(CONFIG_PERMITIDA).map(([k, c]) => `${k}: ${c.desc}${c.valores ? ` (${c.valores.join('/')})` : c.formato ? '' : ` (${c.min}–${c.max})`}`).join('\n'); }
function listaIndicadores(ind) { return Object.entries(INDICADORES).map(([k, i]) => `${k}: ${i.nome}; agora = ${ind[k] ?? 'sem dado'}; melhor se ${i.melhor}`).join('\n'); }
function transcricao(falas) { return falas.length ? falas.map((f) => `${f.nome}: ${f.texto}${f.proposta ? ` [PROPOSTA: ${f.proposta.titulo}]` : ''}`).join('\n') : '(ninguém falou ainda)'; }

const PROPOSTA_PROPS = {
  titulo: { type: 'string', description: 'A decisão em uma frase curta, começando por verbo' },
  porque: { type: 'string', description: 'O número da pauta que motiva a decisão, citado exatamente' },
  indicador: { type: 'string', enum: Object.keys(INDICADORES) },
  alvo: { type: 'number', description: 'Valor que o indicador deve atingir no prazo' },
  prazo_dias: { type: 'integer', description: 'De 7 a 28' },
  tipo: { type: 'string', enum: ['config', 'tarefa'] },
  chave: { type: 'string', enum: ['', ...Object.keys(CONFIG_PERMITIDA)], description: 'Só para tipo config; vazio para tarefa' },
  valor: { type: 'string', description: 'Valor novo da configuração; vazio para tarefa' },
  tarefa: { type: 'string', description: 'Para tipo tarefa: o que fazer, numa frase executável; vazio para config' },
  risco: { type: 'string', description: 'O que pode dar errado, numa frase' },
};
const ESQUEMA_FALA = {
  type: 'object', additionalProperties: false, required: ['fala', 'proposta'],
  properties: {
    fala: { type: 'string', description: 'O que você diz na reunião (2 a 4 frases, com números da pauta)' },
    proposta: { type: 'object', additionalProperties: false, required: ['tem', ...Object.keys(PROPOSTA_PROPS)], properties: { tem: { type: 'boolean' }, ...PROPOSTA_PROPS } },
  },
};
const ESQUEMA_ATA = {
  type: 'object', additionalProperties: false, required: ['ata', 'escolhidas'],
  properties: {
    ata: { type: 'string', description: '3 a 5 frases: o que a sala concluiu, com os números que pesaram e por que as escolhidas vendem mais' },
    escolhidas: { type: 'array', description: 'Índices de até 3 propostas APROVADAS, da que mais vende para a que menos vende; uma só entre as repetidas', items: { type: 'integer' } },
  },
};
const ESQUEMA_SUPERVISAO = {
  type: 'object', additionalProperties: false, required: ['avaliacoes'],
  properties: { avaliacoes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['indice', 'aprovado', 'motivo'], properties: { indice: { type: 'integer' }, aprovado: { type: 'boolean' }, motivo: { type: 'string' } } } } },
};

// ---------------------------------------------------------------
// As três chamadas (nomes começam por "reuniao" para o gasto aparecer junto em ia_uso)
// ---------------------------------------------------------------
async function reuniaoFala(p, pautaTxt, ind, falas) {
  return ia.gerarJson({
    system: `Você é ${p.nome}, ${p.consultora ? 'a voz das skills' : 'robô do Radar'} do WilPrintFlow. Sua área: ${p.cargo}. Seu foco: ${p.foco}.
Está na reunião semanal dos robôs para decidir o que mudar para VENDER MAIS (mais assinaturas pagas do WilPrintFlow). O Isaac, dono, aprova ou recusa cada proposta.
${ia.FATOS_PRODUTO}

${GLOSSARIO}

${REGRAS}${p.consultora ? `\n\n${BOAS_PRATICAS}\nComo consultoras, comentem as propostas já feitas e só proponham algo novo se ninguém tocou no ponto que mais vende.` : ''}`,
    prompt: `PAUTA (números lidos agora pelo sistema):\n${pautaTxt}\n\nINDICADORES:\n${listaIndicadores(ind)}\n\nCONFIGURAÇÕES PERMITIDAS:\n${listaConfig()}\n\nCONVERSA ATÉ AGORA:\n${transcricao(falas)}\n\nSua vez, ${p.nome}.`,
    schema: ESQUEMA_FALA, maxTokens: 1200,
  });
}
async function reuniaoAta(pautaTxt, ind, falas, candidatas) {
  return ia.gerarJson({
    system: `Você é o REI, que conduz a reunião semanal dos robôs do WilPrintFlow e entrega a ata ao Isaac, o dono.
Leia a conversa e feche: a ata em 3 a 5 frases e a escolha de até 3 propostas para o Isaac decidir. Você NÃO escreve proposta: escolhe pelo índice entre as que o supervisor APROVOU, de caminhos diferentes, da que mais aumenta a venda (assinaturas pagas) para a que menos aumenta, priorizando o gargalo do funil. Entre propostas repetidas, escolha uma só. Se nenhuma foi aprovada, não escolha nenhuma e diga na ata o que faltou. A ata não pede trabalho manual ao Isaac (aprovar fila, responder à mão): ele não tem tempo.
Hierarquia quando dois critérios conflitam (vale o de cima): (1) segurança da conta do Instagram e as regras; (2) verdade: números só da pauta; (3) mexe no gargalo de vendas; (4) meta medível pelo indicador; (5) custo.
${GLOSSARIO}

${REGRAS}`,
    prompt: `PAUTA:\n${pautaTxt}\n\nINDICADORES:\n${listaIndicadores(ind)}\n\nCONFIGURAÇÕES PERMITIDAS:\n${listaConfig()}\n\nCONVERSA:\n${transcricao(falas)}\n\nPROPOSTAS DA REUNIÃO (índice, quem propôs, se o supervisor aprovou e por quê):\n${candidatas.map((c, i) => `[${i}] ${c.de}: ${c.titulo} · ${c.aprovado ? 'APROVADA' : 'REPROVADA'}: ${c.motivo}`).join('\n') || '(nenhuma proposta)'}\n\nFeche a ata.`,
    schema: ESQUEMA_ATA, maxTokens: 2000,
  });
}
async function reuniaoSupervisor(pautaTxt, propostas) {
  return ia.gerarJson({
    system: `Você é o supervisor das propostas da reunião dos robôs do WilPrintFlow. Você não participou da conversa. Avalie cada proposta antes de ela chegar ao Isaac.
REPROVE se: (a) cita número que não está na pauta; (b) fere uma regra proibida (modo autônomo, teto de DMs, janelas, intervalo, segunda DM a quem não respondeu, link na primeira mensagem, desconto ou outro preço, atendimento do Isaac, risco à conta); (c) a ação não tem ligação clara com o indicador; (d) a meta é irreal para o prazo ou está na direção errada; (e) a tarefa é vaga demais para alguém executar; (f) depende de trabalho manual do Isaac; (g) o caminho entre a ação e o indicador não existe no Radar (ex.: mexer na retomada para esvaziar a fila de réplicas, ou nos dias da retomada para abordar mais).
APROVE o que cumpre isso. Não reprove por estilo nem por preferir outra ideia.
${GLOSSARIO}

${REGRAS}`,
    prompt: `PAUTA:\n${pautaTxt}\n\nPROPOSTAS (índice começa em 0):\n${JSON.stringify(propostas, null, 1)}\n\nAvalie todas.`,
    schema: ESQUEMA_SUPERVISAO, maxTokens: 1200,
  });
}

// Conferência em código (vale mesmo com o supervisor aprovando)
function conferirProposta(p, ind, permitidos, cfg) {
  const prob = [];
  const i = INDICADORES[p.indicador];
  if (!i) prob.push('indicador fora da lista');
  if (!String(p.titulo || '').trim()) prob.push('sem título');
  if (!Number.isInteger(p.prazo_dias) || p.prazo_dias < 7 || p.prazo_dias > 28) prob.push('prazo precisa ser de 7 a 28 dias');
  if (!Number.isFinite(p.alvo)) prob.push('alvo sem número');
  const atual = i ? ind[p.indicador] : null;
  if (i && atual != null && Number.isFinite(p.alvo) && (i.melhor === 'maior' ? p.alvo <= atual : p.alvo >= atual)) prob.push(`alvo ${p.alvo} não melhora o indicador (agora ${atual}, melhor se ${i.melhor})`);
  // 1ª reunião de teste: "próximo passo de 11,8% para 40% em 7 dias" passou pelo supervisor
  if (/^taxa_/.test(p.indicador || '') && atual > 0 && Number.isFinite(p.alvo) && p.alvo > atual * 2 + 5) prob.push(`meta irreal: de ${atual}% para ${p.alvo}% é mais que o dobro`);
  if (p.tipo === 'config') {
    const e = validarConfig(p.chave, p.valor);
    if (e) prob.push(e);
    else if (cfg && String(cfg[p.chave]) === String(p.valor).trim()) prob.push(`${p.chave} já está em ${p.valor}`);
  } else if (String(p.tarefa || '').trim().length < 20) prob.push('tarefa vaga');
  if (!/\d/.test(String(p.porque || ''))) prob.push('o porquê não cita número da pauta');
  const inventados = numerosInventados(`${p.porque} ${p.titulo} ${p.tarefa}`, [...permitidos, Number(p.alvo)]);
  if (inventados.length) prob.push(`número fora da pauta: ${inventados.join(', ')}`);
  return prob;
}

// ---------------------------------------------------------------
// Parte 2: modelo de negócio (19/10/2026). Os robôs conversam entre si sobre O QUE vendemos, para quem, por quanto,
// por qual canal e por que alguém paga; o REI fecha planos de teste e o Isaac decide.
// ---------------------------------------------------------------
const TEMAS_MODELO = [
  { chave: 'preco', nome: 'Preço, plano e teste grátis', pergunta: 'O que mudar no preço, no plano ou no teste grátis para mais gente que testa virar assinante?' },
  { chave: 'produto', nome: 'Por que alguém paga', pergunta: 'Os leads contam como precificam hoje (veja na pauta). Que parte do WilPrintFlow resolve um problema pelo qual eles pagariam, e como deixar isso na frente?' },
  { chave: 'publico', nome: 'Para quem vendemos', pergunta: 'Que tipo de negócio de impressão 3D tem mais chance de pagar, e o foco da prospecção e do conteúdo deve mudar para ele?' },
  { chave: 'canais', nome: 'Canais além da DM a frio', pergunta: 'Que canal novo (parcerias, indicação, comunidades, conteúdo, e-mail) traria clientes sem depender de mais DMs e sem trabalho manual do Isaac?' },
  { chave: 'retencao', nome: 'Ativação, retenção e indicação', pergunta: 'Como fazer quem se cadastra usar de verdade (impressora → filamento → primeiro orçamento), continuar pagando e indicar outro maker?' },
];
const semAcento = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
// Tema pedido pelo Isaac (chave, parte do nome ou assunto livre) ou o próximo do rodízio
function escolherTema(pedido) {
  const p = String(pedido || '').trim().slice(0, 200);
  if (p) {
    const n = semAcento(p);
    const t = TEMAS_MODELO.find((x) => x.chave === n || (n.length >= 4 && semAcento(x.nome).includes(n)));
    return t ? { ...t } : { chave: 'livre', nome: p, pergunta: `O Isaac pediu para discutir: "${p}". Que alternativas temos e qual vale testar primeiro?` };
  }
  const i = TEMAS_MODELO.findIndex((x) => x.chave === obterConfig('reuniao_modelo_ultimo_tema'));
  return { ...TEMAS_MODELO[(i + 1) % TEMAS_MODELO.length], rodizio: true };
}

const ROTULO_INTENCAO = {
  ja_tem_metodo: 'disse que já tem método, planilha ou calculadora', mandou_numeros: 'mandou os números de uma peça', recusou_ou_encerrou: 'recusou ou encerrou',
  conta_operacao: 'contou como é a operação dele', quer_testar: 'quer testar', pergunta_como_funciona: 'perguntou como funciona',
  quer_falar_com_pessoa: 'quis falar com uma pessoa', automatica: 'resposta automática', outro: 'outro',
};
// Palavras-chave nas respostas dos leads (aproximado; um lead conta uma vez por item)
const USA_HOJE = [
  ['planilha ou Excel', /planilha|excel/],
  ['calculadora (própria ou da internet)', /calculadora/],
  ['programa, aplicativo ou sistema que já usa', /programa|aplicativo|aplica[cç][aã]o|software|(temos|tenho|uso|usamos) (um )?sistema|sistema pr[oó]prio/],
  ['curso ou consultoria de precificação', /curso|consultoria/],
];
const SEGMENTOS = [
  ['print farm', /print ?farm|fazenda de impress/],
  ['revenda de impressoras ou filamentos', /revenda|distribuidor/],
  ['loja que vende em marketplace', /marketplace|shopee|mercado ?livre|elo7/],
  ['loja de impressão 3D', /loja/],
  ['maker sob encomenda', /maker|encomenda|personaliz/],
];
const faixaSeguidores = (n) => (n == null ? 'sem dado' : n < 1000 ? 'até 1 mil seguidores' : n < 5000 ? '1 a 5 mil' : n < 20000 ? '5 a 20 mil' : '20 mil ou mais');

function montarPautaModelo() {
  const porLead = new Map();
  for (const r of todos("SELECT lead_id, texto FROM lead_historico WHERE tipo='resposta' AND lead_id IS NOT NULL")) porLead.set(r.lead_id, `${porLead.get(r.lead_id) || ''} ${String(r.texto || '').toLowerCase()}`);
  const textos = [...porLead.values()];
  // resposta por segmento e por porte, entre os leads que o agente abordou
  const abordados = todos(`SELECT l.ia_segmento seg, l.seguidores n_seg, EXISTS (SELECT 1 FROM lead_historico h WHERE h.lead_id=l.id AND h.tipo='resposta') r
    FROM leads l WHERE EXISTS (SELECT 1 FROM envios e WHERE e.lead_id=l.id AND e.tipo='abordagem' AND e.status='ENVIADO')`);
  const agrupar = (grupoDe) => {
    const g = {};
    for (const a of abordados) { const k = grupoDe(a); const x = (g[k] ||= { grupo: k, abordados: 0, responderam: 0 }); x.abordados++; x.responderam += a.r ? 1 : 0; }
    return Object.values(g).map((x) => ({ ...x, taxa_pct: pct(x.responderam, x.abordados) })).sort((a, b) => b.abordados - a.abordados);
  };
  const segmento = (a) => { const s = String(a.seg || '').toLowerCase(); if (!s) return 'sem classificação'; const m = SEGMENTOS.find(([, re]) => re.test(s)); return m ? m[0] : 'outro'; };
  let am = { dados: false }; try { am = appMetricas.resumo({ dias: 30 }); } catch { /* sem leitura do app */ }
  let f30 = { etapas: [] }; try { f30 = funilMod.funil({ dias: 30 }); } catch { /* sem funil */ }
  const feedback = todos("SELECT substr(preco, 1, 90) preco, substr(funcoes, 1, 90) funcoes, substr(falta, 1, 90) falta FROM trial_feedback ORDER BY id DESC LIMIT 5");
  return {
    oferta_hoje: {
      preco: 'R$ 45 por mês, plano único (Básico), sem fidelidade',
      teste_gratis: '14 dias, acesso completo, sem cartão',
      como_o_cliente_chega: ['DM a frio no Instagram pelo agente (abordagem → conversa → link do /cadastro)', 'conteúdo: vídeo diário da Lara e carrosséis no Instagram; TikTok publicado à mão',
        'durante o teste: e-mails automáticos do app e acompanhamento pelo Direct de quem autorizou'],
      publico: 'quem vende impressão 3D: makers sob encomenda, lojas e print farms',
      segunda_fase: 'agentes de IA dentro do sistema: lista de espera, sem preço nem data',
      equipe: 'o Isaac sozinho e sem tempo para atendimento individual: o que escala é automático',
    },
    app_hoje: am.dados ? {
      usuarios_cadastrados: am.cadastros.total, cadastros_30d: am.cadastros.periodo, testes_iniciados_total: am.trials.iniciados_total,
      em_teste_agora: am.trials.em_trial_agora, testes_vencidos_sem_assinar: am.trials.vencidos_sem_assinar,
      assinaturas_pagas: am.assinaturas.pagas, assinaturas_encerradas: am.assinaturas.encerradas,
    } : 'sem leitura do app agora',
    funil_do_direct_30d: f30.etapas.map((e) => ({ etapa: e.nome, pessoas: e.n, taxa_pct: e.taxa })),
    // 1º debate de verdade (19/10): sem este dado, os robôs afirmaram "dos 17 que mandaram números, nenhum se cadastrou"
    do_direct_para_o_app: {
      leads_que_receberam_o_link_do_cadastro: um("SELECT COUNT(DISTINCT lead_id) n FROM envios WHERE status='ENVIADO' AND texto LIKE '%/cadastro%'").n || 0,
      leads_marcados_como_cadastrados: um("SELECT COUNT(*) n FROM leads WHERE status IN ('TRIAL','CLIENTE')").n || 0,
      observacao: 'o Radar só marca o lead como cadastrado quando o app devolve o @ dele ou a utm do link; cadastro sem esse rastro não aparece aqui',
    },
    leads_que_ja_responderam: porLead.size,
    como_dizem_que_precificam_hoje: USA_HOJE.map(([usa, re]) => ({ usa, leads: textos.filter((t) => re.test(t)).length })),
    intencao_das_respostas: {
      leads_classificados_pelo_jev: um('SELECT COUNT(DISTINCT lead_id) n FROM jev_decisoes WHERE intencao IS NOT NULL').n || 0,
      por_intencao: todos('SELECT intencao, COUNT(DISTINCT lead_id) n FROM jev_decisoes WHERE intencao IS NOT NULL GROUP BY intencao ORDER BY n DESC')
        .map((x) => ({ intencao: ROTULO_INTENCAO[x.intencao] || x.intencao, leads: x.n })),
    },
    resposta_por_segmento: agrupar(segmento),
    resposta_por_porte: agrupar((a) => faixaSeguidores(a.n_seg)),
    o_que_quem_testou_contou: feedback.length ? feedback : 'ninguém contou ainda',
    o_que_o_app_faz: FUNCIONALIDADES.map((f) => f.titulo),
    o_que_o_app_nao_faz: ['não emite nota fiscal (o recibo não é nota)', 'alerta de impressora parada só aparece com o app aberto (sem WhatsApp, e-mail ou notificação)',
      'monitor de impressora só para Bambu Lab', 'não controla a impressora', 'não lê o tempo do fatiador e o tempo de modelagem não entra no custo', 'não cobra o cliente sozinho'],
    planos_de_modelo_anteriores: todos("SELECT id, titulo, status FROM reuniao_propostas WHERE parte='modelo' ORDER BY id DESC LIMIT 10"),
  };
}

// 19/10/2026, 1º debate de verdade: os robôs puxaram a conversa para o funil do Direct (prazo da réplica, retomada,
// "fazer a conta no Direct", que JÁ EXISTE), repetiram como fato um número que ninguém tinha ("dos 17, nenhum se
// cadastrou") e o supervisor aprovou um plano que já roda desde 05/10. Daí as três primeiras regras.
const REGRAS_MODELO = `REGRAS DO DEBATE (modelo de negócio):
- FIQUE NO TEMA DE HOJE. O funil do Direct (abordagem, réplica, retomada, prazo para mandar o link, pedir os números de uma peça) é assunto da PARTE 1 e não entra aqui. Aqui se discute o negócio: preço e planos, o teste grátis, o produto (o que o app faz e o que falta), para quem vendemos, por qual canal, como o cliente fica e indica. Use os números do funil só como evidência para o tema.
- Não afirme o que a pauta não mostra. "Nenhum virou cadastro", "ninguém recebeu", "metade vai assinar" só valem se o número estiver na pauta; se não está, diga "não sabemos" e diga como medir. Previsão de resultado ("vai dobrar", "metade vira cadastro") é proibida: diga só o que muda e o que vamos medir.
- Não proponha o que JÁ EXISTE (veja COMO O RADAR FUNCIONA e "o que o app faz").
- Conversem de verdade: chame o colega pelo nome, responda ao que ele disse e discorde quando tiver motivo. Concordar sem acrescentar nada não ajuda o Isaac. Fale como sócio do negócio: sua área é a sua evidência, não o limite da sua ideia.
- Toda afirmação sobre clientes, vendas ou custos usa um número da PAUTA DO MODELO ou da PAUTA DA SEMANA, como está. Nunca invente número, pesquisa, tamanho de mercado, preço de concorrente ou porcentagem. Se falta um dado, diga qual e como medir.
- Preço e planos: podem propor mudar (plano anual, plano por porte, outro tamanho de teste, plano grátis limitado etc.) como hipótese para o Isaac decidir, SEM escrever valor novo em R$ ou %: escreva "valor a definir pelo Isaac". Cupom e desconto temporário, não. As regras de preço dos FATOS valem para o que o agente diz aos leads hoje, não para esta discussão.
- Produto: diga se a ideia usa o que o app JÁ faz ("o que o app faz") ou se é função NOVA. Nunca trate como existente o que está em "o que o app não faz".
- Proibido: depender de atendimento, ligação, demonstração ou trabalho manual do Isaac (o que escala é automático); mais DMs, segunda DM a quem não respondeu, link na primeira mensagem ou qualquer coisa que arrisque a conta do Instagram; prometer resultado ao cliente.
- Fale como numa reunião: 2 a 4 frases curtas (até 80 palavras), primeira pessoa, português do Brasil. Não faça conta nova: cite os números como estão. Chame o dado pelo nome, nunca "pauta 3".
- Plano bom é um TESTE pequeno: o que muda, em até 28 dias, executado pelo Claude Code ou pelos robôs, medido por um INDICADOR da lista (uma taxa não mais que dobra no prazo).
- Quem executa: os robôs do Radar só mexem no Instagram, no Direct e nos relatórios; NÃO mexem no app. Tudo que muda o app (teste grátis, telas, exemplo pronto, e-mails do teste, planos, preço no Stripe) é "Claude Code no app (Lovable, gasta créditos)".
- O indicador mede o que o plano muda: mudança DENTRO do teste mede assinatura (taxa_assinatura, assinaturas_pagas), não quantas pessoas entram no teste (em_teste_agora, cadastros_7d).`;

const IDEIA_PROPS = {
  titulo: { type: 'string', description: 'A alternativa numa frase curta, começando por verbo' },
  hipotese: { type: 'string', description: 'Uma frase: se fizermos X, Y melhora porque Z' },
};
const ESQUEMA_IDEIA = {
  type: 'object', additionalProperties: false, required: ['fala', 'ideia'],
  properties: { fala: { type: 'string', description: 'O que você diz (2 a 4 frases, com um número das pautas)' }, ideia: { type: 'object', additionalProperties: false, required: ['titulo', 'hipotese'], properties: IDEIA_PROPS } },
};
const esquemaDebate = (numeros) => ({
  type: 'object', additionalProperties: false, required: ['fala', 'ideia', 'posicao'],
  properties: {
    fala: { type: 'string', description: 'Sua resposta ao colega, chamando pelo nome (2 a 4 frases)' },
    ideia: { type: 'string', enum: numeros, description: 'Número da ideia que você comenta' },
    posicao: { type: 'string', enum: ['apoio', 'contra', 'melhoro'] },
  },
});
const ESQUEMA_RESPOSTA = {
  type: 'object', additionalProperties: false, required: ['fala', 'mantem', 'ideia'],
  properties: {
    fala: { type: 'string', description: 'Sua resposta a quem comentou, pelo nome (1 a 3 frases)' },
    mantem: { type: 'boolean', description: 'true = mantém a ideia como estava; false = ajustou' },
    ideia: { type: 'object', additionalProperties: false, required: ['titulo', 'hipotese'], properties: IDEIA_PROPS, description: 'A versão final da ideia (igual à original se mantém)' },
  },
};
const EXECUTA = ['Claude Code no Radar', 'Claude Code no app (Lovable, gasta créditos)', 'robôs do Radar'];
const esquemaSintese = (numeros) => ({
  type: 'object', additionalProperties: false, required: ['resumo', 'consensos', 'divergencias', 'descartadas', 'dados_que_faltam', 'planos'],
  properties: {
    resumo: { type: 'string', description: '3 a 5 frases para o Isaac: o que a sala concluiu sobre o tema, com os números que pesaram' },
    consensos: { type: 'array', items: { type: 'string' }, description: 'Pontos em que a sala concordou (até 4)' },
    divergencias: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['ponto', 'a_favor', 'contra'], properties: {
      ponto: { type: 'string' }, a_favor: { type: 'string', description: 'Quem defendeu e o argumento' }, contra: { type: 'string', description: 'Quem discordou e o argumento' } } } },
    descartadas: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['ideia', 'motivo'], properties: { ideia: { type: 'string' }, motivo: { type: 'string' } } } },
    dados_que_faltam: { type: 'array', items: { type: 'string' }, description: 'Dado que a sala quis e não tem, e como medir' },
    planos: { type: 'array', description: 'Até 3 planos de teste, do que mais aumenta assinaturas pagas para o que menos', items: {
      type: 'object', additionalProperties: false, required: ['ideia', 'titulo', 'hipotese', 'porque', 'como_testar', 'executa', 'indicador', 'alvo', 'prazo_dias', 'risco'],
      properties: {
        ideia: { type: 'string', enum: numeros, description: 'Número da ideia do debate que originou o plano' },
        titulo: { type: 'string', description: 'A decisão numa frase curta, começando por verbo' },
        hipotese: { type: 'string', description: 'Se fizermos X, Y melhora porque Z' },
        porque: { type: 'string', description: 'O número das pautas que sustenta o plano, citado exatamente' },
        como_testar: { type: 'string', description: 'O que fazer, numa frase que um programador ou os robôs executem em até 28 dias' },
        executa: { type: 'string', enum: EXECUTA },
        indicador: { type: 'string', enum: Object.keys(INDICADORES) },
        alvo: { type: 'number' }, prazo_dias: { type: 'integer', description: 'De 7 a 28' },
        risco: { type: 'string', description: 'O que pode dar errado, numa frase' },
      } } },
  },
});

function sistemaModelo(p) {
  return `Você é ${p.nome}, ${p.consultora ? 'a voz das skills' : 'robô do Radar'} do WilPrintFlow. Sua área: ${p.cargo}.
Está na PARTE 2 da reunião semanal: o MODELO DE NEGÓCIO. A parte 1 ajustou o agente; agora a conversa é sobre o que vendemos, para quem, por quanto, por qual canal e por que alguém paga. Vocês conversam entre si para achar alternativas e melhorias; o Isaac, dono, decide depois.
${ia.FATOS_PRODUTO}

${GLOSSARIO}

${REGRAS_MODELO}${p.consultora ? `\n\n${BOAS_PRATICAS}` : ''}`;
}
function transcricaoModelo(fm) {
  if (!fm.length) return '(ninguém falou ainda)';
  return fm.map((f) => {
    if (f.rodada === 'abertura') return `REI: ${f.texto}`;
    if (f.rodada === 'ideias') return f.ideia ? `${f.nome} [ideia ${f.ideia_n}: ${f.ideia.titulo}]: ${f.texto}` : `${f.nome}: ${f.texto}`;
    if (f.rodada === 'debate') return f.responde_a ? `${f.nome} → ${f.responde_a} (${f.posicao}, ideia ${f.ideia_n}): ${f.texto}` : `${f.nome}: ${f.texto}`;
    return `${f.nome} responde às críticas${f.mantem === false ? ' (ajustou a ideia)' : ''}: ${f.texto}`;
  }).join('\n');
}
const listaIdeias = (ideias) => ideias.map((i) => `[${i.n}] ${i.de}: ${i.titulo} · hipótese: ${i.hipotese}${i.apoio ? ` · apoio: ${i.apoio.join(', ') || '–'} · contra: ${i.contra.join(', ') || '–'} · melhoro: ${i.melhoro.join(', ') || '–'}` : ''}`).join('\n');

async function reuniaoModeloFala(p, contexto, instrucao, schema) {
  return ia.gerarJson({ system: sistemaModelo(p), prompt: `${contexto}\n\n${instrucao}`, schema, maxTokens: 1000 });
}
async function reuniaoModeloSintese(tema, contexto, ideias) {
  return ia.gerarJson({
    system: `Você é o REI, que conduz a reunião dos robôs do WilPrintFlow. Feche o debate sobre o modelo de negócio para o Isaac, o dono: ele lê o resumo e decide os planos, sem tempo para mais nada.
Seja fiel à conversa: não invente posição que ninguém tomou nem número que não está nas pautas; afirmação de robô que a pauta não sustenta não entra no resumo como fato (vira "dado que falta"). Planos: até 3, só de ideias que sobreviveram ao debate (apoiadas, melhoradas ou defendidas com número), cada um um TESTE pequeno de até 28 dias executado pelo Claude Code ou pelos robôs (o Isaac só decide). Use a versão ajustada pelo autor quando houver; não junte ideias opostas num plano; ideia que só recebeu "contra" vai para as descartadas, com o motivo. Ideia que só mexe no funil do Direct (réplica, retomada, prazo do link, conta no Direct) ou que repete o que JÁ EXISTE também vai para as descartadas ("é assunto da parte 1" ou "já existe"). Se nenhuma ideia se sustenta, não faça plano e diga por quê no resumo.
Hierarquia (vale o de cima): (1) segurança da conta do Instagram e as regras; (2) verdade: números só das pautas, função só a que o app tem (ou marcada como nova); (3) aumenta assinaturas pagas; (4) meta medível pelo indicador; (5) custo.
${GLOSSARIO}

${REGRAS_MODELO}`,
    prompt: `${contexto}\n\nIDEIAS (número, autor, como ficaram e quem comentou):\n${listaIdeias(ideias)}\n\nFeche o debate do tema "${tema.nome}".`,
    schema: esquemaSintese(ideias.map((i) => String(i.n))), maxTokens: 2500,
  });
}
async function reuniaoModeloSupervisor(contexto, planos) {
  return ia.gerarJson({
    system: `Você é o supervisor dos planos do debate sobre o modelo de negócio do WilPrintFlow. Você não participou da conversa. Avalie cada plano antes de ele chegar ao Isaac.
REPROVE se: (a) cita número que não está nas pautas (inclusive preço ou porcentagem nova: valor novo fica "a definir pelo Isaac"); (b) trata como existente uma função que o app não tem (veja "o que o app não faz"); (c) depende de atendimento, ligação, demonstração ou trabalho manual do Isaac; (d) mais DMs, segunda DM a quem não respondeu, link na primeira mensagem ou risco à conta do Instagram; (e) cupom ou desconto temporário; (f) "como_testar" vago demais para alguém executar em até 28 dias; (g) a ligação entre o plano e o indicador não existe; (h) meta irreal ou na direção errada; (i) repete o que JÁ EXISTE (veja COMO O RADAR FUNCIONA: a réplica já pede os números de uma peça e faz a conta no Direct; o link já é o /cadastro); (j) só mexe no funil do Direct (réplica, retomada, prazo do link, conta no Direct): isso é da parte 1, não do modelo de negócio; (k) se apoia numa afirmação que a pauta não sustenta (ex.: "nenhum dos que mandaram números se cadastrou", sem esse número na pauta) ou numa previsão de resultado; (l) manda retomada sair sozinha (retomada nasce PENDENTE para o Isaac por regra).
APROVE o que cumpre isso, mesmo que você preferisse outra ideia.
${GLOSSARIO}

${REGRAS_MODELO}`,
    prompt: `${contexto}\n\nPLANOS (índice começa em 0):\n${JSON.stringify(planos, null, 1)}\n\nAvalie todos.`,
    schema: ESQUEMA_SUPERVISAO, maxTokens: 1200,
  });
}
// Conferência em código do plano (vale mesmo com o supervisor aprovando)
function conferirPlano(pl, ind, permitidos) {
  const prob = conferirProposta({ ...pl, tipo: 'tarefa', tarefa: pl.como_testar }, ind, permitidos, null);
  if (String(pl.hipotese || '').trim().length < 20) prob.push('sem hipótese');
  if (!EXECUTA.includes(pl.executa)) prob.push('sem quem executa');
  // 19/10/2026: nos dois primeiros debates o supervisor (Haiku) aprovou "fazer a conta no Direct" (já existe e é da
  // parte 1), um plano no app com "robôs do Radar" executando e um plano dentro do teste medido por quem entra nele
  const t = semAcento(`${pl.titulo} ${pl.como_testar} ${pl.hipotese}`);
  if (/(conta|calcul)\w*.{0,60}\bdirect\b|\bdirect\b.{0,60}(conta|calcul)/.test(t)) prob.push('já existe: a réplica faz a conta de uma peça no Direct desde 05/10 (e é assunto da parte 1)');
  if (/\bretomada|\breplica\b|segunda dm/.test(t)) prob.push('mexe no funil do Direct: assunto da parte 1');
  if (pl.executa === 'robôs do Radar' && /\bapp\b|e-?mail|stripe|\bplano\b|teste gratis|\btela\b/.test(t)) prob.push('os robôs do Radar não mexem no app: quem executa é o Claude Code no app (Lovable)');
  if (['em_teste_agora', 'cadastros_7d'].includes(pl.indicador) && /primeiro acesso|dentro do teste|durante o teste|no teste|exemplo|onboarding/.test(t)) prob.push('mudança dentro do teste se mede por assinatura, não por quantos entram no teste');
  const inventados = numerosInventados(`${pl.hipotese} ${pl.risco}`, [...permitidos, Number(pl.alvo)]);
  if (inventados.length) prob.push(`número fora da pauta: ${inventados.join(', ')}`);
  return prob;
}

async function debateModelo(id, { tema, pautaTxt, ind, falas, permitidosBase, ordemInicial }) {
  const pautaModelo = montarPautaModelo();
  const pautaModeloTxt = JSON.stringify(pautaModelo);
  const permitidos = [...new Set([...permitidosBase, ...numerosDaPauta(pautaModelo)])];
  const modelo = { tema: tema.nome, chave: tema.chave, pergunta: tema.pergunta, pauta: pautaModelo, ideias: [] };
  const gravar = () => db.prepare('UPDATE reunioes SET tema=?, modelo=? WHERE id=?').run(tema.nome, JSON.stringify(modelo), id);
  gravar();
  const fm = [];   // falas da parte 2 (entram também em `falas`, com parte='modelo')
  const falar = (f) => {
    const x = { ...f, parte: 'modelo', cor: corDe(f.id), em: agora() };
    const fora = f.erro ? [] : numerosInventados(f.texto, permitidos);
    if (fora.length) x.numeros_fora_da_pauta = fora;
    fm.push(x); falas.push(x); salvarFalas(id, falas);
    emAndamento = { ...emAndamento, falando: f.id, fala: f.texto };
  };
  const contexto = () => `TEMA DE HOJE: ${tema.nome}\nPERGUNTA DO REI: ${tema.pergunta}\n\nPAUTA DO MODELO (lida agora pelo sistema):\n${pautaModeloTxt}\n\nPAUTA DA SEMANA (funil, teste grátis, conteúdo, custos):\n${pautaTxt}\n\nINDICADORES:\n${listaIndicadores(ind)}\n\nDEBATE ATÉ AGORA:\n${transcricaoModelo(fm)}`;
  const vez = (p, etapa) => { emAndamento = { ...emAndamento, falando: p.id, fala: 'pensando…', etapa }; };
  const falhou = (p, rodada, e) => falar({ id: p.id, nome: p.nome, cargo: p.cargo, rodada, texto: `(não conseguiu falar: ${String(e.message).slice(0, 120)})`, erro: true });
  falar({ id: MODERADOR.id, nome: MODERADOR.nome, cargo: 'conduz a reunião', rodada: 'abertura', texto: `Parte 2: modelo de negócio. Tema de hoje: ${tema.nome}. ${tema.pergunta}` });

  // Rodada 1: cada robô traz UMA alternativa
  const ideias = modelo.ideias;
  for (const p of PARTICIPANTES) {
    vez(p, 'modelo: ideias');
    try {
      const r = await reuniaoModeloFala(p, contexto(), `RODADA 1 · IDEIAS. Sua vez, ${p.nome}: traga UMA alternativa ao que fazemos hoje sobre o TEMA (não sobre o funil do Direct), ligada a um número das pautas. Se alguém já trouxe algo parecido, construa em cima, pelo nome, e traga um ângulo diferente. Em "ideia": o título começando por verbo e a hipótese.`, ESQUEMA_IDEIA);
      const ideia = { titulo: String(r.ideia.titulo || '').trim(), hipotese: String(r.ideia.hipotese || '').trim() };
      if (!ideia.titulo) throw new Error('ideia sem título');
      const n = ideias.length + 1;
      ideias.push({ n, id: p.id, de: p.nome, ...ideia });
      falar({ id: p.id, nome: p.nome, cargo: p.cargo, rodada: 'ideias', texto: String(r.fala || '').trim(), ideia_n: n, ideia });
    } catch (e) { falhou(p, 'ideias', e); }
  }
  gravar();
  if (ideias.length < 2) throw new Error(`só ${ideias.length} ideia(s) na rodada 1`);

  // Rodada 2: na ordem inversa, cada um responde à ideia de OUTRO robô (apoio, contra ou melhoro)
  const coment = new Map(ideias.map((i) => [i.n, { apoio: [], contra: [], melhoro: [] }]));
  const total = (n) => { const c = coment.get(n); return c.apoio.length + c.contra.length + c.melhoro.length; };
  for (const p of [...PARTICIPANTES].reverse()) {
    const alheias = ideias.filter((i) => i.id !== p.id);
    if (!alheias.length) continue;
    vez(p, 'modelo: debate');
    try {
      const placar = alheias.map((i) => `[${i.n}] ${i.de}: ${i.titulo} (${total(i.n)} comentário(s) até agora)`).join('\n');
      const r = await reuniaoModeloFala(p, contexto(), `RODADA 2 · DEBATE. Sua vez, ${p.nome}. Escolha UMA ideia de OUTRO robô e responda a quem a trouxe, pelo nome: "apoio" (com um motivo NOVO, de preferência um número), "contra" (o risco, a regra que ela fere ou o número que a contradiz) ou "melhoro" (o ajuste que a deixa viável ou mais barata de testar). Seja honesto: ideia fraca merece "contra". Prefira as que tiveram menos comentários:\n${placar}`, esquemaDebate(alheias.map((i) => String(i.n))));
      const alvo = alheias.find((i) => String(i.n) === String(r.ideia));
      if (!alvo || !coment.get(alvo.n)[r.posicao]) throw new Error('comentou uma ideia que não existe');
      coment.get(alvo.n)[r.posicao].push(p.nome);
      falar({ id: p.id, nome: p.nome, cargo: p.cargo, rodada: 'debate', texto: String(r.fala || '').trim(), ideia_n: alvo.n, responde_a: alvo.de, posicao: r.posicao });
    } catch (e) { falhou(p, 'debate', e); }
  }
  ideias.forEach((i) => Object.assign(i, coment.get(i.n)));
  gravar();

  // Rodada 3: os autores das (até 2) ideias mais criticadas respondem às críticas
  const criticadas = ideias.map((i) => ({ i, peso: i.contra.length * 2 + i.melhoro.length })).filter((x) => x.peso > 0).sort((a, b) => b.peso - a.peso).slice(0, 2);
  for (const { i } of criticadas) {
    const p = PARTICIPANTES.find((x) => x.id === i.id);
    if (!p) continue;
    vez(p, 'modelo: respostas');
    try {
      const quem = [...i.contra.map((nome) => `${nome} (contra)`), ...i.melhoro.map((nome) => `${nome} (melhoro)`)].join(', ');
      const r = await reuniaoModeloFala(p, contexto(), `RODADA 3 · RESPOSTA. ${quem} comentaram a sua ideia ${i.n} ("${i.titulo}"). Responda a eles pelo nome: aceite o que for justo e ajuste a ideia, ou defenda com um número das pautas.`, ESQUEMA_RESPOSTA);
      const ajustou = r.mantem === false && r.ideia && String(r.ideia.titulo || '').trim();
      if (ajustou) { i.original = { titulo: i.titulo, hipotese: i.hipotese }; i.titulo = String(r.ideia.titulo).trim(); i.hipotese = String(r.ideia.hipotese || i.hipotese).trim(); }
      falar({ id: p.id, nome: p.nome, cargo: p.cargo, rodada: 'resposta', texto: String(r.fala || '').trim(), ideia_n: i.n, mantem: !ajustou, ideia: ajustou ? { titulo: i.titulo, hipotese: i.hipotese } : undefined });
    } catch (e) { falhou(p, 'resposta', e); }
  }
  gravar();

  // Síntese do REI: consensos, divergências, descartes, dados que faltam e até 3 planos
  emAndamento = { ...emAndamento, falando: MODERADOR.id, fala: 'fechando o debate', etapa: 'modelo: síntese' };
  const s = await reuniaoModeloSintese(tema, contexto(), ideias);
  const planos = (s.planos || []).slice(0, 3).map((pl) => ({ ...pl, ideia: Number(pl.ideia) }));
  let sup = { avaliacoes: [] };
  if (planos.length) {
    emAndamento = { ...emAndamento, fala: 'conferindo os planos', etapa: 'modelo: supervisão' };
    try { sup = await reuniaoModeloSupervisor(contexto(), planos); }
    catch (e) { registrar('aviso', `Supervisor dos planos da reunião #${id} falhou: ${e.message}; nenhum plano passa sem ele.`); sup = null; }
  }
  const ins = db.prepare(`INSERT INTO reuniao_propostas(reuniao_id, ordem, proponente, titulo, porque, indicador, valor_atual, alvo, prazo_dias, risco,
    tipo, tarefa, supervisao, status, criado_em, parte, hipotese, executa) VALUES(?,?,?,?,?,?,?,?,?,?,'tarefa',?,?,?,?,'modelo',?,?)`);
  planos.forEach((pl, k) => {
    const sv = sup ? (sup.avaliacoes || []).find((a) => a.indice === k) : null;
    const codigo = conferirPlano(pl, ind, permitidos);
    const aprovado = Boolean(sv && sv.aprovado) && !codigo.length;
    const motivo = [sv && !sv.aprovado ? sv.motivo : null, ...codigo, !sv ? 'supervisor não avaliou' : null].filter(Boolean).join('; ') || sv.motivo;
    const origem = ideias.find((i) => i.n === pl.ideia);
    ins.run(id, ordemInicial + k + 1, origem ? origem.de : MODERADOR.nome, pl.titulo, pl.porque, pl.indicador, ind[pl.indicador] ?? null, pl.alvo, pl.prazo_dias, pl.risco,
      pl.como_testar, motivo, aprovado ? 'PROPOSTA' : 'REPROVADA', agora(), pl.hipotese, pl.executa);
  });
  Object.assign(modelo, { resumo: s.resumo, consensos: s.consensos || [], divergencias: s.divergencias || [], descartadas: s.descartadas || [], dados_que_faltam: s.dados_que_faltam || [] });
  gravar();
  if (tema.rodizio) definirConfig('reuniao_modelo_ultimo_tema', tema.chave);
}

// ---------------------------------------------------------------
// A reunião
// ---------------------------------------------------------------
function salvarFalas(id, falas) { db.prepare('UPDATE reunioes SET falas=? WHERE id=?').run(JSON.stringify(falas), id); }
function registrar(nivel, texto) { try { deps.agente.registrar(nivel, 'reuniao', texto); } catch { console.log(`[reuniao] ${texto}`); } }

// apenasModelo: só a parte 2 (o debate), para quando a parte 1 já rodou no dia
async function convocar({ origem = 'painel', telegram = true, tema = null, apenasModelo = false } = {}) {
  if (!deps) throw new Error('A reunião só acontece na instância principal do Radar (com o agente ligado).');
  if (emAndamento) throw new Error(`Já tem uma reunião acontecendo (#${emAndamento.reuniao_id}).`);
  if (!ia.disponivel()) throw new Error(`Sem IA, não há reunião: ${ia.motivoIndisponivel()}`);
  const inicio = agora();
  const comModelo = apenasModelo || obterConfig('reuniao_modelo') !== '0';
  const temaModelo = comModelo ? escolherTema(tema) : null;
  const id = Number(db.prepare("INSERT INTO reunioes(criado_em, origem, status, falas, tema) VALUES(?,?,'ANDAMENTO','[]',?)").run(inicio, origem, temaModelo ? temaModelo.nome : null).lastInsertRowid);
  emAndamento = { reuniao_id: id, participantes: [MODERADOR.id, ...PARTICIPANTES.map((p) => p.id)], falando: MODERADOR.id, fala: 'abrindo a reunião', etapa: 'pauta', tema: temaModelo ? temaModelo.nome : null };
  registrar('info', `Reunião #${id} convocada (${origem})${temaModelo ? `; modelo de negócio: ${temaModelo.nome}` : ''}.`);
  // roda em segundo plano: a tela acompanha pela GET /api/reunioes/:id
  conduzir(id, inicio, { telegram, temaModelo, apenasModelo }).catch((e) => {
    db.prepare("UPDATE reunioes SET status='ERRO', erro=?, concluida_em=? WHERE id=?").run(String(e.message).slice(0, 500), agora(), id);
    registrar('erro', `Reunião #${id} falhou: ${e.message}`);
  }).finally(() => { emAndamento = null; });
  return { id, tema: temaModelo ? temaModelo.nome : null };
}

async function conduzir(id, inicio, { telegram, temaModelo, apenasModelo = false }) {
  const pauta = montarPauta();
  const ind = pauta.indicadores_agora;
  const pautaTxt = JSON.stringify(pauta);
  const permitidos = numerosDaPauta(pauta);
  db.prepare('UPDATE reunioes SET pauta=? WHERE id=?').run(pautaTxt, id);
  const falas = [];
  const qtdParte1 = apenasModelo ? 0 : await parteOperacao(id, { pautaTxt, ind, permitidos, falas });
  // Parte 2: o debate do modelo de negócio. Se falhar, a parte 1 continua valendo (a ata e as propostas já estão gravadas).
  if (temaModelo) {
    // o debate vê da semana só o que serve ao negócio: no 1º debate (19/10) as réplicas pendentes, retomadas e horários
    // da pauta inteira puxaram a conversa de volta para o funil do Direct
    const pautaNegocio = JSON.stringify({ periodo: pauta.periodo, funil: { etapas: pauta.funil.etapas }, teste_gratis: pauta.teste_gratis,
      conteudo: pauta.conteudo, custos: pauta.custos, decisoes_anteriores: pauta.decisoes_anteriores });
    try { await debateModelo(id, { tema: temaModelo, pautaTxt: pautaNegocio, ind, falas, permitidosBase: permitidos, ordemInicial: qtdParte1 }); }
    catch (e) {
      if (apenasModelo) throw e;
      registrar('aviso', `Reunião #${id}: o debate do modelo de negócio não terminou (${e.message}); a parte 1 vale.`);
      const m = json(um('SELECT modelo FROM reunioes WHERE id=?', id).modelo, { tema: temaModelo.nome, pergunta: temaModelo.pergunta });
      db.prepare('UPDATE reunioes SET modelo=? WHERE id=?').run(JSON.stringify({ ...m, erro: String(e.message).slice(0, 300) }), id);
    }
  }
  const custo = um("SELECT SUM(custo_usd) c FROM ia_uso WHERE criado_em >= ? AND origem LIKE 'reuniao%'", inicio).c || 0;
  db.prepare("UPDATE reunioes SET status='CONCLUIDA', custo_usd=?, concluida_em=? WHERE id=?").run(custo, agora(), id);
  const n = um("SELECT COUNT(*) n FROM reuniao_propostas WHERE reuniao_id=? AND status='PROPOSTA'", id).n || 0;
  registrar('info', `Reunião #${id} concluída: ${n} decisão(ões) para o Isaac (US$ ${custo.toFixed(3)}).`);
  atualizarRelatorios(id);
  if (telegram) await enviarAta(id).catch((e) => registrar('aviso', `Ata da reunião #${id} não foi ao Telegram: ${e.message}`));
}

// Parte 1: cada robô fala da sua área e pode trazer UMA proposta; supervisor + código avaliam; o REI escolhe até 3.
// Devolve quantas propostas gravou (a parte 2 continua a numeração).
async function parteOperacao(id, { pautaTxt, ind, permitidos, falas }) {
  const cfg = deps.agente.obterCfg();
  for (const p of PARTICIPANTES) {
    emAndamento = { ...emAndamento, falando: p.id, fala: 'pensando…', etapa: 'falas' };
    let r;
    try { r = await reuniaoFala(p, pautaTxt, ind, falas); }
    catch (e) { falas.push({ id: p.id, nome: p.nome, cor: corDe(p.id), parte: 'operacao', texto: `(não conseguiu falar: ${e.message.slice(0, 120)})`, erro: true }); salvarFalas(id, falas); continue; }
    const texto = String(r.fala || '').trim();
    const inventados = numerosInventados(texto, permitidos);
    const prop = r.proposta && r.proposta.tem ? { ...r.proposta } : null;
    if (prop) delete prop.tem;
    falas.push({ id: p.id, nome: p.nome, cor: corDe(p.id), cargo: p.cargo, parte: 'operacao', texto, proposta: prop, numeros_fora_da_pauta: inventados.length ? inventados : undefined, em: agora() });
    emAndamento = { ...emAndamento, fala: texto };
    salvarFalas(id, falas);
  }
  // 17/10/2026 (4ª reunião de teste): quando o REI reescrevia as propostas, errava o sentido (tirou o "só Lara" e deixou
  // "nada a mudar") e nada chegava ao Isaac. Agora as candidatas são as propostas dos próprios robôs; o supervisor e o
  // código avaliam todas (1 rodada: quem propõe tem uma chance) e o REI só escolhe até 3 entre as aprovadas.
  const candidatas = falas.filter((f) => f.proposta).map((f) => ({ ...f.proposta, de: f.nome }));
  emAndamento = { ...emAndamento, falando: MODERADOR.id, fala: 'conferindo as propostas', etapa: 'supervisão' };
  let sup = { avaliacoes: [] };
  if (candidatas.length) {
    try { sup = await reuniaoSupervisor(pautaTxt, candidatas); }
    catch (e) { registrar('aviso', `Supervisor da reunião #${id} falhou: ${e.message}; nenhuma proposta passa sem ele.`); sup = null; }
  }
  const avaliacoes = candidatas.map((p, i) => {
    const sv = sup ? (sup.avaliacoes || []).find((a) => a.indice === i) : null;
    const codigo = conferirProposta(p, ind, permitidos, cfg);
    const aprovado = Boolean(sv && sv.aprovado) && !codigo.length;
    return { aprovado, motivo: [sv && !sv.aprovado ? sv.motivo : null, ...codigo, !sv ? 'supervisor não avaliou' : null].filter(Boolean).join('; ') || sv.motivo };
  });
  emAndamento = { ...emAndamento, fala: 'fechando a ata', etapa: 'ata' };
  const ata = await reuniaoAta(pautaTxt, ind, falas, candidatas.map((c, i) => ({ de: c.de, titulo: c.titulo, ...avaliacoes[i] })));
  const escolhidas = [...new Set((ata.escolhidas || []).filter((i) => Number.isInteger(i) && avaliacoes[i] && avaliacoes[i].aprovado))].slice(0, 3);
  const ins = db.prepare(`INSERT INTO reuniao_propostas(reuniao_id, ordem, proponente, titulo, porque, indicador, valor_atual, alvo, prazo_dias, risco,
    tipo, chave, valor, tarefa, supervisao, status, criado_em, parte) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'operacao')`);
  // escolhidas primeiro (na ordem do REI); as outras ficam no registro: aprovada e não escolhida = ARQUIVADA
  const ordem = [...escolhidas, ...candidatas.map((_, i) => i).filter((i) => !escolhidas.includes(i))];
  ordem.forEach((i, pos) => {
    const p = candidatas[i]; const av = avaliacoes[i];
    const status = escolhidas.includes(i) ? 'PROPOSTA' : av.aprovado ? 'ARQUIVADA' : 'REPROVADA';
    ins.run(id, pos + 1, p.de, p.titulo, p.porque, p.indicador, ind[p.indicador] ?? null, p.alvo, p.prazo_dias, p.risco,
      p.tipo, p.tipo === 'config' ? p.chave : null, p.tipo === 'config' ? String(p.valor).trim() : null, p.tipo === 'tarefa' ? p.tarefa : null,
      av.motivo, status, agora());
  });
  db.prepare('UPDATE reunioes SET ata=? WHERE id=?').run(ata.ata, id);
  return ordem.length;
}

// ---------------------------------------------------------------
// Decisão do Isaac
// ---------------------------------------------------------------
function obterProposta(id) { return db.prepare('SELECT * FROM reuniao_propostas WHERE id=?').get(Number(id)); }
function anotarTarefa(p) {
  const novo = !fs.existsSync(ARQ_TAREFAS);
  const ind = INDICADORES[p.indicador];
  const bloco = `${novo ? '# Tarefas aprovadas na sala de reunião\n\nCada item foi proposto pelos robôs, conferido pelo supervisor e aprovado pelo Isaac. A sessão do Claude Code que executar marca como feito com `POST /api/reunioes/propostas/:id/concluir`.\n' : ''}
## [ ] #${p.id} · ${p.titulo}
- Aprovada em ${new Date().toLocaleDateString('pt-BR')} (reunião #${p.reuniao_id}, ${p.parte === 'modelo' ? `plano do debate do modelo de negócio, ideia de ${p.proponente}` : `proposta de ${p.proponente}`})
- Tarefa: ${p.tarefa}${p.hipotese ? `\n- Hipótese: ${p.hipotese}` : ''}${p.executa ? `\n- Quem executa: ${p.executa}` : ''}
- Por quê: ${p.porque}
- Meta: ${ind ? ind.nome : p.indicador} de ${p.valor_inicial ?? p.valor_atual ?? '?'} para ${p.alvo} em ${p.prazo_dias} dias
- Risco: ${p.risco || '–'}
`;
  fs.mkdirSync(path.dirname(ARQ_TAREFAS), { recursive: true });
  fs.appendFileSync(ARQ_TAREFAS, bloco, 'utf8');
}
// toda decisão atualiza o relatório da reunião e a lista de decisões planejadas
function decidir(id, decisao, origem = 'painel') {
  const r = decidirProposta(id, decisao, origem);
  atualizarRelatorios(r.reuniao_id);
  return r;
}
function decidirProposta(id, decisao, origem) {
  const p = obterProposta(id);
  if (!p) throw new Error('Proposta não encontrada');
  if (p.status !== 'PROPOSTA') throw new Error(`A proposta #${p.id} já está ${p.status.toLowerCase()}.`);
  const novo = decisao === 'aprovar' ? 'APROVADA' : decisao === 'recusar' ? 'RECUSADA' : null;
  if (!novo) throw new Error('Decisão é aprovar ou recusar');
  // a meta passa a contar da decisão: o valor de partida é medido agora
  const inicial = novo === 'APROVADA' ? (lerIndicadores()[p.indicador] ?? p.valor_atual) : null;
  const r = db.prepare("UPDATE reuniao_propostas SET status=?, decidido_em=?, decidido_por=?, valor_inicial=? WHERE id=? AND status='PROPOSTA'")
    .run(novo, agora(), origem, inicial == null ? null : String(inicial), p.id);
  if (!r.changes) throw new Error(`A proposta #${p.id} acabou de ser decidida.`);
  if (novo === 'RECUSADA') { registrar('info', `Proposta #${p.id} recusada pelo Isaac (${origem}): ${p.titulo}`); return obterProposta(p.id); }
  if (p.tipo === 'config') {
    const erro = validarConfig(p.chave, p.valor);
    if (erro) {
      db.prepare("UPDATE reuniao_propostas SET status='ERRO', resultado=? WHERE id=?").run(erro, p.id);
      registrar('erro', `Proposta #${p.id} aprovada mas não aplicada: ${erro}`);
      return obterProposta(p.id);
    }
    try {
      deps.agente.salvarCfg({ [p.chave]: p.valor }, `reunião #${p.reuniao_id}, proposta #${p.id}`);
      db.prepare("UPDATE reuniao_propostas SET status='APLICADA', aplicado_em=? WHERE id=?").run(agora(), p.id);
      registrar('info', `Proposta #${p.id} aprovada e aplicada: ${p.chave} = ${p.valor}`);
    } catch (e) {
      db.prepare("UPDATE reuniao_propostas SET status='ERRO', resultado=? WHERE id=?").run(e.message, p.id);
      registrar('erro', `Proposta #${p.id} aprovada mas falhou ao aplicar: ${e.message}`);
    }
  } else {
    anotarTarefa({ ...p, valor_inicial: inicial });
    registrar('info', `Proposta #${p.id} aprovada: tarefa anotada para o Claude Code (${p.titulo})`);
  }
  return obterProposta(p.id);
}
function concluirTarefa(id) {
  const p = obterProposta(id);
  if (!p || p.tipo !== 'tarefa' || p.status !== 'APROVADA') throw new Error('Só tarefa aprovada pode ser marcada como feita');
  db.prepare("UPDATE reuniao_propostas SET status='CONCLUIDA', aplicado_em=? WHERE id=?").run(agora(), p.id);
  try {   // marca o item no arquivo das tarefas também
    const md = fs.readFileSync(ARQ_TAREFAS, 'utf8');
    fs.writeFileSync(ARQ_TAREFAS, md.replace(`## [ ] #${p.id} ·`, `## [x] #${p.id} ·`), 'utf8');
  } catch { /* arquivo apagado ou movido: o banco já registrou */ }
  registrar('info', `Tarefa #${p.id} feita: ${p.titulo}`);
  atualizarRelatorios(p.reuniao_id);
  return obterProposta(p.id);
}

// ---------------------------------------------------------------
// Leitura para a tela, a sala do Ao vivo e o Telegram
// ---------------------------------------------------------------
function comPropostas(r) {
  if (!r) return null;
  return { ...r, pauta: json(r.pauta, null), falas: json(r.falas, []), modelo: json(r.modelo, null),
    propostas: todos('SELECT * FROM reuniao_propostas WHERE reuniao_id=? ORDER BY ordem', r.id).map(enfeitar) };
}
function enfeitar(p) {
  const i = INDICADORES[p.indicador];
  return { ...p, indicador_nome: i ? i.nome : p.indicador, melhor: i ? i.melhor : null, config_atual: p.tipo === 'config' && deps ? deps.agente.obterCfg()[p.chave] : undefined };
}
function listar(limite = 20) {
  return todos('SELECT id, criado_em, origem, status, ata, tema, custo_usd, erro, concluida_em, relatorio FROM reunioes ORDER BY id DESC LIMIT ?', limite)
    .map((r) => ({ ...r, propostas: todos('SELECT status, COUNT(*) n FROM reuniao_propostas WHERE reuniao_id=? GROUP BY status', r.id) }));
}
function obter(id) { return comPropostas(db.prepare('SELECT * FROM reunioes WHERE id=?').get(Number(id))); }
function metas() {
  const ind = lerIndicadores();
  return decisoesAnteriores(ind).map((d) => ({ ...d, indicador_nome: (INDICADORES[d.indicador] || {}).nome || d.indicador }));
}
function tarefas() { return todos("SELECT * FROM reuniao_propostas WHERE tipo='tarefa' AND status IN ('APROVADA','CONCLUIDA') ORDER BY id DESC LIMIT 30").map(enfeitar); }
function estado() { return emAndamento ? { ...emAndamento } : null; }

const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function textoProposta(p) {
  const meta = `🎯 ${esc(p.indicador_nome)}: de ${esc(p.valor_atual ?? '?')} para <b>${esc(p.alvo)}</b> em ${p.prazo_dias} dias`;
  const mudanca = p.tipo === 'config' ? `⚙️ Muda sozinho ao aprovar: <code>${esc(p.chave)}</code> ${esc(p.config_atual)} → <b>${esc(p.valor)}</b>` : `📝 Vira tarefa para o Claude Code: ${esc(p.tarefa)}`;
  const modelo = p.parte === 'modelo';
  return [`<b>${modelo ? 'Plano' : 'Proposta'} #${p.id}</b> (${modelo ? 'ideia' : 'de'} ${esc(p.proponente)}): ${esc(p.titulo)}`,
    ...(p.hipotese ? [`💡 Hipótese: ${esc(p.hipotese)}`] : []), `Por quê: ${esc(p.porque)}`, meta, mudanca,
    ...(p.executa ? [`👷 Quem executa: ${esc(p.executa)}`] : []), `⚠️ Risco: ${esc(p.risco || '–')}`].join('\n');
}
async function enviarAta(id, chatId = null) {
  const r = obter(id);
  if (!r) return;
  const tg = deps.telegram;
  const op = chatId ? { chatId } : {};
  const botoes = (p) => ({ ...op, botoes: [[{ text: `✅ Aprovar #${p.id}`, callback_data: `reuap:${p.id}` }, { text: `✖️ Recusar #${p.id}`, callback_data: `reure:${p.id}` }]] });
  const parte1 = r.propostas.filter((p) => p.parte !== 'modelo');
  if (r.ata || parte1.length) {   // reunião só de debate (apenasModelo) não tem parte 1
    const ok = parte1.filter((p) => p.status === 'PROPOSTA');
    const fora = parte1.filter((p) => p.status === 'REPROVADA');
    await tg.enviar([`🗣 <b>Reunião #${r.id} · parte 1, operação do funil</b>`, '', esc(r.ata || ''), '',
      `${ok.length} proposta(s) para você decidir${fora.length ? ` · ${fora.length} barrada(s) pelo supervisor` : ''}.`].join('\n'), op);
    for (const p of ok) await tg.enviar(textoProposta(p), botoes(p));
  }
  const m = r.modelo;
  if (m) {
    const planos = r.propostas.filter((p) => p.parte === 'modelo');
    const okM = planos.filter((p) => p.status === 'PROPOSTA');
    const foraM = planos.filter((p) => p.status === 'REPROVADA');
    await tg.enviar([`🧭 <b>Reunião #${r.id} · parte 2, modelo de negócio</b>`, `Tema: <b>${esc(m.tema)}</b>`, '',
      m.erro ? `⚠️ O debate não terminou: ${esc(m.erro)}` : esc(m.resumo || ''),
      ...(m.divergencias || []).slice(0, 2).map((d) => `↔️ ${esc(d.ponto)}`), '',
      `${okM.length} plano(s) para você decidir${foraM.length ? ` · ${foraM.length} barrado(s) pelo supervisor` : ''}.`].join('\n'), op);
    for (const p of okM) await tg.enviar(textoProposta(p), botoes(p));
  }
  const fr = falhasDosRobos(7, r.concluida_em || r.criado_em);
  if (fr.robos.length || fr.dms_em_erro.length) {
    const users = fr.dms_em_erro.slice(0, 8).map((e) => `@${esc(e.username)}`).join(', ') + (fr.dms_em_erro.length > 8 ? ` e mais ${fr.dms_em_erro.length - 8}` : '');
    await tg.enviar([`🛠 <b>Robôs com falha (7 dias)</b>`,
      ...fr.robos.map((x) => `• <b>${esc(x.robo)}</b>: ${x.erros} erro(s), ${x.avisos} aviso(s). Último: ${esc(x.ultimo.slice(0, 140))}`),
      ...(fr.dms_em_erro.length ? [`• ${fr.dms_em_erro.length} DM(s) em ERRO esperando revisão (nunca reenviadas sozinhas): ${users}`] : []),
      'Detalhes no relatório.'].join('\n'), op);
  }
  await tg.enviarDocumento(`reuniao-${r.id}-${diaArquivo(r.criado_em)}.html`, relatorioHtml(r),
    `📄 Relatório da reunião #${r.id}: as conversas inteiras, as decisões planejadas e por quê.`, op);
}

// ---------------------------------------------------------------
// Relatórios (19/10/2026): um por reunião e a lista de todas as decisões planejadas, em relatorios/reunioes/.
// Regerados ao fim da reunião e a cada decisão do Isaac; o HTML (mesmo conteúdo) vai ao Telegram e abre no painel.
// ---------------------------------------------------------------
const FUSO = 'America/Sao_Paulo';
const dataHora = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–');
const diaArquivo = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: FUSO });
const linha1 = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
const ROTULO_STATUS = {
  PROPOSTA: 'esperando o Isaac', APROVADA: 'aprovada: tarefa para o Claude Code', APLICADA: 'aprovada e aplicada', RECUSADA: 'recusada pelo Isaac',
  REPROVADA: 'barrada pelo supervisor', ARQUIVADA: 'passou no supervisor, o REI não escolheu', CONCLUIDA: 'feita', ERRO: 'erro ao aplicar',
};
const RODADAS = { ideias: 'Rodada 1 · cada um traz uma alternativa', debate: 'Rodada 2 · debate: cada um responde à ideia de outro', resposta: 'Rodada 3 · os autores respondem às críticas' };
const caminhoRelatorio = (r) => path.join(PASTA_RELATORIOS, `reuniao-${r.id}-${diaArquivo(r.criado_em)}.md`);

function blocoDecisao(p, extra = []) {
  const L = [`### #${p.id} · ${linha1(p.titulo)}`, '',
    `- **Situação:** ${ROTULO_STATUS[p.status] || p.status}${p.decidido_em ? ` (${dataHora(p.decidido_em)})` : ''}`,
    `- **De onde veio:** ${p.parte === 'modelo' ? `debate do modelo de negócio, ideia de ${p.proponente}` : `operação do funil, proposta de ${p.proponente}`}`];
  if (p.hipotese) L.push(`- **Hipótese:** ${linha1(p.hipotese)}`);
  L.push(`- **Por quê:** ${linha1(p.porque)}`);
  L.push(p.tipo === 'config' ? `- **Mudança:** \`${p.chave}\` de ${p.config_atual ?? '–'} para **${p.valor}** (aplica sozinha ao aprovar)` : `- **O que fazer:** ${linha1(p.tarefa)}`);
  if (p.executa) L.push(`- **Quem executa:** ${p.executa}`);
  L.push(`- **Meta:** ${p.indicador_nome} de ${p.valor_inicial ?? p.valor_atual ?? '?'} para **${p.alvo}** em ${p.prazo_dias} dias`);
  L.push(...extra, `- **Risco:** ${linha1(p.risco) || '–'}`, `- **Supervisor:** ${linha1(p.supervisao) || '–'}`);
  if (p.resultado) L.push(`- **Resultado:** ${linha1(p.resultado)}`);
  return [...L, ''];
}
function linhasFala(f) {
  if (f.rodada === 'debate' && f.responde_a) return [`**${f.nome} → ${f.responde_a}** (${f.posicao}, ideia ${f.ideia_n}): ${linha1(f.texto)}`, ''];
  const L = [`**${f.nome}**${f.cargo ? ` · ${f.cargo}` : ''}: ${linha1(f.texto)}`];
  if (f.rodada === 'ideias' && f.ideia) L.push('', `> 💡 Ideia ${f.ideia_n}: **${linha1(f.ideia.titulo)}**. Hipótese: ${linha1(f.ideia.hipotese)}`);
  else if (f.rodada === 'resposta' && f.ideia) L.push('', `> ✏️ Ideia ${f.ideia_n} ajustada: **${linha1(f.ideia.titulo)}**. Hipótese: ${linha1(f.ideia.hipotese)}`);
  else if (f.proposta) L.push('', `> 💡 Proposta: ${linha1(f.proposta.titulo)}`);
  if (f.numeros_fora_da_pauta) L.push('', `> ⚠️ número fora da pauta: ${f.numeros_fora_da_pauta.join(', ')}`);
  return [...L, ''];
}

// Robôs com falha (19/10/2026, pedido do Isaac: "me reportar de algum agente com falha"): erros e avisos do agente_log
// nos últimos dias, por robô (ciclos das FICHAS), e DMs que terminaram em ERRO. Entra no relatório e na ata do Telegram.
function falhasDosRobos(dias = 7, ateIso = null) {
  const ate = ateIso || agora();
  const desde = new Date(Date.parse(ate) - dias * 86400000).toISOString();
  const donoDe = (ciclo) => FICHAS.find((f) => (f.ciclos || []).includes(ciclo));
  const porRobo = new Map();
  for (const l of todos(`SELECT ciclo, nivel, COUNT(*) n, MAX(id) ultimo FROM agente_log WHERE nivel IN ('erro','aviso') AND criado_em >= ? AND criado_em <= ?
      GROUP BY ciclo, nivel`, desde, ate)) {
    const f = donoDe(l.ciclo);
    const nome = f ? f.nome : `sistema (${l.ciclo})`;
    const x = porRobo.get(nome) || { robo: nome, cargo: f ? f.cargo : '', erros: 0, avisos: 0, ultimoId: 0 };
    if (l.nivel === 'erro') x.erros += l.n; else x.avisos += l.n;
    x.ultimoId = Math.max(x.ultimoId, l.ultimo);
    porRobo.set(nome, x);
  }
  const lista = [...porRobo.values()].map((x) => {
    const u = um('SELECT texto, criado_em FROM agente_log WHERE id=?', x.ultimoId);
    return { robo: x.robo, cargo: x.cargo, erros: x.erros, avisos: x.avisos, ultimo: linha1(u.texto).slice(0, 220), quando: u.criado_em };
  }).sort((a, b) => b.erros - a.erros || b.avisos - a.avisos);
  const dms = todos("SELECT id, tipo, username, substr(erro, 1, 160) erro FROM envios WHERE status='ERRO' AND criado_em >= ? AND criado_em <= ? ORDER BY id DESC", desde, ate);
  return { dias, robos: lista, dms_em_erro: dms };
}
function linhasFalhas(fr) {
  if (!fr.robos.length && !fr.dms_em_erro.length) return [`Nenhuma falha registrada nos últimos ${fr.dias} dias.`, ''];
  return [
    ...fr.robos.map((x) => `- **${x.robo}**${x.cargo ? ` (${x.cargo})` : ''}: ${x.erros} erro(s), ${x.avisos} aviso(s). Último em ${dataHora(x.quando)}: ${x.ultimo}`),
    ...linhasDmsEmErro(fr.dms_em_erro),
    '',
  ];
}
// as 3 mais recentes uma a uma; o resto agrupado por tipo e motivo (em 19/10 eram 40+ follow-ups INCERTO de 10–15/10)
function linhasDmsEmErro(dms) {
  if (!dms.length) return [];
  const motivo = (e) => linha1(String(e.erro || '').split(/[(:]/)[0]).slice(0, 60) || 'sem motivo';
  const grupos = new Map();
  for (const e of dms.slice(3)) { const k = `${e.tipo}: ${motivo(e)}`; grupos.set(k, (grupos.get(k) || 0) + 1); }
  return [`- **DMs em ERRO esperando revisão (nunca reenviadas sozinhas): ${dms.length}.** Mais recentes: ${dms.slice(0, 3).map((e) => `#${e.id} ${e.tipo} @${e.username} (${linha1(e.erro).slice(0, 110)})`).join('; ')}${grupos.size ? `. As outras: ${[...grupos].map(([k, n]) => `${k} (${n})`).join('; ')}` : ''}`];
}

function relatorioMd(r) {
  const L = [];
  const falas = r.falas || [];
  const parte1 = falas.filter((f) => f.parte !== 'modelo');
  const parte2 = falas.filter((f) => f.parte === 'modelo');
  const m = r.modelo;
  const props = r.propostas || [];
  const valem = props.filter((p) => !['REPROVADA', 'ARQUIVADA'].includes(p.status)).sort((a, b) => (a.parte === 'modelo' ? 0 : 1) - (b.parte === 'modelo' ? 0 : 1));
  const esperando = props.filter((p) => p.status === 'PROPOSTA').length;
  L.push(`# Reunião #${r.id} · ${dataHora(r.criado_em)}`, '');
  L.push(`Convocada por: ${r.origem} · ${r.status === 'CONCLUIDA' ? 'concluída' : r.status === 'ERRO' ? `com erro (${linha1(r.erro)})` : 'acontecendo'} · custo da IA: US$ ${Number(r.custo_usd || 0).toFixed(3).replace('.', ',')} · participantes: REI, ${PARTICIPANTES.map((p) => p.nome).join(', ')}`, '');
  L.push('## Resumo para o Isaac', '');
  if (r.ata) L.push(`- **Parte 1, operação do funil:** ${linha1(r.ata)}`);
  if (m) L.push(`- **Parte 2, modelo de negócio (${m.tema}):** ${m.erro ? `o debate não terminou (${linha1(m.erro)})` : linha1(m.resumo) || '–'}`);
  L.push(`- **Esperando a sua decisão:** ${esperando} (tela Reunião do painel ou os botões no Telegram)`, '');
  L.push('## Robôs com falha (7 dias até a reunião)', '', ...linhasFalhas(falhasDosRobos(7, r.concluida_em || r.criado_em)));
  L.push('## Decisões planejadas', '');
  if (valem.length) for (const p of valem) L.push(...blocoDecisao(p));
  else L.push('Nenhuma decisão passou pelo supervisor nesta reunião.', '');

  if (m) {
    L.push(`## Parte 2 · Modelo de negócio: ${m.tema}`, '', `**Pergunta do REI:** ${linha1(m.pergunta)}`, '');
    for (const rod of Object.keys(RODADAS)) {
      const fs2 = parte2.filter((f) => f.rodada === rod);
      if (fs2.length) { L.push(`### ${RODADAS[rod]}`, ''); for (const f of fs2) L.push(...linhasFala(f)); }
    }
    if (!m.erro) {
      L.push('### O que a sala concluiu', '');
      if ((m.consensos || []).length) L.push('**Consensos**', '', ...m.consensos.map((c) => `- ${linha1(c)}`), '');
      if ((m.divergencias || []).length) L.push('**Divergências**', '', ...m.divergencias.map((d) => `- **${linha1(d.ponto)}**: a favor, ${linha1(d.a_favor)}; contra, ${linha1(d.contra)}`), '');
      if ((m.descartadas || []).length) L.push('**Ideias descartadas**', '', ...m.descartadas.map((d) => `- **${linha1(d.ideia)}**: ${linha1(d.motivo)}`), '');
      if ((m.dados_que_faltam || []).length) L.push('**Dados que faltam**', '', ...m.dados_que_faltam.map((d) => `- ${linha1(d)}`), '');
      const barrados = props.filter((p) => p.parte === 'modelo' && p.status === 'REPROVADA');
      if (barrados.length) L.push('**Planos barrados pelo supervisor**', '', ...barrados.map((p) => `- **${linha1(p.titulo)}** (ideia de ${p.proponente}): ${linha1(p.supervisao)}`), '');
    }
  }

  if (parte1.length || r.ata) {
    L.push('## Parte 1 · Operação do funil', '', '### Conversa', '');
    for (const f of parte1) L.push(...linhasFala(f));
    if (r.ata) L.push('### Ata do REI', '', linha1(r.ata), '');
    const outras = props.filter((p) => p.parte !== 'modelo' && ['REPROVADA', 'ARQUIVADA'].includes(p.status));
    if (outras.length) L.push('### Outras propostas', '', ...outras.map((p) => `- **${linha1(p.titulo)}** (de ${p.proponente}, ${ROTULO_STATUS[p.status]}): ${linha1(p.supervisao)}`), '');
  }

  const mt = metas();
  if (mt.length) L.push('## Metas aprovadas em acompanhamento', '', ...mt.map((x) => `- **#${x.id} ${linha1(x.titulo)}**: ${x.indicador_nome} começou em ${x.valor_inicial ?? '–'}, agora ${x.valor_agora ?? '–'}, meta ${x.alvo} (${x.situacao})`), '');

  const pa = r.pauta;
  if (pa && pa.funil) {
    L.push('## Números da semana usados na reunião', '', ...pa.funil.etapas.map((e) => `- ${e.etapa}: ${e.taxa_pct ?? '–'}% (semana anterior ${e.semana_anterior_pct ?? '–'}%, meta ${e.meta_pct}%, base ${e.base})`));
    const tg = pa.teste_gratis || {};
    L.push(`- Teste grátis: ${tg.em_teste_agora ?? '–'} em teste agora, ${tg.testes_vencidos_sem_assinar ?? '–'} vencidos sem assinar, ${tg.assinaturas_pagas ?? '–'} assinaturas pagas`, '');
  }
  const pm = m && m.pauta;
  if (pm) {
    L.push('## Números do modelo de negócio usados no debate', '');
    L.push(`- Leads que já responderam: ${pm.leads_que_ja_responderam}`);
    L.push(...(pm.como_dizem_que_precificam_hoje || []).map((x) => `- Dizem que precificam com ${x.usa}: ${x.leads}`));
    if (pm.intencao_das_respostas) L.push(`- Intenção das respostas (Jev, ${pm.intencao_das_respostas.leads_classificados_pelo_jev} leads): ${pm.intencao_das_respostas.por_intencao.map((x) => `${x.intencao} ${x.leads}`).join('; ')}`);
    L.push(`- Resposta por segmento: ${(pm.resposta_por_segmento || []).map((x) => `${x.grupo} ${x.responderam}/${x.abordados}`).join('; ')}`);
    L.push(`- Resposta por porte: ${(pm.resposta_por_porte || []).map((x) => `${x.grupo} ${x.responderam}/${x.abordados}`).join('; ')}`, '');
  }
  return L.join('\n');
}

function decisoesMd() {
  const todasP = todos("SELECT p.*, r.criado_em reuniao_em FROM reuniao_propostas p JOIN reunioes r ON r.id=p.reuniao_id WHERE p.status NOT IN ('REPROVADA','ARQUIVADA') ORDER BY p.id DESC").map(enfeitar);
  const agoraMeta = new Map(metas().map((x) => [x.id, x]));
  const origemDe = (p) => `- **Reunião:** #${p.reuniao_id} de ${dataHora(p.reuniao_em)} (reuniao-${p.reuniao_id}-${diaArquivo(p.reuniao_em)}.md)`;
  const grupo = (titulo, lista, detalhe) => [`## ${titulo} (${lista.length})`, '', ...(lista.length ? lista.flatMap(detalhe) : ['Nenhuma.', ''])];
  const curta = (p) => [`- **#${p.id} ${linha1(p.titulo)}** · ${p.parte === 'modelo' ? 'modelo de negócio' : 'operação'} · reunião #${p.reuniao_id} · ${ROTULO_STATUS[p.status]} em ${dataHora(p.decidido_em || p.aplicado_em)}`];
  return [
    '# Decisões planejadas nas reuniões dos robôs', '',
    `Atualizado em ${dataHora(agora())}. Cada decisão saiu de uma reunião, passou pelo supervisor e espera (ou já teve) o OK do Isaac. O relatório completo de cada reunião, com a conversa inteira, está nesta pasta.`, '',
    ...grupo('Esperando o Isaac', todasP.filter((p) => p.status === 'PROPOSTA'), (p) => blocoDecisao(p, [origemDe(p)])),
    ...grupo('Aprovadas, em andamento', todasP.filter((p) => ['APROVADA', 'APLICADA'].includes(p.status)), (p) => {
      const a = agoraMeta.get(p.id);
      return blocoDecisao(p, [origemDe(p), ...(a ? [`- **Agora:** ${a.valor_agora ?? '–'} (${a.situacao})`] : [])]);
    }),
    ...grupo('Feitas', todasP.filter((p) => p.status === 'CONCLUIDA'), curta), '',
    ...grupo('Recusadas pelo Isaac', todasP.filter((p) => p.status === 'RECUSADA').slice(0, 15), curta), '',
  ].join('\n');
}

// Markdown → HTML só do que os relatórios usam (#, -, >, **negrito**, `código`)
const CSS_RELATORIO = `:root{--fundo:#fff;--texto:#1b1b1b;--suave:#5a5a5a;--borda:#e6e1dc;--laranja:#d45500;--card:#faf6f2}
@media (prefers-color-scheme:dark){:root{--fundo:#141414;--texto:#ececec;--suave:#a9a9a9;--borda:#34302c;--laranja:#ff8a3d;--card:#1e1b18}}
*{box-sizing:border-box}body{margin:0;background:var(--fundo);color:var(--texto);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:760px;margin:0 auto;padding:20px 16px 48px;overflow-wrap:anywhere}
h1{font-size:1.45rem;margin:.2em 0 .4em;color:var(--laranja)}h2{font-size:1.18rem;margin:1.8em 0 .6em;padding-bottom:.3em;border-bottom:2px solid var(--laranja)}
h3{font-size:1rem;margin:1.4em 0 .4em}p{margin:.45em 0}ul{padding-left:1.2em;margin:.4em 0 .8em}li{margin:.25em 0}
blockquote{margin:.2em 0 .9em;padding:.5em .8em;background:var(--card);border-left:3px solid var(--laranja);border-radius:4px;color:var(--suave)}
code{background:var(--card);border:1px solid var(--borda);border-radius:4px;padding:0 4px;font-size:.9em}b{font-weight:650}`;
function mdParaHtml(md, titulo) {
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const out = [];
  let lista = false;
  const fecha = () => { if (lista) { out.push('</ul>'); lista = false; } };
  for (const l of String(md).split('\n')) {
    let mm;
    if ((mm = l.match(/^(#{1,3}) (.*)$/))) { fecha(); out.push(`<h${mm[1].length}>${inline(mm[2])}</h${mm[1].length}>`); }
    else if ((mm = l.match(/^- (.*)$/))) { if (!lista) { out.push('<ul>'); lista = true; } out.push(`<li>${inline(mm[1])}</li>`); }
    else if ((mm = l.match(/^> (.*)$/))) { fecha(); out.push(`<blockquote>${inline(mm[1])}</blockquote>`); }
    else if (!l.trim()) fecha();
    else { fecha(); out.push(`<p>${inline(l)}</p>`); }
  }
  fecha();
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titulo)}</title><style>${CSS_RELATORIO}</style></head><body><main>\n${out.join('\n')}\n</main></body></html>`;
}
function relatorioHtml(r) { return mdParaHtml(relatorioMd(r), `Reunião #${r.id}`); }
function relatorio(id, formato = 'html') {
  const r = obter(id);
  if (!r) return null;
  return formato === 'md' ? relatorioMd(r) : relatorioHtml(r);
}
function atualizarRelatorios(reuniaoId) {
  try {
    fs.mkdirSync(PASTA_RELATORIOS, { recursive: true });
    const r = reuniaoId ? obter(reuniaoId) : null;
    if (r && r.status !== 'ANDAMENTO') {
      const arq = caminhoRelatorio(r);
      fs.writeFileSync(arq, relatorioMd(r), 'utf8');
      const rel = path.relative(path.join(__dirname, '..'), arq).replace(/\\/g, '/');
      if (r.relatorio !== rel) db.prepare('UPDATE reunioes SET relatorio=? WHERE id=?').run(rel, r.id);
    }
    fs.writeFileSync(ARQ_DECISOES, decisoesMd(), 'utf8');
  } catch (e) { registrar('aviso', `Relatório da reunião #${reuniaoId} não foi gravado: ${e.message}`); }
}

// ---------------------------------------------------------------
function iniciar(d) {
  deps = d;
  // presa em ANDAMENTO por queda do servidor: não volta sozinha
  db.prepare("UPDATE reunioes SET status='ERRO', erro='servidor reiniciou no meio da reunião' WHERE status='ANDAMENTO'").run();
  // reuniões que terminaram antes de existir o relatório (ou cujo arquivo sumiu) ganham o seu
  for (const r of todos("SELECT id, relatorio FROM reunioes WHERE status='CONCLUIDA' ORDER BY id")) {
    if (!r.relatorio || !fs.existsSync(path.join(__dirname, '..', r.relatorio))) atualizarRelatorios(r.id);
  }
  const tg = d.telegram;
  tg.registrarComando('reuniao', async ({ chatId, args }) => {
    try {
      // "/reuniao debate [tema]" = só a parte 2; "/reuniao [tema]" = as duas partes
      const m = String(args || '').match(/^debate\b\s*(.*)$/i);
      const r = await convocar({ origem: 'telegram', tema: (m ? m[1] : args) || null, apenasModelo: Boolean(m) });
      return tg.enviar(`🗣 Reunião #${r.id} convocada. ${m ? 'Só o debate' : 'Parte 1: o funil da semana'}${r.tema ? `${m ? '' : '; parte 2:'} do modelo de negócio, tema <b>${esc(r.tema)}</b>` : ''}. A ata e o relatório chegam aqui em ${m ? 'uns 3' : 'uns 4'} minutos.`, { chatId });
    } catch (e) { return tg.enviar(`⚠️ ${esc(e.message)}`, { chatId }); }
  }, { ajuda: `Convoca a reunião dos robôs (funil + debate do modelo de negócio). Tema opcional: ${TEMAS_MODELO.map((t) => t.chave).join(', ')} ou um assunto livre; "/reuniao debate [tema]" faz só o debate`, secao: 'Relatórios' });
  const decidirTg = (decisao) => ({ chatId, valor }) => {
    try {
      const p = decidir(valor, decisao, 'telegram');
      const txt = p.status === 'APLICADA' ? `✅ Proposta #${p.id} aprovada e aplicada: ${esc(p.chave)} = ${esc(p.valor)}.`
        : p.status === 'APROVADA' ? `✅ Proposta #${p.id} aprovada: virou tarefa para a próxima sessão do Claude Code.`
          : p.status === 'RECUSADA' ? `✖️ Proposta #${p.id} recusada.` : `⚠️ Proposta #${p.id}: ${esc(p.resultado || p.status)}`;
      return tg.enviar(txt, { chatId });
    } catch (e) { return tg.enviar(`⚠️ ${esc(e.message)}`, { chatId }); }
  };
  tg.registrarCallback('reuap', decidirTg('aprovar'));
  tg.registrarCallback('reure', decidirTg('recusar'));
  // Segunda 09:00, uma vez por dia (o GIL manda o funil às 08:30)
  setInterval(() => {
    const x = new Date();
    const dia = x.toLocaleDateString('en-CA');
    if (x.getDay() !== 1 || x.getHours() !== 9 || x.getMinutes() > 5 || obterConfig('reuniao_ultima_dia') === dia) return;
    definirConfig('reuniao_ultima_dia', dia);
    convocar({ origem: 'segunda 09:00' }).catch((e) => registrar('aviso', `Reunião de segunda não aconteceu: ${e.message}`));
  }, 60000).unref();
}

module.exports = {
  iniciar, convocar, decidir, concluirTarefa, listar, obter, metas, tarefas, estado, enviarAta, montarPauta, montarPautaModelo, conferirProposta, conferirPlano,
  validarConfig, numerosInventados, escolherTema, relatorio, relatorioMd, mdParaHtml, decisoesMd, falhasDosRobos, INDICADORES, CONFIG_PERMITIDA, PARTICIPANTES, TEMAS_MODELO,
};
