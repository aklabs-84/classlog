-- 보안 점검 ②(1단계) + ③ (2026-12-20)

-- ② 다른 선생님은 "이름표"만 보는 창. 읽기 전용, 익명(학생) 로그인 제외.
--    일부러 security_invoker 를 끈다: profiles 잠금을 지나 아래 6칸만 보여 주기 위해서다.
create view public.teacher_cards as
  select id, full_name, nickname, avatar_url, school_code, role
  from public.profiles
  where auth.uid() is not null
    and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false;

revoke all on public.teacher_cards from public, anon, authenticated;
grant select on public.teacher_cards to authenticated;

-- ③ 앱에서 직접 부를 일이 없는 함수는 실행 권한 회수 (DB 안의 트리거·예약 작업은 그대로 작동)
revoke execute on function public.submit_as_group(uuid, uuid, integer, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.end_board_session(uuid) from public, anon, authenticated;
revoke execute on function public.notify_admins(text, text, text, text) from public, anon, authenticated;

-- ③ 마지막 접속 시각은 관리자만
create or replace function public.get_teacher_last_logins()
 returns table(id uuid, last_sign_in_at timestamp with time zone)
 language sql
 security definer
 set search_path to ''
as $function$
  select au.id, au.last_sign_in_at
  from auth.users au
  inner join public.profiles p on p.id = au.id
  where p.is_admin = false
    -- is_admin() 은 search_path 가 빈 함수 안에서 실패하므로 직접 확인한다
    and exists (select 1 from public.profiles a where a.id = auth.uid() and a.is_admin = true);
$function$;

revoke execute on function public.get_teacher_last_logins() from public, anon;
grant execute on function public.get_teacher_last_logins() to authenticated;

notify pgrst, 'reload schema';
