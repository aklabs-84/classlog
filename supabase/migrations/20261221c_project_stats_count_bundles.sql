-- 학교 프로젝트 '결과 요약' 탭: 결과물 건수를 '제출 묶음' 기준으로 센다 (링크·파일·글 낱개로 세던 것을 고침)
-- 같은 submission_group은 1건, 조별 제출(조원 수만큼 복사된 행)은 조·제출 묶음당 1건 (공유 화면과 같은 기준)
-- 대상 함수 4개: get_project_summary_stats / get_project_class_overview / get_project_course_stats / get_project_teacher_stats
-- 학생 수(result_student_count)는 그대로. 되돌리기: supabase/backups/project_stats_before_20261221c.sql
do $m$
declare
  k text := $k$(case when r.is_group_submission and r.group_id is not null then 'g:' || r.group_id::text || ':' || coalesce(r.submission_group::text, r.created_at::text) else 'i:' || coalesce(r.submission_group::text, r.id::text) end)$k$;
  fn text; d text; n text; want int; got int;
begin
  foreach fn in array array['get_project_summary_stats','get_project_class_overview','get_project_course_stats','get_project_teacher_stats'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace='public'::regnamespace and p.proname=fn;
    n := regexp_replace(d, '\(SELECT COUNT\(\*\) FROM public\.student_results r', '(SELECT COUNT(DISTINCT ' || k || ') FROM public.student_results r', 'g');
    n := regexp_replace(n, 'SELECT r\.week_number, COUNT\(\*\)::INT AS cnt', 'SELECT r.week_number, COUNT(DISTINCT ' || k || ')::INT AS cnt', 'g');
    n := regexp_replace(n, 'SELECT sc\.course_id, r\.week_number, COUNT\(\*\)::INT AS cnt', 'SELECT sc.course_id, r.week_number, COUNT(DISTINCT ' || k || ')::INT AS cnt', 'g');
    n := regexp_replace(n, 'COUNT\(\*\)::INT\s+AS result_count', 'COUNT(DISTINCT ' || k || ')::INT AS result_count', 'g');
    want := case when fn = 'get_project_teacher_stats' then 1 else 2 end;
    got := (length(n) - length(replace(n, '''g:'' ||', ''))) / length('''g:'' ||');
    if got <> want then raise exception '% : expected % replacements, got %', fn, want, got; end if;
    execute n;
  end loop;
end $m$;
