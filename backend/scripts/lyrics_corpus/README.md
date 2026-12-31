# Corpus de pesquisa de letras (revisão manual)

Ficheiro: [`queries.json`](queries.json)

Este corpus é **para revisão à mão**. Cada entrada tem:

- `id`: identificador estável
- `query`: o texto que uma pessoa escreveria
- `lang`: língua da consulta (`pt`, `en`, `es`, `fr`, `ko`, `ja`)
- `tags`: etiquetas (`angola`, `collab`, `remix`, `live`, `acoustic`, `accentless`, `hangul`, `romanized`, `kana`, `kanji`, `romaji`)
- `expected.title`, `expected.artist`, `expected.duration_s`: a faixa esperada (duração aproximada)

Não aplicar NFD nem remoção de acentos a texto japonês ou coreano. As consultas `accentless` são só para português, espanhol e francês.

Correr a medição (em sequência, com pausa, a respeitar 429):

```bash
cd backend
python3 scripts/lyrics_corpus/measure.py --base-url http://127.0.0.1:8000 --delay 1.0
```

`--direct` mede também o LRCLIB e as fontes alternativas a partir desta máquina, sem passar pela API.

A qualidade da pesquisa por nome (o que a pessoa vê em `/api/search`) mede-se à parte:

```bash
cd backend
python3 scripts/lyrics_corpus/measure_search.py --base-url https://sinfonia-api.vercel.app --corpus scripts/lyrics_corpus/queries.json --out /tmp/search-before.json
```

Não aplicar NFD a japonês ou coreano. O script lê `X-Search-Upstream-Requests` e `X-Search-Metadata` quando a API os envia.
