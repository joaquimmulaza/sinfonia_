-- Success measurement: one row per day, event and values, with a count. No id, no IP, nothing about a person.
-- Run once in the Supabase project's SQL editor (only with Joaquim's yes). Design: docs/medicao/README.md.
create table if not exists public.metric_daily (
    day date not null,
    event text not null,
    props text not null default '',
    count bigint not null default 0,
    primary key (day, event, props)
);

alter table public.metric_daily enable row level security;
-- No policies on purpose: only the API, with service_role, writes and reads.

-- Adds +1 to the row in one step, so two phones at the same moment don't lose a count.
create or replace function public.metric_increment(p_day date, p_event text, p_props text)
returns void
language sql
security definer
set search_path = public
as $$
    insert into public.metric_daily (day, event, props, count)
    values (p_day, p_event, coalesce(p_props, ''), 1)
    on conflict (day, event, props) do update set count = public.metric_daily.count + 1;
$$;

revoke all on function public.metric_increment(date, text, text) from public, anon, authenticated;
grant execute on function public.metric_increment(date, text, text) to service_role;

-- For reading: weekly sums, with counts under 5 shown as '<5' so nobody stands out in a small group.
create or replace view public.metric_weekly
with (security_invoker = true)
as
select
    date_trunc('week', day)::date as week,
    event,
    props,
    case when sum(count) < 5 then '<5' else sum(count)::text end as count
from public.metric_daily
group by 1, 2, 3;

revoke all on public.metric_weekly from anon, authenticated;
