-- 강사 포트폴리오: "포트폴리오" 탭 데이터 칸 추가 + 공개 함수에 내려보내기
-- 비용 영향: 새 함수·실시간 없음. 같은 줄에 jsonb 칸 1개 추가(기존 본인만 수정 규칙 그대로).

alter table public.teacher_portfolios
  add column if not exists portfolio jsonb not null default '{}'::jsonb;

create or replace function public.get_public_portfolio(p_slug text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_portfolio record;
  v_teacher_name text;
  v_avatar_url text;
  v_stats jsonb;
  v_subject_breakdown jsonb;
  v_class_history jsonb;
  v_resume jsonb;
begin
  select * into v_portfolio
  from public.teacher_portfolios
  where slug = p_slug and visibility in ('link_only', 'public');

  if not found then
    return null;
  end if;

  select full_name, avatar_url into v_teacher_name, v_avatar_url
  from public.profiles where id = v_portfolio.teacher_id;

  select jsonb_build_object(
    'classCount', count(distinct c.id),
    'totalMaterials', count(distinct m.id) filter (where m.is_published),
    'periodStart', min(c.start_date),
    'periodEnd', max(coalesce(c.end_date, c.start_date))
  ) into v_stats
  from public.classes c
  left join public.class_materials m on m.class_id = c.id
  where c.id = any(v_portfolio.included_class_ids);

  select jsonb_agg(jsonb_build_object('subject', subject, 'count', cnt) order by cnt desc)
  into v_subject_breakdown
  from (
    select c.subject, count(*) as cnt
    from public.classes c
    where c.id = any(v_portfolio.included_class_ids) and c.subject is not null
    group by c.subject
  ) s;

  select jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'subject', c.subject, 'classType', c.class_type,
    'startDate', c.start_date, 'endDate', c.end_date, 'materialCount', mc.cnt,
    'plan', (
      select jsonb_build_object('purpose', lp.purpose, 'sections', lp.sections)
      from public.lesson_plans lp
      where lp.id = nullif(v_portfolio.showcase_plan_ids ->> c.id::text, '')::uuid
        and lp.teacher_id = v_portfolio.teacher_id
    )
  ) order by c.start_date desc nulls last)
  into v_class_history
  from public.classes c
  left join (
    select class_id, count(*) as cnt from public.class_materials
    where is_published = true group by class_id
  ) mc on mc.class_id = c.id
  where c.id = any(v_portfolio.included_class_ids);

  -- v5: 이력서 데이터. 연락처는 본인이 공개 스위치를 켠 경우에만 응답에 포함한다
  v_resume := coalesce(v_portfolio.resume, '{}'::jsonb);
  if coalesce((v_resume ->> 'showContact')::boolean, false) = false then
    v_resume := v_resume - 'phone' - 'email';
  end if;

  return jsonb_build_object(
    'teacherName', v_teacher_name,
    'avatarUrl', v_avatar_url,
    'intro', v_portfolio.intro,
    'resume', v_resume,
    'portfolio', coalesce(v_portfolio.portfolio, '{}'::jsonb),
    'stats', v_stats,
    'subjectBreakdown', coalesce(v_subject_breakdown, '[]'::jsonb),
    'classHistory', coalesce(v_class_history, '[]'::jsonb)
  );
end;
$function$;
