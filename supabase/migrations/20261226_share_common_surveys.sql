-- 학교 단위·프로젝트 공통 설문(대상 반 없음)을 공유 화면에 포함. 그 반의 응답만 집계, 3명 이상일 때만.
-- 클래스룸 설문(class_id 설문)은 기존처럼 교사가 고른 것만 공개.
create or replace function public._share_common_surveys(p_class_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('form_id', f.id, 'title', f.title, 'phase', f.survey_phase, 'target_class_id', c.id,
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'form_id', q.form_id, 'order_index', q.order_index, 'type', q.type, 'text', q.text, 'options', q.options) order by q.order_index) from public.survey_questions q where q.form_id = f.id), '[]'::jsonb),
    'answers', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'question_id', a.question_id, 'form_id', a.form_id, 'value', a.value))
      from public.survey_answers a join public.survey_responses r on r.id = a.response_id where a.form_id = f.id and r.class_id = c.id), '[]'::jsonb),
    'response_count', k.n) order by f.created_at), '[]'::jsonb)
  from public.classes c
  join public.school_projects sp on sp.id = c.school_project_id
  join public.survey_forms f on (f.school_project_id = sp.id or f.school_project_id = sp.parent_project_id)
    and f.target_class_id is null and (f.school_id is null or f.school_id = c.school_project_id)
  cross join lateral (select count(*) n from public.survey_responses r where r.form_id = f.id and r.class_id = c.id) k
  where c.id = p_class_id and k.n >= 3 and f.id is distinct from c.shared_survey_form_id;
$f$;
revoke all on function public._share_common_surveys(uuid) from public, anon, authenticated;

-- 기존 공유 함수 2개는 설문 목록 끝에 공통 설문만 덧붙인다 (찾는 글귀가 없으면 중단)
do $m$
declare d text; old text;
begin
  d := pg_get_functiondef('public._share_class_payload(uuid,integer,integer,boolean)'::regprocedure);
  old := $q$>= 3), '[]'::jsonb)$q$;
  if (length(d) - length(replace(d, old, ''))) / length(old) <> 1 then raise exception 'payload pattern'; end if;
  execute replace(d, old, old || $q$ || public._share_common_surveys(p_class_id)$q$);

  d := pg_get_functiondef('public.share_project_overview(text)'::regprocedure);
  old := $q$where f.id = any(v_fids)), '[]'::jsonb)$q$;
  if (length(d) - length(replace(d, old, ''))) / length(old) <> 1 then raise exception 'overview pattern'; end if;
  execute replace(d, old, old || $q$ || coalesce((select jsonb_agg(x.o) from unnest(v_cids) cid, jsonb_array_elements(public._share_common_surveys(cid)) x(o)), '[]'::jsonb)$q$);
end $m$;
