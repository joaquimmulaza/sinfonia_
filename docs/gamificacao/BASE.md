# Base de conhecimento: gamificação do Sinfonia

Fonte viva para quem trabalha na gamificação do Sinfonia (pessoas, Claude, Grok).
Atualizar sempre que uma decisão mudar ou uma mecânica for medida. A skill
`.claude/skills/gamificacao-sinfonia` resume as regras; este ficheiro guarda o
porquê, as referências e o registo de decisões.

## 1. O conceito, numa frase

**O jogo é perceber.** Ganhas o que percebes, não pontos. Partilhas sem estragar
a música a ninguém. Voltas porque há uma música nova para perceber, nunca por
medo de perder.

## 2. Princípios (com a evidência por trás)

| Princípio | Porquê | Fonte |
| --- | --- | --- |
| Recuperar em vez de reler | Perguntar a palavra fixa mais do que mostrá-la | Roediger e Karpicke; Bjork e Yan (2014) |
| Espaçar e misturar | Palavras falhadas voltam noutro dia, misturadas com novas | Bjork e Yan (2014) |
| Ouvir mais vezes | 1, 3 e 5 audições: mais audições, mais vocabulário | Pavia, Webb e Faez (2019) |
| Dificuldade boa, não frustração | Duas tentativas e depois o porquê | Bjork e Yan (2014) |
| Competência, autonomia, relação | As três necessidades que sustentam a motivação | Deci e Ryan (SDT) |
| Não recompensar o que já dá gosto | Recompensas esperadas reduzem o gosto (sobrejustificação) | Deci, Koestner e Ryan; Etkin (2016) |
| Chapéu branco primeiro | Sentido, conquista e criatividade fazem voltar por gosto; escassez e medo cansam | Yu-kai Chou, Octalysis |
| O efeito gasta-se | Efeito médio positivo, maior em intervenções curtas, negativo em programas de 1–2 anos | Kim e Castelli (2021) |
| Teste do pousar | Se parar dói, é manipulação | sorawit-w/gamification-fit (MIT) |
| Desenhar para o mês três | Novidade e pausa pós-recompensa: há de haver resposta para ambas | firzus/gamification (MIT); Kivetz et al. (2006) |

## 3. Catálogo de mecânicas e a decisão do Sinfonia

| Mecânica | Decisão | Razão |
| --- | --- | --- |
| Pontos / XP | Não | Aumentam quantidade, não motivação (Mekler et al. 2017) |
| Níveis por música (Ouvi, Percebi, Domino) | Sim, fase A | Mestria visível, ligada a ouvir outra vez |
| Coleção (Caderno de expressões) | Sim, fase A | Conquista + revisão espaçada; ensina de verdade |
| Histórico com download | Sim, fase A | Partilhar quando a pessoa quiser, não só no momento |
| Desafio a amigo (Encontro) | Sim, fase A | Relação, sem vencedor; a peça que leva a app a outros países |
| Sequência semanal com tolerância | Sim, já existe | Ritmo leve; falhar um dia não estraga um hábito (Lally, UCL) |
| Sequência diária | Não, sai na fase A | Ansiedade e desistência depois de a perder (Hadi Mogavi et al. 2022) |
| Emblemas | Só os raros e com sentido | Marcos reais; nunca «entraste na app» (Hamari 2017) |
| Resumo mensal e anual | Sim, fase B | Pessoal, conta uma história, dá para comparar (Wrapped) |
| Música da semana igual para todos | Sim, fase C | Conversa partilhada, como Wordle e Bandle; precisa de curadoria |
| Ligas e rankings globais | Não | Desmotivam quem está em baixo, convidam batota |
| Vidas, tempo limite, moedas | Não | Ansiedade e pressa contra a música |
| Recompensas aleatórias | Não | O mecanismo mais arriscado eticamente |
| Notificações a pedir para jogar | Não | O gatilho do Sinfonia é a música de que se gosta |

## 4. Como medir

Objetivo: mais pessoas a perceber músicas noutra língua e a trazer amigos.

- Desafios feitos por música analisada.
- Resultados partilhados ou descarregados por desafio.
- Pessoas que chegam por um link de Encontro e o terminam.
- Pessoas que voltam na semana seguinte.
- Expressões lembradas quando reaparecem (taxa de acerto à primeira).

Nunca tempo na app. Uma mecânica que não mexe nestes números sai, não se afina
com mais força.

## 5. Mapa do código (main @ 118ff1a)

- `frontend/src/lib/challenge.js`: o desafio (8 perguntas, 3 de sentido, 2 tentativas), sementes, link `?desafio=`.
- `frontend/src/lib/progress.js`: palavras, melhores por música, semanas, emblemas, resumo do mês.
- `frontend/src/lib/weekly.js`: música da semana (lista vazia).
- `frontend/src/lib/challengeCard.js`: cartões de resultado e do mês.
- `frontend/src/components/song/ChallengeView.jsx`, `ChallengeResult.jsx`: ecrãs do desafio.

## 6. Referências

- Webflow, o desenho do Wordle: https://webflow.com/blog/wordle-design
- Berklee Online, Bandle: https://online.berklee.edu/takenote/bandle-creator-johann-levy-on-the-music-quiz-100k-daily-players-love/
- Binghamton University, porque o Wrapped se espalha: https://www.binghamton.edu/news/story/5948/why-spotify-wrapped-goes-viral-every-year
- Mobbin, 859 desenhos de sequências: https://mobbin.com/blog/streaks-are-about-losing-a-study-of-859-streak-designs.md
- Lyricdle, o jogo que morreu por uma API: https://medium.com/@karimkaylani/lyricdle-how-ignoring-the-terms-conditions-killed-my-viral-game-edbe0767ff2
- Yu-kai Chou, chapéu branco e preto: https://yukaichou.com/gamification-examples/white-hat-vs-black-hat-gamification/
- Bjork e Yan (2014): https://bjorklab.psych.ucla.edu/wp-content/uploads/sites/13/2016/04/BjorkYan_IncreasingImportanceOfHowToLearn.pdf
- Pavia, Webb e Faez (2019): https://www.cambridge.org/core/journals/studies-in-second-language-acquisition/article/incidental-vocabulary-learning-through-listening-to-songs/24418DF071558AE40C2D429B6868F8B9
- Hadi Mogavi et al. (2022): https://ar5iv.labs.arxiv.org/html/2203.16175
- Kim e Castelli (2021): https://pmc.ncbi.nlm.nih.gov/articles/PMC8037535
- Skill gamification (firzus, MIT): https://github.com/firzus/agent-skills
- Skill gamification-fit (sorawit-w, MIT): https://github.com/sorawit-w/agent-skills

## 7. Registo de decisões

- 2026-12-13 — Desafio de língua aprovado sem sequências diárias, ligas nem culpa (PR #14).
- 2026-12-13 — «Descobrir o Mundo» fica para depois.
- 2026-12-24 — Conceito «O jogo é perceber» aprovado pelo Joaquim, revisto com o agente de gamificação do Grok. Fase A: Caderno, níveis por música, Histórico com download, Encontro. Fase B: resumo «Percebeste». Fase C: música da semana.
- 2026-12-24 — A sequência diária do PR #45 sai; fica só a semanal com tolerância.
