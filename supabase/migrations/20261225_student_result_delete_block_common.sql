-- 이름만 받기(공통 수업)로 입장한 학생은 제출한 결과를 직접 삭제할 수 없게 한다 (수정은 가능)
-- PIN이 없어 다른 친구 이름으로 들어가 지울 수 있는 위험을 막기 위함. 선생님 화면의 삭제는 그대로.
-- 되돌리기: supabase/backups/student_result_delete_before_20261225.sql 을 실행
CREATE OR REPLACE FUNCTION public.student_result_delete(p_token uuid, p_id uuid, p_group uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_sid uuid; v_n int;
begin
  v_sid := public._student_from_token(p_token);
  if v_sid is null then raise exception 'STUDENT_TOKEN_INVALID'; end if;
  if p_id is null and p_group is null then raise exception 'NO_TARGET'; end if;
  if exists (select 1 from public.students s where s.id = v_sid and s.registered_via = 'common') then
    raise exception 'DELETE_NOT_ALLOWED';
  end if;
  delete from public.student_results r where r.student_id = v_sid
    and (p_id is null or r.id = p_id) and (p_group is null or r.submission_group = p_group);
  get diagnostics v_n = row_count;
  return v_n;
end $function$;
