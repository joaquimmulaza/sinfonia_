# Sinfonia 🎵

Sinfonia é um aplicativo Full Stack de inteligência artificial musical, que além de atuar como um Karaokê com letras sincronizadas, oferece análises profundas, extração de sentimentos e traduções das suas músicas usando a **Google Gemini API**.

## Como funciona

Há três maneiras de escolher a música:

1. **Pesquisar** pelo nome e artista.
2. **Colar um link** de uma música do Spotify ou do Apple Music, ou de um vídeo do YouTube (o título é lido por endpoints públicos: oEmbed no Spotify e no YouTube, iTunes Lookup no Apple Music).
3. **Carregar o ficheiro**: o navegador corta um excerto de 30 s (WAV mono, cerca de 1 MB) e só esse excerto é enviado para o Gemini reconhecer a música.

Depois:

- A letra, com tempos quando existem, vem de uma cascata: cache partilhado (Upstash + Supabase), depois [LRCLIB](https://lrclib.net). Se o LRCLIB não tiver letra sincronizada, o backend tenta, **uma fonte de cada vez**, Musixmatch, YouTube Music, NetEase, Megalobiz e Lrcmux, e só por último o Gemini ouve o áudio. O Genius, só texto sem tempos, fica desligado por omissão. Cada fonte alternativa tem um interruptor (`LYRICS_SOURCE_MUSIXMATCH`, `LYRICS_SOURCE_YTMUSIC`, `LYRICS_SOURCE_NETEASE`, `LYRICS_SOURCE_MEGALOBIZ`, `LYRICS_SOURCE_LRCMUX`, `LYRICS_SOURCE_GENIUS`). A ordem vive em `FALLBACK_SOURCES` e pode ser mudada com `LYRICS_SOURCE_ORDER`.
- O Gemini recebe só o texto da letra e devolve a tradução linha a linha, o significado e as expressões e gírias explicadas.
- Se a letra não existir no LRCLIB, o Gemini ouve a música inteira e transcreve-a (limite de 4 MB por omissão na Vercel).
- Com um link sem letra no LRCLIB, o Gemini ouve o próprio vídeo do YouTube (só vídeos públicos, até 10 minutos). Num link do Spotify, a app procura a mesma música no YouTube primeiro. A letra ouvida fica guardada pelo id do vídeo (tabela `heard_lyrics` no Supabase, se `SUPABASE_URL` e `SUPABASE_SERVICE_KEY` estiverem definidos), e a próxima pessoa recebe-a sem o Gemini ouvir outra vez.
- Toca numa expressão sublinhada para ver o que quer dizer. O modo **Karaoke** mostra a linha cantada com a tradução por baixo; sem ficheiro, um relógio com tocar/pausa e ±0,25 s acompanha a música que estiver a tocar noutro lado.
- A app é uma **PWA**: pode ser instalada, abre offline e guarda as últimas 15 análises para ver sem internet.

## Detetar o que está a tocar

Há duas opções grátis, que não precisam de Spotify Premium, e a ligação ao Spotify. Na app estão em **Detetar o que estás a ouvir**.

| Opção | Onde | Como funciona |
|---|---|---|
| Extensão de browser | Chrome, Brave, Edge e Arc | Deteta a música no YouTube, YouTube Music, Spotify Web, Apple Music Web e SoundCloud, e mostra uma notificação. Ver [`extension/README.md`](extension/README.md). |
| Atalho iOS | iPhone | Abre no Sinfonia o que partilhares do YouTube, Spotify ou Apple Music, ou o que o Shazam reconhecer. |
| Menu Partilhar | Android, com a app instalada | A PWA aparece no menu Partilhar (`share_target`). |
| Spotify + Web Push | Qualquer aparelho | Usa a Web API do Spotify, que pode exigir Premium. |

Endereços que a app aceita:

- `/?song=<número>`: música do LRCLIB (Web Push).
- `/?song=<id do vídeo>`: vídeo do YouTube (extensão).
- `/?q=<texto ou link>`: pesquisa, ou link do YouTube, Spotify ou Apple Music (extensão e atalho).
- `/?title=&text=&url=`: menu Partilhar do Android.

## Estrutura do Projeto

O projeto adota uma arquitetura em pastas separadas para facilitar o desenvolvimento, manutenção e futura implantação.

- `frontend/`: Aplicativo Web em React (criado com Vite e estizado com Tailwind CSS).
- `backend/`: Servidor de API em Python (criado com FastAPI).
- `extension/`: Extensão de browser (Manifest V3, sem dependências).

---

## 🚀 Como Rodar o Projeto

### Pré-requisitos
- [Node.js](https://nodejs.org/) (versão 18+ recomendada)
- [Python](https://www.python.org/) (versão 3.9+ recomendada)
- Chave de API do [Google AI Studio](https://aistudio.google.com/) (Gemini API)

### Passo 1: Configurar a Chave da API

1. Na raiz do projeto (onde está localizado este README), copie o arquivo `.env.example` para criar um `.env`:
   ```bash
   cp .env.example .env
   ```
2. Abra o arquivo `.env` gerado e cole sua chave do Gemini.

### Passo 2: Inicializar o Backend (Python)

Abra um terminal e acesse a pasta `backend/`:

```bash
cd backend
```

Crie e ative um ambiente virtual:
```bash
# Windows
python -m venv venv
venv\Scripts\activate

# macOS/Linux
python -m venv venv
source venv/bin/activate
```

Instale as dependências requeridas:
```bash
pip install -r requirements.txt
```

Inicie o servidor de desenvolvimento:
```bash
uvicorn app.main:app --reload
```
O servidor da API estará rodando em `http://127.0.0.1:8000`.

### Passo 3: Inicializar o Frontend (React)

Abra outro terminal (mantendo o do backend rodando) e vá para a pasta `frontend/`:

```bash
cd frontend
```

Instale as dependências:
```bash
npm install
```

Inicie o ambiente de desenvolvimento do Vite:
```bash
npm run dev
```

Abra o navegador no endereço exibido (geralmente `http://localhost:5173`) e aproveite o Sinfonia!

---

## ⚙️ Variáveis de Ambiente

| Variável | Onde | Para quê | Por omissão |
|---|---|---|---|
| `GEMINI_API_KEY` | `.env` na raiz / ambiente do backend | Chave da Gemini API | — (obrigatória) |
| `GEMINI_MODEL` | ambiente do backend | Modelo do Gemini | `gemini-3.8-flash` |
| `GEMINI_VIDEO_MODELS` | ambiente do backend | Modelos de reserva para ouvir vídeos, separados por vírgulas, usados quando o principal está ocupado | `gemini-3.6-flash,gemini-3.5-flash-lite` |
| `GEMINI_TIMEOUT_SECONDS` | ambiente do backend | Tempo máximo de cada chamada ao Gemini | `120` |
| `GEMINI_THINKING_LEVEL` | ambiente do backend | Quanto o Gemini pensa (`low`, `medium`, `high`) | `low` |
| `YOUTUBE_API_KEY` | ambiente do backend | Chave da YouTube Data API v3, para tocar a música dentro da app (sem ela, só a letra) | — (opcional) |
| `CORS_ORIGINS` | ambiente do backend | Origens autorizadas, separadas por vírgula (ex.: `https://sinfonia.vercel.app`) | `localhost` e `127.0.0.1`, com as portas `:3000`, `:4173`, `:5173` e `:5175` |
| `LRCLIB_BASE_URL` | ambiente do backend | Endereço do LRCLIB | `https://lrclib.net` |
| `SUPABASE_URL` | ambiente do backend | Projeto Supabase para letras ouvidas e cache persistente (L2) | — (opcional) |
| `SUPABASE_SERVICE_KEY` | ambiente do backend | Chave `service_role` do Supabase (só no servidor) | — (opcional) |
| `UPSTASH_REDIS_REST_URL` | ambiente do backend | URL REST do Upstash Redis para cache L1 e limite por IP | — (opcional) |
| `UPSTASH_REDIS_REST_TOKEN` | ambiente do backend | Token do Upstash Redis | — (opcional) |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | ambiente do backend | Credenciais criadas pela integração Upstash na Vercel; usadas em alternativa se `UPSTASH_REDIS_REST_*` não estiver definido | — (opcional) |
| `GEMINI_RATE_LIMIT_MAX` | ambiente do backend | Máximo de pedidos Gemini por IP em cada janela (com Upstash) | `30` |
| `GEMINI_RATE_LIMIT_WINDOW_SECONDS` | ambiente do backend | Duração da janela do limite por IP, em segundos | `60` |
| `LYRICA_API_URL` | ambiente do backend | URL base de uma instância Lyrica (ex. no Render Free) | — (opcional) |
| `LYRICA_TIMEOUT_SECONDS` | ambiente do backend | Tempo máximo por pedido ao Lyrica | `6` |
| `LYRICS_SOURCE_MUSIXMATCH` | ambiente do backend | `on`/`off` para Musixmatch depois do LRCLIB | `on` |
| `LYRICS_SOURCE_YTMUSIC` | ambiente do backend | `on`/`off` para YouTube Music | `on` |
| `LYRICS_SOURCE_NETEASE` | ambiente do backend | `on`/`off` para NetEase | `on` |
| `LYRICS_SOURCE_MEGALOBIZ` | ambiente do backend | `on`/`off` para Megalobiz | `on` |
| `LYRICS_SOURCE_LRCMUX` | ambiente do backend | `on`/`off` para Lrcmux | `on` |
| `LYRICS_SOURCE_GENIUS` | ambiente do backend | `on`/`off` para Genius, só texto sem tempos | `off` |
| `LYRICS_SOURCE_ORDER` | ambiente do backend | Ordem das fontes, separada por vírgulas | `musixmatch,ytmusic,netease,megalobiz,lrcmux,genius` |
| `LYRICS_SOURCE_TIMEOUT_SECONDS` | ambiente do backend | Tempo máximo por fonte alternativa | `4` |
| `SYNCEDLYRICS_ENABLED` | ambiente do backend | Interruptor geral das fontes `syncedlyrics` | `true` |
| `VITE_API_URL` | `frontend/.env` / ambiente do frontend | URL base do backend (sem `/api/...`) | `http://localhost:8000` |
| `VITE_MAX_UPLOAD_MB` | `frontend/.env` / ambiente do frontend | Tamanho máximo do ficheiro enviado inteiro | `4` |

Para o frontend, copie `frontend/.env.example` para `frontend/.env` e ajuste se o backend não estiver em `localhost:8000`.

---

## ☁️ Publicar na Vercel

São dois projetos na Vercel, a partir do mesmo repositório:

1. **Backend**: *Root Directory* = `backend`. A Vercel deteta o FastAPI em `app/main.py`. `backend/vercel.json` dá até 120 s a cada pedido.
   Variáveis: `GEMINI_API_KEY` (obrigatória; basta permissão para `generateContent`, não é preciso ativar a Files API do Gemini), `CORS_ORIGINS` com o endereço do frontend e, para tocar a música, `YOUTUBE_API_KEY`.
2. **Frontend**: *Root Directory* = `frontend`. A Vercel deteta o Vite e publica `dist/`.
   Variável: `VITE_API_URL` com o endereço do backend.

Limites a ter em conta:

- A Vercel aceita cerca de 4,5 MB por pedido. O reconhecimento envia só um excerto de 30 s, por isso cabe. A transcrição da música inteira só funciona com ficheiros até `VITE_MAX_UPLOAD_MB`.
- Os endpoints que chamam o Gemini podem usar limite por IP via Upstash (`UPSTASH_REDIS_REST_*` ou `KV_REST_API_*` da integração Marketplace, e `GEMINI_RATE_LIMIT_*`). Sem Redis configurado, não há limite na API — convém também uma regra no Firewall da Vercel antes de divulgar o endereço.
- Para guardar letras e traduções entre utilizadores, cria no Supabase as tabelas `heard_lyrics`, `lyrics_cache` e `analysis_cache` (ficheiros em `backend/sql/`) e define `SUPABASE_URL` + `SUPABASE_SERVICE_KEY`.
- O LRCLIB é gratuito e não pede chave, mas as letras são enviadas pela comunidade; confirma os direitos antes de uso comercial.

### Lyrica no Render (opcional)

1. Cria um **Web Service** no [Render](https://render.com) a partir de uma imagem ou repositório do Lyrica (porta definida pela app; expõe `GET /lyrics/?artist=...&song=...`).
2. Define `LYRICA_API_URL` no backend Vercel com o URL público (`https://….onrender.com`, sem barra final).
3. No plano Free o serviço adormece após ~15 min sem tráfego: um cron externo (ex. [cron-job.org](https://cron-job.org)) ou um ping Vercel Cron a `/lyrics/?artist=test&song=test` a cada 10–14 min mantém-o acordado.

---

## 🧪 Testes

### Testes do Backend (Pytest)
No diretório `backend`, com o ambiente virtual ativado:
```bash
pytest tests/
```

### Testes do Frontend (Vitest)
No diretório `frontend`:
```bash
npm run test
```

### Testes da Extensão
No diretório `extension` (Node 20+):
```bash
npm test
```
