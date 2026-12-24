# Extensão Sinfonia para o browser

Deteta a música que estás a ouvir e avisa quando há letra e significado no Sinfonia. Um clique na notificação abre a música.

**É grátis e não precisa de Spotify Premium**, nem de conta ou chave de API.

Funciona no Chrome, Brave, Edge e Arc, com:

- YouTube
- YouTube Music
- Spotify Web (também na conta grátis)
- Apple Music Web
- SoundCloud

## Instalar em 30 segundos

1. Descarrega [`sinfonia-extension.zip`](https://sinfonia-six.vercel.app/sinfonia-extension.zip) e extrai-o para uma pasta que não vás apagar.
2. Abre `chrome://extensions` (ou `brave://extensions`, `edge://extensions`, `arc://extensions`).
3. Liga o **Modo de programador**.
4. Carrega em **Carregar expandida** (*Load unpacked*) e escolhe a pasta `sinfonia-extension`.

Põe uma música a tocar. A notificação aparece uns segundos depois. Se não aparecer, abre a extensão e carrega em **Testar notificação**: se também não vires essa, as notificações do browser estão desligadas no sistema (Windows: Definições > Sistema > Notificações; macOS: Definições do Sistema > Notificações).

Quem tem o repositório pode escolher diretamente a pasta `extension/` no passo 4.

## O que podes mudar

Carrega no ícone da extensão para:

- ligar ou desligar a deteção;
- escolher em que sites funciona;
- ativar o **modo discreto**: sem notificações, só um sinal amarelo no ícone.

## Como decide

- Espera cerca de 6 segundos na mesma música, para não avisar quando estás a saltar faixas.
- Ignora anúncios, Shorts, diretos, podcasts, vídeos com menos de 45 segundos ou mais de 15 minutos e vídeos do YouTube que não parecem música.
- Procura a música em `GET /api/search` e só avisa se o artista e o título coincidirem.
- Não repete a mesma música durante 6 horas, mesmo que a oiças noutro site.
- No YouTube e no YouTube Music abre `/?song=<id do vídeo>`; nos outros sites abre `/?q=<artista e título>`.

## Privacidade

A extensão só corre nos cinco sites acima. Envia ao Sinfonia apenas o artista e o título da música a tocar, sem cookies nem identificadores. As definições e as músicas recentes ficam no teu browser.

## Desenvolver

Não há dependências para instalar (Node 20 ou mais recente):

```bash
cd extension
npm test        # leitura de títulos, deduplicação e conteúdo do zip
npm run build   # gera frontend/public/sinfonia-extension.zip
```

O zip fica no repositório porque a Vercel publica só a pasta `frontend/`. Depois de mudar a extensão, corre `npm run build` e faz commit do zip; um teste falha se ficar desatualizado.

| Ficheiro | O que faz |
|---|---|
| `content.js` | Lê o que a página está a tocar (`navigator.mediaSession` e, como reserva, o HTML de cada site) |
| `lib/track.js` | Transforma isso em artista e título, ou decide ignorar |
| `lib/detector.js` | Decide quando avisar: repetições, definições, novas tentativas |
| `background.js` | Liga o detetor ao Chrome |
