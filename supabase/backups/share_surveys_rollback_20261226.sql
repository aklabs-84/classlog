-- 20261226_share_common_surveys 되돌리기
do $m$
begin
  execute replace(pg_get_functiondef('public._share_class_payload(uuid,integer,integer,boolean)'::regprocedure), $q$ || public._share_common_surveys(p_class_id)$q$, '');
  execute replace(pg_get_functiondef('public.share_project_overview(text)'::regprocedure), $q$ || coalesce((select jsonb_agg(x.o) from unnest(v_cids) cid, jsonb_array_elements(public._share_common_surveys(cid)) x(o)), '[]'::jsonb)$q$, '');
end $m$;
drop function public._share_common_surveys(uuid);
