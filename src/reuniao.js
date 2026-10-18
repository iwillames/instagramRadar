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
// Toda segunda 09:00 (depois do GIL, 08:30), pelo botão "Convocar reunião" ou /reuniao no Telegram. ~US$ 0,05 por reunião.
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
  video_diario_lara: { desc: 'vídeo diário: 1 = alterna Lara e BICO; 0 = só BICO (não existe só Lara)', valores: ['0', '1'] },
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
  { id: 'teo', nome: 'TEO', cargo: 'conteúdo (Reels do BICO e da Lara, TikTok)', foco: 'alcance, visitas ao perfil e cliques no site que o conteúdo traz' },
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
- JÁ EXISTE (não proponha de novo): a réplica pede os números de UMA peça a quem diz que já tem método e faz a conta no Direct; o link de teste é sempre /cadastro com 14 dias grátis; o vídeo diário alterna Lara e BICO (não existe opção "só Lara").`;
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
// A reunião
// ---------------------------------------------------------------
function salvarFalas(id, falas) { db.prepare('UPDATE reunioes SET falas=? WHERE id=?').run(JSON.stringify(falas), id); }
function registrar(nivel, texto) { try { deps.agente.registrar(nivel, 'reuniao', texto); } catch { console.log(`[reuniao] ${texto}`); } }

async function convocar({ origem = 'painel', telegram = true } = {}) {
  if (!deps) throw new Error('A reunião só acontece na instância principal do Radar (com o agente ligado).');
  if (emAndamento) throw new Error(`Já tem uma reunião acontecendo (#${emAndamento.reuniao_id}).`);
  if (!ia.disponivel()) throw new Error(`Sem IA, não há reunião: ${ia.motivoIndisponivel()}`);
  const inicio = agora();
  const id = Number(db.prepare("INSERT INTO reunioes(criado_em, origem, status, falas) VALUES(?,?,'ANDAMENTO','[]')").run(inicio, origem).lastInsertRowid);
  emAndamento = { reuniao_id: id, participantes: [MODERADOR.id, ...PARTICIPANTES.map((p) => p.id)], falando: MODERADOR.id, fala: 'abrindo a reunião', etapa: 'pauta' };
  registrar('info', `Reunião #${id} convocada (${origem}).`);
  // roda em segundo plano: a tela acompanha pela GET /api/reunioes/:id
  conduzir(id, inicio, { telegram }).catch((e) => {
    db.prepare("UPDATE reunioes SET status='ERRO', erro=?, concluida_em=? WHERE id=?").run(String(e.message).slice(0, 500), agora(), id);
    registrar('erro', `Reunião #${id} falhou: ${e.message}`);
  }).finally(() => { emAndamento = null; });
  return { id };
}

async function conduzir(id, inicio, { telegram }) {
  const pauta = montarPauta();
  const ind = pauta.indicadores_agora;
  const pautaTxt = JSON.stringify(pauta);
  const permitidos = numerosDaPauta(pauta);
  const cfg = deps.agente.obterCfg();
  db.prepare('UPDATE reunioes SET pauta=? WHERE id=?').run(pautaTxt, id);
  const falas = [];
  for (const p of PARTICIPANTES) {
    emAndamento = { ...emAndamento, falando: p.id, fala: 'pensando…', etapa: 'falas' };
    let r;
    try { r = await reuniaoFala(p, pautaTxt, ind, falas); }
    catch (e) { falas.push({ id: p.id, nome: p.nome, cor: corDe(p.id), texto: `(não conseguiu falar: ${e.message.slice(0, 120)})`, erro: true }); salvarFalas(id, falas); continue; }
    const texto = String(r.fala || '').trim();
    const inventados = numerosInventados(texto, permitidos);
    const prop = r.proposta && r.proposta.tem ? { ...r.proposta } : null;
    if (prop) delete prop.tem;
    falas.push({ id: p.id, nome: p.nome, cor: corDe(p.id), cargo: p.cargo, texto, proposta: prop, numeros_fora_da_pauta: inventados.length ? inventados : undefined, em: agora() });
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
    tipo, chave, valor, tarefa, supervisao, status, criado_em) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  // escolhidas primeiro (na ordem do REI); as outras ficam no registro: aprovada e não escolhida = ARQUIVADA
  const ordem = [...escolhidas, ...candidatas.map((_, i) => i).filter((i) => !escolhidas.includes(i))];
  ordem.forEach((i, pos) => {
    const p = candidatas[i]; const av = avaliacoes[i];
    const status = escolhidas.includes(i) ? 'PROPOSTA' : av.aprovado ? 'ARQUIVADA' : 'REPROVADA';
    ins.run(id, pos + 1, p.de, p.titulo, p.porque, p.indicador, ind[p.indicador] ?? null, p.alvo, p.prazo_dias, p.risco,
      p.tipo, p.tipo === 'config' ? p.chave : null, p.tipo === 'config' ? String(p.valor).trim() : null, p.tipo === 'tarefa' ? p.tarefa : null,
      av.motivo, status, agora());
  });
  const propostas = escolhidas;
  const custo = um("SELECT SUM(custo_usd) c FROM ia_uso WHERE criado_em >= ? AND origem LIKE 'reuniao%'", inicio).c || 0;
  db.prepare("UPDATE reunioes SET status='CONCLUIDA', ata=?, custo_usd=?, concluida_em=? WHERE id=?").run(ata.ata, custo, agora(), id);
  const n = propostas.length;
  registrar('info', `Reunião #${id} concluída: ${n} proposta(s) para o Isaac aprovar (US$ ${custo.toFixed(3)}).`);
  if (telegram) await enviarAta(id).catch((e) => registrar('aviso', `Ata da reunião #${id} não foi ao Telegram: ${e.message}`));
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
- Aprovada em ${new Date().toLocaleDateString('pt-BR')} (reunião #${p.reuniao_id}, proposta de ${p.proponente})
- Tarefa: ${p.tarefa}
- Por quê: ${p.porque}
- Meta: ${ind ? ind.nome : p.indicador} de ${p.valor_inicial ?? p.valor_atual ?? '?'} para ${p.alvo} em ${p.prazo_dias} dias
- Risco: ${p.risco || '–'}
`;
  fs.mkdirSync(path.dirname(ARQ_TAREFAS), { recursive: true });
  fs.appendFileSync(ARQ_TAREFAS, bloco, 'utf8');
}
function decidir(id, decisao, origem = 'painel') {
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
  return obterProposta(p.id);
}

// ---------------------------------------------------------------
// Leitura para a tela, a sala do Ao vivo e o Telegram
// ---------------------------------------------------------------
function comPropostas(r) {
  if (!r) return null;
  return { ...r, pauta: json(r.pauta, null), falas: json(r.falas, []),
    propostas: todos('SELECT * FROM reuniao_propostas WHERE reuniao_id=? ORDER BY ordem', r.id).map(enfeitar) };
}
function enfeitar(p) {
  const i = INDICADORES[p.indicador];
  return { ...p, indicador_nome: i ? i.nome : p.indicador, melhor: i ? i.melhor : null, config_atual: p.tipo === 'config' && deps ? deps.agente.obterCfg()[p.chave] : undefined };
}
function listar(limite = 20) {
  return todos('SELECT id, criado_em, origem, status, ata, custo_usd, erro, concluida_em FROM reunioes ORDER BY id DESC LIMIT ?', limite)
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
  return [`<b>Proposta #${p.id}</b> (de ${esc(p.proponente)}): ${esc(p.titulo)}`, `Por quê: ${esc(p.porque)}`, meta, mudanca, `⚠️ Risco: ${esc(p.risco || '–')}`].join('\n');
}
async function enviarAta(id, chatId = null) {
  const r = obter(id);
  if (!r) return;
  const tg = deps.telegram;
  const ok = r.propostas.filter((p) => p.status === 'PROPOSTA');
  const fora = r.propostas.filter((p) => p.status === 'REPROVADA');
  await tg.enviar([`🗣 <b>Reunião #${r.id} · ata do REI</b>`, '', esc(r.ata || ''), '',
    `${ok.length} proposta(s) para você decidir${fora.length ? ` · ${fora.length} barrada(s) pelo supervisor` : ''}. A conversa inteira fica na tela Reunião do painel.`].join('\n'), chatId ? { chatId } : {});
  for (const p of ok) {
    await tg.enviar(textoProposta(p), { ...(chatId ? { chatId } : {}), botoes: [[{ text: `✅ Aprovar #${p.id}`, callback_data: `reuap:${p.id}` }, { text: `✖️ Recusar #${p.id}`, callback_data: `reure:${p.id}` }]] });
  }
}

// ---------------------------------------------------------------
function iniciar(d) {
  deps = d;
  // presa em ANDAMENTO por queda do servidor: não volta sozinha
  db.prepare("UPDATE reunioes SET status='ERRO', erro='servidor reiniciou no meio da reunião' WHERE status='ANDAMENTO'").run();
  const tg = d.telegram;
  tg.registrarComando('reuniao', async ({ chatId }) => {
    try { const r = await convocar({ origem: 'telegram' }); return tg.enviar(`🗣 Reunião #${r.id} convocada. Os robôs estão conversando; a ata chega aqui em cerca de 1 minuto.`, { chatId }); }
    catch (e) { return tg.enviar(`⚠️ ${esc(e.message)}`, { chatId }); }
  }, { ajuda: 'Convoca a reunião dos robôs: metas e propostas para você aprovar', secao: 'Relatórios' });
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

module.exports = { iniciar, convocar, decidir, concluirTarefa, listar, obter, metas, tarefas, estado, montarPauta, conferirProposta, validarConfig, numerosInventados, INDICADORES, CONFIG_PERMITIDA, PARTICIPANTES };
