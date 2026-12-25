# Medição de sucesso do Sinfonia

Desenho aprovado pelo Joaquim a 25 dez 2026, depois de um debate com o Gemini e o ChatGPT. A página do desenho, com fontes, está em https://claude.ai/artifact/XVtaNe3Sz5sDfvv3k9dQrE.

## O que se mede

**Número principal:** telemóveis que percebem pelo menos 1 música por semana (`musica_percebida` com `primeira_da_semana=sim`, somado por semana).

Música percebida quer dizer: fez o desafio dessa música, ou ficou pelo menos 1 minuto na letra e chegou ao último verso.

Números de apoio, sempre por telemóvel e nunca tempo na app:

| Número | Como se calcula |
| --- | --- |
| Chegada | `primeira_visita` por dia e por `origem`; `convite_aberto` |
| Segunda música | telemóveis novos com uma segunda `musica_percebida` nos 7 dias seguintes (aproximado pelas somas semanais) |
| Regresso | `regresso` `semana=1` e `semana=2` divididos por `primeira_visita` da semana certa, separados por `instalada` |
| Profundidade | `musica_percebida` ÷ `semana_ativa`, por semana |
| A letra chega | `letra_mostrada` ÷ `musica_pedida`, por `como`; `espera` em faixas; `musica_nao_encontrada` por `motivo` |
| Convites e Caderno | `convite_criado` → `convite_aberto` → `convite_feito`; `expressao_revista` `certa=sim` ÷ total |

## Como funciona, sem dados pessoais

- O telemóvel guarda em `sinfonia:medicao:v1` o dia da primeira visita e as marcas «já contei hoje / esta semana». Isso nunca sai do telemóvel.
- Só viaja o nome do evento com valores da lista (`frontend/src/lib/metrics.js` e `backend/app/services/metrics.py`, que têm de ser iguais; há um teste que confirma). Sem identificador, sem data exata, sem música e sem texto escrito pela pessoa.
- `POST /api/m` aceita só pedidos do site do Sinfonia (lista `CORS_ORIGINS`), no máximo 20 eventos, e soma +1 a uma linha por dia (UTC), evento e valores, com a função `metric_increment`. Não guarda linhas por pessoa, não guarda o IP e não escreve registos.
- **Ligado por omissão**, com o interruptor «Ajudar a melhorar o Sinfonia» no fim do ecrã inicial e um aviso único depois da primeira música percebida («Entendi» / «Desligar»). Desligado: nada é enviado e as marcas são apagadas; fica só a escolha.

### Limites conhecidos

- A mesma pessoa em dois telemóveis conta duas vezes; apagar os dados do navegador conta como telemóvel novo.
- No Safari do iPhone, sem a app instalada, os dados do site apagam-se ao fim de 7 dias de uso do Safari sem visitar o Sinfonia (WebKit, 2020). Por isso `primeira_visita` e `regresso` levam `instalada`, e o regresso lê-se sobretudo na app instalada e no Android.
- No dia em que isto for publicado, quem já usava a app conta uma `primeira_visita`.
- As respostas de `/api/search` e `/api/lyrics` ficam na cache da Vercel, por isso os pedidos e as letras contam-se no telemóvel e não no servidor.

## Instalar (só com o sim do Joaquim)

1. Correr `backend/sql/metric_daily.sql` no editor SQL do Supabase.
2. Juntar o PR. A API já tem `SUPABASE_URL` e `SUPABASE_SERVICE_KEY`; sem a tabela, os pedidos a `/api/m` não somam nada e não dão erro à app.
3. Opcional: uma regra na firewall da Vercel para `/api/m`, como a das rotas do Gemini.

## Consultas para o editor SQL

```sql
-- Número principal, por semana
select week, count from metric_weekly
where event = 'musica_percebida' and props like '%primeira_da_semana=sim%'
order by week desc;

-- Regresso na semana 1, por app instalada ou navegador
select week, props, count from metric_weekly where event = 'regresso' order by week desc;

-- A letra chega: pedidos e letras mostradas, por método
select week, event, props, count from metric_weekly
where event in ('musica_pedida', 'letra_mostrada', 'musica_nao_encontrada')
order by week desc, event;
```

Sem metas nas primeiras 4 semanas. Depois, uma vez por mês, uma decisão por número.
