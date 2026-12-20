-- 로그인 없이 누를 수 있는 창구(신청·문의·재설정 메일)의 횟수 제한. 서버(service_role)만 쓴다.
create table if not exists public.api_rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (key, window_start)
);
alter table public.api_rate_limits enable row level security;
revoke all on public.api_rate_limits from anon, authenticated;

create or replace function public.api_rate_hit(p_key text, p_limit int)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare v_window timestamptz := date_trunc('hour', now()); v_hits int;
begin
  delete from public.api_rate_limits where window_start < now() - interval '1 day';
  insert into public.api_rate_limits as r (key, window_start, hits) values (p_key, v_window, 1)
    on conflict (key, window_start) do update set hits = r.hits + 1
    returning r.hits into v_hits;
  return v_hits <= p_limit;
end $$;
revoke all on function public.api_rate_hit(text, int) from public, anon, authenticated;
grant execute on function public.api_rate_hit(text, int) to service_role;
