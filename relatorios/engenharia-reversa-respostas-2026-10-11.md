# Engenharia reversa das respostas · 11/10/2026

Base: 308 abordagens enviadas (14/09 a 11/10), 52 responderam (16,9%). Dados das rotas `/api/envios`, `/api/leads` e `/api/funil`; "respondeu" = lead em RESPONDEU. Horários em Brasília. Amostras pequenas: tratar como pista, não como prova; só os itens 1 e 2 têm diferença grande o bastante para agir já.

## O que separa quem responde

| Sinal | Melhor | Pior |
|---|---|---|
| 1. Score do ICP | 60–79: **30,8%** (12/39) | 100: **14,7%** (25/170) |
| 2. Horário do envio | 09–12 h: 18,2% · 15–18 h: 22,9% | 18–21 h: **4,3%** (1/23) · 12–15 h: 12,5% |
| 3. Dia da semana | qua 25,6% · sáb 25,0% · qui 21,1% | seg 7,4% · ter 9,7% · sex 10,3% |
| 4. Seguidores | 1k–5k: 27,6% (8/29) | 300–1k: 11,7% |
| 5. Nicho (bio/posts) | figuras/miniaturas 21,2% · marketplace 23,8% | técnico/peças 12,5% · brindes 14,6% |
| 6. Aquecimento | seguido antes: 18,6% | não seguido: 14,2% |
| 7. Tamanho da DM | < 400 caracteres: 19,3% | 500+: 10,0% |
| 8. Variante | B 19,2% | A 18,1% (a vantagem da B encolheu) |

Leituras:
- **O score saturou**: 170 dos 308 abordados têm score 100, e são os que MENOS respondem. Perfil "perfeito" no papel (muitos termos, bio de loja) costuma ser conta com atendimento padronizado ou resposta automática. O score hoje não ordena a fila.
- **Noite não funciona**: a janela a frio foi para 08–22 h em 07/10 e a escada vai empurrar mais DMs para a noite, justamente a faixa com 4%.
- Segunda, terça e sexta rendem um terço de quarta, quinta e sábado.

## Onde o funil quebra de verdade

Abordar já funciona (≈17–19% de resposta, bom para DM fria). O buraco é depois: **52 responderam → 22 receberam link → 0 testes**. Das últimas 25 conversas, as respostas são "já calculo assim/tenho planilha" (4), números de uma peça (5), sem interesse (4) e conversas soltas sobre a rotina.

Achado de 11/10: quando o supervisor reprova a réplica duas vezes, o agente cai num texto fixo que **pede os números da peça**, mesmo quando o lead acabou de mandá-los (@dcem3d mandou "02hrs 26g" e recebeu de volta o pedido de números, PENDENTE). O mesmo aconteceu com @mad_3dpersonalizados, que depois de duas mensagens do bot dela mandou à mão 59,22 g, 5h40 e R$ 2/h de máquina. O supervisor reprovou a conta da @dcem3d por "citar margem", o que os critérios dele mandam aceitar.

## Ações propostas (cada uma exige OK do Isaac e dry-run)

1. **Feito em 11/10**: réplica com números nunca cai no pedido de números; a reserva é `mensagemCalculoSegura` (valores do código). Dry-run: @dcem3d → custo real R$ 8,10; @mad_3dpersonalizados → R$ 20,96; fila inalterada (13 pendentes).
2. **Feito em 11/10**: janela a frio 09–18 h (`janela_frio`); réplicas continuam 08–22 h.
3. **Feito em 11/10**: fila por sinais medidos (`envios.prioridade`, `prioridadeLead`). Na própria base: prioridade 0–1 → 9,4% (13/138); 2–3 → 23,0% (34/148); 4–6 → 22,7% (5/22). É a base que gerou a regra; a prova é a taxa das próximas semanas.
4. **Feito em 11/10**: teto por dia da semana sem nunca passar de `max_dia`: com 40, dom/qua/qui/sáb 40 e seg/ter/sex 28.
5. Reavaliar com 600+ abordagens (~2 semanas na escada).
