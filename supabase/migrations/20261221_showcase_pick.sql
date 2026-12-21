-- 발표회 대표작 고정: 선생님이 사람(조)마다 발표회에 보일 제출 1건을 직접 지정한다.
-- 지정이 없으면 기존처럼 가장 마지막 제출이 자동으로 보인다.
-- 비용: 이미 내려받는 결과 행에 true/false 1칸이 더해질 뿐 (새 호출·실시간 연결 없음)
-- 보안: 학생은 student_results 수정 권한이 없고(RLS), 함수는 SECURITY INVOKER라 선생님 권한 안에서만 동작한다.

alter table public.student_results add column if not exists showcase_pick boolean not null default false;

create or replace function public.set_showcase_pick(p_result_id uuid, p_on boolean)
returns void
language plpgsql
security invoker
set search_path to ''
as $fn$
declare r record;
begin
  select id, student_id, group_id, is_group_submission, submission_group
    into r from public.student_results where id = p_result_id;
  if not found then raise exception 'RESULT_NOT_FOUND'; end if;

  if p_on then
    -- 같은 사람(또는 같은 조)의 이전 지정은 풀어서 항상 1건만 남긴다
    if coalesce(r.is_group_submission, false) and r.group_id is not null then
      update public.student_results set showcase_pick = false
        where group_id = r.group_id and coalesce(is_group_submission, false) and showcase_pick;
    else
      update public.student_results set showcase_pick = false
        where student_id = r.student_id and not coalesce(is_group_submission, false) and showcase_pick;
    end if;
  end if;

  -- 같이 낸 묶음(조원 행 포함) 전체에 적용
  update public.student_results set showcase_pick = p_on
    where id = r.id or (r.submission_group is not null and submission_group = r.submission_group);
end $fn$;

revoke all on function public.set_showcase_pick(uuid, boolean) from public, anon;
grant execute on function public.set_showcase_pick(uuid, boolean) to authenticated;

-- 공유 페이지 함수(_share_class_payload)의 'results' 항목에 한 칸 추가 (이미 적용 완료):
--   'display_name', r.display_name  →  'display_name', r.display_name, 'showcase_pick', r.showcase_pick
-- 학교 프로젝트 공유(share_project_class_data)도 이 함수를 거치므로 같이 반영된다.
