import { displayImage } from '../lib/imageUrl';
import { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { animate, AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import JSZip from 'jszip';
import { buildXlsxBlob } from '../lib/xlsxBuilder';
import { buildShareSheets, exportTodayStr, saveBlob } from '../lib/classExport';
import { supabase } from '../lib/supabase';
import { toUnitLabel } from '../lib/unitLabel';
import { fetchPublicDriveFolderItems, driveItemToPublicGalleryItem, parseVideoUrl, isVerticalVideoUrl } from '../lib/gallery';
import Pagination from '../components/Pagination';
import { getResultImagePublicUrls } from '../components/common/ImageCarousel';
import {
  RefreshCw,
  Users,
  FileText,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  ExternalLink,
  Loader2,
  StickyNote,
  CheckCircle2,
  Download,
  X,
  ZoomIn,
  ChevronLeft,
  ChevronRight,
  Images,
  Lock,
  ArrowRight,
  BookOpen,
  AlignLeft,
  Link2,
  ImageIcon,
  File as FileIcon,
  Sparkles,
  BarChart2,
  Home,
  Presentation,
  LayoutGrid,
  List as ListIcon,
} from 'lucide-react';
import ResultFileActions from '../components/common/ResultFileActions';
import PercentLoader from '../components/common/PercentLoader';
import { createPortal } from 'react-dom';
import FullScreenView from '../components/common/FullScreenView';
import { computeFinalMarks } from '../lib/finalSubmission';
import ResultLinks from '../components/common/ResultLinks';
import { BoardSearchBox } from '../components/board/BoardLiveBits';
import { RECENT_MS, useNow, agoLabel } from '../lib/boardLive';
import QuickOpenLink, { pickQuickOpen, listQuickOpenAll } from '../components/common/QuickOpenLink';
import ShowcaseBoards from '../components/share/ShowcaseBoards';
import ShowcaseGallery, { type ShowcaseEntry } from '../components/share/ShowcaseGallery';
import { ShortTextChart } from './tools/SurveyTool';
import type { SurveyQuestion, SurveyAnswer } from './tools/SurveyTool';
import {
  MultipleChoiceBarChart, YesNoPieChart, StarRatingBarChart, OpinionScaleBarChart, RankingBarChart,
} from '../components/share/ShareCharts';
import { appToast } from '../lib/appDialog';

// "[한 줄 느낌] ..." 형태의 학생 글을 항목별로 나눔 (학교 프로젝트 공유 화면과 같은 규칙)
function parseQuoteSections(content: string): { label: string; text: string }[] {
  const out: { label: string; text: string }[] = [];
  const re = /\[([^\]]{1,20})\]\s*([^[]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const text = m[2].trim();
    if (text) out.push({ label: m[1].trim(), text });
  }
  return out;
}

const CountUpNumber = ({ value }: { value: number }) => {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    const controls = animate(0, value, {
      duration: 1,
      ease: 'easeOut',
      onUpdate: (v) => setDisplay(Math.round(v)),
    });
    return controls.stop;
  }, [value]);
  return <>{display}</>;
};

const RESULT_TYPE_BADGE: Record<string, { icon: ReactNode; color: string; label: string }> = {
  text:  { icon: <AlignLeft size={11} />, color: 'text-primary bg-primary/10',     label: '텍스트' },
  link:  { icon: <Link2 size={11} />,     color: 'text-blue-500 bg-blue-50',       label: '링크' },
  image: { icon: <ImageIcon size={11} />, color: 'text-emerald-500 bg-emerald-50', label: '이미지' },
  file:  { icon: <FileIcon size={11} />,  color: 'text-amber-500 bg-amber-50',     label: '파일' },
};

const CONTENT_TYPE_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/bmp': 'bmp',
  'image/tiff': 'tiff',
};

async function blobDownload(url: string, filename: string) {
  const res = await fetch(url);
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

const fmtTime = (d: string) => new Date(d).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** 한 번에 낸 글·링크·파일·사진을 "제출 1건"으로 묶는다 (학교 프로젝트 결과 화면과 같은 방식) */
interface ResultBundle {
  id: string;
  items: ResultRow[];
  created_at: string;
  week_number: number | null;
  title: string;
  kind: string;
  isGroup: boolean;
}

const bundleRows = (rows: ResultRow[]): ResultBundle[] => {
  const map = new Map<string, ResultRow[]>();
  for (const r of rows) {
    const key = r.submission_group || r.id;
    const arr = map.get(key);
    if (arr) arr.push(r); else map.set(key, [r]);
  }
  return [...map.values()].map((items) => ({
    id: items[0].id,
    items,
    created_at: items.reduce((m, x) => (x.created_at > m ? x.created_at : m), items[0].created_at),
    week_number: items[0].week_number,
    title: items.find((x) => x.title)?.title || '',
    kind: [...new Set(items.map((x) => x.result_type))].sort().join('+'),
    isGroup: items.some((x) => x.is_group_submission),
  })).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
};

/** 제출 묶음을 종류별 개수로 요약 (글 2 · 사진 3 …) */
const kindCounts = (bundles: ResultBundle[]): [string, number][] => {
  const m = new Map<string, number>();
  bundles.forEach((b) => b.items.forEach((x) => { if (x.result_type) m.set(x.result_type, (m.get(x.result_type) || 0) + 1); }));
  return [...m.entries()];
};

const bundleMarks = (bundles: ResultBundle[]) =>
  computeFinalMarks(bundles.map((b) => ({ id: b.id, week: b.week_number, title: b.title, created_at: b.created_at })));

/** 묶음 기준 ⭐ 최종을 계산해 목록 카드용 소스·표시를 만든다 */
const markedSources = (rows: ResultRow[]) => {
  const bundles = bundleRows(rows);
  const bm = bundleMarks(bundles);
  const marks = new Map<string, 'final' | 'older'>();
  const sources = bundles.flatMap((b) => b.items.map((x) => {
    const m = bm.get(b.id);
    if (m) marks.set(x.id, m);
    return { ...x, created_at: b.created_at };
  }));
  return { sources, marks };
};

/** 목록 카드의 "바로 열기": 묶음 기준 ⭐ 최종(없으면 최근) 하나를 고른다 */
const quickOpenOf = (rows: ResultRow[]) => {
  const { sources, marks } = markedSources(rows);
  return pickQuickOpen(sources, marks);
};

/** 제출 1건을 카드 한 장으로 보여준다 (글 + 사진 + 링크 + 파일 모두) */
type BundleCardProps = {
  bundle: ResultBundle;
  mark?: 'final' | 'older';
  extraBadges?: ReactNode;
  onZoom: (urls: string[], names: string[]) => void;
  unit?: string;
};

/** 목록에서는 긴 글을 앞부분만 보여 카드 높이를 맞추고, 누르면 큰 창에서 전체를 보여 준다 */
const BundleCard = (props: BundleCardProps) => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <>
      <BundleCardBody {...props} onOpenFull={() => setOpen(true)} />
      {open && createPortal(
        <div className="fixed inset-0 z-[250] bg-black/50 flex items-center justify-center p-3 sm:p-6" onClick={() => setOpen(false)}>
          <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 flex justify-end bg-white/95 px-3 pt-3">
              <button type="button" onClick={() => setOpen(false)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-black text-sm">
                <X size={16} /> 닫기
              </button>
            </div>
            <div className="px-3 pb-3">
              <BundleCardBody {...props} expanded />
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};

const BundleCardBody = ({ bundle, mark, extraBadges, onZoom, expanded, onOpenFull, unit = '주차' }: BundleCardProps & {
  expanded?: boolean;
  onOpenFull?: () => void;
}) => {
  const { items } = bundle;
  const textRef = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el || expanded) return;
    setClipped(el.scrollHeight > el.clientHeight + 2);
  }, [bundle, expanded]);
  const types = [...new Set(items.map((x) => x.result_type))];
  const imgs = [...new Set(items.flatMap((x) => x.image_urls || []))];
  const imgNames = imgs.map((_, i) => `${bundle.title || '결과물'}-${i + 1}.webp`);
  const linkUrls = items.map((x) => x.link_url).filter(Boolean) as string[];
  return (
    <div className={`min-w-0 bg-white rounded-xl border p-4 ${mark === 'final' ? 'border-amber-300 ring-2 ring-amber-200' : 'border-emerald-100'} ${mark === 'older' ? 'opacity-80' : ''}`}>
      <div className="flex items-center gap-2 mb-2 flex-wrap">
        <span className="text-[13px] font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100">📁 결과물</span>
        {mark === 'final' && <span className="text-[13px] font-black text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">⭐ 최종 제출</span>}
        {mark === 'older' && <span className="text-[13px] font-black text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">이전 제출</span>}
        {extraBadges}
        {bundle.isGroup && <span className="text-[13px] font-black text-violet-700 bg-violet-50 px-2 py-0.5 rounded-full">👥 조별 제출</span>}
        {types.map((t) => {
          const b = RESULT_TYPE_BADGE[t];
          return b ? (
            <span key={t} className={`flex items-center gap-1 text-[13px] font-black px-2 py-0.5 rounded-full ${b.color}`}>{b.icon} {b.label}</span>
          ) : null;
        })}
        {bundle.week_number && <span className="text-[13px] font-bold text-gray-400">{bundle.week_number}{unit}</span>}
        <span className="text-[13px] font-bold text-gray-400 ml-auto">{fmtTime(bundle.created_at)}</span>
      </div>
      {bundle.title && <p className="text-base font-black text-gray-800 mb-1.5">{bundle.title}</p>}
      <div className="relative">
        <div ref={textRef} className={expanded ? '' : 'max-h-52 overflow-hidden'}>
          {items.filter((x) => x.text_content && x.result_type !== 'link' && x.result_type !== 'file' && !linkUrls.includes(x.text_content.trim())).map((x) => (
            <p key={`t${x.id}`} className="text-base text-gray-700 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{x.text_content}</p>
          ))}
        </div>
        {!expanded && clipped && (
          <>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-white to-transparent" />
            <button type="button" onClick={onOpenFull} className="absolute inset-0 cursor-pointer" aria-label="전체 내용 보기" />
          </>
        )}
      </div>
      {!expanded && clipped && (
        <button type="button" onClick={onOpenFull} className="mt-2 w-full rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 py-2 text-[13px] font-black text-gray-600">
          📖 전체 내용 보기
        </button>
      )}
      {imgs.length > 0 && (
        <div className="mt-2 relative group cursor-pointer" onClick={() => onZoom(imgs, imgNames)}>
          <img src={imgs[0]} alt="결과물 이미지" className="rounded-lg max-h-56 object-cover w-full transition-opacity group-hover:opacity-90" />
          {imgs.length > 1 && (
            <div className="absolute bottom-2 right-2 bg-black/60 text-white text-[13px] font-bold px-1.5 py-0.5 rounded-full">1/{imgs.length}</div>
          )}
          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
            <div className="bg-black/50 rounded-full p-2"><ZoomIn size={20} className="text-white" /></div>
          </div>
        </div>
      )}
      <ResultLinks urls={linkUrls} />
      {items.filter((x) => x.file_url).map((x) => (
        <ResultFileActions key={`f${x.id}`} url={x.file_url as string} displayName={x.display_name} storagePath={x.storage_path} tone="emerald" size="sm" />
      ))}
    </div>
  );
};

function getAvatarUrl(student: { avatar_url?: string | null; full_name: string }) {
  return student.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(student.full_name)}&background=random`;
}

interface StudentRow {
  id: string;
  full_name: string;
  student_number: number | null;
  avatar_url: string | null;
}

interface ObsRow {
  id: string;
  student_id: string;
  activity_name: string;
  content: string;
  created_at: string;
  week_number: number | null;
}

interface ResultRow {
  id: string;
  student_id: string;
  week_number: number | null;
  title: string;
  text_content: string;
  result_type: string;
  created_at: string;
  link_url?: string | null;
  file_url?: string | null;
  image_url?: string | null;
  image_urls?: string[];
  display_name?: string | null;
  storage_path?: string | null;
  group_id?: string | null;
  is_group_submission?: boolean;
  submission_group?: string | null;
  /** 선생님이 발표회 대표작으로 고른 제출 */
  showcase_pick?: boolean;
}

interface GroupRow {
  id: string;
  name: string;
  color: string;
  sort_order: number;
}

interface StudentData {
  student: StudentRow;
  obs: ObsRow[];
  results: ResultRow[];
}

type TabKey = 'overview' | 'results' | 'showcase' | 'gallery' | 'setech' | 'survey';

interface GalleryItem {
  id: string;
  file_url: string;
  file_type: 'image' | 'video';
  file_name: string | null;
  caption: string | null;
  week_number: number | null;
  created_at: string;
}

interface EvalRow {
  student_id: string;
  setech_content: string;
  achievement_level: string | null;
  status: string | null;
}

const ShareClassView = () => {
  const { classId } = useParams<{ classId: string }>();

  const reduceMotion = useReducedMotion();

  // ── 인증 상태 ──────────────────────────────────────────────────────────────
  const sessionKey = `share_verified_${classId}`;
  const codeSessionKey = `share_code_${classId}`;
  const [verified, setVerified] = useState(() => sessionStorage.getItem(`share_verified_${classId}`) === 'true');
  const [codeInput, setCodeInput] = useState('');
  // 새로고침 후에도 인증된 세션이면 업로드 검증에 쓸 입장 코드를 유지해야 함
  const [verifiedCode, setVerifiedCode] = useState(() => sessionStorage.getItem(`share_code_${classId}`) || '');
  const [codeError, setCodeError] = useState('');
  const [lockUntilMs, setLockUntilMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const lockRemainingSec = lockUntilMs ? Math.max(0, Math.ceil((lockUntilMs - nowMs) / 1000)) : 0;
  const isCodeLocked = lockRemainingSec > 0;

  useEffect(() => {
    if (!lockUntilMs) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (now >= lockUntilMs) {
        setLockUntilMs(null);
        setCodeError('');
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [lockUntilMs]);
  const [verifying, setVerifying] = useState(false);

  // ── 클래스 메타 ────────────────────────────────────────────────────────────
  const [classInfo, setClassInfo] = useState<any>(null);
  const unit = toUnitLabel(classInfo?.unit_label);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  // ── 데이터 ─────────────────────────────────────────────────────────────────
  const [studentData, setStudentData] = useState<StudentData[]>([]);
  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [groupMembersMap, setGroupMembersMap] = useState<Record<string, string[]>>({});
  const [galleryItems, setGalleryItems] = useState<GalleryItem[]>([]);
  const [, setDriveFolders] = useState<{ folder_id: string; week_number: number | null }[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [evalMap, setEvalMap] = useState<Record<string, EvalRow>>({});
  const [attendanceSummary, setAttendanceSummary] = useState<{ total: number; byStatus: Record<string, number> } | null>(null);
  const [surveyResults, setSurveyResults] = useState<{ formTitle: string; phase: string | null; questions: SurveyQuestion[]; answersByQuestion: Record<string, SurveyAnswer[]>; responseCount: number }[]>([]);

  // ── UI 상태 ────────────────────────────────────────────────────────────────
  // 주소 뒤에 ?tab=showcase 를 붙이면 그 탭이 먼저 열린다 (없는 탭이면 아래 effect가 첫 탭으로 돌려놓음)
  const [activeTab, setActiveTab] = useState<TabKey>(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    return (['overview', 'results', 'showcase', 'gallery', 'setech', 'survey'] as TabKey[]).find(k => k === t) ?? 'overview';
  });
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [modalStudentId, setModalStudentId] = useState<string | null>(null);
  const [studentSubTab, setStudentSubTab] = useState<Record<string, 'obs' | 'results'>>({});
  const [obsPageByStudent, setObsPageByStudent] = useState<Record<string, number>>({});
  const [resultsPageByStudent, setResultsPageByStudent] = useState<Record<string, number>>({});
  const OBS_PAGE_SIZE = 1;
  const RESULTS_PAGE_SIZE = 6; // 한 줄 3장 × 2줄
  const [weekFilter, setWeekFilter] = useState<number | 'all'>('all');
  const [showcaseMode, setShowcaseMode] = useState<'group' | 'individual' | null>(null);
  const [resultsViewMode, setResultsViewMode] = useState<'student' | 'group'>('student');
  // 학생별 보기: 표(기본) / 격자
  const [resultsLayout, setResultsLayout] = useState<'table' | 'grid'>('table');
  const [resultSearch, setResultSearch] = useState('');
  const [modalGroupId, setModalGroupId] = useState<string | null>(null);
  const [galleryShown, setGalleryShown] = useState(40);
  const [lightbox, setLightbox] = useState<{ urls: string[]; names: string[]; index: number } | null>(null);

  // 확대 보기: 키보드 ←/→ 로 사진 넘기기, Esc 로 닫기
  const lightboxOpen = lightbox !== null;
  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setLightbox(prev => prev && prev.urls.length > 1 ? { ...prev, index: (prev.index - 1 + prev.urls.length) % prev.urls.length } : prev);
      else if (e.key === 'ArrowRight') setLightbox(prev => prev && prev.urls.length > 1 ? { ...prev, index: (prev.index + 1) % prev.urls.length } : prev);
      else if (e.key === 'Escape') setLightbox(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);
  const [zipping, setZipping] = useState(false);
  const [downloading, setDownloading] = useState(false);


  // ── Step 1: 클래스 메타 로드 (항상 실행) ──────────────────────────────────
  useEffect(() => {
    if (!classId) return;
    (async () => {
      setMetaLoading(true);
      // 이름·과목·공유 여부만 받아온다 (학생 자료는 입장 코드 확인 후 서버 창구에서 받음)
      const { data: metaRows, error } = await supabase.rpc('share_class_meta', { p_class_id: classId });
      const cls = Array.isArray(metaRows) ? metaRows[0] : null;

      if (error || !cls) {
        setMetaError('공유 링크가 유효하지 않거나 접근할 수 없습니다.');
      } else if (cls.share_enabled === false) {
        setMetaError('이 공유 링크는 현재 비활성화되어 있습니다.\n담당 선생님께 문의해주세요.');
      } else {
        setClassInfo(cls);
      }
      setMetaLoading(false);
    })();
  }, [classId]);

  // 선생님이 입장 코드를 꺼 둔 반이면 코드 입력 화면 없이 바로 들어간다 (서버도 같은 설정으로 통과시킴)
  useEffect(() => {
    if (classInfo && classInfo.require_code === false) setVerified(true);
  }, [classInfo]);

  // ── Step 2: 인증 후 전체 데이터 로드 ──────────────────────────────────────
  const fetchData = useCallback(async () => {
    if (!classId || !classInfo) return;
    setDataLoading(true);

    try {
      // 입장 코드를 서버가 확인한 뒤에만 자료 묶음을 받는다
      const { data: payload, error: payloadError } = await supabase.rpc('share_class_data', {
        p_class_id: classId,
        p_code: verifiedCode,
      });
      if (payloadError || !payload) {
        if (!verifiedCode || payloadError?.message?.includes('SHARE_CODE_REJECTED')) {
          sessionStorage.removeItem(sessionKey);
          sessionStorage.removeItem(codeSessionKey);
          setVerifiedCode('');
          setVerified(false);
          setCodeError('입장 코드를 다시 입력해 주세요.');
        }
        return;
      }
      const cls: any = (payload as any).class || {};
      const norm = (s: string) => s?.replace(/\s+/g, '').toLowerCase() || '';
      const topicWeekMap: Record<string, number> = {};
      ((cls.weekly_plan as any[]) || []).forEach((p: any) => {
        if (p.topic && p.week) topicWeekMap[norm(p.topic)] = Number(p.week);
      });

      const students = ((payload as any).students || []) as StudentRow[];
      const studentList = [...students].sort((a, b) => a.full_name.localeCompare(b.full_name, 'ko'));
      const studentIds = studentList.map((s) => s.id);

      if (studentIds.length > 0) {
        const obs = (payload as any).observations || [];
        const results = (payload as any).results || [];

        const obsWithWeek: ObsRow[] = obs.map((o: any) => ({
          ...o,
          week_number: topicWeekMap[norm(o.activity_name)] ?? null,
        }));

        const resultsWithUrls: ResultRow[] = results.map((r: any) => {
          let image_url: string | null = null;
          let file_url: string | null = null;
          let image_urls: string[] = [];
          if (r.result_type === 'image') {
            image_urls = getResultImagePublicUrls(supabase.storage, r);
            image_url = image_urls[0] || null;
          } else if (r.result_type === 'file' && r.storage_path) {
            const { data } = supabase.storage.from('student-attachments').getPublicUrl(r.storage_path);
            file_url = data?.publicUrl || null;
          }
          return { ...r, image_url, image_urls, file_url };
        });

        setStudentData(
          studentList.map((student) => ({
            student,
            obs: obsWithWeek.filter((o) => o.student_id === student.id),
            results: resultsWithUrls.filter((r) => r.student_id === student.id),
          }))
        );

        // 세특 (student_evaluations)
        const newEvalMap: Record<string, EvalRow> = {};
        ((payload as any).evaluations || []).forEach((e: any) => { newEvalMap[e.student_id] = e; });
        setEvalMap(newEvalMap);
      } else {
        setStudentData([]);
        setEvalMap({});
      }

      // 조(그룹) 목록 + 조원 매핑
      const groupList: GroupRow[] = (payload as any).groups || [];
      setGroups(groupList);

      const newGroupMembersMap: Record<string, string[]> = {};
      ((payload as any).group_members || []).forEach((m: any) => {
        if (!newGroupMembersMap[m.group_id]) newGroupMembersMap[m.group_id] = [];
        newGroupMembersMap[m.group_id].push(m.student_id);
      });
      setGroupMembersMap(newGroupMembersMap);

      // 갤러리 (업로드된 사진 + 구글 드라이브 연동 폴더)
      const driveResult = await fetchPublicDriveFolderItems(classId, verifiedCode).catch(() => ({ items: [], folders: [] }));
      setGalleryItems([...((payload as any).gallery || []), ...driveResult.items.map(driveItemToPublicGalleryItem)]);
      setDriveFolders(driveResult.folders);

      // 출석 요약 (교사가 공유페이지 노출을 켠 경우에만 서버가 내려줌)
      const attendanceStatuses = (payload as any).attendance_statuses as string[] | null;
      if (attendanceStatuses) {
        const byStatus: Record<string, number> = {};
        attendanceStatuses.forEach((status) => {
          byStatus[status] = (byStatus[status] || 0) + 1;
        });
        setAttendanceSummary({ total: attendanceStatuses.length, byStatus });
      } else {
        setAttendanceSummary(null);
      }

      // 설문 결과: 교사가 지정한 설문 + 이 학급 대상 설문(응답 3명 이상). 응답자 식별 없이 집계만
      const forms: any[] = [...(((payload as any).surveys || []) as any[]).map(f => ({ ...f, phase: f.phase ?? null }))];
      const shared = (payload as any).survey;
      if (shared && !forms.some(f => f.title === shared.title && f.response_count === shared.response_count)) {
        forms.unshift({ ...shared, phase: null });
      }
      setSurveyResults(forms.map(f => {
        const answersByQuestion: Record<string, SurveyAnswer[]> = {};
        (f.answers || []).forEach((a: any) => {
          if (!answersByQuestion[a.question_id]) answersByQuestion[a.question_id] = [];
          answersByQuestion[a.question_id].push(a);
        });
        return {
          formTitle: f.title || '설문',
          phase: f.phase,
          questions: (f.questions || []) as SurveyQuestion[],
          answersByQuestion,
          responseCount: f.response_count || 0,
        };
      }));

      setLastUpdated(new Date());
    } catch (err) {
      console.error('ShareClassView fetchData error:', err);
    } finally {
      setDataLoading(false);
    }
  }, [classId, classInfo, verifiedCode, sessionKey, codeSessionKey]);

  useEffect(() => {
    if (verified && classInfo) fetchData();
  }, [verified, classInfo, fetchData]);

  // ── 입장 코드 확인 (서버 RPC로 검증) ─────────────────────────────────────
  const handleVerify = async () => {
    if (!classInfo || isCodeLocked) return;
    setVerifying(true);
    setCodeError('');
    const { data, error } = await supabase.rpc('share_class_verify', {
      p_class_id: classInfo.id,
      p_code:     codeInput.trim(),
    });
    const row = Array.isArray(data) ? data[0] : null;
    if (!error && row?.ok) {
      sessionStorage.setItem(sessionKey, 'true');
      sessionStorage.setItem(codeSessionKey, codeInput.trim());
      setVerifiedCode(codeInput.trim());
      setVerified(true);
    } else if (row?.lock_until) {
      setNowMs(Date.now());
      setLockUntilMs(new Date(row.lock_until).getTime());
      setCodeError('');
    } else if (row && typeof row.attempts_left === 'number') {
      setCodeError(`입장 코드가 올바르지 않습니다 (남은 시도 ${row.attempts_left}번). 담당 선생님께 확인해 주세요.`);
    } else {
      setCodeError('입장 코드가 올바르지 않습니다. 담당 선생님께 확인해 주세요.');
    }
    setVerifying(false);
  };


  const allWeeks = useMemo(() =>
    Array.from(new Set([
      ...studentData.flatMap((sd) => sd.obs.map((o) => o.week_number).filter(Boolean)),
      ...studentData.flatMap((sd) => sd.results.map((r) => r.week_number).filter(Boolean)),
    ] as number[])).sort((a, b) => a - b),
    [studentData]
  );

  const filteredData = useMemo(() =>
    studentData.map((sd) => ({
      ...sd,
      obs: weekFilter === 'all' ? sd.obs : sd.obs.filter((o) => o.week_number === weekFilter),
      results: weekFilter === 'all' ? sd.results : sd.results.filter((r) => r.week_number === weekFilter),
    })),
    [studentData, weekFilter]
  );

  // 갤러리 주차 버튼은 사진에 실제로 붙은 주차만 (하루짜리 수업처럼 없으면 '전체'만 보임)
  const galleryWeeks = useMemo(() =>
    Array.from(new Set(galleryItems.map((g) => g.week_number).filter(Boolean) as number[])).sort((a, b) => a - b),
    [galleryItems]
  );
  const galleryFilter: number | 'all' = weekFilter !== 'all' && galleryWeeks.includes(weekFilter) ? weekFilter : 'all';
  const filteredGallery = useMemo(() =>
    galleryFilter === 'all' ? galleryItems : galleryItems.filter((g) => g.week_number === galleryFilter),
    [galleryItems, galleryFilter]
  );

  const studentById = useMemo(() => {
    const map: Record<string, StudentRow> = {};
    studentData.forEach((sd) => { map[sd.student.id] = sd.student; });
    return map;
  }, [studentData]);

  const groupsWithMembers = useMemo(() =>
    groups.map((g) => ({
      group: g,
      students: (groupMembersMap[g.id] || [])
        .map((sid) => studentById[sid])
        .filter(Boolean)
        .sort((a, b) => (a.student_number ?? 0) - (b.student_number ?? 0)),
    })),
    [groups, groupMembersMap, studentById]
  );

  // 조별 제출은 조원 수만큼 행이 복제되므로 group_id+created_at+result_type 기준으로 중복 제거
  const groupResultsMap = useMemo(() => {
    const map: Record<string, ResultRow[]> = {};
    const seen = new Set<string>();
    for (const sd of filteredData) {
      for (const r of sd.results) {
        if (!r.is_group_submission || !r.group_id) continue;
        // 같은 제출(submission_group)의 조원별 복제 행은 저장 시각이 0.04초쯤 달라서 시각 대신 제출 묶음 번호로 비교
        const dedupeKey = `${r.group_id}_${r.submission_group || r.created_at}_${r.result_type}_${r.storage_path || r.file_url || r.id}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        if (!map[r.group_id]) map[r.group_id] = [];
        map[r.group_id].push(r);
      }
    }
    Object.values(map).forEach((arr) => arr.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()));
    return map;
  }, [filteredData]);

  // 제출한 학생·조만 목록에 보여 준다 (미제출 인원은 숫자로만 안내)
  // 검색어: 띄어쓰기는 무시하고, 여러 단어는 모두 들어 있어야 찾아진다 (이름·조 이름·제목·내용)
  const searchWords = useMemo(
    () => resultSearch.trim().split(/\s+/).map((w) => w.replace(/\s+/g, '').toLowerCase()).filter(Boolean),
    [resultSearch]
  );
  const matchesSearch = useCallback((parts: (string | null | undefined)[]) => {
    if (searchWords.length === 0) return true;
    const text = parts.filter(Boolean).join(' ').replace(/\s+/g, '').toLowerCase();
    return searchWords.every((w) => text.includes(w));
  }, [searchWords]);
  const resultTextParts = (r: ResultRow) => [r.title, r.text_content, r.display_name, r.link_url];
  // 이름이 맞는 사람(조)이 있으면 그들만, 없을 때만 제목·내용에서 찾는다
  const submittedData = useMemo(() => {
    const has = filteredData.filter((sd) => sd.obs.length > 0 || sd.results.length > 0);
    if (searchWords.length === 0) return has;
    const byName = has.filter((sd) => matchesSearch([sd.student.full_name]));
    if (byName.length > 0) return byName;
    return has.filter((sd) => matchesSearch([
      ...sd.obs.flatMap((o) => [o.activity_name, o.content]),
      ...sd.results.flatMap(resultTextParts),
    ]));
  }, [filteredData, matchesSearch, searchWords]);
  const submittedGroups = useMemo(() => {
    const has = groupsWithMembers.filter(({ group }) => (groupResultsMap[group.id] || []).length > 0);
    if (searchWords.length === 0) return has;
    const byName = has.filter(({ group, students }) => matchesSearch([group.name, ...students.map((st) => st.full_name)]));
    if (byName.length > 0) return byName;
    return has.filter(({ group }) => matchesSearch((groupResultsMap[group.id] || []).flatMap(resultTextParts)));
  }, [groupsWithMembers, groupResultsMap, matchesSearch, searchWords]);
  // 명단 + 주차 표: 미제출 학생도 흐리게 함께 보여 준다 (검색은 이름 먼저, 없으면 제출 내용에서)
  const nowTick = useNow();
  const rosterRows = useMemo(() => {
    let base = filteredData;
    if (searchWords.length > 0) {
      const byName = filteredData.filter((sd) => matchesSearch([sd.student.full_name]));
      base = byName.length > 0 ? byName : submittedData;
    }
    return base.map((sd) => {
      const bundles = bundleRows(sd.results);
      const latest = [...sd.obs.map((o) => o.created_at), ...bundles.map((b) => b.created_at)].sort().pop() || '';
      const perWeek: Record<number, number> = {};
      bundles.forEach((b) => { if (b.week_number) perWeek[b.week_number] = (perWeek[b.week_number] || 0) + 1; });
      sd.obs.forEach((o) => { if (o.week_number) perWeek[o.week_number] = (perWeek[o.week_number] || 0) + 1; });
      return { ...sd, bundles, latest, perWeek, total: bundles.length + sd.obs.length };
    });
  }, [filteredData, searchWords, matchesSearch, submittedData]);
  const groupRows = useMemo(() => {
    let base = groupsWithMembers;
    if (searchWords.length > 0) {
      const byName = groupsWithMembers.filter(({ group, students }) => matchesSearch([group.name, ...students.map((st) => st.full_name)]));
      base = byName.length > 0 ? byName : submittedGroups;
    }
    return base.map(({ group, students }) => {
      const results = groupResultsMap[group.id] || [];
      const bundles = bundleRows(results);
      const latest = bundles.map((b) => b.created_at).sort().pop() || '';
      const perWeek: Record<number, number> = {};
      bundles.forEach((b) => { if (b.week_number) perWeek[b.week_number] = (perWeek[b.week_number] || 0) + 1; });
      return { group, students, results, bundles, latest, perWeek, total: bundles.length };
    });
  }, [groupsWithMembers, groupResultsMap, submittedGroups, searchWords, matchesSearch]);
  const totalObs = filteredData.reduce((a, sd) => a + sd.obs.length, 0);
  // 제출 건수: 링크·파일·글을 낱개로 세지 않고 '제출 묶음' 기준. 조별 제출은 조원 수만큼 복사돼 있어 한 번만 센다
  const totalSubmissions =
    filteredData.reduce((a, sd) => a + bundleRows(sd.results.filter((r) => !(r.is_group_submission && r.group_id))).length, 0) +
    Object.values(groupResultsMap).reduce((a, rows) => a + bundleRows(rows).length, 0);
  const activeCount = filteredData.filter((sd) => sd.obs.length > 0 || sd.results.length > 0).length;
  const totalObsAll = studentData.reduce((a, sd) => a + sd.obs.length, 0);

  // 내용이 있는 탭만 보여 준다 (설문 탭과 같은 규칙)
  const hasResultsTab = studentData.some((sd) => sd.results.length > 0 || sd.obs.length > 0);
  const hasSetechTab = studentData.some((sd) => sd.obs.length > 0) || Object.values(evalMap).some((ev) => !!ev?.setech_content);
  // 학급 발표회: 사람(조)마다 ⭐ 최종 제출 1건. 주차 필터·검색과 무관하게 전체 기준
  const showcase = useMemo(() => {
    const build = (id: string, owner: string, members: string[] | undefined, rows: ResultRow[]): ShowcaseEntry | null => {
      if (rows.length === 0) return null;
      const bundles = bundleRows(rows);
      const marks = bundleMarks(bundles);
      // 선생님이 고른 대표작이 있으면 그것, 없으면 가장 마지막 제출
      const pickedB = bundles.find((x) => x.items.some((i) => i.showcase_pick));
      const b = pickedB || bundles.find((x) => marks.get(x.id) === 'final') || bundles[0];
      // 지정한 항목(글·링크·파일 하나씩)이 있으면 그것들만 모아서 한 작품으로 보여 준다
      const its = pickedB ? bundles.flatMap((x) => x.items).filter((i) => i.showcase_pick) : b.items;
      const listIts = pickedB ? bundles.filter((x) => x.week_number === b.week_number).flatMap((x) => x.items) : its;
      const img = its.map((x) => x.image_urls?.[0] || x.image_url).find(Boolean) || null;
      return {
        id, owner, members,
        title: b.title || its.find((x) => x.display_name)?.display_name || `${owner}의 작품`,
        text: its.find((x) => x.text_content && x.result_type !== 'link' && x.result_type !== 'file')?.text_content || null,
        imageUrl: img,
        week: b.week_number,
        submittedAt: b.created_at,
        submissionCount: bundles.length,
        picked: !!pickedB,
        target: pickQuickOpen(its),
        items: listQuickOpenAll(listIts.map((i) => ({ ...i, showcase_pick: !!pickedB && !!i.showcase_pick }))),
      };
    };
    const groupRowsMap: Record<string, ResultRow[]> = {};
    const seen = new Set<string>();
    const indRows: { student: StudentRow; rows: ResultRow[] }[] = [];
    for (const sd of studentData) {
      const mine: ResultRow[] = [];
      for (const r of sd.results) {
        if (r.is_group_submission && r.group_id) {
          const k = `${r.group_id}_${r.submission_group || r.created_at}_${r.result_type}_${r.storage_path || r.file_url || r.id}`;
          if (seen.has(k)) continue;
          seen.add(k);
          (groupRowsMap[r.group_id] ||= []).push(r);
        } else mine.push(r);
      }
      indRows.push({ student: sd.student, rows: mine });
    }
    const groupEntries: ShowcaseEntry[] = [];
    const groupPending: string[] = [];
    groupsWithMembers.forEach(({ group, students }, gi) => {
      const e = build(`g-${group.id}`, group.name, students.map((s) => s.full_name), groupRowsMap[group.id] || []);
      if (e) e.groupOrder = gi + 1;
      if (e) groupEntries.push(e); else groupPending.push(group.name);
    });
    const indEntries: ShowcaseEntry[] = [];
    const indPending: string[] = [];
    indRows.sort((a, b) => (a.student.student_number ?? 0) - (b.student.student_number ?? 0)).forEach(({ student, rows }) => {
      const e = build(`s-${student.id}`, student.full_name, undefined, rows);
      if (e) indEntries.push(e); else indPending.push(student.full_name);
    });
    return { groupEntries, groupPending, indEntries, indPending };
  }, [studentData, groupsWithMembers]);
  const showcaseUse: 'group' | 'individual' =
    showcaseMode && (showcaseMode === 'group' ? showcase.groupEntries.length : showcase.indEntries.length) > 0
      ? showcaseMode
      : showcase.groupEntries.length > 0 ? 'group' : 'individual';
  const hasShowcaseTab = showcase.groupEntries.length + showcase.indEntries.length > 0;

  const availableTabs = useMemo(() => {
    const t: TabKey[] = ['overview'];
    if (hasResultsTab) t.push('results');
    if (hasShowcaseTab) t.push('showcase');
    t.push('gallery');
    if (hasSetechTab) t.push('setech');
    if (surveyResults.length > 0) t.push('survey');
    return t;
  }, [hasResultsTab, hasShowcaseTab, hasSetechTab, surveyResults.length]);
  useEffect(() => {
    if (!dataLoading && !availableTabs.includes(activeTab)) setActiveTab(availableTabs[0]);
  }, [availableTabs, activeTab, dataLoading]);

  const jumpTab = (key: TabKey) => {
    setActiveTab(key);
    document.getElementById('main-content')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  };
  // 한눈에 보기: 이미 받아 둔 데이터로만 계산 (새 요청 없음)
  const overview = useMemo(() => {
    const weekMap = new Map<number, { count: number; people: Set<string> }>();
    let lastAt = '';
    let submitters = 0;
    const recent: { id: string; name: string; at: string }[] = [];
    const now = Date.now();
    for (const sd of studentData) {
      const bundles = bundleRows(sd.results);
      let latest = '';
      const bump = (iso: string) => { if (iso > latest) latest = iso; };
      bundles.forEach((b) => {
        bump(b.created_at);
        if (b.week_number) {
          const w = weekMap.get(b.week_number) ?? { count: 0, people: new Set<string>() };
          w.count += 1; w.people.add(sd.student.id); weekMap.set(b.week_number, w);
        }
      });
      sd.obs.forEach((o) => {
        bump(o.created_at);
        if (o.week_number) {
          const w = weekMap.get(o.week_number) ?? { count: 0, people: new Set<string>() };
          w.count += 1; w.people.add(sd.student.id); weekMap.set(o.week_number, w);
        }
      });
      if (latest) {
        submitters += 1;
        if (latest > lastAt) lastAt = latest;
        if (now - new Date(latest).getTime() < RECENT_MS) recent.push({ id: sd.student.id, name: sd.student.full_name, at: latest });
      }
    }
    recent.sort((x, y) => (x.at < y.at ? 1 : -1));
    const weeks = [...weekMap.entries()].sort((x, y) => x[0] - y[0]).map(([w, v]) => ({ week: w, count: v.count, people: v.people.size }));
    return { weeks, lastAt, submitters, recent };
  }, [studentData, nowTick]);
  const overviewImgs = useMemo(
    () => galleryItems.filter((g) => g.file_type === 'image').sort((x, y) => (x.created_at < y.created_at ? 1 : -1)),
    [galleryItems]
  );

  const spotlightQuotes = useMemo(() => {
    const byStudent = new Map<string, { student: StudentRow; content: string }[]>();
    for (const sd of studentData) {
      for (const o of sd.obs) {
        const text = (o.content || '').trim();
        if (text.length < 20 || text.length > 220) continue;
        const arr = byStudent.get(sd.student.id) ?? [];
        arr.push({ student: sd.student, content: text });
        byStudent.set(sd.student.id, arr);
      }
    }
    const perStudent = Array.from(byStudent.values()).map(arr => arr[Math.floor(Math.random() * arr.length)]);
    for (let i = perStudent.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [perStudent[i], perStudent[j]] = [perStudent[j], perStudent[i]];
    }
    return perStudent.slice(0, 3);
  }, [studentData]);

  const [spotlightIndex, setSpotlightIndex] = useState(0);
  useEffect(() => { setSpotlightIndex(0); }, [spotlightQuotes.length]);
  useEffect(() => {
    if (reduceMotion || spotlightQuotes.length <= 1) return;
    const timer = setInterval(() => {
      setSpotlightIndex((i) => (i + 1) % spotlightQuotes.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [reduceMotion, spotlightQuotes.length]);

  const snapshotResults = useMemo(() => {
    const byStudent = new Map<string, { student: StudentRow; result: ResultRow }[]>();
    for (const sd of studentData) {
      for (const r of sd.results) {
        const arr = byStudent.get(sd.student.id) ?? [];
        arr.push({ student: sd.student, result: r });
        byStudent.set(sd.student.id, arr);
      }
    }
    const perStudent = Array.from(byStudent.values()).map((arr) => arr[Math.floor(Math.random() * arr.length)]);
    for (let i = perStudent.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [perStudent[i], perStudent[j]] = [perStudent[j], perStudent[i]];
    }
    return perStudent.slice(0, 3);
  }, [studentData]);

  const [snapshotIndex, setSnapshotIndex] = useState(0);
  useEffect(() => { setSnapshotIndex(0); }, [snapshotResults.length]);
  useEffect(() => {
    if (reduceMotion || snapshotResults.length <= 1) return;
    const timer = setInterval(() => {
      setSnapshotIndex((i) => (i + 1) % snapshotResults.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [reduceMotion, snapshotResults.length]);

  const allGalleryImgs = filteredGallery.filter((g) => g.file_type === 'image');
  const allGalleryImgUrls = allGalleryImgs.map((g) => g.file_url);
  const allGalleryImgNames = allGalleryImgs.map((g, i) => g.file_name || `image_${i + 1}.webp`);
  const handleZipDownload = async () => {
    if (zipping || allGalleryImgs.length === 0) return;
    setZipping(true);
    try {
      const zip = new JSZip();
      await Promise.all(
        allGalleryImgs.map(async (item, i) => {
          const res = await fetch(item.file_url);
          const blob = await res.blob();
          // 드라이브 연동 이미지는 file_url이 확장자 없는 프록시 주소(/api/drive-file?...)라
          // Content-Type/파일명 기준으로 확장자를 판별해야 함 (그렇지 않으면 파일명에 '/'가
          // 섞여 zip 안에 엉뚱한 폴더 구조가 생김)
          const ext =
            CONTENT_TYPE_EXT[(res.headers.get('content-type') || '').split(';')[0].trim()] ||
            item.file_name?.match(/\.([a-zA-Z0-9]+)$/)?.[1] ||
            item.file_url.split('?')[0].match(/\.([a-zA-Z0-9]+)$/)?.[1] ||
            'jpg';
          const baseName = (item.file_name?.replace(/\.[^./]+$/, '') || `image_${i + 1}`).replace(/[\\/]/g, '_');
          const name = `${String(i + 1).padStart(3, '0')}_${baseName}.${ext}`;
          zip.file(name, blob);
        })
      );
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const label = weekFilter === 'all' ? '전체' : `${weekFilter}${unit}`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(zipBlob);
      a.download = `${classInfo?.name || '갤러리'}_${label}.zip`;
      a.click();
      URL.revokeObjectURL(a.href);
    } finally {
      setZipping(false);
    }
  };


  // ── 엑셀 다운로드 (전체 / 결과 / 기록 / 설문 시트) ──────────────────────────
  const downloadXLSX = async () => {
    setDownloading(true);
    try {
      const className = classInfo?.name || '클래스';
      const sheets = buildShareSheets({
        className,
        unit,
        students: studentData.map(({ student, obs, results }) => ({
          id: student.id,
          student_number: student.student_number ?? null,
          full_name: student.full_name,
          obs,
          results,
        })),
        evalMap,
        surveys: surveyResults,
        attendance: attendanceSummary,
      });
      saveBlob(await buildXlsxBlob(sheets), `${className}_학급기록_${exportTodayStr()}.xlsx`);
    } catch (err) {
      console.error('XLSX 다운로드 오류:', err);
      appToast('엑셀 파일 생성 중 오류가 발생했습니다.');
    } finally {
      setDownloading(false);
    }
  };

  // ── 로딩 / 에러 ───────────────────────────────────────────────────────────
  if (metaLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <PercentLoader label="확인 중" />
      </div>
    );
  }

  if (metaError) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white rounded-2xl shadow-md p-8 text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-red-50 flex items-center justify-center mx-auto">
            <AlertCircle size={28} className="text-red-400" />
          </div>
          <h2 className="text-xl font-black text-gray-800">접근할 수 없습니다</h2>
          <p className="text-base text-gray-500 leading-relaxed whitespace-pre-line">{metaError}</p>
        </div>
      </div>
    );
  }

  // ── 입장 코드 화면 ────────────────────────────────────────────────────────
  if (!verified) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-purple-50 flex items-center justify-center p-6">
        <div className="max-w-sm w-full space-y-6">
          {/* 카드 */}
          <div className="bg-white rounded-3xl shadow-xl border border-gray-100 overflow-hidden">
            <div className="bg-gradient-to-r from-indigo-500 to-purple-600 px-8 py-7 text-center">
              <div className="w-14 h-14 bg-white/20 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <Lock size={26} className="text-white" />
              </div>
              <h1 className="text-white font-black text-lg leading-tight">
                {classInfo?.name}
                {classInfo?.subject ? ` · ${classInfo.subject}` : ''}
              </h1>
              <p className="text-indigo-200 text-[13px] font-semibold mt-1">선생님 공유 보기</p>
            </div>

            <div className="px-8 py-7 space-y-5">
              <p className="text-base text-gray-600 text-center leading-relaxed">
                담당 선생님께 받은 <span className="font-black text-indigo-600">입장 코드</span>를<br />
                입력해 주세요.
              </p>

              <div className="space-y-3">
                <input
                  type="text"
                  value={codeInput}
                  onChange={(e) => { setCodeInput(e.target.value.toUpperCase()); setCodeError(''); }}
                  onKeyDown={(e) => e.key === 'Enter' && handleVerify()}
                  placeholder="입장 코드 (예: AB1C2D)"
                  maxLength={10}
                  className={`w-full px-4 py-3.5 text-center text-xl font-black tracking-[0.3em] rounded-2xl border-2 outline-none transition-all ${
                    codeError
                      ? 'border-red-300 bg-red-50 text-red-700'
                      : 'border-gray-200 focus:border-indigo-400 bg-gray-50 text-gray-900'
                  }`}
                />
                {isCodeLocked && (
                  <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-center">
                    <p className="text-[13px] text-red-600 font-semibold">코드를 5번 틀려서 잠시 잠겼어요</p>
                    <p className="text-2xl font-black text-red-600 tabular-nums mt-1">
                      {String(Math.floor(lockRemainingSec / 60)).padStart(2, '0')}:{String(lockRemainingSec % 60).padStart(2, '0')}
                    </p>
                    <p className="text-[13px] text-red-500 mt-1">시간이 지나면 다시 입력할 수 있어요</p>
                  </div>
                )}
                {codeError && !isCodeLocked && (
                  <p className="text-[13px] text-red-500 font-semibold text-center">{codeError}</p>
                )}

                <button
                  onClick={handleVerify}
                  disabled={!codeInput.trim() || verifying || isCodeLocked}
                  className="w-full py-3.5 bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700 disabled:opacity-40 text-white font-black rounded-2xl flex items-center justify-center gap-2 transition-all shadow-lg shadow-indigo-200"
                >
                  {verifying
                    ? <Loader2 size={18} className="animate-spin" />
                    : <><span>입장하기</span><ArrowRight size={16} /></>
                  }
                </button>
              </div>
            </div>
          </div>

          <p className="text-center text-[13px] text-gray-400 font-semibold">
            클래스로그 AI — 수업 기록부터 세특까지
          </p>
        </div>
      </div>
    );
  }

  // ── 메인 뷰 ───────────────────────────────────────────────────────────────
  const printImages = filteredGallery.filter((g) => g.file_type === 'image');
  const filterLabel = weekFilter === 'all' ? '전체' : `${weekFilter}${unit}`;
  const printToday = new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });

  return (
    <>
    <div className="min-h-screen bg-gray-50 font-sans print:hidden">
      {/* 헤더 */}
      <div className="print:hidden">
        {/* 헤더 (학교 프로젝트 공유 화면과 같은 남색 보고서형) */}
        <div style={{ background: '#0e1a33' }} className="text-white">
          <motion.div
            className="max-w-5xl mx-auto px-5 sm:px-6 pt-10 sm:pt-14 pb-10"
            initial={reduceMotion ? undefined : { opacity: 0, y: 14 }}
            animate={reduceMotion ? undefined : { opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <p className="text-lg font-bold" style={{ color: '#ffb4a8' }}>선생님 공유 보기</p>
              <a href="/" className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-white/20 hover:bg-white/10 transition-colors shrink-0">
                <Sparkles size={11} />
                <span className="text-xs font-semibold text-white/70">Powered by 클래스로그 AI</span>
              </a>
            </div>
            <h1 className="text-4xl sm:text-5xl font-black leading-[1.25] tracking-tight mb-3" style={{ color: '#fff' }}>
              {classInfo?.name}
              {classInfo?.subject && <span className="text-2xl sm:text-3xl font-bold" style={{ color: 'rgba(255,255,255,0.55)' }}>{` · ${classInfo.subject}`}</span>}
            </h1>
            <div className="flex items-center gap-4 text-lg flex-wrap text-slate-300">
              <span>{studentData.length}명의 학생이 참여 중</span>
              {lastUpdated && <span className="text-lg">{lastUpdated.toLocaleString('ko-KR')} 기준</span>}
            </div>
            {(() => {
              const participationRate = studentData.length > 0 ? Math.round((activeCount / studentData.length) * 100) : 0;
              const goTo = (key: typeof activeTab) => {
                setActiveTab(key);
                document.getElementById('main-content')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
              };
              const stats = [
                { key: 'results' as const, label: '학생', value: studentData.length, unit: '명' },
                { key: 'results' as const, label: `활동 참여 (${activeCount}/${studentData.length}명)`, value: participationRate, unit: '%' },
                ...(hasResultsTab ? [{ key: 'results' as const, label: '전체 제출', value: totalSubmissions, unit: '건' }] : []),
                { key: 'gallery' as const, label: '갤러리', value: galleryItems.length, unit: '장' },
                ...(hasSetechTab ? [{ key: 'setech' as const, label: '기록', value: totalObsAll, unit: '건' }] : []),
                ...(surveyResults.length > 0 ? [{ key: 'survey' as const, label: '설문 결과', value: surveyResults.reduce((n, r) => Math.max(n, r.responseCount), 0), unit: '명' }] : []),
              ];
              return (
                <div className={`grid grid-cols-2 ${stats.length >= 6 ? 'sm:grid-cols-6' : stats.length === 5 ? 'sm:grid-cols-5' : 'sm:grid-cols-4'} mt-8 border-t border-white/20`}>
                  {stats.map(({ key, label, value, unit }) => (
                    <button key={label} onClick={() => goTo(key)} className="text-left pt-5 pb-2 pr-2 hover:opacity-80 transition-opacity">
                      <span className={`block text-4xl font-black tabular-nums leading-tight ${value > 0 ? 'text-white' : 'text-slate-500'}`}>
                        <CountUpNumber value={value} /><span className="text-lg font-bold ml-0.5">{unit}</span>
                      </span>
                      <span className="text-lg text-slate-300">{label}</span>
                    </button>
                  ))}
                </div>
              );
            })()}
          </motion.div>
        </div>

        {/* 스포트라이트 인용구 (자동 슬라이드 캐러셀) */}
        {spotlightQuotes.length > 0 && (() => {
          const cur = spotlightQuotes[spotlightIndex] ?? spotlightQuotes[0];
          const sections = parseQuoteSections(cur.content);
          const heroIdx = sections.length === 0 ? -1
            : (() => {
              const i = sections.findIndex(x => x.label.includes('한 줄') || x.label.includes('느낌'));
              return i >= 0 ? i : sections.reduce((m, x, k) => (x.text.length < sections[m].text.length ? k : m), 0);
            })();
          const hero = heroIdx >= 0 ? sections[heroIdx] : null;
          const rest = sections.filter((_, i) => i !== heroIdx).slice(0, 3);
          const goToQuote = (n: number) => setSpotlightIndex((n + spotlightQuotes.length) % spotlightQuotes.length);
          return (
            <div className="bg-white border-b border-slate-200 overflow-hidden">
              <div className="max-w-5xl mx-auto px-5 sm:px-6 py-8 sm:py-10">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={spotlightIndex}
                    initial={reduceMotion ? undefined : { opacity: 0, x: 16 }}
                    animate={reduceMotion ? undefined : { opacity: 1, x: 0 }}
                    exit={reduceMotion ? undefined : { opacity: 0, x: -16 }}
                    transition={{ duration: 0.4, ease: 'easeOut' }}
                  >
                    {hero ? (
                      <>
                        <p className="text-lg font-bold mb-2 text-violet-600">{hero.label}</p>
                        <blockquote className="text-2xl sm:text-4xl font-black text-slate-900 leading-snug tracking-tight">
                          “{hero.text}”
                        </blockquote>
                        {rest.length > 0 && (
                          <div className={`grid gap-x-8 gap-y-5 mt-7 pt-6 border-t border-slate-200 ${rest.length === 1 ? 'sm:grid-cols-1' : rest.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
                            {rest.map(x => (
                              <div key={x.label}>
                                <p className="text-lg font-bold mb-1 text-violet-600">{x.label}</p>
                                <p className="text-lg text-slate-800 leading-relaxed line-clamp-4">{x.text}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    ) : (
                      <blockquote className="text-xl sm:text-3xl font-bold text-slate-900 leading-snug tracking-tight">
                        “{cur.content}”
                      </blockquote>
                    )}
                    <p className="text-lg text-slate-600 mt-6">
                      {classInfo?.name} · <span className="font-bold text-slate-800">{cur.student.full_name}</span>
                    </p>
                  </motion.div>
                </AnimatePresence>
                {spotlightQuotes.length > 1 && (
                  <div className="flex items-center gap-3 mt-4 text-slate-600">
                    <button onClick={() => goToQuote(spotlightIndex - 1)} aria-label="이전 글" className="p-2 -ml-2 rounded-lg hover:bg-slate-100 transition-colors">
                      <ChevronLeft size={22} />
                    </button>
                    <span className="text-lg font-bold tabular-nums min-w-[4.5rem] text-center">{spotlightIndex + 1} / {spotlightQuotes.length}</span>
                    <button onClick={() => goToQuote(spotlightIndex + 1)} aria-label="다음 글" className="p-2 rounded-lg hover:bg-slate-100 transition-colors">
                      <ChevronRight size={22} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* 탭 바 + 다운로드 */}
        <div className="bg-white border-b border-gray-100 sticky top-0 z-10">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1 bg-gray-100 border border-gray-200 rounded-2xl p-1" role="tablist">
              {[
                { key: 'overview', label: '한눈에 보기', icon: Home },
                ...(hasResultsTab ? [{ key: 'results', label: '전체 제출', icon: FileText }] : []),
                ...(hasShowcaseTab ? [{ key: 'showcase', label: '대표작 발표', icon: Presentation }] : []),
                { key: 'gallery', label: `갤러리${galleryItems.length > 0 ? ` (${galleryItems.length})` : ''}`, icon: Images },
                ...(hasSetechTab ? [{ key: 'setech', label: '기록', icon: BookOpen }] : []),
                ...(surveyResults.length > 0 ? [{ key: 'survey', label: '설문 결과', icon: BarChart2 }] : []),
              ].map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  onClick={() => setActiveTab(key as TabKey)}
                  role="tab"
                  aria-selected={activeTab === key}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-[15px] font-black whitespace-nowrap transition-all ${
                    activeTab === key ? 'bg-indigo-600 text-white shadow-md' : 'text-gray-500 hover:text-gray-800 hover:bg-white'
                  }`}
                >
                  <Icon size={16} />
                  {label}
                </button>
              ))}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <button
                onClick={fetchData}
                className="p-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-600 transition-all"
                title="새로고침"
              >
                <RefreshCw size={15} />
              </button>
              <button
                onClick={downloadXLSX}
                disabled={downloading}
                className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-base font-black transition-all"
                title="XLSX 엑셀 다운로드"
              >
                {downloading ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                <span className="hidden sm:inline">엑셀 다운로드</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {dataLoading ? (
        <div className="flex items-center justify-center py-32">
          <PercentLoader label="학급 기록 불러오는 중" />
        </div>
      ) : (
        <main id="main-content" className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">

          {/* ── 한눈에 보기 탭 ── */}
          {activeTab === 'overview' && (
            <>
              {/* 한 줄 현황 */}
              <div className="bg-white rounded-2xl border border-gray-100 px-5 py-4 flex items-center justify-between gap-3 flex-wrap">
                <p className="text-[17px] font-black text-gray-900">
                  {studentData.length}명 중 <span className="text-indigo-600">{overview.submitters}명</span>이 <span className="text-indigo-600">{totalSubmissions + totalObsAll}건</span>을 제출했어요
                </p>
                {overview.lastAt && <span className="text-[14px] font-bold text-gray-500">마지막 제출 {agoLabel(overview.lastAt, nowTick)}</span>}
              </div>

              {/* 방금 제출한 친구 */}
              {overview.recent.length > 0 && (
                <div className="rounded-2xl border-2 border-rose-200 bg-rose-50 px-4 py-3 print:hidden">
                  <p className="text-[14px] font-black text-rose-700 mb-2">🆕 방금 제출한 친구 {overview.recent.length}명 · 눌러서 바로 보기</p>
                  <div className="flex flex-wrap gap-2">
                    {overview.recent.slice(0, 12).map((r) => (
                      <button key={r.id} type="button" onClick={() => setModalStudentId(r.id)}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-[14px] font-bold text-gray-700 hover:border-rose-400 hover:bg-rose-100/60 transition-colors">
                        <span className="font-black">{r.name}</span>
                        <span className="text-rose-600">{agoLabel(r.at, nowTick)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className={`grid gap-4 items-stretch ${overview.weeks.length > 0 && attendanceSummary && attendanceSummary.total > 0 ? 'md:grid-cols-[minmax(0,1fr)_270px]' : ''}`}>
              {/* 주차별 제출 */}
              {overview.weeks.length > 0 && (() => {
                const max = Math.max(...overview.weeks.map((w) => w.count), 1);
                return (
                  <div className="bg-white rounded-2xl border border-gray-100 px-5 py-4 h-full">
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-[15px] font-black text-gray-900">{unit}별 제출</p>
                      <button onClick={() => jumpTab('results')} className="text-[14px] font-black text-indigo-600 hover:text-indigo-800 flex items-center gap-1">
                        결과 자세히 보기 <ArrowRight size={14} />
                      </button>
                    </div>
                    <ul className="space-y-2">
                      {overview.weeks.map((w) => (
                        <li key={w.week} className="flex items-center gap-3">
                          <span className="w-12 text-[14px] font-black text-gray-600 shrink-0">{w.week}{unit}</span>
                          <div className="flex-1 h-3 rounded-full bg-gray-100 overflow-hidden">
                            <div className="h-full rounded-full bg-indigo-500" style={{ width: `${(w.count / max) * 100}%` }} />
                          </div>
                          <span className="w-28 text-right text-[14px] font-bold text-gray-600 tabular-nums shrink-0">
                            <b className="text-gray-900">{w.count}건</b> · {w.people}명
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })()}
              {/* 출석 요약 카드 (학급 전체 통계만, 학생별 상세 없음) */}
              {attendanceSummary && attendanceSummary.total > 0 && (() => {
                const META: [string, string, string][] = [
                  ['present', '출석', '#10b981'], ['late', '지각', '#f59e0b'], ['early_leave', '조퇴', '#f97316'],
                  ['excused', '공결', '#8b5cf6'], ['absent', '결석', '#f43f5e'],
                ];
                const { total, byStatus } = attendanceSummary;
                const rate = Math.round(((byStatus.present || 0) / total) * 100);
                const parts = META.filter(([k]) => byStatus[k]);
                return (
                  <div className="bg-white rounded-2xl border border-gray-100 px-5 py-4 h-full print:hidden">
                    <div className="flex items-end justify-between gap-x-3 gap-y-1 flex-wrap mb-3">
                      <div className="flex items-baseline gap-2">
                        <span className="text-[13px] font-black text-gray-500">출석률</span>
                        <span className="text-3xl font-black text-gray-900 tabular-nums">{rate}%</span>
                      </div>
                      <span className="text-[13px] font-bold text-gray-400">출석 기록 {total}건 기준</span>
                    </div>
                    <div className="flex h-2.5 rounded-full overflow-hidden bg-gray-100" role="img" aria-label={`출석률 ${rate}%`}>
                      {parts.map(([k, , c]) => <div key={k} style={{ width: `${(byStatus[k] / total) * 100}%`, background: c }} />)}
                    </div>
                    <div className="flex flex-wrap gap-x-5 gap-y-1.5 mt-3">
                      {parts.map(([k, label, c]) => (
                        <span key={k} className="flex items-center gap-1.5 text-[14px] font-bold text-gray-600">
                          <span className="w-2.5 h-2.5 rounded-full" style={{ background: c }} />
                          {label} <b className="text-gray-900 tabular-nums">{byStatus[k]}</b>
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })()}
              </div>

              {/* 결과물 스냅샷 카드 (랜덤 3개 스포트라이트 슬라이드) */}
              {snapshotResults.length > 0 && (() => {
                const { student, result: r } = snapshotResults[snapshotIndex];
                const url = r.link_url || r.image_url || r.file_url || null;
                const excerpt = (r.text_content || '').trim();
                const heading = r.title || (excerpt ? excerpt.slice(0, 40) : '제목 없는 결과물');
                const badge = RESULT_TYPE_BADGE[r.result_type];
                const cardInner = (
                  <>
                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden bg-white/70 border border-indigo-100 flex items-center justify-center shrink-0">
                      {r.image_url
                        ? <img src={r.image_url} alt="" loading="lazy" className="w-full h-full object-cover" />
                        : r.link_url
                          ? <Link2 size={26} className="text-indigo-400" />
                          : r.file_url
                            ? <FileIcon size={26} className="text-indigo-400" />
                            : <AlignLeft size={26} className="text-indigo-400" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-black text-indigo-500 mb-0.5">✨ 이런 결과가 올라왔어요</p>
                      <p className="font-black text-gray-900 text-lg truncate">{heading}</p>
                      {excerpt && r.title && <p className="text-[14px] text-gray-500 font-semibold line-clamp-1">{excerpt}</p>}
                      <p className="text-[13px] text-gray-400 font-bold mt-0.5 flex items-center gap-2 flex-wrap">
                        <span className="text-gray-600">{student.full_name}</span>
                        <span>{new Date(r.created_at).toLocaleDateString('ko-KR')}</span>
                        {badge && <span className={`flex items-center gap-1 font-black px-2 py-0.5 rounded-full ${badge.color}`}>{badge.icon}{badge.label}</span>}
                      </p>
                    </div>
                    {url && <ExternalLink size={16} className="text-indigo-300 shrink-0" />}
                  </>
                );
                const shell = 'flex items-center gap-4 rounded-2xl border border-indigo-100 bg-gradient-to-r from-indigo-50 via-white to-white p-4';
                return (
                  <div className="print:hidden">
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={`${student.id}-${r.id}`}
                        initial={reduceMotion ? undefined : { opacity: 0, x: 16 }}
                        animate={reduceMotion ? undefined : { opacity: 1, x: 0 }}
                        exit={reduceMotion ? undefined : { opacity: 0, x: -16 }}
                        transition={{ duration: 0.4, ease: 'easeOut' }}
                      >
                        {url ? (
                          <a href={url} target="_blank" rel="noopener noreferrer" className={`${shell} hover:border-indigo-300 hover:shadow-sm transition-all`}>
                            {cardInner}
                          </a>
                        ) : (
                          <div className={shell}>{cardInner}</div>
                        )}
                      </motion.div>
                    </AnimatePresence>
                    {snapshotResults.length > 1 && (
                      <div className="flex items-center gap-1.5 mt-2.5 px-1">
                        {snapshotResults.map((_, i) => (
                          <button
                            key={i}
                            onClick={() => setSnapshotIndex(i)}
                            aria-label={`${i + 1}번째 결과물 보기`}
                            className={`h-1.5 rounded-full transition-all ${i === snapshotIndex ? 'w-6 bg-indigo-500' : 'w-1.5 bg-indigo-200 hover:bg-indigo-300'}`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 갤러리 미리보기 (사진 6장만 지연 로딩) */}
              {overviewImgs.length > 0 && (
                <div className="bg-white rounded-2xl border border-gray-100 px-5 py-4">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-[15px] font-black text-gray-900">갤러리 미리보기</p>
                    <button onClick={() => jumpTab('gallery')} className="text-[14px] font-black text-indigo-600 hover:text-indigo-800 flex items-center gap-1">
                      전체 {galleryItems.length}장 보기 <ArrowRight size={14} />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {overviewImgs.slice(0, 6).map((g, i) => (
                      <button key={g.id} type="button"
                        onClick={() => setLightbox({ urls: overviewImgs.map((x) => x.file_url), names: overviewImgs.map((x, k) => x.file_name || `image_${k + 1}.webp`), index: i })}
                        className="aspect-square rounded-xl overflow-hidden bg-gray-100 hover:opacity-90 transition-opacity">
                        <img {...displayImage(g.file_url, 640)} alt={g.caption || g.file_name || '갤러리'} loading="lazy" className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 설문 한 줄 요약 */}
              {surveyResults.length > 0 && (
                <button onClick={() => jumpTab('survey')} className="w-full text-left bg-white rounded-2xl border border-gray-100 px-5 py-4 flex items-center justify-between gap-3 hover:border-indigo-300 transition-colors">
                  <span className="text-[15px] font-black text-gray-900">
                    📊 설문 {surveyResults.length}개 · 최대 {surveyResults.reduce((n, r) => Math.max(n, r.responseCount), 0)}명 응답
                  </span>
                  <span className="text-[14px] font-black text-indigo-600 flex items-center gap-1 shrink-0">자세히 보기 <ArrowRight size={14} /></span>
                </button>
              )}
            </>
          )}

          {/* ── 발표회 탭 ── */}
          {activeTab === 'showcase' && (
            <div className="space-y-5">
              <div className="flex justify-end print:hidden">
                <button
                  type="button"
                  onClick={async () => {
                    const url = `${window.location.origin}${window.location.pathname}?tab=showcase`;
                    try {
                      await navigator.clipboard.writeText(url);
                      appToast('발표회 바로가기 링크를 복사했어요. 이 링크로 열면 발표회가 먼저 보여요.');
                    } catch {
                      window.prompt('아래 링크를 복사해 주세요', url);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-xl border border-gray-200 bg-white text-[14px] font-black text-gray-700 hover:border-indigo-300 hover:text-indigo-700 transition-colors"
                >
                  <Link2 size={15} /> 발표회 바로가기 링크 복사
                </button>
              </div>
              <ShowcaseBoards
                key={classId}
                accent="#4f46e5"
                loadList={async () => {
                  const { data, error } = await supabase.rpc('share_class_boards', { p_class_id: classId, p_code: verifiedCode });
                  if (error) throw error;
                  return (data as any[]) || [];
                }}
                loadObjects={async (boardId) => {
                  const { data, error } = await supabase.rpc('share_class_board_objects', { p_class_id: classId, p_code: verifiedCode, p_board_id: boardId });
                  if (error) throw error;
                  return (data as any[]) || [];
                }}
              />
              {showcase.groupEntries.length > 0 && showcase.indEntries.length > 0 && (
                <div data-tour="showcase-toggle" className="inline-flex items-center gap-1 bg-gray-100 border border-gray-200 rounded-xl p-1 print:hidden" role="group" aria-label="발표 단위">
                  {([['group', `조별 (${showcase.groupEntries.length})`], ['individual', `개인별 (${showcase.indEntries.length})`]] as const).map(([k, l]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setShowcaseMode(k)}
                      aria-pressed={showcaseUse === k}
                      className={`px-4 min-h-[40px] rounded-lg text-[15px] font-black transition-all ${showcaseUse === k ? 'bg-indigo-600 text-white shadow-sm' : 'text-gray-500 hover:text-gray-800 hover:bg-white'}`}
                    >{l}</button>
                  ))}
                </div>
              )}
              <ShowcaseGallery
                entries={showcaseUse === 'group' ? showcase.groupEntries : showcase.indEntries}
                pendingNames={showcaseUse === 'group' ? showcase.groupPending : showcase.indPending}
                heading={showcaseUse === 'group' ? '조별 최종 작품' : '개인별 최종 작품'}
                unitLabel={showcaseUse === 'group' ? '조' : '학생'}
                accent="#4f46e5"
                accentSoft="#eef2ff"
              tourPrefix="showcase_tour_teacher_v1"
              note={showcaseUse === 'individual' ? '개인별 화면은 조원 모두에게 같은 작품이 들어가 있을 수 있어요. 조별로 함께 낸 결과는 조원마다 똑같이 보일 수 있으니, 조 단위로 보려면 “조별” 탭을 이용해 주세요.' : undefined}
                hasToggle={showcase.groupEntries.length > 0 && showcase.indEntries.length > 0}
              />
            </div>
          )}

          {/* ── 결과 확인 탭 ── */}
          {activeTab === 'results' && (
            <>
              {/* 주차 필터 */}
              {allWeeks.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap print:hidden">
                  <span className="text-[13px] font-black text-gray-500 mr-1">{unit}:</span>
                  <button
                    onClick={() => setWeekFilter('all')}
                    className={`px-3 py-1.5 rounded-lg text-[13px] font-black transition-all ${
                      weekFilter === 'all' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white text-gray-600 border border-gray-200 hover:border-indigo-300'
                    }`}
                  >
                    전체
                  </button>
                  {allWeeks.map((w) => (
                    <button
                      key={w}
                      onClick={() => setWeekFilter(w)}
                      className={`px-3 py-1.5 rounded-lg text-[13px] font-black transition-all ${
                        weekFilter === w ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white text-gray-600 border border-gray-200 hover:border-indigo-300'
                      }`}
                    >
                      {w}{unit}
                    </button>
                  ))}
                </div>
              )}

              {/* 검색 + 학생별 / 조별 보기 전환 */}
              <div className="flex items-center gap-3 flex-wrap print:hidden">
              <BoardSearchBox value={resultSearch} onChange={setResultSearch} />
              {(submittedGroups.length > 0 || groups.length > 0) && (
                <div className="flex items-center gap-1 bg-gray-100 border border-gray-200 rounded-2xl p-1 w-fit print:hidden" role="group" aria-label="보기 방식">
                  {[
                    { key: 'student' as const, label: `👤 학생별 (${activeCount})` },
                    { key: 'group' as const, label: `👥 조별 (${submittedGroups.length})` },
                  ].map(({ key, label }) => (
                    <button
                      key={key}
                      onClick={() => setResultsViewMode(key)}
                      aria-pressed={resultsViewMode === key}
                      className={`px-4 py-2 rounded-xl text-[15px] font-black whitespace-nowrap transition-all ${
                        resultsViewMode === key ? 'bg-indigo-600 text-white shadow-md' : 'text-gray-500 hover:text-gray-800 hover:bg-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {resultsViewMode === 'student' && (
                <div className="flex items-center gap-1 bg-gray-100 border border-gray-200 rounded-2xl p-1 w-fit print:hidden" role="group" aria-label="목록 모양">
                  {([
                    { key: 'table' as const, label: '표', Icon: ListIcon },
                    { key: 'grid' as const, label: '격자', Icon: LayoutGrid },
                  ]).map(({ key, label, Icon }) => (
                    <button
                      key={key}
                      onClick={() => setResultsLayout(key)}
                      aria-pressed={resultsLayout === key}
                      className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-[15px] font-black whitespace-nowrap transition-all ${
                        resultsLayout === key ? 'bg-indigo-600 text-white shadow-md' : 'text-gray-500 hover:text-gray-800 hover:bg-white'
                      }`}
                    >
                      <Icon size={15} /> {label}
                    </button>
                  ))}
                </div>
              )}
              </div>

              <p className="text-[14px] font-bold text-gray-500 print:hidden">💡 학생(조) 줄을 누르면 결과가 열려요. <b className="text-gray-700">바로 열기</b>는 ⭐ 최종 제출을 새 탭에서 곧바로 열어요.</p>

              {/* 학생 명단 + 주차 표: 이름·제목·개수만 먼저 보이고, 사진·본문은 이름을 눌러야 열린다 */}
              {/* 격자 보기: 학생 한 명이 칸 하나. 미제출은 맨 아래에 따로 모아 눈에 띄게 */}
              {resultsViewMode === 'student' && resultsLayout === 'grid' && rosterRows.length > 0 && (
                <div className="space-y-4 print:hidden">
                  <ul className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                    {rosterRows.filter((r) => r.total > 0).map(({ student, results, bundles, obs, latest, total }) => {
                      const fresh = latest && nowTick - new Date(latest).getTime() < RECENT_MS;
                      const qo = quickOpenOf(results);
                      return (
                        <li key={student.id}>
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => setModalStudentId(student.id)}
                            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setModalStudentId(student.id); } }}
                            className={`h-full flex flex-col gap-2 rounded-2xl border p-3.5 cursor-pointer transition-colors hover:border-indigo-300 hover:bg-indigo-50/40 ${fresh ? 'bg-rose-50/60 border-rose-200' : 'bg-white border-gray-200'}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-black text-gray-900 text-lg leading-tight truncate">{student.full_name}</p>
                              <span className="shrink-0 text-2xl font-black text-indigo-700 leading-none">{total}<span className="text-[12px] font-bold text-gray-400 ml-0.5">건</span></span>
                            </div>
                            {fresh && <span className="w-fit text-[12px] font-black px-2 py-0.5 rounded-full bg-rose-500 text-white">🆕 방금</span>}
                            <div className="flex flex-wrap gap-1 flex-1 content-start">
                              {kindCounts(bundles.filter((b) => !b.isGroup)).map(([t, n]) => (
                                <span key={t} className={`flex items-center gap-1 text-[12px] font-bold px-2 py-0.5 rounded-md ${RESULT_TYPE_BADGE[t]?.color || 'text-gray-600 bg-gray-100'}`}>
                                  {RESULT_TYPE_BADGE[t]?.icon} {RESULT_TYPE_BADGE[t]?.label || t} {n}
                                </span>
                              ))}
                              {bundles.some((b) => b.isGroup) && (
                                <span className="text-[12px] font-bold px-2 py-0.5 rounded-md bg-violet-50 border border-violet-100 text-violet-700">👥 조 {bundles.filter((b) => b.isGroup).length}</span>
                              )}
                              {obs.length > 0 && <span className="text-[12px] font-bold px-2 py-0.5 rounded-md bg-violet-50 border border-violet-100 text-violet-600">📝 기록 {obs.length}</span>}
                            </div>
                            <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                              <QuickOpenLink target={qo} compact />
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {rosterRows.some((r) => r.total === 0) && (
                    <div className="rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50 px-4 py-3">
                      <p className="text-[15px] font-black text-amber-800 mb-2">미제출 {rosterRows.filter((r) => r.total === 0).length}명</p>
                      <div className="flex flex-wrap gap-2">
                        {rosterRows.filter((r) => r.total === 0).map(({ student }) => (
                          <span key={student.id} className="text-[15px] font-bold px-3 py-1 rounded-lg bg-white border border-amber-200 text-amber-900">{student.full_name}</span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {resultsViewMode === 'student' && rosterRows.length > 0 && (
                <div className={`bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden ${resultsLayout === 'grid' ? 'hidden print:block' : ''}`}>
                  {allWeeks.length > 0 && (
                    <div className="flex items-center gap-2 px-4 py-2.5 bg-gray-50 border-b border-gray-200 text-[13px] font-black text-gray-500">
                      <span className="flex-1 sm:flex-none sm:w-32 sm:shrink-0">학생</span>
                      <span className="flex-1 min-w-0 hidden sm:block">낸 작품</span>
                      <div className="hidden sm:flex gap-1 shrink-0">
                        {allWeeks.map((w) => <span key={w} className="w-8 sm:w-10 text-center">{w}주</span>)}
                      </div>
                      <span className="w-10 text-right shrink-0">합계</span>
                      <span className="w-[8rem] shrink-0" />
                      <span className="w-[18px] shrink-0" />
                    </div>
                  )}
                  <ul className="divide-y divide-gray-100">
                    {rosterRows.map(({ student, results, bundles, obs, latest, perWeek, total }) => {
                      const has = total > 0;
                      const fresh = has && latest && nowTick - new Date(latest).getTime() < RECENT_MS;
                      const qo = quickOpenOf(results);
                      return (
                        <li key={student.id} className={`${has ? '' : 'opacity-45'} ${fresh ? 'bg-rose-50/60' : ''}`}>
                          <div
                            role={has ? 'button' : undefined}
                            tabIndex={has ? 0 : undefined}
                            onClick={() => has && setModalStudentId(student.id)}
                            onKeyDown={(e) => { if (has && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setModalStudentId(student.id); } }}
                            className={`flex items-center gap-2 px-4 py-3 ${has ? 'cursor-pointer hover:bg-indigo-50/50' : 'cursor-default'}`}
                          >
                            <div className="flex-1 min-w-0 sm:flex-none sm:w-32 sm:shrink-0">
                              <p className="font-black text-gray-900 text-lg truncate">{student.full_name}</p>
                              {fresh && <span className="inline-block text-[13px] font-black px-2 py-0.5 rounded-full bg-rose-500 text-white">🆕 방금</span>}
                              {!has && <span className="text-[13px] font-bold text-gray-400">미제출</span>}
                            </div>
                            <div className="flex-1 min-w-0 hidden sm:flex flex-wrap gap-1.5">
                              {kindCounts(bundles.filter((b) => !b.isGroup)).map(([t, n]) => (
                                <span key={t} className={`flex items-center gap-1 text-[13px] font-bold px-2.5 py-1 rounded-lg ${RESULT_TYPE_BADGE[t]?.color || 'text-gray-600 bg-gray-100'}`}>
                                  {RESULT_TYPE_BADGE[t]?.icon} {RESULT_TYPE_BADGE[t]?.label || t} {n}
                                </span>
                              ))}
                              {bundles.some((b) => b.isGroup) && (
                                <span className="text-[13px] font-bold px-2.5 py-1 rounded-lg bg-violet-50 border border-violet-100 text-violet-700">👥 조 제출 {bundles.filter((b) => b.isGroup).length}</span>
                              )}
                              {obs.length > 0 && <span className="text-[13px] font-bold px-2.5 py-1 rounded-lg bg-violet-50 border border-violet-100 text-violet-600">📝 활동 기록 {obs.length}</span>}
                            </div>
                            {allWeeks.length > 0 && (
                              <div className="hidden sm:flex gap-1 shrink-0">
                                {allWeeks.map((w) => (
                                  <span key={w} className={`w-8 sm:w-10 h-8 rounded-lg flex items-center justify-center text-[14px] font-black ${perWeek[w] ? 'bg-indigo-100 text-indigo-700' : 'bg-gray-50 text-gray-300'}`}>
                                    {perWeek[w] || '·'}
                                  </span>
                                ))}
                              </div>
                            )}
                            <span className={`w-10 text-right shrink-0 text-lg font-black ${has ? 'text-gray-800' : 'text-gray-300'}`}>{total}</span>
                            <span className="shrink-0 w-[8rem] flex justify-end" onClick={(e) => e.stopPropagation()}>
                              <QuickOpenLink target={qo} compact />
                            </span>
                            <ChevronRight size={18} className={`shrink-0 ${has ? 'text-gray-400' : 'text-transparent'}`} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {resultsViewMode === 'student' && rosterRows.length > 0 && (
                <p className="text-[13px] font-bold text-gray-400">제출 {rosterRows.filter((r) => r.total > 0).length}명 · 미제출 {rosterRows.filter((r) => r.total === 0).length}명 · 이름을 누르면 사진·본문이 열려요</p>
              )}

              {resultsViewMode === 'student' && rosterRows.length === 0 && (
                <div className="flex flex-col items-center py-20 space-y-3">
                  <div className="w-20 h-20 rounded-3xl bg-gray-100 flex items-center justify-center">
                    <StickyNote size={32} className="text-gray-300" />
                  </div>
                  <p className="font-black text-gray-400 text-base">{searchWords.length > 0 ? `"${resultSearch.trim()}"에 맞는 학생이 없어요` : '제출한 학생이 아직 없습니다'}</p>
                </div>
              )}

              {/* 조 명단: 학생별 보기와 같은 한 줄 모양 */}
              {resultsViewMode === 'group' && groupRows.length > 0 && (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                  {allWeeks.length > 0 && (
                    <div className="flex items-center gap-2 px-4 py-2.5 bg-gray-50 border-b border-gray-200 text-[13px] font-black text-gray-500">
                      <span className="flex-1 sm:flex-none sm:w-44 sm:shrink-0">조</span>
                      <span className="flex-1 min-w-0 hidden sm:block">낸 작품</span>
                      <div className="hidden sm:flex gap-1 shrink-0">
                        {allWeeks.map((w) => <span key={w} className="w-8 sm:w-10 text-center">{w}주</span>)}
                      </div>
                      <span className="w-10 text-right shrink-0">합계</span>
                      <span className="w-[8rem] shrink-0" />
                      <span className="w-[18px] shrink-0" />
                    </div>
                  )}
                  <ul className="divide-y divide-gray-100">
                    {groupRows.map(({ group, students, results, bundles, latest, perWeek, total }) => {
                      const has = total > 0;
                      const fresh = has && latest && nowTick - new Date(latest).getTime() < RECENT_MS;
                      const qo = quickOpenOf(results);
                      return (
                        <li key={group.id} className={`${has ? '' : 'opacity-45'} ${fresh ? 'bg-rose-50/60' : ''}`}>
                          <div
                            role={has ? 'button' : undefined}
                            tabIndex={has ? 0 : undefined}
                            onClick={() => has && setModalGroupId(group.id)}
                            onKeyDown={(e) => { if (has && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setModalGroupId(group.id); } }}
                            className={`flex items-center gap-2 px-4 py-3 ${has ? 'cursor-pointer hover:bg-indigo-50/50' : 'cursor-default'}`}
                          >
                            <div className="flex-1 min-w-0 sm:flex-none sm:w-44 sm:shrink-0">
                              <p className="font-black text-gray-900 text-lg truncate flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: group.color }} />
                                <span className="truncate">{group.name}</span>
                              </p>
                              <p className="text-[13px] font-bold text-gray-400 truncate">
                                {students.length > 0 ? students.map((st) => st.full_name).join(' · ') : '조원 없음'}
                              </p>
                              {fresh && <span className="inline-block text-[13px] font-black px-2 py-0.5 rounded-full bg-rose-500 text-white">🆕 방금</span>}
                              {!has && <span className="text-[13px] font-bold text-gray-400">미제출</span>}
                            </div>
                            <div className="flex-1 min-w-0 hidden sm:flex flex-wrap gap-1.5">
                              {kindCounts(bundles).map(([t, n]) => (
                                <span key={t} className={`flex items-center gap-1 text-[13px] font-bold px-2.5 py-1 rounded-lg ${RESULT_TYPE_BADGE[t]?.color || 'text-gray-600 bg-gray-100'}`}>
                                  {RESULT_TYPE_BADGE[t]?.icon} {RESULT_TYPE_BADGE[t]?.label || t} {n}
                                </span>
                              ))}
                            </div>
                            {allWeeks.length > 0 && (
                              <div className="hidden sm:flex gap-1 shrink-0">
                                {allWeeks.map((w) => (
                                  <span key={w} className={`w-8 sm:w-10 h-8 rounded-lg flex items-center justify-center text-[14px] font-black ${perWeek[w] ? 'bg-indigo-100 text-indigo-700' : 'bg-gray-50 text-gray-300'}`}>
                                    {perWeek[w] || '·'}
                                  </span>
                                ))}
                              </div>
                            )}
                            <span className={`w-10 text-right shrink-0 text-lg font-black ${has ? 'text-gray-800' : 'text-gray-300'}`}>{total}</span>
                            <span className="shrink-0 w-[8rem] flex justify-end" onClick={(e) => e.stopPropagation()}>
                              <QuickOpenLink target={qo} compact />
                            </span>
                            <ChevronRight size={18} className={`shrink-0 ${has ? 'text-gray-400' : 'text-transparent'}`} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {resultsViewMode === 'group' && groupRows.length === 0 && (
                <div className="flex flex-col items-center py-20 space-y-3">
                  <div className="w-20 h-20 rounded-3xl bg-gray-100 flex items-center justify-center">
                    <Users size={32} className="text-gray-300" />
                  </div>
                  <p className="font-black text-gray-400 text-base">{searchWords.length > 0 ? `"${resultSearch.trim()}"에 맞는 조가 없어요` : '제출한 조가 아직 없습니다'}</p>
                </div>
              )}
            </>
          )}

          {/* ── 갤러리 탭 ── */}
          {activeTab === 'gallery' && (
            <>
              {/* 주차 필터 + ZIP 다운로드 */}
              <div className="flex items-center gap-2 flex-wrap">
                {galleryWeeks.length > 0 && (
                  <>
                    <span className="text-[13px] font-black text-gray-500 mr-1">{unit}:</span>
                    <button
                      onClick={() => setWeekFilter('all')}
                      className={`px-3 py-1.5 rounded-lg text-[13px] font-black transition-all ${galleryFilter === 'all' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white text-gray-600 border border-gray-200 hover:border-indigo-300'}`}
                    >
                      전체
                    </button>
                    {galleryWeeks.map((w) => (
                      <button key={w} onClick={() => setWeekFilter(w)}
                        className={`px-3 py-1.5 rounded-lg text-[13px] font-black transition-all ${galleryFilter === w ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white text-gray-600 border border-gray-200 hover:border-indigo-300'}`}
                      >
                        {w}{unit}
                      </button>
                    ))}
                  </>
                )}
                {allGalleryImgs.length > 0 && (
                  <button
                    onClick={handleZipDownload}
                    disabled={zipping}
                    className="ml-auto flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[13px] font-black transition-all shadow-sm"
                  >
                    {zipping
                      ? <><Loader2 size={13} className="animate-spin" /> ZIP 생성 중...</>
                      : <><Download size={13} /> 전체 ZIP 다운로드 ({allGalleryImgs.length}장)</>
                    }
                  </button>
                )}
              </div>
              {filteredGallery.some((g) => g.file_type === 'video') && (
                <p className="flex items-center gap-1 text-[13px] text-gray-400 mt-2">
                  <AlertCircle size={11} className="shrink-0" />
                  영상은 이 버튼으로 받아지지 않습니다. 영상을 눌러 재생 화면에서 개별적으로 다운로드해 주세요.
                </p>
              )}

              {filteredGallery.length === 0 ? (
                <div className="flex flex-col items-center py-24 space-y-3">
                  <div className="w-20 h-20 rounded-3xl bg-gray-100 flex items-center justify-center">
                    <Images size={32} className="text-gray-300" />
                  </div>
                  <p className="font-black text-gray-400 text-base">등록된 갤러리 항목이 없습니다</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                  {filteredGallery.slice(0, galleryShown).map((item) =>
                    item.file_type === 'video' ? (
                      <ShareGalleryVideo key={item.id} item={item} />
                    ) : (
                      <div
                        key={item.id}
                        className="relative group cursor-pointer aspect-square rounded-2xl overflow-hidden bg-gray-100 shadow-sm hover:shadow-md transition-all"
                        onClick={() => setLightbox({ urls: allGalleryImgUrls, names: allGalleryImgNames, index: allGalleryImgUrls.indexOf(item.file_url) })}
                      >
                        <img {...displayImage(item.file_url, 640)} alt={item.caption || item.file_name || '갤러리'} loading="lazy" className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" />
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-all" />
                        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <ZoomIn size={22} className="text-white" />
                        </div>
                        <button
                          className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/50 hover:bg-indigo-600 flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-all"
                          onClick={(e) => { e.stopPropagation(); blobDownload(item.file_url, item.file_name || 'image.webp'); }}
                          title="개별 다운로드"
                        >
                          <Download size={13} />
                        </button>
                        {(item.caption || item.week_number) && (
                          <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/60 to-transparent px-3 py-2 opacity-0 group-hover:opacity-100 transition-opacity">
                            {item.week_number && <p className="text-[13px] font-bold text-white/80">{item.week_number}{unit}</p>}
                            {item.caption && <p className="text-[13px] font-semibold text-white truncate">{item.caption}</p>}
                          </div>
                        )}
                      </div>
                    )
                  )}
                </div>
              )}
              {filteredGallery.length > galleryShown && (
                <div className="flex justify-center pt-2">
                  <button onClick={() => setGalleryShown((n) => n + 40)} className="px-6 py-3 rounded-xl bg-white border border-gray-200 hover:border-indigo-300 text-[15px] font-black text-gray-700 transition-colors">
                    사진 더 보기 ({galleryShown}/{filteredGallery.length})
                  </button>
                </div>
              )}
            </>
          )}

          {/* ── 세특 현황 탭 ── */}
          {activeTab === 'setech' && (() => {
            const setechRows = studentData
              .map((sd) => ({
                student: sd.student,
                obs: sd.obs,
                eval: evalMap[sd.student.id] ?? null,
              }))
              .filter((r) => r.obs.length > 0 || !!r.eval?.setech_content);
            const doneCount = setechRows.filter((r) => r.eval?.status === 'done' || r.eval?.status === 'final').length;
                                    const charCounts = setechRows.map((r) => (r.eval?.setech_content || '').length).filter((n) => n > 0);
            const avgChars = charCounts.length > 0 ? Math.round(charCounts.reduce((a, b) => a + b, 0) / charCounts.length) : 0;

            const statusLabel = (s: string | null | undefined) => {
              if (s === 'done' || s === 'final') return { label: '완료', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
              if (s === 'draft') return { label: '초안', cls: 'bg-amber-50 text-amber-700 border-amber-200' };
              return { label: '미작성', cls: 'bg-gray-100 text-gray-400 border-gray-200' };
            };
            const achLabel = (a: string | null | undefined) => {
              if (a === '상') return 'bg-blue-100 text-blue-700';
              if (a === '중') return 'bg-yellow-100 text-yellow-700';
              if (a === '하') return 'bg-red-100 text-red-700';
              return 'bg-gray-100 text-gray-400';
            };

            return (
              <>
                {/* 통계 */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { label: '기록 있는 학생', value: setechRows.length, unit: '명', icon: Users },
                    { label: '활동 기록', value: totalObsAll, unit: '건', icon: FileText },
                    { label: '세특 완료', value: doneCount, unit: '명', icon: CheckCircle2 },
                    { label: '세특 평균 글자수', value: avgChars, unit: '자', icon: BookOpen },
                  ].map(({ label, value, unit, icon: Icon }) => (
                    <div key={label} className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm">
                      <div className="flex items-center gap-1.5 mb-2">
                        <Icon size={13} className="text-gray-400" />
                        <p className="text-[13px] font-black uppercase tracking-widest text-gray-400">{label}</p>
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-3xl font-black text-gray-900">{value}</span>
                        <span className="text-base font-bold text-gray-400">{unit}</span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* 학생 세특 목록 */}
                <div className="space-y-2">
                  {setechRows.map(({ student, obs: sObs, eval: ev }) => {
                    const isExpanded = expandedIds.has(`setech_${student.id}`);
                    const content = ev?.setech_content || '';
                    const hasSetech = !!content;
                    const hasContent = hasSetech || sObs.length > 0;
                    const st = statusLabel(ev?.status);
                    return (
                      <div key={student.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                        <button
                          onClick={() => {
                            if (!hasContent) return;
                            setExpandedIds((prev) => {
                              const next = new Set(prev);
                              const k = `setech_${student.id}`;
                              if (next.has(k)) next.delete(k); else next.add(k);
                              return next;
                            });
                          }}
                          disabled={!hasContent}
                          className={`w-full flex items-center gap-4 px-5 py-4 text-left transition-colors ${hasContent ? 'hover:bg-gray-50 cursor-pointer' : 'cursor-default opacity-60'}`}
                        >
                          <div className="w-9 h-9 rounded-full overflow-hidden shrink-0 bg-gray-100">
                            <img src={getAvatarUrl(student)} alt={student.full_name} className="w-full h-full object-cover" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="font-black text-gray-900 text-base">{student.full_name}</p>
                            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                              {ev?.achievement_level && (
                                <span className={`text-[13px] font-black px-2 py-0.5 rounded-full ${achLabel(ev.achievement_level)}`}>
                                  성취도 {ev.achievement_level}
                                </span>
                              )}
                              {sObs.length > 0 && <span className="text-[13px] font-bold text-violet-600">📝 활동 기록 {sObs.length}건</span>}
                              {hasSetech && (
                                <span className="text-[13px] font-bold text-gray-400">세특 {content.length}자</span>
                              )}
                            </div>
                          </div>
                          {hasSetech && <span className={`shrink-0 text-[13px] font-black px-2.5 py-1 rounded-full border ${st.cls}`}>세특 {st.label}</span>}
                          {hasContent && <div className="shrink-0 text-gray-400">{isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</div>}
                        </button>

                        {isExpanded && (
                          <div className="border-t border-gray-100 px-5 py-4 bg-gray-50/50">
                            {sObs.length > 0 && (
                              <div className="space-y-2 mb-4">
                                {sObs.map((o) => (
                                  <div key={o.id} className="bg-white rounded-xl border border-gray-100 p-3">
                                    <div className="flex items-center gap-2 mb-1">
                                      {o.week_number && <span className="text-[13px] font-bold text-gray-400">{o.week_number}{unit}</span>}
                                      {o.activity_name && <span className="text-[13px] font-semibold text-gray-500">{o.activity_name}</span>}
                                    </div>
                                    <p className="text-base text-gray-700 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{o.content}</p>
                                  </div>
                                ))}
                              </div>
                            )}
                            {hasSetech && (
                              <div>
                                <p className="text-[13px] font-black text-gray-400 mb-1">세특</p>
                                <p className="text-base text-gray-700 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{content}</p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {setechRows.length === 0 && (
                  <div className="flex flex-col items-center py-20 space-y-3">
                    <div className="w-20 h-20 rounded-3xl bg-gray-100 flex items-center justify-center">
                      <BookOpen size={32} className="text-gray-300" />
                    </div>
                    <p className="font-black text-gray-400 text-base">기록이 있는 학생이 아직 없습니다</p>
                  </div>
                )}
              </>
            );
          })()}

          {/* ── 설문 결과 탭 (교사가 지정한 설문 1개, 집계만 노출) ── */}
          {activeTab === 'survey' && surveyResults.length > 0 && (
            <div className="space-y-8">
              {surveyResults.map((surveyResult, si) => (
                <div key={si} className="space-y-4">
                  <div className="bg-white rounded-2xl border border-gray-100 p-4 flex items-center justify-between gap-3">
                    <p className="font-black text-gray-900">{surveyResult.formTitle}{surveyResult.phase === 'pre' ? ' · 사전' : surveyResult.phase === 'post' ? ' · 사후' : ''}</p>
                    <p className="text-[13px] font-bold text-gray-400 shrink-0">총 {surveyResult.responseCount}명 응답</p>
                  </div>
                  {surveyResult.questions.map((q, i) => {
                    const answers = surveyResult.answersByQuestion[q.id] || [];
                    return (
                      <div key={q.id} className="bg-white rounded-2xl border border-gray-100 p-5">
                        <p className="font-black text-gray-900 text-base mb-3">{i + 1}. {q.text}</p>
                        {q.type === 'multiple_choice' && <MultipleChoiceBarChart question={q} answers={answers} />}
                        {q.type === 'yes_no' && <YesNoPieChart answers={answers} />}
                        {q.type === 'star_rating' && <StarRatingBarChart answers={answers} />}
                        {q.type === 'short_text' && <ShortTextChart answers={answers} />}
                        {q.type === 'opinion_scale' && <OpinionScaleBarChart question={q} answers={answers} />}
                        {q.type === 'ranking' && <RankingBarChart question={q} answers={answers} />}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}

          {/* 학교 도입 유도 배너 */}
          <motion.div
            initial={reduceMotion ? undefined : { opacity: 0, y: 20 }}
            whileInView={reduceMotion ? undefined : { opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-60px' }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className="relative overflow-hidden rounded-2xl px-5 py-6 sm:px-8 sm:py-9 mt-10 print:hidden bg-gray-900"
          >
            <div className="relative">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/10 text-[13px] font-black text-violet-300 mb-3">
                <Sparkles size={12} />
                클래스로그 AI
              </span>
              <h3 className="text-xl sm:text-2xl font-black text-white leading-snug mb-2 tracking-tight">
                이런 학급 공유 페이지, 우리 학교도<br className="hidden sm:block" /> 만들어볼까요?
              </h3>
              <p className="text-[15px] text-gray-400 font-semibold mb-5">
                학급 활동 기록부터 세특 작성까지, 클래스로그 AI가 도와드립니다
              </p>
              <div className="flex flex-wrap gap-x-3 gap-y-1.5 mb-5">
                {['학교 그룹 관리', '교사 계정 연동', '학급 공유 URL 발급'].map((item) => (
                  <span key={item} className="flex items-center gap-1.5 text-[13px] font-bold text-gray-300">
                    <CheckCircle2 size={13} className="text-violet-400" />
                    {item}
                  </span>
                ))}
              </div>
              <a
                href="/school-intro"
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-violet-500 hover:bg-violet-400 rounded-xl text-[15px] font-black text-white transition-all active:scale-95"
              >
                무료로 시작하기
                <ArrowRight size={16} />
              </a>
            </div>
          </motion.div>

          {/* 푸터 */}
          <div className="text-center pt-4 pb-8 print:pt-8">
            <p className="text-[13px] text-gray-300 font-semibold">
              클래스로그 AI — 선생님 공유 보기 · {new Date().getFullYear()}
            </p>
          </div>
        </main>
      )}

      {/* 학생 상세 모달 */}
      <AnimatePresence>
        {modalStudentId && (() => {
          const entry = filteredData.find((d) => d.student.id === modalStudentId);
          if (!entry) return null;
          const { student, obs, results } = entry;
          const subTab = studentSubTab[student.id] ?? (obs.length > 0 ? 'obs' : 'results');

          const obsTotalPages = Math.max(1, Math.ceil(obs.length / OBS_PAGE_SIZE));
          const obsSafePage = Math.min(obsPageByStudent[student.id] ?? 1, obsTotalPages);
          const pagedObs = obs.slice((obsSafePage - 1) * OBS_PAGE_SIZE, obsSafePage * OBS_PAGE_SIZE);

          const stBundles = bundleRows(results);
          const stMarks = bundleMarks(stBundles);
          const sortedResults = [...stBundles].sort((x, y) => (stMarks.get(y.id) === 'final' ? 1 : 0) - (stMarks.get(x.id) === 'final' ? 1 : 0));
          const stFinal = sortedResults.find((x) => stMarks.get(x.id) === 'final');
          const resultsTotalPages = Math.max(1, Math.ceil(sortedResults.length / RESULTS_PAGE_SIZE));
          const resultsSafePage = Math.min(resultsPageByStudent[student.id] ?? 1, resultsTotalPages);
          const pagedResults = sortedResults.slice((resultsSafePage - 1) * RESULTS_PAGE_SIZE, resultsSafePage * RESULTS_PAGE_SIZE);

          return (
            <FullScreenView
              key="student-fullscreen"
              onClose={() => setModalStudentId(null)}
              title={student.full_name}
              subtitle={`활동 기록 ${obs.length}건 · 결과물 ${stBundles.length}건`}
              icon={<div className="w-9 h-9 rounded-full overflow-hidden bg-gray-100"><img src={getAvatarUrl(student)} alt={student.full_name} className="w-full h-full object-cover" /></div>}
            >
              <div className="flex flex-col">
                <div className="flex gap-1 px-5 pt-3 shrink-0">
                  <button
                    onClick={() => setStudentSubTab((prev) => ({ ...prev, [student.id]: 'obs' }))}
                    disabled={obs.length === 0}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-black transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                      subTab === 'obs' ? 'bg-violet-100 text-violet-700 border border-violet-200' : 'bg-white text-gray-400 border border-gray-200 hover:text-gray-600'
                    }`}
                  >
                    📝 활동 기록 {obs.length}건
                  </button>
                  <button
                    onClick={() => setStudentSubTab((prev) => ({ ...prev, [student.id]: 'results' }))}
                    disabled={results.length === 0}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-black transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                      subTab === 'results' ? 'bg-emerald-100 text-emerald-700 border border-emerald-200' : 'bg-white text-gray-400 border border-gray-200 hover:text-gray-600'
                    }`}
                  >
                    📁 결과물 {stBundles.length}건
                  </button>
                </div>

                <div className="px-5 py-4 space-y-3 overflow-y-auto">
                  {subTab === 'obs' && pagedObs.map((o) => (
                    <div key={o.id} className="bg-white rounded-xl border border-violet-100 p-4">
                      <div className="flex items-center gap-2 mb-2 flex-wrap">
                        <span className="text-[13px] font-black text-violet-600 bg-violet-50 px-2 py-0.5 rounded-full border border-violet-100">📝 활동 기록</span>
                        {o.week_number && <span className="text-[13px] font-bold text-gray-400">{o.week_number}{unit}</span>}
                        <span className="text-[13px] font-bold text-gray-400 ml-auto">{new Date(o.created_at).toLocaleDateString('ko-KR')}</span>
                      </div>
                      {o.activity_name && <p className="text-[13px] font-semibold text-gray-500 mb-1.5">{o.activity_name}</p>}
                      <p className="text-base text-gray-700 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{o.content}</p>
                    </div>
                  ))}
                  {subTab === 'obs' && (
                    <Pagination
                      page={obsSafePage}
                      totalPages={obsTotalPages}
                      onChange={(p) => setObsPageByStudent((prev) => ({ ...prev, [student.id]: p }))}
                    />
                  )}

                  {subTab === 'results' && stFinal && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-base text-amber-900 [overflow-wrap:anywhere]">
                      ⭐ <b>최종 제출</b>은 가장 마지막에 올린 <b>{fmtTime(stFinal.created_at)}</b> 제출입니다. 맨 앞(왼쪽 위) 카드이고, 나머지는 「이전 제출」이에요.
                    </div>
                  )}
                  {subTab === 'results' && (
                  <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 items-start">
                  {pagedResults.map((bd) => (
                    <BundleCard
 unit={unit}
                      key={bd.id}
                      bundle={bd}
                      mark={stMarks.get(bd.id)}
                      onZoom={(urls, names) => setLightbox({ urls, names, index: 0 })}
                      extraBadges={stMarks.get(bd.id) === 'older' && stFinal ? (
                        <button type="button" onClick={() => setResultsPageByStudent((prev) => ({ ...prev, [student.id]: 1 }))}
                          className="text-[13px] font-black px-2.5 py-0.5 rounded-full bg-amber-400 hover:bg-amber-500 text-white">⭐ 최종본 보러 가기</button>
                      ) : null}
                    />
                  ))}
                  </div>
                  )}
                  {subTab === 'results' && (
                    <Pagination
                      page={resultsSafePage}
                      totalPages={resultsTotalPages}
                      onChange={(p) => setResultsPageByStudent((prev) => ({ ...prev, [student.id]: p }))}
                    />
                  )}
                </div>
              </div>
            </FullScreenView>
          );
        })()}
      </AnimatePresence>

      {/* 조 상세 모달 */}
      <AnimatePresence>
        {modalGroupId && (() => {
          const entry = groupsWithMembers.find((g) => g.group.id === modalGroupId);
          if (!entry) return null;
          const { group, students } = entry;
          const results = groupResultsMap[group.id] || [];
          const gBundles = bundleRows(results);
          const finalMarks = bundleMarks(gBundles);

          return (
            <FullScreenView
              key="group-fullscreen"
              onClose={() => setModalGroupId(null)}
              title={group.name}
              subtitle={`조원 ${students.length}명 · 결과물 ${gBundles.length}건`}
              icon={<div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ backgroundColor: group.color + '18' }}><Users size={16} style={{ color: group.color }} /></div>}
            >
                <div className="px-5 py-4 space-y-4 overflow-y-auto">
                  {/* 조원 명단 */}
                  <div>
                    <p className="text-[13px] font-black uppercase tracking-widest text-gray-400 mb-2">👥 조원 {students.length}명</p>
                    <div className="flex flex-wrap gap-2">
                      {students.length === 0 && <span className="text-[13px] font-semibold text-gray-400">등록된 조원이 없습니다</span>}
                      {students.map((s) => (
                        <div key={s.id} className="flex items-center gap-1.5 bg-gray-50 border border-gray-100 rounded-full pl-1 pr-3 py-1">
                          <div className="w-5 h-5 rounded-full overflow-hidden shrink-0 bg-gray-100">
                            <img src={getAvatarUrl(s)} alt={s.full_name} className="w-full h-full object-cover" />
                          </div>
                          <span className="text-[13px] font-bold text-gray-700">{s.full_name}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 조별 결과물 */}
                  <div>
                    <p className="text-[13px] font-black uppercase tracking-widest text-gray-400 mb-2">📁 조별 결과물 {gBundles.length}건</p>
                    {gBundles.length === 0 && <p className="text-[13px] font-semibold text-gray-400">조별로 제출된 결과물이 없습니다</p>}
                    {(() => { const gf = gBundles.find((x) => finalMarks.get(x.id) === 'final'); return gf ? (
                      <div className="mb-3 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-base text-amber-900 [overflow-wrap:anywhere]">
                        ⭐ <b>최종 제출</b>은 가장 마지막에 올린 <b>{fmtTime(gf.created_at)}</b> 제출입니다. 맨 앞(왼쪽 위) 카드이고, 나머지는 「이전 제출」이에요.
                      </div>
                    ) : null; })()}
                    <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 items-start">
                      {[...gBundles].sort((x, y) => (finalMarks.get(y.id) === 'final' ? 1 : 0) - (finalMarks.get(x.id) === 'final' ? 1 : 0)).map((bd) => (
                        <BundleCard
 unit={unit}
                          key={bd.id}
                          bundle={bd}
                          mark={finalMarks.get(bd.id)}
                          onZoom={(urls, names) => setLightbox({ urls, names, index: 0 })}
                        />
                      ))}
                    </div>
                  </div>
                </div>
            </FullScreenView>
          );
        })()}
      </AnimatePresence>

      {/* 이미지 라이트박스 */}
      {lightbox && createPortal(
        <div className="fixed inset-0 z-[300] bg-black/90 flex items-center justify-center" onClick={() => setLightbox(null)}>
          <button className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors" onClick={() => setLightbox(null)}>
            <X size={20} />
          </button>
          <button
            className="absolute top-4 right-16 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
            onClick={(e) => { e.stopPropagation(); blobDownload(lightbox.urls[lightbox.index], lightbox.names[lightbox.index]); }}
            title="다운로드"
          >
            <Download size={18} />
          </button>
          {lightbox.urls.length > 1 && (
            <button className="absolute left-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
              onClick={(e) => { e.stopPropagation(); setLightbox(prev => prev ? { ...prev, index: (prev.index - 1 + prev.urls.length) % prev.urls.length } : null); }}
            >
              <ChevronLeft size={22} />
            </button>
          )}
          <img {...displayImage(lightbox.urls[lightbox.index], 1600)} alt="확대 보기" className="max-w-[90vw] max-h-[85vh] object-contain rounded-xl shadow-2xl" onClick={(e) => e.stopPropagation()} />
          {lightbox.urls.length > 1 && (
            <button className="absolute right-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
              onClick={(e) => { e.stopPropagation(); setLightbox(prev => prev ? { ...prev, index: (prev.index + 1) % prev.urls.length } : null); }}
            >
              <ChevronRight size={22} />
            </button>
          )}
          {lightbox.urls.length > 1 && (
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 bg-black/50 text-white text-[13px] font-bold px-3 py-1.5 rounded-full">
              {lightbox.index + 1} / {lightbox.urls.length}
            </div>
          )}
        </div>,
        document.body
      )}

    </div>

    {/* ── 인쇄 전용 보고서 (화면 hidden, 인쇄 시만 표시) ── */}
    <div className="hidden print:block text-black bg-white font-sans">
      <style>{`
        @media print {
          @page { margin: 18mm 15mm; size: A4 portrait; }
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>

      {/* 보고서 헤더 */}
      <div className="flex items-start justify-between pb-4 mb-5 border-b-2 border-gray-300">
        <div>
          <p className="text-[13px] font-black uppercase tracking-widest text-gray-400 mb-1">클래스로그 AI · 수업 결과 보고서</p>
          <h1 className="text-xl font-black text-gray-900">
            {classInfo?.name}{classInfo?.subject ? ` · ${classInfo.subject}` : ''}
          </h1>
          <p className="text-[13px] text-gray-500 mt-0.5">{filterLabel !== '전체' ? `${filterLabel} 기준` : '전체 '+unit+''}</p>
        </div>
        <div className="text-right">
          <p className="text-[13px] text-gray-400">출력일</p>
          <p className="text-[13px] font-black text-gray-700">{printToday}</p>
        </div>
      </div>

      {/* 요약 통계 */}
      <div className="flex gap-6 mb-6 p-4 bg-gray-50 rounded-xl border border-gray-200">
        {[
          { label: '전체 학생', value: studentData.length, unit: '명', color: 'text-gray-900' },
          { label: '참여 학생', value: activeCount, unit: '명', color: 'text-indigo-600' },
          { label: '활동 기록', value: totalObs, unit: '건', color: 'text-violet-600' },
          { label: '제출', value: totalSubmissions, unit: '건', color: 'text-emerald-600' },
          { label: '갤러리', value: printImages.length, unit: '장', color: 'text-amber-600' },
        ].map(({ label, value, unit, color }) => (
          <div key={label} className="text-center">
            <p className={`text-2xl font-black ${color}`}>{value}</p>
            <p className="text-[13px] text-gray-500 font-bold">{label}<span className="ml-0.5">{unit}</span></p>
          </div>
        ))}
      </div>

      {/* 학생 결과물 */}
      <div className="flex items-center gap-2 mb-3">
        <span className="w-1 h-4 bg-indigo-500 rounded-full" />
        <h2 className="text-[13px] font-black text-gray-800 uppercase tracking-widest">학생 결과물</h2>
      </div>
      <div className="space-y-3 mb-8">
        {filteredData.map(({ student, obs, results }) => {
          const hasActivity = obs.length > 0 || results.length > 0;
          return (
            <div key={student.id} className="break-inside-avoid border border-gray-200 rounded-xl overflow-hidden">
              <div className={`flex items-center gap-3 px-4 py-2.5 ${hasActivity ? 'bg-indigo-50' : 'bg-gray-50'}`}>
                <span className="w-7 h-7 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-[13px] font-black text-gray-600 shrink-0">
                  {student.student_number ?? '—'}
                </span>
                <span className="font-black text-gray-900 text-base">{student.full_name}</span>
                <div className="ml-auto flex items-center gap-3 text-[13px] font-bold">
                  {obs.length > 0 && <span className="text-violet-600">활동 기록 {obs.length}건</span>}
                  {results.length > 0 && <span className="text-emerald-600">결과물 {results.length}건</span>}
                  {!hasActivity && <span className="text-gray-400">미제출</span>}
                </div>
              </div>
              {hasActivity && (
                <div className="px-4 py-3 space-y-2.5">
                  {obs.map((o) => (
                    <div key={o.id} className="pl-3 border-l-2 border-violet-300">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className="text-[13px] font-black text-violet-600 bg-violet-50 px-1.5 py-0.5 rounded-full">📝 활동 기록</span>
                        {o.week_number && <span className="text-[13px] text-gray-400 font-bold">{o.week_number}{unit}</span>}
                        {o.activity_name && <span className="text-[13px] text-gray-500 font-semibold">{o.activity_name}</span>}
                        <span className="text-[13px] text-gray-400 ml-auto">{new Date(o.created_at).toLocaleDateString('ko-KR')}</span>
                      </div>
                      <p className="text-[13px] text-gray-700 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{o.content}</p>
                    </div>
                  ))}
                  {results.map((r) => (
                    <div key={r.id} className="pl-3 border-l-2 border-emerald-300">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className="text-[13px] font-black text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-full">📁 결과물</span>
                        {r.week_number && <span className="text-[13px] text-gray-400 font-bold">{r.week_number}{unit}</span>}
                        {r.title && <span className="text-[13px] text-gray-600 font-black">{r.title}</span>}
                        <span className="text-[13px] text-gray-400 ml-auto">{new Date(r.created_at).toLocaleDateString('ko-KR')}</span>
                      </div>
                      {r.text_content && <p className="text-[13px] text-gray-700 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{r.text_content}</p>}
                      {r.image_urls && r.image_urls.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {r.image_urls.map((u, i) => (
                            <img key={i} src={u} alt={`결과물 ${i + 1}`} className="max-h-44 rounded-lg object-contain border border-gray-100" />
                          ))}
                        </div>
                      )}
                      {r.link_url && <p className="text-[13px] text-indigo-500 mt-1 font-medium break-all">{r.link_url}</p>}
                      {r.file_url && <p className="text-[13px] text-emerald-600 mt-1 font-medium">첨부 파일 포함</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 수업 갤러리 */}
      {printImages.length > 0 && (
        <div className="break-before-page">
          <div className="flex items-center gap-2 mb-3 pt-2">
            <span className="w-1 h-4 bg-emerald-500 rounded-full" />
            <h2 className="text-[13px] font-black text-gray-800 uppercase tracking-widest">수업 갤러리 ({printImages.length}장)</h2>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {printImages.map((item) => (
              <div key={item.id} className="break-inside-avoid">
                <div className="aspect-square rounded-lg overflow-hidden bg-gray-100 border border-gray-200">
                  <img {...displayImage(item.file_url, 640)} alt={item.caption || ''} className="w-full h-full object-cover" />
                </div>
                {(item.caption || item.week_number) && (
                  <p className="text-[13px] text-gray-500 mt-0.5 truncate text-center">
                    {item.week_number ? `${item.week_number}${unit}` : ''}{item.caption ? ` ${item.caption}` : ''}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 세특 현황 */}
      {Object.keys(evalMap).length > 0 && (() => {
        const printEvalRows = studentData.map((sd) => ({
          student: sd.student,
          ev: evalMap[sd.student.id] ?? null,
        }));
        const statusLabel = (s: string | null | undefined) => {
          if (s === 'done' || s === 'final') return '완료';
          if (s === 'draft') return '초안';
          return '미작성';
        };
        return (
          <div className="break-before-page">
            <div className="flex items-center gap-2 mb-3 pt-2">
              <span className="w-1 h-4 bg-amber-500 rounded-full" />
              <h2 className="text-[13px] font-black text-gray-800 uppercase tracking-widest">세특 현황</h2>
            </div>
            <div className="space-y-2">
              {printEvalRows.map(({ student, ev }) => {
                const content = ev?.setech_content || '';
                return (
                  <div key={student.id} className="break-inside-avoid border border-gray-200 rounded-xl overflow-hidden">
                    <div className="flex items-center gap-3 px-4 py-2.5 bg-amber-50">
                      <span className="w-7 h-7 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-[13px] font-black text-gray-600 shrink-0">
                        {student.student_number ?? '—'}
                      </span>
                      <span className="font-black text-gray-900 text-base">{student.full_name}</span>
                      <div className="ml-auto flex items-center gap-3 text-[13px] font-bold">
                        {ev?.achievement_level && <span className="text-blue-700">성취도 {ev.achievement_level}</span>}
                        <span className={ev?.status === 'done' || ev?.status === 'final' ? 'text-emerald-600' : 'text-gray-400'}>{statusLabel(ev?.status)}</span>
                        {content && <span className="text-gray-400">{content.length}자</span>}
                      </div>
                    </div>
                    {content && (
                      <div className="px-4 py-3">
                        <p className="text-[13px] text-gray-700 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{content}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* 보고서 푸터 */}
      <div className="flex items-center justify-between mt-8 pt-3 border-t border-gray-200 text-[13px] text-gray-400">
        <span>클래스로그 AI — 수업 기록부터 세특까지</span>
        <span>{new Date().toLocaleString('ko-KR')}</span>
      </div>

    </div>
    </>
  );
};

// 갤러리 영상 카드 (16:9 / 9:16 원본 비율을 유지한 채 작은 크기로 표시)
function ShareGalleryVideo({ item }: { item: GalleryItem }) {
  const info = parseVideoUrl(item.file_url);
  const [directRatio, setDirectRatio] = useState<number | null>(null);
  const aspectStyle = !info || info.platform === 'direct'
    ? { aspectRatio: directRatio ?? 16 / 9 }
    : { aspectRatio: isVerticalVideoUrl(item.file_url) ? 9 / 16 : 16 / 9 };

  return (
    <div className="col-span-2 rounded-2xl overflow-hidden bg-gray-100 shadow-sm">
      {info && info.platform !== 'direct' ? (
        <iframe
          src={info.embedUrl}
          style={aspectStyle}
          className="w-full"
          loading="lazy"
          allow="autoplay; fullscreen; picture-in-picture"
        />
      ) : (
        // aspect-ratio를 video 태그에 직접 주면 네이티브 컨트롤 바 높이 계산이 어긋나 하단이 잘리는
        // 브라우저 버그가 있어, 비율은 래퍼 div에 주고 video는 절대 위치로 100% 채움
        <div className="relative w-full bg-black" style={aspectStyle}>
          <video
            src={item.file_url}
            controls
            preload="metadata"
            className="absolute inset-0 w-full h-full"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth && v.videoHeight) setDirectRatio(v.videoWidth / v.videoHeight);
            }}
          />
        </div>
      )}
      {item.caption && <p className="text-[13px] font-semibold text-gray-600 px-3 py-2 truncate">{item.caption}</p>}
    </div>
  );
}

export default ShareClassView;
