-- 실시간 설문 중복 참여 막기
create or replace function public.survey_start(p_pin text, p_name text, p_token uuid, p_class_id uuid)
 returns uuid language plpgsql security definer set search_path to '' as $function$
declare f public.survey_forms; v_sid uuid; v_class uuid; v_id uuid; v_name text; v_done bigint;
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
  -- 한 사람 한 번: 로그인 학생은 학생 번호(또는 같은 반 같은 이름), 그 밖에는 같은 반 같은 이름
  -- 익명 설문의 비로그인 참여는 누구인지 알 수 없어 기기 저장값(화면)으로 막는다
  if v_sid is not null or not f.is_anonymous then
    perform pg_advisory_xact_lock(hashtextextended(
      f.id::text || coalesce(v_class::text,'') || case when f.is_anonymous then v_sid::text else lower(regexp_replace(v_name, '\s', '', 'g')) end, 0));
    select r.id, (select count(*) from public.survey_answers a where a.response_id = r.id)
      into v_id, v_done
      from public.survey_responses r
     where r.form_id = f.id
       and (r.student_id = v_sid
            or (not f.is_anonymous and (v_sid is null or r.student_id is null)
                and r.class_id is not distinct from v_class
                and lower(regexp_replace(r.respondent_name, '\s', '', 'g')) = lower(regexp_replace(v_name, '\s', '', 'g'))))
     order by 2 desc, r.submitted_at desc
     limit 1;
    if v_id is not null then
      if v_done >= (select count(*) from public.survey_questions q where q.form_id = f.id) then
        raise exception 'ALREADY_DONE';
      end if;
      update public.survey_responses set submitted_at = now() where id = v_id;  -- 이어하기(2시간 제한 갱신)
      return v_id;
    end if;
  end if;
  insert into public.survey_responses(form_id, respondent_name, student_id, class_id)
  values (f.id, v_name, v_sid, v_class) returning id into v_id;
  return v_id;
end $function$;

-- 이어하기: 이미 답한 문항 목록. 응답이 지워졌으면(선생님 초기화) null
create or replace function public.survey_progress(p_response_id uuid)
 returns uuid[] language plpgsql security definer set search_path to '' as $function$
begin
  update public.survey_responses set submitted_at = now() where id = p_response_id;  -- 이어하기(2시간 제한 갱신)
  if not found then return null; end if;
  return coalesce((select array_agg(question_id) from public.survey_answers where response_id = p_response_id), '{}'::uuid[]);
end $function$;
revoke all on function public.survey_progress(uuid) from public;
grant execute on function public.survey_progress(uuid) to anon, authenticated, service_role;
