-- 20261228 되돌리기: 함수 4개의 집계 글귀를 예전으로 바꾸고 도우미 함수 3개를 지운다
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
  ) v(fn, new, old)
  loop
    d := pg_get_functiondef(t.fn::regprocedure);
    if (length(d) - length(replace(d, t.old, ''))) / length(t.old) <> 1 then raise exception 'pattern %: %', t.fn, t.old; end if;
    execute replace(d, t.old, t.new);
  end loop;
end $m$;
drop function public._survey_counted_answers(uuid, uuid);
drop function public._survey_person_count(uuid, uuid);
drop function public._survey_person_responses(uuid, uuid);
