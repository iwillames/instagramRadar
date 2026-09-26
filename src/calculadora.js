// Custo real de uma peça, calculado EM CÓDIGO, com a mesma fórmula da calculadora pública do app
// (src/pages/CalculadoraPublicaPage.tsx, bloco `calc`). A IA nunca faz a conta: ela só escreve o texto
// em volta dos números que este módulo devolve, e `conferir()` barra a mensagem se aparecer valor estranho.
// Regra do Isaac (26/09/2026): "veja as respostas, se tiver divergência nos valores erramos e tiramos essa função".

// Mesmos valores iniciais dos campos da calculadora pública. Quando o lead não informa, usamos estes e
// dizemos na mensagem que é estimativa.
const PADROES = {
  preco_kg: 120,
  purga_pct: 10,
  watts: 150,
  tarifa_kwh: 0.95,
  custo_hora_maquina: 2,
  falha_pct: 5,
  margem_pct: 100,
};

const arred = (v) => Math.round(v * 100) / 100;

// Espelha exatamente o `calc` da página pública. Qualquer mudança lá precisa ser refletida aqui.
function calcular(entradas) {
  const e = { ...PADROES, ...entradas };
  const g = Number(e.peso_g) || 0;
  const horas = Number(e.horas) || 0;
  const filamento = (Number(e.preco_kg) / 1000) * g;
  const purga = filamento * (Number(e.purga_pct) / 100);
  const energia = (Number(e.watts) / 1000) * horas * Number(e.tarifa_kwh);
  const maquina = Number(e.custo_hora_maquina) * horas;
  const subtotal = filamento + purga + energia + maquina;
  const falha = subtotal * (Number(e.falha_pct) / 100);
  const real = subtotal + falha;
  const diff_pct = filamento > 0 ? ((real - filamento) / filamento) * 100 : 0;
  const venda = real * (1 + Number(e.margem_pct) / 100);
  const estimados = Object.keys(PADROES).filter((k) => entradas[k] === undefined || entradas[k] === null || entradas[k] === '');
  return {
    filamento: arred(filamento), purga: arred(purga), energia: arred(energia), maquina: arred(maquina),
    falha: arred(falha), real: arred(real), venda: arred(venda), diff_pct: Math.round(diff_pct),
    entradas: e, estimados,
  };
}

const brl = (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`;

// Só vale calcular quando o lead deu o que ninguém consegue adivinhar: peso e tempo da peça.
function temDadosMinimos(entradas) {
  return Number(entradas && entradas.peso_g) > 0 && Number(entradas && entradas.horas) > 0;
}

// Converte "25,5", "R$ 25,50", "1.250,00", "25.5" e "R$ 123,65." (fim de frase) em número.
// A pontuação no fim precisa cair fora: sem isso a guarda tratava valor certo como divergente.
function numero(texto) {
  if (texto === null || texto === undefined) return null;
  let limpo = String(texto).replace(/[^\d.,]/g, '').replace(/[.,]+$/, '');
  if (!limpo) return null;
  if (limpo.includes(',')) limpo = limpo.replace(/\./g, '').replace(',', '.'); // pt-BR: ponto é milhar
  else if (/^\d{1,3}(\.\d{3})+$/.test(limpo)) limpo = limpo.replace(/\./g, ''); // 1.250 = mil duzentos e cinquenta
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

// Guarda de divergência: todo valor em R$ que aparecer no texto precisa ser um dos que ESTE módulo calculou
// (ou o preço do sistema). Se aparecer qualquer outro, a mensagem não sai.
const PRECO_SISTEMA = 45;
// Quantas peças o agente calcula no Direct por lead. Acima disso, mandamos a calculadora (Isaac, 26/09/2026).
const LIMITE_CALCULOS = 2;
function conferir(texto, r) {
  const permitidos = [r.filamento, r.purga, r.energia, r.maquina, r.falha, r.real, r.venda, PRECO_SISTEMA];
  const divergentes = [];
  for (const m of String(texto).matchAll(/R\$\s?([\d.,]+)/g)) {
    const v = numero(m[1]);
    if (v === null) { divergentes.push(m[0]); continue; }
    if (!permitidos.some((p) => Math.abs(p - v) < 0.015)) divergentes.push(m[0]);
  }
  return { ok: divergentes.length === 0, divergentes };
}

// Bloco que vai no prompt da IA: números prontos, com ordem explícita de não recalcular nada.
function blocoParaIA(r) {
  const est = r.estimados.length
    ? `\nESTIMADOS (o lead não informou, diga que é estimativa): ${r.estimados.map((k) => `${k}=${r.entradas[k]}`).join(', ')}.`
    : '';
  return `CÁLCULO JÁ PRONTO (feito pelo sistema, com a mesma fórmula da nossa calculadora). NÃO refaça nenhuma conta, NÃO invente outro valor, NÃO arredonde: copie os números exatamente como estão aqui.
Peça: ${r.entradas.peso_g} g, ${r.entradas.horas} h de impressão, filamento a ${brl(r.entradas.preco_kg)}/kg.
Só filamento (o que a maioria cobra): ${brl(r.filamento)}
Custo real: ${brl(r.real)} — filamento ${brl(r.filamento)} + purga ${brl(r.purga)} + energia ${brl(r.energia)} + máquina ${brl(r.maquina)} + falhas ${brl(r.falha)}
Diferença: ${r.diff_pct}% a mais que só o filamento
Preço de venda com ${r.entradas.margem_pct}% de margem: ${brl(r.venda)}${est}
OBRIGATÓRIO: a mensagem PRECISA conter o custo real escrito exatamente assim: ${brl(r.real)}. É esse número que mostra o valor do sistema; sem ele a mensagem não serve, mesmo que a peça seja barata.
Use no máximo TRÊS desses números na mensagem (o custo real, a diferença em % e o preço de venda). Não liste a conta inteira.`;
}

module.exports = { PADROES, LIMITE_CALCULOS, calcular, brl, numero, conferir, blocoParaIA, temDadosMinimos, PRECO_SISTEMA };
