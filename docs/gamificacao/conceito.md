# Sinfonia: conceito de gamificação «O jogo é perceber»

Texto completo da página de design aprovada pelo Joaquim a 24 de dezembro de 2026 (12:54 UTC), A página original está pública em https://claude.ai/artifact/Y86FSYn9bUiJ8SLRLqoBXx. A mesma página está em `conceito.html` (abre no navegador, cores e cartões como na original). As referências, o contexto e as boas práticas estão em `BASE.md`; as regras para quem programa estão na skill `.claude/skills/gamificacao-sinfonia/SKILL.md`.

Ramo de trabalho: `claude/gamificacao-fase-a` (a partir de `main` @ 118ff1a). Nada vai para `main` nem é publicado sem o sim do Joaquim.

## A ideia

Cada música que percebes deixa-te expressões guardadas, um resultado para mostrar e uma razão para voltar na semana seguinte. Sem pontos vazios, sem culpa e sem sequências diárias.

Em três frases:

- Ganhas o que percebes, não pontos.
- Partilhas sem estragar a música a ninguém.
- Voltas porque há uma música nova para perceber, nunca por medo de perder.

Parte do desafio de língua que já está em produção e acrescenta quatro peças: o Caderno, os níveis por música, o Histórico com download e o Encontro, que leva o Sinfonia a amigos noutros países.

## O ciclo, numa visita

1. **Ouvir:** a letra, a tradução e o sentido, como hoje. O desafio nunca interrompe a primeira audição.
2. **Desafio:** 8 perguntas, 5 de «Ouvir» e 3 de «Perceber». Duas tentativas e depois o porquê.
3. **Perceber o trocadilho:** o pico. A expressão certa entra a amarelo e vai para o Caderno.
4. **Mostrar:** grelha que não estraga a resposta, ou um Encontro com um amigo.
5. **Voltar:** a semana conta, as expressões falhadas regressam noutra música.

## As seis peças

### 1. Caderno de expressões (fase A)

Cada expressão que acertas no «Perceber» fica guardada com o verso de onde veio e a tradução, agrupada por língua e por artista. As que falhaste voltam noutro desafio, noutro dia, misturadas com novas. É a peça que ensina de verdade e a que dá vontade de completar.

Ecrã: cartão «O teu caderno» com a contagem (ex.: «42 expressões · 3 línguas»), filtros em pílula (Todas, uma por língua, «A rever»), e uma linha por expressão: a expressão a negrito, o sentido em Instrument Serif azul (#29C5F6), e por baixo a música e «percebida à primeira» ou «Volta na próxima música» (amarelo #FFE45C).

Porquê: recuperar ensina mais do que reler, e espaçar e misturar fixa o vocabulário (Bjork e Yan, 2014). Uma coleção que cresce é conquista, um impulso que faz voltar por gosto (Yu-kai Chou).

### 2. Três níveis por música, em vez de pontos (fase A)

- **Ouvi:** fizeste o desafio. Marca: forma laranja cheia, forma azul só em contorno.
- **Percebi:** 6 de 8 ou mais. Marca: as duas formas cheias.
- **Domino:** 8 de 8 outra vez, noutro dia, com outras palavras quando a letra tem palavras suficientes; numa letra curta, as mesmas perguntas noutro dia contam. Marca: o Encontro completo, com o cruzamento amarelo, e um contorno amarelo no cartão.

O nível aparece na música guardada, como um pequeno Encontro que se vai completando.

Porquê: competência visível sem tabela de pontos. Repetir a música com outras perguntas é ouvi-la outra vez, e ouvir mais vezes dá mais vocabulário (Pavia, Webb e Faez, 2019).

### 3. Encontro: troca de músicas entre duas línguas (fase A, a peça que espalha a app)

Desafias um amigo com uma música na tua língua. Ele responde com uma na dele. No fim, o cartão mostra as duas grelhas a sobrepor-se como o logótipo: a tua em laranja, a dele em azul, e a amarelo as perguntas que os dois perceberam. É o link de desafio que já existe, com resposta. Funciona sem contas nem servidor: a grelha de quem desafia vai dentro do próprio link, e o amigo recebe o cartão duplo assim que acaba, pronto a partilhar ou descarregar.

Cartão (1080 × 1350): título com os dois nomes e cidades, três linhas de 8 quadrados (Tu a laranja, Amigo a azul, Juntos a amarelo; falhas em contorno), e «Perceberam juntos 4 de 8.» em Instrument Serif azul. Sem a letra no cartão: só a grelha e o nome da música.

Porquê: o que faz partilhar é falar de ti e comparar com amigos (Spotify Wrapped, Binghamton University 2025), e a grelha que não estraga espalhou o Wordle. Aqui a comparação é um encontro, não uma liga: relação, sem vencedor.

### 4. Histórico de desafios, com download (fase A, ideia do Grok)

Cada desafio feito fica guardado, com o cartão do resultado sempre à mão e um botão «Descarregar imagem» em Story (9:16) e Feed (4:5). Hoje o cartão só existe nos segundos a seguir ao jogo. Fica a um toque discreto, junto ao Caderno, sem encher a entrada da música.

Porquê: quem quer partilhar nem sempre o faz no momento. Guardado no telemóvel, sem contas, e compatível com as jogadas antigas.

### 5. Resumo «Percebeste», mensal e anual (fase B)

O resumo mensal passa a cartão de stories: quantas expressões, em quantas línguas, a expressão do mês e a música que mais percebeste. Em dezembro, o ano em versos. Usa o motor dos cartões de partilha.

Porquê: o Wrapped espalha-se por ser pessoal, contar uma história no tempo e criar expectativa (Binghamton University, 2025).

### 6. Música da semana, igual para todos (fase C)

Uma música escolhida à mão, com o mesmo desafio para toda a gente, como o Wordle e o Bandle. Dá conversa («viste o trocadilho do refrão?») e dá sentido à sequência semanal que já existe. Fica para depois porque precisa de alguém a escolher e a rever uma música por semana (o Bandle vive disso, feito à mão; Berklee, 2025).

## O que fica de fora, de propósito

Sequências diárias, ligas, rankings globais, vidas, tempo limite, moedas, compras para salvar sequências, notificações a pedir para jogar e mensagens de culpa. No Duolingo levaram a jogar só pelos pontos, à ansiedade e a desistir depois de perder a sequência (Hadi Mogavi et al., 2022). O efeito da gamificação cai em programas longos (Kim e Castelli, 2021), e medir pode tirar o gosto a algo de que já se gosta (Etkin, 2016).

O Grok avisou que o resultado do desafio mostrava «N dias seguidos». Confirmado no código e retirado no commit 2ad4ad1: fica só a sequência semanal com tolerância.

«Descobrir o Mundo» também fica fora: o Joaquim deixou-o para depois a 13 de dezembro.

## Como medimos

Em quantas músicas a pessoa faz o desafio, quantos resultados são partilhados, quantas pessoas chegam por um Encontro, quantas voltam na semana seguinte e quantas expressões são lembradas quando regressam. Não medimos tempo na app. Tudo usa dados que a app já tem, sem pedidos novos à IA.

## Marca e movimento (resumo)

Cores: Noite #101233, Palco #1A1D4A, Palco 2 #23275C, Névoa #B8BEDD, Linha #2A2E66, laranja #FF6A4D, azul #29C5F6, amarelo #FFE45C, texto sobre laranja #1B0A05. Letras: Outfit e Instrument Serif. Ícones próprios e Phosphor, nunca Lucide. Logótipo e formas Encontro só com os ficheiros e caminhos oficiais, nunca redesenhados. Movimento discreto: curva cubic-bezier(.23,1,.32,1) a 160/250/400 ms, e só desvanecer com movimento reduzido. Contraste WCAG verificado em todo o texto. Detalhe completo na nota Jetpost da identidade visual e no DESIGN.md.

## Estado no ramo `claude/gamificacao-fase-a`

| Peça | Estado | Commits |
| --- | --- | --- |
| Tirar «dias seguidos» e o tom de «bater» | Feito | 2ad4ad1 |
| Encontro (grelha no link `g`, cartão duplo, «Perceberam juntos») | Feito | 09656f4, 1f16680 |
| Resposta com música na tua língua (`rt` no link) | Feito | 76d1a8a |
| Níveis Ouvi/Percebi/Domino e Caderno | Feito | efd6c32 |
| Revisão rápida no Caderno («A rever») | Feito | 96e96e7 |
| Resumo «Percebeste» mensal e anual | Feito | 9564705 |
| Histórico com download (A4): «Os teus desafios» no Início, Story 9:16 e Feed 4:5 | Feito | 54c07e4 |
| Música da semana (fase C) | Mecanismo existe (`weekly.js`), falta a lista de músicas do Joaquim | |

Regras tal como estão no código (`frontend/src/lib/progress.js`): Percebi quando um desafio da música tem 75 % ou mais certas; Domino quando há um desafio perfeito num dia posterior a um desafio com 75 % ou mais. Testes: `npx vitest run` (240 a passar), `npx eslint src` limpo, `npx vite build` passa.
