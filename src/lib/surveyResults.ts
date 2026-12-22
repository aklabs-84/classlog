// 같은 사람이 여러 번 참여한 기록이 있으면, 문항마다 마지막 답 하나만 남긴다
type Resp = { id: string; respondent_name: string; submitted_at: string; student_id?: string | null; class_id?: string | null };
type Ans = { response_id: string; question_id: string };

export function onePerPerson<R extends Resp, A extends Ans>(responses: R[], answers: A[], isAnonymous: boolean) {
  const keyOf = (r: R) => r.student_id
    ?? (isAnonymous ? r.id : `${r.class_id ?? ''}|${r.respondent_name.replace(/\s/g, '').toLowerCase()}`);
  const sorted = [...responses].sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at));
  const byId = new Map(sorted.map(r => [r.id, r]));
  const latest = new Map<string, R>();
  sorted.forEach(r => latest.set(keyOf(r), r)); // 뒤에 온 것이 덮어쓴다

  const picked = new Map<string, A>();
  const order = (a: A) => { const r = byId.get(a.response_id); return r ? Date.parse(r.submitted_at) : Infinity; };
  [...answers].sort((a, b) => order(a) - order(b)).forEach(a => {
    const r = byId.get(a.response_id);
    const rep = r ? latest.get(keyOf(r))!.id : a.response_id;
    picked.set(`${rep}|${a.question_id}`, { ...a, response_id: rep });
  });

  return {
    responses: [...latest.values()].sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at)),
    answers: [...picked.values()],
  };
}
