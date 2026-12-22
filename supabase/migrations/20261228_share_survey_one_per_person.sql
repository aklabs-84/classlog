-- 결과 공유 페이지의 설문 집계를 선생님 결과 화면과 똑같이 "한 사람 한 번(마지막 답)"으로 센다.
-- 기준은 src/lib/surveyResults.ts 의 onePerPerson 과 같다. 기록은 지우지 않는다.
create or replace function public._survey_person_responses(p_form uuid, p_class uuid default null)
returns table(response_id uuid, rep_id uuid, submitted_at timestamptz)
language sql stable security definer set search_path = '' as $f$
  with k as (
    select r.id, r.submitted_at,
      coalesce(r.student_id::text,
        case when f.is_anonymous then r.id::text
             else coalesce(r.class_id::text, '') || '|' || lower(regexp_replace(r.respondent_name, '\s', '', 'g')) end) person
    from public.survey_responses r join public.survey_forms f on f.id = r.form_id
    where r.form_id = p_form and (p_class is null or r.class_id = p_class))
  select k.id, first_value(k.id) over (partition by k.person order by k.submitted_at desc, k.id), k.submitted_at from k;
$f$;

create or replace function public._survey_person_count(p_form uuid, p_class uuid default null)
returns bigint language sql stable security definer set search_path = '' as $f$
  select count(distinct p.rep_id) from public._survey_person_responses(p_form, p_class) p;
$f$;

create or replace function public._survey_counted_answers(p_form uuid, p_class uuid default null)
returns table(id uuid, response_id uuid, question_id uuid, form_id uuid, value jsonb)
language sql stable security definer set search_path = '' as $f$
  select distinct on (p.rep_id, a.question_id) a.id, p.rep_id, a.question_id, a.form_id, a.value
  from public._survey_person_responses(p_form, p_class) p
  join public.survey_answers a on a.response_id = p.response_id
  order by p.rep_id, a.question_id, p.submitted_at desc, a.id;
$f$;

revoke all on function public._survey_person_responses(uuid, uuid) from public, anon, authenticated;
revoke all on function public._survey_person_count(uuid, uuid) from public, anon, authenticated;
revoke all on function public._survey_counted_answers(uuid, uuid) from public, anon, authenticated;

do $m$
declare
  t record; d text;
begin
  for t in select * from (values
    ('public._share_survey_obj(uuid)', $q$from public.survey_answers a where a.form_id = f.id)$q$, $q$from public._survey_counted_answers(f.id) a)$q$),
    ('public._share_survey_obj(uuid)', $q$(select count(*) from public.survey_responses r where r.form_id = f.id))$q$, $q$public._survey_person_count(f.id))$q$),
    ('public._share_common_surveys(uuid)', $q$from public.survey_answers a join public.survey_responses r on r.id = a.response_id where a.form_id = f.id and r.class_id = c.id)$q$, $q$from public._survey_counted_answers(f.id, c.id) a)$q$),
    ('public._share_common_surveys(uuid)', $q$(select count(*) n from public.survey_responses r where r.form_id = f.id and r.class_id = c.id) k$q$, $q$(select public._survey_person_count(f.id, c.id) n) k$q$),
    ('public._share_class_payload(uuid,integer,integer,boolean)', $q$from public.survey_answers a where a.form_id = v_c.shared_survey_form_id)$q$, $q$from public._survey_counted_answers(v_c.shared_survey_form_id) a)$q$),
    ('public._share_class_payload(uuid,integer,integer,boolean)', $q$(select count(*) from public.survey_responses r where r.form_id = v_c.shared_survey_form_id))$q$, $q$public._survey_person_count(v_c.shared_survey_form_id))$q$),
    ('public._share_class_payload(uuid,integer,integer,boolean)', $q$(select count(*) from public.survey_responses r where r.form_id = f.id) >= 3$q$, $q$public._survey_person_count(f.id) >= 3$q$),
    ('public.share_project_overview(text)', $q$(select count(*) from public.survey_responses r where r.form_id = f.id) >= 3$q$, $q$public._survey_person_count(f.id) >= 3$q$)
  ) v(fn, old, new)
  loop
    d := pg_get_functiondef(t.fn::regprocedure);
    if (length(d) - length(replace(d, t.old, ''))) / length(t.old) <> 1 then raise exception 'pattern %: %', t.fn, t.old; end if;
    execute replace(d, t.old, t.new);
  end loop;
end $m$;
