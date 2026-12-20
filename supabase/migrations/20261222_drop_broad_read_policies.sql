-- 보안 점검 ②(2단계, 2026-12-20). teacher_cards 를 쓰는 화면을 배포한 뒤 적용.
-- 남는 것: profiles 는 본인·관리자만 조회, access_requests 는 관리자만 조회·변경(제출은 누구나).
drop policy if exists "Enable read access to school info for authenticated users" on public.profiles;
drop policy if exists "authenticated users can read profiles" on public.profiles;
drop policy if exists "Authenticated users can view requests" on public.access_requests;
drop policy if exists "Authenticated users can update requests" on public.access_requests;
