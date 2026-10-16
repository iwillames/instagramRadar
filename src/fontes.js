'use strict';
// ============================================================
// Robô de fontes de leads (16/10/2026, pedido do Isaac: um robô novo por frente; base na skill prospecting:
// medir a fonte pelo sinal que importa, a resposta, e não pelo volume).
// Medido em 16/10: só 6 das 30 hashtags que a Meta permite por 7 dias estavam ativas e 100% dos leads abordados
// vinham delas (#impressao3d 28% de resposta, #impressão3d 30%, #impressora3d 17%, base de 396 abordagens).
// A cada rodada (no máximo uma a cada 3 dias):
//  1. mede cada hashtag: posts → leads quentes → abordados → responderam;
//  2. desliga as que o robô pôs em teste e não renderam (7+ dias e 100+ posts sem lead quente, ou 10+ abordados
//     sem nenhuma resposta). Hashtag manual nunca é desligada por ele;
//  3. minera candidatas nas legendas de quem RESPONDEU e dos leads quentes, contando LEADS distintos (um perfil
//     com 7 posts de tema religioso não vira tendência) e só tags ligadas a impressão 3D;
//  4. liga até POR_RODADA novas, sem passar de MAX_ATIVAS (folga dentro do limite de 30 únicas por 7 dias);
//  5. registra no log (ciclo 'fontes') e avisa no Telegram quando algo muda.
// ============================================================
const { db, agora, obterConfig, definirConfig } = require('./db');

const MAX_ATIVAS = 24;
const POR_RODADA = 4;
const RODADA_DIAS = 3;
const DIA = 86400000;
// Tag tem de falar de impressão 3D (ou de marca de impressora) para gastar cota da Meta
const LIGADA_A_3D = /3d|impress|printfarm|bambu|creality|prusa|anycubic|elegoo|voron|maker/;
// Globais em inglês (o feed é do mundo inteiro: quase tudo estrangeiro) e tags de material (fornecedores)
const BLOQUEADAS = new Set(['3dprinting', '3dprint', '3dprinted', '3dprinter', '3dprinters', '3dprintingcommunity', '3dprintinglife', '3dmodeling',
  '3dmodel', '3dart', '3ddesign', '3d', 'maker', 'makers', 'makersgonnamake', 'blender3d', 'pla', 'petg', 'abs', 'tpu', 'filamento', 'filamentos',
  'filamento3d', 'resina', 'resina3d', 'render3d', 'arte3d', 'animacao3d', 'modelagem3d', 'cosplay']);
const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const registrar = (nivel, texto) => { try { db.prepare('INSERT INTO agente_log(nivel, ciclo, texto, criado_em) VALUES(?,?,?,?)').run(nivel, 'fontes', texto, agora()); } catch { /* log nunca derruba */ } };

// Rendimento de cada hashtag (desde `desde`, ou desde sempre)
function rendimento(desde = null) {
  const filtro = desde ? 'AND p.coletado_em >= ?' : '';
  return db.prepare(`SELECT h.id, h.tag, h.ativa, h.origem_fonte, h.testando_desde, h.desligada_motivo,
      COUNT(DISTINCT p.id) posts,
      COUNT(DISTINCT CASE WHEN l.classificacao='QUENTE' THEN p.lead_id END) quentes,
      COUNT(DISTINCT CASE WHEN e.id IS NOT NULL THEN p.lead_id END) abordados,
      COUNT(DISTINCT CASE WHEN e.id IS NOT NULL AND l.status IN ('RESPONDEU','TRIAL','CLIENTE') THEN p.lead_id END) responderam
    FROM hashtags h LEFT JOIN posts_hashtag p ON p.hashtag_id=h.id ${filtro}
    LEFT JOIN leads l ON l.id=p.lead_id
    LEFT JOIN envios e ON e.lead_id=p.lead_id AND e.tipo='abordagem' AND e.status='ENVIADO'
    GROUP BY h.id ORDER BY h.ativa DESC, responderam DESC, quentes DESC`).all(...(desde ? [desde] : []))
    .map((r) => ({ ...r, taxa_resposta: r.abordados ? Math.round((r.responderam / r.abordados) * 1000) / 10 : null }));
}

// Candidatas: tags das legendas de quem respondeu (peso 3) e dos quentes (peso 1), por lead distinto
function candidatas() {
  const conhecidas = new Set(db.prepare('SELECT tag FROM hashtags').all().map((r) => r.tag));
  const porTag = {};
  const somar = (sql, campo) => {
    for (const r of db.prepare(sql).all()) {
      const tags = new Set((String(r.legenda || '').toLowerCase().match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.slice(1)));
      for (const t of tags) {
        if (conhecidas.has(t) || BLOQUEADAS.has(t) || !LIGADA_A_3D.test(t) || t.length > 30) continue;
        const c = (porTag[t] ||= { tag: t, responderam: new Set(), quentes: new Set() });
        c[campo].add(r.lead_id);
      }
    }
  };
  somar(`SELECT p.legenda, p.lead_id FROM posts_hashtag p JOIN leads l ON l.id=p.lead_id WHERE l.status IN ('RESPONDEU','TRIAL','CLIENTE')`, 'responderam');
  somar(`SELECT p.legenda, p.lead_id FROM posts_hashtag p JOIN leads l ON l.id=p.lead_id WHERE l.classificacao='QUENTE'`, 'quentes');
  return Object.values(porTag)
    .map((c) => ({ tag: c.tag, responderam: c.responderam.size, quentes: c.quentes.size, pontos: c.responderam.size * 3 + c.quentes.size }))
    .filter((c) => c.responderam >= 2 || c.quentes >= 5)
    .sort((a, b) => b.pontos - a.pontos);
}

// Uma rodada. `simular` só devolve o que faria. `forcar` ignora o intervalo de 3 dias.
function rodar({ simular = false, forcar = false } = {}) {
  const ultima = obterConfig('fontes_ultima_rodada');
  if (!simular && !forcar && ultima && Date.now() - Date.parse(ultima) < RODADA_DIAS * DIA) return { pulado: `última rodada em ${ultima.slice(0, 10)}` };
  const resumo = { desligadas: [], ligadas: [], ativas_antes: 0, ativas_depois: 0, candidatas: [] };
  const todas = rendimento();
  resumo.ativas_antes = todas.filter((h) => h.ativa).length;
  // 1. avaliar as que o robô pôs em teste
  for (const h of todas.filter((x) => x.ativa && x.origem_fonte === 'robo' && x.testando_desde)) {
    const dias = (Date.now() - Date.parse(h.testando_desde)) / DIA;
    const r = rendimento(h.testando_desde).find((x) => x.id === h.id) || h;
    let motivo = null;
    if (dias >= 7 && r.posts >= 100 && r.quentes === 0) motivo = `${r.posts} posts em ${Math.round(dias)} dias e nenhum lead quente`;
    else if (r.abordados >= 10 && r.responderam === 0) motivo = `${r.abordados} abordados e nenhuma resposta`;
    if (motivo) {
      resumo.desligadas.push({ tag: h.tag, motivo });
      if (!simular) db.prepare('UPDATE hashtags SET ativa=0, desligada_motivo=? WHERE id=?').run(`robô de fontes, ${agora().slice(0, 10)}: ${motivo}`, h.id);
    }
  }
  // 2. ligar candidatas até o teto
  const ativas = resumo.ativas_antes - resumo.desligadas.length;
  const vagas = Math.max(0, Math.min(POR_RODADA, MAX_ATIVAS - ativas));
  resumo.candidatas = candidatas().slice(0, 12);
  for (const c of resumo.candidatas.slice(0, vagas)) {
    resumo.ligadas.push(c);
    if (!simular) {
      db.prepare(`INSERT INTO hashtags(tag, ativa, origem_fonte, testando_desde, criado_em) VALUES(?,1,'robo',?,?)
        ON CONFLICT(tag) DO UPDATE SET ativa=1, origem_fonte='robo', testando_desde=excluded.testando_desde, desligada_motivo=NULL`).run(c.tag, agora(), agora());
    }
  }
  resumo.ativas_depois = ativas + resumo.ligadas.length;
  if (simular) return resumo;
  definirConfig('fontes_ultima_rodada', agora());
  const linhas = [
    ...resumo.ligadas.map((c) => `#${c.tag} em teste (${c.responderam} lead(s) que responderam e ${c.quentes} quente(s) usam essa tag)`),
    ...resumo.desligadas.map((d) => `#${d.tag} desligada: ${d.motivo}`),
  ];
  registrar('info', `Rodada: ${resumo.ligadas.length} ligada(s), ${resumo.desligadas.length} desligada(s), ${resumo.ativas_depois} ativas. ${linhas.join(' · ')}`.slice(0, 900));
  if (linhas.length) {
    try { require('./telegram').enviar([`🧭 <b>Robô de fontes</b>: ${resumo.ativas_depois} hashtags ativas`, ...linhas.map((l) => `• ${esc(l)}`)].join('\n')).catch(() => {}); } catch { /* aviso é opcional */ }
  }
  return resumo;
}

// Confere a cada 6 h (a própria rodada decide se já passou o intervalo)
function iniciar() {
  const tentar = () => { try { rodar(); } catch (e) { registrar('erro', `Rodada falhou: ${e.message}`); } };
  setTimeout(tentar, 5 * 60000);
  setInterval(tentar, 6 * 3600000);
}

module.exports = { rendimento, candidatas, rodar, iniciar, MAX_ATIVAS, POR_RODADA };
