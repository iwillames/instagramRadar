'use strict';
// ============================================================
// Música de fundo nos vídeos da Lara (pedido do Isaac, 25/10/2026: "coloque música animada de fundo nos posts do
// avatar, ficou sem emoção"). O Wan 2.7 ignora o "Music: ..." do prompt (o vídeo de 24/10 abre com 1,6 s de silêncio),
// então a música entra na edição, com ffmpeg: faixas instrumentais animadas geradas UMA vez na ElevenLabs Music
// (pasta trilhas/, lista em TRILHAS), um trecho diferente por vídeo, por baixo da voz (a música abaixa quando ela fala).
// Zero crédito por vídeo. A voz é nivelada antes: os vídeos do Wan saem de -18 a -7 LUFS, com pico acima de 0 dBFS.
// Verificação: mesma duração, mesmo quadro, áudio presente; e o ECO confere a fala de novo COM a música. Se a música
// atrapalhar a fala, ou qualquer passo falhar, o vídeo sai sem música: a música nunca segura o diário.
// Config: lara_musica (1/0, padrão 1), lara_musica_lufs (volume da música, padrão -24), lara_musica_uso (rodízio).
// ============================================================
const fs = require('node:fs');
const path = require('node:path');
const { obterConfig, definirConfig } = require('./db');
const config = require('./config');
const revisor = require('./revisor_fala');
const { rodarFfmpeg, sondar, lufs, baixar } = require('./ffmpeg');

// ElevenLabs Music v2.5, fluxo NbWVrgZFKLCrayUwCpOQ (25/10/2026), 150–180 s cada, sem voz cantada (conferido no Whisper).
// inicio/fim = trecho com a energia cheia (a faixa abre com introdução e fecha em fade); lufs medido com ebur128.
const TRILHAS = [
  { arquivo: 'pop-funk-118.mp3', estilo: 'pop-funk animado', lufs: -14.3, inicio: 16, fim: 168 },
  { arquivo: 'ukulele-pop-124.mp3', estilo: 'pop com ukulele e marimba', lufs: -12.8, inicio: 1, fim: 145 },
];
const PASTA_TRILHAS = path.join(__dirname, '..', 'trilhas');
const VOZ_LUFS = -14;        // o Instagram normaliza por volta disso
const MUSICA_LUFS = -24;     // ~10 dB abaixo da voz; quando ela fala, o sidechain baixa mais ~5 dB

const pasta = () => { const p = path.join(path.dirname(config.bancoDados), 'musica_lara'); fs.mkdirSync(p, { recursive: true }); return p; };
const uso = () => { try { return JSON.parse(obterConfig('lara_musica_uso') || '{}'); } catch { return {}; } };
const ligada = () => obterConfig('lara_musica', '1') !== '0';
const disponiveis = () => TRILHAS.filter((t) => fs.existsSync(path.join(PASTA_TRILHAS, t.arquivo)));

// Faixa usada há mais tempo e o trecho seguinte dela: o mesmo trecho só volta depois de percorrer a faixa inteira
function escolher(duracao) {
  const u = uso();
  const t = disponiveis().sort((a, b) => String((u[a.arquivo] || {}).em || '').localeCompare(String((u[b.arquivo] || {}).em || '')))[0];
  if (!t) throw new Error('nenhuma faixa na pasta trilhas/');
  let inicio = Number((u[t.arquivo] || {}).cursor ?? t.inicio);
  if (!(inicio >= t.inicio) || inicio + duracao > t.fim) inicio = t.inicio;
  const gravar = () => { const v = uso(); v[t.arquivo] = { em: new Date().toISOString(), cursor: inicio + Math.ceil(duracao) + 2 }; definirConfig('lara_musica_uso', JSON.stringify(v)); };
  return { trilha: t, inicio, gravar };
}

// Monta o mp4 com a música (local). Vídeo copiado sem reencodar; só o áudio é refeito.
async function misturar(videoUrl, nome) {
  const dir = pasta();
  const origem = await baixar(videoUrl, path.join(dir, `${nome}-origem.mp4`));
  const info = await sondar(path.basename(origem), dir);
  if (!info.duracao || !info.largura) throw new Error('vídeo de origem ilegível');
  const { trilha, inicio, gravar } = escolher(info.duracao);
  // a faixa vai para a pasta do banco: o caminho do projeto tem acento e espaço (evita surpresa no argumento do ffmpeg)
  const copia = path.join(dir, trilha.arquivo);
  if (!fs.existsSync(copia)) fs.copyFileSync(path.join(PASTA_TRILHAS, trilha.arquivo), copia);
  const dur = info.duracao;
  const ganhoMusica = (Number(obterConfig('lara_musica_lufs', MUSICA_LUFS)) || MUSICA_LUFS) - trilha.lufs;
  const musica = `[1:a]aresample=48000,volume=${ganhoMusica.toFixed(1)}dB,afade=t=in:st=0:d=0.4,afade=t=out:st=${Math.max(0, dur - 1).toFixed(2)}:d=1`;
  let filtro;
  let ganhoVoz = null;
  if (info.audio) {
    const medido = await lufs(path.basename(origem), dir);
    ganhoVoz = Number.isFinite(medido) ? Math.max(-12, Math.min(12, VOZ_LUFS - medido)) : 0;
    filtro = `[0:a]aresample=48000,volume=${ganhoVoz.toFixed(1)}dB,asplit=2[voz][chave];${musica}[mus];`
      + '[mus][chave]sidechaincompress=threshold=0.05:ratio=3:attack=20:release=400[fundo];'
      + '[voz][fundo]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.89:level=0[a]';
  } else {
    filtro = `${musica},atrim=0:${dur.toFixed(2)}[a]`;
  }
  const saida = `${nome}-musica.mp4`;
  await rodarFfmpeg(['-y', '-i', path.basename(origem), '-ss', String(inicio), '-t', (dur + 1).toFixed(2), '-i', trilha.arquivo,
    '-filter_complex', filtro, '-map', '0:v:0', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', saida], dir);
  const s = await sondar(saida, dir);
  const erros = [];
  if (fs.statSync(path.join(dir, saida)).size < 100000) erros.push('arquivo pequeno demais');
  if (s.duracao === null || Math.abs(s.duracao - dur) > 0.3) erros.push(`duração ${s.duracao} × ${dur}`);
  if (s.largura !== info.largura || s.altura !== info.altura) erros.push('tamanho do quadro mudou');
  if (!s.audio) erros.push('saiu sem áudio');
  if (erros.length) throw new Error(`mistura reprovada: ${erros.join('; ')}`);
  return { arquivo: path.join(dir, saida), trilha, inicio, ganhoVoz, ganhoMusica, gravar };
}

// Vídeo com música hospedado na Higgsfield, pronto para publicar. Nunca lança: { url, trilha } ou { erro } / { pulado }.
// falas: as do roteiro, para o ECO conferir de novo com a música (null = não confere; ex.: o Isaac liberou sem o ECO).
// simular: só monta o arquivo local (não sobe nem confere).
async function comMusica({ videoUrl, nome, falas = null, hfMcp = null, simular = false }) {
  if (!ligada() && !simular) return { pulado: 'música desligada (lara_musica=0)' };
  try {
    const m = await misturar(videoUrl, nome);
    const descricao = `${m.trilha.estilo} (${m.trilha.arquivo} a partir de ${m.inicio} s)`;
    if (simular) return { simulado: true, arquivo: m.arquivo, trilha: descricao, ganho_voz_db: m.ganhoVoz, ganho_musica_db: m.ganhoMusica };
    if (!hfMcp || !hfMcp.conectado()) return { erro: 'Higgsfield (MCP) desconectada: sem onde hospedar o vídeo com música' };
    let up; let ultimo;
    for (let t = 1; t <= 3 && !up; t++) {
      try { up = await hfMcp.enviarArquivo(m.arquivo, 'video/mp4'); } catch (e) { ultimo = e; if (t < 3) await new Promise((ok) => setTimeout(ok, t * 20000)); }
    }
    if (!up) return { erro: `envio para a Higgsfield falhou: ${ultimo && ultimo.message}` };
    if (falas && falas.length) {
      const r = await revisor.revisar(falas, up.url);
      if (!r.aprovado) return { erro: `com a música o ECO não ouviu a fala certa (${r.problemas.join('; ') || 'sem conferência'})`, disse: r.disse };
    }
    m.gravar();
    return { url: up.url, trilha: descricao };
  } catch (e) {
    return { erro: e.message };
  }
}

function estado() {
  return { ligada: ligada(), faixas: disponiveis().map((t) => t.arquivo), uso: uso() };
}

module.exports = { comMusica, estado, TRILHAS };
