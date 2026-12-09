import { Plus, Trash2, ArrowUp, ArrowDown, Loader2, Sparkles } from 'lucide-react';
import AiCreditCost from '../common/AiCreditCost';
import type { PortfolioData } from '../../lib/portfolioData';

const inputCls = 'w-full px-3 py-2 rounded-xl border border-surface-container bg-surface-container-low/50 text-sm outline-none focus:border-primary/40';
const labelCls = 'block text-xs font-bold text-on-surface-variant mb-1';

export type FillPart = 'all' | 'intro' | 'offerings' | 'strengths';

interface Props {
  intro: string;
  onIntro: (v: string) => void;
  value: PortfolioData;
  onChange: (v: PortfolioData) => void;
  /** 지금 AI가 일하는 중인 부분 (없으면 null) */
  busy: FillPart | null;
  onFill: (part: FillPart) => void;
  hasClasses: boolean;
}

const AiBtn = ({ label, part, busy, onFill, disabled }: { label: string; part: FillPart; busy: FillPart | null; onFill: (p: FillPart) => void; disabled: boolean }) => (
  <button
    type="button"
    onClick={() => onFill(part)}
    disabled={disabled || busy !== null}
    title={disabled ? '위에서 클래스를 먼저 선택하세요' : undefined}
    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-xs text-primary bg-primary/10 hover:bg-primary/15 transition-colors disabled:opacity-50 shrink-0"
  >
    {busy === part ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} {label}
  </button>
);

const Section = ({ title, hint, action, children }: { title: string; hint?: string; action?: React.ReactNode; children: React.ReactNode }) => (
  <section className="glass rounded-2xl p-4 border border-white/40 space-y-3">
    <div className="flex items-start justify-between gap-2 flex-wrap">
      <div className="min-w-0">
        <p className="font-black text-sm text-on-surface">{title}</p>
        {hint && <p className="text-xs text-on-surface-variant mt-0.5">{hint}</p>}
      </div>
      {action}
    </div>
    {children}
  </section>
);

const PortfolioEditor = ({ intro, onIntro, value: p, onChange, busy, onFill, hasClasses }: Props) => {
  const noClass = !hasClasses;
  const setOffering = (i: number, patch: Partial<PortfolioData['offerings'][number]>) =>
    onChange({ ...p, offerings: p.offerings.map((o, k) => (k === i ? { ...o, ...patch } : o)) });
  const moveOffering = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= p.offerings.length) return;
    const next = [...p.offerings];
    [next[i], next[j]] = [next[j], next[i]];
    onChange({ ...p, offerings: next });
  };

  return (
    <div className="space-y-6">
      {/* 한 번에 채우기 */}
      <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4 flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <p className="font-black text-sm text-on-surface">선택한 클래스로 한 번에 채우기</p>
          <p className="text-xs text-on-surface-variant mt-0.5">소개글 · 할 수 있는 수업 · 강점의 초안을 만들어 줍니다. 만든 뒤 꼭 내 상황에 맞게 고쳐 주세요.</p>
          <div className="mt-1"><AiCreditCost feature="portfolio_intro" /></div>
        </div>
        <AiBtn label="전체 채우기" part="all" busy={busy} onFill={onFill} disabled={noClass} />
      </div>
      {noClass && <p className="text-xs text-on-surface-variant -mt-3">"공통 설정" 탭에서 클래스를 선택하면 AI 버튼이 켜집니다.</p>}

      <Section title="소개글" action={<AiBtn label="AI로 이 칸만 다시" part="intro" busy={busy} onFill={onFill} disabled={noClass} />}>
        <textarea
          value={intro}
          onChange={e => onIntro(e.target.value)}
          rows={5}
          placeholder="어떤 수업을 해 온 사람인지 3~5문장으로 소개해 보세요."
          className={`${inputCls} resize-none`}
        />
      </Section>

      <Section
        title="할 수 있는 수업"
        hint="학교·기관 담당자가 '이 선생님께 이런 수업을 부탁할 수 있겠다'고 알 수 있게 적습니다."
        action={<AiBtn label="AI로 이 칸만 다시" part="offerings" busy={busy} onFill={onFill} disabled={noClass} />}
      >
        <div className="space-y-3">
          {p.offerings.map((o, i) => (
            <div key={i} className="rounded-xl border border-surface-container p-3 space-y-2">
              <div className="flex items-center justify-end gap-1">
                <button type="button" onClick={() => moveOffering(i, -1)} disabled={i === 0} aria-label="위로" className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container disabled:opacity-30"><ArrowUp size={14} /></button>
                <button type="button" onClick={() => moveOffering(i, 1)} disabled={i === p.offerings.length - 1} aria-label="아래로" className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container disabled:opacity-30"><ArrowDown size={14} /></button>
                <button type="button" onClick={() => onChange({ ...p, offerings: p.offerings.filter((_, k) => k !== i) })} aria-label="삭제" className="p-1.5 rounded-lg text-red-500 hover:bg-red-50"><Trash2 size={14} /></button>
              </div>
              <label className="block"><span className={labelCls}>수업 이름</span>
                <input value={o.title} onChange={e => setOffering(i, { title: e.target.value })} placeholder="예: 생성형 AI로 만드는 우리 반 이야기책" className={inputCls} /></label>
              <label className="block"><span className={labelCls}>한 줄 설명</span>
                <input value={o.desc} onChange={e => setOffering(i, { desc: e.target.value })} className={inputCls} /></label>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block"><span className={labelCls}>대상</span>
                  <input value={o.target} onChange={e => setOffering(i, { target: e.target.value })} placeholder="예: 초등 고학년, 교사 연수" className={inputCls} /></label>
                <label className="block"><span className={labelCls}>시간 · 인원 · 진행 방식</span>
                  <input value={o.format} onChange={e => setOffering(i, { format: e.target.value })} placeholder="예: 80분 · 한 반 · 모둠 활동" className={inputCls} /></label>
              </div>
            </div>
          ))}
          <button type="button" onClick={() => onChange({ ...p, offerings: [...p.offerings, { title: '', desc: '', target: '', format: '' }] })} className="flex items-center gap-1.5 text-xs font-bold text-primary hover:underline">
            <Plus size={13} /> 수업 추가
          </button>
        </div>
      </Section>

      <Section
        title="수업 방식 · 강점"
        hint="한 줄에 하나씩 적습니다."
        action={<AiBtn label="AI로 이 칸만 다시" part="strengths" busy={busy} onFill={onFill} disabled={noClass} />}
      >
        <textarea
          value={p.strengths.join('\n')}
          onChange={e => onChange({ ...p, strengths: e.target.value.split('\n') })}
          onBlur={() => onChange({ ...p, strengths: p.strengths.map(s => s.trim()).filter(Boolean) })}
          rows={4}
          className={`${inputCls} resize-y`}
        />
      </Section>

      <Section title="문의 안내" hint="공개 페이지 맨 아래에 나옵니다. 전화번호·이메일은 '이력서' 탭의 연락처 스위치를 켰을 때만 따로 보입니다.">
        <input value={p.contact} onChange={e => onChange({ ...p, contact: e.target.value })} placeholder="예: 수업 문의는 이메일로 남겨 주세요. 일정 조율 후 회신드립니다." className={inputCls} />
      </Section>
    </div>
  );
};

export default PortfolioEditor;
