'use strict';
// ============================================================
// Estado de cada robô do Radar para a sala do Ao vivo (16/10/2026, pedido do Isaac: "quadro gráfico fraquinho").
// Um robô por função, com nome fixo, estado (trabalhando / esperando / fora do horário / pausado / erro),
// o que está fazendo agora, a última ação, o número do dia e quando age de novo. Só LÊ: configuração do agente,
// agente_log, envios, engajamentos e o estado dos módulos de vídeo/Telegram que o servidor passa em `extras`.
// ============================================================
const { db, obterConfig } = require('./db');

const um = (sql, ...a) => { try { return db.prepare(sql).get(...a) || {}; } catch { return {}; } };
const hojeIni = () => new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }) + 'T03:00:00Z').toISOString();
const hora = (iso) => { try { return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }); } catch { return ''; } };
const diaHora = (iso) => { try { return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }); } catch { return ''; } };

// Ficha fixa de cada robô: área, ciclos do agente_log que são dele e cor (as mesmas famílias da linha do tempo)
const FICHAS = [
  { id: 'dento', nome: 'DENTO', cargo: 'Caça-leads', area: 'instagram', cor: '#ff8a1f', ciclos: ['prospectar'], icone: '🔎' },
  { id: 'duda', nome: 'DUDA', cargo: 'DMs a frio e réplicas', area: 'instagram', cor: '#60a5fa', ciclos: ['enviar'], icone: '✉️' },
  { id: 'rui', nome: 'RUI', cargo: 'Lê o Direct e escreve réplicas', area: 'instagram', cor: '#60a5fa', ciclos: ['monitorar'], icone: '👀' },
  { id: 'nina', nome: 'NINA', cargo: 'Segue leads', area: 'instagram', cor: '#ff5c8a', ciclos: ['seguir'], icone: '➕' },
  { id: 'lia', nome: 'LIA', cargo: 'Curte e comenta posts', area: 'instagram', cor: '#ff5c8a', ciclos: ['engajar', 'confirmacao'], icone: '❤️' },
  { id: 'beto', nome: 'BETO', cargo: 'Segundo toque', area: 'instagram', cor: '#ff5c8a', ciclos: ['segundo_toque'], icone: '👋' },
  { id: 'ze', nome: 'ZÉ', cargo: 'Responde nossos comentários', area: 'instagram', cor: '#ff5c8a', ciclos: ['comentarios'], icone: '💬' },
  { id: 'luna', nome: 'LUNA', cargo: 'Retomada de conversas', area: 'instagram', cor: '#60a5fa', ciclos: ['retomada'], icone: '🤝' },
  { id: 'iris', nome: 'ÍRIS', cargo: 'Acompanha quem está no teste', area: 'instagram', cor: '#4ade80', ciclos: ['trial'], icone: '🧪' },
  { id: 'jev', nome: 'JEV', cargo: 'Entende cada resposta do lead (modo sombra)', area: 'instagram', cor: '#38bdf8', ciclos: ['jev'], icone: '🧠' },
  { id: 'fio', nome: 'FIO', cargo: 'Fontes de leads (hashtags)', area: 'bastidores', cor: '#ff8a1f', ciclos: ['fontes'], icone: '🧭' },
  { id: 'max', nome: 'MAX', cargo: 'Coleta da conta e hashtags', area: 'bastidores', cor: '#ff8a1f', ciclos: [], icone: '📥' },
  { id: 'dado', nome: 'DADO', cargo: 'Métricas do app', area: 'bastidores', cor: '#4ade80', ciclos: [], icone: '📈' },
  { id: 'mel', nome: 'MEL', cargo: 'E-mails de quem está no teste (roda no app)', area: 'bastidores', cor: '#4ade80', ciclos: [], icone: '📧' },
  { id: 'pipo', nome: 'PIPO', cargo: 'Publica posts agendados', area: 'bastidores', cor: '#f2d330', ciclos: [], icone: '📤' },
  { id: 'teo', nome: 'TEO', cargo: 'Vídeo diário', area: 'bastidores', cor: '#f2d330', ciclos: ['video_diario', 'grafo'], icone: '🎬' },
  // ECO (24/10/2026): ouve a fala da Lara e só deixa agendar o que bate com o roteiro (src/revisor_fala.js)
  { id: 'eco', nome: 'ECO', cargo: 'Revisor de falas da Lara', area: 'bastidores', cor: '#f2d330', ciclos: ['revisor_fala'], icone: '🎙️' },
  { id: 'tok', nome: 'TOK', cargo: 'TikTok Negócio', area: 'bastidores', cor: '#f2d330', ciclos: ['tiktok_negocio'], icone: '🎯' },
  { id: 'bia', nome: 'BIA', cargo: 'Métricas do TikTok', area: 'bastidores', cor: '#f2d330', ciclos: ['tiktok'], icone: '🎵' },
  { id: 'gil', nome: 'GIL', cargo: 'Analista do funil (onde vaza)', area: 'bastidores', cor: '#a78bfa', ciclos: ['gil'], icone: '🔬' },
  { id: 'rei', nome: 'REI', cargo: 'Relatório semanal', area: 'bastidores', cor: '#a78bfa', ciclos: ['relatorio'], icone: '📊' },
  { id: 'tele', nome: 'TELÉ', cargo: 'Telegram: alertas e prévias', area: 'bastidores', cor: '#a78bfa', ciclos: ['telegram'], icone: '📱' },
  // somenteLigado: fora da sala enquanto `agente_followup=0` (17/10/2026, Isaac: "se foi desativada, retire do painel");
  // religando o follow-up, ela volta sozinha
  { id: 'fox', nome: 'FOX', cargo: 'Follow-up por DM', area: 'instagram', cor: '#94a3b8', ciclos: ['followup'], icone: '🔁', somenteLigado: true },
];

// Último registro de cada ciclo nas últimas 36 h (uma consulta só)
function ultimosPorCiclo() {
  const linhas = db.prepare(`SELECT l.ciclo, l.nivel, l.texto, l.criado_em FROM agente_log l
    JOIN (SELECT ciclo, MAX(id) id FROM agente_log WHERE criado_em >= datetime('now','-36 hours') GROUP BY ciclo) u ON u.id = l.id`).all();
  return Object.fromEntries(linhas.map((l) => [l.ciclo, l]));
}

function listar(status, extras = {}) {
  const c = status.config || {};
  const ini = hojeIni();
  const ult = ultimosPorCiclo();
  const vd = extras.videoDiario || {};
  const tn = extras.tiktokNegocio || {};
  const tg = extras.telegram || {};
  const agenteLigado = c.modo && c.modo !== 'desligado';
  const naJanela = Boolean(status.dentro_da_janela);
  const ocupado = status.ocupado || null;
  const passo = String(status.passo || '');
  // Quem está com o Chrome agora (o agente faz uma coisa por vez)
  const ocupadoPor = !ocupado ? null
    : ocupado === 'engajar' ? (/segundo toque/i.test(passo) ? 'beto' : 'lia')
    : { prospectar: 'dento', followup: 'dento', enviar: 'duda', monitorar: 'rui', seguir: 'nina' }[ocupado] || null;

  const n = (sql, ...a) => Number(um(sql, ...a).n || 0);
  const coleta = um('SELECT inicio, fim, status FROM coletas ORDER BY id DESC LIMIT 1');
  let app = null; try { app = JSON.parse(obterConfig('app_metricas_ultimo') || 'null'); } catch { app = null; }
  const appErro = (() => { try { return JSON.parse(obterConfig('app_metricas_erro') || 'null'); } catch { return null; } })();
  const fontesUlt = obterConfig('fontes_ultima_rodada');

  const dados = {
    dento: { ligado: agenteLigado, hoje: `${n("SELECT COUNT(*) n FROM leads WHERE criado_em >= ?", ini)} leads novos`, proximo: `a cada ${c.prospectar_cada_min || 90} min` },
    duda: { ligado: agenteLigado, hoje: `${status.enviados_frio_hoje ?? 0}/${status.teto_frio_hoje ?? '?'} a frio · ${status.replicas_hoje ?? 0} réplicas`, proximo: `fila: ${(status.fila && status.fila.APROVADO) || 0} pronta(s)` },
    rui: { ligado: agenteLigado, hoje: `${n("SELECT COUNT(DISTINCT conversa_id) n FROM mensagens WHERE minha=0 AND enviada_em >= ?", ini)} conversa(s) com resposta`, proximo: `a cada ${c.monitorar_cada_min || 20} min`, auto: Number(c.responder_auto) === 1 },
    nina: { ligado: agenteLigado && Number(c.seguir) === 1, hoje: `${status.seguidos_hoje ?? 0}/${c.seguir_max_dia ?? '?'} seguidos` },
    lia: { ligado: agenteLigado && Number(c.engajar) === 1, hoje: `${status.curtidas_hoje ?? 0} curtidas · ${status.comentarios_hoje ?? 0}/${c.comentar_max_dia ?? '?'} comentários` },
    beto: { ligado: agenteLigado && Number(c.engajar) === 1 && Number(c.segundo_toque) === 1, hoje: `${n("SELECT COUNT(*) n FROM engajamentos WHERE tipo='segundo_toque' AND status='OK' AND criado_em >= ?", ini)} feito(s)`, proximo: 'janela fria' },
    ze: { ligado: Number(c.responder_comentarios) === 1, hoje: `${n("SELECT COUNT(*) n FROM engajamentos WHERE tipo='resposta_comentario' AND status='OK' AND criado_em >= ?", ini)}/${c.responder_max_dia ?? '?'} respostas` },
    luna: { ligado: agenteLigado && Number(c.retomada) === 1, hoje: `${n("SELECT COUNT(*) n FROM envios WHERE tipo='retomada' AND status='ENVIADO' AND enviado_em >= ?", ini)} enviada(s)`, proximo: 'qui e sáb, 09–12 h' },
    iris: { ligado: agenteLigado && Number(c.trial) === 1, hoje: `${n('SELECT COUNT(*) n FROM trials_app')} pessoa(s) autorizaram`, proximo: 'de hora em hora, na janela fria' },
    jev: (() => {
      // Só as respostas de hoje (o backtest com conversas antigas não conta); trabalhando = decidiu no último minuto e meio
      let n = 0, ult = null;
      try {
        n = db.prepare("SELECT COUNT(*) n FROM jev_decisoes WHERE criado_em >= ? AND erro IS NULL AND origem <> 'backtest'").get(ini).n;
        ult = (db.prepare("SELECT MAX(criado_em) m FROM jev_decisoes WHERE origem <> 'backtest'").get() || {}).m;
      } catch { n = 0; }
      return {
        ligado: require('./jev').disponivel(), trabalhando: Boolean(ult && Date.now() - Date.parse(ult) < 90000),
        hoje: `${n} resposta(s) entendida(s) hoje · modo sombra`, proximo: 'a cada resposta de lead',
      };
    })(),
    fio: { ligado: true, hoje: `${n('SELECT COUNT(*) n FROM hashtags WHERE ativa=1')} hashtags ativas · ${n("SELECT COUNT(*) n FROM hashtags WHERE ativa=1 AND origem_fonte='robo'")} em teste`, proximo: fontesUlt ? `próxima rodada ${diaHora(new Date(Date.parse(fontesUlt) + 3 * 86400000).toISOString())}` : 'em breve' },
    max: { ligado: true, hoje: coleta.inicio ? `última ${hora(coleta.inicio)} · ${coleta.status}` : 'sem coleta ainda', proximo: extras.proximaColeta ? `próxima ${hora(extras.proximaColeta)}` : null, erro: coleta.status && !/^OK/i.test(coleta.status) },
    dado: { ligado: true, hoje: app && app.obtido_em ? `leu às ${hora(app.obtido_em)}` : 'sem leitura', proximo: 'a cada 30 min', erro: Boolean(appErro && appErro.mensagem) },
    // MEL roda dentro do app (sequência de e-mails); o Radar só vê as contagens que a radar-metricas devolve
    mel: (() => {
      const em = app && app.dados && app.dados.emails_teste;
      if (!em) return { ligado: false, hoje: 'aguardando a sequência no app' };
      const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
      const total = Object.values(em.por_chave || {}).reduce((s, x) => s + (Number(x) || 0), 0);
      return { ligado: true, hoje: `${Number((em.por_dia || {})[hoje] || 0)} e-mail(s) hoje · ${total} no total`, proximo: 'de hora em hora, 08–20 h' };
    })(),
    pipo: { ligado: true, hoje: `${n("SELECT COUNT(*) n FROM publicacoes WHERE status='AGENDADO'")} agendado(s)`, proximo: 'confere a cada minuto' },
    teo: { ligado: Boolean(vd.ligado), trabalhando: Boolean(vd.em_execucao), hoje: vd.feito_hoje ? 'vídeo de hoje pronto' : 'ainda não gerou hoje', proximo: `gera ${vd.hora_geracao || '18:30'} · publica ${vd.hora_publicacao || '19:30'}` },
    eco: (() => {
      const rv = (vd.lara && vd.lara.revisoes) || [];
      const hoje = rv.filter((r) => r.em >= ini);
      return { ligado: Boolean(vd.lara && vd.lara.ligada), trabalhando: Boolean(vd.revisor && vd.revisor.revisando),
        hoje: hoje.length ? `${hoje.filter((r) => r.aprovado).length} aprovada(s) · ${hoje.filter((r) => !r.aprovado).length} segurada(s) hoje` : (rv[0] ? `última: ${rv[0].aprovado ? 'aprovada' : 'segurada'} ${diaHora(rv[0].em)}` : 'nenhuma fala conferida ainda'),
        proximo: 'confere cada vídeo da Lara antes de agendar' };
    })(),
    tok: { ligado: Boolean(tn.ligado), trabalhando: Boolean(tn.em_execucao), hoje: tn.feito_hoje ? 'feito hoje' : (tn.slot_hoje ? `hoje ${tn.slot_hoje.publicar}` : 'sem vídeo hoje'), proximo: 'ter e qui 12:30 · sáb 11:00' },
    bia: { ligado: true, hoje: '1 leitura por dia', proximo: '18:05' },
    gil: (() => {
      let g = null; try { g = JSON.parse(obterConfig('gil_ultimo') || 'null'); } catch { g = null; }
      return { ligado: true, hoje: g && g.gargalo ? `gargalo: ${g.gargalo.titulo} (${g.gargalo.taxa}%)` : 'sem análise ainda', proximo: 'segunda 08:30 · /gargalo' };
    })(),
    rei: { ligado: true, hoje: 'relatório de domingo', proximo: 'domingo 20:00' },
    tele: { ligado: Boolean(tg.configurado && tg.rodando), hoje: tg.pareado ? 'pareado com o Isaac' : 'não pareado' },
    fox: { ligado: Number(c.followup) === 1, hoje: Number(c.followup) === 1 ? 'ligado' : 'substituído pelo segundo toque (BETO)' },
  };

  return FICHAS.filter((f) => !f.somenteLigado || (dados[f.id] && dados[f.id].ligado)).map((f) => {
    const d = dados[f.id] || {};
    const ultimo = f.ciclos.map((k) => ult[k]).filter(Boolean).sort((a, b) => b.criado_em.localeCompare(a.criado_em))[0] || null;
    const trabalhando = d.trabalhando || ocupadoPor === f.id;
    const erroRecente = ultimo && ultimo.nivel === 'erro' && Date.now() - Date.parse(ultimo.criado_em) < 3 * 3600000;
    let estado;
    if (!d.ligado) estado = 'pausado';
    else if (trabalhando) estado = 'trabalhando';
    else if (erroRecente || d.erro) estado = 'erro';
    else if (f.area === 'instagram' && !naJanela) estado = 'fora_do_horario';
    else estado = 'esperando';
    // Reunião acontecendo (src/reuniao.js): quem participa vai para a sala de reunião do Ao vivo; quem fala leva o balão
    const re = extras.reuniao && (extras.reuniao.participantes || []).includes(f.id) ? extras.reuniao : null;
    const falando = re && re.falando === f.id;
    return {
      id: f.id, nome: f.nome, cargo: f.cargo, area: f.area, cor: f.cor, icone: f.icone, estado,
      fazendo: falando ? `na reunião: ${String(re.fala || '').slice(0, 140)}` : trabalhando ? (ocupadoPor === f.id && passo ? passo : 'trabalhando') : null,
      ultimo: ultimo ? { texto: String(ultimo.texto).slice(0, 160), quando: ultimo.criado_em, nivel: ultimo.nivel } : null,
      hoje: d.hoje || null, proximo: d.proximo || null,
      reuniao: re ? (falando ? 'falando' : 'presente') : null,
    };
  });
}

module.exports = { listar, FICHAS };
