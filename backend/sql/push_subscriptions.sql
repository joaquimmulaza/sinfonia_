-- Subscrições Web Push por ligação Spotify.
-- Executa uma vez no editor SQL do Supabase (depois de spotify_connections.sql).
create table if not exists public.push_subscriptions (
    id bigserial primary key,
    connection_id text not null references public.spotify_connections (connection_id) on delete cascade,
    endpoint text unique not null,
    p256dh text not null,
    auth text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_connection_id_idx
    on public.push_subscriptions (connection_id);

alter table public.push_subscriptions enable row level security;
-- Sem políticas de propósito: só a API com service_role.