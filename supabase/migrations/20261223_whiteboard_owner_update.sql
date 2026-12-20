-- 보안 점검 보통·낮음 1단계(2026-12-20). 아직 적용 전 — 캡틴 결재 뒤 적용.
-- ① 보드 정보(제목·주인·공유 여부)는 주인만 고친다. 그림(board_objects) 편집 규칙은 그대로.
alter policy whiteboard_update on public.whiteboards
  using (auth.uid() = created_by)
  with check (auth.uid() = created_by);
-- ② 수업 방 보드를 공유를 꺼도 누구나 읽던 규칙 삭제.
--    공유 켠 보드·내 보드 읽기는 whiteboard_select 가 그대로 담당한다.
drop policy if exists "Anyone can read public boards" on public.whiteboards;
