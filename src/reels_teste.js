'use strict';
// ============================================================
// Reels de teste com a Lara (pedido do Isaac, 18/10/2026: "pode fazer 1 a 3 com nossa influencer").
// O Reel de teste (trial_params da Content Publishing API, liberado pela Meta em 03/12/2025) vai primeiro só para
// quem NÃO segue e não aparece no perfil. Uso aqui: testar o começo do vídeo. Todo dia, o episódio da Lara que saiu
// como Reel normal na véspera ganha 3 versões, cada uma com uma frase de abertura diferente (GANCHOS) na faixa laranja
// nos primeiros 3 s, montadas com ffmpeg: ZERO crédito, o vídeo e a legenda são os mesmos do Reel normal.
// Graduação MANUAL: as versões nunca chegam aos seguidores (com SS_PERFORMANCE, três vídeos quase iguais ao Reel
// normal podiam ir parar no feed de quem já viu). Horários longe das 19:30 do diário (dois Reels juntos se matam).
// O Isaac aprovou o esquema; cada versão vai ao Telegram com o botão "Não publicar" antes de sair.
// Freios: limite de Reels de teste por dia não é oficial (relatos de 5 a 20); usamos 3. Erro ao publicar um Reel de
// teste desliga o teste e cancela o que estava agendado (provável falta de acesso ao recurso).
// Medição: insights de cada versão (views, alcance) a cada 3 h; comparação com o Reel normal do mesmo episódio.
// Config: reels_teste (1/0), reels_teste_inicio (AAAA-MM-DD), reels_teste_dias (7), reels_teste_horarios
// ('10:00,13:30,16:30'), reels_teste_graduacao ('MANUAL'), ffmpeg (caminho, opcional).
// ============================================================
const fs = require('node:fs');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');
const { db, agora, obterConfig, definirConfig } = require('./db');
const config = require('./config');
const lara = require('./lara');
const ig = require('./instagram_api');

// Três aberturas por episódio, só com o que o episódio já diz (nada de fato novo do produto). Sem emoji: a fonte não tem.
// Até ~18 caracteres por linha; '\n' força a quebra.
const GANCHOS = {
  'dica-mesa': ['Sua peça solta\nda mesa?', 'Antes de culpar\na impressora…', 'O vilão da\nprimeira camada'],
  'faz-por-dez': ['"Faz por dez?"', '6 horas de máquina\npor dez reais?', 'Quem já ouviu\nisso?'],
  'cem-chaveiros-1': ['100 chaveiros\npra amanhã', 'Uma impressora só.\nCem chaveiros.', 'Você aceitaria\nessa encomenda?'],
  'cem-chaveiros-2': ['2 da manhã.\nFaltam 70.', 'Quem nunca virou\na noite imprimindo?', 'Encomenda maior\nque a máquina'],
  'cem-chaveiros-3': ['Entreguei os 100.\nA lição ficou.', 'Antes de dizer sim\nao pedido grande', 'Como terminou a\nhistória dos 100'],
  'cotacao-avisa': ['Quase vendi\nno prejuízo', 'Seu preço cobre\no custo?', 'O aviso que\nsalvou meu mês'],
  'dica-fio': ['Teia de aranha\nna peça?', 'O fantasma\ndo PLA', 'Antes de mexer em\nmil configurações'],
  'quem-me-deve': ['Quem te deve\nagora?', 'Ainda anota fiado\nno caderno?', 'Aposentei o\ncaderninho'],
  'bambu-no-celular': ['Minhas Bambu\nno celular', 'Quanto falta pra\nterminar a peça?', 'Sem ir até\na oficina'],
  'dica-primeira-camada': ['Primeira camada\nfeia?', 'Ajusta isso antes\nde chorar', 'Peça feia\ncomeça aqui'],
  'atacado-sem-prejuizo': ['Desconto pra\n100 peças?', 'Em qual quantidade\nvira prejuízo?', 'Pedido grande,\ndesconto grande?'],
  'custo-real': ['O custo real\nme assustou', 'Você sabe o custo\nda sua peça?', 'Só o filamento\nengana'],
  'prazo-uma-hora': ['Pronto em\numa hora?', 'O prazo mais\nimpossível', 'Marca quem já\nouviu isso'],
  // série "o sistema por dentro" (18/10/2026)
  'sistema-num-lugar': ['Ainda na\nplanilha?', 'Sem planilha\ne sem caderno', 'Preço, pedidos\ne produção'],
  'preco-pela-margem': ['Você chuta\no preço?', 'Digita a margem,\no preço aparece', 'Preço no olho\nsai caro'],
  'cotacao-vira-producao': ['Fechou no Direct\ne esqueceu?', 'Pedido fechado,\nprodução na fila', 'Cotação que vira\nprodução'],
  'nota-de-compra': ['Chegou\nfilamento?', 'Quanto pagou no\núltimo quilo?', 'Estoque em dia\nsem digitar tudo'],
  'natal-planejado': ['Natal chegando?', 'Começa antes,\nentrega a tempo', 'Já começou a\nprodução de Natal?'],
  'pecas-em-lojas': ['Peças na loja?', 'Quanto a loja\nte deve?', 'Consignado sem\nconfusão'],
  'acerto-com-recibo': ['Acerto com\ncliente?', 'Recibo na hora', 'Cliente de toda\nsemana?'],
  'impressora-parada': ['Sua impressora\nparou?', 'Horas perdidas\nsem saber', 'Bambu parada no\nmeio do trabalho'],
};

const DIAS_PADRAO = 7;
const HORARIOS_PADRAO = '10:00,13:30,16:30';
const PREPARAR_DESDE = '07:30';          // prepara o dia a partir daqui (prévia ao Isaac antes do 1º horário)
const MADURO_H = 10;                     // o Reel normal precisa ter saído há 10 h+ (já teve o 1º empurrão)
const FOLGA_MIN = 90;                    // nenhuma outra publicação a menos de 90 min do horário
const MEDIR_CADA_H = 3;
const COR = '0xFF6B00';

let d = null; // { agente, telegram, hfMcp }
let emExecucao = false;
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const log = (nivel, texto) => { try { d.agente.registrar(nivel, 'reels_teste', texto); } catch { console.log('[reels_teste]', texto); } };
const avisar = (texto, opcoes) => { try { return d.telegram.enviar(texto, opcoes).catch(() => false); } catch { return Promise.resolve(false); } };
const dataLocal = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const umaLinha = (t) => String(t).replace(/\s*\n\s*/g, ' ');
const pasta = () => { const p = path.join(path.dirname(config.bancoDados), 'reels_teste'); fs.mkdirSync(p, { recursive: true }); return p; };

function cfg() {
  return {
    ligado: obterConfig('reels_teste', '0') === '1',
    inicio: obterConfig('reels_teste_inicio'),
    dias: Number(obterConfig('reels_teste_dias', DIAS_PADRAO)) || DIAS_PADRAO,
    horarios: String(obterConfig('reels_teste_horarios', HORARIOS_PADRAO)).split(',').map((h) => h.trim()).filter((h) => /^\d{1,2}:\d{2}$/.test(h)),
    graduacao: obterConfig('reels_teste_graduacao', 'MANUAL') === 'SS_PERFORMANCE' ? 'SS_PERFORMANCE' : 'MANUAL',
  };
}
// Dia do teste (0 = primeiro) ou null fora da janela
function diaDoTeste(c, dt = new Date()) {
  if (!c.inicio) return null;
  const n = Math.round((Date.parse(`${dataLocal(dt)}T12:00:00`) - Date.parse(`${c.inicio}T12:00:00`)) / 86400000);
  return n >= 0 && n < c.dias ? n : null;
}

// ---------------- ffmpeg ----------------
let ffmpegCache = null;
function caminhoFfmpeg() {
  if (ffmpegCache) return ffmpegCache;
  const c = obterConfig('ffmpeg') || process.env.FFMPEG;
  if (c && fs.existsSync(c)) return (ffmpegCache = c);
  // o mesmo binário que já usamos para extrair o áudio das falas (pacote Python imageio-ffmpeg)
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

// Linhas do gancho: respeita '\n'; senão quebra por palavra em até 18 caracteres
function linhas(gancho) {
  if (gancho.includes('\n')) return gancho.split('\n').map((l) => l.trim()).filter(Boolean);
  const out = []; let atual = '';
  for (const p of gancho.split(/\s+/)) {
    if (atual && `${atual} ${p}`.length > 18) { out.push(atual); atual = p; } else atual = atual ? `${atual} ${p}` : p;
  }
  if (atual) out.push(atual);
  return out;
}
// Conferência do gancho antes de desenhar (texto exato vem do código; aqui é forma)
function conferirGancho(gancho) {
  const ls = linhas(gancho);
  const erros = [];
  if (/[�?]{2}|�/.test(gancho)) erros.push('caractere quebrado');
  if (ls.length > 3) erros.push('mais de 3 linhas');
  if (ls.some((l) => l.length > 22)) erros.push('linha com mais de 22 caracteres');
  if (/\p{Extended_Pictographic}/u.test(gancho)) erros.push('emoji (a fonte não desenha)');
  return erros;
}

async function baixar(url, destino) {
  if (fs.existsSync(destino) && fs.statSync(destino).size > 100000) return destino;
  const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`baixar vídeo: HTTP ${r.status}`);
  fs.writeFileSync(destino, Buffer.from(await r.arrayBuffer()));
  return destino;
}

// Desenha o gancho nos primeiros 3 s (faixa laranja, texto branco, meio-baixo do quadro: fora do rosto e da
// área de botões do Instagram). Áudio copiado sem mexer. Devolve caminho do mp4 e do quadro de conferência.
async function renderizar({ origemUrl, chave, variante, gancho }) {
  const dir = pasta();
  if (!fs.existsSync(path.join(dir, 'fonte.ttf'))) fs.copyFileSync('C:/Windows/Fonts/arialbd.ttf', path.join(dir, 'fonte.ttf'));
  const origem = await baixar(origemUrl, path.join(dir, `origem-${chave}.mp4`));
  const info = await sondar(path.basename(origem), dir);
  if (!info.duracao || !info.largura) throw new Error('vídeo de origem ilegível');
  const ls = linhas(gancho);
  const maior = Math.max(...ls.map((l) => l.length));
  // largura medida da Arial Bold: ~0,52 em por caractere; o texto ocupa até 80% da largura
  const tamanho = Math.max(30, Math.min(60, Math.floor((0.8 * info.largura) / (0.53 * maior))));
  const base = `${chave}-v${variante}`;
  fs.writeFileSync(path.join(dir, `${base}.txt`), ls.join('\n'), 'utf8');
  const filtro = `drawtext=fontfile=fonte.ttf:textfile=${base}.txt:expansion=none:fontsize=${tamanho}:fontcolor=white:line_spacing=12`
    + `:box=1:boxcolor=${COR}@0.96:boxborderw=24:text_align=C:x=(w-text_w)/2:y=h*0.58:enable='between(t,0,3)'`;
  await rodarFfmpeg(['-y', '-i', path.basename(origem), '-vf', filtro, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p',
    '-c:a', 'copy', '-movflags', '+faststart', `${base}.mp4`], dir);
  await rodarFfmpeg(['-y', '-ss', '1', '-i', `${base}.mp4`, '-frames:v', '1', '-vf', 'scale=360:-1', `${base}.png`], dir);
  // Conferência do arquivo: mesma duração, mesmo tamanho de quadro, áudio presente, arquivo de verdade
  const saida = path.join(dir, `${base}.mp4`);
  const s = await sondar(`${base}.mp4`, dir);
  const erros = [];
  if (!fs.existsSync(saida) || fs.statSync(saida).size < 200000) erros.push('arquivo pequeno demais');
  if (s.duracao === null || Math.abs(s.duracao - info.duracao) > 0.3) erros.push(`duração ${s.duracao} × ${info.duracao}`);
  if (s.largura !== info.largura || s.altura !== info.altura) erros.push('tamanho do quadro mudou');
  if (info.audio && !s.audio) erros.push('perdeu o áudio');
  if (erros.length) throw new Error(`versão ${base} reprovada: ${erros.join('; ')}`);
  return { arquivo: saida, quadro: path.join(dir, `${base}.png`), duracao: s.duracao, tamanho_fonte: tamanho };
}

// ---------------- escolha do dia ----------------
// Episódio da Lara já publicado como Reel normal (há 10 h+), ainda sem teste e com ganchos escritos; o mais recente
function candidato() {
  const testados = new Set(db.prepare('SELECT DISTINCT chave FROM reels_teste').all().map((r) => r.chave));
  const pub = db.prepare('SELECT id, video_url, legenda, publicado_em, status FROM publicacoes WHERE id=?');
  return lara.fila()
    .filter((e) => e.usado && e.usado.pub_id && !testados.has(e.chave) && GANCHOS[e.chave])
    .map((e) => ({ chave: e.chave, titulo: e.titulo, pub: pub.get(Number(e.usado.pub_id)) }))
    .filter((e) => e.pub && e.pub.status === 'PUBLICADO' && e.pub.video_url && Date.now() - Date.parse(e.pub.publicado_em) >= MADURO_H * 3600000)
    .sort((a, b) => Date.parse(b.pub.publicado_em) - Date.parse(a.pub.publicado_em))[0] || null;
}
// Horários de hoje ainda livres: 20 min à frente e sem outra publicação a menos de FOLGA_MIN
function horariosLivres(c, agoraMs = Date.now()) {
  const hoje = dataLocal(new Date(agoraMs));
  const outras = db.prepare(`SELECT COALESCE(publicado_em, agendar_para) quando FROM publicacoes
    WHERE teste IS NULL AND status IN ('AGENDADO','PUBLICANDO','PUBLICADO') AND COALESCE(publicado_em, agendar_para) >= ?`)
    .all(new Date(agoraMs - 86400000).toISOString()).map((r) => Date.parse(r.quando));
  return c.horarios.map((h) => new Date(`${hoje}T${h.padStart(5, '0')}:00`))
    .filter((dt) => dt.getTime() >= agoraMs + 20 * 60000)
    .filter((dt) => outras.every((t) => Math.abs(t - dt.getTime()) >= FOLGA_MIN * 60000));
}

// ---------------- preparo ----------------
// simular: só desenha as versões (arquivos locais), sem subir, agendar nem avisar
async function preparar({ simular = false, chave = null } = {}) {
  const c = cfg();
  const ep = chave ? (() => {
    const f = lara.fila().find((e) => e.chave === chave);
    const pub = f && f.usado && f.usado.pub_id ? db.prepare('SELECT id, video_url, legenda, publicado_em, status FROM publicacoes WHERE id=?').get(Number(f.usado.pub_id)) : null;
    return f && pub ? { chave: f.chave, titulo: f.titulo, pub } : null;
  })() : candidato();
  if (!ep) return { pulado: chave ? `episódio ${chave} ainda não saiu como Reel normal` : 'nenhum episódio da Lara publicado há 10 h+ sem teste' };
  const ganchos = GANCHOS[ep.chave];
  if (!ganchos) return { pulado: `sem ganchos escritos para ${ep.chave}` };
  const ruins = ganchos.map((g) => ({ g, e: conferirGancho(g) })).filter((x) => x.e.length);
  if (ruins.length) return { erro: `gancho reprovado: ${ruins.map((x) => `"${umaLinha(x.g)}" (${x.e.join(', ')})`).join('; ')}` };
  const n = diaDoTeste(c) ?? 0;
  const ordem = ganchos.map((g, i) => ({ g, i })).map((_, k, arr) => arr[(k + n) % arr.length]); // gira para o gancho não cair sempre no mesmo horário
  const horarios = simular ? c.horarios.map((h) => new Date(`${dataLocal(new Date())}T${h.padStart(5, '0')}:00`)) : horariosLivres(c);
  const qtd = Math.min(ordem.length, horarios.length);
  if (!qtd) return { pulado: 'nenhum horário livre hoje' };
  if (!simular && !(d && d.hfMcp && d.hfMcp.conectado())) return { erro: 'Higgsfield (MCP) desconectada: sem onde hospedar o vídeo para a Meta' };

  const versoes = [];
  for (let k = 0; k < qtd; k++) {
    const { g, i } = ordem[k];
    const r = await renderizar({ origemUrl: ep.pub.video_url, chave: ep.chave, variante: i, gancho: g });
    versoes.push({ variante: i, gancho: g, horario: horarios[k].toISOString(), ...r });
  }
  if (simular) return { simulado: true, chave: ep.chave, origem_pub_id: ep.pub.id, versoes };

  const hoje = dataLocal(new Date());
  const insPub = db.prepare(`INSERT INTO publicacoes(tipo, video_url, legenda, agendar_para, status, teste, criado_em, atualizado_em)
    VALUES('REELS', ?, ?, ?, 'AGENDADO', ?, ?, ?)`);
  const insTeste = db.prepare(`INSERT INTO reels_teste(dia, chave, origem_pub_id, variante, gancho, horario, publicacao_id, video_url, status, criado_em)
    VALUES(?,?,?,?,?,?,?,?,'AGENDADO',?)`);
  // 19/10/2026: o PUT da 3ª versão deu HTTP 520 (instabilidade da Higgsfield) e a exceção no meio do laço deixou as 2
  // primeiras agendadas SEM a prévia com o botão de cancelar (e a 3ª nunca foi tentada de novo: já havia linhas do dia).
  // Agora cada envio tenta 3 vezes; a versão que não sobe fica de fora e a prévia sai sempre para o que foi agendado.
  const subir = async (arquivo) => {
    let ultimo;
    for (let t = 1; t <= 3; t++) {
      try { return await d.hfMcp.enviarArquivo(arquivo, 'video/mp4'); }
      catch (e) { ultimo = e; if (t < 3) await new Promise((ok) => setTimeout(ok, t * 20000)); }
    }
    throw ultimo;
  };
  const agendadas = [];
  const falhas = [];
  for (const v of versoes) {
    let up;
    try { up = await subir(v.arquivo); } catch (e) { falhas.push(`${hora(v.horario)} (${e.message})`); continue; }
    const pubId = Number(insPub.run(up.url, ep.pub.legenda, v.horario, c.graduacao, agora(), agora()).lastInsertRowid);
    v.publicacao_id = pubId; v.video_url = up.url;
    insTeste.run(hoje, ep.chave, ep.pub.id, v.variante, v.gancho, v.horario, pubId, up.url, agora());
    agendadas.push(v);
  }
  if (!agendadas.length) return { erro: `nenhuma versão subiu para a Higgsfield: ${falhas.join('; ')}` };
  log(falhas.length ? 'aviso' : 'info', `Reels de teste de ${hoje}: ${agendadas.length} versões de "${ep.titulo}" (${agendadas.map((v) => `${hora(v.horario)} "${umaLinha(v.gancho)}" #${v.publicacao_id}`).join(' · ')})${falhas.length ? `; fora por falha no envio: ${falhas.join('; ')}` : ''}`);
  await previa(ep, agendadas, falhas.length ? `⚠️ ${falhas.length} versão(ões) não subiram para a Higgsfield e ficaram de fora: ${esc(falhas.join('; '))}` : '');
  return { chave: ep.chave, versoes: agendadas.map(({ arquivo, quadro, ...v }) => v), falhas };
}

// Reenvia a prévia (com o botão de cancelar) das versões de hoje que ainda vão sair
async function reenviarPrevia(nota = '') {
  const linhas = db.prepare("SELECT * FROM reels_teste WHERE dia=? AND status='AGENDADO' ORDER BY horario").all(dataLocal(new Date()));
  if (!linhas.length) return { enviadas: 0 };
  const f = lara.fila().find((e) => e.chave === linhas[0].chave);
  await previa({ chave: linhas[0].chave, titulo: f ? f.titulo : linhas[0].chave },
    linhas.map((l) => ({ horario: l.horario, gancho: l.gancho, video_url: l.video_url, publicacao_id: l.publicacao_id })), nota);
  return { enviadas: linhas.length };
}

async function previa(ep, versoes, nota = '') {
  if (!d || !d.telegram) return;
  await avisar(`🧪 <b>Reels de teste de hoje</b>: ${versoes.length} versões de "${esc(ep.titulo)}", o episódio da Lara que saiu ontem.\n`
    + 'Muda só a frase dos primeiros 3 s. Vão só para quem não segue e não aparecem no perfil; zero crédito.\n'
    + `Cada uma sai sozinha no horário; o botão impede.${nota ? `\n${nota}` : ''}`);
  for (const v of versoes) {
    await d.telegram.enviarMidia('video', v.video_url, `🧪 ${hora(v.horario)} · "${esc(umaLinha(v.gancho))}"`,
      { botoes: [[{ text: '🗑 Não publicar', callback_data: `rtcanc:${v.publicacao_id}` }]] }).catch(() => false);
  }
}

function cancelar(pubId) {
  const r = db.prepare("UPDATE publicacoes SET status='CANCELADO', atualizado_em=? WHERE id=? AND status='AGENDADO' AND teste IS NOT NULL").run(agora(), pubId);
  if (r.changes) db.prepare("UPDATE reels_teste SET status='CANCELADO' WHERE publicacao_id=?").run(pubId);
  return r.changes > 0;
}

// ---------------- acompanhamento e medição ----------------
async function acompanhar() {
  const linhasAg = db.prepare(`SELECT r.id, r.publicacao_id, p.status, p.erro FROM reels_teste r JOIN publicacoes p ON p.id = r.publicacao_id
    WHERE r.status = 'AGENDADO' AND p.status IN ('PUBLICADO','ERRO','CANCELADO')`).all();
  for (const l of linhasAg) {
    db.prepare('UPDATE reels_teste SET status=?, erro=? WHERE id=?').run(l.status, l.erro || null, l.id);
    if (l.status !== 'ERRO') continue;
    // Falhou ao publicar como teste: desliga e cancela o resto (provável conta sem acesso ao recurso)
    definirConfig('reels_teste', '0');
    const pend = db.prepare("SELECT publicacao_id FROM reels_teste WHERE status='AGENDADO'").all();
    for (const p of pend) cancelar(p.publicacao_id);
    log('aviso', `Reel de teste #${l.publicacao_id} falhou ao publicar: ${l.erro}. Teste desligado; ${pend.length} agendado(s) cancelado(s).`);
    await avisar(`⚠️ <b>Reel de teste #${l.publicacao_id} não saiu</b>\nA Meta respondeu: ${esc(l.erro)}\nDesliguei o teste e cancelei ${pend.length} agendado(s). Nada mais sai até alguém religar (/reels_teste liga).`);
  }
}

async function medir({ forcar = false } = {}) {
  const ultimo = obterConfig('reels_teste_medido_em');
  if (!forcar && ultimo && Date.now() - Date.parse(ultimo) < MEDIR_CADA_H * 3600000) return { pulado: 'medido há pouco' };
  definirConfig('reels_teste_medido_em', new Date().toISOString());
  const linhasPub = db.prepare(`SELECT r.id, p.media_id FROM reels_teste r JOIN publicacoes p ON p.id = r.publicacao_id
    WHERE r.status = 'PUBLICADO' AND p.media_id IS NOT NULL AND r.horario >= ?`).all(new Date(Date.now() - 14 * 86400000).toISOString());
  const up = db.prepare('UPDATE reels_teste SET visualizacoes=?, alcance=?, salvos=?, compartilhamentos=?, interacoes=?, medido_em=? WHERE id=?');
  let ok = 0; const erros = [];
  for (const l of linhasPub) {
    try {
      const i = await ig.insightsMidia(l.media_id);
      up.run(i.views ?? null, i.reach ?? null, i.saved ?? null, i.shares ?? null, i.total_interactions ?? null, agora(), l.id);
      ok++;
    } catch (e) {
      erros.push(e.message);
      if (e instanceof ig.ErroGraph && (e.tokenInvalido || e.limiteAtingido)) break;
    }
  }
  if (erros.length) log('aviso', `Reels de teste: ${erros.length} medição(ões) falharam (${erros[0]})`);
  return { medidos: ok, erros: erros.length };
}

// ---------------- resultado ----------------
const mediana = (xs) => { const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : Math.round((v[v.length / 2 - 1] + v[v.length / 2]) / 2)) : null; };
function resultado() {
  const linhasR = db.prepare('SELECT r.*, p.permalink FROM reels_teste r LEFT JOIN publicacoes p ON p.id = r.publicacao_id ORDER BY r.horario').all();
  const normal = db.prepare('SELECT m.visualizacoes, m.alcance FROM publicacoes p JOIN midias m ON m.id = p.media_id WHERE p.id=?');
  const episodios = [];
  for (const l of linhasR) {
    let e = episodios.find((x) => x.chave === l.chave);
    if (!e) {
      const n = l.origem_pub_id ? normal.get(l.origem_pub_id) : null;
      e = { chave: l.chave, titulo: (lara.EPISODIOS.find((x) => x.chave === l.chave) || {}).titulo || l.chave, normal: n ? { pub_id: l.origem_pub_id, visualizacoes: n.visualizacoes, alcance: n.alcance } : null, versoes: [] };
      episodios.push(e);
    }
    e.versoes.push({ publicacao_id: l.publicacao_id, gancho: umaLinha(l.gancho), horario: l.horario, status: l.status, visualizacoes: l.visualizacoes, alcance: l.alcance, permalink: l.permalink });
  }
  for (const e of episodios) {
    const medidas = e.versoes.filter((v) => v.visualizacoes !== null && v.visualizacoes !== undefined);
    e.melhor = medidas.length ? medidas.reduce((a, b) => (b.visualizacoes > a.visualizacoes ? b : a)) : null;
    e.soma_testes = medidas.reduce((t, v) => t + v.visualizacoes, 0);
  }
  const testes = linhasR.filter((l) => l.status === 'PUBLICADO').map((l) => l.visualizacoes);
  const normais = episodios.map((e) => e.normal && e.normal.visualizacoes);
  return {
    ...cfg(), episodios,
    publicados: linhasR.filter((l) => l.status === 'PUBLICADO').length,
    mediana_teste: mediana(testes), mediana_normal: mediana(normais),
    views_teste_total: testes.reduce((t, v) => t + (v || 0), 0),
  };
}
function textoResultado(r = resultado()) {
  if (!r.episodios.length) return `🧪 Reels de teste: ${r.ligado ? `ligado desde ${r.inicio}, nada publicado ainda` : 'desligado'}.`;
  const blocos = r.episodios.map((e) => {
    const vs = e.versoes.map((v) => `  ${v === e.melhor ? '🏆' : '·'} "${esc(v.gancho)}" ${v.status === 'PUBLICADO' ? `${v.visualizacoes ?? '…'} views` : v.status.toLowerCase()}`).join('\n');
    return `<b>${esc(e.titulo)}</b> · normal: ${e.normal && e.normal.visualizacoes !== null ? `${e.normal.visualizacoes} views` : 'sem medida'}\n${vs}`;
  });
  return `🧪 <b>Reels de teste</b> (${r.ligado ? 'ligado' : 'desligado'}, ${r.publicados} publicados)\n`
    + `Mediana: teste ${r.mediana_teste ?? '–'} × normal ${r.mediana_normal ?? '–'} views · views somadas dos testes: ${r.views_teste_total}\n\n${blocos.join('\n\n')}`;
}

// ---------------- laço ----------------
async function verificar() {
  if (emExecucao) return;
  const c = cfg();
  // Fim da janela: relatório uma vez
  if (c.inicio && diaDoTeste(c) === null && Date.parse(`${dataLocal(new Date())}T12:00:00`) > Date.parse(`${c.inicio}T12:00:00`)
      && obterConfig('reels_teste_relatorio') !== c.inicio && db.prepare('SELECT COUNT(*) n FROM reels_teste').get().n) {
    const ultimo = db.prepare("SELECT MAX(horario) h FROM reels_teste WHERE status='PUBLICADO'").get().h;
    if (!ultimo || Date.now() - Date.parse(ultimo) > 48 * 3600000) {   // espera 48 h para o último medir
      await medir({ forcar: true });
      definirConfig('reels_teste_relatorio', c.inicio);
      await avisar(`${textoResultado()}\n\nFim dos ${c.dias} dias. Para outra rodada: /reels_teste liga`);
      log('info', 'Reels de teste: janela encerrada, relatório enviado');
    }
  }
  if (!c.ligado || diaDoTeste(c) === null) return;
  const agoraDt = new Date();
  const hoje = dataLocal(agoraDt);
  if (db.prepare('SELECT COUNT(*) n FROM reels_teste WHERE dia=?').get(hoje).n) return;
  if (`${String(agoraDt.getHours()).padStart(2, '0')}:${String(agoraDt.getMinutes()).padStart(2, '0')}` < PREPARAR_DESDE) return;
  // até 2 tentativas por dia
  const [diaT, nT] = String(obterConfig('reels_teste_tentativa', '')).split(':');
  const tentativas = diaT === hoje ? Number(nT) || 0 : 0;
  if (tentativas >= 2) return;
  definirConfig('reels_teste_tentativa', `${hoje}:${tentativas + 1}`);
  emExecucao = true;
  try {
    const r = await preparar();
    if (r.pulado) { log('info', `Reels de teste de ${hoje}: ${r.pulado}`); definirConfig('reels_teste_tentativa', `${hoje}:2`); }
    if (r.erro) { log('aviso', `Reels de teste de ${hoje}: ${r.erro}`); if (tentativas + 1 >= 2) await avisar(`⚠️ Reels de teste de hoje não saíram: ${esc(r.erro)}`); }
  } catch (e) {
    log('aviso', `Reels de teste de ${hoje}: ${e.message}`);
    if (tentativas + 1 >= 2) await avisar(`⚠️ Reels de teste de hoje não saíram: ${esc(e.message)}`);
  } finally { emExecucao = false; }
}

function estado() {
  const c = cfg();
  return { ...c, dia_do_teste: diaDoTeste(c), candidato: (() => { const e = candidato(); return e ? { chave: e.chave, titulo: e.titulo, pub_id: e.pub.id } : null; })(),
    horarios_livres_hoje: horariosLivres(c).map((x) => x.toISOString()), resultado: resultado() };
}

function ligar({ inicio = null, dias = null } = {}) {
  const amanha = new Date(Date.now() + 86400000);
  definirConfig('reels_teste_inicio', inicio || dataLocal(amanha));
  if (dias) definirConfig('reels_teste_dias', String(dias));
  definirConfig('reels_teste', '1');
  log('info', `Reels de teste ligados: início ${obterConfig('reels_teste_inicio')}, ${cfg().dias} dias`);
  return cfg();
}

function registrarTelegram() {
  const tg = d.telegram;
  if (!tg || !tg.registrarCallback) return;
  tg.registrarCallback('rtcanc', ({ chatId, valor }) => tg.enviar(cancelar(Number(valor)) ? `🗑 Reel de teste #${esc(valor)} cancelado.` : `O Reel de teste #${esc(valor)} não está mais agendado.`, { chatId }));
  tg.registrarComando('reels_teste', async ({ chatId, args }) => {
    const a = String(args || '').trim().toLowerCase();
    if (a === 'liga') { const c = ligar(); return tg.enviar(`🧪 Reels de teste ligados: ${c.dias} dias a partir de ${esc(c.inicio)}, ${c.horarios.length} por dia (${esc(c.horarios.join(', '))}).`, { chatId }); }
    if (a === 'desliga') { definirConfig('reels_teste', '0'); log('info', 'Reels de teste desligados pelo Telegram'); return tg.enviar('🧪 Reels de teste desligados. O que já está agendado continua (cancele pelo botão de cada um).', { chatId }); }
    await medir({ forcar: true }).catch(() => null);
    return tg.enviar(textoResultado(), { chatId });
  }, { ajuda: '[liga|desliga] · resultado das versões de abertura da Lara (Reels de teste)', secao: 'Criar conteúdo' });
}

function iniciar(deps) {
  d = deps;
  registrarTelegram();
  const rodada = async () => {
    try { await acompanhar(); } catch (e) { log('erro', `Reels de teste (acompanhamento): ${e.message}`); }
    try { await verificar(); } catch (e) { log('erro', `Reels de teste: ${e.message}`); }
    try { if (db.prepare("SELECT COUNT(*) n FROM reels_teste WHERE status='PUBLICADO'").get().n) await medir(); } catch (e) { log('erro', `Reels de teste (medição): ${e.message}`); }
  };
  setTimeout(rodada, 120000).unref();
  setInterval(rodada, 5 * 60000).unref();
}

module.exports = { iniciar, preparar, reenviarPrevia, medir, resultado, textoResultado, estado, ligar, cancelar, conferirGancho, linhas, GANCHOS };
