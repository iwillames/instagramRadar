'use strict';
// ============================================================
// Radar Instagram - banco de dados local (SQLite nativo do Node)
// ============================================================
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

fs.mkdirSync(path.dirname(config.bancoDados), { recursive: true });

const db = new DatabaseSync(config.bancoDados);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function criarEsquema() {
  db.exec(`
    -- Configurações editáveis pelo painel (token, ICP, limiares...)
    CREATE TABLE IF NOT EXISTS config (
      chave TEXT PRIMARY KEY,
      valor TEXT
    );

    -- Fotografia diária da conta própria (evolução da audiência)
    CREATE TABLE IF NOT EXISTS conta_snapshots (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      data             TEXT NOT NULL UNIQUE,      -- AAAA-MM-DD
      seguidores       INTEGER,
      seguindo         INTEGER,
      midias           INTEGER,
      alcance          INTEGER,                  -- reach do dia
      visualizacoes    INTEGER,                  -- views do dia
      visitas_perfil   INTEGER,
      cliques_site     INTEGER,
      contas_engajadas INTEGER,
      interacoes       INTEGER,
      origem           TEXT NOT NULL DEFAULT 'api', -- api | demo
      criado_em        TEXT NOT NULL
    );

    -- Mídias próprias (posts/reels) com engajamento
    CREATE TABLE IF NOT EXISTS midias (
      id                TEXT PRIMARY KEY,        -- id da mídia no Instagram
      tipo              TEXT,                    -- IMAGE | VIDEO | CAROUSEL_ALBUM
      legenda           TEXT,
      permalink         TEXT,
      url_midia         TEXT,
      thumb             TEXT,
      publicado_em      TEXT,
      curtidas          INTEGER DEFAULT 0,
      comentarios       INTEGER DEFAULT 0,
      alcance           INTEGER,
      visualizacoes     INTEGER,
      salvos            INTEGER,
      compartilhamentos INTEGER,
      atualizado_em     TEXT NOT NULL
    );

    -- Hashtags monitoradas
    CREATE TABLE IF NOT EXISTS hashtags (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      tag             TEXT NOT NULL UNIQUE,
      ig_hashtag_id   TEXT,
      ativa           INTEGER NOT NULL DEFAULT 1,
      ultima_coleta   TEXT,
      total_posts     INTEGER NOT NULL DEFAULT 0,
      posts_quentes   INTEGER NOT NULL DEFAULT 0,
      erro            TEXT,
      criado_em       TEXT NOT NULL
    );

    -- Leads (CRM leve de prospecção)
    CREATE TABLE IF NOT EXISTS leads (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      username         TEXT NOT NULL UNIQUE,
      ig_id            TEXT,
      nome             TEXT,
      biografia        TEXT,
      site             TEXT,
      seguidores       INTEGER,
      seguindo         INTEGER,
      midias           INTEGER,
      foto_url         TEXT,
      eh_business      INTEGER,                  -- 1 sim | 0 não | NULL desconhecido
      origem           TEXT NOT NULL DEFAULT 'manual', -- hashtag | comentario | marcacao | mencao | manual | demo
      origem_detalhe   TEXT,                     -- ex.: #printfarm, permalink...
      score            INTEGER NOT NULL DEFAULT 0,
      classificacao    TEXT NOT NULL DEFAULT 'FRIO', -- QUENTE | MORNO | FRIO | FORA
      sinais           TEXT,                     -- json com os sinais que pontuaram
      ia_classificacao TEXT,
      ia_score         INTEGER,
      ia_segmento      TEXT,
      ia_motivo        TEXT,
      ia_abordagem     TEXT,
      status           TEXT NOT NULL DEFAULT 'NOVO', -- NOVO | CONTATADO | RESPONDEU | TRIAL | CLIENTE | DESCARTADO
      observacoes      TEXT,
      proximo_passo    TEXT,
      ultimo_contato   TEXT,
      posts_recentes   TEXT,                     -- json (business discovery)
      enriquecido_em   TEXT,
      criado_em        TEXT NOT NULL,
      atualizado_em    TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);
    CREATE INDEX IF NOT EXISTS idx_leads_score ON leads(score DESC);

    -- Posts públicos encontrados pelas hashtags
    CREATE TABLE IF NOT EXISTS posts_hashtag (
      id              TEXT PRIMARY KEY,          -- id da mídia no Instagram
      hashtag_id      INTEGER NOT NULL REFERENCES hashtags(id) ON DELETE CASCADE,
      legenda         TEXT,
      permalink       TEXT,
      tipo            TEXT,
      publicado_em    TEXT,
      curtidas        INTEGER,
      comentarios     INTEGER,
      origem          TEXT NOT NULL DEFAULT 'recent', -- recent | top
      score_icp       INTEGER NOT NULL DEFAULT 0,
      termos          TEXT,                      -- termos do ICP encontrados (json)
      mencoes         TEXT,                      -- @usuários citados na legenda (json)
      lead_id         INTEGER REFERENCES leads(id) ON DELETE SET NULL,
      visto           INTEGER NOT NULL DEFAULT 0,
      coletado_em     TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_posts_hashtag_score ON posts_hashtag(score_icp DESC);
    CREATE INDEX IF NOT EXISTS idx_posts_hashtag_tag ON posts_hashtag(hashtag_id);

    -- Interações recebidas (comentários nas mídias próprias, marcações, menções)
    CREATE TABLE IF NOT EXISTS interacoes (
      id              TEXT PRIMARY KEY,          -- id do comentário/mídia
      tipo            TEXT NOT NULL,             -- comentario | marcacao | mencao | mensagem
      username        TEXT,
      texto           TEXT,
      midia_id        TEXT,
      permalink       TEXT,
      ocorrido_em     TEXT,
      respondido      INTEGER NOT NULL DEFAULT 0,
      resposta        TEXT,
      lead_id         INTEGER REFERENCES leads(id) ON DELETE SET NULL,
      criado_em       TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_interacoes_pend ON interacoes(respondido, ocorrido_em DESC);

    CREATE TABLE IF NOT EXISTS lead_historico (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id         INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      tipo            TEXT NOT NULL,             -- nota | contato | status | ia | sistema
      texto           TEXT,
      criado_em       TEXT NOT NULL
    );

    -- Execuções de coleta
    CREATE TABLE IF NOT EXISTS coletas (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo            TEXT NOT NULL,
      inicio          TEXT NOT NULL,
      fim             TEXT,
      status          TEXT NOT NULL DEFAULT 'EXECUTANDO', -- EXECUTANDO | OK | ERRO
      resumo          TEXT,                      -- json
      erro            TEXT
    );

    -- Publicações agendadas / publicadas pela API (Content Publishing)
    CREATE TABLE IF NOT EXISTS publicacoes (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo            TEXT NOT NULL DEFAULT 'IMAGE',   -- IMAGE | REELS
      imagem_url      TEXT,
      video_url       TEXT,
      legenda         TEXT,
      agendar_para    TEXT,                            -- ISO; NULL = rascunho
      status          TEXT NOT NULL DEFAULT 'RASCUNHO', -- RASCUNHO | AGENDADO | PUBLICANDO | PUBLICADO | ERRO | CANCELADO
      container_id    TEXT,
      container_status TEXT,
      media_id        TEXT,
      permalink       TEXT,
      erro            TEXT,
      tentativas      INTEGER NOT NULL DEFAULT 0,
      publicado_em    TEXT,
      criado_em       TEXT NOT NULL,
      atualizado_em   TEXT NOT NULL
    );

    -- Conversas do Direct (Messaging API) sincronizadas por polling
    CREATE TABLE IF NOT EXISTS conversas (
      id                    TEXT PRIMARY KEY,          -- id da conversa na Meta
      participante_id       TEXT,                      -- IGSID do lead
      participante_username TEXT,
      lead_id               INTEGER REFERENCES leads(id) ON DELETE SET NULL,
      ultima_mensagem       TEXT,
      ultima_de             TEXT,                      -- lead | nos
      ultima_em             TEXT,
      nao_lidas             INTEGER NOT NULL DEFAULT 0,
      atualizado_em         TEXT NOT NULL,
      criado_em             TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mensagens (
      id              TEXT PRIMARY KEY,
      conversa_id     TEXT NOT NULL REFERENCES conversas(id) ON DELETE CASCADE,
      de_id           TEXT,
      de_username     TEXT,
      minha           INTEGER NOT NULL DEFAULT 0,      -- 1 = enviada pela conta
      texto           TEXT,
      anexos          TEXT,                            -- json
      enviada_em      TEXT,
      origem          TEXT NOT NULL DEFAULT 'api',     -- api | radar
      criado_em       TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_mensagens_conversa ON mensagens(conversa_id, enviada_em);

    -- Fila do agente de prospecção: DMs de abordagem e respostas (enviadas pelo Chrome dedicado)
    CREATE TABLE IF NOT EXISTS envios (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id         INTEGER REFERENCES leads(id) ON DELETE CASCADE,
      username        TEXT NOT NULL,
      tipo            TEXT NOT NULL DEFAULT 'abordagem',  -- abordagem | resposta
      texto           TEXT NOT NULL,
      motivo          TEXT,                                -- por que o agente escolheu este lead / o que ele respondeu
      status          TEXT NOT NULL DEFAULT 'PENDENTE',    -- PENDENTE (aguarda aprovação) | APROVADO | ENVIADO | ERRO | CANCELADO
      thread          TEXT,
      erro            TEXT,
      tentativas      INTEGER NOT NULL DEFAULT 0,
      gerado_por      TEXT NOT NULL DEFAULT 'template',    -- template | ia | manual
      criado_em       TEXT NOT NULL,
      enviado_em      TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_envios_status ON envios(status, criado_em);

    -- Log do agente (últimas ações, para o painel)
    CREATE TABLE IF NOT EXISTS agente_log (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      nivel           TEXT NOT NULL DEFAULT 'info',        -- info | aviso | erro
      ciclo           TEXT,                                -- prospectar | enviar | monitorar | navegador
      texto           TEXT NOT NULL,
      criado_em       TEXT NOT NULL
    );

    -- Uso da API do Claude, uma linha por chamada (03/10/2026: o Isaac achou o gasto alto; medir antes de cortar)
    CREATE TABLE IF NOT EXISTS ia_uso (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      criado_em     TEXT NOT NULL,
      origem        TEXT,      -- função que chamou (ex.: mensagemAbordagem, supervisionar)
      modelo        TEXT,
      entrada       INTEGER,   -- tokens de entrada sem cache
      saida         INTEGER,
      cache_leitura INTEGER,
      cache_escrita INTEGER,
      custo_usd     REAL       -- estimado pela tabela de preços em ia.js
    );
    CREATE INDEX IF NOT EXISTS ix_ia_uso_data ON ia_uso(criado_em);

    -- Grafo (loops trabalhador -> supervisor encadeados): cada execução guarda o estado nó a nó
    CREATE TABLE IF NOT EXISTS grafo_execucoes (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      grafo           TEXT NOT NULL,                       -- ex.: reel
      status          TEXT NOT NULL DEFAULT 'EXECUTANDO',  -- EXECUTANDO | CONCLUIDO | ERRO | CANCELADO
      no_atual        TEXT,
      entrada         TEXT,                                -- json
      estado          TEXT,                                -- json: { nos: [{id, status, rodadas, saida, verificacao, erro, inicio, fim}], resultado }
      erro            TEXT,
      criado_em       TEXT NOT NULL,
      atualizado_em   TEXT NOT NULL
    );

    -- Dores do público (ranking da pesquisa) e Reels publicados por dor (catálogo usado pelo agente e pela fábrica)
    CREATE TABLE IF NOT EXISTS dores (
      chave           TEXT PRIMARY KEY,
      ordem           INTEGER NOT NULL,
      titulo          TEXT NOT NULL,
      frase           TEXT NOT NULL,                       -- como o público escreve/busca
      evidencias      TEXT,                                -- resumo das fontes
      resolve_com     TEXT,                                -- módulo do produto que trata
      segmentos       TEXT,                                -- json ["lote","tecnico",...]
      criado_em       TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reels_catalogo (
      chave           TEXT PRIMARY KEY,
      dor_chave       TEXT,
      permalink       TEXT,
      tiktok_publish_id TEXT,
      dor             TEXT NOT NULL,
      frase           TEXT NOT NULL,
      segmentos       TEXT NOT NULL,                       -- json
      video_id        INTEGER,
      publicacao_id   INTEGER,
      criado_em       TEXT NOT NULL
    );

    -- Vídeos gerados na Higgsfield para virar Reels
    CREATE TABLE IF NOT EXISTS videos (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      tema            TEXT,
      prompt_imagem   TEXT,
      prompt_video    TEXT,
      modelo          TEXT NOT NULL DEFAULT 'dop-turbo',
      imagem_url      TEXT,                            -- quadro inicial (gerado ou informado)
      video_url       TEXT,
      request_id      TEXT,
      status          TEXT NOT NULL DEFAULT 'GERANDO', -- GERANDO | PRONTO | ERRO
      etapa           TEXT,                            -- imagem | video
      erro            TEXT,
      publicacao_id   INTEGER REFERENCES publicacoes(id) ON DELETE SET NULL,
      criado_em       TEXT NOT NULL,
      atualizado_em   TEXT NOT NULL
    );

    -- Uso da API (controle de limites)
    CREATE TABLE IF NOT EXISTS api_uso (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      data            TEXT NOT NULL,             -- AAAA-MM-DD
      endpoint        TEXT NOT NULL,
      chamadas        INTEGER NOT NULL DEFAULT 0,
      UNIQUE(data, endpoint)
    );
  `);
}

// ----------------------------------------------------------------
// Utilitários
// ----------------------------------------------------------------
const agora = () => new Date().toISOString();
const hojeISO = () => new Date().toISOString().slice(0, 10);
function diasAtrasISO(n) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

function obterConfig(chave, padrao = null) {
  const r = db.prepare('SELECT valor FROM config WHERE chave=?').get(chave);
  return r && r.valor !== null && r.valor !== undefined ? r.valor : padrao;
}
function definirConfig(chave, valor) {
  db.prepare(`INSERT INTO config(chave, valor) VALUES(?, ?)
              ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor`)
    .run(chave, valor === undefined || valor === null ? null : String(valor));
}
function obterConfigJson(chave, padrao = null) {
  const v = obterConfig(chave);
  if (v === null || v === undefined) return padrao;
  try { return JSON.parse(v); } catch { return padrao; }
}
function definirConfigJson(chave, valor) {
  definirConfig(chave, JSON.stringify(valor));
}

function registrarHistorico(leadId, tipo, texto) {
  db.prepare('INSERT INTO lead_historico(lead_id, tipo, texto, criado_em) VALUES(?,?,?,?)')
    .run(leadId, tipo, texto || '', agora());
}

// Migrações leves: colunas adicionadas depois da primeira versão
function migrar() {
  const colunas = db.prepare('PRAGMA table_info(conta_snapshots)').all().map((c) => c.name);
  if (!colunas.includes('novos_seguidores')) {
    db.exec('ALTER TABLE conta_snapshots ADD COLUMN novos_seguidores INTEGER');
  }
  // Supervisor visual do quadro (resultado da avaliação por IA antes de gerar o vídeo)
  const vid = db.prepare('PRAGMA table_info(videos)').all().map((c) => c.name);
  if (!vid.includes('supervisao')) db.exec('ALTER TABLE videos ADD COLUMN supervisao TEXT');
  // Legenda e título do TikTok definidos já na criação: quando o vídeo fica pronto vira rascunho e vai ao Telegram com botões de publicar
  if (!vid.includes('legenda')) db.exec('ALTER TABLE videos ADD COLUMN legenda TEXT');
  if (!vid.includes('titulo_tiktok')) db.exec('ALTER TABLE videos ADD COLUMN titulo_tiktok TEXT');
  // Seguir o lead no Instagram (aquecimento depois da DM)
  const lc = db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
  if (!lc.includes('seguido_em')) db.exec('ALTER TABLE leads ADD COLUMN seguido_em TEXT');
  if (!lc.includes('seguir_erro')) db.exec('ALTER TABLE leads ADD COLUMN seguir_erro TEXT');
  // Uma abordagem enviada por lead, garantida pelo próprio banco (índice único parcial)
  try { db.exec("CREATE UNIQUE INDEX IF NOT EXISTS ux_envios_abordagem_enviada ON envios(username) WHERE tipo='abordagem' AND status IN ('ENVIADO','ENVIANDO')"); }
  catch (e) { console.error('[db] índice anti-duplicidade não criado:', e.message); }
  // Aquecimento da conta: curtidas e comentários feitos pelo agente em posts de makers
  db.exec(`CREATE TABLE IF NOT EXISTS engajamentos (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id     TEXT,
    permalink   TEXT NOT NULL,
    username    TEXT,
    lead_id     INTEGER,
    tipo        TEXT NOT NULL,              -- curtida | comentario
    texto       TEXT,
    status      TEXT NOT NULL,              -- OK | ERRO | PULADO
    erro        TEXT,
    criado_em   TEXT NOT NULL
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS ix_engajamentos_criado ON engajamentos(criado_em)');
  // 14/11/2026: "leads novos hoje" do Ao vivo (robos.js) varria a tabela leads inteira (18,6 MB) a cada 8 s;
  // com o disco ocupado pelo OneDrive o painel parou de responder e o vigia reiniciava o servidor a cada 7 min
  db.exec('CREATE INDEX IF NOT EXISTS ix_leads_criado ON leads(criado_em)');
  // A causa principal do travamento de 13–14/11: o robô de fontes roda 5 min depois de o servidor subir e a consulta
  // `rendimento` casava cada um dos 73 mil posts com TODOS os envios ENVIADO (sem índice por lead): minutos com o
  // laço preso, o vigia matava o Node antes do fim, a rodada nunca era marcada como feita e repetia a cada subida
  db.exec('CREATE INDEX IF NOT EXISTS ix_envios_lead ON envios(lead_id, tipo, status)');
  // Publicação no TikTok (via MCP da Higgsfield), registrada na mesma linha da publicação
  const pub = db.prepare('PRAGMA table_info(publicacoes)').all().map((c) => c.name);
  for (const [col, tipo] of [['tiktok_publish_id', 'TEXT'], ['tiktok_status', 'TEXT'], ['tiktok_titulo', 'TEXT'], ['tiktok_musica', 'TEXT'], ['tiktok_em', 'TEXT'], ['tiktok_erro', 'TEXT']]) {
    if (!pub.includes(col)) db.exec(`ALTER TABLE publicacoes ADD COLUMN ${col} ${tipo}`);
  }
  // Métricas do TikTok lidas do perfil público pela extensão (18/09/2026): visualizações por vídeo, casadas com a publicação pelo título
  for (const [col, tipo] of [['tiktok_video_id', 'TEXT'], ['tiktok_views', 'INTEGER'], ['tiktok_views_em', 'TEXT']]) {
    if (!pub.includes(col)) db.exec(`ALTER TABLE publicacoes ADD COLUMN ${col} ${tipo}`);
  }
  // Reel de teste (18/10/2026, src/reels_teste.js): graduation_strategy do trial_params; NULL = Reel normal
  if (!pub.includes('teste')) db.exec('ALTER TABLE publicacoes ADD COLUMN teste TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS reels_teste (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    dia            TEXT NOT NULL,               -- AAAA-MM-DD (hora local) em que sai
    chave          TEXT NOT NULL,               -- episódio da Lara (src/lara.js)
    origem_pub_id  INTEGER,                     -- o Reel normal do mesmo episódio (controle)
    variante       INTEGER NOT NULL,            -- índice do gancho em GANCHOS[chave]
    gancho         TEXT NOT NULL,
    horario        TEXT NOT NULL,               -- ISO do agendamento
    publicacao_id  INTEGER,
    video_url      TEXT,
    status         TEXT NOT NULL DEFAULT 'AGENDADO', -- AGENDADO | PUBLICADO | CANCELADO | ERRO
    visualizacoes  INTEGER, alcance INTEGER, salvos INTEGER, compartilhamentos INTEGER, interacoes INTEGER,
    medido_em      TEXT,
    erro           TEXT,
    criado_em      TEXT NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS tiktok_metricas (
    video_id TEXT PRIMARY KEY, url TEXT, descricao TEXT, visualizacoes INTEGER, fixado INTEGER DEFAULT 0,
    publicacao_id INTEGER, primeira_coleta TEXT, coletado_em TEXT
  )`);
  // Teste A/B de abertura das DMs: variante usada em cada abordagem (A controle, B pergunta primeiro, T template sem IA)
  const env = db.prepare('PRAGMA table_info(envios)').all().map((c) => c.name);
  if (!env.includes('variante')) db.exec('ALTER TABLE envios ADD COLUMN variante TEXT');
  // Prioridade da abordagem na fila (11/10/2026): pontos pelos sinais que mais responderam (agente.prioridadeLead)
  if (!env.includes('prioridade')) db.exec('ALTER TABLE envios ADD COLUMN prioridade INTEGER');
  // Clipes reais enviados pelo Isaac no Telegram (arquivo em dados/clipes, fora do git)
  db.exec(`CREATE TABLE IF NOT EXISTS clipes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, arquivo TEXT, descricao TEXT, tamanho INTEGER, duracao INTEGER,
    telegram_file_id TEXT, hf_media_id TEXT, hf_url TEXT, video_id INTEGER, usado_em TEXT, criado_em TEXT
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS tiktok_conta (
    id INTEGER PRIMARY KEY AUTOINCREMENT, usuario TEXT, seguidores INTEGER, curtidas_total INTEGER, videos INTEGER, coletado_em TEXT
  )`);
  // Jev em modo sombra (16/10/2026): a decisão do Jev ao lado do que o Radar fez com a mesma mensagem do lead
  db.exec(`CREATE TABLE IF NOT EXISTS jev_decisoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, lead_id INTEGER, username TEXT, mensagem TEXT,
    intencao TEXT, confianca REAL, probabilidades TEXT, automatica REAL, quer_humano REAL, interesse REAL,
    radar TEXT, origem TEXT, latencia_ms INTEGER, erro TEXT, criado_em TEXT
  )`);
  // Robô de fontes (16/10/2026): hashtag ligada por ele fica em teste até provar rendimento (src/fontes.js)
  const hcols = db.prepare('PRAGMA table_info(hashtags)').all().map((c) => c.name);
  for (const [col, tipo] of [['origem_fonte', "TEXT NOT NULL DEFAULT 'manual'"], ['testando_desde', 'TEXT'], ['desligada_motivo', 'TEXT']]) {
    if (!hcols.includes(col)) db.exec(`ALTER TABLE hashtags ADD COLUMN ${col} ${tipo}`);
  }
  // Quem está no teste grátis e AUTORIZOU o contato pelo Direct (16/10/2026): vem da função radar-metricas do app,
  // só com o @ e o estágio do teste. Quem tira o consentimento sai daqui (src/trials.js).
  db.exec(`CREATE TABLE IF NOT EXISTS trials_app (
    instagram TEXT PRIMARY KEY, lead_id INTEGER, trial_start TEXT, trial_end TEXT, status TEXT,
    impressoras INTEGER, filamentos INTEGER, produtos INTEGER, orcamentos INTEGER,
    ultimo_orcamento_em TEXT, ultimo_acesso_em TEXT, atualizado_em TEXT
  )`);
  // Quais e-mails da sequência do app essa pessoa já recebeu (16/10/2026): o Direct não fala no mesmo dia que o e-mail
  if (!db.prepare('PRAGMA table_info(trials_app)').all().some((c) => c.name === 'emails_enviados')) db.exec('ALTER TABLE trials_app ADD COLUMN emails_enviados TEXT');
  // O que quem está testando contou no Direct (preço, funções, o que falta), para o Isaac decidir o que melhorar
  db.exec(`CREATE TABLE IF NOT EXISTS trial_feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT, lead_id INTEGER, username TEXT, texto TEXT,
    preco TEXT, funcoes TEXT, falta TEXT, melhoria TEXT, sentimento TEXT, criado_em TEXT
  )`);
  // Sala de reunião (17/10/2026, src/reuniao.js): a conversa dos robôs, a ata e as propostas que o Isaac aprova ou recusa.
  // A pauta guarda os números lidos em código no dia; as metas aprovadas são conferidas de novo nas reuniões seguintes.
  db.exec(`CREATE TABLE IF NOT EXISTS reunioes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, criado_em TEXT, origem TEXT, status TEXT,
    pauta TEXT, falas TEXT, ata TEXT, custo_usd REAL, erro TEXT, concluida_em TEXT
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS reuniao_propostas (
    id INTEGER PRIMARY KEY AUTOINCREMENT, reuniao_id INTEGER, ordem INTEGER, proponente TEXT,
    titulo TEXT, porque TEXT, indicador TEXT, valor_atual REAL, alvo REAL, prazo_dias INTEGER, risco TEXT,
    tipo TEXT, chave TEXT, valor TEXT, tarefa TEXT, supervisao TEXT, status TEXT,
    decidido_em TEXT, decidido_por TEXT, valor_inicial TEXT, aplicado_em TEXT, resultado TEXT, criado_em TEXT
  )`);
  // Parte 2 da reunião (19/10/2026): debate do modelo de negócio (tema + síntese do REI) e o relatório de cada reunião;
  // os planos do debate entram em reuniao_propostas com parte='modelo', a hipótese e quem executa
  const colunasDe = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  const reu = colunasDe('reunioes');
  for (const col of ['tema', 'modelo', 'relatorio']) if (!reu.includes(col)) db.exec(`ALTER TABLE reunioes ADD COLUMN ${col} TEXT`);
  const rp = colunasDe('reuniao_propostas');
  for (const col of ['parte', 'hipotese', 'executa']) if (!rp.includes(col)) db.exec(`ALTER TABLE reuniao_propostas ADD COLUMN ${col} TEXT`);
}

// O esquema é criado ao carregar o módulo (idempotente), para que qualquer
// script que importe o banco já encontre as tabelas.
criarEsquema();
migrar();

function inicializar() {
  criarEsquema();
  // Semeia as hashtags iniciais do .env apenas na primeira execução
  const qtd = db.prepare('SELECT COUNT(*) AS n FROM hashtags').get().n;
  if (qtd === 0) {
    const ins = db.prepare('INSERT OR IGNORE INTO hashtags(tag, criado_em) VALUES(?, ?)');
    for (const tag of config.coleta.hashtagsIniciais) {
      ins.run(tag.replace(/^#/, '').toLowerCase(), agora());
    }
  }
}

module.exports = {
  db, inicializar, agora, hojeISO, diasAtrasISO,
  obterConfig, definirConfig, obterConfigJson, definirConfigJson, registrarHistorico,
};
