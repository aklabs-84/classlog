-- 백업: 2026-12-21 변경 직전의 share_project_overview 원본. 문제가 생기면 이 파일 전체를 실행해 되돌린다.
CREATE OR REPLACE FUNCTION public.share_project_overview(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_pid uuid; v_cids uuid[]; v_att_cids uuid[]; v_sids uuid[]; v_fids uuid[];
begin
  v_pid := public._share_project_id(p_token);
  if v_pid is null then return null; end if;
  select coalesce(array_agg(c.id order by c.created_at), '{}') into v_cids from public.classes c where c.school_project_id in (select v_pid union select ch.id from public.school_projects ch where ch.parent_project_id = v_pid) and c.parent_class_id is not null;
  select coalesce(array_agg(c.id), '{}') into v_att_cids from public.classes c where c.id = any(v_cids) and coalesce(c.show_attendance_summary, true);
  select coalesce(array_agg(s.id), '{}') into v_sids from public.students s where s.class_id = any(v_cids) and s.registered_via is distinct from 'teacher';
  select coalesce(array_agg(distinct t.fid), '{}') into v_fids from (
    select c.shared_survey_form_id fid from public.classes c where c.id = any(v_cids) and c.shared_survey_form_id is not null
    union
    select f.id from public.survey_forms f where f.target_class_id = any(v_cids)
      and (select count(*) from public.survey_responses r where r.form_id = f.id) >= 3) t;
  return jsonb_build_object(
    'project', (select jsonb_build_object('id', p.id, 'name', p.name, 'school_name', p.school_name, 'status', p.status,
        'start_date', coalesce(p.start_date, (select min(ch.start_date) from public.school_projects ch where ch.parent_project_id = p.id)),
        'end_date', coalesce(p.end_date, (select max(ch.end_date) from public.school_projects ch where ch.parent_project_id = p.id)),
        'created_at', p.created_at, 'banner_color', p.banner_color)
      from public.school_projects p where p.id = v_pid),
    'classes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'subject', c.subject, 'school_id', c.school_project_id, 'school_name', (select coalesce(sp.school_name, sp.name) from public.school_projects sp where sp.id = c.school_project_id),
        'teacher_name', (select pr.full_name from public.profiles pr where pr.id = c.assigned_teacher_id),
        'weekly_plan', c.weekly_plan, 'show_learning_journey', c.show_learning_journey, 'unit_label', c.unit_label, 'show_attendance_summary', c.show_attendance_summary,
        'shared_survey_form_id', c.shared_survey_form_id,
        'student_count', (select count(*) from public.students s where s.class_id = c.id and s.registered_via is distinct from 'teacher'),
        'result_count', (select count(*) from public.student_results r join public.students s on s.id = r.student_id where s.class_id = c.id and s.registered_via is distinct from 'teacher'),
        'obs_count', (select count(*) from public.observations o join public.students s on s.id = o.student_id where s.class_id = c.id and o.is_student_record = true and o.status = 'approved'),
        'gallery_count', (select count(*) from public.class_gallery_items i where i.class_id = c.id and i.review_status = 'approved'),
        'last_activity', (select max(t) from (
            select max(r.created_at) t from public.student_results r join public.students s on s.id = r.student_id where s.class_id = c.id and s.registered_via is distinct from 'teacher'
            union all
            select max(o.created_at) from public.observations o join public.students s on s.id = o.student_id where s.class_id = c.id and o.is_student_record = true and o.status = 'approved') x),
        'week_results', coalesce((select jsonb_object_agg(w.week_number::text, w.cnt) from (
            select r.week_number, count(*)::int cnt from public.student_results r join public.students s on s.id = r.student_id
            where s.class_id = c.id and r.week_number is not null group by r.week_number) w), '{}'::jsonb)) order by c.created_at)
      from public.classes c where c.id = any(v_cids)), '[]'::jsonb),
    'stats', jsonb_build_object(
      'student_count', coalesce(array_length(v_sids, 1), 0),
      'obs_count', (select count(*) from public.observations o where o.student_id = any(v_sids) and o.is_student_record = true and o.status = 'approved'),
      'result_count', (select count(*) from public.student_results r where r.student_id = any(v_sids)),
      'gallery_count', (select count(*) from public.class_gallery_items i where i.class_id = any(v_cids) and i.review_status = 'approved'),
      'setech_done_count', (select count(*) from public.student_evaluations e where e.student_id = any(v_sids) and e.status in ('final', 'done'))),
    'highlight_gallery', coalesce((select jsonb_agg(x) from (select jsonb_build_object('id', i.id, 'file_url', i.file_url, 'caption', i.caption, 'class_id', i.class_id) x
      from public.class_gallery_items i where i.class_id = any(v_cids) and i.file_type = 'image' and i.review_status = 'approved' order by i.is_featured desc, i.created_at desc limit 8) q), '[]'::jsonb),
    'spotlight_obs', coalesce((select jsonb_agg(x) from (select jsonb_build_object('id', o.id, 'student_id', o.student_id, 'content', o.content, 'created_at', o.created_at,
        'student_name', s.full_name, 'class_name', c.name) x
      from public.observations o join public.students s on s.id = o.student_id join public.classes c on c.id = s.class_id
      where o.student_id = any(v_sids) and o.is_student_record = true and o.status = 'approved' order by o.created_at desc limit 40) q), '[]'::jsonb),
    'snapshot', (select jsonb_build_object('title', r.title, 'result_type', r.result_type, 'created_at', r.created_at, 'link_url', r.link_url, 'storage_path', r.storage_path,
        'student_name', s.full_name, 'class_name', c.name)
      from public.student_results r join public.students s on s.id = r.student_id join public.classes c on c.id = s.class_id
      where r.student_id = any(v_sids) order by r.created_at desc limit 1),
    'attendance_by_class', coalesce((select jsonb_object_agg(t.class_id, jsonb_build_object('total', t.total, 'by_status', t.by_status)) from (
        select a.class_id, sum(a.cnt)::int total, jsonb_object_agg(a.status, a.cnt) by_status from (
          select class_id, status, count(*)::int cnt from public.attendance where class_id = any(v_att_cids) group by class_id, status) a group by a.class_id) t), '{}'::jsonb),
    'surveys', coalesce((select jsonb_agg(public._share_survey_obj(f.id)) from public.survey_forms f where f.id = any(v_fids)), '[]'::jsonb)
  );
end $function$;
