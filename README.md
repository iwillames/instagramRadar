# Radar Instagram · WilPrintFlow

Aplicação local que **acompanha** a conta do WilPrintFlow no Instagram, **monitora** hashtags, comentários e marcações, e **busca clientes** (print farms, lojas de impressão 3D e makers que vendem sob encomenda), organizando tudo num CRM leve de prospecção com relatório diário.

Usa somente a **API oficial da Meta (Instagram Graph API)**. Não faz scraping: scraping viola os termos do Instagram e derruba a conta.

## O que ela faz

| Área | O que entrega |
|---|---|
| Acompanhar | Seguidores, alcance, visualizações, visitas ao perfil e cliques no site, dia a dia, com variação de 24h, 7d e 30d. Posts que mais engajaram. |
| Monitorar | Posts públicos das hashtags escolhidas, pontuados pela aderência ao perfil de cliente ideal (ICP). Comentários e marcações recebidos, com fila de "sem resposta". |
| Buscar clientes | Leads criados automaticamente a partir de quem comenta, marca ou é citado em posts aderentes. Enriquecimento com dados públicos de contas profissionais (Business Discovery). Score por palavras-chave e, opcionalmente, classificação e mensagem de abordagem pela IA. Funil NOVO → CONTATADO → RESPONDEU → TRIAL → CLIENTE. |
| Relatório | Status do dia em JSON e Markdown (pronto para colar no WhatsApp), com alertas: token vencendo, coleta falhando, leads quentes sem contato, follow-up atrasado. |

## Como rodar

Requisitos: Node.js 22.5 ou superior (o projeto usa o SQLite nativo do Node, sem dependências obrigatórias).

```bash
cd "instagram-radar"
copy .env.example .env
node src/server.js
```

Abra `http://localhost:3100`.

Sem token da Meta, o painel abre vazio. Clique em **Carregar demonstração** (ou defina `MODO_DEMO=true` no `.env`) para conhecer as telas com dados fictícios. Ao conectar a conta real, os dados de demonstração são apagados.

Para usar a IA (classificação de leads, mensagem de abordagem, resumo executivo), instale o SDK e informe a chave:

```bash
npm install
```

e preencha `ANTHROPIC_API_KEY` no `.env`.

## Conectar a conta do Instagram (passo a passo)

1. **Conta profissional vinculada a uma Página.** No app do Instagram: Configurações → Tipo de conta → Mudar para conta profissional (Empresa). Depois, em Configurações → Central de Contas, vincule a uma Página do Facebook (crie uma se não tiver).
2. **Criar o app na Meta.** Em [developers.facebook.com/apps](https://developers.facebook.com/apps) → Criar app → caso de uso "Outro" → tipo **Empresa**. Anote o *ID do app* e o *Segredo do app* (Configurações do app → Básico) e coloque em `META_APP_ID` e `META_APP_SECRET`.
3. **Adicionar produtos.** No painel do app, adicione **Instagram** (Instagram Graph API) e **Login do Facebook para Empresas**.
4. **Gerar o token.** Abra o [Graph API Explorer](https://developers.facebook.com/tools/explorer), escolha o app, clique em *Generate Access Token* e marque as permissões:
   `instagram_basic`, `instagram_manage_insights`, `instagram_manage_comments`, `pages_show_list`, `pages_read_engagement`, `business_management`. Para publicar pelo painel, adicione `instagram_content_publish`.
5. **Colar no painel.** Em *Configurações* → *Conectar conta*, cole o token. O sistema valida, descobre a conta Instagram vinculada, converte para token de longa duração (60 dias, quando `META_APP_ID`/`META_APP_SECRET` estão preenchidos) e passa a renovar sozinho quando faltarem 10 dias.
6. **Primeira coleta.** Clique em *Coletar agora*. A coleta completa roda: conta → hashtags → interações → enriquecimento de leads → IA (se ativa).

Enquanto o app estiver em modo *Desenvolvimento* na Meta, só as contas com papel no app (administrador, desenvolvedor ou testador) funcionam. Isso basta para uso interno.

### Limites da API que o painel respeita

- **30 hashtags únicas por janela de 7 dias.** O painel mostra o consumo e bloqueia novas buscas quando o limite chega ao fim.
- **Posts de hashtag não trazem o autor.** A API devolve legenda, link e engajamento; para saber quem postou, abra o link e use o botão *Criar lead* informando o @. Contas citadas com @ na legenda viram leads automaticamente.
- **Business Discovery só lê contas profissionais.** Perfis pessoais aparecem como "conta pessoal" e precisam de avaliação manual.
- **Menções em tempo real exigem webhook** com URL pública (ex.: Cloudflare Tunnel ou ngrok). Sem isso, o painel lê comentários e marcações a cada coleta.

## Vídeos com a Higgsfield

A tela **Vídeos** gera o vídeo do produto pela API oficial da Higgsfield e o transforma em Reel.

O fluxo tem duas etapas, porque o modelo de vídeo (DoP) anima uma imagem, não cria do zero:

1. **Quadro inicial** — descreva a cena e a Higgsfield gera a imagem já na identidade da marca (laranja, preto e branco). Se preferir, informe a URL pública de uma imagem que você já tem.
2. **Animação** — descreva o movimento da câmera e da cena. O resultado é um MP4 com URL pública, que o Radar usa direto no Reel.

Para ativar, gere as credenciais no Higgsfield Cloud (API Keys) e cole no arquivo `chaves/higgsfield.txt`, um valor em cada linha:

```
KEY_ID=
KEY_SECRET=
```

O Radar lê esse arquivo a cada uso, sem reiniciar. Alternativas: colar `KEY_ID:KEY_SECRET` na tela Configurações, ou definir `HF_CREDENTIALS` (ou `HF_KEY_ID` e `HF_KEY_SECRET`) no `.env`. O modelo padrão vem de `HF_MODELO=dop-turbo`.

Modelos: `dop-lite` (rápido e barato), `dop-turbo` (equilíbrio) e `dop-standard` (melhor qualidade). A geração consome créditos da sua conta Higgsfield e nada é publicado sozinho: o vídeo pronto vira um rascunho de Reel, que você agenda na tela Publicações.

O botão **Sugerir roteiro** traz quatro roteiros prontos do WilPrintFlow: print farm em produção, peça nascendo camada por camada, do pedido à entrega, e custo por peça.

Os arquivos gerados ficam disponíveis na Higgsfield por pelo menos sete dias. Como o Instagram baixa o vídeo no momento em que o container é criado, publique dentro desse prazo.

## Coleta automática

Por padrão o servidor coleta a cada 6 horas (`COLETA_INTERVALO_MIN=360`). Se preferir o Agendador de Tarefas do Windows, use:

```bash
node scripts/coletar.js completa
```

Outros comandos: `conta`, `hashtags`, `interacoes`, `leads`, `ia`, `relatorio` e `demo`.

## Agente de prospecção: horários e limites

Os valores ficam na tabela `config` (chaves `agente_*`) e mudam pela tela **Agente** ou por `POST /api/agente/config`. Situação em 07/10/2026:

| Item | Valor |
|---|---|
| Janela de atividade | 08:00–22:00, todos os dias |
| DMs a frio por dia | começa em 25 e sobe 5 por dia até 50 (escada) |
| Intervalo entre DMs | 12 min, variando de 0,7× a 1,5× |
| Réplicas | teto próprio de 12/dia, 3 min entre elas |
| Prospecção | a cada 90 min, até 10 leads por rodada; fila de até 40 |
| Aquecimento | seguir até 30/dia, curtir até 60/dia, comentar até 8/dia |
| Retomada | só qui e sáb, 09:00–12:00 |

**Escada até 50 DMs/dia.** Uma vez por dia, o teto sobe 5 se ontem saíram pelo menos 80% dele e não houve sinal de bloqueio do Instagram nas últimas 36 h. Se aparecer "tente novamente mais tarde", reCAPTCHA ou aviso de restrição numa DM, num follow ou numa curtida, o teto volta um degrau, a escada para e chega um alerta no Telegram. Para voltar a subir, ajuste `escada_alvo` de novo.

## Estrutura

```
instagram-radar/
  src/
    config.js          leitura do .env
    db.js              esquema SQLite (snapshots, mídias, hashtags, posts, interações, leads, coletas)
    instagram_api.js   cliente da Graph API (perfil, insights, mídias, hashtags, comentários, marcações, business discovery, token, publicação)
    leads.js           ICP: palavras-chave, pontuação, classificação e CRM
    coleta.js          rotinas de coleta e orquestração
    relatorio.js       relatório JSON e Markdown
    ia.js              classificação e abordagem com a Claude API (opcional)
    higgsfield.js      geração de vídeo (imagem -> Reel) pela API da Higgsfield
    conteudo.js        legendas prontas, identidade visual e respostas padrão do Direct
    demo.js            dados fictícios de demonstração
    server.js          servidor HTTP, rotas /api, webhook e agendador
  public/              painel web (HTML, CSS, JS puros)
  scripts/coletar.js   coleta avulsa para agendamento
  dados/               banco SQLite (criado na primeira execução)
```

## Rotinas sugeridas

- **Todo dia (5 min):** abrir *Relatório*, responder as interações pendentes e contatar os leads quentes listados.
- **Toda semana:** revisar as hashtags (trocar as que não trazem posts aderentes), ajustar palavras-chave do ICP em *Configurações* e marcar os posts avaliados como vistos.
- **A cada 2 meses:** conferir a validade do token em *Configurações* (o painel avisa com 10 dias de antecedência).
