# Decisões planejadas nas reuniões dos robôs

Atualizado em 19/10/2026, 10:48. Cada decisão saiu de uma reunião, passou pelo supervisor e espera (ou já teve) o OK do Isaac. O relatório completo de cada reunião, com a conversa inteira, está nesta pasta.

## Esperando o Isaac (4)

### #28 · Mostrar orçamento de exemplo durante o cadastro do teste

- **Situação:** esperando o Isaac
- **De onde veio:** debate do modelo de negócio, ideia de SKILLS
- **Hipótese:** Se a gente exibe um custo real completo (material + energia + hora-máquina) no formulário de cadastro, antes do lead entrar em um app vazio, ele vê que a ferramenta funciona e ativa impressora + filamento para comparar — porque os 24 que já precificam vão querer validar o número deles.
- **Por quê:** 24 leads responderam que já usam planilha ou calculadora; dos 12 testes vencidos, nenhum virou assinante e ninguém contou que faltou — indicador que o primeiro acesso vazio é rejeição ao produto.
- **O que fazer:** Adicionar um bloco de exemplo (peça fictícia com foto, custo real, preço saindo da margem) na tela de confirmação do cadastro do teste, mostrando exatamente o que o app faz — antes de abrir o app vazio.
- **Quem executa:** Claude Code no app (Lovable, gasta créditos)
- **Meta:** Testes → assinaturas pagas (7 dias, %) de 0 para **5** em 14 dias
- **Reunião:** #9 de 19/10/2026, 10:46 (reuniao-9-2026-10-19.md)
- **Risco:** Exemplo fictício pode confundir o lead ou parecer brinquedo se não for uma peça real de makers; precisa ser credível.
- **Supervisor:** Plano bem formulado: muda o app (tela de cadastro, funcionalidade nova do exemplo), mede taxa_assinatura em 14 dias, executa por Claude Code. Risco real (exemplo fictício confundir) é testável. Não depende de números novos nem de trabalho manual. Execução e indicador combinam.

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

## Feitas (0)

Nenhuma.


## Recusadas pelo Isaac (0)

Nenhuma.

