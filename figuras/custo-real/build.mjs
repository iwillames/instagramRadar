// Figura "Custo real da peça" (18/10/2026), feita com a skill anatomy (kit copiado em ../kit, licença MIT).
// Uma impressora 3D imprime três peças do catálogo do carrossel de custo e cada pilha de moedas é um custo da peça.
// Todo valor vem de src/calculadora.js (a mesma conta do app, do Direct e do carrossel); aqui nada é calculado à mão.
// Uso: node figuras/custo-real/build.mjs [--light]   →   public/figuras/custo-real.html ou custo-real-claro.html
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as k from "../kit/iso-kit.mjs";
import * as G from "../kit/lathe.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const calc = createRequire(import.meta.url)("../../src/calculadora.js");
const theme = process.argv.includes("--light") ? "light" : "dark";
const kitScript = () => readFileSync(join(HERE, "..", "kit", "iso-kit.mjs"), "utf8").replace(/^export /gm, "");

// Mesmo peso e tempo do CATALOGO de src/carrossel_semanal.js. Ordem das pilhas: filamento, purga, energia, máquina, falhas.
const CUSTOS = ["Filamento", "Purga", "Energia", "Máquina", "Falhas"];
const PECAS = [
  { nome: "chaveiro", peso_g: 10, horas: 1, forma: "placa", alto: 2.4, meia: [9, 4.5] },
  { nome: "porta-canetas", peso_g: 80, horas: 4, forma: "copo", alto: 24, meia: [6.3, 6.3] },
  { nome: "luminária", peso_g: 180, horas: 10, forma: "cupula", alto: 34, meia: [8.4, 8.4] },
].map((peca) => {
  const r = calc.calcular({ peso_g: peca.peso_g, horas: peca.horas });
  const centavos = (v) => Math.round(v * 100);
  const parciais = [r.filamento, r.purga, r.energia, r.maquina].map(centavos);
  // Mesma regra do carrossel: a parcela de falhas absorve o centavo do arredondamento, para a soma fechar no total.
  const falha = centavos(r.real) - parciais.reduce((a, b) => a + b, 0);
  if (Math.abs(falha - centavos(r.falha)) > 1) throw new Error(`falhas de ${peca.nome} divergem da calculadora`);
  const custos = [...parciais, falha].map((c) => c / 100);
  return { ...peca, custos, pilhas: [...custos, r.real], real: r.real, filamento: r.filamento, acima_pct: r.diff_pct };
});

const WIDTH = 600;
const HEIGHT = 400;
const AZIMUTH = 52;

// bancada
const PLATE = { x: -140, y: -42, w: 256, d: 88, r: 6 };
const PLATE_H = 10;
const FOOT_H = 5;
const PLAQ = { x: 72, y: 27, w: 26, d: 7, r: 1 };

// impressora (cama móvel em y, viga em z, cabeça em x)
const PB = { x: -124, y: -36, w: 100, d: 72, r: 3 };
const PB_Z0 = 3;
const PB_Z1 = 13;
const UL = { x: -122, y: -3, w: 6, d: 6, r: 0.8 };
const UR = { x: -32, y: -3, w: 6, d: 6, r: 0.8 };
const UP_TOP = 100;
const TOPBAR = { x: -124, y: -3.5, w: 100, d: 7, r: 1 };
const TOPBAR_H = 6;
const RAIL = { x: -78, y: -34, w: 8, d: 68, r: 1 };
const CARR = { x: -104, y: -14, w: 60, d: 50, r: 2 };
const BED = { x: -102, y: -12, w: 56, d: 46, r: 2 };
const BED_TOP = 25.5;
const PX = -74;
const PY = 14; // centro da peça na mesa, na linha do bico
const NOZ = 12; // do bico até a base da viga
const ZG0 = BED_TOP + NOZ; // viga na altura da primeira camada
const PARK = 14; // quanto a viga sobe entre uma peça e outra
const SPOOL = [-74, 0, 128];
const FS = G.frameAlong(SPOOL, [1, 0, 0]); // ângulo 0 = +y, π/2 = +z

// bandeja de moedas: cinco pilhas, uma por custo, e a sexta (separada, em destaque) é a soma: o custo real
const TRAY = { x: -10, y: -22, w: 114, d: 42, r: 3 };
const TRAY_H = 5;
const BOARD = { x: -8, y: -20, w: 110, d: 4, r: 1 };
const COIN_T = 1.4;
const STACKS = [[0, -4, 6.2], [17, -4, 6.2], [34, -4, 6.2], [51, -4, 6.2], [68, -4, 6.2], [88, -4, 7.4]];
const MAX = Math.max(...PECAS.map((p) => p.real));
const KR = 46 / MAX; // altura por real, igual para as três peças
const PASSO = 5; // um traço da régua a cada R$ 5
const REAIS = Math.ceil(MAX / PASSO) * PASSO;
const BOARD_TOP = TRAY_H + KR * (REAIS + 3);
const STRIP = { x: 96, y: -16, w: 5, d: 0.8, r: 0.2 };

const P = k.fitProjection(
  [...k.boxCorners(PLATE, -PLATE_H - FOOT_H, 0), [SPOOL[0], 0, SPOOL[2] + 18], [SPOOL[0], 18, SPOOL[2]], [-135, 13.5, 90], ...k.boxCorners(BOARD, 0, BOARD_TOP)],
  WIDTH,
  HEIGHT,
  { pad: 26, azimuth: AZIMUTH },
);

const at = (point) => k.iso(point, P);
const S = (paths, style) => k.solidSvg(paths, style);
const L = (d, style) => k.lineSvg(d, style);
const D = (points, style) => k.dotsSvg(points, style);
const byDepth = (points) => [...points].sort((a, b) => k.depthOf([a[0], a[1], 0], P) - k.depthOf([b[0], b[1], 0], P));
const PLA = { tone: "hi", className: "wpf-pla" };
const PLA_LINE = (extra = "") => ({ tone: "hi", className: `wpf-pla-line${extra}` });

// Peça e pilha são desenhadas pela mesma função aqui e no navegador (o navegador refaz a cada quadro).
function pecaSvg(K, P, forma, alto, p, PX, PY, Z) {
  const h = alto * p;
  if (h < 0.05) return "";
  const pla = { tone: "hi", className: "wpf-pla" };
  const fio = { tone: "hi", className: "wpf-pla-line" };
  if (forma === "placa") {
    const plan = { x: PX - 13, y: PY - 7, w: 26, d: 14, r: 4 };
    return K.solidSvg(K.slabOf(plan, Z, h, P, 6, 0), pla)
      + `<path class="wpf-oco" d="${K.onTop(K.circleRing(PX + 7.5, PY, 2.4, 24), Z + h, P, true)}"/>`
      + K.lineSvg(K.ring(PX + 7.5, PY, 2.4, Z + h, P, 24), fio);
  }
  const raio = forma === "copo" ? 9 : 12;
  const parede = forma === "copo" ? 1.4 : 1.2;
  const nervuras = forma === "cupula" && h > 1.2 ? K.lineSvg(K.knurl(PX, PY, raio, Z, Z + h, 32, P), { tone: "hi", className: "wpf-pla-line wpf-fraco" }) : "";
  return K.solidSvg(K.cylinder(PX, PY, raio, Z, h, P, 56), { ...pla, inner: nervuras })
    + `<path class="wpf-oco" d="${K.onTop(K.circleRing(PX, PY, raio - parede, 56), Z + h, P, true)}"/>`
    + K.lineSvg(K.ring(PX, PY, raio - parede, Z + h, P, 56), fio);
}

function pilhaSvg(K, P, cx, cy, h, R, T, Z, lit) {
  if (h < 0.05) return "";
  const juntas = [];
  for (let z = Z + T; z < Z + h - 0.35; z += T) juntas.push(K.sideArc(cx, cy, R, z, P, 28));
  return K.solidSvg(K.cylinder(cx, cy, R, Z, h, P, 48, 0.5), { tone: "hi", crease: "lo", lit, inner: K.lineSvg(juntas.join(""), { tone: "lo" }) })
    + K.lineSvg(K.ring(cx, cy, R - 1.4, Z + h, P, 40), { tone: "faint" });
}

function bench() {
  const z0 = -PLATE_H - FOOT_H;
  const out = [`<path class="iso-halo" d="${k.haloOf(PLATE, z0, PLATE_H, P)}"/>`];
  for (const [x, y] of byDepth(k.corners(PLATE, 22))) {
    out.push(S(k.cylinder(x, y, 7, z0, 1.6, P, 28), { tone: "lo" }));
    out.push(S(k.cylinder(x, y, 5.4, z0 + 1.6, FOOT_H - 1.6, P, 28), { tone: "mid" }));
  }
  out.push(S(k.slabOf(PLATE, -PLATE_H, PLATE_H, P, 8, 1.6), { tone: "mid" }));
  out.push(L(k.planOutline(k.insetPlan(PLATE, 5), 0, P), { tone: "lo" }));
  const screws = k.corners(PLATE, 10);
  out.push(L(screws.map(([x, y]) => k.ring(x, y, 2.2, 0, P, 16)).join(""), { tone: "lo" }));
  out.push(D(screws.map(([x, y]) => at([x, y, 0])), { size: 0.5 }));
  // plaqueta de identificação: as três linhas fazem as vezes de texto impresso
  out.push(S(k.slabOf(PLAQ, 0, 0.8, P, 4), { tone: "lo", crease: "none" }));
  out.push(L(k.planOutline(k.insetPlan(PLAQ, 1.4), 0.8, P, 4), { tone: "faint" }));
  out.push(L([[16, 2.6], [11, 4.2], [13, 5.8]].map(([w, y]) => k.lineOnTop([PLAQ.x + 4, PLAQ.y + y], [PLAQ.x + 4 + w, PLAQ.y + y], 0.8, P)).join(""), { tone: "lo", free: true }));
  out.push(D([at([PLAQ.x + 2.4, PLAQ.y + PLAQ.d / 2, 0.8]), at([PLAQ.x + PLAQ.w - 2.4, PLAQ.y + PLAQ.d / 2, 0.8])], { size: 0.45 }));
  return out.join("");
}

function printerBase() {
  const out = [`<path class="iso-halo" d="${k.haloOf(PB, 0, PB_Z1, P)}" style="filter:blur(6px)"/>`];
  for (const [x, y] of byDepth(k.corners(PB, 8))) out.push(S(k.cylinder(x, y, 3.4, 0, PB_Z0, P, 24), { tone: "lo" }));
  out.push(S(k.slabOf(PB, PB_Z0, PB_Z1 - PB_Z0, P, 6, 0.8), { tone: "mid", inner: L(k.sideSeam(PB, 4.8, P, 6), { tone: "faint" }) }));
  const screws = k.corners(PB, 4.5);
  out.push(L(screws.map(([x, y]) => k.ring(x, y, 1.6, PB_Z1, P, 14)).join(""), { tone: "lo" }));
  out.push(D(screws.map(([x, y]) => at([x, y, PB_Z1])), { size: 0.45 }));
  // visor na face da frente (y = 36): o número é a porcentagem da impressão
  const face = k.sideMatrix([-46, PB.y + PB.d], 0, P, "left");
  out.push(`<g transform="${face}"><path class="iso-line" data-tone="lo" d="M-11.2 -12.2H11.2V-4H-11.2Z"/><path class="wpf-lcd" d="M-10 -11.2H10V-5H-10Z"/><path class="iso-line" data-tone="faint" d="M-10 -11.2H10V-5H-10Z"/><text class="wpf-lcd-txt" data-part="visor" x="0" y="-6.4" font-size="4.4" text-anchor="middle">0%</text></g>`);
  const KF = G.frameAlong([-30, PB.y + PB.d, 8], [0, 1, 0]);
  out.push(S(G.disc(0, 2.4, 2.8, KF, P), { tone: "mid" }));
  out.push(k.fadedSvg(G.ribsOf(KF, 0.3, 2.1, 2.8, 22, P, { fade: [0.1, 0.55], seams: true }), { tone: "lo" }));
  out.push(L(G.circleOf(KF, 2.4, 1.1, P), { tone: "mid" }));
  // respiro na lateral direita (x = -24)
  const lado = k.sideMatrix([PB.x + PB.w, 0], 0, P, "right");
  const slots = Array.from({ length: 6 }, (_, i) => { const u = -20 + i * 4.4; return `M${u + 0.8} -10.2H${u + 0.8}A.8 .8 0 0 1 ${u + 1.6} -9.4V-6.6A.8 .8 0 0 1 ${u} -6.6V-9.4A.8 .8 0 0 1 ${u + 0.8} -10.2Z`; }).join("");
  out.push(`<g transform="${lado}">${L(slots, { tone: "lo" })}</g>`);
  out.push(S(k.slabOf(RAIL, PB_Z1, 3, P, 3, 0.4), { tone: "mid" }));
  out.push(D([at([RAIL.x + 4, RAIL.y + 3, PB_Z1 + 3]), at([RAIL.x + 4, RAIL.y + RAIL.d - 3, PB_Z1 + 3])], { size: 0.45 }));
  return out.join("");
}

function upright(U) {
  const cx = U.x + U.w / 2;
  const cy = U.y + U.d / 2;
  const slots = k.segment([cx, U.y + U.d, PB_Z1], [cx, U.y + U.d, UP_TOP], P) + k.segment([U.x + U.w, cy, PB_Z1], [U.x + U.w, cy, UP_TOP], P);
  return S(k.slabOf(U, PB_Z1, UP_TOP - PB_Z1, P, 3, 0.4), { tone: "mid", inner: L(slots, { tone: "faint" }) });
}

function bedGroup() {
  const out = [];
  for (const s of [-6, 14]) out.push(S(k.slabOf({ x: RAIL.x - 3, y: s, w: RAIL.w + 6, d: 8, r: 1 }, PB_Z1 + 3, 3, P, 3, 0.4), { tone: "mid" }));
  const cantos = byDepth(k.corners(CARR, 5));
  for (const [x, y] of cantos) {
    out.push(S(k.cylinder(x, y, 3.2, 15.6, 3.4, P, 24), { tone: "mid" }));
    out.push(L(k.knurl(x, y, 3.2, 15.6, 19, 22, P), { tone: "lo" }));
  }
  out.push(S(k.slabOf(CARR, 19, 1.5, P, 4, 0.5), { tone: "mid" }));
  for (const [x, y] of cantos) {
    out.push(S(k.cylinder(x, y, 1.6, 20.5, 2.5, P, 16), { tone: "mid", crease: "none", inner: L(k.sideArc(x, y, 1.6, 21.3, P, 12) + k.sideArc(x, y, 1.6, 22.2, P, 12), { tone: "lo" }) }));
  }
  out.push(S(k.slabOf(BED, 23, 2, P, 6, 0.6), { tone: "mid" }));
  out.push(S(k.slabOf(k.insetPlan(BED, 1.4), 25, BED_TOP - 25, P, 6), { tone: "lo", flat: true, crease: "none" }));
  out.push(L(k.planOutline(k.insetPlan(BED, 5), BED_TOP, P, 6), { tone: "faint" }));
  out.push(`<g data-part="peca">${pecaSvg(k, P, PECAS[0].forma, PECAS[0].alto, 0, PX, PY, BED_TOP)}</g>`);
  return out.join("");
}

function topBar() {
  return S(k.slabOf(TOPBAR, UP_TOP, TOPBAR_H, P, 3, 0.5), { tone: "mid" })
    + D([at([UL.x + 3, 0, UP_TOP + TOPBAR_H]), at([UR.x + 3, 0, UP_TOP + TOPBAR_H])], { size: 0.5 });
}

// Furos do carretel em 24 fases de 60° (6 furos): o carretel gira enquanto o filamento sai.
const FUROS = Array.from({ length: 24 }, (_, i) => D(G.dotsOf(FS, 8, 11.4, 6, P, { all: true, phase: (i / 24) * (Math.PI / 3) }), { size: 1.25, tone: "lo" }));
const FIO_INICIO = at(G.pointOf(FS, 0, 15, -1.25)); // atrás da aba da frente: o fio aparece saindo de baixo do carretel

function spool() {
  const post = (x) => S(k.slabOf({ x, y: -2, w: 3, d: 4, r: 0.6 }, UP_TOP + TOPBAR_H, SPOOL[2] + 2 - UP_TOP - TOPBAR_H, P, 3, 0.4), { tone: "mid" });
  const voltas = [];
  for (let s = -5.2; s <= 5.3; s += 1.3) voltas.push(G.arcOf(FS, s, 15, P));
  return [
    S(G.disc(-13.2, -12, 1.8, FS, P), { tone: "mid" }),
    post(-86),
    S(G.disc(-8, -6.5, 18, FS, P), { tone: "mid" }),
    S(G.disc(-6.5, 6.5, 15, FS, P), { ...PLA, inner: L(voltas.join(""), PLA_LINE(" wpf-fraco")) }),
    `<path class="iso-line wpf-pla-line wpf-fio" data-part="fio" d="M${FIO_INICIO[0].toFixed(1)} ${FIO_INICIO[1].toFixed(1)}L0 0"/>`,
    S(G.disc(6.5, 8, 18, FS, P), { tone: "mid", inner: L(G.circleOf(FS, 8, 16.8, P), { tone: "faint" }) }),
    L(G.circleOf(FS, 8, 6.2, P) + G.circleOf(FS, 8, 1.9, P), { tone: "lo" }),
    `<g data-part="furos">${FUROS[0]}</g>`,
    post(-65),
    S(G.disc(12, 13.2, 1.8, FS, P), { tone: "mid" }),
  ].join("");
}

function gantry() {
  const z = ZG0;
  const out = [];
  const plate = (x, w) => S(k.slabOf({ x, y: 3, w, d: 1.5, r: 0.6 }, z - 5, 16, P, 3, 0.3), { tone: "mid" });
  const roda = (x, zz) => L(k.sideRing([x, 4.5, zz], 1.4, "y", P, 18), { tone: "lo" }) + D([at([x, 4.5, zz])], { size: 0.45 });
  out.push(plate(-135, 23), roda(-131, z - 3), roda(-131, z + 9.4), roda(-114, z + 9));
  out.push(S(k.slabOf({ x: -134, y: 4.5, w: 9, d: 9, r: 1 }, z - 1.5, 9, P, 3, 0.5), { tone: "mid", inner: L(k.sideSeam({ x: -134, y: 4.5, w: 9, d: 9, r: 1 }, z + 3, P, 3), { tone: "faint" }) }));
  out.push(L(k.sideRing([-125, 9, z + 3], 2.4, "x", P, 20), { tone: "lo" }), D([at([-125, 9, z + 3])], { size: 0.5, tone: "hi" }));
  out.push(D(k.corners({ x: -134, y: 4.5, w: 9, d: 9 }, 1.6).map(([x, y]) => at([x, y, z + 7.5])), { size: 0.45 }));
  out.push(plate(-37, 14), roda(-34, z + 9), roda(-26, z + 9), roda(-30, z - 3));
  out.push(S(k.slabOf({ x: -124, y: 4.5, w: 100, d: 5, r: 1 }, z, 6, P, 3, 0.5), { tone: "mid" }));
  out.push(L(k.segment([-120, 9.5, z + 1.6], [-28, 9.5, z + 1.6], P) + k.segment([-120, 9.5, z + 4.4], [-28, 9.5, z + 4.4], P), { tone: "lo" }));
  out.push(L(k.sideRing([-120, 9.5, z + 3], 1.4, "y", P, 18) + k.sideRing([-28, 9.5, z + 3], 1.4, "y", P, 18), { tone: "mid" }));
  out.push(D([at([-120, 9.5, z + 3]), at([-28, 9.5, z + 3])], { size: 0.45 }));
  out.push(`<g data-part="cabeca">${head()}</g>`);
  return out.join("");
}

function head() {
  const z = ZG0;
  const x = PX;
  const FF = G.frameAlong([x, 18.5, z + 2], [0, 1, 0]);
  return [
    S(k.slabOf({ x: x - 9, y: 9.5, w: 18, d: 1.5, r: 0.6 }, z - 4, 16, P, 3, 0.3), { tone: "mid" }),
    S(k.cylinder(x, 14, 0.75, z - NOZ, 0.8, P, 14), { tone: "hi", crease: "none" }),
    S(k.cylinder(x, 14, 1.6, z - NOZ + 0.8, 1.2, P, 16), { tone: "hi" }),
    S(k.slabOf({ x: x - 3.2, y: 11.5, w: 6.4, d: 5, r: 0.4 }, z - 10, 4, P, 2, 0.3), { tone: "mid", crease: "lo" }),
    S(k.slabOf({ x: x - 7, y: 11, w: 14, d: 7.5, r: 1.4 }, z - 6, 16, P, 4, 0.6), { tone: "mid" }),
    L(G.circleOf(FF, 0, 4.8, P) + G.spokesOf(FF, 0, 1.5, 4.8, 5, P, { sweep: 0.55 }), { tone: "lo" }),
    L(G.circleOf(FF, 0, 1.5, P), { tone: "mid" }),
    D(k.corners({ x: x - 7, y: 0, w: 14, d: 0 }, 1.6).slice(0, 2).map(([px]) => at([px, 18.5, z + 8.4])), { size: 0.45 }),
    S(k.slabOf({ x: x - 4.5, y: 11.5, w: 9, d: 6, r: 1 }, z + 10, 5, P, 3, 0.4), { tone: "mid" }),
    S(k.slabOf({ x: x + 4.5, y: 12.5, w: 1.6, d: 3, r: 0.5 }, z + 11, 6, P, 2), { tone: "mid" }),
    S(k.cylinder(x, 14.5, 1.1, z + 15, 1, P, 16), { tone: "mid" }),
  ].join("");
}

function tray() {
  const out = [S(k.slabOf(TRAY, 0, TRAY_H, P, 6, 0.8), { tone: "mid" })];
  out.push(k.faceTextSvg(k.sideMatrix([40, TRAY.y + TRAY.d], 1.3, P, "left"), "WilPrintFlow", { size: 2.8, tone: "mid", anchor: "middle" }));
  out.push(S(k.slabOf(BOARD, TRAY_H, BOARD_TOP - TRAY_H, P, 4, 0.6), { tone: "mid" }));
  // uma guia atrás de cada pilha, do pé ao topo da tábua
  for (const [x] of STACKS) out.push(S(k.slabOf({ x: x - 1.1, y: BOARD.y + BOARD.d, w: 2.2, d: 0.7, r: 0.2 }, TRAY_H, BOARD_TOP - TRAY_H - 1.2, P, 2), { tone: "lo", crease: "none" }));
  out.push(S(k.slabOf(STRIP, TRAY_H, BOARD_TOP - TRAY_H - 1.2, P, 2), { tone: "lo", crease: "none" }));
  // régua: um traço a cada R$ 5, maior a cada R$ 25, zero em destaque; cada traço nasce na borda esquerda da régua
  const face = STRIP.y + STRIP.d;
  const minor = [];
  const major = [];
  for (let v = PASSO; v <= REAIS; v += PASSO) (v % 25 ? minor : major).push(k.segment([STRIP.x, face, TRAY_H + KR * v], [STRIP.x + (v % 25 ? 1.8 : 3.4), face, TRAY_H + KR * v], P));
  out.push(L(minor.join(""), { tone: "lo" }), L(major.join(""), { tone: "mid" }));
  out.push(L(k.segment([STRIP.x, face, TRAY_H + 0.3], [STRIP.x + 3.8, face, TRAY_H + 0.3], P), { tone: "hi" }));
  out.push(D([at([BOARD.x + 3, BOARD.y + 2, BOARD_TOP]), at([BOARD.x + BOARD.w - 3, BOARD.y + 2, BOARD_TOP])], { size: 0.45 }));
  for (const [x, y, r] of STACKS) out.push(L(k.ring(x, y, r + 1, TRAY_H, P, 40), { tone: "lo" }), L(k.ring(x, y, r + 1.7, TRAY_H, P, 40), { tone: "faint" }));
  // filete entre as cinco parcelas e a soma
  out.push(S(k.slabOf({ x: 76.6, y: -15, w: 1.2, d: 22, r: 0.5 }, TRAY_H, 1.2, P, 2), { tone: "mid" }));
  out.push(D([at([TRAY.x + 4, TRAY.y + TRAY.d - 4, TRAY_H]), at([TRAY.x + TRAY.w - 4, TRAY.y + TRAY.d - 4, TRAY_H])], { size: 0.45 }));
  out.push(`<g data-part="pilhas"></g>`);
  return out.join("");
}

const svg = k.figureSvg({
  width: WIDTH,
  height: HEIGHT,
  label: "Uma impressora 3D numa bancada imprime uma peça de filamento laranja. Ao lado, uma bandeja com cinco pilhas de moedas cresce durante a impressão: filamento, purga, energia, desgaste da máquina e falhas. A régua atrás das pilhas marca um real por traço.",
  body: [
    bench(),
    printerBase(),
    upright(UL),
    `<g data-part="mesa">${bedGroup()}</g>`,
    upright(UR),
    topBar(),
    spool(),
    `<g data-part="viga" transform="${k.translateAlong(P, [0, 0, PARK])}">${gantry()}</g>`,
    tray(),
  ],
});

const brl = (v) => `R$ ${v.toFixed(2).replace(".", ",")}`;
const botoes = PECAS.map((p, i) => `<button type="button" data-peca="${i}" aria-pressed="${i === 0}">${p.nome[0].toUpperCase() + p.nome.slice(1)} · ${p.peso_g} g · ${p.horas} h</button>`).join("");
const chaves = [...CUSTOS, "Custo real"].map((nome, i) => `<span class="iso-key"><svg class="iso-swatch" data-mark="${i === 5 ? "lit" : "raised"}" viewBox="0 0 16 10" aria-hidden="true"><path d="M2 4.5 8 1.5 14 4.5 14 6 8 9 2 6Z"/><path class="iso-swatch-crease" d="M2 4.5 8 7.5 14 4.5"/></svg>${i + 1} · ${nome} <b data-v="${i}">${brl(0)}</b></span>`).join("");
const legenda = "Da esquerda para a direita, as cinco primeiras pilhas são os custos da mesma peça: filamento, purga (o filamento que vai fora na limpeza e na troca de cor), energia, desgaste da máquina e falhas. "
  + "A sexta, depois do filete, é a soma: o custo real. A régua marca R$ 5 por traço. A conta é a da calculadora do WilPrintFlow, com os valores padrão dela: filamento a R$ 120 o quilo, 10% de purga, impressora de 150 W, energia a R$ 0,95 o kWh, máquina a R$ 2 por hora e 5% de falhas.";

const body = `<figure class="iso-figure"><div class="iso-plate"><div class="iso-plate-corners" aria-hidden="true">`
  + `<span class="iso-plate-corner" data-corner="fig">Fig 1</span><span class="iso-plate-corner" data-corner="title">Custo real da peça</span>`
  + `<span class="iso-plate-corner" data-corner="hint">Escolha a peça abaixo</span><span class="iso-plate-corner" data-corner="readout" data-readout></span></div>`
  + `<div class="iso-stage" role="img" aria-live="polite" aria-label="Impressão do ${PECAS[0].nome}">${svg}</div></div>`
  + `<figcaption class="iso-legend"><span class="wpf-pecas" role="group" aria-label="Peça">${botoes}</span><span class="iso-keys">${chaves}</span>`
  + `<span class="wpf-total" data-total></span><span class="iso-caption">${legenda}</span></figcaption></figure>`;

const CSS = `
.iso{--pla-0:#7a3a0c;--pla-1:#9c4812;--pla-2:#bf5717;--pla-3:#dc6820;--pla-top:#f2873a;--pla-edge:#ffae6b;--pla-line:#f97316;--pla-oco:#4d2407;--lcd-bg:#050505;--lcd-ink:#e6e6e6}
.iso[data-theme="light"]{--pla-0:#c4560f;--pla-1:#d86416;--pla-2:#e87222;--pla-3:#f38234;--pla-top:#ffa35a;--pla-edge:#9a420c;--pla-line:#e2620f;--pla-oco:#9c420b;--lcd-bg:#1f1f22;--lcd-ink:#f2f2ef}
.wpf-pla>.iso-fill{fill:var(--pla-2)}
.wpf-pla>.iso-shade[data-shade="0"]{fill:var(--pla-0)}.wpf-pla>.iso-shade[data-shade="1"]{fill:var(--pla-1)}
.wpf-pla>.iso-shade[data-shade="2"]{fill:var(--pla-2)}.wpf-pla>.iso-shade[data-shade="3"]{fill:var(--pla-3)}
.wpf-pla>.iso-top{fill:var(--pla-top)}
.wpf-pla>.iso-edge{stroke:var(--pla-edge)}
.wpf-pla>.iso-crease{stroke:var(--pla-edge);opacity:.55}
.iso-line.wpf-pla-line{stroke:var(--pla-line)}
.iso-line.wpf-fraco{opacity:.5}
.iso-line.wpf-fio{stroke-width:.9}
.wpf-oco{fill:var(--pla-oco);stroke:none}
.wpf-lcd{fill:var(--lcd-bg);stroke:none}
.wpf-lcd-txt{fill:var(--lcd-ink);font-family:var(--anatomy-mono);font-variant-numeric:tabular-nums}
[data-part="peca"]{transition:none}
.wpf-pecas{display:flex;flex-wrap:wrap;gap:8px}
.wpf-pecas button{font:inherit;font-family:var(--anatomy-mono);font-size:11.5px;letter-spacing:.03em;color:var(--anatomy-text);background:transparent;border:1px solid var(--anatomy-lo);border-radius:0;padding:6px 10px;cursor:pointer}
.wpf-pecas button:hover{border-color:var(--anatomy-mid);color:var(--anatomy-strong)}
.wpf-pecas button[aria-pressed="true"]{border-color:var(--pla-line);color:var(--anatomy-strong)}
.wpf-pecas button:focus-visible{outline:1px solid var(--pla-line);outline-offset:2px}
.iso-key b{font-weight:500;color:var(--anatomy-strong);font-variant-numeric:tabular-nums}
.wpf-total{color:var(--anatomy-strong);font-variant-numeric:tabular-nums}
.wpf-total em{font-style:normal;color:var(--pla-line)}
`;

const live = `
const P = ${JSON.stringify(P)};
const PECAS = ${JSON.stringify(PECAS)};
const STACKS = ${JSON.stringify(STACKS)};
const KR = ${KR}, COIN_T = ${COIN_T}, TRAY_H = ${TRAY_H};
const PX = ${PX}, PY = ${PY}, BED_TOP = ${BED_TOP}, NOZ = ${NOZ}, ZG0 = ${ZG0}, PARK = ${PARK};
const FIO_INICIO = ${JSON.stringify(FIO_INICIO.map((v) => Math.round(v * 10) / 10))};
const FUROS = ${JSON.stringify(FUROS)};
const K = { slabOf, cylinder, solidSvg, lineSvg, ring, onTop, circleRing, knurl, sideArc };
const pecaSvg = ${pecaSvg.toString()};
const pilhaSvg = ${pilhaSvg.toString()};
const plate = document.querySelector(".iso-plate");
const stage = document.querySelector(".iso-stage");
const svg = stage.querySelector("svg");
const $ = (name) => svg.querySelector('[data-part="' + name + '"]');
const mesa = $("mesa"), peca = $("peca"), viga = $("viga"), cabeca = $("cabeca"), fio = $("fio"), furos = $("furos"), pilhas = $("pilhas"), visor = $("visor");
const readout = document.querySelector("[data-readout]");
const total = document.querySelector("[data-total]");
const valores = [...document.querySelectorAll("[data-v]")];
const botoes = [...document.querySelectorAll("[data-peca]")];
const still = matchMedia("(prefers-reduced-motion: reduce)");
const brl = (v) => "R$ " + v.toFixed(2).replace(".", ",");
const horas = (v) => v.toFixed(1).replace(".", ",");
const follow = (now, target, dt, tau, calm) => (calm ? target : now + (target - now) * (1 - Math.exp(-dt / tau)));
let idx = 0, alvo = 0, fase = "imprimindo", p = 0, q = 0, sumir = 1, espera = 0;
let hx = PX, dy = 0, zg = ZG0 + PARK, giro = 0, clock = 0;
let touring = !still.matches, visible = false, frame = 0, last = 0, idleTimer = 0;
let chavePeca = "", chavePilhas = "", textoAnterior = "";
function desenhar() {
  const pc = PECAS[idx];
  mesa.setAttribute("transform", translateAlong(P, [0, dy, 0]));
  viga.setAttribute("transform", translateAlong(P, [0, 0, zg - ZG0]));
  cabeca.setAttribute("transform", translateAlong(P, [hx - PX, 0, 0]));
  const fim = iso([hx, 14.5, zg + 16], P);
  fio.setAttribute("d", "M" + FIO_INICIO[0] + " " + FIO_INICIO[1] + "L" + fim[0].toFixed(1) + " " + fim[1].toFixed(1));
  furos.innerHTML = FUROS[Math.floor(((giro % (Math.PI / 3)) / (Math.PI / 3)) * 24) % 24];
  const cp = idx + ":" + p.toFixed(3);
  if (cp !== chavePeca) { chavePeca = cp; peca.innerHTML = pecaSvg(K, P, pc.forma, pc.alto, p, PX, PY, BED_TOP); }
  peca.setAttribute("opacity", sumir.toFixed(3));
  const cs = idx + ":" + q.toFixed(3);
  if (cs !== chavePilhas) { chavePilhas = cs; pilhas.innerHTML = STACKS.map(([x, y, r], i) => pilhaSvg(K, P, x, y, KR * pc.pilhas[i] * q, r, COIN_T, TRAY_H, i === 5)).join(""); }
  const pronta = fase === "pronta" && q > 0.995;
  visor.textContent = fase === "imprimindo" ? Math.floor(p * 100) + "%" : fase === "pronta" ? "100%" : "--";
  const texto = fase === "imprimindo" ? pc.nome + " · " + horas(p * pc.horas) + " h de " + pc.horas + " h" : pc.nome + " · " + pc.peso_g + " g · " + pc.horas + " h";
  if (texto !== textoAnterior) { textoAnterior = texto; readout.textContent = texto; }
  valores.forEach((el, i) => { const t = brl(pronta ? pc.pilhas[i] : Math.round(pc.pilhas[i] * q * 100) / 100); if (el.textContent !== t) el.textContent = t; });
  const t = pronta
    ? "Só filamento: " + brl(pc.filamento) + " · <em>Custo real: " + brl(pc.real) + "</em> · " + pc.acima_pct + "% acima do filamento"
    : "Custo até agora: " + brl(Math.round(pc.real * q * 100) / 100);
  if (total.innerHTML !== t) total.innerHTML = t;
  botoes.forEach((b, i) => b.setAttribute("aria-pressed", String(i === alvo)));
  stage.setAttribute("aria-label", "Impressão do " + pc.nome + ": " + texto);
}
function tick(now) {
  const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
  last = now;
  const calm = still.matches;
  clock += dt;
  const pc = PECAS[idx];
  if (fase === "imprimindo") {
    if (alvo !== idx) fase = "limpando";
    else { p = calm ? 1 : Math.min(1, p + dt / (2.2 + 0.36 * pc.horas)); if (p >= 1) { fase = "pronta"; espera = 0; } }
  } else if (fase === "pronta") {
    espera += dt;
    if (alvo === idx && touring && espera > 3.4) alvo = (idx + 1) % PECAS.length;
    if (alvo !== idx) fase = "limpando";
  } else {
    sumir = calm ? 0 : Math.max(0, sumir - dt / 0.3);
    if (sumir <= 0 && q < 0.02) { idx = alvo; p = 0; q = 0; sumir = 1; fase = "imprimindo"; chavePilhas = ""; }
  }
  q = follow(q, fase === "limpando" ? 0 : p, dt, 0.18, calm);
  const imprimindo = fase === "imprimindo" && !calm;
  const meia = PECAS[idx].meia;
  hx = follow(hx, imprimindo ? PX + meia[0] * Math.sin(clock * 2 * Math.PI / 0.9) : PX, dt, 0.05, calm);
  dy = follow(dy, imprimindo ? meia[1] * Math.sin(clock * 2 * Math.PI / 2.1 + 0.6) : 0, dt, 0.12, calm);
  const topo = BED_TOP + PECAS[idx].alto * p;
  zg = follow(zg, fase === "imprimindo" ? topo + NOZ : topo + NOZ + PARK, dt, 0.25, calm);
  if (imprimindo) giro += dt * 0.9;
  desenhar();
  const parado = calm && fase === "pronta";
  frame = visible && !parado ? requestAnimationFrame(tick) : 0;
}
const run = () => { if (!frame && visible) { last = 0; frame = requestAnimationFrame(tick); } };
const escolher = (i) => {
  alvo = (i + PECAS.length) % PECAS.length;
  touring = false;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { touring = !still.matches; run(); }, 9000);
  run();
};
botoes.forEach((b, i) => b.addEventListener("click", () => escolher(i)));
plate.addEventListener("keydown", (event) => {
  if (event.target.closest("button") && !event.key.startsWith("Arrow")) return;
  if (event.key === "ArrowRight") escolher(alvo + 1);
  else if (event.key === "ArrowLeft") escolher(alvo - 1);
  else return;
  event.preventDefault();
});
new IntersectionObserver((entries) => { visible = entries[entries.length - 1].isIntersecting; if (visible) run(); }, { rootMargin: "120px 0px" }).observe(stage);
desenhar();
`;

const html = k.pageHtml({ title: "Custo real da peça", theme, body, script: kitScript() + live, width: 720 })
  .replace('<html lang="en">', '<html lang="pt-BR">')
  .replace("</style>", `${CSS}</style>`);
const nome = theme === "light" ? "custo-real-claro.html" : "custo-real.html";
// Sai em public/figuras/: o painel do Radar serve em http://localhost:3100/figuras/<nome>
mkdirSync(join(HERE, "..", "..", "public", "figuras"), { recursive: true });
writeFileSync(join(HERE, "..", "..", "public", "figuras", nome), html);
console.log("gravado", nome, Math.round(html.length / 1024) + " KB", "·", PECAS.map((p) => `${p.nome} ${p.custos.join("+")}=${p.real}`).join(" | "));
