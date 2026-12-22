-- 20261227_survey_one_vote.sql 되돌리기
create or replace function public.survey_start(p_pin text, p_name text, p_token uuid, p_class_id uuid)
 returns uuid language plpgsql security definer set search_path to '' as $function$
declare f public.survey_forms; v_sid uuid; v_class uuid; v_id uuid; v_name text;
begin
  select * into f from public.survey_forms where pin_code = btrim(p_pin) limit 1;
  if not found then raise exception 'SURVEY_NOT_OPEN'; end if;
  if p_token is not null then v_sid := public._student_from_token(p_token); end if;
  if v_sid is not null then
    select class_id into v_class from public.students where id = v_sid;
  else
    v_class := coalesce(f.class_id, p_class_id);
    if f.school_project_id is not null and f.class_id is null and p_class_id is not null then
      if not exists (select 1 from public.school_project_classes pc where pc.class_id = p_class_id) then
        raise exception 'BAD_CLASS';
      end if;
    end if;
  end if;
  if not public._survey_effective_open(f.id, v_class) then raise exception 'SURVEY_NOT_OPEN'; end if;
  if f.school_id is not null then
    if v_class is null or not exists (select 1 from public.classes c where c.id = v_class and c.school_project_id = f.school_id) then
      raise exception 'BAD_CLASS';
    end if;
  end if;
  if f.target_class_id is not null and v_class is distinct from f.target_class_id then raise exception 'BAD_CLASS'; end if;
  v_name := case when f.is_anonymous then '익명' else left(btrim(coalesce(p_name,'')), 50) end;
  insert into public.survey_responses(form_id, respondent_name, student_id, class_id)
  values (f.id, v_name, v_sid, v_class) returning id into v_id;
  return v_id;
end $function$;
drop function if exists public.survey_progress(uuid);
