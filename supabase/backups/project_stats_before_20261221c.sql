-- 20261221c_project_stats_count_bundles.sql 되돌리기: 4개 함수의 '제출 묶음 세기'를 다시 낱개 행 세기로 돌린다
do $m$
declare
  k text := $k$(case when r.is_group_submission and r.group_id is not null then 'g:' || r.group_id::text || ':' || coalesce(r.submission_group::text, r.created_at::text) else 'i:' || coalesce(r.submission_group::text, r.id::text) end)$k$;
  fn text; d text; n text;
begin
  foreach fn in array array['get_project_summary_stats','get_project_class_overview','get_project_course_stats','get_project_teacher_stats'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace='public'::regnamespace and p.proname=fn;
    n := replace(d, 'COUNT(DISTINCT ' || k || ')', 'COUNT(*)');
    if n = d then raise exception '% : nothing to revert', fn; end if;
    execute n;
  end loop;
end $m$;
