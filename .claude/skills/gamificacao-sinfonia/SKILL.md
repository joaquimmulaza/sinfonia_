---
name: gamificacao-sinfonia
description: >-
  Usar ao desenhar, construir ou rever qualquer mecânica de jogo no Sinfonia
  (desafio de língua, Caderno de expressões, níveis por música, Histórico de
  desafios, Encontro entre amigos, resumos, música da semana, sequências,
  emblemas). Diz o conceito aprovado pelo Joaquim a 24 dez 2026, o que já existe
  no código, o processo, o teste de cada mecânica e o que nunca entra.
---

# Gamificação no Sinfonia

**O jogo é perceber.** Cada música que percebes deixa-te expressões guardadas,
um resultado para mostrar e uma razão para voltar na semana seguinte. Sem pontos
vazios, sem culpa e sem sequências diárias. A música vem sempre primeiro.

Conceito aprovado pelo Joaquim a 24 dez 2026 (página de design «Sinfonia:
conceito de gamificação»), revisto com o agente de gamificação do Grok. Usar
com a skill `desafio-lingua-musica` (o desafio em si), `cartoes-partilha-letras`
(os cartões) e a skill genérica `gamification` (processo e catálogo de
mecânicas, firzus, MIT).

## 1. Regras do Joaquim que valem sempre

- Tudo o que é novo: pesquisar referências e citá-las → usar as skills
  relevantes → página de design → construir. Publicar ou juntar PRs só com o
  sim dele.
- Marca: livro de marca do Sinfonia e DESIGN.md. Logótipo Encontro tal como
  está, nunca redesenhado. Amarelo só no momento de perceber. Ícones próprios +
  Phosphor, nunca Lucide. Contraste WCAG AA de todo o texto, revisto antes de
  mostrar.
- Motion: curva cubic-bezier(.23,1,.32,1), 160/250/400 ms, nada de brilhos a
  pulsar, cascatas, ressaltos ou erros a abanar. Movimento reduzido = desvanecer.

## 2. As peças aprovadas, por fase

**Fase A**
1. **Caderno de expressões.** Cada expressão acertada no «Perceber» fica com o
   verso de origem e a tradução, por língua e por artista. As falhadas voltam
   noutro desafio, noutro dia, misturadas com novas (espaçar e misturar).
2. **Três níveis por música, em vez de pontos.** Ouvi (fez o desafio), Percebi
   (6 de 8 ou mais), Domino (8 de 8 outra vez, noutro dia; com outras palavras
   quando a letra tem palavras suficientes, senão as mesmas perguntas contam).
   Mostrado como um pequeno Encontro que se completa: forma laranja → as duas
   formas → cruzamento amarelo.
3. **Histórico de desafios, com download.** Cada resultado guardado no
   telemóvel, com o cartão sempre à mão e «Descarregar imagem» em Story (9:16,
   1080 × 1920) e Feed (4:5, 1080 × 1350). Um toque discreto, junto ao Caderno.
   Entrada `{ trackId, seed, mode, results[], playedAt }`, compatível com as
   jogadas antigas.
4. **Encontro.** Desafias um amigo com uma música na tua língua; ele responde
   com uma na dele. O cartão mostra as duas grelhas a sobrepor-se: a tua em
   laranja, a dele em azul, a amarelo o que os dois perceberam. Sem contas nem
   servidor: a grelha de quem desafia vai no próprio link `?desafio=`.
   Relação, nunca vencedor: nada de «bateste o teu amigo».

**Fase B** — Resumo «Percebeste» mensal e anual em cartão de stories
(expressões, línguas, expressão do mês, música mais percebida).

**Fase C** — Música da semana igual para todos, escolhida à mão.

## 3. O que já está no código (main @ 118ff1a, confirmado a 24 dez 2026)

- `frontend/src/lib/challenge.js`: `buildChallenge`, `TOTAL = 8`,
  `MEANING_COUNT = 3`, `MAX_TRIES = 2`, `encodeChallenge` / `decodeChallenge`,
  `CHALLENGE_PARAM = 'desafio'`. O Encontro estende este código.
- `frontend/src/lib/progress.js`: palavras, melhores resultados, semanas
  (`streakOf`, sequência semanal), `isMastered` (palavra vista em 2 dias),
  `LEVELS` por número de palavras, `BADGES`, `monthSummary`.
- `frontend/src/lib/weekly.js`: música da semana já preparada, com a lista
  `WEEKLY_SONGS` vazia. A fase C é escolher e rever as músicas.
- `frontend/src/lib/dailyStreak.js` + `ChallengeResult.jsx`: mostram «N dias
  seguidos». **Contradiz o conceito: sai na fase A**, fica só a semanal com
  tolerância.
- `ChallengeResult.jsx` diz «Bateste o teu amigo» / «Revanche?». **Muda para a
  linguagem do Encontro** («Perceberam juntos 4 de 8»).
- `challengeCard.js`: `resultCard`, `monthCard`; base para o Histórico e os
  downloads.
- Antes de mudar `LEVELS` e `BADGES`, decidir com o Joaquim: os níveis por
  música substituem os níveis por número de palavras?

## 4. Teste antes de qualquer mecânica nova

Responder por escrito, uma linha cada. Um «não» corta a mecânica.

1. Que objetivo serve? Medido por: desafios feitos por música, resultados
   partilhados, chegadas por um Encontro, regresso na semana seguinte,
   expressões lembradas quando voltam. Nunca tempo na app.
2. Que necessidade serve (competência, autonomia, relação)? Sem ligação = cortar.
3. A pessoa já gosta disto? Se sim, só feedback informativo, nenhuma recompensa
   (sobrejustificação).
4. Usa só dados que a app já tem, sem pedidos novos à IA nem a APIs sem
   aprovação? (O Lyricdle morreu por depender de uma API não aprovada.)
5. **Teste do pousar:** a pessoa pode parar sem sentir que perdeu algo? Se a
   mecânica só funciona porque parar dói, é manipulação: cortar.
6. Compete com outra mecânica pela mesma atenção? Uma mecânica por momento.

## 5. Nunca entra

Sequências diárias, ligas, rankings globais, vidas, tempo limite, moedas,
compras para salvar sequências, notificações a pedir para jogar, mensagens de
culpa («não percas a sequência»), recompensas aleatórias tipo caixa-surpresa,
comparação que deixa alguém em último. «Descobrir o Mundo» (mapa de países) só
se o Joaquim o reabrir.

## 6. Microcopy

Como um amigo que percebe de música, curto e caloroso. Erros dizem o que fazer
a seguir. Exemplos: «Perceberam juntos 4 de 8.» · «Esta volta na próxima
música.» · «Percebeste 12 expressões este mês, em 3 línguas.» Nunca «perdeste»,
«falhaste a sequência», «o teu amigo ganhou».

## Fontes

- Conceito e referências: página de design «Sinfonia: conceito de gamificação»
  (Wordle, Bandle, Spotify Wrapped, Mobbin 859 sequências, Lyricdle, Yu-kai Chou,
  Bjork e Yan 2014, Hadi Mogavi et al. 2022, Kim e Castelli 2021).
- Skill `gamification` (firzus/agent-skills, MIT): processo em 7 passos, catálogo
  de mecânicas, porta ética.
- Skill `gamification-fit` (sorawit-w/agent-skills, MIT): teste do pousar e
  prioridade a recusar mecânicas; ideias adaptadas, texto não copiado.
