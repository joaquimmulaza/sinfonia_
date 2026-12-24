-- Ligações Spotify (OAuth) para detetar música a tocar e enviar notificações push.
-- Executa uma vez no editor SQL do projeto Supabase usado pela API (SUPABASE_URL).
-- Só a API lê e escreve, com a chave service_role; RLS sem políticas mantém o resto de fora.
create table if not exists public.spotify_connections (
    connection_id text primary key,
    spotify_user_id text not null,
    display_name text,
    refresh_token_enc text not null,
    language text not null default 'Portuguese',
    notifications_enabled boolean not null default true,
    last_spotify_track_id text,
    last_notified_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

alter table public.spotify_connections enable row level security;
-- Sem políticas de propósito: as funções anon e authenticated não acedem.