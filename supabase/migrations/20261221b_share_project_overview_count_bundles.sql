-- 학교 프로젝트 공유 화면: 결과물 건수를 '제출 묶음' 기준으로 센다 (링크·파일·글 낱개로 세던 것을 고침)
-- 같은 submission_group은 1건, 조별 제출(조원 수만큼 복사된 행)은 조·제출 묶음당 1건
-- 되돌리기: supabase/backups/share_project_overview_before_20261221.sql 을 실행
do $m$
declare d text; n text; k text;
begin
  d := pg_get_functiondef('public.share_project_overview'::regproc);
  k := $k$(case when r.is_group_submission and r.group_id is not null then 'g:' || r.group_id::text || ':' || coalesce(r.submission_group::text, r.created_at::text) else 'i:' || coalesce(r.submission_group::text, r.id::text) end)$k$;
  n := replace(d, $a$'result_count', (select count(*) from public.student_results r join$a$, $a$'result_count', (select count(distinct $a$ || k || $a$) from public.student_results r join$a$);
  n := replace(n, $a$select r.week_number, count(*)::int cnt$a$, $a$select r.week_number, count(distinct $a$ || k || $a$)::int cnt$a$);
  n := replace(n, $a$'result_count', (select count(*) from public.student_results r where r.student_id = any(v_sids))$a$, $a$'result_count', (select count(distinct $a$ || k || $a$) from public.student_results r where r.student_id = any(v_sids))$a$);
  if n = d then raise exception 'replace failed'; end if;
  if (length(n) - length(replace(n, 'count(distinct', ''))) / length('count(distinct') <> 3 then raise exception 'expected 3 replacements'; end if;
  execute n;
end $m$;
