-- Letras resolvidas de qualquer fonte (LRCLIB, Gemini, etc.), partilhadas entre pedidos.
-- Executa uma vez no editor SQL do projeto Supabase usado pela API (SUPABASE_URL).
-- Só a API lê e escreve, com a chave service_role; RLS sem políticas mantém o resto de fora.
create table if not exists public.lyrics_cache (
    track_key text primary key,
    artist text not null default '',
    title text not null default '',
    duration_bucket integer not null default 0,
    video_id text check (video_id is null or video_id ~ '^[A-Za-z0-9_-]{11}$'),
    lrclib_id integer,
    synced_lyrics text,
    plain_lyrics text,
    lines jsonb,
    has_word_timing boolean not null default false,
    source text not null default 'lrclib',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists lyrics_cache_lrclib_id_idx
    on public.lyrics_cache (lrclib_id)
    where lrclib_id is not null;

create unique index if not exists lyrics_cache_video_id_idx
    on public.lyrics_cache (video_id)
    where video_id is not null;

alter table public.lyrics_cache enable row level security;
-- Sem políticas de propósito: as funções anon e authenticated não acedem.