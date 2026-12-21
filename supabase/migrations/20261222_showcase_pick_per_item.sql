-- 발표회 대표작 지정을 "제출 묶음 단위"에서 "항목(글·사진·링크·파일) 단위"로 변경 (이미 DB 적용 완료)
-- - 한 사람/조에 1건만 남기던 규칙을 없애고, 여러 항목을 지정할 수 있다
-- - 조별 제출은 조원 수만큼 복제된 같은 항목(같은 제출·종류·내용)에 함께 적용
-- - SECURITY INVOKER 유지: 선생님 권한(RLS) 안에서만 동작, anon 실행 불가
create or replace function public.set_showcase_pick(p_result_id uuid, p_on boolean)
returns void
language plpgsql
security invoker
set search_path to ''
as $fn$
declare r record;
begin
  select id, group_id, is_group_submission, submission_group, result_type,
         coalesce(storage_path, link_url, text_content) as ckey
    into r from public.student_results where id = p_result_id;
  if not found then raise exception 'RESULT_NOT_FOUND'; end if;

  if coalesce(r.is_group_submission, false) and r.group_id is not null and r.submission_group is not null then
    update public.student_results set showcase_pick = p_on
      where id = r.id
         or (group_id = r.group_id and submission_group = r.submission_group
             and result_type is not distinct from r.result_type
             and coalesce(storage_path, link_url, text_content) is not distinct from r.ckey);
  else
    update public.student_results set showcase_pick = p_on where id = r.id;
  end if;
end $fn$;

revoke all on function public.set_showcase_pick(uuid, boolean) from public, anon;
grant execute on function public.set_showcase_pick(uuid, boolean) to authenticated;
