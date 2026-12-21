import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useParams } from 'react-router-dom';
import JSZip from 'jszip';
import { animate, AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { supabase } from '../lib/supabase';
import { toUnitLabel } from '../lib/unitLabel';
import { GALLERY_PAGE_SIZE, parseVideoUrl } from '../lib/gallery';
import { getResultImagePublicUrls } from '../components/common/ImageCarousel';
import { buildXlsxBlob } from '../lib/xlsxBuilder';
import { buildClassSheets, saveBlob, exportTodayStr } from '../lib/classExport';
import { BANNER_THEMES } from '../components/classroom/SchoolProjectModal';
import {
  School, Users, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, ExternalLink,
  FileText, Loader2, AlertCircle, Lock, Calendar,
  Images, Download, ZoomIn, X, BookOpen,
  AlignLeft, Link2, ImageIcon, File as FileIcon,
  Sparkles, ArrowRight, ArrowLeft, CheckCircle2, FolderOpen, RefreshCw, BarChart2, Home, Presentation,
} from 'lucide-react';
import FullScreenView from '../components/common/FullScreenView';
import PercentLoader from '../components/common/PercentLoader';
import { computeFinalMarks } from '../lib/finalSubmission';
import LinkSaveTip from '../components/common/LinkSaveTip';
import QuickOpenLink, { pickQuickOpen, listQuickOpenAll } from '../components/common/QuickOpenLink';
import ShowcaseBoards from '../components/share/ShowcaseBoards';
import ShowcaseGallery, { type ShowcaseEntry } from '../components/share/ShowcaseGallery';
import { BoardSearchBox } from '../components/board/BoardLiveBits';
import { RECENT_MS, useNow, agoLabel } from '../lib/boardLive';
import ResultFileActions from '../components/common/ResultFileActions';
import { ShortTextChart } from './tools/SurveyTool';
import type { SurveyQuestion, SurveyAnswer } from './tools/SurveyTool';
import {
  AttendanceDonutChart, MultipleChoiceBarChart, YesNoPieChart, StarRatingBarChart, OpinionScaleBarChart, RankingBarChart,
} from '../components/share/ShareCharts';
import { appToast } from '../lib/appDialog';

// "[오늘 배운 것] … [한 줄 느낌] …" 형태의 글을 이름표별로 나눈다. 이름표가 없으면 빈 배열.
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

type JourneyWeek = { week: number; topic: string | null; participantCount: number; obsCount: number; resultCount: number; images: string[]; samples: string[] };

// 주차별 학습 여정 집계 (화면과 PDF 인쇄 영역이 같이 씀)
function buildWeeklyJourney(weeklyPlan: any[], students: StudentWithData[], gallery: GalleryItem[]): JourneyWeek[] {
  type WeekEntry = { week: number; topic: string | null; participants: Set<string>; obsCount: number; resultCount: number; images: string[]; samples: string[] };
  const weekMap: Record<number, WeekEntry> = {};
  const ensureWeek = (w: number) => {
    if (!weekMap[w]) weekMap[w] = { week: w, topic: null, participants: new Set(), obsCount: 0, resultCount: 0, images: [], samples: [] };
    return weekMap[w];
  };
  // 대표 문장: 학생 한 명당 1개, 너무 짧은 말은 빼고 주차마다 최대 3개
  const studentNames = students.map(st => (st.full_name || '').replace(/\s+/g, '')).filter(n => n.length >= 2);
  const sampleOwners: Record<number, Set<string>> = {};
  const addSample = (wk: WeekEntry, studentId: string, text?: string | null) => {
    const t = (text || '').replace(/\s+/g, ' ').trim();
    const owners = (sampleOwners[wk.week] ||= new Set());
    if (t.length < 6 || wk.samples.length >= 3 || owners.has(studentId) || wk.samples.includes(t)) return;
    if (studentNames.some(n => t.includes(n))) return; // 학생 이름이 적힌 글은 대표 문장에서 제외
    owners.add(studentId);
    wk.samples.push(t.length > 120 ? `${t.slice(0, 120)}…` : t);
  };
  weeklyPlan.forEach((p: any) => {
    const w = Number(p.week);
    if (!w || p.kind === 'notice') return;
    ensureWeek(w).topic = p.topic || null;
  });
  students.forEach(student => {
    student.observations.forEach(o => {
      if (!o.week_number) return;
      const wk = ensureWeek(o.week_number);
      wk.participants.add(student.id);
      wk.obsCount += 1;
      addSample(wk, student.id, o.content);
    });
    student.resultGroups.forEach(group => {
      if (!group.week_number) return;
      const wk = ensureWeek(group.week_number);
      wk.participants.add(student.id);
      wk.resultCount += 1;
      const imgItem = group.items.find(r => r.image_urls && r.image_urls.length > 0);
      (imgItem?.image_urls || []).forEach(u => { if (wk.images.length < 8 && !wk.images.includes(u)) wk.images.push(u); });
      const textItem = group.items.find(r => r.text_content);
      addSample(wk, student.id, textItem?.text_content);
    });
  });
  gallery.forEach(g => {
    if (!g.week_number || g.file_type !== 'image') return;
    const wk = ensureWeek(g.week_number);
    if (wk.images.length < 8 && !wk.images.includes(g.file_url)) wk.images.push(g.file_url);
  });
  return Object.values(weekMap)
    .map(({ participants, ...wk }) => ({ ...wk, participantCount: participants.size }))
    .sort((a, b) => a.week - b.week);
}

async function blobDownload(url: string, filename: string) {
  const res = await fetch(url);
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function getAvatarUrl(student: { avatar_url?: string | null; full_name: string }) {
  return student.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(student.full_name)}&background=random`;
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

/** 카드용 소스·⭐ 표시 (조별 제출은 묶음 기준 ⭐ 최종) */
function markedSourcesFor(student: { resultGroups: ResultGroup[] }) {
  const gm = computeFinalMarks(student.resultGroups.filter(g => g.isGroupSubmission).map(g => ({
    id: g.items[0].id, week: g.week_number, title: g.title, created_at: g.created_at,
  })));
  const marks = new Map<string, 'final' | 'older'>();
  const sources = student.resultGroups.flatMap(g => g.items.map(it => {
    const m = gm.get(g.items[0].id);
    if (m) marks.set(it.id, m);
    return { id: it.id, created_at: g.created_at, file_url: it.file_url, link_url: it.link_url, display_name: it.display_name, storage_path: it.storage_path, image_urls: it.image_urls };
  }));
  return { sources, marks };
}

/** 학급 발표회: 조(또는 개인)마다 ⭐ 최종 제출 1건. 주차 필터·검색과 무관하게 전체 기준 */
function buildShowcase(students: StudentWithData[], classGroups: ClassGroupInfo[]) {
  const toEntry = (id: string, owner: string, members: string[] | undefined, rgs: ResultGroup[]): ShowcaseEntry | null => {
    if (rgs.length === 0) return null;
    const marks = computeFinalMarks(rgs.map(g => ({ id: g.items[0].id, week: g.week_number, title: g.title || '', created_at: g.created_at })));
    const sorted = [...rgs].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    // 선생님이 고른 대표작이 있으면 그것, 없으면 가장 마지막 제출
    const pickedG = sorted.find(x => x.items.some(i => i.showcase_pick));
    const g = pickedG || sorted.find(x => marks.get(x.items[0].id) === 'final') || sorted[0];
    // 지정한 항목(글·링크·파일 하나씩)이 있으면 그것들만 모아서 한 작품으로 보여 준다
    const its = pickedG ? sorted.flatMap(x => x.items).filter(i => i.showcase_pick) : g.items;
    // 목록에는 같은 차시의 제출을 전부 보여 주고, 고른 항목은 ⭐로 맨 앞에 둔다
    const listIts = pickedG ? sorted.filter(x => x.week_number === g.week_number).flatMap(x => x.items) : its;
    return {
      id, owner, members,
      title: g.title || its.find(x => x.display_name)?.display_name || `${owner}의 작품`,
      text: its.find(x => x.text_content && x.result_type !== 'link' && x.result_type !== 'file')?.text_content || null,
      imageUrl: its.map(x => x.image_urls?.[0] || x.image_url).find(Boolean) || null,
      week: g.week_number,
      submittedAt: g.created_at,
      submissionCount: rgs.length,
      picked: !!pickedG,
      target: pickQuickOpen(its.map(it => ({ id: it.id, created_at: g.created_at, file_url: it.file_url, link_url: it.link_url, display_name: it.display_name, storage_path: it.storage_path }))),
      items: listQuickOpenAll(listIts.map(it => ({ id: it.id, created_at: g.created_at, file_url: it.file_url, link_url: it.link_url, display_name: it.display_name, storage_path: it.storage_path, showcase_pick: !!pickedG && !!it.showcase_pick }))),
    };
  };
  const groupRgs = new Map<string, Map<string, ResultGroup>>();
  const indRgs = new Map<string, ResultGroup[]>();
  students.forEach(s => s.resultGroups.forEach(rg => {
    const gid = rg.isGroupSubmission ? (rg.group_id || classGroups.find(g => g.memberIds.includes(s.id))?.id || null) : null;
    if (gid && classGroups.some(g => g.id === gid)) {
      const m = groupRgs.get(gid) || new Map<string, ResultGroup>();
      const key = `${rg.created_at}|${rg.types.join(',')}`;
      if (!m.has(key)) m.set(key, rg);
      groupRgs.set(gid, m);
    } else {
      indRgs.set(s.id, [...(indRgs.get(s.id) || []), rg]);
    }
  }));
  const groupEntries: ShowcaseEntry[] = [];
  const groupPending: string[] = [];
  classGroups.forEach((g, gi) => {
    const names = g.memberIds.map(id => students.find(s => s.id === id)).filter(Boolean)
      .sort((a, b) => (a!.student_number ?? 0) - (b!.student_number ?? 0)).map(s => s!.full_name);
    const e = toEntry(`g-${g.id}`, g.name, names, [...(groupRgs.get(g.id)?.values() || [])]);
    if (e) e.groupOrder = gi + 1;
    if (e) groupEntries.push(e); else groupPending.push(g.name);
  });
  const indEntries: ShowcaseEntry[] = [];
  const indPending: string[] = [];
  [...students].sort((a, b) => (a.student_number ?? 0) - (b.student_number ?? 0)).forEach(s => {
    const e = toEntry(`s-${s.id}`, s.full_name, undefined, indRgs.get(s.id) || []);
    if (e) indEntries.push(e); else indPending.push(s.full_name);
  });
  return { groupEntries, groupPending, indEntries, indPending };
}

/** 카드에서 바로 열 결과 하나 고르기 (조별 제출이면 ⭐ 최종 우선) */
function quickOpenFor(student: { resultGroups: ResultGroup[] }) {
  const { sources, marks } = markedSourcesFor(student);
  return pickQuickOpen(sources, marks);
}

interface ResultRow {
  id: string;
  student_id: string;
  submission_group: string | null;
  is_group_submission: boolean;
  week_number: number | null;
  title: string | null;
  text_content: string | null;
  result_type: string;
  link_url: string | null;
  image_url: string | null;
  image_urls?: string[];
  file_url: string | null;
  file_name?: string | null;
  display_name?: string | null;
  storage_path?: string | null;
  group_id?: string | null;
  /** 선생님이 발표회 대표작으로 고른 제출 */
  showcase_pick?: boolean;
  created_at: string;
}

interface ResultGroup {
  groupId: string;
  items: ResultRow[];
  title: string | null;
  week_number: number | null;
  isGroupSubmission: boolean;
  types: string[];
  created_at: string;
  group_id: string | null;
}

interface StudentWithData {
  id: string;
  full_name: string;
  student_number: number | null;
  avatar_url: string | null;
  observations: { id: string; activity_name: string; content: string; created_at: string; week_number: number | null }[];
  resultGroups: ResultGroup[];
  /** 조 묶음 카드일 때만: 조원 이름 */
  memberNames?: string[];
}

interface ClassGroupInfo {
  id: string;
  name: string;
  memberIds: string[];
}

interface GalleryItem {
  id: string;
  file_url: string;
  file_type: string;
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

const TYPE_CONFIG: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
  text:  { icon: <AlignLeft size={12} />,   color: 'text-blue-600 bg-blue-50 border-blue-200',       label: '텍스트' },
  link:  { icon: <Link2 size={12} />,        color: 'text-indigo-600 bg-indigo-50 border-indigo-200', label: '링크' },
  image: { icon: <ImageIcon size={12} />,    color: 'text-emerald-600 bg-emerald-50 border-emerald-200', label: '이미지' },
  file:  { icon: <FileIcon size={12} />,     color: 'text-amber-600 bg-amber-50 border-amber-200',   label: '파일' },
};

const SchoolProjectShareView = () => {
  const { shareToken } = useParams<{ shareToken: string }>();
  const [project, setProject] = useState<any>(null);
  const [classList, setClassList] = useState<any[]>([]);
  // 모든 학급이 '차시'일 때만 차시로 표시 (섞이면 주차)
  const unit = classList.length > 0 && classList.every((c: any) => c.unit_label === '차시') ? '차시' : '주차';
  const [attendanceByClass, setAttendanceByClass] = useState<Record<string, { total: number; byStatus: Record<string, number> }>>({});
  const [surveyDataByForm, setSurveyDataByForm] = useState<Record<string, { targetClassId?: string | null; phase?: string | null; formTitle: string; questions: SurveyQuestion[]; answersByQuestion: Record<string, SurveyAnswer[]>; responseCount: number }>>({});
  // 학급이 공개할 설문: 교사가 지정한 설문 + 그 학급 대상으로 만든 설문(응답 3명 이상)
  const classSurveyIds = (cls: { id: string; shared_survey_form_id?: string | null }) =>
    Object.keys(surveyDataByForm).filter(fid => fid === cls.shared_survey_form_id || surveyDataByForm[fid].targetClassId === cls.id);
  const [projectStats, setProjectStats] = useState<{ studentCount: number; obsCount: number; resultCount: number; galleryCount: number; setechDoneCount: number } | null>(null);
  const [highlightGallery, setHighlightGallery] = useState<Array<{ id: string; file_url: string; caption: string | null; class_id: string }>>([]);
  const [spotlightQuotes, setSpotlightQuotes] = useState<{ content: string; studentName: string; className: string }[]>([]);
  const [spotlightIndex, setSpotlightIndex] = useState(0);
  const [spotlightPaused, setSpotlightPaused] = useState(false);
  const [classQuoteMap, setClassQuoteMap] = useState<Record<string, string>>({});
  const [openSchools, setOpenSchools] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeClassId, setActiveClassId] = useState<string | null>(null);
  const [classStudents, setClassStudents] = useState<Record<string, StudentWithData[]>>({});
  const [classGallery, setClassGallery] = useState<Record<string, GalleryItem[]>>({});
  const [classGroupsMap, setClassGroupsMap] = useState<Record<string, ClassGroupInfo[]>>({});
  const [classGalleryHasMore, setClassGalleryHasMore] = useState<Record<string, boolean>>({});
  const [galleryLoadingMore, setGalleryLoadingMore] = useState<string | null>(null);
  const galleryOffsetRef = useRef<Record<string, number>>({});
  const [classEvalMap, setClassEvalMap] = useState<Record<string, Record<string, EvalRow>>>({});
  const [loadingClass, setLoadingClass] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ urls: string[]; index: number } | null>(null);

  // 확대 보기: 키보드 ←/→ 로 사진 넘기기, Esc 로 닫기
  const lightboxOpen = lightbox !== null;
  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setLightbox(prev => prev && prev.urls.length > 1 ? { ...prev, index: Math.max(0, prev.index - 1) } : prev);
      else if (e.key === 'ArrowRight') setLightbox(prev => prev && prev.urls.length > 1 ? { ...prev, index: Math.min(prev.urls.length - 1, prev.index + 1) } : prev);
      else if (e.key === 'Escape') setLightbox(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);
  const [expandedStudents, setExpandedStudents] = useState<Set<string>>(new Set());
  // 결과물 상세 모달
  const [detailGroup, setDetailGroup] = useState<{ group: ResultGroup; studentName: string; mark?: 'final' | 'older'; finalGroup?: ResultGroup } | null>(null);
  // 학생 상세 모달 (활동 기록 + 결과물 목록)
  const [modalStudent, setModalStudent] = useState<StudentWithData | null>(null);
  // 학습 여정 / 결과 확인 / 갤러리 / 학급 기록 탭
  const [activeTab, setActiveTab] = useState<'overview' | 'journey' | 'results' | 'showcase' | 'gallery' | 'setech' | 'survey'>('overview');
  const [showcaseMode, setShowcaseMode] = useState<'group' | 'individual' | null>(null);
  type MainTab = 'overview' | 'weeks' | 'moments' | 'details';
  const [mainTab, setMainTab] = useState<MainTab>(() => {
    try {
      const m = window.location.hash.match(/^#tab-(overview|weeks|moments|details)$/);
      return (m?.[1] as MainTab) ?? 'overview';
    } catch { return 'overview'; }
  });
  const [weekFilter, setWeekFilter] = useState<number | 'all'>('all');
  const [resultSearch, setResultSearch] = useState('');
  const [zipping, setZipping] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [exportMenu, setExportMenu] = useState<{ classId: string } | null>(null);
  const [exportIncludeNames, setExportIncludeNames] = useState<boolean>(() => {
    try { return localStorage.getItem('share-export-include-names') !== '0'; } catch { return true; }
  });
  const reduceMotion = useReducedMotion();
  const nowTick = useNow();
  const [snapshotIdx, setSnapshotIdx] = useState(0);

  useEffect(() => { setSpotlightIndex(0); }, [spotlightQuotes.length]);
  useEffect(() => {
    if (reduceMotion || spotlightPaused || spotlightQuotes.length <= 1) return;
    const timer = setInterval(() => {
      setSpotlightIndex((i) => (i + 1) % spotlightQuotes.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [reduceMotion, spotlightPaused, spotlightQuotes.length]);

  useEffect(() => {
    if (!shareToken) return;
    fetchProjectMeta();
  }, [shareToken]);

  const fetchProjectMeta = async () => {
    setLoading(true);
    try {
      // 공유 링크(토큰)를 서버 창구에 내밀고, 개요 묶음을 한 번에 받는다
      const { data: ov, error: projErr } = await supabase.rpc('share_project_overview', { p_token: shareToken });
      const proj = (ov as any)?.project;

      if (projErr || !ov || !proj) {
        setError('공유 링크가 유효하지 않거나 존재하지 않습니다.');
        return;
      }
      setProject(proj);

      const subClasses: any[] = (ov as any).classes || [];
      if (subClasses.length === 0) { setClassList([]); return; }

      setClassList(subClasses.map((c: any) => ({
        id: c.id, name: c.name, subject: c.subject || '',
        unit_label: toUnitLabel(c.unit_label),
        teacher_name: c.teacher_name || null,
        weekly_plan: c.weekly_plan || [],
        show_learning_journey: c.show_learning_journey ?? true,
        show_attendance_summary: c.show_attendance_summary ?? true,
        shared_survey_form_id: c.shared_survey_form_id || null,
        studentCount: Number(c.student_count) || 0,
        resultCount: Number(c.result_count) || 0,
        obsCount: Number(c.obs_count) || 0,
        galleryCount: Number(c.gallery_count) || 0,
        lastActivity: c.last_activity || null,
        weekResults: (c.week_results || {}) as Record<string, number>,
        schoolId: c.school_id || 'none',
        schoolName: c.school_name || proj.school_name || proj.name,
      })));
      // 학교가 하나뿐이면 처음부터 펼쳐서 보여준다
      const schoolIds = new Set(subClasses.map((c: any) => c.school_id || 'none'));
      if (schoolIds.size === 1) setOpenSchools(schoolIds as Set<string>);

      // 학급별 출석 요약 (학급 전체 통계만, 학생별 상세는 노출하지 않음)
      const attendanceByClass: Record<string, { total: number; byStatus: Record<string, number> }> = {};
      Object.entries((ov as any).attendance_by_class || {}).forEach(([classId, v]: [string, any]) => {
        attendanceByClass[classId] = { total: v.total, byStatus: v.by_status || {} };
      });
      setAttendanceByClass(attendanceByClass);

      // 학급별 공개 설문 결과 (교사가 지정한 설문 1개씩, 응답자 식별 없이 집계만)
      const surveyDataByForm: Record<string, { targetClassId?: string | null; phase?: string | null; formTitle: string; questions: SurveyQuestion[]; answersByQuestion: Record<string, SurveyAnswer[]>; responseCount: number }> = {};
      ((ov as any).surveys || []).forEach((f: any) => {
        const answersByQuestion: Record<string, SurveyAnswer[]> = {};
        (f.answers || []).forEach((a: any) => {
          if (!answersByQuestion[a.question_id]) answersByQuestion[a.question_id] = [];
          answersByQuestion[a.question_id].push(a);
        });
        surveyDataByForm[f.form_id] = {
          targetClassId: f.target_class_id || null,
          phase: f.phase || null,
          formTitle: f.title || '설문',
          questions: (f.questions || []) as SurveyQuestion[],
          answersByQuestion,
          responseCount: f.response_count || 0,
        };
      });
      setSurveyDataByForm(surveyDataByForm);

      const stats = (ov as any).stats || {};
      setProjectStats({
        studentCount: stats.student_count || 0,
        obsCount: stats.obs_count || 0,
        resultCount: stats.result_count || 0,
        galleryCount: stats.gallery_count || 0,
        setechDoneCount: stats.setech_done_count || 0,
      });
      setHighlightGallery((ov as any).highlight_gallery || []);

      // 학급별 대표 한 줄: [한 줄 느낌] 우선, 없으면 가장 짧은 항목
      const cq: Record<string, string> = {};
      ((ov as any).spotlight_obs || []).forEach((o: any) => {
        if (!o.class_name || cq[o.class_name]) return;
        const secs = parseQuoteSections((o.content || '').trim());
        if (secs.length === 0) return;
        const pick = secs.find(x => x.label.includes('한 줄') || x.label.includes('느낌')) ?? secs.reduce((m, x) => (x.text.length < m.text.length ? x : m), secs[0]);
        cq[o.class_name] = pick.text;
      });
      setClassQuoteMap(cq);

      // 스포트라이트 인용구: 20~220자 관찰기록 중 학생별로 하나씩 골라 매번 랜덤 3개 선택
      const quoteByStudent = new Map<string, { content: string; studentName: string; className: string }[]>();
      ((ov as any).spotlight_obs || []).forEach((o: any) => {
        const text = (o.content || '').trim();
        if (text.length < 20 || text.length > 600) return;
        const arr = quoteByStudent.get(o.student_id) ?? [];
        arr.push({ content: text, studentName: o.student_name, className: o.class_name || '' });
        quoteByStudent.set(o.student_id, arr);
      });
      const perStudentQuotes = Array.from(quoteByStudent.values()).map(arr => arr[Math.floor(Math.random() * arr.length)]);
      for (let i = perStudentQuotes.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [perStudentQuotes[i], perStudentQuotes[j]] = [perStudentQuotes[j], perStudentQuotes[i]];
      }
      setSpotlightQuotes(perStudentQuotes.slice(0, 3));
    } finally {
      setLoading(false);
    }
  };

  const fetchClassData = async (classId: string, keepActive = false) => {
    setLoadingClass(classId);
    try {
      const cls = classList.find(c => c.id === classId);
      const norm = (s: string) => s?.replace(/\s+/g, '').toLowerCase() || '';
      const topicWeekMap: Record<string, number> = {};
      ((cls?.weekly_plan as any[]) || []).forEach((p: any) => {
        if (p.topic && p.week) topicWeekMap[norm(p.topic)] = Number(p.week);
      });

      const { data: payload } = await supabase.rpc('share_project_class_data', {
        p_token: shareToken,
        p_class_id: classId,
        p_g_off: 0,
        p_g_lim: GALLERY_PAGE_SIZE,
      });
      const students: any[] = (payload as any)?.students || [];

      if (!payload || students.length === 0) {
        setClassStudents(prev => ({ ...prev, [classId]: [] }));
        setClassGallery(prev => ({ ...prev, [classId]: [] }));
        if (!keepActive) setActiveClassId(classId);
        return;
      }
      const obsRes = { data: (payload as any).observations || [] };
      const resultsRes = { data: (payload as any).results || [] };
      const galleryRes = { data: (payload as any).gallery || [] };
      const evalRes = { data: (payload as any).evaluations || [] };

      // 결과물 URL 처리
      const resultsWithUrls: ResultRow[] = (resultsRes.data || []).map((r: any) => {
        let image_url: string | null = null;
        let file_url: string | null = null;
        let image_urls: string[] = [];
        if (r.result_type === 'image') {
          image_urls = getResultImagePublicUrls(supabase.storage, r);
          image_url = image_urls[0] || null;
        } else if (r.result_type === 'file' && r.storage_path) {
          file_url = supabase.storage.from('student-attachments').getPublicUrl(r.storage_path).data?.publicUrl || null;
        }
        return { ...r, image_url, image_urls, file_url };
      });

      // submission_group 기준 그룹핑 함수
      const groupResults = (rows: ResultRow[]): ResultGroup[] => {
        const map: Record<string, ResultRow[]> = {};
        rows.forEach(r => {
          const key = r.submission_group || r.id;
          if (!map[key]) map[key] = [];
          map[key].push(r);
        });
        return Object.entries(map)
          .map(([groupId, items]) => ({
            groupId,
            items,
            title: items.find(r => r.title)?.title || null,
            week_number: items.find(r => r.week_number)?.week_number || null,
            isGroupSubmission: items.some(r => r.is_group_submission),
            types: [...new Set(items.map(r => r.result_type))],
            created_at: items[0].created_at,
            group_id: items.find(r => r.group_id)?.group_id || null,
          }))
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      };

      const obsMap: Record<string, any[]> = {};
      (obsRes.data || []).forEach((o: any) => {
        if (!obsMap[o.student_id]) obsMap[o.student_id] = [];
        obsMap[o.student_id].push({ ...o, week_number: topicWeekMap[norm(o.activity_name)] ?? null });
      });
      const resultsMap: Record<string, ResultRow[]> = {};
      resultsWithUrls.forEach(r => {
        if (!resultsMap[r.student_id]) resultsMap[r.student_id] = [];
        resultsMap[r.student_id].push(r);
      });

      const memberIdsByGroup: Record<string, string[]> = {};
      ((payload as any).group_members || []).forEach((m: any) => {
        (memberIdsByGroup[m.group_id] ||= []).push(m.student_id);
      });
      setClassGroupsMap(prev => ({
        ...prev,
        [classId]: (((payload as any).groups || []) as any[])
          .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
          .map(g => ({ id: g.id, name: g.name, memberIds: memberIdsByGroup[g.id] || [] })),
      }));

      setClassStudents(prev => ({
        ...prev,
        [classId]: students.map(s => ({
          ...s,
          observations: obsMap[s.id] || [],
          resultGroups: groupResults(resultsMap[s.id] || []),
        })),
      }));
      const galleryPage = galleryRes.data || [];
      setClassGallery(prev => ({ ...prev, [classId]: galleryPage }));
      galleryOffsetRef.current[classId] = galleryPage.length;
      setClassGalleryHasMore(prev => ({ ...prev, [classId]: galleryPage.length === GALLERY_PAGE_SIZE }));

      const evalMap: Record<string, EvalRow> = {};
      (evalRes.data || []).forEach((e: any) => { evalMap[e.student_id] = e; });
      setClassEvalMap(prev => ({ ...prev, [classId]: evalMap }));

      if (!keepActive) setActiveClassId(classId);
    } finally {
      setLoadingClass(null);
    }
  };

  const handleLoadMoreGallery = async (classId: string) => {
    setGalleryLoadingMore(classId);
    try {
      const offset = galleryOffsetRef.current[classId] || 0;
      const { data } = await supabase.rpc('share_project_gallery_page', {
        p_token: shareToken,
        p_class_id: classId,
        p_off: offset,
        p_lim: GALLERY_PAGE_SIZE,
      });
      const page: any[] = Array.isArray(data) ? data : [];
      setClassGallery(prev => ({ ...prev, [classId]: [...(prev[classId] || []), ...page] }));
      galleryOffsetRef.current[classId] = offset + page.length;
      setClassGalleryHasMore(prev => ({ ...prev, [classId]: page.length === GALLERY_PAGE_SIZE }));
    } finally {
      setGalleryLoadingMore(null);
    }
  };

  // PDF 저장: 아직 안 펼친 학급 데이터까지 모두 불러온 뒤 인쇄
  const [preparingPdf, setPreparingPdf] = useState(false);
  const handlePrintPdf = async () => {
    setPreparingPdf(true);
    try {
      await Promise.all(classList.filter(c => !classStudents[c.id]).map(c => fetchClassData(c.id, true)));
      await new Promise(r => setTimeout(r, 400));
    } finally {
      setPreparingPdf(false);
    }
    window.print();
  };

  // 학급 결과는 전체 화면으로 열고, 폰·브라우저 뒤로가기도 목록으로 돌아가게 한다
  useEffect(() => {
    if (!activeClassId) return;
    window.history.pushState({ spClass: activeClassId }, '');
    const onPop = () => setActiveClassId(null);
    window.addEventListener('popstate', onPop);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('popstate', onPop); document.body.style.overflow = prev; };
  }, [activeClassId]);
  const closeClassView = () => { if (window.history.state?.spClass) window.history.back(); else setActiveClassId(null); };

  const handleToggleClass = (classId: string) => {
    if (activeClassId === classId) {
      setActiveClassId(null);
      return;
    }
    setActiveTab('overview');
    setSnapshotIdx(0);
    setWeekFilter('all');
    setExpandedStudents(new Set());
    if (classStudents[classId]) {
      setActiveClassId(classId);
    } else {
      fetchClassData(classId);
    }
  };

  const handleRefreshClass = (classId: string) => {
    setClassStudents(prev => {
      const next = { ...prev };
      delete next[classId];
      return next;
    });
    fetchClassData(classId);
  };

  const toggleStudent = (studentId: string) => {
    setExpandedStudents(prev => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId); else next.add(studentId);
      return next;
    });
  };

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-6">
      <PercentLoader label="프로젝트 불러오는 중" />
    </div>
  );

  if (error) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-6">
      <div className="text-center space-y-3 max-w-sm">
        <AlertCircle size={40} className="mx-auto text-red-400" />
        <p className="font-black text-gray-700">{error}</p>
        <p className="text-base text-gray-400">URL을 확인하거나 담당 선생님에게 문의하세요.</p>
      </div>
    </div>
  );

  const isClosed = project?.status === 'closed' || project?.status === 'archived';
  const goToClass = (cls: any) => {
    setMainTab('details');
    setOpenSchools(prev => new Set(prev).add(cls.schoolId));
    if (activeClassId !== cls.id) handleToggleClass(cls.id);
    [150, 700].forEach(ms => setTimeout(() => document.getElementById(`cls-${cls.id}`)?.scrollIntoView({ behavior: 'auto', block: 'start' }), ms));
  };
  const scrollToId = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  const openDetailsTab = () => {
    setMainTab('details');
    setTimeout(() => scrollToId('class-list'), 60);
  };
  const weekCount = Math.min(12, classList.reduce((m: number, c: any) => Math.max(m, (c.weekly_plan || []).filter((x: any) => x.kind !== 'notice').length, ...Object.keys(c.weekResults || {}).map(Number)), 0));
  const mainTabs: { id: MainTab; label: string }[] = [
    { id: 'overview', label: '학급 한눈에' },
    ...(weekCount > 0 ? [{ id: 'weeks' as MainTab, label: ''+unit+'별 현황' }] : []),
    ...(highlightGallery.length > 0 ? [{ id: 'moments' as MainTab, label: '수업 속 순간들' }] : []),
    { id: 'details', label: '학급별 상세' },
  ];
  const tab: MainTab = mainTabs.some(t => t.id === mainTab) ? mainTab : 'overview';
  const selectMainTab = (id: MainTab) => {
    const stuck = (document.getElementById('main-tabs')?.getBoundingClientRect().top ?? 1) <= 1;
    setMainTab(id);
    try { window.history.replaceState(null, '', `#tab-${id}`); } catch { /* 주소 갱신 실패는 무시 */ }
    if (stuck) setTimeout(() => document.getElementById('tab-top')?.scrollIntoView({ behavior: 'auto', block: 'start' }), 0);
  };
  const tabHide = (id: MainTab) => (tab === id ? '' : 'hidden print:block');

  const schoolGroups = (() => {
    const m = new Map<string, { id: string; name: string; classes: any[] }>();
    classList.forEach((c: any) => {
      if (!m.has(c.schoolId)) m.set(c.schoolId, { id: c.schoolId, name: c.schoolName, classes: [] });
      m.get(c.schoolId)!.classes.push(c);
    });
    return Array.from(m.values());
  })();
  const allSchoolsOpen = schoolGroups.length > 0 && schoolGroups.every(g => openSchools.has(g.id));
  const theme = BANNER_THEMES.find(t => t.key === (project?.banner_color || 'violet')) ?? BANNER_THEMES[0];

  return (
    <div className="min-h-screen bg-slate-100">
      <style>{`@media print{@page{size:A4;margin:12mm}body{background:#fff!important}body *{visibility:visible!important}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}.break-inside-avoid{break-inside:avoid}}`}</style>

      {/* ── 이미지 라이트박스 ── */}
      {lightbox && (
        <div className="fixed inset-0 z-[90] bg-black/90 flex items-center justify-center p-4" onClick={() => setLightbox(null)}>
          <button className="absolute top-4 right-4 text-white/70 hover:text-white" onClick={() => setLightbox(null)}><X size={28} /></button>
          <button className="absolute left-4 top-1/2 -translate-y-1/2 text-white/70 hover:text-white p-2"
            onClick={e => { e.stopPropagation(); setLightbox(lb => lb && lb.index > 0 ? { ...lb, index: lb.index - 1 } : lb); }}>
            <ChevronDown size={32} className="-rotate-90" />
          </button>
          <img src={lightbox.urls[lightbox.index]} alt="" className="max-w-full max-h-[85vh] rounded-xl object-contain" onClick={e => e.stopPropagation()} />
          <button className="absolute right-4 top-1/2 -translate-y-1/2 text-white/70 hover:text-white p-2"
            onClick={e => { e.stopPropagation(); setLightbox(lb => lb && lb.index < lb.urls.length - 1 ? { ...lb, index: lb.index + 1 } : lb); }}>
            <ChevronDown size={32} className="rotate-90" />
          </button>
          <p className="absolute bottom-4 text-white/50 text-base">{lightbox.index + 1} / {lightbox.urls.length}</p>
        </div>
      )}

      {/* ── 학생·조 결과 전체화면 ── */}
      {modalStudent && (
        <FullScreenView
          title={modalStudent.full_name}
          subtitle={modalStudent.memberNames && modalStudent.memberNames.length > 0 ? `조원: ${modalStudent.memberNames.join(', ')}` : undefined}
          icon={modalStudent.memberNames
            ? <span className="w-10 h-10 rounded-full bg-violet-100 flex items-center justify-center text-xl">👥</span>
            : <img src={getAvatarUrl(modalStudent)} alt={modalStudent.full_name} className="w-10 h-10 rounded-full object-cover bg-gray-100" />}
          onClose={() => setModalStudent(null)}
        >
          {(() => {
            const marks = computeFinalMarks(modalStudent.resultGroups.filter(g => g.isGroupSubmission).map(g => ({
              id: g.items[0].id, week: g.week_number, title: g.title, created_at: g.created_at,
            })));
            const fmtTime = (d: string) => new Date(d).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
            const finalGroup = modalStudent.resultGroups.find(g => marks.get(g.items[0].id) === 'final');
            const orderedGroups = [...modalStudent.resultGroups].sort((a, b) => (marks.get(b.items[0].id) === 'final' ? 1 : 0) - (marks.get(a.items[0].id) === 'final' ? 1 : 0));
            return (
            <div className="grid gap-3 grid-cols-1 md:grid-cols-2 items-start">
              {finalGroup && (
                <div className="md:col-span-2 min-w-0 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-base text-amber-900 [overflow-wrap:anywhere]">
                  ⭐ <b>최종 제출</b>은 가장 마지막에 올린 <b>{fmtTime(finalGroup.created_at)}</b> 제출입니다. 맨 앞(왼쪽 위) 카드이고, 나머지는 「이전 제출」이에요.
                </div>
              )}
              {modalStudent.observations.map(obs => (
                <div key={obs.id} className="bg-white rounded-xl border border-violet-100 p-4">
                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    <span className="text-[13px] font-black text-violet-600 bg-violet-50 px-2 py-0.5 rounded-full border border-violet-100">📝 활동 기록</span>
                    {obs.week_number && <span className="text-[13px] font-bold text-gray-400">{obs.week_number}{unit}</span>}
                    <span className="text-[13px] text-gray-400 ml-auto">{new Date(obs.created_at).toLocaleDateString('ko-KR')}</span>
                  </div>
                  {obs.activity_name && <p className="text-[13px] font-semibold text-gray-500 mb-1.5">{obs.activity_name}</p>}
                  <p className="text-base text-gray-700 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{obs.content}</p>
                </div>
              ))}

              {orderedGroups.map(group => {
                const imageItem = group.items.find(r => r.image_urls && r.image_urls.length > 0);
                const textItem  = group.items.find(r => r.result_type === 'text');
                const linkItem  = group.items.find(r => r.result_type === 'link');
                const fileItem  = group.items.find(r => r.result_type === 'file');

                const mark = marks.get(group.items[0].id);
                return (
                  <div key={group.groupId}
                    onClick={() => setDetailGroup({ group, studentName: modalStudent.full_name, mark, finalGroup: mark === 'older' ? finalGroup : undefined })}
                    className={`min-w-0 bg-white rounded-xl border p-4 cursor-pointer hover:shadow-md transition-all group ${mark === 'final' ? 'border-amber-300 ring-2 ring-amber-200' : mark === 'older' ? 'border-gray-200 opacity-70' : 'border-emerald-100 hover:border-emerald-300'}`}>
                    <div className="flex items-center gap-1.5 flex-wrap mb-3">
                      {mark === 'final' && <span className="text-[13px] font-black px-2 py-0.5 rounded-full bg-amber-400 text-white">⭐ 최종 제출</span>}
                      {mark === 'older' && <span className="text-[13px] font-black px-2 py-0.5 rounded-full bg-gray-200 text-gray-600">이전 제출</span>}
                      {group.isGroupSubmission && (
                        <span className="flex items-center gap-1 text-[13px] font-black px-2 py-0.5 rounded-full bg-violet-100 text-violet-600 border border-violet-200">👥 조별 제출</span>
                      )}
                      {group.types.map(type => {
                        const cfg = TYPE_CONFIG[type] || TYPE_CONFIG.file;
                        return (
                          <span key={type} className={`flex items-center gap-1 text-[13px] font-black px-2 py-0.5 rounded-full border ${cfg.color}`}>
                            {cfg.icon}{cfg.label}
                          </span>
                        );
                      })}
                      {group.week_number && (
                        <span className="text-[13px] font-black px-2 py-0.5 rounded-full bg-violet-50 text-violet-600 border border-violet-200 ml-auto">{group.week_number}{unit}</span>
                      )}
                    </div>
                    {group.title && <p className="font-black text-base text-gray-800 mb-2 group-hover:text-emerald-700 transition-colors">{group.title}</p>}
                    <div className="space-y-2">
                      {imageItem?.image_urls && imageItem.image_urls.length > 0 && (
                        <div className="relative">
                          <img src={imageItem.image_urls[0]} alt="" className="rounded-lg w-full max-h-36 object-cover" />
                          {imageItem.image_urls.length > 1 && (
                            <div className="absolute bottom-1 right-1 bg-black/60 text-white text-[13px] font-bold px-1.5 py-0.5 rounded-full">
                              1/{imageItem.image_urls.length}
                            </div>
                          )}
                        </div>
                      )}
                      {textItem?.text_content && <p className="text-sm text-gray-600 line-clamp-2 leading-relaxed">{textItem.text_content}</p>}
                      {linkItem?.link_url && <p className="text-sm text-indigo-500 truncate flex items-center gap-1"><Link2 size={10} />{linkItem.link_url}</p>}
                      {fileItem && <p className="text-sm text-amber-600 flex items-center gap-1"><FileIcon size={10} />첨부파일 있음</p>}
                    </div>
                    <div className="flex items-center justify-between mt-3">
                      <span className="text-[13px] text-gray-500">{fmtTime(group.created_at)}</span>
                      <span className="text-[13px] text-emerald-500 font-bold opacity-0 group-hover:opacity-100 transition-opacity">자세히 보기 →</span>
                    </div>
                  </div>
                );
              })}

              {!modalStudent.observations.length && !modalStudent.resultGroups.length && (
                <p className="text-sm font-bold text-gray-400 text-center py-8">기록이 없습니다</p>
              )}
            </div>
            );
          })()}
        </FullScreenView>
      )}

      {/* ── 결과물 상세 전체화면 ── */}
      {detailGroup && (
        <FullScreenView
          z={70}
          title={detailGroup.group.title || '결과물'}
          subtitle={`${detailGroup.studentName} · ${new Date(detailGroup.group.created_at).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' })}`}
          onClose={() => setDetailGroup(null)}
          onBackToList={() => { setDetailGroup(null); setModalStudent(null); }}
        >
          <div className="flex items-center gap-1.5 flex-wrap">
            {detailGroup.mark === 'final' && <span className="text-[13px] font-black px-2 py-0.5 rounded-full bg-amber-400 text-white">⭐ 최종 제출</span>}
            {detailGroup.mark === 'older' && <span className="text-[13px] font-black px-2 py-0.5 rounded-full bg-gray-200 text-gray-600">이전 제출</span>}
            {detailGroup.mark === 'older' && detailGroup.finalGroup && (
              <button type="button" onClick={() => setDetailGroup({ group: detailGroup.finalGroup!, studentName: detailGroup.studentName, mark: 'final' })}
                className="text-[13px] font-black px-3 py-1 rounded-full bg-amber-400 hover:bg-amber-500 text-white">⭐ 최종본 보러 가기</button>
            )}
            {detailGroup.group.isGroupSubmission && (
              <span className="flex items-center gap-1 text-[13px] font-black px-2 py-0.5 rounded-full bg-violet-100 text-violet-600 border border-violet-200">👥 조별 제출</span>
            )}
            {detailGroup.group.types.map(type => {
              const cfg = TYPE_CONFIG[type] || TYPE_CONFIG.file;
              return (
                <span key={type} className={`flex items-center gap-1 text-[13px] font-black px-2 py-0.5 rounded-full border ${cfg.color}`}>
                  {cfg.icon}{cfg.label}
                </span>
              );
            })}
            {detailGroup.group.week_number && (
              <span className="text-[13px] font-black px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 border border-violet-200">{detailGroup.group.week_number}{unit}</span>
            )}
          </div>
          <div className="max-w-2xl space-y-4">
              {(() => {
                const items = detailGroup.group.items;
                const textItem  = items.find(r => r.result_type === 'text');
                const linkItem  = items.find(r => r.result_type === 'link');
                const imageItem = items.find(r => r.result_type === 'image');
                const fileItem  = items.find(r => r.result_type === 'file');
                const allImgUrls = items.flatMap(r => r.image_urls || []);

                return (
                  <>
                    {/* 이미지 */}
                    {imageItem?.image_urls && imageItem.image_urls.length > 0 && (
                      <div className="relative group cursor-pointer rounded-2xl overflow-hidden"
                        onClick={() => setLightbox({ urls: allImgUrls, index: allImgUrls.indexOf(imageItem.image_urls![0]) })}>
                        <img src={imageItem.image_urls[0]} alt="결과 이미지" className="w-full max-h-[70vh] object-contain bg-gray-100 group-hover:opacity-90 transition-opacity" />
                        {imageItem.image_urls.length > 1 && (
                          <div className="absolute bottom-2 right-2 bg-black/60 text-white text-[13px] font-bold px-1.5 py-0.5 rounded-full">
                            1/{imageItem.image_urls.length}
                          </div>
                        )}
                        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/20">
                          <ZoomIn size={24} className="text-white" />
                        </div>
                      </div>
                    )}
                    {/* 텍스트 */}
                    {textItem?.text_content && (
                      <div className="bg-blue-50 rounded-2xl p-4 border border-blue-100">
                        <p className="text-[13px] font-black text-blue-500 mb-2 flex items-center gap-1"><AlignLeft size={12} />텍스트</p>
                        <p className="text-base text-gray-700 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{textItem.text_content}</p>
                      </div>
                    )}
                    {/* 링크 */}
                    {linkItem?.link_url && (
                      <div>
                        <a href={linkItem.link_url} target="_blank" rel="noopener noreferrer"
                          className="flex items-center justify-center gap-2 text-base font-black text-white bg-indigo-500 hover:bg-indigo-600 px-4 py-3 rounded-2xl transition-colors shadow-sm">
                          <ExternalLink size={16} /> 링크 열기
                        </a>
                        <LinkSaveTip />
                      </div>
                    )}
                    {/* 파일 */}
                    {fileItem?.file_url && (
                      <ResultFileActions url={fileItem.file_url} displayName={fileItem.display_name} storagePath={fileItem.storage_path} tone="amber" />
                    )}
                  </>
                );
              })()}
          </div>
        </FullScreenView>
      )}

      {/* 헤더 */}
      <div style={{ background: '#0e1a33' }} className="text-white">
        <motion.div
          className="max-w-5xl mx-auto px-5 sm:px-6 pt-10 sm:pt-14 pb-10"
          initial={reduceMotion ? undefined : { opacity: 0, y: 14 }}
          animate={reduceMotion ? undefined : { opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
        >
          <div className="flex items-start justify-between gap-3 mb-3">
            <p className="text-lg font-bold" style={{ color: '#ffb4a8' }}>
              {schoolGroups.length > 1 ? `학교 ${schoolGroups.length}곳 참여` : (schoolGroups[0]?.name || project?.school_name || '')}
            </p>
            <div className="flex items-center gap-2 shrink-0 print:hidden">
              <button onClick={handlePrintPdf} disabled={preparingPdf} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/25 hover:bg-white/10 transition-colors">
                <Download size={14} />
                <span className="text-base font-bold text-white/90">{preparingPdf ? '준비 중…' : 'PDF로 저장'}</span>
              </button>
              <a href="/" className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-white/20 hover:bg-white/10 transition-colors">
                <Sparkles size={11} />
                <span className="text-xs font-semibold text-white/70">Powered by 클래스로그 AI</span>
              </a>
            </div>
          </div>
          <h1 className="text-4xl sm:text-5xl font-black leading-[1.25] tracking-tight mb-3" style={{ color: '#fff' }}>{project?.name}</h1>
          <div className="flex items-center gap-4 text-lg flex-wrap text-slate-300">
            {project?.end_date && (
              <span className="flex items-center gap-2"><Calendar size={18} /> {project.start_date
                ? `${new Date(project.start_date).toLocaleDateString('ko-KR')} ~ ${new Date(project.end_date).toLocaleDateString('ko-KR')}`
                : `종료일: ${new Date(project.end_date).toLocaleDateString('ko-KR')}`}</span>
            )}
            {isClosed && (
              <span className="flex items-center gap-1.5 text-base font-bold" style={{ color: '#ffb4a8' }}>
                <Lock size={15} /> 수업 종료됨
              </span>
            )}
          </div>
          {projectStats && (
            <div className="grid grid-cols-3 sm:grid-cols-6 mt-8 border-t border-white/20">
              {[
                { label: '학생', value: projectStats.studentCount, unit: '명' },
                { label: '참여 학급', value: classList.length, unit: '개' },
                { label: '학습 여정', value: projectStats.obsCount, unit: '건' },
                { label: '전체 제출', value: projectStats.resultCount, unit: '건' },
                { label: '갤러리', value: projectStats.galleryCount, unit: '장' },
                { label: '학급 기록', value: projectStats.setechDoneCount, unit: '건' },
              ].map(({ label, value, unit }) => (
                <button
                  key={label}
                  onClick={openDetailsTab}
                  className="text-left pt-5 pb-2 pr-2 hover:opacity-80 transition-opacity"
                >
                  <span className={`block text-4xl font-black tabular-nums leading-tight ${value > 0 ? 'text-white' : 'text-slate-500'}`}>
                    <CountUpNumber value={value} /><span className="text-lg font-bold ml-0.5">{unit}</span>
                  </span>
                  <span className="text-base text-slate-300">{label}</span>
                </button>
              ))}
            </div>
          )}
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
        const goTo = (n: number) => setSpotlightIndex((n + spotlightQuotes.length) % spotlightQuotes.length);
        return (
          <div
            className="bg-white border-b border-slate-200 overflow-hidden print:hidden"
            onMouseEnter={() => setSpotlightPaused(true)}
            onMouseLeave={() => setSpotlightPaused(false)}
            onFocus={() => setSpotlightPaused(true)}
            onBlur={() => setSpotlightPaused(false)}
          >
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
                      <p className="text-base font-bold mb-2" style={{ color: theme.from }}>{hero.label}</p>
                      <blockquote className="text-2xl sm:text-4xl font-black text-slate-900 leading-snug tracking-tight">
                        “{hero.text}”
                      </blockquote>
                      {rest.length > 0 && (
                        <div className={`grid gap-x-8 gap-y-5 mt-7 pt-6 border-t border-slate-200 ${rest.length === 1 ? 'sm:grid-cols-1' : rest.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
                          {rest.map(x => (
                            <div key={x.label}>
                              <p className="text-base font-bold mb-1" style={{ color: theme.from }}>{x.label}</p>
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
                    {cur.className} · <span className="font-bold text-slate-800">{cur.studentName}</span>
                  </p>
                </motion.div>
              </AnimatePresence>
              {spotlightQuotes.length > 1 && (
                <div className="flex items-center gap-3 mt-4 text-slate-600">
                  <button onClick={() => goTo(spotlightIndex - 1)} aria-label="이전 글" className="p-2 -ml-2 rounded-lg hover:bg-slate-100 transition-colors">
                    <ChevronLeft size={22} />
                  </button>
                  <span className="text-base font-bold tabular-nums min-w-[4.5rem] text-center">{spotlightIndex + 1} / {spotlightQuotes.length}</span>
                  <button onClick={() => goTo(spotlightIndex + 1)} aria-label="다음 글" className="p-2 rounded-lg hover:bg-slate-100 transition-colors">
                    <ChevronRight size={22} />
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* 인쇄(PDF) 전용: 학생 대표 글 */}
      {spotlightQuotes.length > 0 && (
        <div className="hidden print:block max-w-5xl mx-auto px-6 py-4 border-b border-slate-200">
          <p className="text-base font-bold mb-2" style={{ color: theme.from }}>학생 글 · 대표 {spotlightQuotes.length}편</p>
          <div className="grid grid-cols-3 gap-6">
            {spotlightQuotes.map((q, i) => {
              const secs = parseQuoteSections(q.content);
              const pick = secs.find(x => x.label.includes('한 줄') || x.label.includes('느낌')) ?? secs[0];
              return (
                <div key={i} className="break-inside-avoid">
                  <p className="text-sm text-slate-600">{q.className} · {q.studentName}</p>
                  <p className="text-base font-bold text-slate-900">“{pick ? pick.text : q.content}”</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 구역 탭 */}
      {classList.length > 0 && (
        <>
          <nav id="main-tabs" className="sticky top-0 z-20 bg-white border-b border-slate-200 print:hidden" aria-label="보고서 구역">
            <div role="tablist" className="max-w-5xl mx-auto px-5 sm:px-6 flex gap-6 overflow-x-auto">
              {mainTabs.map(n => (
                <button
                  key={n.id}
                  role="tab"
                  aria-selected={tab === n.id}
                  onClick={() => selectMainTab(n.id)}
                  className={`py-3.5 text-base font-bold whitespace-nowrap border-b-[3px] transition-colors ${tab === n.id ? 'text-slate-900 border-[#e8412c]' : 'text-slate-500 border-transparent hover:text-slate-900 hover:border-slate-300'}`}
                >
                  {n.label}
                </button>
              ))}
            </div>
          </nav>
          <div id="tab-top" className="scroll-mt-14" />
        </>
      )}

      {/* 학급 한눈에 */}
      {classList.length > 0 && (
        <section id="class-overview" className={`max-w-5xl mx-auto px-5 sm:px-6 pt-10 scroll-mt-14 ${tabHide('overview')}`}>
          <h2 className="text-2xl font-black text-slate-900">학급 한눈에</h2>
          <p className="text-lg text-slate-600 mb-5">학급을 누르면 아래 상세 내용으로 이동해요.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {classList.map((c: any) => {
              const planLen = (c.weekly_plan || []).filter((x: any) => x.kind !== 'notice').length;
              const doneWeeks = Object.values(c.weekResults || {}).filter((n: any) => n > 0).length;
              const pct = planLen > 0 ? Math.min(100, Math.round((doneWeeks / planLen) * 100)) : 0;
              const quote = classQuoteMap[c.name];
              const last = c.lastActivity ? new Date(c.lastActivity).toLocaleDateString('ko-KR') : null;
              const schoolLabel = schoolGroups.length > 1 ? c.schoolName : '';
              return (
                <button key={c.id} onClick={() => goToClass(c)} className="text-left bg-white rounded-xl border border-slate-200 hover:border-slate-900 p-5 sm:p-6 transition-colors break-inside-avoid">
                  <h3 className="text-xl font-black text-slate-900">{c.name}</h3>
                  <p className="text-base text-slate-600">{[schoolLabel, c.teacher_name ? `${c.teacher_name} 선생님` : ''].filter(Boolean).join(' · ') || c.subject}</p>
                  <div className="grid grid-cols-3 my-4 border-y border-slate-200">
                    {[{ v: c.studentCount, l: '학생' }, { v: c.resultCount, l: '결과물' }, { v: c.obsCount, l: '활동 기록' }].map((m, i) => (
                      <div key={m.l} className={`py-3 ${i > 0 ? 'pl-4 border-l border-slate-200' : ''}`}>
                        <p className="text-2xl font-black tabular-nums text-slate-900 leading-tight">{m.v}</p>
                        <p className="text-sm text-slate-600">{m.l}</p>
                      </div>
                    ))}
                  </div>
                  {planLen > 0 && (
                    <>
                      <div className="h-2 rounded-full bg-slate-200 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: '#e8412c' }} /></div>
                      <p className="text-sm text-slate-600 mt-1.5 mb-3">{doneWeeks}/{planLen}{unit} 활동{last ? ` · 최근 ${last}` : ''}</p>
                    </>
                  )}
                  {planLen === 0 && last && <p className="text-sm text-slate-600 mb-3">최근 활동 {last}</p>}
                  {quote && (
                    <p className="text-base text-slate-800 leading-relaxed line-clamp-2"><span className="block text-sm font-bold" style={{ color: '#e8412c' }}>대표 한 줄</span>“{quote}”</p>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 주차별 현황 (학급 × 주차 결과물 수) */}
      {(() => {
        const maxWeek = Math.min(12, classList.reduce((m: number, c: any) => Math.max(m, (c.weekly_plan || []).filter((x: any) => x.kind !== 'notice').length, ...Object.keys(c.weekResults || {}).map(Number)), 0));
        if (maxWeek === 0) return null;
        const weeks = Array.from({ length: maxWeek }, (_, i) => i + 1);
        const peak = Math.max(1, ...classList.flatMap((c: any) => Object.values(c.weekResults || {}) as number[]));
        const shade = (n: number) => n === 0 ? { bg: 'transparent', fg: '#94a3b8' } : n >= peak * 0.66 ? { bg: '#e8412c', fg: '#fff' } : n >= peak * 0.33 ? { bg: '#f9b9ae', fg: '#0e1a33' } : { bg: '#fde7e3', fg: '#0e1a33' };
        return (
          <section id="week-matrix" className={`max-w-5xl mx-auto px-5 sm:px-6 pt-10 scroll-mt-14 ${tabHide('weeks')}`}>
            <h2 className="text-2xl font-black text-slate-900">{unit}별 현황</h2>
            <p className="text-lg text-slate-600 mb-5">칸의 숫자는 그 주에 학생들이 올린 파일 수예요. 진할수록 활동이 많았다는 뜻이에요. (학급별 상세의 ‘결과물 N건’은 모둠 제출을 1건으로 세어 숫자가 다를 수 있어요.)</p>
            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="text-left text-sm font-semibold text-slate-600 px-4 py-3">학급</th>
                    {weeks.map(w => <th key={w} className="text-center text-sm font-semibold text-slate-600 px-2 py-3">{w}{unit}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {classList.map((c: any) => (
                    <tr key={c.id} className="border-t border-slate-200 break-inside-avoid">
                      <td className="px-4 py-3.5 text-base font-bold text-slate-900">{c.name}{schoolGroups.length > 1 && <span className="block text-sm font-normal text-slate-600">{c.schoolName}</span>}</td>
                      {weeks.map(w => {
                        const n = (c.weekResults || {})[String(w)] || 0;
                        const sh = shade(n);
                        return <td key={w} className="text-center text-base tabular-nums px-2 py-3.5 font-bold" style={{ background: sh.bg, color: sh.fg, WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}>{n === 0 ? '–' : n}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })()}

      {/* 하이라이트 갤러리 */}
      {highlightGallery.length > 0 && (
        <div className={`max-w-5xl mx-auto px-5 sm:px-6 pt-10 break-inside-avoid ${tabHide('moments')}`}>
          <h2 className="text-2xl font-black text-slate-900">수업 속 순간들</h2>
          <p className="text-lg text-slate-600 mb-4">사진을 누르면 크게 볼 수 있어요.</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {highlightGallery.map((item, idx) => (
              <button
                key={item.id}
                onClick={() => setLightbox({ urls: highlightGallery.map(g => g.file_url), index: idx })}
                className="group relative aspect-square rounded-xl overflow-hidden bg-slate-100 border border-slate-200"
              >
                <img src={item.file_url} alt={item.caption || ''} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                {(() => {
                  const clsName = classList.find(c => c.id === item.class_id)?.name;
                  return clsName ? (
                    <p className="absolute bottom-1.5 left-2 right-2 text-[13px] font-bold text-white opacity-0 group-hover:opacity-100 transition-opacity truncate">{clsName}</p>
                  ) : null;
                })()}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 학교별 목록 */}
      <div id="class-list" className={`print:hidden scroll-mt-14 max-w-5xl mx-auto px-5 sm:px-6 pt-10 pb-12 ${tab === 'details' ? '' : 'hidden'}`}>
        <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
          <h2 className="text-2xl font-black text-slate-900">학급별 상세</h2>
          {schoolGroups.length > 1 && (
            <button
              onClick={() => setOpenSchools(allSchoolsOpen ? new Set() : new Set(schoolGroups.map(g => g.id)))}
              className="text-base font-bold underline underline-offset-4 hover:opacity-70 transition-opacity"
              style={{ color: theme.from }}
            >
              {allSchoolsOpen ? '모두 접기' : '모두 펼치기'}
            </button>
          )}
        </div>
        {classList.length > 0 && (
          <div className="mb-4 rounded-xl bg-white border border-slate-200 px-4 sm:px-5 py-4">
            <p className="text-base font-black text-slate-900 mb-2">결과는 이렇게 찾아보세요</p>
            <ol className="flex flex-col sm:flex-row gap-2 sm:gap-4 text-base text-slate-700">
              {(schoolGroups.length > 1
                ? ['학교를 눌러 펼치기', '보고 싶은 학급의 「결과 보기」 누르기', '학생·조를 눌러 결과물 크게 보기']
                : ['보고 싶은 학급의 「결과 보기」 누르기', '학생·조를 눌러 결과물 크게 보기']
              ).map((t, i) => (
                <li key={t} className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full text-white text-sm font-black flex items-center justify-center shrink-0" style={{ background: theme.from }}>{i + 1}</span>
                  <span>{t}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
        {classList.length === 0 ? (
          <div className="text-center py-16 text-slate-400">
            <School size={40} className="mx-auto mb-3" />
            <p className="font-bold text-lg">등록된 학급이 없습니다.</p>
          </div>
        ) : schoolGroups.map(g => {
          const schoolOpen = openSchools.has(g.id);
          const teacherNames = Array.from(new Set(g.classes.map((c: any) => c.teacher_name).filter(Boolean)));
          const schoolStudents = g.classes.reduce((s: number, c: any) => s + c.studentCount, 0);
          return (
            <div key={g.id} className="bg-white rounded-xl border border-slate-200 mb-3 overflow-hidden">
              <button
                onClick={() => setOpenSchools(prev => { const n = new Set(prev); n.has(g.id) ? n.delete(g.id) : n.add(g.id); return n; })}
                aria-expanded={schoolOpen}
                className="w-full grid grid-cols-[1fr_auto_auto_24px] sm:grid-cols-[1fr_90px_90px_24px] gap-3 items-center px-5 sm:px-6 py-5 text-left hover:bg-slate-50 transition-colors"
              >
                <div className="min-w-0">
                  <h3 className="text-xl font-black text-slate-900 truncate">{g.name}</h3>
                  {teacherNames.length > 0 && <p className="text-base text-slate-600 truncate">{teacherNames.join(', ')} 선생님</p>}
                  <p className="text-sm font-bold mt-0.5" style={{ color: theme.from }}>{schoolOpen ? '학급 목록을 보고 있어요' : '눌러서 학급 보기 →'}</p>
                </div>
                <p className="text-right text-2xl font-black tabular-nums text-slate-900">{g.classes.length}<span className="block text-base font-normal text-slate-600">학급</span></p>
                <p className="text-right text-2xl font-black tabular-nums text-slate-900">{schoolStudents}<span className="block text-base font-normal text-slate-600">학생</span></p>
                <ChevronDown size={20} className={`transition-transform duration-200 ${schoolOpen ? 'rotate-180' : ''}`} style={{ color: schoolOpen ? theme.from : '#64748b' }} />
              </button>
              {schoolOpen && (
              <div className="border-t border-slate-200 bg-slate-50 p-3 sm:p-4 space-y-3">
        {g.classes.map((cls: any) => {
          const isExpanded = activeClassId === cls.id;
          const students = classStudents[cls.id] || [];
          const gallery = classGallery[cls.id] || [];
          const isLoading = loadingClass === cls.id;
          const totalObs = students.reduce((s, st) => s + st.observations.length, 0);
          const totalResults = students.reduce((s, st) => s + st.resultGroups.length, 0);

          return (
            <motion.div key={cls.id} id={`cls-${cls.id}`} style={{ scrollMarginTop: 56 }}
              initial={reduceMotion ? undefined : { opacity: 0, y: 16 }}
              whileInView={reduceMotion ? undefined : { opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-40px' }}
              transition={{ duration: 0.4, ease: 'easeOut' }}
              className={`bg-white rounded-2xl border overflow-hidden transition-all duration-200 ${isExpanded ? 'border-slate-300 shadow-md' : 'border-slate-200 hover:border-slate-300'}`}>
              {/* 클래스 헤더 */}
              <button onClick={() => handleToggleClass(cls.id)}
                className="w-full flex items-center justify-between px-5 py-4 hover:bg-slate-50 transition-colors text-left">
                <div className="flex items-center gap-4 min-w-0">
                                    <div className="min-w-0">
                    <h3 className="font-black text-lg truncate text-slate-900">{cls.name}</h3>
                    <p className="text-base text-slate-600">
                      {cls.subject && <span className="mr-2">{cls.subject}</span>}
                      {cls.teacher_name && <span className="font-bold" style={{ color: theme.from }}>{cls.teacher_name} 선생님</span>}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap justify-end shrink-0">
                  <span className="flex items-center gap-1.5 text-base font-bold text-slate-700">
                    <Users size={15} /> {cls.studentCount}명
                  </span>
                  {isExpanded && students.length > 0 && (
                    <div className="hidden sm:flex items-center gap-1.5">
                      {totalObs > 0 && (
                        <span className="text-[13px] font-black px-2.5 py-1 rounded-full bg-blue-50 text-blue-600 border border-blue-100">📝 {totalObs}건</span>
                      )}
                      {totalResults > 0 && (
                        <span className="text-[13px] font-black px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-100">📁 {totalResults}건</span>
                      )}
                      {gallery.length > 0 && (
                        <span className="text-[13px] font-black px-2.5 py-1 rounded-full bg-amber-50 text-amber-600 border border-amber-100">🖼️ {gallery.length}장</span>
                      )}
                    </div>
                  )}
                  <span className="inline-flex items-center gap-1 text-sm font-black px-3 py-2 rounded-lg text-white whitespace-nowrap"
                    style={{ background: theme.from }}>
                    {isLoading ? <Loader2 size={15} className="animate-spin" /> : <ArrowRight size={15} />}
                    결과 보기
                  </span>
                </div>
              </button>

              {/* 펼쳐진 내용 */}
              <AnimatePresence initial={false}>
              {isExpanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.25, ease: 'easeInOut' }}
                >
                  {isLoading && students.length === 0 ? (
                    <div className="py-10 flex justify-center"><PercentLoader label="학생 기록 불러오는 중" /></div>
                  ) : students.length === 0 && !isLoading ? (
                    <div className="py-8 text-center text-gray-300">
                      <Users size={24} className="mx-auto mb-2" />
                      <p className="text-sm">등록된 학생이 없습니다.</p>
                    </div>
                  ) : (() => {
                    const evalMap = classEvalMap[cls.id] || {};

                    const allWeeks = Array.from(new Set([
                      ...students.flatMap(s => s.observations.map(o => o.week_number).filter(Boolean)),
                      ...students.flatMap(s => s.resultGroups.map(g => g.week_number).filter(Boolean)),
                    ] as number[])).sort((a, b) => a - b);

                    const weeklyJourney = buildWeeklyJourney(cls.weekly_plan || [], students, gallery);

                    const filteredStudents = weekFilter === 'all' ? students : students.map(s => ({
                      ...s,
                      observations: s.observations.filter(o => o.week_number === weekFilter),
                      resultGroups: s.resultGroups.filter(g => g.week_number === weekFilter),
                    }));
                    // 조별 제출은 조원 수만큼 복제돼 있으므로 조 단위 한 묶음으로 보여 준다
                    const classGroups = classGroupsMap[cls.id] || [];
                    const bundledByGroup = new Map<string, Map<string, ResultGroup>>();
                    const isBundled = (sid: string, rg: ResultGroup) => {
                      if (!rg.isGroupSubmission) return null;
                      return rg.group_id || classGroups.find(g => g.memberIds.includes(sid))?.id || null;
                    };
                    filteredStudents.forEach(s => s.resultGroups.forEach(rg => {
                      const gid = isBundled(s.id, rg);
                      if (!gid || !classGroups.some(g => g.id === gid)) return;
                      const m = bundledByGroup.get(gid) || new Map<string, ResultGroup>();
                      const key = `${gid}|${rg.created_at}|${rg.types.join(',')}`;
                      if (!m.has(key)) m.set(key, rg);
                      bundledByGroup.set(gid, m);
                    }));
                    const groupCardsAll: StudentWithData[] = classGroups
                      .filter(g => bundledByGroup.has(g.id))
                      .map(g => {
                        const names = g.memberIds.map(id => students.find(s => s.id === id)).filter(Boolean)
                          .sort((a, b) => (a!.student_number ?? 0) - (b!.student_number ?? 0)).map(s => s!.full_name);
                        return {
                          id: `group-${g.id}`, full_name: `${g.name} 결과`, student_number: null, avatar_url: null,
                          observations: [], memberNames: names,
                          resultGroups: [...bundledByGroup.get(g.id)!.values()].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
                        };
                      });
                    const individualAll = filteredStudents
                      .map(s => ({ ...s, resultGroups: s.resultGroups.filter(rg => { const gid = isBundled(s.id, rg); return !(gid && bundledByGroup.has(gid)); }) }))
                      .filter(s => s.observations.length > 0 || s.resultGroups.length > 0
                        || !filteredStudents.find(o => o.id === s.id)!.resultGroups.some(rg => { const gid = isBundled(s.id, rg); return gid && bundledByGroup.has(gid); }));
                    const showcase = buildShowcase(students, classGroups);
                    const hasShowcase = showcase.groupEntries.length + showcase.indEntries.length > 0;
                    const showcaseUse: 'group' | 'individual' =
                      showcaseMode && (showcaseMode === 'group' ? showcase.groupEntries.length : showcase.indEntries.length) > 0
                        ? showcaseMode
                        : showcase.groupEntries.length > 0 ? 'group' : 'individual';
                    // 검색: 띄어쓰기 무시, 여러 단어는 모두 들어 있어야 함 (이름·조 이름·조원·제목·내용)
                    const searchWords = resultSearch.trim().split(/\s+/).map(w => w.toLowerCase()).filter(Boolean);
                    const matchWith = (c: StudentWithData, nameOnly: boolean) => {
                      if (searchWords.length === 0) return true;
                      const text = (nameOnly ? [c.full_name, ...(c.memberNames || [])] : [
                        ...c.observations.flatMap(o => [o.activity_name, o.content]),
                        ...c.resultGroups.flatMap(rg => [rg.title, ...rg.items.flatMap(it => [it.title, it.text_content, it.display_name, it.link_url])]),
                      ]).filter(Boolean).join(' ').replace(/\s+/g, '').toLowerCase();
                      return searchWords.every(w => text.includes(w));
                    };
                    // 이름이 맞는 카드가 있으면 그것만, 없을 때만 제목·내용에서 찾는다
                    const nameHit = searchWords.length > 0 && [...groupCardsAll, ...individualAll].some(c => matchWith(c, true));
                    const matchCard = (c: StudentWithData) => matchWith(c, nameHit);
                    const groupCards = groupCardsAll.filter(matchCard);
                    const individualStudents = individualAll.filter(matchCard);
                    // 갤러리 주차 버튼은 사진에 실제로 붙은 주차만 (하루짜리 수업처럼 없으면 '전체'만 보임)
                    const galleryWeeks = Array.from(new Set(gallery.map(g => g.week_number).filter(Boolean) as number[])).sort((a, b) => a - b);
                    const galleryFilter: number | 'all' = weekFilter !== 'all' && galleryWeeks.includes(weekFilter) ? weekFilter : 'all';
                    const filteredGallery = galleryFilter === 'all' ? gallery : gallery.filter(g => g.week_number === galleryFilter);

                    const totalObsF = filteredStudents.reduce((a, s) => a + s.observations.length, 0);
                    const totalResultsF = filteredStudents.reduce((a, s) => a + s.resultGroups.length, 0);
                    const activeCountF = filteredStudents.filter(s => s.observations.length > 0 || s.resultGroups.length > 0).length;
                    const galleryImgs = filteredGallery.filter(g => g.file_type === 'image');
                    // 한눈에 보기: 이미 받아 둔 데이터로만 계산 (새 요청 없음)
                    const ov = (() => {
                      const weekMap = new Map<number, { count: number; people: Set<string> }>();
                      let lastAt = '';
                      let submitters = 0;
                      let total = 0;
                      const recent: { student: StudentWithData; at: string }[] = [];
                      const snaps: { student: StudentWithData; group: ResultGroup }[] = [];
                      const now = Date.now();
                      for (const st of students) {
                        let latest = '';
                        const bump = (iso: string) => { if (iso > latest) latest = iso; };
                        const add = (w: number | null, iso: string) => {
                          total += 1; bump(iso);
                          if (!w) return;
                          const e = weekMap.get(w) ?? { count: 0, people: new Set<string>() };
                          e.count += 1; e.people.add(st.id); weekMap.set(w, e);
                        };
                        st.observations.forEach(o => add(o.week_number, o.created_at));
                        st.resultGroups.forEach(g => { add(g.week_number, g.created_at); snaps.push({ student: st, group: g }); });
                        if (latest) {
                          submitters += 1;
                          if (latest > lastAt) lastAt = latest;
                          if (now - new Date(latest).getTime() < RECENT_MS) recent.push({ student: st, at: latest });
                        }
                      }
                      recent.sort((x, y) => (x.at < y.at ? 1 : -1));
                      const weeks = [...weekMap.entries()].sort((x, y) => x[0] - y[0]).map(([w, v]) => ({ week: w, count: v.count, people: v.people.size }));
                      // 스냅샷: 내용이 있는 최근 결과 3개 (조별 제출은 조원 수만큼 복제돼 있어 같은 시각·제목이면 한 번만)
                      const seen = new Set<string>();
                      const snapshots = snaps
                        .filter(x => x.group.items.length > 0)
                        .sort((x, y) => (x.group.created_at < y.group.created_at ? 1 : -1))
                        .filter(x => { const k = `${x.group.created_at}|${x.group.title}|${x.group.isGroupSubmission ? 'g' : x.student.id}`; if (seen.has(k)) return false; seen.add(k); return true; })
                        .slice(0, 3);
                      return { weeks, lastAt, submitters, total, recent, snapshots };
                    })();
                    const ovImgs = gallery.filter(g => g.file_type === 'image');
                    const ovSurveys = classSurveyIds(cls).map(fid => surveyDataByForm[fid]).filter(Boolean);
                    const att = cls.show_attendance_summary ? attendanceByClass[cls.id] : null;
                    const galleryImgUrls = galleryImgs.map(g => g.file_url);

                    const statusLabelStyle = (s?: string | null) => {
                      if (s === 'final' || s === 'done') return { label: '완료', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
                      if (s === 'draft') return { label: '초안', cls: 'bg-amber-50 text-amber-700 border-amber-200' };
                      return { label: '미작성', cls: 'bg-gray-100 text-gray-400 border-gray-200' };
                    };
                    const achLabel = (a?: string | null) => {
                      if (a === '상') return 'bg-blue-100 text-blue-700';
                      if (a === '중') return 'bg-yellow-100 text-yellow-700';
                      if (a === '하') return 'bg-red-100 text-red-700';
                      return 'bg-gray-100 text-gray-400';
                    };

                    const buildExportInput = (includeNames: boolean) => ({
                      orgName: project?.name || '',
                      className: cls.name || '학급',
                      students: students as any,
                      evalMap: evalMap as any,
                      surveys: classSurveyIds(cls).map(fid => surveyDataByForm[fid]),
                      attendance: cls.show_attendance_summary ? attendanceByClass[cls.id] : null,
                      includeNames,
                      unit: toUnitLabel(cls.unit_label),
                    });
                    const exportFileBase = () => `${project?.name || ''}${project?.name ? '_' : ''}${cls.name || '학급'}`;

                    const runExport = async () => {
                      setExportMenu(null);
                      const input = buildExportInput(exportIncludeNames);
                      const suffix = `${exportIncludeNames ? '' : '_익명'}_${exportTodayStr()}`;
                      setDownloading(true);
                      try {
                        const blob = await buildXlsxBlob(buildClassSheets(input));
                        saveBlob(blob, `${exportFileBase()}_결과${suffix}.xlsx`);
                      } catch (err) {
                        console.error('XLSX 다운로드 오류:', err);
                        appToast('엑셀 파일 생성 중 오류가 발생했습니다.');
                      } finally {
                        setDownloading(false);
                      }
                    };

                    const handleZipDownload = async () => {
                      if (zipping || galleryImgs.length === 0) return;
                      setZipping(true);
                      try {
                        const zip = new JSZip();
                        await Promise.all(
                          galleryImgs.map(async (item, i) => {
                            const res = await fetch(item.file_url);
                            const blob = await res.blob();
                            const ext = item.file_url.split('.').pop()?.split('?')[0] || 'webp';
                            const name = `${String(i + 1).padStart(3, '0')}_${item.file_name?.replace(/\.[^.]+$/, '') || `image_${i + 1}`}.${ext}`;
                            zip.file(name, blob);
                          })
                        );
                        const zipBlob = await zip.generateAsync({ type: 'blob' });
                        const label = weekFilter === 'all' ? '전체' : `${weekFilter}${unit}`;
                        const a = document.createElement('a');
                        a.href = URL.createObjectURL(zipBlob);
                        a.download = `${cls.name || '갤러리'}_${label}.zip`;
                        a.click();
                        URL.revokeObjectURL(a.href);
                      } finally {
                        setZipping(false);
                      }
                    };

                    return createPortal(
                      <div className="fixed inset-0 z-[55] bg-slate-50 flex flex-col print:hidden" role="dialog" aria-label={`${cls.name} 결과`}>
                        <div className="shrink-0 bg-white border-b border-slate-200 flex items-center gap-2 sm:gap-3 px-3 sm:px-6 py-3">
                          <button onClick={closeClassView} className="flex items-center gap-1.5 px-3 sm:px-4 py-2.5 rounded-xl text-white font-black text-sm sm:text-base shrink-0 hover:opacity-90 transition-opacity" style={{ background: '#0e1a33' }}>
                            <ArrowLeft size={18} /><span className="hidden min-[430px]:inline">학교 목록으로</span><span className="min-[430px]:hidden">목록</span>
                          </button>
                          <div className="min-w-0 flex-1">
                            <p className="font-black text-slate-900 text-base sm:text-lg truncate">{cls.name}</p>
                            <p className="text-[13px] text-slate-500 truncate">{[project?.name, `${students.length}명`].filter(Boolean).join(' · ')}</p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 relative">
                            <button onClick={() => handleRefreshClass(cls.id)} className="p-2 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-500 transition-all" title="새로고침">
                              <RefreshCw size={13} />
                            </button>
                            <button onClick={() => setExportMenu(exportMenu !== null && exportMenu.classId === cls.id ? null : { classId: cls.id })} disabled={downloading} className="flex items-center gap-1.5 px-3 py-2 hover:opacity-90 disabled:opacity-40 text-white rounded-lg text-sm font-black transition-all" style={{ background: '#0e1a33' }} title="XLSX 엑셀 다운로드">
                              {downloading ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}<span className="hidden sm:inline">XLSX</span>
                            </button>
                            {exportMenu !== null && exportMenu.classId === cls.id && (
                              <>
                                <div className="fixed inset-0 z-30" onClick={() => setExportMenu(null)} />
                                <div className="absolute right-0 top-full mt-1 z-40 w-72 max-w-[calc(100vw-2rem)] bg-white rounded-xl border border-slate-200 shadow-xl p-4 space-y-3">
                                  <p className="text-base font-black text-slate-900">엑셀로 내려받기</p>
                                  <p className="text-sm text-slate-500 leading-relaxed">활동 기록·결과물{classSurveyIds(cls).length > 0 ? '·설문' : ''}이 한 파일에 정리돼요. 학생 이름을 넣을지 골라 주세요.</p>
                                  <div className="space-y-1.5">
                                    {[{ v: true, label: '학생 이름 포함', hint: '번호와 이름이 모두 나와요' }, { v: false, label: '이름 없이 (번호만)', hint: '"학생 3"처럼 표시돼요' }].map(o => (
                                      <label key={String(o.v)} className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer ${exportIncludeNames === o.v ? 'border-slate-900 bg-slate-50' : 'border-slate-200'}`}>
                                        <input type="radio" name={`export-names-${cls.id}`} checked={exportIncludeNames === o.v} onChange={() => { setExportIncludeNames(o.v); try { localStorage.setItem('share-export-include-names', o.v ? '1' : '0'); } catch { /* 저장 실패는 무시 */ } }} className="mt-1" />
                                        <span><span className="block text-sm font-black text-slate-900">{o.label}</span><span className="block text-xs text-slate-500">{o.hint}</span></span>
                                      </label>
                                    ))}
                                  </div>
                                  {!exportIncludeNames && <p className="text-xs text-amber-600 leading-relaxed">학생이 직접 쓴 글 안에 이름이 있으면 그대로 나올 수 있어요.</p>}
                                  <button onClick={() => runExport()} className="w-full py-2.5 rounded-lg text-white text-sm font-black hover:opacity-90" style={{ background: '#0e1a33' }}>내려받기</button>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0 bg-white border-b border-slate-200 px-3 sm:px-6 overflow-x-auto">
                          <div className="flex items-center gap-5 pt-3 min-w-max">
                            {[
                              { key: 'overview', label: '한눈에 보기', icon: Home },
                              ...(cls.show_learning_journey ? [{ key: 'journey', label: '학습 여정', icon: Sparkles }] : []),
                              { key: 'results', label: '전체 제출', icon: FileText },
                              ...(hasShowcase ? [{ key: 'showcase', label: '대표작 발표', icon: Presentation }] : []),
                              { key: 'gallery', label: `갤러리${gallery.length > 0 ? ` (${gallery.length})` : ''}`, icon: Images },
                              ...(students.some(s => evalMap[s.id]?.setech_content) ? [{ key: 'setech', label: '학급 기록', icon: BookOpen }] : []),
                              ...(classSurveyIds(cls).length > 0 ? [{ key: 'survey', label: '설문 결과', icon: BarChart2 }] : []),
                            ].map(({ key, label, icon: Icon }) => (
                              <button
                                key={key}
                                onClick={() => setActiveTab(key as 'overview' | 'journey' | 'results' | 'showcase' | 'gallery' | 'setech' | 'survey')}
                                className={`flex items-center gap-1.5 pb-3 whitespace-nowrap shrink-0 border-b-2 text-base font-black transition-all ${activeTab === key ? 'text-slate-900 border-[#e8412c]' : 'text-slate-400 border-transparent hover:text-slate-700'}`}
                              >
                                <Icon size={15} />{label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="flex-1 overflow-y-auto">
                        <div id={`results-${cls.id}`} className="max-w-5xl mx-auto px-4 sm:px-6 py-5 space-y-5">
                        {/* ── 발표회 탭 ── */}
                        {activeTab === 'showcase' && hasShowcase && (
                          <div className="space-y-5">
                            <ShowcaseBoards
                              key={cls.id}
                              accent="#e8412c"
                              loadList={async () => {
                                const { data, error } = await supabase.rpc('share_project_class_boards', { p_token: shareToken, p_class_id: cls.id });
                                if (error) throw error;
                                return (data as any[]) || [];
                              }}
                              loadObjects={async (boardId) => {
                                const { data, error } = await supabase.rpc('share_project_class_board_objects', { p_token: shareToken, p_class_id: cls.id, p_board_id: boardId });
                                if (error) throw error;
                                return (data as any[]) || [];
                              }}
                            />
                            {showcase.groupEntries.length > 0 && showcase.indEntries.length > 0 && (
                              <div data-tour="showcase-toggle" className="inline-flex items-center gap-1 bg-slate-100 border border-slate-200 rounded-xl p-1 print:hidden" role="group" aria-label="발표 단위">
                                {([['group', `조별 (${showcase.groupEntries.length})`], ['individual', `개인별 (${showcase.indEntries.length})`]] as const).map(([k, l]) => (
                                  <button
                                    key={k}
                                    type="button"
                                    onClick={() => setShowcaseMode(k)}
                                    aria-pressed={showcaseUse === k}
                                    className={`px-4 min-h-[40px] rounded-lg text-[15px] font-black transition-all ${showcaseUse === k ? 'text-white shadow-sm' : 'text-slate-500 hover:text-slate-800 hover:bg-white'}`}
                                    style={showcaseUse === k ? { background: '#0e1a33' } : undefined}
                                  >{l}</button>
                                ))}
                              </div>
                            )}
                            <ShowcaseGallery
                              entries={showcaseUse === 'group' ? showcase.groupEntries : showcase.indEntries}
                              pendingNames={showcaseUse === 'group' ? showcase.groupPending : showcase.indPending}
                              heading={showcaseUse === 'group' ? '조별 최종 작품' : '개인별 최종 작품'}
                              unitLabel={showcaseUse === 'group' ? '조' : '학생'}
                              accent="#e8412c"
                              accentSoft="#fde8e4"
                            tourPrefix="showcase_tour_school_v1"
                              note={showcaseUse === 'individual' ? '개인별 화면은 조원 모두에게 같은 작품이 들어가 있을 수 있어요. 조별로 함께 낸 결과는 조원마다 똑같이 보일 수 있으니, 조 단위로 보려면 “조별” 탭을 이용해 주세요.' : undefined}
                              hasToggle={showcase.groupEntries.length > 0 && showcase.indEntries.length > 0}
                            />
                          </div>
                        )}
                        {/* ── 학습 여정 탭 ── */}
                        {activeTab === 'journey' && cls.show_learning_journey && (
                          <div>
                            {weeklyJourney.length === 0 ? (
                              <div className="flex flex-col items-center py-10 space-y-2">
                                <Sparkles size={24} className="text-gray-300" />
                                <p className="text-sm font-bold text-gray-400">아직 등록된 {unit}별 활동이 없습니다</p>
                              </div>
                            ) : (
                              <div className="relative">
                                <div className="flex items-center gap-1.5 mb-3">
                                  <h4 className="text-lg font-black text-slate-900">학습 여정</h4>
                                </div>
                                <div className="absolute left-[23px] top-10 bottom-2 w-px bg-slate-200" />
                                <div className="space-y-5">
                                  {weeklyJourney.map((wk, wi) => (
                                    <motion.div
                                      key={wk.week}
                                      initial={reduceMotion ? undefined : { opacity: 0, y: 16 }}
                                      whileInView={reduceMotion ? undefined : { opacity: 1, y: 0 }}
                                      viewport={{ once: true, margin: '-40px' }}
                                      transition={{ duration: 0.45, delay: Math.min(wi, 4) * 0.05, ease: 'easeOut' }}
                                      className="relative flex gap-3"
                                    >
                                      <div className="relative z-10 shrink-0 w-12 h-12 rounded-lg text-white flex flex-col items-center justify-center" style={{ background: '#0e1a33' }}>
                                        <span className="text-[10px] font-bold opacity-80 leading-none">WEEK</span>
                                        <span className="text-base font-black leading-none">{wk.week}</span>
                                      </div>
                                      <div className="flex-1 min-w-0 pb-5 border-b border-slate-200">
                                        <div className="flex items-start justify-between gap-2 flex-wrap">
                                          <div className="min-w-0">
                                                                                        <h4 className="text-lg font-black text-slate-900">{wk.topic || `${wk.week}${unit} 활동`}</h4>
                                          </div>
                                          {wk.resultCount > 0 ? (
                                            <button
                                              onClick={() => {
                                                setWeekFilter(wk.week);
                                                setActiveTab('results');
                                                setTimeout(() => document.getElementById(`results-${cls.id}`)?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' }), 80);
                                              }}
                                              className="shrink-0 flex items-center gap-1 text-base font-black hover:underline transition-colors" style={{ color: '#e8412c' }}
                                            >
                                              {wk.week}{unit} 결과물 {wk.resultCount}건 보기 <ArrowRight size={11} />
                                            </button>
                                          ) : (
                                            <span className="shrink-0 text-base font-bold text-slate-400">아직 올라온 결과물이 없어요</span>
                                          )}
                                        </div>
                                        <div className="flex items-center gap-2.5 mt-2 flex-wrap text-base font-bold text-slate-500">
                                          <span className="flex items-center gap-1"><Users size={10} /> 참여 {wk.participantCount}명</span>
                                          {wk.obsCount > 0 && <span>활동기록 {wk.obsCount}건</span>}
                                          {wk.resultCount > 0 && <span>결과물 {wk.resultCount}건</span>}
                                        </div>
                                        {wk.samples.length > 0 && (
                                          <div className="mt-3 space-y-2">
                                            {wk.samples.map((t, i) => (
                                              <p key={i} className="text-[17px] text-slate-700 leading-relaxed line-clamp-2 pl-3 border-l-2" style={{ borderColor: '#e8412c' }}>“{t}”</p>
                                            ))}
                                          </div>
                                        )}
                                        {wk.images.length > 0 && (
                                          <div className="flex gap-1.5 mt-2 overflow-x-auto custom-scrollbar pb-1">
                                            {wk.images.map((url, i) => (
                                              <img
                                                key={url}
                                                src={url}
                                                alt={`${wk.week}${unit} 사진 ${i + 1}`}
                                                loading="lazy"
                                                onClick={() => setLightbox({ urls: wk.images, index: i })}
                                                className="w-16 h-16 rounded-lg object-cover shrink-0 cursor-pointer hover:opacity-80 transition-opacity"
                                              />
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    </motion.div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                          {/* ── 한눈에 보기 탭 ── */}
                          {activeTab === 'overview' && (
                            <>
                              <div className="bg-white rounded-xl border border-slate-200 px-5 py-4 flex items-center justify-between gap-3 flex-wrap">
                                <p className="text-[17px] font-black text-slate-900">
                                  {students.length}명 중 <span style={{ color: '#e8412c' }}>{ov.submitters}명</span>이 <span style={{ color: '#e8412c' }}>{ov.total}건</span>을 제출했어요
                                </p>
                                {ov.lastAt && <span className="text-[14px] font-bold text-slate-500">마지막 제출 {agoLabel(ov.lastAt, nowTick)}</span>}
                              </div>

                              {ov.recent.length > 0 && (
                                <div className="rounded-xl border-2 border-rose-200 bg-rose-50 px-4 py-3 print:hidden">
                                  <p className="text-[14px] font-black text-rose-700 mb-2">🆕 방금 제출한 친구 {ov.recent.length}명 · 눌러서 바로 보기</p>
                                  <div className="flex flex-wrap gap-2">
                                    {ov.recent.slice(0, 12).map(r => (
                                      <button key={r.student.id} type="button" onClick={() => setModalStudent(r.student)}
                                        className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-[14px] font-bold text-slate-700 hover:border-rose-400 hover:bg-rose-100/60 transition-colors">
                                        <span className="font-black">{r.student.full_name}</span>
                                        <span className="text-rose-600">{agoLabel(r.at, nowTick)}</span>
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {(ov.weeks.length > 0 || (att && att.total > 0)) && (
                                <div className={`grid gap-4 items-stretch ${ov.weeks.length > 0 && att && att.total > 0 ? 'md:grid-cols-[minmax(0,1fr)_270px]' : ''}`}>
                              {ov.weeks.length > 0 && (() => {
                                const max = Math.max(...ov.weeks.map(w => w.count), 1);
                                return (
                                  <div className="bg-white rounded-xl border border-slate-200 px-5 py-4 h-full">
                                    <div className="flex items-center justify-between mb-3">
                                      <p className="text-[15px] font-black text-slate-900">{unit}별 제출</p>
                                      <button onClick={() => setActiveTab('results')} className="text-[14px] font-black flex items-center gap-1 hover:underline" style={{ color: '#e8412c' }}>
                                        결과 자세히 보기 <ArrowRight size={14} />
                                      </button>
                                    </div>
                                    <ul className="space-y-2">
                                      {ov.weeks.map(w => (
                                        <li key={w.week} className="flex items-center gap-3">
                                          <span className="w-12 text-[14px] font-black text-slate-600 shrink-0">{w.week}{unit}</span>
                                          <div className="flex-1 h-3 rounded-full bg-slate-100 overflow-hidden">
                                            <div className="h-full rounded-full" style={{ width: `${(w.count / max) * 100}%`, background: '#e8412c' }} />
                                          </div>
                                          <span className="w-28 text-right text-[14px] font-bold text-slate-600 tabular-nums shrink-0">
                                            <b className="text-slate-900">{w.count}건</b> · {w.people}명
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                );
                              })()}
                                  {att && att.total > 0 && (
                                    <div className="bg-white rounded-xl border border-slate-200 px-5 py-4 h-full">
                                      <p className="text-[15px] font-black text-slate-900 mb-3">출석 요약</p>
                                      <AttendanceDonutChart compact total={att.total} byStatus={att.byStatus} />
                                    </div>
                                  )}
                                </div>
                              )}

                              {ov.snapshots.length > 0 && (() => {
                                const snap = ov.snapshots[Math.min(snapshotIdx, ov.snapshots.length - 1)];
                                const r = snap.group.items.find(it => it.link_url || (it.image_urls && it.image_urls.length) || it.file_url || it.text_content) || snap.group.items[0];
                                const imgUrl = r.image_urls?.[0] || null;
                                const url = r.link_url || imgUrl || r.file_url || null;
                                const excerpt = (r.text_content || '').trim();
                                const heading = snap.group.title || r.title || (excerpt ? excerpt.slice(0, 40) : '제목 없는 결과물');
                                const who = snap.group.isGroupSubmission ? '👥 조별 제출' : snap.student.full_name;
                                const inner = (
                                  <>
                                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl overflow-hidden bg-white border border-slate-200 flex items-center justify-center shrink-0">
                                      {imgUrl
                                        ? <img src={imgUrl} alt="" loading="lazy" className="w-full h-full object-cover" />
                                        : r.link_url ? <Link2 size={26} className="text-slate-400" />
                                        : r.file_url ? <FileIcon size={26} className="text-slate-400" />
                                        : <AlignLeft size={26} className="text-slate-400" />}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-[13px] font-black mb-0.5" style={{ color: '#e8412c' }}>✨ 이런 결과가 올라왔어요</p>
                                      <p className="font-black text-slate-900 text-lg truncate">{heading}</p>
                                      {excerpt && (snap.group.title || r.title) && <p className="text-[14px] text-slate-500 font-semibold line-clamp-1">{excerpt}</p>}
                                      <p className="text-[13px] text-slate-400 font-bold mt-0.5 flex items-center gap-2 flex-wrap">
                                        <span className="text-slate-600">{who}</span>
                                        <span>{new Date(snap.group.created_at).toLocaleDateString('ko-KR')}</span>
                                      </p>
                                    </div>
                                    {url && <ExternalLink size={16} className="text-slate-300 shrink-0" />}
                                  </>
                                );
                                const shell = 'flex items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4';
                                return (
                                  <div className="print:hidden">
                                    {url
                                      ? <a href={url} target="_blank" rel="noopener noreferrer" className={`${shell} hover:border-slate-400 transition-colors`}>{inner}</a>
                                      : <div className={shell}>{inner}</div>}
                                    {ov.snapshots.length > 1 && (
                                      <div className="flex items-center gap-1.5 mt-2.5 px-1">
                                        {ov.snapshots.map((_, i) => (
                                          <button key={i} onClick={() => setSnapshotIdx(i)} aria-label={`${i + 1}번째 결과물 보기`}
                                            className={`h-1.5 rounded-full transition-all ${i === snapshotIdx ? 'w-6' : 'w-1.5 bg-slate-300 hover:bg-slate-400'}`}
                                            style={i === snapshotIdx ? { background: '#e8412c' } : undefined} />
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}

                              {ovImgs.length > 0 && (
                                <div className="bg-white rounded-xl border border-slate-200 px-5 py-4">
                                  <div className="flex items-center justify-between mb-3">
                                    <p className="text-[15px] font-black text-slate-900">갤러리 미리보기</p>
                                    <button onClick={() => setActiveTab('gallery')} className="text-[14px] font-black flex items-center gap-1 hover:underline" style={{ color: '#e8412c' }}>
                                      {classGalleryHasMore[cls.id] ? '전체 보기' : `전체 ${gallery.length}장 보기`} <ArrowRight size={14} />
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                                    {ovImgs.slice(0, 6).map((g, i) => (
                                      <button key={g.id} type="button" onClick={() => setLightbox({ urls: ovImgs.map(x => x.file_url), index: i })}
                                        className="aspect-square rounded-lg overflow-hidden bg-slate-100 hover:opacity-90 transition-opacity">
                                        <img src={g.file_url} alt={g.caption || g.file_name || '갤러리'} loading="lazy" className="w-full h-full object-cover" />
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {ovSurveys.length > 0 && (
                                <button onClick={() => setActiveTab('survey')} className="w-full text-left bg-white rounded-xl border border-slate-200 px-5 py-4 flex items-center justify-between gap-3 hover:border-slate-400 transition-colors">
                                  <span className="text-[15px] font-black text-slate-900">
                                    📊 설문 {ovSurveys.length}개 · 최대 {ovSurveys.reduce((n, r) => Math.max(n, r.responseCount), 0)}명 응답
                                  </span>
                                  <span className="text-[14px] font-black flex items-center gap-1 shrink-0" style={{ color: '#e8412c' }}>자세히 보기 <ArrowRight size={14} /></span>
                                </button>
                              )}
                            </>
                          )}

                          {/* ── 결과 확인 탭 ── */}
                          {activeTab === 'results' && (
                            <>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                {[
                                  { label: '전체 학생', value: students.length, unit: '명', icon: Users },
                                  { label: '활동 참여', value: activeCountF, unit: '명', icon: CheckCircle2 },
                                  { label: '활동 기록', value: totalObsF, unit: '건', icon: FileText },
                                  { label: '결과물', value: totalResultsF, unit: '건', icon: FolderOpen },
                                ].map(({ label, value, unit, icon: Icon }) => (
                                  <div key={label} className="bg-white rounded-xl p-4 border border-slate-200">
                                    <div className="flex items-center gap-1.5 mb-1.5">
                                      <Icon size={12} className="text-gray-400" />
                                      <p className="text-base font-bold text-slate-600">{label}</p>
                                    </div>
                                    <div className="flex items-baseline gap-1">
                                      <span className="text-2xl font-black text-slate-900">{value}</span>
                                      <span className="text-base font-bold text-slate-500">{unit}</span>
                                    </div>
                                  </div>
                                ))}
                              </div>

                              {allWeeks.length > 0 && (
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-base font-black text-slate-600 mr-1">{unit}:</span>
                                  <button onClick={() => setWeekFilter('all')} className={`px-3 py-1.5 rounded-lg text-sm font-black transition-all ${weekFilter === 'all' ? 'bg-[#0e1a33] text-white' : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-900'}`}>전체</button>
                                  {allWeeks.map(w => (
                                    <button key={w} onClick={() => setWeekFilter(w)} className={`px-3 py-1.5 rounded-lg text-sm font-black transition-all ${weekFilter === w ? 'bg-[#0e1a33] text-white' : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-900'}`}>{w}{unit}</button>
                                  ))}
                                </div>
                              )}

                              <div className="print:hidden"><BoardSearchBox value={resultSearch} onChange={setResultSearch} /></div>
                              {searchWords.length > 0 && groupCards.length === 0 && individualStudents.length === 0 && (
                                <div className="flex flex-col items-center py-12 space-y-1 text-center">
                                  <p className="text-lg font-black text-slate-600">"{resultSearch.trim()}"에 맞는 결과가 없어요</p>
                                  <p className="text-sm font-bold text-slate-500">이름 일부만 써도 찾아져요. 다른 글자로 다시 찾아보세요.</p>
                                </div>
                              )}
                              <p className="text-[14px] font-bold text-slate-500 print:hidden">💡 학생(조) 줄을 누르면 결과가 열려요. <b className="text-slate-700">바로 열기</b>는 ⭐ 최종 제출을 새 탭에서 곧바로 열어요.</p>
                              {(() => {
                                const BADGE: Record<string, { icon: string; label: string; color: string }> = {
                                  text: { icon: '📝', label: '텍스트', color: 'text-slate-700 bg-slate-100' },
                                  link: { icon: '🔗', label: '링크', color: 'text-blue-600 bg-blue-50' },
                                  image: { icon: '🖼️', label: '이미지', color: 'text-emerald-600 bg-emerald-50' },
                                  file: { icon: '📎', label: '파일', color: 'text-amber-600 bg-amber-50' },
                                };
                                const rows = [
                                  ...groupCards.map(c => ({ c, isGroup: true })),
                                  ...individualStudents.map(c => ({ c, isGroup: false })),
                                ];
                                if (rows.length === 0) return null;
                                const renderRow = ({ c, isGroup }: { c: StudentWithData; isGroup: boolean }) => {
                                  const total = c.observations.length + c.resultGroups.length;
                                  const has = total > 0;
                                  const perWeek: Record<number, number> = {};
                                  c.resultGroups.forEach(g => { if (g.week_number) perWeek[g.week_number] = (perWeek[g.week_number] || 0) + 1; });
                                  c.observations.forEach(o => { if (o.week_number) perWeek[o.week_number] = (perWeek[o.week_number] || 0) + 1; });
                                  const latest = [...c.observations.map(o => o.created_at), ...c.resultGroups.map(g => g.created_at)].sort().pop() || '';
                                  const fresh = has && latest && nowTick - new Date(latest).getTime() < RECENT_MS;
                                  const kinds = new Map<string, number>();
                                  c.resultGroups.forEach(g => g.types.forEach(t => kinds.set(t, (kinds.get(t) || 0) + 1)));
                                  return (
                                    <li key={c.id} className={`${has ? '' : 'opacity-45'} ${fresh ? 'bg-rose-50/60' : ''}`}>
                                      <div
                                        role={has ? 'button' : undefined}
                                        tabIndex={has ? 0 : undefined}
                                        onClick={() => has && setModalStudent(c)}
                                        onKeyDown={e => { if (has && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setModalStudent(c); } }}
                                        className={`flex items-center gap-2 px-4 py-3 ${has ? 'cursor-pointer hover:bg-slate-50' : 'cursor-default'}`}
                                      >
                                        <div className="flex-1 min-w-0 sm:flex-none sm:w-40 sm:shrink-0">
                                          <p className="font-black text-slate-900 text-lg truncate">{isGroup ? `👥 ${c.full_name}` : c.full_name}</p>
                                          {isGroup && c.memberNames && c.memberNames.length > 0 && (
                                            <p className="text-[13px] font-bold text-slate-400 truncate">{c.memberNames.join(' · ')}</p>
                                          )}
                                          {fresh && <span className="inline-block text-[13px] font-black px-2 py-0.5 rounded-full bg-rose-500 text-white">🆕 방금</span>}
                                          {!has && <span className="text-[13px] font-bold text-slate-400">미제출</span>}
                                        </div>
                                        <div className="flex-1 min-w-0 hidden sm:flex flex-wrap gap-1.5">
                                          {[...kinds.entries()].map(([t, n]) => (
                                            <span key={t} className={`text-[13px] font-bold px-2.5 py-1 rounded-lg ${BADGE[t]?.color || 'text-slate-600 bg-slate-100'}`}>{BADGE[t]?.icon} {BADGE[t]?.label || t} {n}</span>
                                          ))}
                                          {c.observations.length > 0 && <span className="text-[13px] font-bold px-2.5 py-1 rounded-lg bg-violet-50 text-violet-600">📝 활동 기록 {c.observations.length}</span>}
                                        </div>
                                        {allWeeks.length > 0 && (
                                          <div className="hidden sm:flex gap-1 shrink-0">
                                            {allWeeks.map(w => (
                                              <span key={w} className={`w-8 sm:w-10 h-8 rounded-lg flex items-center justify-center text-[14px] font-black ${perWeek[w] ? 'bg-slate-200 text-slate-800' : 'bg-slate-50 text-slate-300'}`}>{perWeek[w] || '·'}</span>
                                            ))}
                                          </div>
                                        )}
                                        <span className={`w-10 text-right shrink-0 text-lg font-black ${has ? 'text-slate-800' : 'text-slate-300'}`}>{total}</span>
                                        <span className="shrink-0 w-[8rem] flex justify-end print:hidden" onClick={e => e.stopPropagation()}>
                                          <QuickOpenLink target={quickOpenFor(c)} compact />
                                        </span>
                                        <ChevronRight size={18} className={`shrink-0 ${has ? 'text-slate-400' : 'text-transparent'}`} />
                                      </div>
                                    </li>
                                  );
                                };
                                return (
                                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                                    {allWeeks.length > 0 && (
                                      <div className="flex items-center gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-[13px] font-black text-slate-500">
                                        <span className="flex-1 min-w-0 sm:flex-none sm:w-40 sm:shrink-0">학생·조</span>
                                        <span className="flex-1 min-w-0 hidden sm:block">낸 작품</span>
                                        <div className="hidden sm:flex gap-1 shrink-0">
                                          {allWeeks.map(w => <span key={w} className="w-8 sm:w-10 text-center">{w}주</span>)}
                                        </div>
                                        <span className="w-10 text-right shrink-0">합계</span>
                                        <span className="w-[8rem] shrink-0 print:hidden" />
                                        <span className="w-[18px] shrink-0" />
                                      </div>
                                    )}
                                    <ul className="divide-y divide-slate-100">{rows.map(renderRow)}</ul>
                                  </div>
                                );
                              })()}
                              {(groupCards.length > 0 || individualStudents.length > 0) && (
                                <p className="text-[13px] font-bold text-slate-400">제출 {individualStudents.filter(s => s.observations.length + s.resultGroups.length > 0).length + groupCards.length}곳 · 미제출 {individualStudents.filter(s => s.observations.length + s.resultGroups.length === 0).length}명 · 줄을 누르면 사진·본문이 열려요</p>
                              )}

                              {filteredStudents.length === 0 && (
                                <div className="flex flex-col items-center py-16 space-y-2">
                                  <Users size={28} className="text-gray-300" />
                                  <p className="text-sm font-bold text-gray-400">등록된 학생이 없습니다</p>
                                </div>
                              )}
                            </>
                          )}

                          {/* ── 갤러리 탭 ── */}
                          {activeTab === 'gallery' && (
                            <>
                              <div className="flex items-center gap-2 flex-wrap">
                                {galleryWeeks.length > 0 && (
                                  <>
                                    <span className="text-base font-black text-slate-600 mr-1">{unit}:</span>
                                    <button onClick={() => setWeekFilter('all')} className={`px-3 py-1.5 rounded-lg text-sm font-black transition-all ${galleryFilter === 'all' ? 'bg-[#0e1a33] text-white' : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-900'}`}>전체</button>
                                    {galleryWeeks.map(w => (
                                      <button key={w} onClick={() => setWeekFilter(w)} className={`px-3 py-1.5 rounded-lg text-sm font-black transition-all ${galleryFilter === w ? 'bg-[#0e1a33] text-white' : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-900'}`}>{w}{unit}</button>
                                    ))}
                                  </>
                                )}
                                {galleryImgs.length > 0 && (
                                  <button onClick={handleZipDownload} disabled={zipping} className="ml-auto flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0e1a33] hover:opacity-90 disabled:opacity-50 text-white text-sm font-black transition-all shadow-sm">
                                    {zipping ? <><Loader2 size={13} className="animate-spin" /> ZIP 생성 중...</> : <><Download size={13} /> 전체 ZIP 다운로드 ({galleryImgs.length}장)</>}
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
                                <div className="flex flex-col items-center py-16 space-y-2">
                                  <Images size={28} className="text-gray-300" />
                                  <p className="text-sm font-bold text-gray-400">등록된 갤러리 항목이 없습니다</p>
                                </div>
                              ) : (
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                  {filteredGallery.map(item => (
                                    <div key={item.id} className="relative group cursor-pointer rounded-xl overflow-hidden bg-gray-100 aspect-square">
                                      {item.file_type === 'image' ? (
                                        <div className="w-full h-full" onClick={() => {
                                          const idx = galleryImgUrls.indexOf(item.file_url);
                                          if (idx >= 0) setLightbox({ urls: galleryImgUrls, index: idx });
                                        }}>
                                          <img src={item.file_url} alt={item.caption || ''} loading="lazy" className="w-full h-full object-cover group-hover:opacity-90 transition-opacity" />
                                          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/20">
                                            <ZoomIn size={20} className="text-white" />
                                          </div>
                                          <button
                                            className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/50 hover:bg-[#0e1a33] flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-all"
                                            onClick={e => { e.stopPropagation(); blobDownload(item.file_url, item.file_name || 'image.webp'); }}
                                            title="개별 다운로드"
                                          >
                                            <Download size={12} />
                                          </button>
                                        </div>
                                      ) : item.file_type === 'video' ? (
                                        (() => {
                                          const info = parseVideoUrl(item.file_url);
                                          return info && info.platform !== 'direct' ? (
                                            <iframe src={info.embedUrl} className="w-full h-full" loading="lazy" allow="autoplay; fullscreen; picture-in-picture" />
                                          ) : (
                                            <video src={item.file_url} controls preload="metadata" className="w-full h-full object-cover" />
                                          );
                                        })()
                                      ) : (
                                        <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-gray-400" onClick={() => window.open(item.file_url, '_blank')}>
                                          <FileText size={24} />
                                          <p className="text-[13px] font-bold px-2 text-center truncate w-full">{item.file_name || '파일'}</p>
                                        </div>
                                      )}
                                      {item.caption && (
                                        <div className="absolute bottom-0 left-0 right-0 bg-black/50 px-2 py-1 pointer-events-none">
                                          <p className="text-[13px] text-white truncate">{item.caption}</p>
                                        </div>
                                      )}
                                      {item.week_number && (
                                        <div className="absolute top-1.5 left-1.5 bg-amber-500 text-white text-[13px] font-black px-1.5 py-0.5 rounded-md pointer-events-none">
                                          {item.week_number}주
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                              {classGalleryHasMore[cls.id] && (
                                <div className="flex justify-center">
                                  <button
                                    onClick={() => handleLoadMoreGallery(cls.id)}
                                    disabled={galleryLoadingMore === cls.id}
                                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:border-slate-900 disabled:opacity-50 text-slate-900 text-sm font-black transition-all"
                                  >
                                    {galleryLoadingMore === cls.id ? <><Loader2 size={13} className="animate-spin" /> 불러오는 중...</> : '사진 더 보기'}
                                  </button>
                                </div>
                              )}
                            </>
                          )}

                          {/* ── 학급 기록 탭 ── */}
                          {activeTab === 'setech' && (() => {
                            const setechRows = students.map(s => ({ student: s, eval: evalMap[s.id] ?? null }));
                            const doneCount = setechRows.filter(r => r.eval?.status === 'final' || r.eval?.status === 'done').length;
                            const draftCount = setechRows.filter(r => r.eval?.status === 'draft').length;
                            const emptyCount = setechRows.filter(r => !r.eval?.setech_content).length;
                            const charCounts = setechRows.map(r => (r.eval?.setech_content || '').length);
                            const avgChars = charCounts.length > 0 ? Math.round(charCounts.reduce((a, b) => a + b, 0) / charCounts.length) : 0;

                            return (
                              <>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                  {[
                                    { label: '전체 학생', value: students.length, unit: '명', icon: Users },
                                    { label: '완료', value: doneCount, unit: '명', icon: CheckCircle2 },
                                    { label: '초안/미작성', value: draftCount + emptyCount, unit: '명', icon: FileText },
                                    { label: '평균 글자수', value: avgChars, unit: '자', icon: BookOpen },
                                  ].map(({ label, value, unit, icon: Icon }) => (
                                    <div key={label} className="bg-white rounded-xl p-4 border border-slate-200">
                                      <div className="flex items-center gap-1.5 mb-1.5">
                                        <Icon size={12} className="text-gray-400" />
                                        <p className="text-[13px] font-black uppercase tracking-widest text-gray-400">{label}</p>
                                      </div>
                                      <div className="flex items-baseline gap-1">
                                        <span className="text-xl font-black text-gray-900">{value}</span>
                                        <span className="text-sm font-bold text-gray-400">{unit}</span>
                                      </div>
                                    </div>
                                  ))}
                                </div>

                                <div className="space-y-2">
                                  {setechRows.map(({ student, eval: ev }) => {
                                    const setechKey = `setech_${student.id}`;
                                    const isExpandedSetech = expandedStudents.has(setechKey);
                                    const content = ev?.setech_content || '';
                                    const hasContent = !!content;
                                    const st = statusLabelStyle(ev?.status);
                                    return (
                                      <div key={student.id} className="bg-white rounded-xl border border-gray-100 overflow-hidden">
                                        <button
                                          onClick={() => hasContent && toggleStudent(setechKey)}
                                          disabled={!hasContent}
                                          className={`w-full flex items-center gap-4 px-5 py-4 text-left transition-colors ${hasContent ? 'hover:bg-gray-50 cursor-pointer' : 'cursor-default opacity-60'}`}
                                        >
                                          <div className="w-8 h-8 rounded-full overflow-hidden shrink-0 bg-gray-100">
                                            <img src={getAvatarUrl(student)} alt={student.full_name} className="w-full h-full object-cover" />
                                          </div>
                                          <div className="flex-1 min-w-0">
                                            <p className="font-bold text-base text-gray-900">{student.full_name}</p>
                                            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                              {ev?.achievement_level && (
                                                <span className={`text-[13px] font-black px-2 py-0.5 rounded-full ${achLabel(ev.achievement_level)}`}>성취도 {ev.achievement_level}</span>
                                              )}
                                              {hasContent && <span className="text-[13px] font-bold text-gray-400">{content.length}자</span>}
                                            </div>
                                          </div>
                                          <span className={`shrink-0 text-[13px] font-black px-2.5 py-1 rounded-full border ${st.cls}`}>{st.label}</span>
                                          {hasContent && <div className="shrink-0 text-gray-400">{isExpandedSetech ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</div>}
                                        </button>
                                        {isExpandedSetech && (
                                          <div className="border-t border-gray-100 px-5 py-4 bg-gray-50/50">
                                            <p className="text-base text-gray-700 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{content}</p>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>

                                {setechRows.length === 0 && (
                                  <div className="flex flex-col items-center py-16 space-y-2">
                                    <BookOpen size={28} className="text-gray-300" />
                                    <p className="text-sm font-bold text-gray-400">등록된 학생이 없습니다</p>
                                  </div>
                                )}
                              </>
                            );
                          })()}

                          {/* ── 설문 결과 탭 ── */}
                          {activeTab === 'survey' && classSurveyIds(cls).length > 0 && (
                            <div className="space-y-8">
                              {classSurveyIds(cls).map(fid => {
                                const surveyResult = surveyDataByForm[fid];
                                return (
                                  <div key={fid} className="space-y-4">
                                    <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between gap-3">
                                      <p className="font-black text-gray-900">{surveyResult.formTitle}{surveyResult.phase === 'pre' ? ' · 사전' : surveyResult.phase === 'post' ? ' · 사후' : ''}</p>
                                      <p className="text-sm font-bold text-gray-400 shrink-0">총 {surveyResult.responseCount}명 응답</p>
                                    </div>
                                    {surveyResult.questions.map((q, i) => {
                                      const answers = surveyResult.answersByQuestion[q.id] || [];
                                      return (
                                        <div key={q.id} className="bg-white rounded-xl border border-slate-200 p-5">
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
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* 푸터 */}
                        <div className="px-6 py-3 bg-gray-50 flex items-center justify-between border-t border-gray-100">
                          <div className="flex items-center gap-2 text-sm text-gray-400">
                            <BookOpen size={12} />
                            <span>총 {students.length}명 · 기록 {students.reduce((s, st) => s + st.observations.length + st.resultGroups.length, 0)}건</span>
                          </div>
                          <a href={`/share/${cls.id}`} target="_blank" rel="noopener noreferrer"
                            className="flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:text-slate-900 transition-all">
                            <ExternalLink size={12} /> 학급 상세 페이지 →
                          </a>
                        </div>
                        </div>
                      </div>,
                      document.body
                    );
                  })()}
                </motion.div>
              )}
              </AnimatePresence>
            </motion.div>
          );
        })}
              </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 인쇄(PDF) 전용: 학급별 상세 (학생 이름 없이 학습 여정 중심) */}
      <section className="hidden print:block max-w-5xl mx-auto px-6 pt-6">
        <h2 className="text-2xl font-black text-slate-900 mb-3">학급별 상세</h2>
        {classList.map((cls: any) => {
          const st = classStudents[cls.id] || [];
          const jr = cls.show_learning_journey ? buildWeeklyJourney(cls.weekly_plan || [], st, classGallery[cls.id] || []) : [];
          const teachers = cls.teacher_name ? [cls.teacher_name] : [];
          return (
            <div key={cls.id} className="mb-6 pt-3 border-t-2 border-slate-900">
              <div className="break-inside-avoid">
                <p className="text-xl font-black text-slate-900">{cls.name}</p>
                <p className="text-base text-slate-600">
                  {[cls.schoolName, teachers.length > 0 ? `${teachers.join(', ')} 선생님` : ''].filter(Boolean).join(' · ')}
                </p>
                <p className="text-base font-bold text-slate-800 mt-1">
                  학생 {st.length || cls.studentCount || 0}명 · 결과물 {cls.resultCount ?? 0}건 · 활동 기록 {cls.obsCount ?? 0}건
                </p>
              </div>
              {jr.length === 0 ? (
                <p className="text-base text-slate-500 mt-2">등록된 {unit}별 활동이 없어요.</p>
              ) : jr.map(wk => (
                <div key={wk.week} className="break-inside-avoid flex gap-3 py-2 border-b border-slate-200">
                  <span className="shrink-0 w-14 text-base font-black" style={{ color: '#e8412c' }}>{wk.week}{unit}</span>
                  <div className="min-w-0">
                    <p className="text-base font-black text-slate-900">{wk.topic || `${wk.week}${unit} 활동`}</p>
                    <p className="text-sm text-slate-600">참여 {wk.participantCount}명 · 결과물 {wk.resultCount}건{wk.obsCount > 0 ? ` · 활동기록 ${wk.obsCount}건` : ''}</p>
                    {wk.samples.map((t, i) => <p key={i} className="text-sm text-slate-700 mt-1 pl-2 border-l-2" style={{ borderColor: '#e8412c' }}>“{t}”</p>)}
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </section>

      {/* 클래스로그 홍보 CTA */}
      <div className="max-w-5xl mx-auto px-5 sm:px-6 pt-12 pb-10 print:hidden">
        <motion.div
          initial={reduceMotion ? undefined : { opacity: 0, y: 20 }}
          whileInView={reduceMotion ? undefined : { opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-60px' }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
          className="relative overflow-hidden rounded-2xl px-5 py-6 sm:px-8 sm:py-9 text-center bg-gray-900">
          <div className="relative">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full mb-3 bg-white/10">
              <Sparkles size={12} style={{ color: theme.from }} />
              <span className="text-[13px] font-black" style={{ color: theme.from }}>클래스로그 AI</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black mb-2 tracking-tight text-white">
              이런 학급 공유 페이지, 우리 학교도 만들어볼까요?
            </h2>
            <p className="text-[15px] mb-5 text-gray-400">
              학급 관리부터 학생 결과 공유, AI 세특 작성까지 — 클래스로그 AI 하나로 끝냅니다
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 mb-5">
              {['학교·학급 그룹 관리', '학생 활동 기록 자동 정리', 'AI 세특 초안 생성'].map(item => (
                <span key={item} className="flex items-center gap-1.5 text-[13px] font-bold px-3 py-1 rounded-full bg-white/5 text-gray-300">
                  <CheckCircle2 size={13} style={{ color: theme.from }} /> {item}
                </span>
              ))}
            </div>
            <a
              href="/"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-[15px] font-black text-white transition-all active:scale-95 shadow-lg hover:brightness-110"
              style={{ background: theme.from }}
            >
              무료로 시작하기 <ArrowRight size={16} />
            </a>
          </div>
        </motion.div>
      </div>

      <footer className="text-center py-4 text-sm text-gray-300">
        클래스로그 · 학교 프로젝트 공유 페이지
      </footer>
    </div>
  );
};

export default SchoolProjectShareView;
