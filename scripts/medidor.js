'use strict';
// Medidor de custo de IA por robô e por pacote (31/10/2026).
// Lê o servidor que está no ar (GET /api/ia/uso e /api/funil): não abre o banco, não grava nada e não exige reinício.
// Uso: node scripts/medidor.js [dias]     padrão 30; porta em PORTA (padrão 3100)

const BASE = `http://localhost:${process.env.PORTA || 3100}`;
const dias = Math.max(1, Number(process.argv[2]) || 30);

// Quem gasta o quê. `origem` é o nome da função que chamou a IA (ia.origemDaChamada).
// Função nova cai em "SEM DONO" de propósito, para aparecer aqui e ganhar uma linha.
const DONOS = {
  mensagemAbordagem: ['DENTO', 'prospeccao'],
  classificarLead: ['DENTO', 'prospeccao'],
  responderConversa: ['RUI', 'atendimento'],
  extrairDadosPeca: ['RUI', 'atendimento'],
  mensagemTrial: ['ÍRIS', 'atendimento'],
  responderComentariosProprios: ['ZÉ', 'atendimento'],
  gerarComentario: ['LIA/BETO', 'engajamento'],
  redigirRoteiro: ['TEO', 'conteudo'],
  supervisionarRoteiro: ['TEO', 'conteudo'],
  supervisionarQuadro: ['TEO', 'conteudo'],
  supervisionarLamina: ['TEO', 'conteudo'],
  conversar: ['TELÉ', 'suporte'],
  jev: ['JEV', 'sombra'],
};
// O supervisor é uma função só para abordagem, réplica e teste, e ia_uso não guarda de qual fluxo veio:
// o gasto dele é rateado pelo número de chamadas de quem escreve. É estimativa até ia_uso ter a coluna `fluxo`.
const ESCRITORES_SUPERVISIONADOS = ['mensagemAbordagem', 'responderConversa', 'mensagemTrial'];

function dono(origem) {
  if (DONOS[origem]) return DONOS[origem];
  if (/^reuniao/.test(origem)) return ['REI', 'reuniao'];
  return ['SEM DONO', 'sem_dono'];
}
const usd = (n, casas = 2) => `US$ ${Number(n).toFixed(casas).replace('.', ',')}`;
const buscar = async (caminho) => {
  const r = await fetch(BASE + caminho);
  if (!r.ok) throw new Error(`${caminho}: HTTP ${r.status}`);
  return r.json();
};
function somar(mapa, chave, l, fator = 1) {
  const a = mapa.get(chave) || { chamadas: 0, entrada: 0, saida: 0, custo: 0 };
  a.chamadas += l.chamadas * fator; a.entrada += l.entrada * fator; a.saida += l.saida * fator; a.custo += (l.custo || 0) * fator;
  mapa.set(chave, a);
}
function tabela(titulo, mapa, total) {
  console.log(`\n${titulo}`);
  const linhas = [...mapa.entries()].sort((a, b) => b[1].custo - a[1].custo);
  for (const [nome, a] of linhas) {
    const pct = total ? (a.custo / total * 100).toFixed(1).replace('.', ',') : '0';
    console.log(`  ${nome.padEnd(13)} ${usd(a.custo).padStart(10)}  ${pct.padStart(5)}%  ${String(Math.round(a.chamadas)).padStart(5)} chamadas  ${(a.entrada / 1e6).toFixed(2).padStart(6)} M entrada  ${(a.saida / 1e6).toFixed(2).padStart(5)} M saída`);
  }
}

(async () => {
  const [uso, semana, funil] = await Promise.all([
    buscar(`/api/ia/uso?dias=${dias}`), buscar('/api/ia/uso?dias=7'), buscar(`/api/funil?dias=${dias}`),
  ]);
  const chamadasDe = (o) => uso.linhas.filter((l) => l.origem === o).reduce((t, l) => t + l.chamadas, 0);
  const custoDe = (o) => uso.linhas.filter((l) => l.origem === o).reduce((t, l) => t + (l.custo || 0), 0);
  const baseRateio = ESCRITORES_SUPERVISIONADOS.reduce((t, o) => t + chamadasDe(o), 0) || 1;

  const porRobo = new Map();
  const porPacote = new Map();
  for (const l of uso.linhas) {
    if (l.origem === 'supervisionar') {
      for (const e of ESCRITORES_SUPERVISIONADOS) {
        const fator = chamadasDe(e) / baseRateio;
        const [robo, pacote] = dono(e);
        somar(porRobo, robo, l, fator);
        somar(porPacote, pacote, l, fator);
      }
    } else {
      const [robo, pacote] = dono(l.origem);
      somar(porRobo, robo, l);
      somar(porPacote, pacote, l);
    }
  }

  const total = uso.total.custo;
  console.log(`Janela: ${dias} dias (desde ${String(uso.desde).slice(0, 10)}; ia_uso só existe desde 03/10/2026)`);
  console.log(`Total: ${usd(total)} em ${uso.total.chamadas} chamadas. Custo estimado pela tabela de ia.js, não é a fatura.`);
  tabela('Por pacote', porPacote, total);
  tabela('Por robô (supervisor rateado)', porRobo, total);

  const etapas = funil.funil.etapas;
  const abordados = (etapas.find((e) => e.nome === 'Abordados') || {}).n || 0;
  const supAbordagem = custoDe('supervisionar') * chamadasDe('mensagemAbordagem') / baseRateio;
  const supReplica = custoDe('supervisionar') * chamadasDe('responderConversa') / baseRateio;
  const replicas = chamadasDe('responderConversa');
  console.log('\nCusto por unidade');
  if (abordados) console.log(`  abordagem enviada   ${usd((custoDe('mensagemAbordagem') + custoDe('classificarLead') + supAbordagem) / abordados, 4)}  (${abordados} enviadas)`);
  if (replicas) console.log(`  réplica escrita     ${usd((custoDe('responderConversa') + supReplica) / replicas, 4)}  (${replicas} escritas, com supervisão)`);
  if (chamadasDe('redigirRoteiro')) console.log(`  roteiro de vídeo    ${usd((custoDe('redigirRoteiro') + custoDe('supervisionarRoteiro')) / chamadasDe('redigirRoteiro'), 4)}`);
  console.log(`  funil: ${etapas.map((e) => `${e.nome} ${e.n}`).join(' → ')}`);

  const ritmoDia = semana.total.custo / 7;
  console.log(`\nRitmo dos últimos 7 dias: ${usd(ritmoDia)}/dia, ${usd(ritmoDia * 30)} em 30 dias.`);

  // Conferência: a soma por pacote tem de bater com o total da API; se não bater, o rateio está errado.
  const soma = [...porPacote.values()].reduce((t, a) => t + a.custo, 0);
  const diferenca = Math.abs(soma - total);
  console.log(`Conferência: soma por pacote ${usd(soma, 4)} × total da API ${usd(total, 4)} ${diferenca < 0.0001 ? '(bate)' : '(NÃO BATE)'}.`);
  const semDono = uso.linhas.filter((l) => dono(l.origem)[0] === 'SEM DONO' && l.origem !== 'supervisionar').map((l) => l.origem);
  if (semDono.length) console.log(`Funções sem dono no medidor: ${semDono.join(', ')}`);
  if (diferenca >= 0.0001) process.exitCode = 1;
})().catch((e) => { console.error(`Medidor falhou: ${e.message}`); process.exitCode = 1; });
