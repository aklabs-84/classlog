import { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { filterMyTeachingClasses } from '../../lib/projectClassFilter';
import { useAuth } from '../../lib/auth';
import { generatePortfolioFill, generateResumeFill } from '../../lib/gemini';
import type { PortfolioAiContext } from '../../lib/gemini';
import type { LessonPlanSections } from '../../lib/gemini';
import {
  Loader2, Check, Link2, Eye, EyeOff, Globe, Lock, Sparkles, BookOpen, ExternalLink,
} from 'lucide-react';
import AiCreditCost from '../../components/common/AiCreditCost';
import { appToast } from '../../lib/appDialog';
import ResumeEditor from '../../components/portfolio/ResumeEditor';
import PortfolioEditor from '../../components/portfolio/PortfolioEditor';
import type { FillPart } from '../../components/portfolio/PortfolioEditor';
import { emptyPortfolio, normalizePortfolio } from '../../lib/portfolioData';
import type { PortfolioData } from '../../lib/portfolioData';
import { PORTFOLIO_SAMPLES, SAMPLE_START_KEY } from '../../lib/portfolioSamples';
import { emptyResume, normalizeResume, hasResumeContent } from '../../lib/portfolioResume';
import type { ResumeData } from '../../lib/portfolioResume';

const SLUG_PATTERN = /^[a-z0-9-]{3,32}$/;

const VISIBILITY_OPTIONS: { value: 'private' | 'link_only' | 'public'; label: string; desc: string; icon: React.ReactNode }[] = [
  { value: 'private', label: '비공개', desc: '나만 볼 수 있습니다', icon: <Lock size={15} /> },
  { value: 'link_only', label: '링크 전용', desc: '링크를 아는 사람만 열람할 수 있습니다', icon: <Link2 size={15} /> },
  { value: 'public', label: '전체 공개', desc: '검색 엔진에도 노출됩니다', icon: <Globe size={15} /> },
];

interface ClassRow { id: string; name: string; subject: string | null; teacher_id?: string; }
interface MaterialRow { id: string; class_id: string; title: string | null; }
interface PlanRow { id: string; class_id: string; sections: LessonPlanSections; created_at: string; }

interface PortfolioRow {
  slug: string;
  intro: string;
  visibility: 'private' | 'link_only' | 'public';
  included_class_ids: string[];
  showcase_plan_ids: Record<string, string>;
  resume: unknown;
  portfolio: unknown;
}

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });

const PortfolioManager = () => {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [materials, setMaterials] = useState<MaterialRow[]>([]);

  const [slug, setSlug] = useState('');
  const [slugCheck, setSlugCheck] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [intro, setIntro] = useState('');
  const [visibility, setVisibility] = useState<'private' | 'link_only' | 'public'>('private');
  const [includedClassIds, setIncludedClassIds] = useState<string[]>([]);
  const [showcasePlanIds, setShowcasePlanIds] = useState<Record<string, string>>({});
  const [plansByClass, setPlansByClass] = useState<Record<string, PlanRow[]>>({});
  const [resume, setResume] = useState<ResumeData>(emptyResume());
  const [portfolio, setPortfolio] = useState<PortfolioData>(emptyPortfolio);
  const [tab, setTab] = useState<'common' | 'portfolio' | 'resume'>('common');
  const [fillBusy, setFillBusy] = useState<FillPart | null>(null);
  const [resumeBusy, setResumeBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    (async () => {
      setLoading(true);
      const [{ data: classData }, { data: portfolioData }] = await Promise.all([
        supabase.from('classes').select('id, name, subject, teacher_id, school_project_id, parent_class_id, assigned_teacher_id').or(`teacher_id.eq.${user.id},assigned_teacher_id.eq.${user.id}`).eq('is_archived', false).order('created_at', { ascending: false }),
        supabase.from('teacher_portfolios').select('slug, intro, visibility, included_class_ids, showcase_plan_ids, resume, portfolio').eq('teacher_id', user.id).maybeSingle(),
      ]);
      setClasses(filterMyTeachingClasses(classData, user.id) as ClassRow[]);
      if (portfolioData) {
        const p = portfolioData as PortfolioRow;
        setSlug(p.slug);
        setSlugCheck('available');
        setIntro(p.intro);
        setVisibility(p.visibility);
        setIncludedClassIds(p.included_class_ids || []);
        setShowcasePlanIds(p.showcase_plan_ids || {});
        setResume(normalizeResume(p.resume));
        setPortfolio(normalizePortfolio(p.portfolio));
      }
      setLoading(false);

      // 샘플 페이지에서 "이 내용으로 시작하기"를 눌러 넘어온 경우: 입력칸에만 채우고 저장은 사용자가 직접 한다
      let sampleId: string | null = null;
      try { sampleId = localStorage.getItem(SAMPLE_START_KEY); localStorage.removeItem(SAMPLE_START_KEY); } catch { /* 무시 */ }
      const sm = PORTFOLIO_SAMPLES.find(x => x.id === sampleId);
      if (sm) {
        const current = portfolioData ? normalizeResume((portfolioData as PortfolioRow).resume) : emptyResume();
        if (!hasResumeContent(current) || window.confirm('지금 적어 둔 이력서 내용이 샘플 내용으로 바뀝니다. 계속할까요?\n(저장 버튼을 누르기 전에는 바뀌지 않습니다)')) {
          setResume(structuredClone(sm.resume));
          setIntro(prev => prev || sm.intro);
          appToast('샘플 내용을 채웠어요. 내 정보로 고친 뒤 저장해 주세요.');
        }
      }
    })();
  }, [user?.id]);

  // 선택된 클래스가 바뀔 때마다 해당 클래스들의 발행된 자료 수 + 저장된 수업계획서 목록을 불러온다
  useEffect(() => {
    if (!user || includedClassIds.length === 0) { setMaterials([]); setPlansByClass({}); return; }
    supabase
      .from('class_materials')
      .select('id, class_id, title')
      .in('class_id', includedClassIds)
      .eq('is_published', true)
      .then(({ data }) => setMaterials((data || []) as MaterialRow[]));
    supabase
      .from('lesson_plans')
      .select('id, class_id, sections, created_at')
      .eq('teacher_id', user.id)
      .in('class_id', includedClassIds)
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        const grouped: Record<string, PlanRow[]> = {};
        for (const p of (data || []) as PlanRow[]) {
          (grouped[p.class_id] ||= []).push(p);
        }
        setPlansByClass(grouped);
      });
  }, [user?.id, includedClassIds.join(',')]);

  const stats = useMemo(() => {
    const selectedClasses = classes.filter(c => includedClassIds.includes(c.id));
    const subjects = Array.from(new Set(selectedClasses.map(c => c.subject).filter((s): s is string => !!s)));
    return { classCount: selectedClasses.length, subjects, totalMaterials: materials.length };
  }, [classes, includedClassIds, materials]);

  const checkSlug = useCallback(async (value: string) => {
    if (!SLUG_PATTERN.test(value)) { setSlugCheck('invalid'); return; }
    setSlugCheck('checking');
    const { data } = await supabase.from('teacher_portfolios').select('teacher_id').eq('slug', value).maybeSingle();
    if (!data || data.teacher_id === user?.id) setSlugCheck('available');
    else setSlugCheck('taken');
  }, [user?.id]);

  const toggleClass = (id: string) => {
    setIncludedClassIds(prev => prev.includes(id) ? prev.filter(c => c !== id) : [...prev, id]);
  };

  const setShowcasePlanForClass = (classId: string, planId: string) => {
    setShowcasePlanIds(prev => {
      const next = { ...prev };
      if (planId) next[classId] = planId; else delete next[classId];
      return next;
    });
  };

  const allSelected = classes.length > 0 && includedClassIds.length === classes.length;
  const selectAll = () => setIncludedClassIds(classes.map(c => c.id));
  const clearAll = () => setIncludedClassIds([]);

  const buildAiContext = (): PortfolioAiContext => {
    const sel = classes.filter(c => includedClassIds.includes(c.id));
    return {
      classes: sel.map(c => ({ name: c.name, subject: c.subject || '' })),
      materialTitles: materials.map(m => m.title || '').filter(Boolean),
      planTitles: sel
        .filter(c => showcasePlanIds[c.id])
        .map(c => (plansByClass[c.id] || []).find(p => p.id === showcasePlanIds[c.id])?.sections.basicInfo.unitTitle || '')
        .filter(Boolean),
    };
  };

  const handleFillPortfolio = async (part: FillPart) => {
    const hasOff = portfolio.offerings.some(o => o.title.trim());
    const hasStr = portfolio.strengths.some(x => x.trim());
    const willOverwrite =
      ((part === 'all' || part === 'intro') && intro.trim()) ||
      ((part === 'all' || part === 'offerings') && hasOff) ||
      ((part === 'all' || part === 'strengths') && hasStr);
    if (willOverwrite && !window.confirm('이미 적어 둔 내용이 AI 초안으로 바뀝니다. 계속할까요?\n(저장 버튼을 누르기 전에는 저장되지 않습니다)')) return;
    setFillBusy(part);
    try {
      const r = await generatePortfolioFill(buildAiContext());
      if (part === 'all' || part === 'intro') setIntro(r.intro);
      setPortfolio(prev => ({
        ...prev,
        offerings: part === 'all' || part === 'offerings' ? normalizePortfolio({ offerings: r.offerings }).offerings : prev.offerings,
        strengths: part === 'all' || part === 'strengths' ? r.strengths : prev.strengths,
      }));
      appToast('AI 초안을 채웠어요. 내용을 확인하고 고친 뒤 저장해 주세요.');
    } catch {
      appToast('AI 초안 생성 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.');
    } finally {
      setFillBusy(null);
    }
  };

  const handleFillResume = async () => {
    const has = resume.experience.length > 0 || resume.projects.length > 0 || resume.strengths.length > 0;
    if (has && !window.confirm('경력·프로젝트·강점 칸이 AI 초안으로 바뀝니다. 계속할까요?\n(학력·수상·연락처는 건드리지 않습니다)')) return;
    setResumeBusy(true);
    try {
      const r = await generateResumeFill(buildAiContext());
      const str = (v: unknown) => (typeof v === 'string' ? v : '');
      setResume(prev => ({
        ...prev,
        experience: r.experience.map((e: any) => ({ title: str(e?.title), org: str(e?.org), period: str(e?.period), items: Array.isArray(e?.items) ? e.items.filter((x: unknown) => typeof x === 'string') : [] })),
        projects: r.projects.map((x: any) => ({ title: str(x?.title), period: str(x?.period), desc: str(x?.desc) })),
        strengths: r.strengths,
      }));
      appToast('AI 초안을 채웠어요. 기관명·기간은 꼭 직접 확인해 주세요.');
    } catch {
      appToast('AI 초안 생성 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.');
    } finally {
      setResumeBusy(false);
    }
  };

  const handleSave = async (): Promise<boolean> => {
    if (!user) return false;
    if (slugCheck !== 'available' && slug) { appToast('slug 중복 확인을 먼저 완료해주세요.'); return false; }
    if (!SLUG_PATTERN.test(slug)) { appToast('URL은 영문 소문자/숫자/하이픈으로 3~32자여야 합니다.'); return false; }
    setSaving(true);
    const { error } = await supabase.from('teacher_portfolios').upsert({
      teacher_id: user.id,
      slug,
      intro,
      visibility,
      included_class_ids: includedClassIds,
      showcase_plan_ids: showcasePlanIds,
      resume,
      portfolio: { ...portfolio, strengths: portfolio.strengths.map(x => x.trim()).filter(Boolean) },
      updated_at: new Date().toISOString(),
    }, { onConflict: 'teacher_id' });
    setSaving(false);
    if (error) { appToast(`저장 중 오류가 발생했습니다: ${error.message}`); return false; }
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
    return true;
  };

  // 공개 페이지는 저장된 내용만 보여 주므로, 먼저 저장한 뒤 새 탭을 연다 (팝업 차단을 피하려고 탭을 먼저 열어 둠)
  const handleOpenPublic = async (e: React.MouseEvent) => {
    e.preventDefault();
    const win = window.open('', '_blank');
    const ok = await handleSave();
    if (win) {
      if (ok) win.location.href = publicUrl; else win.close();
    }
  };

  if (!user) return null;
  if (loading) return <div className="flex justify-center py-16"><Loader2 size={24} className="animate-spin text-primary" /></div>;

  const publicUrl = slug ? `${window.location.origin}/portfolio/${slug}` : '';

  return (
    <div className="space-y-6 max-w-2xl">
      <p className="text-xs text-on-surface-variant">
        누적된 클래스·수업 자료를 자동 집계해 외부에 공유할 수 있는 포트폴리오 페이지를 만듭니다. 기본값은 전체 비공개이며, 직접 선택한 클래스/자료만 노출됩니다. 프로필 사진은 설정 화면에서 등록한 이미지가 자동으로 함께 표시됩니다.
      </p>

      <div className="flex gap-1 border-b border-surface-container">
        {([['common', '공통 설정'], ['portfolio', '포트폴리오'], ['resume', '이력서']] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={`px-4 py-2 text-sm font-black -mb-px border-b-2 transition-colors ${tab === k ? 'border-primary text-primary' : 'border-transparent text-on-surface-variant hover:text-on-surface'}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'common' && (<>
      {/* 1. slug */}
      <section className="glass rounded-2xl p-4 border border-white/40 space-y-2">
        <p className="font-black text-sm text-on-surface">공개 주소</p>
        <div className="flex items-center gap-2">
          <span className="text-xs text-on-surface-variant shrink-0">{window.location.origin}/portfolio/</span>
          <input
            value={slug}
            onChange={e => { setSlug(e.target.value.toLowerCase()); setSlugCheck('idle'); }}
            onBlur={() => slug && checkSlug(slug)}
            placeholder="my-name"
            className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-surface-container bg-surface-container-low/50 text-sm font-bold outline-none focus:border-primary/40"
          />
        </div>
        {slugCheck === 'checking' && <p className="text-xs text-on-surface-variant">확인 중…</p>}
        {slugCheck === 'available' && <p className="text-xs text-emerald-600 font-bold flex items-center gap-1"><Check size={12} /> 사용 가능한 주소입니다</p>}
        {slugCheck === 'taken' && <p className="text-xs text-red-500 font-bold">이미 사용 중인 주소입니다</p>}
        {slugCheck === 'invalid' && <p className="text-xs text-red-500 font-bold">영문 소문자/숫자/하이픈으로 3~32자여야 합니다</p>}
      </section>

      {/* 2. 공개범위 */}
      <section className="glass rounded-2xl p-4 border border-white/40 space-y-2">
        <p className="font-black text-sm text-on-surface">공개 범위</p>
        <div className="flex flex-col gap-1.5">
          {VISIBILITY_OPTIONS.map(opt => (
            <button
              key={opt.value}
              onClick={() => setVisibility(opt.value)}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left transition-colors ${visibility === opt.value ? 'border-primary/40 bg-primary/5' : 'border-transparent hover:bg-surface-container-low'}`}
            >
              <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${visibility === opt.value ? 'bg-primary/15 text-primary' : 'bg-surface-container text-on-surface-variant'}`}>{opt.icon}</div>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-sm text-on-surface">{opt.label}</p>
                <p className="text-xs text-on-surface-variant">{opt.desc}</p>
              </div>
              {visibility === opt.value && <Check size={15} className="text-primary shrink-0" />}
            </button>
          ))}
        </div>
      </section>

      {/* 3. 클래스 선택 */}
      <section className="glass rounded-2xl p-4 border border-white/40 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="font-black text-sm text-on-surface">통계에 포함할 클래스</p>
          {classes.length > 0 && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-on-surface-variant">{classes.length}개 중 {includedClassIds.length}개 선택됨</span>
              <button type="button" onClick={allSelected ? clearAll : selectAll} className="px-2.5 py-1 rounded-lg font-bold text-primary bg-primary/10 hover:bg-primary/15">
                {allSelected ? '전체 해제' : '전체 선택'}
              </button>
            </div>
          )}
        </div>
        {classes.length === 0 ? (
          <p className="text-xs text-on-surface-variant py-4 text-center opacity-60">클래스가 없습니다</p>
        ) : (
          <div className="flex flex-col gap-1">
            {classes.map(cls => (
              <label key={cls.id} className="flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-surface-container-low cursor-pointer">
                <input type="checkbox" checked={includedClassIds.includes(cls.id)} onChange={() => toggleClass(cls.id)} className="accent-primary" />
                <BookOpen size={14} className="text-on-surface-variant shrink-0" />
                <span className="font-bold text-sm text-on-surface flex-1">{cls.name}</span>
                {cls.teacher_id && cls.teacher_id !== user.id && <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-primary/10 text-primary shrink-0">위임</span>}
                {cls.subject && <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant">{cls.subject}</span>}
              </label>
            ))}
          </div>
        )}
        {includedClassIds.length > 0 && (
          <div className="flex items-center gap-4 pt-2 border-t border-surface-container text-xs text-on-surface-variant">
            <span>클래스 {stats.classCount}개</span>
            <span>과목 {stats.subjects.join(', ') || '-'}</span>
            <span>자료 {stats.totalMaterials}건</span>
          </div>
        )}
      </section>

      {/* 4. 대표 수업 사례 — 클래스별로 공개할 수업계획서를 지정 */}
      <section className="glass rounded-2xl p-4 border border-white/40 space-y-2">
        <p className="font-black text-sm text-on-surface">대표 수업 사례</p>
        <p className="text-xs text-on-surface-variant">클래스별로 공개할 수업계획서를 고르면, 방문자가 "진행한 수업" 목록에서 그 클래스를 클릭했을 때 목차·학습목표·활동흐름을 볼 수 있습니다. (수업 자료 원문은 공개되지 않습니다)</p>
        {includedClassIds.length === 0 ? (
          <p className="text-xs text-on-surface-variant py-4 text-center opacity-60">위에서 클래스를 먼저 선택하세요</p>
        ) : (
          <div className="flex flex-col gap-2">
            {classes.filter(c => includedClassIds.includes(c.id)).map(cls => {
              const plans = plansByClass[cls.id] || [];
              return (
                <div key={cls.id} className="rounded-xl border border-surface-container p-3">
                  <p className="font-bold text-sm text-on-surface mb-2 truncate">
                    {cls.name}
                    {cls.teacher_id && cls.teacher_id !== user.id && <span className="ml-2 text-[10px] font-black px-2 py-0.5 rounded-full bg-primary/10 text-primary align-middle">위임</span>}
                  </p>
                  {plans.length === 0 ? (
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-on-surface-variant">아직 저장된 수업계획서가 없습니다.</p>
                      <a href="/teaching-tools?tool=lesson-plan" className="text-xs font-bold text-primary hover:underline shrink-0">계획서 만들기 →</a>
                    </div>
                  ) : (
                    <select
                      value={showcasePlanIds[cls.id] || ''}
                      onChange={e => setShowcasePlanForClass(cls.id, e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-surface-container bg-surface-container-low/50 text-sm outline-none focus:border-primary/40"
                    >
                      <option value="">공개하지 않음</option>
                      {plans.map(p => (
                        <option key={p.id} value={p.id}>{p.sections?.basicInfo?.unitTitle || '(제목 없음)'} · {formatDate(p.created_at)}</option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      </>)}

      {tab === 'portfolio' && (
        <PortfolioEditor
          intro={intro}
          onIntro={setIntro}
          value={portfolio}
          onChange={setPortfolio}
          busy={fillBusy}
          onFill={handleFillPortfolio}
          hasClasses={includedClassIds.length > 0}
        />
      )}

      {/* 6. 이력서 */}
      {tab === 'resume' && (
      <div className="pt-2">
        <p className="font-black text-base text-on-surface">이력서 내용</p>
        <p className="text-xs text-on-surface-variant mt-1 mb-4">공개 페이지가 이력서 모양으로 만들어집니다. 비워 둔 칸은 페이지에서 자동으로 빠집니다.</p>
        <div className="rounded-xl border border-surface-container p-3 mb-4">
          <p className="text-xs font-bold text-on-surface">어떤 모양인지 먼저 보고 싶으세요?</p>
          <p className="text-xs text-on-surface-variant mt-0.5 mb-2">가상의 예시 이력서가 새 창으로 열립니다. 저장되거나 공개되지 않고 구경만 합니다.</p>
          <div className="flex flex-wrap gap-2">
            {PORTFOLIO_SAMPLES.map(sm => (
              <a key={sm.id} href={`/portfolio-sample/${sm.id}`} target="_blank" rel="noopener noreferrer" className="px-3 py-2 rounded-lg border border-surface-container text-xs font-bold text-primary hover:bg-surface-container-low">
                샘플 보기 · {sm.label}
              </a>
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 mb-4 flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <p className="text-xs font-bold text-on-surface">선택한 클래스로 경력·프로젝트·강점 채우기</p>
            <p className="text-xs text-on-surface-variant mt-0.5">학력·수상·연락처는 사실과 다를 수 있어 AI가 채우지 않습니다.</p>
            <div className="mt-1"><AiCreditCost feature="portfolio_intro" /></div>
          </div>
          <button type="button" onClick={handleFillResume} disabled={resumeBusy || includedClassIds.length === 0}
            title={includedClassIds.length === 0 ? '공통 설정 탭에서 클래스를 먼저 선택하세요' : undefined}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-xs text-primary bg-primary/10 hover:bg-primary/15 transition-colors disabled:opacity-50 shrink-0">
            {resumeBusy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} AI로 채우기
          </button>
        </div>
        <ResumeEditor value={resume} onChange={setResume} />
      </div>
      )}

      {/* 7. 저장 */}
      <div className="flex items-center gap-3 flex-wrap">
        <button
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-2 px-5 py-2.5 btn-gradient rounded-xl font-black text-sm text-white shadow hover:scale-[1.02] active:scale-95 transition-all disabled:opacity-50"
        >
          {saving ? <Loader2 size={15} className="animate-spin" /> : saved ? <Check size={15} /> : null}
          {saved ? '저장됨' : '저장'}
        </button>
        {slug && (
          <a href={publicUrl} onClick={handleOpenPublic} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-xs font-bold text-primary hover:underline">
            {visibility === 'private' ? <EyeOff size={13} /> : <Eye size={13} />} 공개 페이지 보기 <ExternalLink size={11} />
          </a>
        )}
      </div>
    </div>
  );
};

export default PortfolioManager;
