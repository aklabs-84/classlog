-- AI 연결(OAuth 승인 화면): 클로드 웹·앱의 되돌아올 주소 1개를 허용 명단에 추가
-- 정확히 같은 주소만 허용한다(claude.ai의 다른 경로는 불가). 실행 권한(service_role 전용)은 그대로 유지된다.
create or replace function public._oauth_redirect_ok(p_uri text)
returns boolean
language sql immutable set search_path = public as $$
  select p_uri is not null
     and char_length(p_uri) <= 300
     and p_uri !~ '[#\s]'
     and (
       p_uri ~* '^https://(chatgpt\.com|chat\.openai\.com|platform\.openai\.com)(/|$)'
       or p_uri = 'https://claude.ai/api/mcp/auth_callback'
       or p_uri ~* '^http://(localhost|127\.0\.0\.1)(:[0-9]{1,5})?(/|$)'
     );
$$;
