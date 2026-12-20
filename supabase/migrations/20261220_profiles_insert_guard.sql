-- 보안 점검 ① (2026-12-20): 프로필을 "처음 만들 때" 관리자·요금제 칸을 스스로 채울 수 있던 문제
-- 상태: 2026-12-20 실제 DB에 적용함 (캡틴 결재)

-- 1) 만들 때: 로그인 사용자가 직접 만드는 행은 민감한 칸을 무조건 기본값으로 되돌린다
--    (가입 때 자동 생성 handle_new_user 와 서버 관리자 열쇠는 role 이 달라 영향 없음)
create or replace function public.guard_profile_insert()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if coalesce(current_setting('role', true), '') not in ('authenticated', 'anon') then
    return new;
  end if;
  new.is_admin := false;
  new.is_school_admin := false;
  new.role := 'teacher';
  new.plan := 'free';
  new.is_approved := true;
  new.beta_expires_at := null;
  new.project_pro_until := null;
  new.last_paid_at := null;
  new.referred_by := null;
  new.ai_daily_count := 0;
  new.ai_monthly_count := 0;
  new.ai_monthly_credits := 0;
  new.ai_monthly_cost_usd := 0;
  new.ai_monthly_reset := '';
  new.instructor_checklist := '{}'::jsonb;
  new.instructor_note := null;
  new.instructor_checklist_source := '{}'::jsonb;
  new.instructor_checklist_evidence := '{}'::jsonb;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_insert on public.profiles;
create trigger trg_guard_profile_insert
  before insert on public.profiles
  for each row execute function public.guard_profile_insert();

-- 2) 익명 손님(화이트보드 학생 입장 등)은 프로필을 만들 수 없다
drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile" on public.profiles
  for insert to authenticated
  with check (
    auth.uid() = id
    and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
  );

-- 3) 고칠 때: 빠져 있던 칸(학교 관리자, AI 사용량)도 본인이 못 바꾸게 한다
--    (AI 사용량은 api/gemini.ts 가 서버 열쇠로만 바꾼다)
create or replace function public.guard_profile_update_extra()
returns trigger
language plpgsql
set search_path to 'public'  -- is_admin()이 profiles를 이름만으로 찾으므로 필요
as $$
begin
  if coalesce(current_setting('role', true), '') not in ('authenticated', 'anon')
     or coalesce(current_setting('app.bypass_profile_guard', true), '') = 'true'
     or public.is_admin() then
    return new;
  end if;
  if new.is_school_admin is distinct from old.is_school_admin
     or new.ai_daily_count is distinct from old.ai_daily_count
     or new.ai_monthly_count is distinct from old.ai_monthly_count
     or new.ai_monthly_credits is distinct from old.ai_monthly_credits
     or new.ai_monthly_cost_usd is distinct from old.ai_monthly_cost_usd
     or new.ai_monthly_reset is distinct from old.ai_monthly_reset then
    raise exception '이 항목은 관리자만 변경할 수 있습니다.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_update_extra on public.profiles;
create trigger trg_guard_profile_update_extra
  before update on public.profiles
  for each row execute function public.guard_profile_update_extra();
