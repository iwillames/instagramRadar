'use strict';
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');

// Leitor de .env minimalista (sem dependências externas)
function carregarEnv() {
  const envPath = path.join(RAIZ, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const linha of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    if (!linha || linha.trim().startsWith('#')) continue;
    const m = linha.match(/^\s*([\w.]+)\s*=\s*(.*)\s*$/);
    if (m) {
      const valor = m[2].replace(/^["']|["']$/g, '');
      if (!(m[1] in process.env)) process.env[m[1]] = valor;
    }
  }
}
carregarEnv();

// Máquina única: a pasta do projeto sincroniza pelo OneDrive entre computadores, mas o Radar
// (servidor, agente de DMs e coletas) só pode rodar em UMA máquina. Duas instâncias processando
// a mesma fila mandam DM em duplicidade e corrompem o banco. RADAR_MAQUINA no .env fixa qual é.
const MAQUINA = String(process.env.RADAR_MAQUINA || '').trim();
const HOST = require('node:os').hostname();
if (MAQUINA && MAQUINA.toUpperCase() !== HOST.toUpperCase()) {
  console.error(`[Radar] Esta máquina (${HOST}) não está autorizada a rodar o Radar Instagram.`);
  console.error(`[Radar] O Radar roda somente em ${MAQUINA} (RADAR_MAQUINA no .env). Nada foi iniciado.`);
  process.exit(1);
}

function resolver(p, padrao) {
  // Expande variáveis de ambiente (%LOCALAPPDATA%, $HOME) para o caminho valer em qualquer máquina
  const valor = String(p || padrao).replace(/%([A-Za-z_][A-Za-z0-9_]*)%/g, (m, v) => process.env[v] ?? m);
  return path.isAbsolute(valor) ? valor : path.join(RAIZ, valor);
}


// Credenciais da Higgsfield: HF_CREDENTIALS no .env, ou HF_KEY_ID/HF_KEY_SECRET, ou o arquivo chaves/higgsfield.txt
// (lido a cada chamada, para colar a chave sem reiniciar o servidor)
function lerCredenciaisHiggsfield() {
  const direto = (process.env.HF_CREDENTIALS || '').trim();
  if (direto) return direto;
  let id = (process.env.HF_KEY_ID || '').trim();
  let secret = (process.env.HF_KEY_SECRET || '').trim();
  const arquivo = path.join(RAIZ, 'chaves', 'higgsfield.txt');
  if ((!id || !secret) && fs.existsSync(arquivo)) {
    for (const linha of fs.readFileSync(arquivo, 'utf8').split(/\r?\n/)) {
      const m = linha.match(/^\s*(KEY_ID|KEY_SECRET)\s*=\s*(.*?)\s*$/i);
      if (!m) continue;
      const valor = m[2].replace(/^["']|["']$/g, '').trim();
      if (/^KEY_ID$/i.test(m[1]) && valor) id = valor;
      if (/^KEY_SECRET$/i.test(m[1]) && valor) secret = valor;
    }
  }
  return id && secret ? `${id}:${secret}` : '';
}

// Chave do Jev (TypeSafe AI, 16/10/2026): TYPESAFE_API_KEY no .env ou o arquivo chaves/typesafe.txt
// (só a chave, ou TYPESAFE_API_KEY=...). Lida a cada chamada, para colar a chave sem reiniciar o servidor.
function lerChaveTypesafe() {
  const direto = (process.env.TYPESAFE_API_KEY || '').trim();
  if (direto) return direto;
  // Aceita chaves/typesafe.txt ou qualquer .txt com "jev" no nome (o Isaac criou "CHAVE JEV.txt")
  const pasta = path.join(RAIZ, 'chaves');
  let nome = null;
  try { nome = fs.readdirSync(pasta).find((f) => /^typesafe\.txt$/i.test(f)) || fs.readdirSync(pasta).find((f) => /jev/i.test(f) && /\.txt$/i.test(f)); } catch { nome = null; }
  if (!nome) return '';
  for (const linha of fs.readFileSync(path.join(pasta, nome), 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
    const valor = linha.replace(/^\s*TYPESAFE_API_KEY\s*=\s*/i, '').replace(/^["']|["']$/g, '').trim();
    if (valor && !valor.startsWith('#')) return valor;
  }
  return '';
}

const HOSTS = {
  facebook: 'https://graph.facebook.com',
  instagram: 'https://graph.instagram.com',
};
const modoApi = String(process.env.IG_API_MODO || 'facebook').toLowerCase();

const lista = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

module.exports = {
  raiz: RAIZ,
  jev: { lerChave: lerChaveTypesafe, modelo: process.env.TYPESAFE_MODELO || 'jev-latest', url: 'https://api.typesafe.ai/v1/systemone' },
  porta: Number(process.env.PORTA || 3100),
  bancoDados: resolver(process.env.DB_PATH, 'dados/instagram.db'),
  meta: {
    versao: process.env.META_GRAPH_VERSAO || 'v23.0',
    modoApi: HOSTS[modoApi] ? modoApi : 'facebook',
    host: HOSTS[modoApi] || HOSTS.facebook,
    token: (process.env.META_ACCESS_TOKEN || '').trim(),
    appId: (process.env.META_APP_ID || '').trim(),
    appSecret: (process.env.META_APP_SECRET || '').trim(),
    igUserId: (process.env.IG_USER_ID || '').trim(),
    webhookVerifyToken: (process.env.META_WEBHOOK_VERIFY_TOKEN || '').trim(),
  },
  coleta: {
    intervaloMin: Number(process.env.COLETA_INTERVALO_MIN || 360),
    hashtagsIniciais: lista(process.env.HASHTAGS ||
      'impressao3d,impressão3d,printfarm,impressora3d,3dprintingbrasil,maker3d'),
    maxMidiasComentarios: Number(process.env.COLETA_MAX_MIDIAS || 15),
    maxEnriquecerPorRodada: Number(process.env.COLETA_MAX_ENRIQUECER || 40),
  },
  ia: {
    apiKey: (process.env.ANTHROPIC_API_KEY || '').trim(),
    // Corte de custo (02/10/2026): Opus em tudo gastava rápido demais. Só o texto que vai para o lead
    // (abordagem e réplica) usa o Sonnet; classificar, supervisionar, comentários, Telegram e roteiros vão no Haiku.
    modelo: process.env.IA_MODELO_DM || 'claude-sonnet-5-5',
    modeloLeve: process.env.IA_MODELO_LEVE || 'claude-haiku-4-5',
    effort: process.env.IA_EFFORT || 'low',
    ativa: String(process.env.IA_ATIVA || 'true').toLowerCase() === 'true',
  },
  higgsfield: {
    // Credenciais da API no formato KEY_ID:KEY_SECRET (Higgsfield Cloud)
    credenciais: lerCredenciaisHiggsfield(),
    lerCredenciais: lerCredenciaisHiggsfield,
    modelo: process.env.HF_MODELO || 'dop-turbo',
  },
  demo: String(process.env.MODO_DEMO || 'false').toLowerCase() === 'true',
};
