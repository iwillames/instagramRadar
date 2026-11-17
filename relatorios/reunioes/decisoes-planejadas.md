# Decisões planejadas nas reuniões dos robôs

Atualizado em 16/11/2026, 09:03. Cada decisão saiu de uma reunião, passou pelo supervisor e espera (ou já teve) o OK do Isaac. O relatório completo de cada reunião, com a conversa inteira, está nesta pasta.

## Esperando o Isaac (10)

### #63 · Oferecer acesso vitalício ou desconto permanente aos primeiros pagantes que trouxerem 3 indicações comprovadas

- **Situação:** esperando o Isaac
- **De onde veio:** debate do modelo de negócio, ideia de SKILLS
- **Hipótese:** Se recompensarmos o primeiro cliente que indicar 3 leads com números e um deles virar pagante, a taxa_assinatura dos 97 sobe em 28 dias porque ele tem motivo real para testar, compartilhar e validar a indicação — não template genérico.
- **Por quê:** Zero assinaturas pagas até agora; os 97 que viram a conta real no Direct têm apenas 1 cadastro em 7 dias; incentivo real (vitalício ou desconto, valor a definir pelo Isaac) inverte o jogo: quem assina PRIMEIRO recebe estímulo para indicar.
- **O que fazer:** Assim que o primeiro lead dos 97 virar pagante, oferecer acesso vitalício ou desconto permanente (valor a definir pelo Isaac) se trazer 3 indicações com números comprovados (peso, horas, filamento) e um deles virar cliente pagando também. App devolve link de indicação único para o cliente. Radar marca o novo cliente de quem indicou. Medir taxa_assinatura dos 97 em 28 dias e quantas indicações o primeiro cliente traz.
- **Quem executa:** Claude Code no app (Lovable, gasta créditos)
- **Meta:** Testes → assinaturas pagas (7 dias, %) de 0 para **5** em 28 dias
- **Reunião:** #13 de 16/11/2026, 09:00 (reuniao-13-2026-11-16.md)
- **Risco:** Se nenhum dos 97 assinar em 28 dias com incentivo, a gente aprende que indicação não resolve — o problema é o próprio convencimento do primeiro cliente, não a recompensa.
- **Supervisor:** Plano aprovado com ressalva. Oferecer vitalício ou desconto (valor a definir pelo Isaac) para primeiro cliente que trouxer 3 indicações é função nova no app (link de indicação único, rastreamento de quem indicou). Executa em Claude Code, automático, sem Isaac manualmente. Hipótese é clara: incentivo inverte o jogo. Indicador (taxa_assinatura) está certo. Prazo (28 dias) é realista. Risco declarado é honesto — aprende algo importante se falhar. APROVADO.

### #54 · Reativar orçamento de exemplo no onboarding do teste grátis

- **Situação:** esperando o Isaac
- **De onde veio:** operação do funil, proposta de ÍRIS
- **Por quê:** pauta 2: em_teste_agora = 1, cadastros_7d = 1, assinaturas_pagas = 0, nenhum dos que entraram ativou a impressora ou fez orçamento
- **O que fazer:** Restaurar a tela que mostra um orçamento pronto (peso, horas, custo real com purga e energia) quando o lead termina o cadastro do teste, antes de pedir impressora.
- **Meta:** Testes → assinaturas pagas (7 dias, %) de 0 para **5** em 14 dias
- **Reunião:** #13 de 16/11/2026, 09:00 (reuniao-13-2026-11-16.md)
- **Risco:** Se o exemplo for muito caro ou confuso, o lead desiste logo; precisa ser uma peça pequena que mostre como o sistema economiza tempo.
- **Supervisor:** Proposta válida. Tarefa clara: restaurar orçamento de exemplo no onboarding. Caminho existe (teste grátis → ativação impressora → orçamento → assinatura). Meta 5% em 14 dias é realista (1 testando agora, 20 vencidos). Não depende de Isaac manualmente.

### #48 · Concentrar abordagens em terça e quarta, dias de maior resposta

- **Situação:** esperando o Isaac
- **De onde veio:** operação do funil, proposta de DENTO
- **Por quê:** Na pauta 1, taxa_resposta é 33,9% e precisa chegar a 40% em 14 dias; na prospeccão, terça (42,6%) e quarta (43,2%) têm 15 pontos acima de domingo (34,1%) e sábado (26,2%)
- **Mudança:** `peso_semana` de 1,0.7,0.7,1,1,0.7,1 para **0.6,1,1,1,1,0.7,0.6** (aplica sozinha ao aprovar)
- **Meta:** Abordados → responderam (7 dias, %) de 33.9 para **40** em 14 dias
- **Reunião:** #12 de 09/11/2026, 09:00 (reuniao-12-2026-11-09.md)
- **Risco:** Reduzir domingo e sábado pode perder leads que só estão ativos nesses dias, mesmo com taxa menor
- **Supervisor:** Proposta bem fundamentada com números da pauta. Concentrar peso_semana em terça e quarta (42,6% e 43,2% vs 34,1% domingo) é configuração permitida dentro dos limites. Meta taxa_resposta 33,9% → 40% em 14 dias é realista se aproveitar dias de pico. Risco válido mas aceitável: lotes menores em dias baixos continuam saindo.

### #41 · Resgatar leads que descrevem método próprio com a conta de uma peça no Direct antes do link de teste

- **Situação:** esperando o Isaac
- **De onde veio:** operação do funil, proposta de SKILLS
- **Por quê:** pauta 4: taxa_cadastro em 2,6% contra meta de 10%, porque a réplica manda link direto para quem já tem sistema
- **O que fazer:** Quando a IA identifica na resposta que o lead já tem método, planilha ou margem própria, responder pedindo os números de UMA peça (peso, horas e tarifa) e fazer a conta aqui antes de mandar o link do /cadastro
- **Meta:** Receberam o link ou clicaram no site → cadastros (7 dias, %) de 2.6 para **6.5** em 14 dias
- **Reunião:** #11 de 02/11/2026, 09:00 (reuniao-11-2026-11-02.md)
- **Risco:** A IA pode não identificar corretamente quem já tem método e mandar link do mesmo jeito, mantendo a taxa em 2,6%
- **Supervisor:** Proposta bem focada em taxa_cadastro (2,6%, meta 10%, pauta 4). O caminho existe: quem já tem método recebe conta no Direct em vez de link direto, aumentando confiança antes do cadastro. Meta de 6,5% em 14 dias é conservadora e realista. Tipo tarefa está claro: IA identifica método → pede números de uma peça → faz conta aqui → manda link. Não depende de Isaac manualmente.

### #40 · Validar a landing page /cadastro e alinhá-la com a promessa do Direct

- **Situação:** esperando o Isaac
- **De onde veio:** operação do funil, proposta de GIL
- **Por quê:** pauta 4 (Receberam o link / cliques no site → cadastros: 2,6%, meta 10%)
- **O que fazer:** Revisar a página /cadastro que o lead vê ao clicar do Direct: contar campos do formulário, confirmar que a frase '14 dias grátis, acesso completo, sem cartão' aparece antes dele preencher, e testar o fluxo como lead frio do Direct para validar conversão.
- **Meta:** Receberam o link ou clicaram no site → cadastros (7 dias, %) de 2.6 para **6** em 14 dias
- **Reunião:** #11 de 02/11/2026, 09:00 (reuniao-11-2026-11-02.md)
- **Risco:** Se a página tiver muitos campos ou a promessa não bater, o lead sai sem cadastrar; a taxa pode piorar antes de melhorar se o teste levar tempo.
- **Supervisor:** Proposta bem definida, cita o número correto da pauta (gargalo em taxa_cadastro 2,6%), não depende de trabalho manual repetido do Isaac, e o caminho é claro: validar landing page melhora conversão. Meta de 6% em 14 dias é realista (próximo da meta de 10%). Tipo tarefa está bem descrito para um programador executar.

### #39 · Automatizar a réplica que pede os números da peça em vez de enviar link direto

- **Situação:** esperando o Isaac
- **De onde veio:** operação do funil, proposta de RUI
- **Por quê:** pauta 3: das 82 que responderam, só 15,9% receberam o próximo passo, e 42 réplicas estão presas aguardando o Isaac; a conta no Direct (já implementada) destranca essas mensagens sem depender de revisão, soltando o próximo passo para quem tem números
- **O que fazer:** Remover a guarda do supervisor nas réplicas que pedem os números de uma peça (peso, horas, tarifa) e deixá-las saírem automáticas quando o lead disser que já tem método ou planilha, disparando o cálculo no template existente
- **Meta:** Responderam → receberam o próximo passo (7 dias, %) de 15.9 para **28** em 14 dias
- **Reunião:** #11 de 02/11/2026, 09:00 (reuniao-11-2026-11-02.md)
- **Risco:** A réplica sai para pessoas que não têm realmente os dados ou que desistiram, aumentando ruído no Direct
- **Supervisor:** Proposta bem focada no gargalo real: 42 réplicas esperando Isaac travam a taxa_proximo_passo (15,9%). O caminho existe no Radar (réplica automática → próximo passo). Automatizar a réplica de números da peça resolve sem depender de Isaac. Meta de 28% em 14 dias é realista saindo dessas 42 mensagens travadas. Tipo tarefa está claro.

### #31 · Mostrar o custo real do primeiro orçamento do teste na tela de fim do período grátis

- **Situação:** esperando o Isaac
- **De onde veio:** operação do funil, proposta de ÍRIS
- **Por quê:** pauta 5: taxa_assinatura está 0% com 5 testes, e nenhum dos 6 em teste agora fez orçamento; sem ver o número dele, não assina
- **O que fazer:** Alterar a tela final do teste de 14 dias para exibir o custo real (material + energia + hora + refugo) do primeiro orçamento do usuário, com a margem dele, em vez de um exemplo genérico.
- **Meta:** Testes → assinaturas pagas (7 dias, %) de 0 para **20** em 14 dias
- **Reunião:** #10 de 26/10/2026, 09:00 (reuniao-10-2026-10-26.md)
- **Risco:** Se o lead não fez nenhum orçamento no teste, a tela precisa de fallback claro (botão para fazer um orçamento rápido ou mensagem de próximo passo).
- **Supervisor:** Proposta válida: taxa_assinatura está 0% (base 5, gargalo real), nenhum dos 6 testes em andamento fez orçamento, alvo 20% em 14 dias é realista (tarefa em andamento já desde dia 6), e o caminho existe (mostrar custo real → decisão de assinar). Risco identificado (fallback se sem orçamento).

### #16 · Pedir números de uma peça antes de enviar o link do teste em réplicas com sinais de interesse

- **Situação:** esperando o Isaac
- **De onde veio:** operação do funil, proposta de SKILLS
- **Por quê:** Pauta 4: taxa de cadastro está em 4,2% e a meta é 10%
- **O que fazer:** Modificar a réplica automática para perguntar o peso em gramas, horas de impressão e preço cobrado de uma peça que o lead já vende, fazer a conta no Direct com os números dele, e depois enviar o link do /cadastro com a frase dos 14 dias grátis
- **Meta:** Receberam o link ou clicaram no site → cadastros (7 dias, %) de 4.2 para **8.4** em 14 dias
- **Reunião:** #6 de 19/10/2026, 09:00 (reuniao-6-2026-10-19.md)
- **Risco:** Lead pode achar que é formulário chato e não responder, mas ele já respondeu uma vez — a taxa de resposta está em 50,3%
- **Supervisor:** Tarefa bem pensada: já existe a lógica de pedir números de UMA peça e fazer a conta no Direct (pauta diz 'JÁ EXISTE'). Proposta só reordena: perguntar antes, calcular, depois link. Isso aumenta qualificação antes do teste, subindo taxa_cadastro de leads que já responderam. Meta 8,4% em 14 dias é realista (dobra de 4,2%). Caminho claro: réplica → dados da peça → conta → link → próximo passo → cadastro. Risco baixo porque lead já respondeu uma vez (taxa_resposta 50,3%).

### #15 · Remover aprovação manual de réplicas que respondem com sinais de interesse

- **Situação:** esperando o Isaac
- **De onde veio:** operação do funil, proposta de DADO
- **Por quê:** Pauta 2 mostra 11 réplicas esperando Isaac e 7 seguradas pelo supervisor, travando pauta 3 (11% quando a meta é 40%); pauta 8 mostra custo de 0,12 por réplica, logo a fila desperdiça capacidade IA já paga
- **O que fazer:** Codificar na réplica automática um filtro que detecta sinais de interesse (pedido de números de peça, pergunta sobre custo, 'quer testar') e envia a réplica com o próximo passo sem esperar aprovação do Isaac, registrando a decisão para auditoria
- **Meta:** Responderam → receberam o próximo passo (7 dias, %) de 11 para **25** em 14 dias
- **Reunião:** #6 de 19/10/2026, 09:00 (reuniao-6-2026-10-19.md)
- **Risco:** Réplica de baixa qualidade sair sem revisão e afastar o lead, ou a IA enviar para quem não pediu conta
- **Supervisor:** Tarefa bem definida que destranca o gargalo: 11 réplicas + 7 seguradas pelo supervisor = 18 conversas paradas esperando Isaac. Filtro automático que detecta sinais claros (pergunta de custo, pedido de números, 'quer testar') e envia réplica com próximo passo sem aprovação é executável e segue caminho réplica → próximo passo. Meta 25% em 14 dias (vs 11% agora) é conservadora. Auditoria mitiga risco de baixa qualidade.

### #6 · Registrar ativação (impressora e orçamento) nos testes para medir conversão real

- **Situação:** esperando o Isaac
- **De onde veio:** operação do funil, proposta de ÍRIS
- **Por quê:** pauta 5: 12 testes vencidos sem assinar e falta visibilidade sobre quantos ativaram o sistema
- **O que fazer:** Programar endpoint que retorna para o painel da Íris quantos testes de cada semana tiveram pelo menos uma impressora cadastrada e quantos fizeram pelo menos um orçamento, durante os 14 dias.
- **Meta:** Testes → assinaturas pagas (7 dias, %) de 0 para **5** em 14 dias
- **Reunião:** #5 de 17/10/2026, 14:40 (reuniao-5-2026-10-17.md)
- **Risco:** Se a gente descobrir que ninguém ativa, o teste grátis sozinho não vira assinatura e a gente precisa de onboarding — o que o Isaac não tem tempo para fazer.
- **Supervisor:** Proposta de Íris: tarefa técnica bem delimitada — criar endpoint que rastreie impressora cadastrada e orçamento feito durante teste de 14 dias. Mede ativação real para decisão sobre onboarding. Não depende de Isaac, não muda código do funil. Dado que faltava no Radar agora fica visível. Indicador taxa_assinatura com alvo 5% em 14d é conservador (atual 0%). Aprovo.

## Aprovadas, em andamento (0)

Nenhuma.

## Feitas (1)

- **#28 Mostrar orçamento de exemplo durante o cadastro do teste** · modelo de negócio · reunião #9 · feita em 20/10/2026, 07:19

## Recusadas pelo Isaac (0)

Nenhuma.

