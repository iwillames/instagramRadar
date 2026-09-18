'use strict';
// ============================================================
// Dados de demonstração - para conhecer o painel sem token da Meta.
// Todos os perfis são fictícios (sufixo ".exemplo").
// ============================================================
const { db, agora, diasAtrasISO, definirConfig, registrarHistorico } = require('./db');
const leads = require('./leads');

// Gerador determinístico para os números variarem de forma estável
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const LEGENDAS_MIDIAS = [
  'Quanto custa uma peça impressa em 3D? Mostramos o cálculo completo: filamento, energia, hora-máquina e margem. Salva pra usar no próximo orçamento.',
  'Fila de impressão organizada = cliente feliz. Veja como a print farm da @oficina3d.exemplo passou a entregar no prazo.',
  '3 erros que fazem você perder dinheiro precificando impressão 3D (o terceiro quase todo mundo comete).',
  'Do pedido no WhatsApp até a entrega: o fluxo que usamos para não esquecer nenhuma encomenda.',
  'Planilha ou sistema? Comparamos os dois para quem tem de 2 a 20 impressoras rodando.',
  'Bastidores: 6 Bambu A1 rodando 14 horas por dia. Como calcular o custo real de cada máquina.',
  'Você sabe quanto vale a sua hora-máquina? Passo a passo com exemplo real de PETG.',
  'Cliente pediu desconto? Como responder sem quebrar a margem da sua print farm.',
  'Novo no WilPrintFlow: relatório de lucro por peça. Descubra qual produto realmente paga as contas.',
  'Trial grátis liberado: cadastre seus pedidos e veja o custo de cada peça em minutos. Link na bio.',
  'Reels: 5 peças que mais vendem em marketplaces e a margem média de cada uma.',
  'Print farm iniciante: 3 impressoras, 1 pessoa, 40 pedidos por mês. É possível? Mostramos as contas.',
];

const POSTS_HASHTAG = [
  ['printfarm', 'Print farm rodando 8 Ender 3 no interior de SP. Aceitamos encomendas em atacado, pedidos pelo WhatsApp. Filamento PLA e PETG. @artes3d.exemplo', 'recent'],
  ['printfarm', 'Minha print farm chegou a 12 máquinas Bambu Lab! Orçamento pelo direct, entregamos para todo o Brasil.', 'top'],
  ['impressao3d', 'Action figures articuladas sob encomenda. Catálogo na Shopee, frete grátis acima de R$150. Impressão 3D em resina.', 'recent'],
  ['impressao3d', 'Curso completo de impressão 3D do zero. Vagas limitadas, link na bio.', 'recent'],
  ['impressao3d', 'Primeira impressão da minha Ender 3 V3! Hobby novo, feliz demais.', 'recent'],
  ['impressora3d', 'Vendo impressora 3D Creality K1, pouco uso, assistência técnica garantida.', 'recent'],
  ['impressora3d', 'Loja de miniaturas e chaveiros personalizados. Pedidos pelo WhatsApp, CNPJ ativo, emitimos nota. @mini.print.exemplo', 'recent'],
  ['impressao3d', 'Sorteio de um kit de filamento! Marque 3 amigos.', 'recent'],
  ['3dprintingbrasil', 'Print farm com 20 impressoras produzindo peças para cosplay. Orçamento rápido, entrega em 7 dias.', 'top'],
  ['3dprintingbrasil', 'Decoração 3D personalizada para festas. Encomendas abertas para outubro. Link na bio.', 'recent'],
  ['maker3d', 'Maker de SC vendendo suportes e organizadores impressos em 3D no Mercado Livre e Elo7. Pedidos em alta!', 'recent'],
  ['maker3d', 'Timelapse relaxante da Prusa MK4. Só pelo hobby mesmo.', 'recent'],
  ['printfarm', 'Como organizar a fila de impressão quando você tem 30 pedidos e 5 máquinas? Alguém usa algum sistema?', 'recent'],
  ['impressao3d', 'Renda extra com impressão 3D: fechei 60 pedidos esse mês vendendo chaveiros personalizados. MEI aberto!', 'top'],
  ['impressora3d', 'Distribuidor oficial Elegoo no Brasil. Revenda de impressoras com garantia.', 'recent'],
  ['impressão3d', 'Peças personalizadas em PETG para empresas. Atendemos pedidos em atacado, orçamento em 24h. @petg.pro.exemplo', 'recent'],
];

const LEADS = [
  { username: 'oficina3d.exemplo', nome: 'Oficina 3D', bio: 'Print farm com 9 impressoras Bambu Lab · Peças sob encomenda e atacado · Pedidos pelo WhatsApp · CNPJ', site: 'https://oficina3d.exemplo.com.br', seg: 4820, mid: 312, origem: 'hashtag', det: '#printfarm', status: 'NOVO', ia: ['QUENTE', 88, 'print farm', 'Operação com 9 máquinas, vende sob encomenda e em atacado, recebe pedidos por WhatsApp: exatamente o perfil que sofre com fila e precificação.'] },
  { username: 'artes3d.exemplo', nome: 'Artes 3D Studio', bio: 'Miniaturas e action figures em resina · Encomendas abertas · Frete para todo Brasil', site: '', seg: 2140, mid: 188, origem: 'hashtag', det: '#printfarm', status: 'CONTATADO', ia: ['QUENTE', 79, 'loja de action figures', 'Vende sob encomenda com volume, precisa controlar pedidos e custo de resina.'] },
  { username: 'mini.print.exemplo', nome: 'Mini Print', bio: 'Chaveiros e miniaturas personalizadas · Pedidos no direct · Entrego em Natal/RN', site: '', seg: 860, mid: 96, origem: 'hashtag', det: '#impressora3d', status: 'RESPONDEU' },
  { username: 'petg.pro.exemplo', nome: 'PETG Pro Peças Técnicas', bio: 'Peças técnicas em PETG e ABS para indústria · Orçamento em 24h · Atacado', site: 'https://petgpro.exemplo.com', seg: 1530, mid: 74, origem: 'hashtag', det: '#impressão3d', status: 'TRIAL', ia: ['QUENTE', 84, 'print farm técnica', 'Atende empresas com orçamento formal; precificação precisa é dor central.'] },
  { username: 'farm.sul.exemplo', nome: 'Farm Sul 3D', bio: 'Print farm em Curitiba · 15 máquinas · Produção para lojas e cosplayers', site: '', seg: 6900, mid: 420, origem: 'comentario', det: 'https://www.instagram.com/p/DEMO1/', status: 'CLIENTE' },
  { username: 'maker.sc.exemplo', nome: 'Maker SC', bio: 'Organizadores e suportes impressos em 3D · Loja no Mercado Livre e Elo7', site: 'https://lista.mercadolivre.exemplo/makersc', seg: 1210, mid: 140, origem: 'hashtag', det: '#maker3d', status: 'NOVO', ia: ['MORNO', 62, 'maker de marketplace', 'Vende em marketplaces, mas o volume parece pequeno; pode evoluir para o plano inicial.'] },
  { username: 'deco3d.festas.exemplo', nome: 'Deco 3D Festas', bio: 'Decoração personalizada para festas · Encomendas abertas · WhatsApp na bio', site: '', seg: 3300, mid: 210, origem: 'hashtag', det: '#3dprintingbrasil', status: 'NOVO' },
  { username: 'joao.imprime.exemplo', nome: 'João Imprime', bio: 'Hobby e testes com minha Ender 3', site: '', seg: 240, mid: 31, origem: 'comentario', det: 'https://www.instagram.com/p/DEMO2/', status: 'DESCARTADO', ia: ['FORA', 12, 'hobbista', 'Não vende; só imprime por hobby.'] },
  { username: 'cosplay.parts.exemplo', nome: 'Cosplay Parts', bio: 'Props e armaduras de cosplay impressos em 3D · Orçamento pelo direct · Prazo 15 dias', site: '', seg: 5100, mid: 260, origem: 'marcacao', det: 'https://www.instagram.com/p/DEMO3/', status: 'NOVO' },
  { username: 'renda3d.exemplo', nome: 'Renda Extra 3D', bio: 'Comecei com 1 impressora, hoje são 4 · Chaveiros e personalizados · MEI · Pedidos pelo WhatsApp', site: '', seg: 690, mid: 58, origem: 'hashtag', det: '#impressao3d', status: 'NOVO' },
  { username: 'curso3d.br.exemplo', nome: 'Curso 3D Brasil', bio: 'Aprenda impressão 3D do zero · Turmas mensais · Vagas limitadas', site: 'https://curso3d.exemplo', seg: 21000, mid: 540, origem: 'hashtag', det: '#impressao3d', status: 'DESCARTADO' },
  { username: 'lab.proto.exemplo', nome: 'Lab Proto', bio: 'Prototipagem rápida para startups · Impressão 3D FDM/SLA · Orçamento online', site: 'https://labproto.exemplo', seg: 1870, mid: 120, origem: 'comentario', det: 'https://www.instagram.com/p/DEMO4/', status: 'CONTATADO' },
  { username: 'figuras.rn.exemplo', nome: 'Figuras RN', bio: 'Action figures e bonecos personalizados · Natal/RN · Encomendas pelo direct', site: '', seg: 1420, mid: 150, origem: 'comentario', det: 'https://www.instagram.com/p/DEMO1/', status: 'NOVO' },
  { username: 'ana.prints.exemplo', nome: 'Ana Prints', bio: 'Papelaria e lembrancinhas 3D · Pedidos abertos · Shopee', site: '', seg: 980, mid: 88, origem: 'hashtag', det: '#impressao3d', status: 'NOVO' },
];

const COMENTARIOS = [
  ['oficina3d.exemplo', 'Uso planilha há 3 anos e sempre me perco com a fila. O sistema faz o cálculo de hora-máquina sozinho?', 0, 0],
  ['figuras.rn.exemplo', 'Tô precisando exatamente disso, tenho 40 pedidos parados no WhatsApp', 0, 0],
  ['farm.sul.exemplo', 'Cliente aqui! O relatório de lucro por peça mudou minha precificação.', 1, 1],
  ['joao.imprime.exemplo', 'Legal, mas eu só imprimo por hobby mesmo', 1, 2],
  ['lab.proto.exemplo', 'Tem integração com planilha? Preciso exportar para o contador.', 0, 2],
  ['artes3d.exemplo', 'Quanto custa o plano para 3 impressoras?', 1, 3],
  ['renda3d.exemplo', 'Comecei mês passado e já tô perdido nos pedidos, vou testar o trial', 0, 4],
  ['deco3d.festas.exemplo', 'Salvei! Como calcula o desgaste da impressora?', 0, 5],
  ['mini.print.exemplo', 'Uso o trial há 3 dias, muito bom. Falta só o app no celular.', 1, 6],
  ['cosplay.parts.exemplo', 'Serve para resina também?', 0, 1],
];

function limpar() {
  db.exec(`
    DELETE FROM lead_historico; DELETE FROM interacoes; DELETE FROM posts_hashtag; DELETE FROM leads;
    DELETE FROM midias; DELETE FROM conta_snapshots; DELETE FROM coletas; DELETE FROM api_uso;
    UPDATE hashtags SET ig_hashtag_id=NULL, ultima_coleta=NULL, total_posts=0, posts_quentes=0, erro=NULL;
    DELETE FROM config WHERE chave IN ('modo_demo','ig_username','perfil_json','ultima_coleta_ok');
  `);
}

function semear() {
  limpar();
  const r = rng(20260912);
  const ts = agora();
  const icp = leads.obterIcp();

  // Conta e 30 dias de histórico
  definirConfig('modo_demo', '1');
  definirConfig('ig_username', 'wilprintflow');
  definirConfig('perfil_json', JSON.stringify({
    username: 'wilprintflow', name: 'WilPrintFlow', biography: 'Gestão e precificação para quem imprime em 3D. Controle pedidos, fila e custo por peça. Teste grátis 👇',
    website: 'https://wilprintflow.com.br', followers_count: 1436, follows_count: 312, media_count: 87,
  }));
  let seguidores = 1180;
  const upSnap = db.prepare(`INSERT INTO conta_snapshots(data, seguidores, seguindo, midias, alcance, visualizacoes, visitas_perfil,
    cliques_site, contas_engajadas, interacoes, origem, criado_em) VALUES(?,?,?,?,?,?,?,?,?,?,'demo',?)`);
  for (let i = 29; i >= 0; i--) {
    const pico = (i === 20 || i === 9 || i === 3) ? 1 : 0; // dias de post forte
    seguidores += Math.round(r() * 8 + pico * 25 - 1);
    const alcance = Math.round(220 + r() * 300 + pico * 900);
    upSnap.run(diasAtrasISO(i), seguidores, 312, 75 + Math.floor((29 - i) / 3), alcance, Math.round(alcance * (1.6 + r() * 0.6)),
      Math.round(8 + r() * 25 + pico * 40), Math.round(r() * 4 + pico * 6), Math.round(alcance * 0.12), Math.round(alcance * 0.08), ts);
  }

  // Mídias próprias
  const upMidia = db.prepare(`INSERT INTO midias(id, tipo, legenda, permalink, url_midia, thumb, publicado_em, curtidas, comentarios,
    alcance, visualizacoes, salvos, compartilhamentos, atualizado_em) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  LEGENDAS_MIDIAS.forEach((leg, i) => {
    const dias = i * 2 + 1;
    const forte = /Quanto custa|3 erros|hora-máquina/.test(leg);
    const curt = Math.round(30 + r() * 90 + (forte ? 120 : 0));
    upMidia.run(`DEMO_M${i + 1}`, i % 4 === 1 ? 'VIDEO' : i % 4 === 3 ? 'CAROUSEL_ALBUM' : 'IMAGE', leg,
      `https://www.instagram.com/p/DEMO${i + 1}/`, null, null, new Date(Date.now() - dias * 86400000).toISOString(),
      curt, Math.round(curt * (0.05 + r() * 0.15)), Math.round(curt * (6 + r() * 6)), Math.round(curt * (9 + r() * 8)),
      Math.round(curt * (0.1 + r() * 0.3)), Math.round(curt * (0.03 + r() * 0.1)), ts);
  });

  // Hashtags e posts públicos
  const mapaTags = {};
  for (const h of db.prepare('SELECT * FROM hashtags').all()) mapaTags[h.tag] = h;
  const ensureTag = (tag) => {
    if (!mapaTags[tag]) {
      db.prepare('INSERT INTO hashtags(tag, criado_em) VALUES(?, ?)').run(tag, ts);
      mapaTags[tag] = db.prepare('SELECT * FROM hashtags WHERE tag=?').get(tag);
    }
    return mapaTags[tag];
  };
  const upPost = db.prepare(`INSERT INTO posts_hashtag(id, hashtag_id, legenda, permalink, tipo, publicado_em, curtidas, comentarios,
    origem, score_icp, termos, mencoes, lead_id, visto, coletado_em) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  POSTS_HASHTAG.forEach(([tag, legenda, origem], i) => {
    const h = ensureTag(tag);
    const pt = leads.pontuarTexto(legenda, icp);
    const score = Math.max(0, Math.min(100, pt.pontos));
    const mencoes = leads.extrairMencoes(legenda);
    upPost.run(`DEMO_P${i + 1}`, h.id, legenda, `https://www.instagram.com/p/DEMOH${i + 1}/`, i % 3 === 0 ? 'VIDEO' : 'IMAGE',
      new Date(Date.now() - (r() * 6 + 0.2) * 86400000).toISOString(), Math.round(r() * 400), Math.round(r() * 40),
      origem, score, JSON.stringify(pt.termos), JSON.stringify(mencoes), null, i < 4 ? 1 : 0, ts);
  });
  for (const h of Object.values(mapaTags)) {
    db.prepare(`UPDATE hashtags SET ig_hashtag_id=?, ultima_coleta=?, erro=NULL,
      total_posts=(SELECT COUNT(*) FROM posts_hashtag WHERE hashtag_id=?),
      posts_quentes=(SELECT COUNT(*) FROM posts_hashtag WHERE hashtag_id=? AND score_icp>=?) WHERE id=?`)
      .run(`1784${h.id}0000000${h.id}`, ts, h.id, h.id, icp.limiares.morno, h.id);
  }

  // Leads
  const idsLead = {};
  LEADS.forEach((l, i) => {
    const criado = leads.registrarLead({ username: l.username, origem: l.origem, origemDetalhe: l.det });
    const perfil = {
      id: `1784500${i}`, username: l.username, name: l.nome, biography: l.bio, website: l.site || null,
      followers_count: l.seg, follows_count: Math.round(l.seg * 0.3), media_count: l.mid, profile_picture_url: null,
      media: { data: [{ caption: l.bio, like_count: 40, comments_count: 3, timestamp: ts, permalink: '' }] },
    };
    const atual = leads.enriquecerLead(criado.id, perfil, { ehBusiness: l.username.includes('joao') ? 0 : 1 });
    idsLead[l.username] = atual.id;
    db.prepare('UPDATE leads SET criado_em=?, atualizado_em=? WHERE id=?')
      .run(new Date(Date.now() - (i * 1.7 + 0.5) * 86400000).toISOString(), ts, atual.id);
    if (l.status !== 'NOVO') {
      leads.atualizarLead(atual.id, { status: l.status, nota: l.status === 'CLIENTE' ? 'Assinou o plano Pro após 9 dias de trial.' : undefined });
      if (['CONTATADO', 'RESPONDEU', 'TRIAL', 'CLIENTE'].includes(l.status)) {
        db.prepare('UPDATE leads SET ultimo_contato=?, proximo_passo=? WHERE id=?')
          .run(new Date(Date.now() - (l.status === 'CONTATADO' ? 5 : 1) * 86400000).toISOString(),
            l.status === 'CONTATADO' ? 'Reforçar contato com case da Farm Sul' : l.status === 'TRIAL' ? 'Ligar para ajudar no cadastro das máquinas' : null, atual.id);
      }
    }
    if (l.ia) {
      db.prepare('UPDATE leads SET ia_classificacao=?, ia_score=?, ia_segmento=?, ia_motivo=?, ia_abordagem=? WHERE id=?')
        .run(l.ia[0], l.ia[1], l.ia[2], l.ia[3],
          `Oi, ${l.nome.split(' ')[0]}! Vi que vocês tocam ${l.ia[2]} com bastante volume. Como vocês controlam hoje a fila e o custo de cada peça? Aqui a gente criou o WilPrintFlow justamente pra isso e adoraria ouvir como funciona por aí.`,
          atual.id);
      registrarHistorico(atual.id, 'ia', `IA: ${l.ia[0]} (${l.ia[1]}) · ${l.ia[2]}. ${l.ia[3]}`);
    }
  });
  // vincula posts com menções aos leads
  for (const p of db.prepare('SELECT id, mencoes FROM posts_hashtag').all()) {
    const m = JSON.parse(p.mencoes || '[]');
    if (m.length && idsLead[m[0]]) db.prepare('UPDATE posts_hashtag SET lead_id=? WHERE id=?').run(idsLead[m[0]], p.id);
  }

  // Interações
  const upInt = db.prepare(`INSERT INTO interacoes(id, tipo, username, texto, midia_id, permalink, ocorrido_em, respondido, lead_id, criado_em)
    VALUES(?,?,?,?,?,?,?,?,?,?)`);
  COMENTARIOS.forEach(([user, texto, respondido, midiaIdx], i) => {
    upInt.run(`DEMO_C${i + 1}`, 'comentario', user, texto, `DEMO_M${midiaIdx + 1}`, `https://www.instagram.com/p/DEMO${midiaIdx + 1}/`,
      new Date(Date.now() - (i * 0.6 + 0.1) * 86400000).toISOString(), respondido, idsLead[user] || null, ts);
  });
  upInt.run('DEMO_T1', 'marcacao', 'cosplay.parts.exemplo', 'Organizando a fila da semana com o @wilprintflow. 14 props para entregar até sexta!',
    'DEMO_T1', 'https://www.instagram.com/p/DEMOT1/', new Date(Date.now() - 1.3 * 86400000).toISOString(), 0, idsLead['cosplay.parts.exemplo'], ts);
  upInt.run('DEMO_T2', 'marcacao', 'farm.sul.exemplo', 'Relatório do mês fechado em 5 minutos graças ao @wilprintflow.',
    'DEMO_T2', 'https://www.instagram.com/p/DEMOT2/', new Date(Date.now() - 4 * 86400000).toISOString(), 1, idsLead['farm.sul.exemplo'], ts);

  // Coletas
  const upCol = db.prepare('INSERT INTO coletas(tipo, inicio, fim, status, resumo, erro) VALUES(?,?,?,?,?,?)');
  for (let i = 3; i >= 1; i--) {
    const ini = new Date(Date.now() - i * 6 * 3600000);
    upCol.run('completa', ini.toISOString(), new Date(ini.getTime() + 48000).toISOString(), 'OK',
      JSON.stringify({ conta: { snapshots: 31, midias: 12 }, hashtags: { hashtags: 6, novos_posts: i * 3, posts_quentes: i, novos_leads: i - 1 }, interacoes: { comentarios: 10, novos_comentarios: i, marcacoes: 2, novos_leads: 0 }, leads: { enriquecidos: i * 2, nao_business: 1 } }), null);
  }
  definirConfig('ultima_coleta_ok', new Date(Date.now() - 6 * 3600000).toISOString());

  return {
    snapshots: db.prepare('SELECT COUNT(*) n FROM conta_snapshots').get().n,
    midias: db.prepare('SELECT COUNT(*) n FROM midias').get().n,
    posts_hashtag: db.prepare('SELECT COUNT(*) n FROM posts_hashtag').get().n,
    leads: db.prepare('SELECT COUNT(*) n FROM leads').get().n,
    interacoes: db.prepare('SELECT COUNT(*) n FROM interacoes').get().n,
  };
}

module.exports = { semear, limpar };
