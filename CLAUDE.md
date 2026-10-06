# Radar Instagram · WilPrintFlow

App local que acompanha a conta @willprintflow, monitora hashtags e prospecta clientes de impressão 3D (print farms, lojas, makers sob encomenda) para o SaaS WilPrintFlow. Dono: Isaac. Idioma de tudo (código, comentários, UI, commits): **português com acentuação correta**.

## Stack e regras de base

- Node ≥ 22.5 puro: `node:http`, `node:sqlite` (`DatabaseSync`), `fetch`, `WebSocket` nativos. **Sem framework, sem build, sem dependência obrigatória.** `@anthropic-ai/sdk` é opcional (IA só liga com `ANTHROPIC_API_KEY`).
- Front em `public/` é HTML/CSS/JS puro (sem bundler). Telas = `<section class="tela" id="tela-X">` + `carregarX()` em `app.js` + item na `nav`.
- **Banco SQLite FORA do OneDrive**: `C:\Users\Isaac\AppData\Local\RadarInstagram\instagram.db` (via `DB_PATH` no `.env`). Em 15/09/2026 o banco em `dados/` corrompeu ("database disk image is malformed") porque o OneDrive sincronizou escritas de DUAS máquinas (cópias de conflito `instagram-HOME.db` e `instagram-DESKTOP-E3VLOJE.db`); foi reconstruído tabela a tabela em `AppData`. Regras: **nunca rodar o Radar em duas máquinas contra o mesmo banco**; nunca apontar `DB_PATH` para pasta sincronizada; backups em `dados/backup-*` (cópia de arquivo fechado é segura). Esquema em `src/db.js` (`criarEsquema` é idempotente; colunas novas entram em `migrar()`). Config editável fica na tabela `config` (`obterConfig`/`definirConfig`), com prioridade sobre o `.env`.
- Só API oficial da Meta para leitura/publicação (Graph API `facebook` mode). Nada de scraping da API privada.
- Segredos (token Meta, segredo do app, chaves Higgsfield) **nunca no código nem no chat**: o Isaac cola na tela Configurações ou em `chaves/`. Não abra `.env`/`chaves/` para exibir valores.

## Comandos

```bash
npm start            # servidor + painel em http://localhost:3100 (porta em PORTA)
npm run coletar      # coleta completa via linha de comando
npm run demo         # popula dados fictícios (.exemplo)
node --check src/X.js  # validação de sintaxe (não há lint nem testes automatizados ainda)
```

**Em produção o Radar roda como serviço do Windows, não pelo preview** (17/09/2026: o servidor dentro do app Claude morreu com a tela bloqueada). Tarefa agendada "Radar Instagram - Servico" (ao logar + a cada 5 min) → `servico/iniciar-oculto.vbs` → `servico/radar-servico.ps1` (vigia: uma cópia só, impede suspensão, confere `GET /api/saude` a cada 20 s, sobe/reinicia o Node, reabre o Chrome se fechar, não sobe se o banco sumir; com login automático do Windows ativo e PC recém-ligado, bloqueia a tela logo no início). A tarefa é do usuário (sem admin): só roda depois do login, por isso o PC deve ter login automático para voltar sozinho após reinício/queda de energia. Logs em `%USERPROFILE%RadarInstagramlogs` (`vigia.log`, `servidor-*.log`). Instalar/atualizar: `powershell -ExecutionPolicy Bypass -File servicoinstalar-servico.ps1`; parar de propósito: `servicoparar-servico.ps1` (cria `PARAR_SERVICO`). Reiniciar o servidor = encerrar o `node.exe` do Radar; o vigia sobe de novo em até ~1 min. O preview do Claude (`.claude/launch.json`) só **anexa** a `http://localhost:3100`, nunca sobe servidor próprio.

## Mapa dos módulos (`src/`)

| Módulo | Responsabilidade |
|---|---|
| `server.js` | HTTP, rotas `/api/*`, agendadores (coleta, publicações, conversas, agente). Está grande (~900 linhas): ao mexer, prefira extrair rotas por domínio a crescer mais. |
| `instagram_api.js` | Cliente Graph API: perfil, insights, hashtags (retry reduzindo `limit`), comentários, Business Discovery, publicação (container → status → publish), Messaging via Page token, validação/renovação de token. |
| `coleta.js` | Ciclos de coleta e enriquecimento de leads; `sincronizarConversas`. |
| `leads.js` | ICP (palavras/pesos/limiares no banco), `pontuarPost`, `pontuarLead`, CRM (`registrarLead`, `atualizarLead` com histórico). QUENTE exige núcleo 3D **e** sinal comercial no corpo do texto. |
| `agente.js` | Agente de prospecção: `prospectar` → `enviar` → `monitorar`; fila em `envios`; modos `desligado / copiloto / autonomo`. |
| `navegador.js` | Chrome dedicado (perfil `dados/chrome-agente`). **Modo padrão `extensao`**: comandos vão pela `ponte.js` para a extensão em `extensao/` (long-poll `/api/ponte/*`). O modo `cdp` (porta 9333) existe como reserva, mas o Instagram detecta a depuração e força reCAPTCHA — não usar em produção. Envio de DM, leitura do Direct, autor de post. |
| `ponte.js` + `extensao/` | Fila de comandos e a extensão MV3 (carregada "sem compactação" uma vez em chrome://extensions do perfil do agente). Ações executadas na aba do Instagram por `chrome.scripting`. |
| `conteudo.js` | Identidade da marca (laranja/preto/branco), templates de legenda, resposta padrão. |
| `ia.js` | Chamadas à API Claude (classificar lead, abordagem, resposta). Sempre com fallback sem IA. **Custo (02/10/2026)**: só abordagem e réplica usam `config.ia.modelo` (Sonnet 5.5, `IA_MODELO_DM`); todo o resto usa `config.ia.modeloLeve` (Haiku 4.5, `IA_MODELO_LEVE`, sem `effort`, que o Haiku recusa). Escalada para o Isaac é por palavra-chave, sem IA. Não voltar ao Opus nem criar chamada nova em laço sem marcar o item como resolvido (um comentário apagado gerou 26 chamadas/dia). Toda chamada é medida em `ia_uso` (origem = função que chamou, tokens, custo estimado); ver em `/uso_ia` no Telegram ou `GET /api/ia/uso?dias=N`. Antes de cortar mais IA, olhar essa tabela. |
| `higgsfield.js` | Geração de imagem (Soul) e vídeo (DoP) na API `api.higgsfield.ai`; corpo JSON plano; `resolution` aceita só `720p|1080p`. |
| `relatorio.js`, `demo.js`, `config.js` | Relatório diário, dados demo, leitura do `.env`. |

## DUPLICIDADE DE MENSAGENS — TOLERÂNCIA ZERO (ordem do Isaac, 15/09/2026)

Aconteceu uma vez (duas instâncias do servidor + reenvio após erro sem confirmação). Nunca mais. As cinco garantias em `agente.enviarUm` são invioláveis:
1. **Reivindicação atômica** `APROVADO → ENVIANDO` antes de tocar no navegador; quem não muda a linha não envia.
2. **Uma abordagem por lead, para sempre**: existe `ENVIADO/ENVIANDO` de abordagem para o username ou "DM enviada" no histórico → CANCELADO. O banco reforça com o índice único parcial `ux_envios_abordagem_enviada`.
3. **Idempotência**: ler a conversa antes de digitar; texto já lá → marcar ENVIADO sem enviar.
4. **Erro depois do clique nunca reenvia**: reconferir a conversa; achou → ENVIADO; não achou → ERRO para revisão humana. Só erros "seguros" (deslogado, campo não apareceu, conversa errada, texto divergente, botão não encontrado — nada saiu) voltam para a fila, até 3 vezes.
5. **Primeiro contato só em conversa virgem** (20/09/2026): antes de qualquer abordagem o agente LÊ a conversa. Não conseguiu ler → não envia (3 tentativas, depois ERRO). Já existe qualquer mensagem nossa ou do lead → abordagem CANCELADA para sempre e o lead vira CONTATADO/RESPONDEU. O banco pode não saber de um contato anterior (DM à mão, reconstrução de 15/09); a conversa sabe.
Além disso: **uma instância só** (`dados/servidor.lock` com PID e batimento; segunda instância sobe sem agente), **uma máquina só**, **uma sessão do Claude Code só** por vez neste projeto. Ao subir, envios presos em `ENVIANDO` viram ERRO (nunca reenvio automático). Qualquer mudança nesta área exige teste com `lerThread` mostrando exatamente uma ocorrência do texto na conversa.

## Regras do agente de prospecção (segurança da conta)

1. **A Graph API não inicia conversas.** DM fria só pela interface, pelo Chrome dedicado. Isso é automação de interface: risco de restrição da conta é real e foi aceito pelo Isaac — respeite os limites abaixo em vez de "otimizar" volume.
2. Limites vivem em `config` (`agente_*`): máx. DMs/dia (padrão 8), intervalo mínimo entre envios (padrão 12 min, aleatorizado 0,7–1,5×), janela de horário (09:00–21:00), tamanho máximo da fila. Nunca remova a aleatorização nem envie fora da janela.
3. **Antes de cada envio**: conferir a conta logada (`contaLogada()` deve bater com `agente_conta`) e que a conversa aberta é do destinatário (`okAlvo`). Se qualquer checagem falhar, registrar erro e não enviar.
4. Nunca abordar de novo lead `CONTATADO`, `RESPONDEU`, `TRIAL`, `CLIENTE` ou `DESCARTADO`; nunca duas réplicas pendentes para o mesmo lead. `DESCARTADO` é definitivo (decisão do Isaac).
5. Modo padrão é **copiloto** (o Isaac aprova cada DM na tela Agente). O modo **autônomo** só é ligado por ele, na tela, com confirmação. Não ligue autônomo por código nem por padrão.
6. Toda decisão relevante do agente vai para `agente_log` e para o histórico do lead (`registrarHistorico`). Erros são registrados e nunca derrubam o processo (fail-open no loop; `try/catch` por item).
7. Texto das DMs: voz da marca ("Somos o WilPrintFlow"), gancho específico do post/bio, uma pergunta aberta, assinatura "— Isaac", 350–550 caracteres, **sem links na primeira mensagem** (pode citar o vídeo pelo tema). Réplicas curtas: respondem primeiro ao que o lead perguntou, depois a dor, e só então o link — `https://wilprintflow.com.br` para quem pergunta como funciona, `https://wilprintflowapp.online/auth` para quem quer testar — sempre com "14 dias grátis, acesso completo, sem cartão"; oferta de chamada de 15 min. **Nunca** enviar `listawillprintflow.com.br` (lista de espera da 2ª fase: agentes dentro do sistema, ainda não lançada).
8. **Réplica não espera o teto diário** (26/09/2026): `agente_max_dia` vale só para alcance a frio (abordagem e follow-up). Quem escreveu para nós tem prioridade na fila, teto próprio (`agente_resposta_max_dia`, 12) e intervalo reduzido para 3 min. Motivo: naquele dia o teto de 15 foi gasto em abordagens e duas réplicas ficaram 2 h e 7 h paradas — conversa viva não pode esperar o dia virar.
9. **Desligamento automático só por erro de permissão de verdade** (26/09/2026): a resposta a comentários se desligou sozinha porque a checagem procurava `#10` dentro de `(#100) Unsupported post request`, que é comentário apagado. Ao decidir desligar um recurso, olhe o **código** do erro da Graph (10, 200, 190) ou texto explícito de permissão; erro 100 é item que sumiu — registra e segue para o próximo. Regra geral: casar pedaço de número em texto de erro é armadilha.
10. **Vídeos como segundo toque**: lead contatado há `agente_followup_dias` (3) sem resposta recebe UM follow-up com o link do Reel que combina com o segmento (`CATALOGO_REELS` em `agente.js`); nunca um segundo follow-up — sem resposta em 7 dias, descartar. Quem comenta/menciona nossos posts vira lead com prioridade (origem `comentario`), abordado citando o comentário, sem exigir conta comercial (já demonstrou interesse). Ao publicar um Reel novo, adicionar ao catálogo com dor, frase e segmentos.
11. **Retomada de quem respondeu** (05/10/2026, `agente.retomadas`, tipo de envio `retomada`): 23 leads responderam de verdade e todas as conversas pararam na nossa réplica; o follow-up com Reel deu 1 resposta em 108. Quem está `RESPONDEU`, com a última mensagem nossa há 3–30 dias, recebe UMA pergunta ("testou uma peça na calculadora? ficou dúvida?") + 14 dias grátis com `/auth`, uma vez na vida. Só **qui e sáb, 09–12 h** (`retomada_dias_semana`, `retomada_janela`): medido em 05/10, envios das 9–12 h tiveram 8,6% de resposta e os depois das 14 h, 0 de 41; quinta 21% e sábado 14% foram os melhores dias. Fica de fora quem disse "não tenho interesse", quem tem/desenvolve sistema próprio, quem só mandou resposta automática (`AUTO_RETOMADA` cobre o "como podemos te ajudar?" que o `pareceAutomatica` deixa passar) e quem já foi passado ao Isaac. Nasce **PENDENTE** mesmo no autônomo (`retomada_auto=0`); entra no teto a frio. Antes de enviar, o agente lê a conversa: não leu → não envia; o lead escreveu depois → CANCELADO (aí é réplica). Dry-run: `POST /api/agente/executar {"ciclo":"retomada","simular":true,"ignorarDia":true}`.

## Como mudar o agente: plano com verificação por passo

Vale para qualquer capacidade nova ou alteração de comportamento do agente (novo ciclo, follow-up automático, resposta autônoma, mudança de limites, novo canal). O custo de erro aqui é DM errada, DM duplicada ou conta restrita — "deveria funcionar" não basta.

1. **Clarificar antes de codar.** Se o pedido admite mais de uma leitura, apresente as interpretações lado a lado e pergunte; não escolha em silêncio. Fixe o que "pronto" significa, o que está fora de escopo e o que não pode ser tocado (limites, aleatorização, checagens de conta/destinatário).
2. **Plano com verificação executável em cada passo.** Cada passo termina com um comando ou comportamento observável que prova o passo: `node --check`, uma chamada `curl` à rota, um registro esperado em `agente_log`, um estado esperado em `envios`/`leads`. Passo sem verificação não entra no plano.
3. **Dry-run antes de envio real.** Toda mudança que toca prospecção/envio/monitoramento é validada primeiro com o agente em **copiloto**: rodar `POST /api/agente/executar {ciclo}` e conferir a fila (`GET /api/envios?status=PENDENTE`) e o log — nada sai sem o Isaac aprovar. Só depois de o dry-run bater com o esperado é que se considera ligar o autônomo (e isso é decisão dele, na tela).
4. **Prova, não relato.** Só marque um passo como concluído depois de rodar a verificação e ver o resultado. Se falhou, diga que falhou, com a saída.
5. **Registrar o aprendizado.** O que o teste revelou (seletor que mudou, caso que a qualificação deixou passar, falso positivo de resposta) vai para este arquivo ou para o código como regra, não fica só na conversa.

Exemplo do padrão em uso (14/09/2026): teste do agente com 2 leads → prospectar em copiloto → fila revisada → aprovação → envio pelo agente → confirmação de **1 única mensagem** na thread pelo outro Chrome → duas falhas encontradas (auto-resposta tratada como humana; fornecedor qualificado como cliente) → viraram `pareceAutomatica()` e a regra de fornecedor em `qualificar()`.

## Procedimentos padrão — CONSULTAR ANTES DE QUALQUER CONSTRUÇÃO OU DECISÃO

Pedido do Isaac (15/09/2026): estas práticas são procedimento oficial do projeto. Antes de construir algo novo ou escolher uma abordagem, preencher os cinco itens; item vazio = não está pronto para codar:

| Item | Pergunta | Onde já existe |
|---|---|---|
| Trabalhador | quem/o que executa a etapa? | redator IA, gerador de quadro/vídeo, agente de envio |
| Supervisor | quem verifica com contexto separado? | `ia.supervisionar` (DM/réplica), `ia.supervisionarQuadro` (imagem), `ia.supervisionarRoteiro` (roteiro) |
| Critérios | lista escrita + hierarquia (qual vence no conflito) | abaixo, "Hierarquia de critérios" |
| Método de verificação | como se prova (rodar, abrir, conferir na tela, comparar) | "Como mudar o agente"; `confirmarEnvio`; `integrity_check` |
| Teto de rodadas | quantas tentativas antes de descartar/seguir com a melhor | 2 textos · 3 quadros · 2 roteiro |

Etapas encadeadas viram **grafo** (`src/grafo.js`: nós com executar/verificar/maxRodadas, estado persistido em `grafo_execucoes`, log em `agente_log` ciclo `grafo`). Exemplo: Fábrica de Reels (`src/fabrica_reels.js`: dor → roteiro → vídeo → publicar → catálogo → relatório). Carrossel de custo real (`src/carrossel.js`, 27/09/2026): roteiro de 8 lâminas montado EM CÓDIGO pela `src/calculadora.js` (mesma fórmula do app e do Direct), lâminas 4:5 na Higgsfield com a capa como referência visual, supervisor `ia.supervisionarQuadro({ tipo: 'lamina', textosExatos })` que reprova qualquer número diferente, até 3 tentativas por lâmina, teto de créditos, trava de valores na legenda; resultado vira publicação `CAROUSEL` em RASCUNHO (coluna `publicacoes.imagens` com as URLs na ordem). Publicação: `ig.prepararCarrossel` / `publicarAgora`; TikTok de carrossel ainda não existe. Medir antes de agir: contagens e estados vêm de comandos rodados agora, nunca de memória.

## Loops trabalhador → supervisor (padrão do projeto)

Quem executa não avalia. Toda saída que vai para fora (DM, réplica, quadro de Reel) passa por um supervisor com **contexto separado** e **critérios escritos**, com **teto de rodadas** (2 para textos, 3 para quadros); estourou o teto → descarta (lead) ou segue com a melhor tentativa e registra (quadro). Onde estão: `ia.supervisionar` (abordagem/réplica, usado em `agente.gerarAbordagem`/`gerarResposta`) e `ia.supervisionarQuadro` (imagem antes do vídeo, em `gerarVideoEmSegundoPlano`). Sem `ANTHROPIC_API_KEY`, valem só as regras fixas de `qualificar()` — sem supervisão.

**Hierarquia de critérios (quando dois conflitarem, vale o de cima):**
- DMs e réplicas: (1) é cliente potencial de verdade; (2) verdade — só fatos do produto e do perfil; (3) responde ao que a pessoa disse/faz; (4) forma (tamanho, sem link, assinatura); (5) estilo. **Funcional > "uau"**: não gastar rodadas polindo texto que já cumpre 1–4.
- Vídeos: (1) identidade (paleta, faixa "WilPrintFlow", texto em PT); (2) cena coerente com a dor do roteiro; (3) **custo menor > velocidade > duração**: Veo 3.1 Lite (8 s, ~8) e Kling Turbo (5 s, ~10) para o padrão; longos com som (Kling Pro 10 s ~25, Wan 12 s ~42) só quando pedido; Seedance 2.0 (~108) e Veo 3.1 (~58) evitar; (4) o "uau" desempata só entre quadros que já passaram em 1–2.
- Agente: (1) não enviar para conta errada/deslogada; (2) limites diários e intervalos; (3) volume. Nunca inverter.

## Instagram web: o que é frágil

- Não use classes CSS do Instagram (mudam toda semana). Use papéis/atributos estáveis: `div[role="textbox"][contenteditable="true"]`, `[role="button"]` com `aria-label`/texto `Enviar|Send`, links `a[href="/<username>/"]`, metadados `meta[name="description"]` e `og:title` para autor/legenda de um post.
- Preferir a **árvore de acessibilidade** (`navegador.snapshot()` / `encontrar()`) para localizar campo de texto e botão; cair para seletores só como reserva.
- Digitar com `execCommand('insertText')` (o `type` de teclado perde caracteres); depois verificar `textContent === texto` e, após clicar Enviar, confirmar campo vazio + bolha com o início do texto.
- `ig.me/m/<username>` abre a conversa direto; a URL final vira `/direct/t/<thread>`.
- Nome exibido no inbox ≠ username: o agente casa pelo `leads.nome`; se não casar, ignora e registra.

## Fatos do produto (para textos de venda)

WilPrintFlow: precificação e gestão para quem imprime em 3D. Cadastro de impressoras com custo/hora por desgaste (valor ÷ vida útil + manutenção) e energia (potência × tarifa × horas); filamentos/resinas; cada pedido vira orçamento com custo real por peça/lote e margem; fila de produção com prazo e status; sem planilha; online. Tempo de modelagem **ainda não** entra automático. Site `wilprintflow.com.br`, app `wilprintflowapp.online`, Instagram `@willprintflow` (dois L). A Página do Facebook "Printflow3D" é só vínculo técnico — nunca publicar nela.

## Linhas de conteúdo automáticas

- **Reiniciar o servidor**: sempre por `servico\reiniciar-servidor.ps1`, que espera o agente ficar ocioso E nenhum vídeo estar em geração (matar o Node durante a geração perde o vídeo e os créditos). Nunca `Stop-Process` direto.
- **Receita que rende no Instagram** (análise de 19/09/2026, 3 de 3): animação com o BICO e o maker + som com uma fala + piada de identificação + 8 s + UM Reel por dia sozinho. Alcance médio 916 contra 19 dos outros Reels. Dois Reels no mesmo minuto se matam (1.218 × 108) e 9 no mesmo dia mataram todos. Por isso a linha TikTok Negócio tem botão e padrão **Só TikTok**. Placar em `/serie`, `GET /api/serie-humor` e no relatório de domingo. Desde 19/09 os episódios terminam com "Segue pra ver o próximo 👀" na tela e a legenda fecha com pergunta (3.500 contas alcançadas tinham virado só +6 seguidores e 0 comentários).
- **TikTok é publicação MANUAL desde 19/09/2026.** A Higgsfield passou a exigir que uma pessoa revise e envie o formulário: `tiktok_publish` pede um `publish_token` entregue só ao widget ("chat confirmations do not authorize publication"). É trava de consentimento deliberada: **não contornar**. `hfMcp.tiktokPublicarVideo` lança erro com `precisaHumano`, e quem chama usa `telegramAcoes.tiktokManual(pubId)`: manda o vídeo e a legenda do TikTok ao Telegram com os botões "Já publiquei" / "Não vou publicar" (`tiktok_status` = MANUAL → PUBLICADO_MANUAL / NAO_PUBLICADO). O Instagram segue automático pela Graph API.
- **Série de humor no vídeo diário** (`src/serie_humor.js`, 18/09/2026): o diário segue a FILA de episódios de `relatorios/roteiros-humor-3d.md` (um por dia, animação 3D com o BICO e o maker, uma fala curta, música), e só cai no "campeão" quando a fila acaba, aí proibido de repetir os últimos 6 temas. Motivo: o campeão tinha virado 4 versões da mesma piada (falha no fim da impressão) e o Isaac descartou o rascunho #22 por tema repetido e efeito exagerado. Efeitos contidos: nada derrete, cai, voa ou é arrastado, e o prompt descreve só a ação positiva (modelo de vídeo ignora negação). Para acrescentar episódios, editar `EPISODIOS`.
- **Supervisor de roteiro**: até 18/09/2026 ele falhava em TODA chamada (esquema com `minimum/maximum`, que a API recusa) e o erro era engolido; agora o esquema é válido e qualquer falha vai para o log como aviso. Saída estruturada da Claude API não aceita `minimum`, `maximum`, `minLength` etc.
- **Vídeo diário** (`src/video_diario.js`): 18:30 gera, 19:30 publica nos dois; tema = Reel campeão de views; prévia no Telegram com botão de cancelar. Modelo Veo 3.1 Lite com som (fala clara, 14 créditos).
- **TikTok Negócio** (`src/tiktok_negocio.js`, 18/09/2026): análise do TikTok mostrou que o que viraliza para o NOSSO comprador é "negócio de impressão 3D" (quanto cobrar, produtos que vendem, nichos, começar negócio), não ASMR de brinquedo. Ter/qui 12:30 e sáb 11:00; gera 1 h antes; roteiro = pergunta na tela + lista de 3 + solução + uma fala + música; prévia com botões no Telegram e **nada sai sem o OK do Isaac**. Temas em rodízio em `TEMAS`. **Sem API do Claude desde 03/10/2026** (pedido do Isaac): o roteiro é montado em código por `roteiroSemIa()` a partir do tema (`cena` em inglês, `fala` de até 6 palavras, lista, legenda e título fixos); o quadro sai com `semIa: true` (sem `supervisionarQuadro`), e a conferência é a do Isaac na prévia. Tema novo precisa de `cena` e `fala`. Orçamento que barra marca o dia como feito (antes repetia o aviso no Telegram a cada minuto).
- **Orçamento** (`src/orcamento.js`): créditos Higgsfield renovam dia 15 (1.000/mês, plano Plus). Reserva 14/dia para o diário até a renovação; extras só com o que sobra; `POST /api/videos` recusa acima do disponível (salvo `forcar`). `/orcamento` no Telegram.
- **Métricas do TikTok** (`src/tiktok_metricas.js`, extensão ≥1.2.3): 1 leitura/dia às 18:05 numa janela própria sem foco (o TikTok não desenha a grade em aba de segundo plano; cargas repetidas dão "Algo deu errado"). Casa vídeo ↔ publicação pelo título (12→9→6 palavras, candidato único). `/tiktok_metricas`.
- **Relatório semanal** (`src/relatorio_semanal.js`): domingo 20:00 no Telegram e `/relatorio_semanal`.
- **Clipes reais**: vídeo enviado no chat do Telegram vira `clipes` (arquivo em `dados/clipes`, até 20 MB); `/publicar_clipe ID legenda` sobe pela Higgsfield (`hfMcp.enviarArquivo`) e abre a prévia com botões.
- **Alertas**: conta errada ou Chrome sem login por 30 min → alerta forte no Telegram (`alertarParado` em `agente.js`).
- **Teste A/B de abertura** (18/09/2026, `agente_teste_ab=1`): lead de id par recebe a variante A (controle: observação → dor → quem somos → pergunta no fim, 350–550 caracteres) e id ímpar a B ("pergunta primeiro": pergunta concreta logo na 2ª frase, 300–480 caracteres, sem segunda pergunta). Variante gravada em `envios.variante`; resultado em `src/funil.js` (`testeAB`), tela **Funil**, `/funil` no Telegram e relatório de domingo. Só declara vencedora com 40+ envios por variante e 3 pontos de diferença.
- **Conversa automática e acionamento do Isaac** (18/09/2026): réplicas saem sozinhas (até 3 por lead em 24 h, 10 min entre elas, nunca para mensagem automática). `ia.detectarEscalada` avalia cada resposta; se o lead quer gente (ligação, WhatsApp, negociar, fechar, reclamar, pergunta fora dos fatos), `agente.acionarIsaac` manda alerta no Telegram com o trecho da conversa e o link `ig.me/m/<user>`, uma vez por lead a cada 24 h, e a réplica diz que o Isaac fala com ele no Direct (nunca passa telefone/WhatsApp). Curiosidade ("como funciona?", "quanto custa?") NÃO aciona.
- **Funil** (`src/funil.js`, tela Funil): abordados → responderam → receberam o link → trial → cliente. Trial/cliente são status marcados à mão; o Radar não enxerga os cadastros do sistema.
- **Aquecimento antes da DM** (`agente_aquecer=1`, 20/09/2026): a abordagem só sai depois que o lead foi seguido ou teve um post curtido há 18 h (`aquecer_horas`); curtir e seguir priorizam quem está na fila de abordagem. Nunca trava: abordagem criada antes da regra, ou que esperou 48 h (`aquecer_espera_max_h`), sai do mesmo jeito. Réplicas e follow-ups não esperam. Motivo medido: 30 leads nunca seguidos → 0 respostas; 47 seguidos → 2.
- **Calculadora como primeiro passo** (20/09/2026): a primeira réplica manda `https://wilprintflowapp.online/calculadora` (custo ingênuo × custo real, 30 s, sem cadastro) com o convite para testar UMA peça do lead, em vez de pedir cadastro. Motivo medido: 7 respostas reais, todas do tipo "já tenho meu método"; pedir conta a quem não viu o problema não converteu ninguém. Site para preço/produto, `/auth` para quem quer testar.
- **Preço liberado** (18/09/2026): o agente pode dizer **R$ 45/mês, sem fidelidade, 14 dias grátis sem cartão** (o que o site publica) quando o lead PERGUNTAR ou estiver decidindo; nunca na primeira DM. É o único preço: desconto, plano anual, preço por máquina e o plano com IA (sem preço nem data) não existem para o agente, e pedido de negociação aciona o Isaac.
- **Regras de roteiro** (`src/ia.js`): no máximo UMA fala de até 6 palavras com a mesma frase na tela; música de fundo instrumental sempre; legenda passa por trava anti-`??`/`�` nas rotas de publicação. Legenda nunca montada pelo PowerShell (estragou o UTF-8 em 18/09). **Texto acentuado nunca vai pelo shell**: em 20/09 notas gravadas com `curl -d '{"nota":"...manhã..."}'` no Git Bash chegaram ao banco com `U+FFFD` (`manh�`). Para gravar texto com acento, escrever o conteúdo num `.js` em UTF-8 e rodar pelo Node (`fetch` na rota ou `DatabaseSync`), e conferir depois com `texto.includes('�')` — a trava anti-`??`/`�` só cobre as rotas de publicação, não o `PATCH /api/leads/:id`.

## Convenções

- Nomes de funções/variáveis em português (`carregarLeads`, `pontuarPost`). Comentários explicam o *porquê*, curtos.
- Rotas: `rota('METODO', '/api/x/:id', ({ params, query, body }) => ...)`; erros com `throw new ErroHttp(status, msg)`.
- Relatórios humanos em `relatorios/*.md` (abordagens, roteiros). Registre ali cada envio real de DM.
- Antes de encerrar uma mudança: `node --check` nos arquivos tocados e abrir o painel sem erros no console.
