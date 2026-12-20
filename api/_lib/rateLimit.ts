// 공개 창구 횟수 제한 (1시간 단위). DB 함수 api_rate_hit 를 서버 열쇠로만 호출한다.
import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// IP·이메일은 그대로 저장하지 않고 알아볼 수 없는 값으로 바꿔 둔다
const mask = (value: string, salt: string) => createHash('sha256').update(`${salt}:${value}`).digest('hex').slice(0, 32);

const clientIp = (req: any): string =>
  String(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || 'unknown').trim();

export interface RateRule {
  name: string;
  perIp: number;
  total: number;
  email?: { value: string; limit: number };
}

// 한도 안이면 true. 확인 자체가 실패하면(DB 장애 등) 정상 이용을 막지 않도록 통과시킨다.
export async function allowRequest(req: any, rule: RateRule): Promise<boolean> {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return true;
  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  // 순서대로 세고 넘치면 바로 멈춘다 — 한 사람이 막힌 뒤의 시도가 전체 한도를 깎지 않게
  const checks: [string, number][] = [[`${rule.name}:ip:${mask(clientIp(req), key)}`, rule.perIp]];
  if (rule.email) checks.push([`${rule.name}:email:${mask(rule.email.value.trim().toLowerCase(), key)}`, rule.email.limit]);
  checks.push([`${rule.name}:all`, rule.total]);

  for (const [k, limit] of checks) {
    const { data, error } = await db.rpc('api_rate_hit', { p_key: k, p_limit: limit });
    if (error) {
      console.warn('[rateLimit] check failed:', error.message);
      return true;
    }
    if (data === false) return false;
  }
  return true;
}
