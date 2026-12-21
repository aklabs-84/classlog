-- 변경 전 student_result_delete 원문 (되돌리려면 이 파일을 실행)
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
  delete from public.student_results r where r.student_id = v_sid
    and (p_id is null or r.id = p_id) and (p_group is null or r.submission_group = p_group);
  get diagnostics v_n = row_count;
  return v_n;
end $function$;
