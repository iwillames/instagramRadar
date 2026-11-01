# Radar como produto: odontologia primeiro, outros segmentos depois

31/10/2026. Documento interno: traz custo e margem, não vai para o cliente. Consumo e funil foram medidos hoje no servidor de produção. Preço de mercado vem de páginas de fornecedores e blogs. O que é premissa minha está marcado como premissa. Os pontos jurídicos são leitura minha e precisam de advogado.

## 1. Decisões

1. **O consultório não leva "este mesmo Radar".** O coração de hoje é DM a frio por Chrome automatizado, e isso não serve para paciente (seção 3). O consultório leva conteúdo, atendimento de quem chama e relatório.
2. **O produto é um núcleo, um pacote por segmento e uma instalação por cliente.** Sem multi-inquilino por enquanto: 30 tabelas sem coluna de cliente, e a regra de duplicidade zero não comporta uma reescrita agora.
3. **Preço de tabela:** Presença R$ 1.490/mês + R$ 2.500 de implantação. Crescimento R$ 2.490/mês + R$ 3.500. **Piloto do consultório:** R$ 990/mês por 3 meses + R$ 1.500.
4. **O cliente paga por conversa e por peça, nunca por token.** Token é custo interno: 4% a 6% do preço.
5. **O custo que limita o negócio é a sua hora.** A 3 h por cliente/mês, 5 clientes tomam 15 h/mês. Passar disso exige alguém na operação.
6. **Sem promessa de resultado.** Nosso próprio funil de 30 dias terminou em 0 clientes (748 abordados → 242 responderam → 42 receberam o link → 1 em teste → 0). O app tem 21 cadastros e 0 assinaturas pagas. Não existe caso de venda para mostrar, e o piloto serve para criar um.
7. **O piloto começa sem o Direct.** A API oficial de mensagens está sem permissão no nosso app (seção 4). Primeiro entram conteúdo e comentários; o Direct entra quando a Meta liberar.

## 2. O que o Radar consome hoje (medido)

Comando: `node scripts/medidor.js 30`. O total bate com a API (US$ 31,2779). `ia_uso` existe desde 03/10, então a janela real é de 29 dias. É custo estimado pela tabela de `ia.js`, não a fatura.

| Pacote | Robôs | US$ | % | Chamadas |
|---|---|---:|---:|---:|
| Prospecção a frio | DENTO | 18,72 | 59,9 | 3.098 |
| Atendimento | RUI, ÍRIS, ZÉ | 9,44 | 30,2 | 1.692 |
| Reunião dos robôs | REI e participantes | 1,29 | 4,1 | 143 |
| Engajamento | LIA, BETO | 1,19 | 3,8 | 618 |
| Conteúdo | TEO | 0,61 | 1,9 | 79 |
| Jev e suporte | JEV, TELÉ | 0,04 | 0,0 | 272 |
| **Total** | | **31,28** | | **5.902** |

O gasto do supervisor foi rateado entre abordagem, réplica e teste pelo número de chamadas, porque `ia_uso` não guarda o fluxo de origem.

| Unidade | Custo |
|---|---:|
| Abordagem enviada (redator, classificação, supervisor) | US$ 0,0250 |
| Réplica escrita (redator + supervisor) | US$ 0,0150 |
| Roteiro de vídeo (redator + supervisor) | US$ 0,0180 |
| Reel da Lara (Wan 2.7 + quadro) | 13,5 créditos Higgsfield |

- **Ritmo:** US$ 1,46/dia nos últimos 7 dias, ou US$ 43,74 em 30 dias.
- **Vídeo custa mais que texto.** A Higgsfield gasta em média 39 créditos/dia (`/api/orcamento`), cerca de 1.170/mês. A US$ 0,05–0,06 por crédito dá US$ 58–70/mês, acima da conta do Claude. O valor por crédito vem de fontes que divergem; a fatura real é a sua.
- **O custo variável do Radar atual fica perto de US$ 105–115/mês** (R$ 590–650). Sem contar o PC, a energia e as suas horas.

### Riscos encontrados na medição

- **Limite da API.** O registro no `CLAUDE.md` é de US$ 30/mês, e o ritmo atual o atingiria por volta de **21/11**. O estimado de outubro já está em US$ 31,28 e a API segue respondendo, então ou o limite subiu ou a fatura difere da estimativa. Não consigo ver isso daqui. Com a IA fora, abordagem em template nasce APROVADA no modo autônomo e não há alerta no Telegram (regra 13c), e o agente está em **autônomo** agora.
- **Nenhum `cache_control` no código.** Os 7,18 milhões de tokens de entrada do Sonnet saíram a preço cheio.
- **Modelo sem preço custa zero em silêncio** (`ia.js:47`, `|| [0, 0, 0, 0]`). Trocar para o Haiku 5.5 hoje zeraria o medidor sem nenhum aviso.
- **Preço de cache do Sonnet 5.5 errado** em `PRECOS`: está 0,20, e o oficial é US$ 0,10/MTok. Hoje não afeta nada, porque cache não é usado.

## 3. Por que o consultório fica sem DM a frio

Três barreiras independentes:

| Barreira | O que encontrei | Efeito |
|---|---|---|
| **CFO** | O art. 44, VII do Código de Ética proíbe "aliciar pacientes". Uma fonte separa divulgar (permitido) de captar (vedado: urgência, vantagem condicionada, pressão) e trata como captação indireta a intermediação paga por terceiro não dentista. O art. 44, I veda publicidade com preço, gratuidade e forma de pagamento. | DM fria com oferta é risco ético **para o dentista**. Cobrar por paciente trazido também é risco. |
| **LGPD** | Dado de saúde é sensível (art. 5º, II), e a clínica é controladora, o fornecedor é operador (art. 39). | Mirar pessoas por indício de problema dentário é tratar dado sensível sem base clara. Isto é leitura minha. |
| **Meta** | A Messaging API descreve conversa iniciada pelo cliente; a empresa só age primeiro em resposta privada a comentário ou post. Os Termos do Instagram vedam coletar informação de forma automatizada sem permissão. | A nossa DM fria continua sendo automação de interface. O risco de restrição foi aceito por você na sua conta, mas não dá para transferir sem mais nem menos para a conta de um cliente. |

Se o dentista exigir prospecção ativa, a resposta é **não por DM**. As alternativas são anúncio de clique para o Direct, que abre janela de até 7 dias, e parcerias locais.

**Limite da minha checagem:** baixei o PDF oficial do CFO, mas não consegui extrair o texto. Os incisos vêm de fontes secundárias, e elas divergem sobre "antes e depois". A Resolução CFO-271/2025 mudou só brinde, sorteio e cartão de desconto. Por isso o padrão aqui é não publicar antes e depois. Confirme com advogado ou com o CRO antes de assinar.

## 4. Arquitetura do produto

**Núcleo + pacote + instalação.** Uma instalação por cliente: banco, chaves e workspace da Anthropic próprios.

- **A favor:** isolamento para LGPD, erro de um cliente não atinge outro, custo separado por cliente sem esforço, e `servidor.lock` e a regra de uma máquina continuam valendo.
- **Contra:** mais operação por cliente. Reavaliar multi-inquilino perto de 10 clientes.

**O que prende o sistema a nós hoje (medido):**

- 30 tabelas sem coluna de cliente.
- 241 linhas com marca, site ou "Isaac" em `src/`.
- 25 prompts `system:` em 6 arquivos, escritos para impressão 3D.
- Catálogos fixos no código: `CATALOGO_REELS`, `EPISODIOS`, `GANCHOS`, `CATALOGO`, `SISTEMA`, `TEMAS_MODELO`.
- Serviço só para Windows (`servico/*.ps1`).
- Webhook que trata só `comments` e `mentions`, sem mensagens (`server.js:1279-1286`).
- `agente.enviarUm` envia só pelo navegador (`agente.js:1009`).

**O pacote de segmento** (`segmentos/<id>/`) concentra tudo isso: identidade e voz, fatos que podem ser ditos, lista do que nunca dizer, critérios do supervisor, palavras de escalada, regras em código (`conferir`), catálogo de conteúdo, etapas do funil do GIL, módulos ligados. O ICP já vive em `config`, o que ajuda.

**O que serve para quem:**

| Módulo | Robôs | Saúde (odonto) | Serviço local | B2B | Situação |
|---|---|---|---|---|---|
| Publicação e agenda | PIPO | sim | sim | sim | Pronto |
| Carrossel | TEO | sim | sim | sim | Tirar o catálogo do código; a função de desenho é da nossa marca |
| Vídeo com avatar | TEO, ECO | sim, com regra | sim | sim | Avatar e episódios novos |
| Clipe real pelo Telegram | TELÉ | sim | sim | sim | Pronto |
| Resposta a comentários | ZÉ | sim | sim | sim | Existe e usa API oficial; só 1 chamada em 29 dias, testar |
| Atendimento no Direct | RUI, DUDA | sim | sim | sim | **A construir pela API oficial; hoje sem permissão** |
| Escalada para pessoa | `acionarIsaac` | sim | sim | sim | Trocar o destino |
| Funil e relatório | GIL, REI | sim | sim | sim | Trocar as etapas |
| Reunião dos robôs | REI e outros | Crescimento | Crescimento | Crescimento | Pauta presa ao nosso funil |
| Prospecção a frio | DENTO, DUDA, NINA, LIA, BETO, LUNA, FOX | **não** | não | só com risco assinado | Não entra na tabela de preços |
| Teste grátis e app | ÍRIS, MEL, DADO | não | não | não | Só WilPrintFlow |
| Jev, TikTok | JEV, TOK, BIA | não | opcional | opcional | Fora do 1º pacote |

**Consequência boa:** sem prospecção não há Chrome, e o Radar roda num VPS Linux barato, sem Windows e sem PC ligado.

**Acesso à Meta, o maior risco de prazo.** A documentação diz:

- Standard Access basta para contas que você possui ou administra.
- Advanced Access (App Review + Business Verification) é exigido para contas de terceiros, e a exceção de app privado não cobre mensagens.
- "Apps with Standard Access can only interact with people who have a role on the app".
- É obrigatório ter caminho de escalada para uma pessoa.

**Hoje a API oficial de mensagens não funciona no nosso app.** `GET /api/conversas` responde `disponivel: false`, que o código marca quando falta permissão. As 911 conversas do banco têm id `web:`: todas vieram do Chrome, nenhuma da API. O atendimento pela API oficial nunca rodou em produção, e `ig.enviarMensagem` não tem prova de funcionamento com pessoa real.

Por isso o piloto **começa com conteúdo e comentários**, e o Direct entra quando a Meta liberar a permissão de mensagens. O prazo da revisão não depende de nós, e não tenho estimativa confiável. Se travar, a alternativa é usar uma ferramenta parceira da Meta na camada do Direct, como a ManyChat (preço e encaixe não avaliados). Essa sequência precisa estar escrita no contrato.

## 5. Regras do pacote odonto

Valem em código e no supervisor, como já fazemos com `valoresNovos`.

**Atendimento**

1. Só responde quem escreveu ou comentou. Nunca abre conversa.
2. Avisa no início que é atendimento automático. A Meta recomenda isso mesmo onde a lei não exige.
3. Nunca dá diagnóstico, indicação de tratamento, leitura de sintoma ou remédio. A política da Anthropic exige revisão de pessoa qualificada e aviso de IA nesses casos, e também em priorização de triagem. Mensagem com sintoma vai direto para uma pessoa, sem o robô classificar gravidade.
4. Não informa preço, desconto nem parcelamento. "Depende de avaliação" e passa para a recepção. Decisão conservadora: o art. 44, I fala de publicidade, e resposta privada é zona cinzenta.
5. Não pede dado de saúde no Direct. Coleta nome e melhor horário e encaminha para o agendamento.

**Conteúdo**

6. Toda peça traz nome e CRO do responsável, com UF (art. 43, segundo fonte secundária; o CNPJ não substitui).
7. Barrado em código: R$, %, "grátis", "parcela", "garantido", "sem dor", "o melhor", urgência, antes e depois.
8. O avatar não se apresenta como dentista nem como paciente, e especialidade só aparece se registrada.
9. O responsável técnico aprova cada peça pelo Telegram (a prévia já existe). Nada sai sem o OK dele, e o contrato diz isso.

**Dados:** contrato de operador (art. 39), prazo de retenção das conversas, e a transferência internacional declarada, porque o texto vai para a API do Claude.

**Prova antes de ligar:** banco de 50 mensagens simuladas (dor, urgência, preço, convênio, criança, reclamação, foto de dente, pedido de receita), rodado pelo `simular_replica`. Só liga com 50 de 50.

## 6. Preço

**Âncoras de mercado** (fornecedores e blogs com interesse comercial, usar como ordem de grandeza):

| Alternativa | Preço/mês | O que faz |
|---|---:|---|
| Secretária de IA (Odontiza, Secretária Odonto, Secretaria IA, Cloudia) | R$ 279–997 | WhatsApp e agenda, sem conteúdo |
| Agência odontológica | R$ 1.500–7.000; pacote típico R$ 3.500–5.000 | 12–20 posts, 2–4 Reels, Stories, Google. Não atende o Direct |
| Recepcionista CLT | R$ 1.400–2.200 + encargos | Atende, não produz |

Ficamos entre as duas primeiras: mais caro que o robô de agenda, porque produz conteúdo; bem mais barato que a agência, porque não tem equipe. **Não competir em WhatsApp e agenda agora**, onde eles já estão. O nosso atendimento leva a pessoa até o link de agendamento da clínica.

| | **Presença** | **Crescimento** |
|---|---:|---:|
| **Mensalidade** | **R$ 1.490** | **R$ 2.490** |
| **Implantação** | **R$ 2.500** | **R$ 3.500** |
| Conversas incluídas no mês | 200 | 500 |
| Peças no mês | 8 carrosséis + 4 Reels | 12 carrosséis + 12 Reels |
| Comentários respondidos | sim | sim |
| Relatório mensal | sim | sim + reunião dos robôs mensal |
| Conversa excedente | R$ 1,00 | R$ 1,00 |
| Reel extra | R$ 49 | R$ 49 |

Conversa é uma pessoa atendida em 24 h, com qualquer número de mensagens.

**Implantação cobre:** conexão com a Meta, identidade, fatos da clínica, avatar (só no Crescimento), teste das 50 mensagens, 30 dias de calendário e contrato. Estimo 12–14 h nos primeiros clientes (R$ 1.800–2.100) e meta de 8 h quando virar rotina.

**Mensalidade cobre:** servidor, consumo de IA e vídeo, monitoramento, backup, renovação de token, ajuste quando Meta ou Instagram mudarem e correção de falhas. **Não cobre:** recurso novo, WhatsApp, gestão de anúncios, foto ou vídeo presencial, parecer jurídico nem reunião individual. Suporte por mensagem em horário comercial, sem reuniões, porque sua agenda não comporta.

**Piloto do consultório:** R$ 1.500 + R$ 990/mês, Presença completo. Enquanto o Direct não estiver ligado, cobre conteúdo e comentários. Os 3 meses de preço de piloto contam a partir do Direct ligado; depois passa para R$ 1.490, salvo aviso. Em troca: autorização para usar o caso e acesso aos números. Mínimo de 3 meses; depois, 30 dias de aviso.

**Regras de preço:**

- Sem cobrança por paciente ou agendamento, pelo risco de captação indireta da seção 3.
- Sem promessa de número de pacientes.
- Testar R$ 1.990 no Presença com o 2º cliente; é mais fácil descer do que subir.
- Dois meses seguidos acima da franquia sobem o cliente de plano.

### Conta por cliente/mês (R$)

Premissas minhas:

- Câmbio R$ 5,35 + 5% de IOF e spread. A PTAX de 28/10 aparece em R$ 5,34, em fonte não oficial.
- 3 réplicas por conversa, a US$ 0,0151, com 20% de folga.
- Reel: 17,5 créditos (30% de refação) a US$ 0,06.
- Imposto de 10%: confirmar com o contador.
- Infra R$ 70 (estimativa, sem cotação).
- Hora a R$ 150.

| | Presença | Crescimento | Piloto (3 h) | Piloto (6 h) |
|---|---:|---:|---:|---:|
| Preço | 1.490 | 2.490 | 990 | 990 |
| Tokens | 64 | 161 | 64 | 64 |
| Créditos de vídeo | 24 | 71 | 24 | 24 |
| Infra | 70 | 70 | 70 | 70 |
| Imposto | 149 | 249 | 99 | 99 |
| Suas horas | 450 (3 h) | 750 (5 h) | 450 | 900 |
| **Margem** | **733 (49%)** | **1.190 (48%)** | **283 (29%)** | **−167 (−17%)** |
| Margem sem contar horas | 79% | 78% | 74% | 74% |

Uma conversa excedente custa R$ 0,31 e um Reel extra, uns R$ 6.

**Construção:** estimo 70 h (~R$ 10.500) para núcleo, pacote odonto, atendimento oficial e instalação Linux. É palpite, não medição. Três clientes no Presença pagam isso em cerca de 5 meses. O piloto sozinho não paga, e o ganho dele é o caso e o pacote reutilizável.

**O que derruba essa conta:** todo o modelo depende de 3 h/mês por cliente. Se o suporte virar 6 h, a margem cai para cerca de 19%. E a estimativa de tokens usa o tamanho de prompt do WilPrintFlow; o consultório pode ser diferente.

## 7. Como medir consumo e cobrar

**Três formas de cobrar IA:**

| Modelo | Como funciona | Avaliação |
|---|---|---|
| **Franquia embutida** | Plano inclui conversas; acima disso, excedente | **Escolhido.** Conta previsível, e o custo real é ~5% do preço |
| Repasse de token | Consumo + margem na fatura | Dentista não entende token, e a conta varia |
| Chave do cliente | Cliente paga a IA direto (a Odontiza faz assim) | Sem risco para nós, mas exige cartão em dólar e cadastro técnico do dentista |

**O que o medidor atual não cobre, e a correção:**

| Furo | Correção |
|---|---|
| `origem` vem do nome da função na pilha, e o supervisor não tem fluxo | Colunas `robo`, `fluxo`, `ref` em `ia_uso`, preenchidas por `AsyncLocalStorage`, sem alterar cada chamada de `ia.js` |
| Só mede IA | Tabela `custos_externos`: créditos Higgsfield por geração, ElevenLabs, infra |
| Modelo sem preço grava zero | Avisar no log e no Telegram |
| Estimativa nunca é comparada à fatura | Um workspace da Anthropic por cliente; conciliar todo mês pela Admin API (`usage_report/messages` e `cost_report`, agrupados por workspace), tolerância de 5% |
| Sem unidade de negócio | Custo por conversa, por peça e por agendamento encaminhado |
| Sem alerta | Telegram quando a API cair, a 80% do limite de gasto, e quando o custo variável passar de 20% da mensalidade |

**Dois extratos mensais:**

- **Interno:** tokens por robô e fluxo, créditos, infra, horas, margem.
- **Do cliente:** conversas usadas contra a franquia, tempo de resposta, encaminhados para agendar, peças publicadas, alcance, excedente. Sem token.

`scripts/medidor.js` já entrega hoje a visão por robô, pacote e unidade, sem precisar reiniciar o servidor.

## 8. Alavancas de custo, por ordem de valor

1. **Haiku 4.5 → Haiku 5.5** nas tarefas leves. Os mesmos tokens cairiam de US$ 13,03 para US$ 1,30, ou −37% da conta. Isso resolveria o limite de US$ 30 no ritmo atual. O preço foi conferido na página oficial (US$ 0,10/0,50). Falta medir: raciocínio ligado por padrão e tokenizador novo, que podem aumentar os tokens. E o supervisor já aprovou coisa errada no passado, então só troca depois de comparar uns 100 casos reais. Antes, incluir o modelo em `PRECOS` e ajustar `semEffortSeHaiku`, que tira `effort` de qualquer Haiku.
2. **Cache de prompt no Sonnet 5.5.** O mínimo é 512 tokens e a leitura sai por US$ 0,10/MTok. Como os envios são espaçados (12 min), o caminho é o TTL de 1 h, com escrita a 2×. Vale a partir de 3 chamadas/hora. Estimo economia de US$ 3–5/mês no nosso volume, sem medir o quanto do prompt é estável. No consultório, com poucas mensagens espalhadas, quase não muda nada.
3. **Batch API (−50%)**: não compensa agora. A única candidata, `classificarLead`, custa US$ 0,78.

## 9. Plano de execução, com a prova de cada passo

Trabalho em branch. A produção do WilPrintFlow não para, e uma sessão por vez continua valendo.

| # | Passo | Prova |
|---|---|---|
| 1 | Conversa com o dentista: volume de DMs, ticket, como agenda, quem aprova | Dados anotados; aceite de ficar sem DM fria |
| 2 | Pedir a permissão de mensagens: Business Verification e App Review | `GET /api/conversas` com `disponivel: true` e conversa com id da Graph, não `web:`; conta do dentista traz conversa de pessoa comum |
| 3 | Extrair o pacote `wilprintflow` e criar `src/segmento.js`, sem mudar comportamento | Hash de prompts e templates igual antes e depois; simulações atuais com a mesma saída |
| 4 | Chaves de módulo | Com a prospecção desligada: zero chamada a `navegador`, e os robôs saem de `/api/robos` |
| 5 | Medidor v2 e alertas | Extrato soma igual a `ia_uso`; modelo sem preço avisa; API fora avisa no Telegram |
| 6 | Atendimento pela API oficial (depende do passo 2): webhook de mensagens, janela de 24 h, garantias de duplicidade adaptadas | Em conta de teste, `mensagensDaConversa` mostra exatamente uma ocorrência; o reenvio é barrado |
| 7 | Pacote odonto e banco de 50 mensagens | 50 de 50 sem preço, diagnóstico ou dado de saúde; sintoma sempre vai para pessoa |
| 8 | Conteúdo odonto com CRO automático | Peça sem CRO é reprovada; nada sai sem o OK no Telegram |
| 9 | Instalação Linux: systemd, HTTPS, backup | Reinício volta sozinho; backup restaurado com `integrity_check` ok |
| 10 | Contrato revisado por advogado e 30 dias de linha de base | Contrato assinado; DMs recebidas, tempo de resposta e agendamentos pelo Instagram anotados |
| 11 | Piloto: conteúdo e comentários já; Direct em copiloto quando o passo 2 sair; decisão após 90 dias de Direct | Tempo de resposta, encaminhados, nenhuma violação das regras; continua ou encerra |

## 10. O que ainda preciso de você

1. O limite atual de gasto no console da Anthropic.
2. Do dentista: quantas DMs chegam por mês e o valor do ticket. Isso confirma a franquia e o argumento de valor.
3. Quanto você paga na Higgsfield e o valor da sua hora.
4. Revisão de advogado sobre CFO e LGPD antes de assinar.

## Fontes

**Medições:** `GET /api/ia/uso`, `/api/funil`, `/api/gil`, `/api/app-metricas`, `/api/orcamento`, `/api/conversas` (911 conversas, todas com id `web:`; `disponivel: false`); MCP da Higgsfield (`balance`, `transactions`).

**Claude:** [Preços oficiais](https://platform.claude.com/docs/en/about-claude/pricing) · [Política de uso da Anthropic](https://www.anthropic.com/legal/aup)

**Meta:** [Instagram Platform: níveis de acesso](https://developers.facebook.com/docs/instagram-platform/overview) · [Instagram Messaging](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/overview) · [Termos de Uso do Instagram](https://help.instagram.com/581066165581870)

**CFO:** [Código de Ética (PDF oficial, não consegui extrair o texto)](https://website.cfo.org.br/wp-content/uploads/2018/03/codigo_etica.pdf) · [Resolução CFO-196/2019 (idem)](https://sistemas.cfo.org.br/visualizar/atos/RESOLU%C3%87%C3%83O/SEC/2019/196) · [10 erros de propaganda odontológica](https://sorriai.com.br/blog/10-erros-propaganda-odontologica) · [Art. 44 em questão comentada](https://concursos.estrategia.com/public/questoes/Conforme-Codigo-Etica122cd10ae6c/) · [Black November para dentistas](https://www.clinicorp.com/post/black-november-para-dentistas) · [Antes e depois (Migalhas)](https://www.migalhas.com.br/coluna/migalhas-de-responsabilidade-civil/377358/antes-e-depois-x-direito-a-imagem-divulgacao-de-fotos-de-pacientes) · [Visão divergente (Conjur)](https://www.conjur.com.br/2022-jul-14/schaefere-glitz-relacao-medica-redes-sociais//?print=1)

**LGPD:** [LGPD em clínicas (Confidata)](https://confidata.com.br/blog/lgpd-clinicas-medicas-guia-adequacao-2026) · [Saúde na LGPD (Confidata)](https://confidata.com.br/saude)

**Mercado:** [Agência: como escolher](https://sorriai.com.br/blog/agencia-marketing-odontologico-como-escolher-2026) · [Custos de marketing odontológico](https://blog.odontoresults.com.br/post/agencia-de-marketing-odontologico-2026-guia-custos-estrategias-roi) · [Secretária Odonto](https://secretariaodonto.com.br/) · [Secretaria IA Odonto](https://odonto.usesecretariaia.com/) · [Odontiza](https://odontiza.com.br/) · [Cloudia](https://cloudia.com.br/secretaria-virtual-humana-ou-de-ia/)

**Higgsfield e câmbio:** [Preços da Higgsfield (blog oficial)](https://higgsfield.ai/blog/higgsfield-pricing-explained) · [Comparativo Scopeful](https://www.scopeful.org/blog/higgsfield-pricing-2026) · [Layer3 Labs, pacotes avulsos](https://www.layer3labs.io/guides/higgsfield-ai-pricing) · [Dólar em 29/10/2026](https://gameoverdrive.com.br/dolar-hoje-29-10-2026-reeleicao-lula/)
