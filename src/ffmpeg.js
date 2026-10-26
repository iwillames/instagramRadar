'use strict';
// ffmpeg para editar vídeo sem crédito (Reels de teste, música de fundo da Lara). Binário: config "ffmpeg" (ou FFMPEG)
// ou o do pacote Python imageio-ffmpeg, o mesmo que já extrai o áudio das falas.
const fs = require('node:fs');
const { execFile, execFileSync } = require('node:child_process');
const { obterConfig } = require('./db');

let ffmpegCache = null;
function caminhoFfmpeg() {
  if (ffmpegCache) return ffmpegCache;
  const c = obterConfig('ffmpeg') || process.env.FFMPEG;
  if (c && fs.existsSync(c)) return (ffmpegCache = c);
  try {
    const p = execFileSync('python', ['-c', 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())'], { encoding: 'utf8', timeout: 20000 }).trim();
    if (p && fs.existsSync(p)) return (ffmpegCache = p);
  } catch { /* cai no erro abaixo */ }
  throw new Error('ffmpeg não encontrado (instale o pacote Python imageio-ffmpeg ou grave o caminho na config "ffmpeg").');
}
// sondagem: "ffmpeg -i arquivo" sem saída termina com código 1 de propósito; aí o erro não conta
function rodarFfmpeg(args, cwd, { sondagem = false } = {}) {
  return new Promise((ok, falha) => execFile(caminhoFfmpeg(), ['-hide_banner', ...args], { cwd, timeout: 180000, maxBuffer: 8 * 1024 * 1024 },
    (e, stdout, stderr) => (e && !(sondagem && e.code === 1) ? falha(new Error(`ffmpeg: ${String(stderr || e.message).trim().split('\n').pop()}`)) : ok({ stderr: String(stderr || '') }))));
}
async function sondar(arquivo, cwd) {
  const { stderr } = await rodarFfmpeg(['-i', arquivo], cwd, { sondagem: true });
  const m = stderr.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
  const v = stderr.match(/Video:.*?(\d{3,4})x(\d{3,4})/);
  return { duracao: m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null, largura: v ? Number(v[1]) : null, altura: v ? Number(v[2]) : null, audio: /Audio:/.test(stderr) };
}
// Volume integrado do áudio (LUFS, EBU R128); null se não deu para medir
async function lufs(arquivo, cwd) {
  const { stderr } = await rodarFfmpeg(['-nostats', '-i', arquivo, '-map', '0:a:0', '-af', 'ebur128', '-f', 'null', '-'], cwd);
  const m = [...stderr.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop();
  return m ? Number(m[1]) : null;
}
async function baixar(url, destino) {
  if (fs.existsSync(destino) && fs.statSync(destino).size > 100000) return destino;
  const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`baixar vídeo: HTTP ${r.status}`);
  fs.writeFileSync(destino, Buffer.from(await r.arrayBuffer()));
  return destino;
}

module.exports = { caminhoFfmpeg, rodarFfmpeg, sondar, lufs, baixar };
