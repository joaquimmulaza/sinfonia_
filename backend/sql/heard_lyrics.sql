-- Sinfonia's own lyrics: what Gemini wrote down while listening to a public YouTube video.
-- Run once in the Supabase SQL editor of the project the API uses (SUPABASE_URL).
-- Only the API writes and reads it, with the service key; row level security keeps everyone else out.
create table if not exists public.heard_lyrics (
    video_id text primary key check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
    title text not null default '',
    artist text not null default '',
    synced boolean not null default true,
    lines jsonb not null,
    created_at timestamptz not null default now()
);

alter table public.heard_lyrics enable row level security;
-- No policies on purpose: the anon and authenticated roles get nothing.
