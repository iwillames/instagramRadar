'use strict';
// ============================================================
// Coleta avulsa - para o Agendador de Tarefas do Windows ou uso manual
//   node scripts/coletar.js              -> coleta completa
//   node scripts/coletar.js hashtags     -> só hashtags (conta | hashtags | interacoes | leads | ia)
//   node scripts/coletar.js demo         -> carrega dados de demonstração
//   node scripts/coletar.js relatorio    -> imprime o relatório (markdown) dos últimos 7 dias
// ============================================================
const { inicializar } = require('../src/db');
inicializar();

const tipo = (process.argv[2] || 'completa').toLowerCase();

(async () => {
  if (tipo === 'demo') {
    const demo = require('../src/demo');
    console.log('Dados de demonstração carregados:', demo.semear());
    return;
  }
  if (tipo === 'relatorio') {
    const relatorio = require('../src/relatorio');
    console.log(relatorio.paraMarkdown(relatorio.gerar(Number(process.argv[3]) || 7)));
    return;
  }
  const coleta = require('../src/coleta');
  const inicio = Date.now();
  const r = await coleta.executar(tipo);
  console.log(`Coleta ${tipo} #${r.id}: ${r.status} em ${Math.round((Date.now() - inicio) / 1000)}s`);
  console.log(JSON.stringify(r.resumo, null, 2));
  if (r.erro) { console.error('ERRO:', r.erro); process.exitCode = 1; }
})().catch((e) => { console.error('Falha:', e.message); process.exitCode = 1; });
