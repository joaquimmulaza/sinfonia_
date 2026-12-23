-- Traduções e significados pedidos ao Gemini, por música e idioma.
-- Executa uma vez no editor SQL do projeto Supabase (depois de lyrics_cache.sql).
create table if not exists public.analysis_cache (
    track_key text not null,
    lang text not null,
    translation jsonb,
    meaning jsonb,
    expressions jsonb not null default '[]'::jsonb,
    translation_same_language boolean,
    meaning_same_language boolean,
    same_language boolean,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key (track_key, lang)
);

alter table public.analysis_cache enable row level security;
-- Sem políticas de propósito: só a API com service_role.