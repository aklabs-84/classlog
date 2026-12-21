import { createPortal } from 'react-dom';
import ShareAccessSettings from '../components/classroom/ShareAccessSettings';
import { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { supabase } from '../lib/supabase';
import { SubmissionChips, ExpandToggle, CopyButton, ImageCopyRow, PickShowcaseItems } from '../components/BoardSubmissionBits';
import { BoardSectionPosts } from '../components/board/BoardPostCards';
import {
  mergeDaySubmissions, boardMemberInfo, fetchGroupNameMap, attachGroupNames, sortBoardPosts,
  filterBoardPosts, buildBoardSections, limitSections, useBoardPaging, 
  useNow, useBoardLiveRefresh, useNewArrivals, type BoardViewMode,
} from '../lib/boardLive';
import {
  BoardNameTiles, BoardMoreButton, RecentStrip, NewArrivalToast, BoardSearchBox, BoardViewToggle, BoardSectionHeader, BoardNoMatch, BoardConnBanner, 
} from '../components/board/BoardLiveBits';
import { openFile, downloadFile } from '../lib/fileUtils';
import { resolveEffectivePlan } from '../lib/effectiveWeeklyPlan';
import { fetchOverrides, forkPlanMaterial, applyOriginUpdate, undoOriginUpdate, dismissOriginUpdate, hasOriginUpdate, type PlanMaterialRow } from '../lib/planMaterialOverride';
import SubmissionViewerModal, { getViewerKind } from '../components/classroom/SubmissionViewerModal';
import { ImageCarousel, getResultImagePublicUrls } from '../components/common/ImageCarousel';
import BoardDownloadButton from '../components/common/BoardDownloadButton';
import { motion, AnimatePresence } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import RichEditor from '../components/RichEditor';
import CodeBlock from '../components/CodeBlock';
import { useScrollLock } from '../hooks/useScrollLock';
import {
  Trash2,
  X,
  LayoutDashboard,
  Sparkles,
  Archive,
  RefreshCcw,
  AlertCircle,
  GraduationCap,
  ChevronDown,
  Users,
  BookOpen,
  Link2,
  Plus,
  ClipboardList,
  Users2,
  Layers,
  Maximize2,
  Minimize2,
  GalleryHorizontal,
  StickyNote,
  RefreshCw,
  ExternalLink,
  File,
  Loader2,
  Download,
  Headphones,
  Search,
  Upload,
  FileText,
  CheckCircle2,
  Lock,
  Unlock,
  CalendarDays,
  Clock,
  School,
  Copy,
  Check,
  Megaphone,
  Pin,
  Eye,
  EyeOff,
  NotebookPen,
  Library,
  Settings2,
  Pencil,
  Wand2,
  Cpu,
  RotateCcw,
  ArrowLeft,
  Radio,
  Smartphone,
  QrCode,
  Share2,
  Camera,
  UserCog,
} from 'lucide-react';
import { openResultFile } from '../lib/openResult';
import { useAuth, getClassLimit, getStudentLimit, countActiveClasses, isFreeCreditPlan } from '../lib/auth';
import { collectClassResultPaths, collectStudentResultPaths, removeStoragePaths, toStorageUploadError, isStorageQuotaError } from '../lib/storageCleanup';
import { validateTeacherPrompt, validateStudentGuidePrompt, generateLessonRecap } from '../lib/gemini';
import { useSearchParams, useLocation, useNavigate } from 'react-router-dom';
import { isDemoTeacher } from '../lib/demo';
import { getAiApps, type AiApp } from '../lib/aiApps';
import { linkPrimaryToolMaterials, PRIMARY_TOOL_AUTO_WEEKS } from '../lib/aiHubClassSetup';
import { setDemoTourState } from '../components/DemoTourOverlay';
import DemoModeBanner from '../components/DemoModeBanner';

import PresentationModal from '../components/PresentationModal';
import MaterialAnswersModal from '../components/MaterialAnswersModal';
import StudentMaterialPage from '../components/StudentMaterialPage';
import { mdComponents as materialMdComponents } from '../components/materialMdComponents';
import { appConfirm, appToast } from '../lib/appDialog';

const PREVIEW_ANSWERS = { load: async () => ({}), save: async () => {} };
// AnimatePresence 자식으로 쓸 수 있도록 포탈을 컴포넌트로 감쌈 (createPortal 결과는 유효한 element가 아님)
const BodyPortal = ({ children }: { children: React.ReactNode }) => createPortal(children, document.body);

const SlideModeView = lazy(() => import('../components/SlideModeView'));
import type { ActivityLink } from '../components/ActivityLinksButton';
import type { MaterialAttachment } from '../components/MaterialAttachments';
import { plainDrop } from '../hooks/useFileDrop';

// Modular Components
import ClassSelector from '../components/classroom/ClassSelector';
import UnitLabelPicker from '../components/classroom/UnitLabelPicker';
import { recommendUnit, toUnitLabel, type UnitLabel } from '../lib/unitLabel';
import { normalizePlan, isNoticeItem } from '../lib/planOrder';
import BriefingModal from '../components/classroom/BriefingModal';
import SubjectDashboard from '../components/classroom/SubjectDashboard';
import HomeroomDashboard from '../components/classroom/HomeroomDashboard';
import ClassGalleryModal from '../components/classroom/ClassGalleryModal';
import ClassroomHelperRail from '../components/classroom/ClassroomHelperRail';
import { setQuickDock, type QuickItem } from '../lib/quickDockStore';
import StudentPreviewModal from '../components/classroom/StudentPreviewModal';
import EntryModeSelect, { StudentNumberToggle, type EntryMode } from '../components/classroom/EntryModeSelect';
import LiveRosterPanel from '../components/classroom/LiveRosterPanel';
import AIInsightBanner from '../components/classroom/AIInsightBanner';
import AIReportModal from '../components/classroom/AIReportModal';
import AIChatModal from '../components/classroom/AIChatModal';
import StudentDetailDrawer from '../components/classroom/StudentDetailDrawer';
import UnitManager from '../components/classroom/UnitManager';
import AttendanceTab from '../components/classroom/AttendanceTab';
import GroupTab from '../components/classroom/GroupTab';
import AutoGradingPanel from '../components/classroom/AutoGradingPanel';
import GlobalStudentSearch from '../components/classroom/GlobalStudentSearch';
import UpgradeModal from '../components/UpgradeModal';
import SchoolProjectHub from '../components/classroom/SchoolProjectHub';
import ProjectMaterialsForTeacher from '../components/classroom/ProjectMaterialsForTeacher';
import InstructorStartGuide from '../components/classroom/InstructorStartGuide';
import ClassProjectSurveyPanel from '../components/classroom/ClassProjectSurveyPanel';
import ClassProjectQuizPanel from '../components/classroom/ClassProjectQuizPanel';
import ClassOwnSurveyPanel from '../components/classroom/ClassOwnSurveyPanel';
import ClassLiveBoardPanel from '../components/classroom/ClassLiveBoardPanel';
import ClassStudioProgressPanel, { PROGRESS_APP_TAG } from '../components/classroom/ClassStudioProgressPanel';
import { ActivityProvider, ActivityPanel, ActivityStrip, ActivityTabMark } from '../components/classroom/ActivityHub';
import { openActivities } from '../components/classroom/ShortcutRow';
import ClassroomGuideTour from '../components/classroom/ClassroomGuideTour';
import SchoolProjectModal from '../components/classroom/SchoolProjectModal';
import ImportMaterialModal, { type ImportableMaterial } from '../components/slidedeck/ImportMaterialModal';
import AiCreditCost from '../components/common/AiCreditCost';
import ClassPeriodInput, { normalizeDates } from '../components/common/ClassPeriodInput';
import { collapseObservationsByActivity } from '../lib/latestObservations';
import { DEFAULT_BREAK_GEN, SCHOOL_LEVEL_PRESETS, generateBreakTimes, type BreakGenSettings } from '../lib/breakTimes';

// ── 공지사항 내용 마크다운 렌더러 (카드 안에서 컴팩트하게 표시) ─────────────────
const announcementMdComponents: any = {
  p: ({ children }: any) => <p className="mb-2 last:mb-0 leading-relaxed text-xs font-bold text-on-surface-variant/70">{children}</p>,
  h1: ({ children }: any) => <h1 className="text-sm font-black mb-1.5 mt-2 text-on-surface">{children}</h1>,
  h2: ({ children }: any) => <h2 className="text-sm font-black mb-1.5 mt-2 text-on-surface">{children}</h2>,
  h3: ({ children }: any) => <h3 className="text-xs font-black mb-1 mt-2 text-on-surface">{children}</h3>,
  ul: ({ children }: any) => <ul className="list-disc pl-5 mb-2 space-y-0.5 text-xs">{children}</ul>,
  ol: ({ children }: any) => <ol className="list-decimal pl-5 mb-2 space-y-0.5 text-xs">{children}</ol>,
  li: ({ children }: any) => <li className="text-xs text-on-surface-variant/70">{children}</li>,
  blockquote: ({ children }: any) => (
    <blockquote className="border-l-4 border-amber-400 pl-3 italic text-on-surface-variant my-2 bg-amber-50 py-1.5 rounded-r-lg text-xs">
      {children}
    </blockquote>
  ),
  code: ({ children, className }: any) => {
    if (!className) {
      return <code className="bg-surface-container px-1.5 py-0.5 rounded text-xs font-mono text-primary">{children}</code>;
    }
    return <code className={className}>{children}</code>;
  },
  pre: ({ children }: any) => {
    const child = (Array.isArray(children) ? children[0] : children) as any;
    const className = child?.props?.className || '';
    const lang = className.replace('language-', '') || 'text';
    const code = String(child?.props?.children ?? '').replace(/\n$/, '');
    return <CodeBlock lang={lang} code={code} />;
  },
  a: ({ href, children }: any) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline hover:opacity-70">{children}</a>
  ),
  img: ({ src, alt }: any) => <img src={src} alt={alt} className="max-w-full rounded-xl my-2 shadow" />,
  hr: () => <hr className="border-amber-200 my-3" />,
  strong: ({ children }: any) => <strong className="font-black">{children}</strong>,
  table: ({ children }: any) => <div className="overflow-auto mb-2"><table className="w-full border-collapse text-xs">{children}</table></div>,
  th: ({ children }: any) => <th className="border border-surface-container px-2 py-1.5 bg-surface-container font-black text-left">{children}</th>,
  td: ({ children }: any) => <td className="border border-surface-container px-2 py-1.5">{children}</td>,
};

// TeachingTools.tsx의 category: 'learning' 도구와 동일하게 유지 (전체 모듈을 import하면 번들이 무거워져 메타데이터만 복제)
const LEARNING_TOOLS: { id: string; label: string; icon: React.ReactNode }[] = [
  { id: 'microbit-python-lab', label: '마이크로비트 파이썬 실습', icon: <Cpu size={14} /> },
];

const Classroom = () => {
  const { user, profile } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [students, setStudents] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  // 담당 반이 속한 학교 프로젝트의 수업 일정 (school_project_id → 시작·종료일)
  const [schoolSchedules, setSchoolSchedules] = useState<Record<string, { start_date: string | null; end_date: string | null }>>({});
  // student_id → { name, color }
  const [groupMap, setGroupMap] = useState<Record<string, { name: string; color: string }>>({});
  const [activeClassId, setActiveClassId] = useState<string | null>(
    searchParams.get('id') || localStorage.getItem('teacher_last_class_id')
  );
  const [classInfo, setClassInfo] = useState<any>(null);
  const unit = toUnitLabel(classInfo?.unit_label);
  const [viewerFile, setViewerFile] = useState<{ url: string; name: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [copySuccess, setCopySuccess] = useState(false);
  const [shareTeacherSuccess, setShareTeacherSuccess] = useState(false);
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [upgradeModalReason, setUpgradeModalReason] = useState<'class_limit' | 'ai_limit' | 'ai_bulk' | 'teacher_invite' | 'naiss_export' | null>(null);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [newClassData, setNewClassData] = useState({
    name: '',
    subject: '',
    class_type: 'subject',
    entry_mode: 'roster' as EntryMode,
    show_student_number: false,
    student_guide_prompt: '',
    teacher_report_prompt: '',
    weekly_plan: [{ week: 1, topic: '', url: '', requires_result: true, requires_activity: true }],
    min_obs_chars: 0,
    blocked_keywords: [] as string[],
    ai_review_enabled: !isFreeCreditPlan(profile),
    start_date: '',
    end_date: '',
    class_start_time: '',
    class_end_time: '',
    end_alarm_minutes: [] as number[],
    break_times: [] as string[],
    schedule_mode: null as 'weekday' | 'dates' | null,
    class_days_of_week: [] as number[],
    class_specific_dates: [] as string[],
    unit_label: null as UnitLabel | null,
  });
  const [updateClassData, setUpdateClassData] = useState<any>(null);
  const editUnit = toUnitLabel(updateClassData?.unit_label);
  const [breakGenNew, setBreakGenNew] = useState<BreakGenSettings>(DEFAULT_BREAK_GEN);
  const [breakGenEdit, setBreakGenEdit] = useState<BreakGenSettings>(DEFAULT_BREAK_GEN);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [activeTab, setActiveTab] = useState<'list' | 'ai' | 'units' | 'attendance' | 'board' | 'groups' | 'notice' | 'teacher_materials' | 'grading' | 'activities'>(
    (searchParams.get('tab') as 'list' | 'ai' | 'units' | 'attendance' | 'board' | 'groups' | 'notice' | 'teacher_materials' | 'grading' | 'activities') || 'list'
  );
  // 메인 탭바 클릭-드래그 가로 스크롤
  const tabBarRef = useRef<HTMLDivElement>(null);
  const teacherAddingUntil = useRef(0); // 선생님이 직접 학생을 추가하는 동안은 '입장' 토스트를 띄우지 않는다
  const tabDragState = useRef({ isDown: false, moved: false, startX: 0, scrollLeft: 0 });
  const handleTabBarMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = tabBarRef.current;
    if (!el) return;
    tabDragState.current = { isDown: true, moved: false, startX: e.pageX - el.offsetLeft, scrollLeft: el.scrollLeft };
  };
  const handleTabBarMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const state = tabDragState.current;
    const el = tabBarRef.current;
    if (!state.isDown || !el) return;
    e.preventDefault();
    const x = e.pageX - el.offsetLeft;
    const walk = x - state.startX;
    if (Math.abs(walk) > 5) state.moved = true;
    el.scrollLeft = state.scrollLeft - walk;
  };
  const endTabBarDrag = () => {
    tabDragState.current.isDown = false;
  };
  const handleTabBarWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = tabBarRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  };
  const handleTabBarClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (tabDragState.current.moved) {
      e.stopPropagation();
      e.preventDefault();
    }
  };
  // 보드 탭 state
  const [boardPosts, setBoardPosts] = useState<any[]>([]);
  const [boardLoading, setBoardLoading] = useState(false);
  const [boardConnError, setBoardConnError] = useState(false);
  const boardCountRef = useRef(0); // 지금 화면에 있는 게시물 수 (갑자기 비는 걸 막는 용도)
  const boardClassRef = useRef<string | null>(null);
  const [boardTypeFilter, setBoardTypeFilter] = useState<'all' | 'obs' | 'result'>('all');
  const [boardWeekFilter, setBoardWeekFilter] = useState<number | 'all'>('all');
  const [boardSelectedPost, setBoardSelectedPost] = useState<any | null>(null);
  // 새로 불러온 뒤에는 열려 있는 보드 상세 창도 최신 내용(대표작 지정 표시 등)으로 바꿔 준다
  useEffect(() => {
    setBoardSelectedPost((prev: any) => (prev ? (boardPosts.find(x => x.id === prev.id) || prev) : prev));
  }, [boardPosts]);
  const [boardFull, setBoardFull] = useState(false);
  useEffect(() => { setBoardFull(false); }, [boardSelectedPost?.id]);
  const [boardView, setBoardView] = useState<BoardViewMode>('all');
  const [boardSearch, setBoardSearch] = useState('');
  const paging = useBoardPaging(`${boardView}|${boardSearch}|${boardTypeFilter}|${boardWeekFilter}`);
  const boardNow = useNow();
  // 보드 탭을 보고 있을 때만 5초마다 "새 제출 있나?" 가볍게 확인 → 바뀐 때만 조용히 다시 불러오기
  useBoardLiveRefresh({
    classId: activeClassId,
    active: activeTab === 'board',
    refetch: () => { if (activeClassId) fetchBoard(activeClassId, true); },
  });
  const { freshKeys: boardFreshKeys, newCount: boardNewCount, dismiss: dismissBoardNew } = useNewArrivals(boardPosts, activeClassId);
  useEffect(() => {
    if (!boardFull) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setBoardFull(false); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [boardFull]);
  const [boardGroupModalInfo, setBoardGroupModalInfo] = useState<{ name: string; memberNames: string[] } | null>(null);
  const [isBriefingOpen, setIsBriefingOpen] = useState(false);
  const [editModalTab, setEditModalTab] = useState<'basic' | 'ai' | 'syllabus'>('basic');
  const [selectedWeekIdx, setSelectedWeekIdx] = useState(0);
  const weekTabRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const [selectedNewWeekIdx, setSelectedNewWeekIdx] = useState(0);
  const newWeekTabRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const [createModalFull, setCreateModalFull] = useState(true); // 새 학급 만들기 모달 전체화면 토글 (기본: 전체화면)
  useEffect(() => { if (isCreateModalOpen) { setCreateModalFull(true); setSelectedNewWeekIdx(0); } }, [isCreateModalOpen]);
  // 오른쪽 '설문·퀴즈·게시판'을 누르면 '수업 활동' 탭으로 이동한다
  useEffect(() => {
    const go = () => setActiveTab('activities');
    window.addEventListener('classroom-open-activities', go);
    return () => window.removeEventListener('classroom-open-activities', go);
  }, []);
  // 수업 시작 때 자동으로 열 퀴즈 후보 (학급 수정 모달에서 이 반에 만든 퀴즈 세트 목록)
  const [autoQuizOptions, setAutoQuizOptions] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => {
    const cid = updateClassData?.id;
    if (!cid || !user) { setAutoQuizOptions([]); return; }
    let cancelled = false;
    const resolved = updateClassData?.linked_class_id || cid;
    supabase.from('quiz_sets').select('id, title').eq('teacher_id', user.id).eq('class_id', resolved)
      .order('created_at', { ascending: false })
      .then(({ data }) => { if (!cancelled) setAutoQuizOptions(data || []); });
    return () => { cancelled = true; };
  }, [updateClassData?.id, updateClassData?.linked_class_id, user?.id]);
  useEffect(() => {
    if (!isCreateModalOpen || !createModalFull) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [isCreateModalOpen, createModalFull]);
  const [updateModalFull, setUpdateModalFull] = useState(false); // 학급 정보 관리 모달 전체화면 토글
  useEffect(() => { if (!isUpdateModalOpen) setUpdateModalFull(false); }, [isUpdateModalOpen]);
  // 전체화면일 때 뒤 페이지 스크롤 잠금 (이중 스크롤 방지)
  useEffect(() => {
    if (!updateModalFull) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [updateModalFull]);
  const [promptValidation, setPromptValidation] = useState<{ feasible: boolean; message: string; guide?: string } | null>(null);
  const [isValidatingPrompt, setIsValidatingPrompt] = useState(false);
  const [guideValidation, setGuideValidation] = useState<{ feasible: boolean; message: string; guide?: string } | null>(null);
  const [isValidatingGuide, setIsValidatingGuide] = useState(false);
  
  // 아카이브 관련 상태
  const [isArchiveModalOpen, setIsArchiveModalOpen] = useState(false);
  const [archivedClasses, setArchivedClasses] = useState<any[]>([]);
  const [archiveLoading, setArchiveLoading] = useState(false);
  // 아카이브 모달 내 탭: 아카이브함 / 종료된 학급
  const [archiveModalTab, setArchiveModalTab] = useState<'archived' | 'closed'>('archived');

  // 학교 프로젝트 모달
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<any>(null);

  // 담임반 연동 과목 클래스 목록
  const [linkedClasses, setLinkedClasses] = useState<any[]>([]);

  // 학교 그룹 관련 상태
  const [isSchoolModalOpen, setIsSchoolModalOpen] = useState(false);
  const [schools, setSchools] = useState<any[]>([]);
  const [schoolsLoading, setSchoolsLoading] = useState(false);
  const [newSchoolName, setNewSchoolName] = useState('');
  const [schoolCreating, setSchoolCreating] = useState(false);
  const [schoolCopiedId, setSchoolCopiedId] = useState<string | null>(null);
  const [schoolCodeCopiedId, setSchoolCodeCopiedId] = useState<string | null>(null);
  const [assigningClassId, setAssigningClassId] = useState<string | null>(null);
  const [editingSchoolId, setEditingSchoolId] = useState<string | null>(null);
  const [editingSchoolName, setEditingSchoolName] = useState('');
  const [schoolUpdating, setSchoolUpdating] = useState(false);
  const [deletingSchoolId, setDeletingSchoolId] = useState<string | null>(null);
  
  
  // 정렬 상태
  type SortKey = 'name' | 'number' | 'created_at' | 'activity_time';
  const [sortConfig, setSortConfig] = useState<{ key: SortKey, direction: 'asc' | 'desc' }>({ key: 'number', direction: 'asc' });

  // 실시간 모니터링 상태
  const [realtimeToasts, setRealtimeToasts] = useState<{id: string; msg: string}[]>([]);
  const [statsRefreshKey, setStatsRefreshKey] = useState(0);
  
  // QR 코드 모달 상태
  const [isQRModalOpen, setIsQRModalOpen] = useState(false);
  const [isTeacherShareQRModalOpen, setIsTeacherShareQRModalOpen] = useState(false);
  const [isStudentPreviewOpen, setIsStudentPreviewOpen] = useState(false);
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  // 학생 결과 제출 링크 창
  const [isSubmitLinkOpen, setIsSubmitLinkOpen] = useState(false);
  const [submitLinkBusy, setSubmitLinkBusy] = useState(false);
  const saveSubmitLink = async (patch: { submit_link_enabled?: boolean; result_review?: boolean }) => {
    if (!classInfo) return;
    setSubmitLinkBusy(true);
    const { error } = await supabase.from('classes').update(patch).eq('id', classInfo.id);
    setSubmitLinkBusy(false);
    if (error) { showToast('저장하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    setClassInfo((prev: any) => (prev ? { ...prev, ...patch } : prev));
    setClasses((prev: any[]) => prev.map(c => (c.id === classInfo.id ? { ...c, ...patch } : c)));
  };
  const [galleryPending, setGalleryPending] = useState(0);
  useEffect(() => {
    if (!activeClassId || isGalleryOpen) return;
    supabase.from('class_gallery_items').select('id', { count: 'exact', head: true })
      .eq('class_id', activeClassId).eq('review_status', 'pending')
      .then(({ count }) => setGalleryPending(count ?? 0));
  }, [activeClassId, isGalleryOpen]);

  // AI 인사이트 모달 상태
  const [isAIReportOpen, setIsAIReportOpen] = useState(false);
  const [isAIChatOpen, setIsAIChatOpen] = useState(false);
  const [aiChatFocusStudentId, setAiChatFocusStudentId] = useState<string | null>(null);

  // 학생 명단 관리 모달 상태
  const [isStudentModalOpen, setIsStudentModalOpen] = useState(false);
  const [newStudentData, setNewStudentData] = useState({ name: '', number: '' });
  const [bulkNames, setBulkNames] = useState('');
  const [registerMode, setRegisterMode] = useState<'bulk' | 'single'>('bulk');

  // 수업 자료 관리 상태
  const [isResourceModalOpen, setIsResourceModalOpen] = useState(false);
  const [classMaterials, setClassMaterials] = useState<any[]>([]);
  // 학교 프로젝트 담당 강사의 "내 수업용 복사본" — key: 원본 자료 id
  const [planOverrides, setPlanOverrides] = useState<Record<string, PlanMaterialRow>>({});
  const [overrideBusyId, setOverrideBusyId] = useState<string | null>(null);
  // 학생 페이지에 공개된 학습 도구 (class_enabled_tools) - key: tool_id
  const [enabledTools, setEnabledTools] = useState<Record<string, boolean>>({});
  // 학교 프로젝트 자료에서 자동으로 연결된 도구 (class_enabled_tools.auto_synced) - key: tool_id
  const [autoSyncedTools, setAutoSyncedTools] = useState<Record<string, boolean>>({});
  const [togglingToolId, setTogglingToolId] = useState<string | null>(null);
  // 서브클래스의 부모 weekly_plan (수업 자료실 모달에서 사용)
  const [parentWeeklyPlan, setParentWeeklyPlan] = useState<any[]>([]);
  // 이 반이 실제로 따르는 주차별 계획 (반 자신의 계획이 있으면 그것, 없으면 부모 계획)
  const effectivePlanInfo = useMemo(() => resolveEffectivePlan(classInfo, parentWeeklyPlan), [classInfo, parentWeeklyPlan]);
  const [answersMaterial, setAnswersMaterial] = useState<{ id: string; class_id: string | null; title: string; content: string; activity_urls?: ActivityLink[]; viewer_style?: string | null } | null>(null);
  const [previewMaterial, setPreviewMaterial] = useState<{ id?: string; plan_origin_id?: string | null; class_id?: string | null; title: string; content: string; weekNumber?: number; activity_urls?: ActivityLink[]; attachments?: MaterialAttachment[]; viewer_style?: string | null } | null>(null);
  const [fullscreenMaterial, setFullscreenMaterial] = useState<{ title: string; content: string; weekNumber?: number; activity_urls?: ActivityLink[]; attachments?: MaterialAttachment[] } | null>(null);
  const [slideModeMaterial, setSlideModeMaterial] = useState<{ title: string; content: string; activity_urls?: ActivityLink[]; attachments?: MaterialAttachment[] } | null>(null);
  // 발표 화면에서 "이전/다음 주차"로 바로 이동할 수 있도록 — weekly_plan 중 자료 에디터(class_materials)에
  // 연결된 주차만 모아 정렬. content는 fetchResources에서 이미 함께 불러와두므로 추가 API 호출 없이 즉시 전환 가능.
  const weekNavList = useMemo(() => {
    return effectivePlanInfo.plan
      .filter((p: any) => p.material_id)
      .map((p: any) => {
        const mat = planOverrides[p.material_id] ?? classMaterials.find((m: any) => m.id === p.material_id);
        return {
          week: p.week as number,
          title: (mat?.title as string) || `${p.week}${unit}`,
          content: (mat?.content as string) ?? null,
          activity_urls: mat?.activity_urls as ActivityLink[] | undefined,
          attachments: mat?.attachments as MaterialAttachment[] | undefined,
        };
      })
      .filter((w: any) => w.content !== null)
      .sort((a: any, b: any) => a.week - b.week);
  }, [effectivePlanInfo, classMaterials, planOverrides]);

  const handleNavigateWeek = (week: number) => {
    const target = weekNavList.find((w: any) => w.week === week);
    if (!target) return;
    setFullscreenMaterial({ title: target.title, content: target.content, weekNumber: week, activity_urls: target.activity_urls, attachments: target.attachments });
  };

  // 학급정보 수정 팝업에서 에디터 자료 선택용
  const [editingClassMaterials, setEditingClassMaterials] = useState<any[]>([]);
  const [editingClassSurveyForms, setEditingClassSurveyForms] = useState<{ id: string; title: string }[]>([]);
  // 주차별 계획에 연결할 수 있는 퀴즈 세트 / 화이트보드 (학생 자료 페이지 주차 카드에 함께 표시)
  const [editingClassQuizSets, setEditingClassQuizSets] = useState<{ id: string; title: string }[]>([]);
  const [editingClassBoards, setEditingClassBoards] = useState<{ id: string; title: string }[]>([]);
  const [materialDropdownIdx, setMaterialDropdownIdx] = useState<number | null>(null);
  // 주차별 "오늘 수업 키워드"(학생 기록 작성 가이드) — AI 초안 생성 중인 주차, 직접 입력 중인 키워드
  const [recapBusyIdx, setRecapBusyIdx] = useState<number | null>(null);
  const [recapDraft, setRecapDraft] = useState<Record<number, string>>({});
  const setRecapAt = (idx: number, recap: string[]) => {
    setUpdateClassData((prev: any) => {
      const plan = [...(prev.weekly_plan || [])];
      plan[idx] = { ...plan[idx], recap };
      return { ...prev, weekly_plan: plan };
    });
  };
  const handleGenerateRecap = async (idx: number) => {
    const item = (updateClassData.weekly_plan || [])[idx];
    if (!item?.material_id) return;
    if ((item.recap || []).length > 0 && !await appConfirm('이미 만들어 둔 키워드가 있어요.\nAI가 새로 만든 키워드로 바꿀까요?')) return;
    setRecapBusyIdx(idx);
    try {
      const { data, error } = await supabase.from('class_materials').select('content').eq('id', item.material_id).single();
      if (error || !data?.content?.trim()) throw new Error('연결된 자료의 내용을 불러오지 못했어요.');
      const keywords = await generateLessonRecap(item.topic || '', data.content, updateClassData.id);
      if (keywords.length === 0) throw new Error('키워드를 만들지 못했어요. 다시 시도해 주세요.');
      setRecapAt(idx, keywords);
    } catch (err: any) {
      showToast(err?.message || '키워드를 만들지 못했어요.');
    } finally {
      setRecapBusyIdx(null);
    }
  };
  // 일반 자료 관리 상태
  const [generalMaterials, setGeneralMaterials] = useState<any[]>([]);
  const [showAddGeneralForm, setShowAddGeneralForm] = useState(false);
  const [generalMatForm, setGeneralMatForm] = useState<{ title: string; type: 'link' | 'file'; url: string; file: File | null; weeks: number[] }>({ title: '', type: 'link', url: '', file: null, weeks: [] });
  const [generalMatUploading, setGeneralMatUploading] = useState(false);
  const [deletingGeneralMatId, setDeletingGeneralMatId] = useState<string | null>(null);
  const [editingGeneralMatId, setEditingGeneralMatId] = useState<string | null>(null);
  const [showEditorMatPicker, setShowEditorMatPicker] = useState(false);
  const [togglingEditorMatId, setTogglingEditorMatId] = useState<string | null>(null);
  const [deletingEditorMatId, setDeletingEditorMatId] = useState<string | null>(null);

  // 공지사항 상태
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [announcementLoading, setAnnouncementLoading] = useState(false);
  const [announcementForm, setAnnouncementForm] = useState({ title: '', content: '' });
  const [showAnnouncementForm, setShowAnnouncementForm] = useState(false);
  const [savingAnnouncement, setSavingAnnouncement] = useState(false);
  const [deletingAnnouncementId, setDeletingAnnouncementId] = useState<string | null>(null);
  const [pinningAnnouncementId, setPinningAnnouncementId] = useState<string | null>(null);
  const [togglingVisibilityId, setTogglingVisibilityId] = useState<string | null>(null);

  // 선생님 전용 자료 상태
  const [privateMatList, setPrivateMatList] = useState<any[]>([]);
  const [privateMatLoading, setPrivateMatLoading] = useState(false);
  const [privateMatForm, setPrivateMatForm] = useState<{ title: string; content: string; type: 'note' | 'link' | 'file' | 'material'; url: string; file: File | null; materialId: string | null }>({ title: '', content: '', type: 'note', url: '', file: null, materialId: null });
  const [showPrivateMatForm, setShowPrivateMatForm] = useState(false);
  const [savingPrivateMat, setSavingPrivateMat] = useState(false);
  const [deletingPrivateMatId, setDeletingPrivateMatId] = useState<string | null>(null);
  const [editingPrivateMatId, setEditingPrivateMatId] = useState<string | null>(null);
  const [selectedPrivateMat, setSelectedPrivateMat] = useState<any | null>(null);
  const [showMaterialPicker, setShowMaterialPicker] = useState(false);
  const [openingPrivateMatId, setOpeningPrivateMatId] = useState<string | null>(null);

  // 학생 선택 및 드로어 상태
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [detailedStudentId, setDetailedStudentId] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // 전체화면 뷰어 — body/html 스크롤 잠금
  useScrollLock(!!fullscreenMaterial || !!slideModeMaterial);

  // 토스트 알림 헬퍼
  const showToast = (msg: string) => {
    const id = Date.now().toString();
    setRealtimeToasts(prev => [...prev, { id, msg }]);
    setTimeout(() => setRealtimeToasts(prev => prev.filter(t => t.id !== id)), 4000);
  };

  const initialClassPickedRef = useRef(false);
  const hadDeepLinkRef = useRef(!!searchParams.get('student_id') || !!sessionStorage.getItem('notif_open_student'));
  useEffect(() => {
    if (user) {
      fetchClasses();
      setSelectedStudentIds([]);
    }
  }, [user]);

  // AIServiceHub 카탈로그(바이브코딩 스튜디오 등) — "학습 도구" 패널에 LEARNING_TOOLS와 함께 노출
  const [aiHubApps, setAiHubApps] = useState<AiApp[]>([]);
  useEffect(() => {
    getAiApps({ limit: 100 })
      .then(apps => setAiHubApps(apps.filter(a => a.appUrls?.[0]?.url)))
      .catch(() => setAiHubApps([]));
  }, []);

  // Cmd+K / Ctrl+K 전체 검색 단축키
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsGlobalSearchOpen(v => !v);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // activeClassId가 바뀔 때마다 URL + localStorage에 동기화 → 페이지 재진입 시 선택 클래스 복원
  useEffect(() => {
    if (activeClassId) {
      setSearchParams(prev => {
        const next = new URLSearchParams(prev);
        next.set('id', activeClassId);
        return next;
      }, { replace: true, state: location.state });
      localStorage.setItem('teacher_last_class_id', activeClassId);
    }
  }, [activeClassId]);

  // 이 반에 연결된 도구 목록은 반을 열 때 바로 가져온다 (수업 활동 탭의 진행 현황 줄이 이걸 보고 나타남)
  useEffect(() => {
    if (!activeClassId) return;
    let alive = true;
    supabase.from('class_enabled_tools').select('tool_id, is_published, auto_synced').eq('class_id', activeClassId)
      .then(({ data }) => {
        if (!alive || !data) return;
        const toolMap: Record<string, boolean> = {};
        const autoMap: Record<string, boolean> = {};
        data.forEach((t: any) => { toolMap[t.tool_id] = t.is_published; if (t.auto_synced) autoMap[t.tool_id] = true; });
        setEnabledTools(toolMap);
        setAutoSyncedTools(autoMap);
      });
    return () => { alive = false; };
  }, [activeClassId]);

  // activeTab이 바뀔 때마다 URL tab= 파라미터 동기화 → 페이지 재진입 시 탭 복원
  useEffect(() => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (activeTab === 'list') {
        next.delete('tab');
      } else {
        next.set('tab', activeTab);
      }
      return next;
    }, { replace: true, state: location.state });
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'teacher_materials' && activeClassId) {
      fetchPrivateMaterials(activeClassId);
    }
  }, [activeTab, activeClassId]);

  // 알림 바로가기: 이미 해당 클래스룸에 있는 경우 → 커스텀 이벤트로 직접 drawer 오픈
  useEffect(() => {
    const openFromStorage = () => {
      const raw = sessionStorage.getItem('notif_open_student');
      if (!raw) return;
      try {
        const { studentId } = JSON.parse(raw);
        sessionStorage.removeItem('notif_open_student');
        if (!studentId) return;
        setDetailedStudentId(studentId);
        setIsDrawerOpen(true);
      } catch (_e) {
        sessionStorage.removeItem('notif_open_student');
      }
    };

    window.addEventListener('notif_open_student', openFromStorage);
    return () => window.removeEventListener('notif_open_student', openFromStorage);
  }, []);

  // 알림 바로가기: 다른 페이지/클래스에서 navigate로 진입한 경우 → location.key 변화로 처리
  useEffect(() => {
    const raw = sessionStorage.getItem('notif_open_student');
    if (!raw) return;

    try {
      const { studentId, classId } = JSON.parse(raw);
      sessionStorage.removeItem('notif_open_student');

      if (!studentId) return;

      if (classId && classId !== activeClassId) {
        setActiveClassId(classId);
      }
      setDetailedStudentId(studentId);
      setIsDrawerOpen(true);
    } catch (_e) {
      sessionStorage.removeItem('notif_open_student');
    }
  }, [location.key]);

  // AI 코파일럿 '학급 관리' 탭에서 학급을 생성한 뒤 딥링크로 진입한 경우 → 학급 설정(수정) 모달 자동 오픈
  // (location.state는 activeClassId 동기화 useEffect의 setSearchParams(replace)로 인해 유실될 수 있어 sessionStorage 사용)
  useEffect(() => {
    const openClassSettingsId = sessionStorage.getItem('notif_open_class_settings');
    if (!openClassSettingsId) return;
    const target = classes.find(c => c.id === openClassSettingsId);
    if (!target) return;
    sessionStorage.removeItem('notif_open_class_settings');
    handleOpenEditClass(target);
  }, [classes]);

  // 알림에서 student_id URL 파라미터로 진입한 경우 (하위 호환)
  useEffect(() => {
    const studentId = searchParams.get('student_id');
    if (!studentId) return;

    const urlClassId = searchParams.get('id');
    if (urlClassId && urlClassId !== activeClassId) {
      setActiveClassId(urlClassId);
    }

    setDetailedStudentId(studentId);
    setIsDrawerOpen(true);

    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('student_id');
      return next;
    }, { replace: true, state: location.state });
  }, [searchParams.get('student_id')]);

  useEffect(() => {
    const importId = searchParams.get('importId');
    const importName = searchParams.get('name');
    if (importId && importName) {
      setNewClassData(prev => ({
        ...prev,
        name: importName,
        class_type: 'subject',
      }));
      setIsCreateModalOpen(true);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [searchParams]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isUpdateModalOpen) { setIsUpdateModalOpen(false); setEditModalTab('basic'); }
      else if (isCreateModalOpen) { setIsCreateModalOpen(false); }
      else if (isQRModalOpen) { setIsQRModalOpen(false); }
      else if (isTeacherShareQRModalOpen) { setIsTeacherShareQRModalOpen(false); }
      else if (isStudentModalOpen) { setIsStudentModalOpen(false); }
      else if (isArchiveModalOpen) { setIsArchiveModalOpen(false); }
      else if (isResourceModalOpen) { setIsResourceModalOpen(false); setShowAddGeneralForm(false); }
      else if (isSchoolModalOpen) { setIsSchoolModalOpen(false); }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isUpdateModalOpen, isCreateModalOpen, isQRModalOpen, isTeacherShareQRModalOpen, isStudentModalOpen, isArchiveModalOpen, isResourceModalOpen, isSchoolModalOpen]);

  // 서브클래스의 부모 weekly_plan 로드 (수업 자료실 모달용)
  const loadParentWeeklyPlan = async (parentClassId: string) => {
    try {
      const { data } = await supabase.from('classes').select('weekly_plan').eq('id', parentClassId).single();
      setParentWeeklyPlan(data?.weekly_plan || []);
    } catch (_e) {
      setParentWeeklyPlan([]);
    }
  };

  useEffect(() => {
    const handleClassActivation = async () => {
      if (!activeClassId) return;

      const currentLocalClass = classes.find(c => c.id === activeClassId);
      if (currentLocalClass) {
        setClassInfo(currentLocalClass);
        if (currentLocalClass.parent_class_id) {
          loadParentWeeklyPlan(currentLocalClass.parent_class_id);
        } else {
          setParentWeeklyPlan([]);
        }
        fetchStudents(activeClassId);
        loadGroupMap(activeClassId);
      } else {
        // 내 학급 목록에 없는 경우 직접 fetch
        try {
          const { data, error } = await supabase
            .from('classes')
            .select('*')
            .eq('id', activeClassId)
            .single();

          if (error) throw error;
          if (data) {
            setClassInfo(data);
            if (data.parent_class_id) {
              loadParentWeeklyPlan(data.parent_class_id);
            } else {
              setParentWeeklyPlan([]);
            }
            fetchStudents(activeClassId);
          }
        } catch (err) {
          console.error('Error fetching external class:', err);
        }
      }
    };

    handleClassActivation();
  }, [activeClassId, classes]);

  // 담임반 → 연동 과목 클래스 fetch
  useEffect(() => {
    if (!classInfo?.id || classInfo.class_type !== 'homeroom' || !classInfo.school_project_id) {
      setLinkedClasses([]);
      return;
    }
    (async () => {
      const { data } = await supabase
        .from('classes')
        .select('id, name, subject, teacher_id, assigned_teacher_id')
        .eq('school_project_id', classInfo.school_project_id)
        .not('parent_class_id', 'is', null);
      setLinkedClasses(data || []);
    })();
  }, [classInfo?.id, classInfo?.school_project_id]);

  // 실시간 모니터링 구독
  useEffect(() => {
    if (!activeClassId) return;

    const channel = supabase
      .channel(`classroom-monitor-${activeClassId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'observations'
      }, async (payload: any) => {
        const { data: studentData } = await supabase
          .from('students')
          .select('full_name, class_id')
          .eq('id', payload.new.student_id)
          .single();

        const studentName = studentData?.full_name || '학생';
        showToast(`📝 ${studentName}이(가) "${payload.new.activity_name}" 활동을 제출했습니다!`);
        fetchStudents(activeClassId);
        setStatsRefreshKey(k => k + 1);
      })
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'student_results'
      }, async (payload: any) => {
        const { data: studentData } = await supabase
          .from('students')
          .select('full_name')
          .eq('id', payload.new.student_id)
          .single();

        const studentName = studentData?.full_name || '학생';
        const title = payload.new.title || `${payload.new.week_number}${unit} 결과물`;
        showToast(`📎 ${studentName}이(가) "${title}"을(를) 제출했습니다!`);
        setStatsRefreshKey(k => k + 1);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeClassId]);

  // 학생 입장·퇴장·이름 변경 실시간 반영 (이름만 입력하고 입장하는 방식 포함). 짧게 모아서 한 번만 다시 불러온다
  useEffect(() => {
    if (!activeClassId) return;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let toastTimer: ReturnType<typeof setTimeout> | undefined;
    let joined: string[] = [];
    const scheduleRefresh = () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => fetchStudents(activeClassId), 600);
    };
    const channel = supabase
      .channel(`classroom-students-${activeClassId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'students', filter: `class_id=eq.${activeClassId}` }, (payload: any) => {
        scheduleRefresh();
        if (payload.eventType !== 'INSERT' || Date.now() < teacherAddingUntil.current) return;
        joined.push((payload.new?.full_name || '').trim() || '학생');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
          const names = joined;
          joined = [];
          showToast(names.length === 1 ? `🙋 ${names[0]} 학생이 입장했어요!` : `🙋 ${names[0]} 외 ${names.length - 1}명이 입장했어요!`);
        }, 1200);
      })
      .subscribe();
    return () => {
      clearTimeout(refreshTimer);
      clearTimeout(toastTimer);
      supabase.removeChannel(channel);
    };
  }, [activeClassId]);

  useEffect(() => {
    if (!boardSelectedPost || boardSelectedPost._type === 'obs' || !boardSelectedPost._isGroupSub) {
      setBoardGroupModalInfo(null);
      return;
    }
    const groupId = (boardSelectedPost._group || []).find((r: any) => r.group_id)?.group_id;
    const fetchGroupInfo = async () => {
      if (groupId) {
        const [{ data: groupData }, { data: members }] = await Promise.all([
          supabase.from('class_groups').select('name').eq('id', groupId).single(),
          supabase.from('class_group_members').select('student_id, students(full_name)').eq('group_id', groupId),
        ]);
        const memberNames = (members || []).map((m: any) => m.students?.full_name).filter(Boolean);
        setBoardGroupModalInfo({ name: groupData?.name || '조별 제출', memberNames });
      } else {
        setBoardGroupModalInfo({ name: '조별 제출', memberNames: [] });
      }
    };
    fetchGroupInfo();
  }, [boardSelectedPost]);

  const fetchClasses = async () => {
    try {
      setLoading(true);
      // 직접 만든 클래스 + 학교 프로젝트에서 담당으로 지정된 하위 반 클래스 모두 포함
      const { data: ownData, error } = await supabase
        .from('classes').select('*').eq('teacher_id', user?.id).eq('is_archived', false).order('created_at', { ascending: false });

      if (error) throw error;

      // assigned_teacher_id 컬럼이 아직 없을 수 있으므로 별도로 시도하고 실패 시 무시
      let assignedData: any[] = [];
      try {
        const { data: ad } = await supabase
          .from('classes').select('*').eq('assigned_teacher_id', user?.id).eq('is_archived', false).order('created_at', { ascending: false });
        assignedData = ad || [];
      } catch (_e) { /* 컬럼 미존재 시 무시 */ }

      const seen = new Set<string>();
      // 내가 사업 담당자로서 만들었을 뿐 담당 강사가 내가 아닌 프로젝트 반("전체" 껍데기 포함)은
      // 내 수업이 아니므로 클래스룸 목록에서 뺀다. 사업 관리 페이지에서 확인한다.
      const ownTeaching = (ownData || []).filter(c =>
        !(c.school_project_id || c.parent_class_id) || c.assigned_teacher_id === user?.id
      );
      const combined = [...ownTeaching, ...assignedData].filter(c => {
        if (seen.has(c.id)) return false;
        seen.add(c.id);
        return true;
      });

      // 데모 교사 계정은 여러 방문자가 동시에 공유하므로, 현재 방문자가 방금 발급받은
      // 학급(URL의 ?id=)만 보이도록 좁힌다. 그렇지 않으면 다른 방문자의 체험 학급까지 노출된다.
      const classData = isDemoTeacher(user)
        ? combined.filter(c => c.id === activeClassId)
        : combined;
      setClasses(classData);

      // 담당(하위) 반의 수업 일정은 반 자체가 아니라 소속 학교 프로젝트에 입력돼 있으므로 함께 불러온다
      const schoolIds = [...new Set(classData.filter(c => c.parent_class_id && c.school_project_id).map(c => c.school_project_id as string))];
      if (schoolIds.length > 0) {
        const { data: sch } = await supabase.from('school_projects').select('id, start_date, end_date').in('id', schoolIds);
        setSchoolSchedules(Object.fromEntries((sch || []).map((r: any) => [r.id, { start_date: r.start_date, end_date: r.end_date }])));
      }

      // 페이지를 처음 열 때만: 종료된 학급이 (주소/마지막 기억으로) 자동으로 열리지 않게 한다.
      // 알림 바로가기·데모 계정은 의도된 진입이므로 건드리지 않는다.
      const isFirstOpen = !initialClassPickedRef.current;
      initialClassPickedRef.current = true;
      if (isFirstOpen && !isDemoTeacher(user) && !hadDeepLinkRef.current && classData.length > 0) {
        const current = classData.find(c => c.id === activeClassId);
        if (!current || isClassClosed(current)) {
          const firstOpen = classData.find(c => !isClassClosed(c));
          if (firstOpen) {
            setActiveClassId(firstOpen.id);
          } else {
            setActiveClassId(null);
            setClassInfo(null);
            localStorage.removeItem('teacher_last_class_id');
            setLoading(false);
          }
          return;
        }
      }

      if (classData.length > 0) {
        if (!activeClassId) {
          // URL 파라미터도 없고 현재 선택된 것도 없으면 첫 번째 학급 선택
          setActiveClassId(classData[0].id);
        } else {
          // 이미 activeClassId가 있다면(URL에서 왔거나 기존 선택) 데이터만 갱신
          const active = classData.find(c => c.id === activeClassId);
          if (active) {
            setClassInfo(active);
          } else {
            // 만약 URL로 넘어온 ID가 유효하지 않으면 첫 번째로 폴백
            setActiveClassId(classData[0].id);
          }
          setLoading(false);
        }
      } else {
        setLoading(false);
      }
    } catch (error) {
      console.error('Error fetching classes:', error);
      setLoading(false);
    }
  };


  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    // 데모 체험 계정은 방문자마다 공유되므로, 새로 만든 학급은 자동 삭제 대상에 포함되지 않아
    // 계정에 영구적으로 쌓이게 된다. 새 학급 생성 자체를 막고 가입을 안내한다.
    if (isDemoTeacher(user)) {
      setIsCreateModalOpen(false);
      showToast('체험 계정에서는 새 학급을 만들 수 없어요. 무료로 가입하면 나만의 학급을 만들 수 있어요!');
      return;
    }
    const isSubjectRequired = newClassData.class_type === 'subject';
    if (!newClassData.name || (isSubjectRequired && !newClassData.subject) || !user) return;
    if (!newClassData.start_date || !newClassData.end_date) return;

    // 플랜별 "동시 진행 중" 클래스 수 제한 (종료한 클래스는 카운트 제외)
    const classLimit = getClassLimit(profile);
    if (isFinite(classLimit) && (await countActiveClasses(user.id)) >= classLimit) {
      setIsCreateModalOpen(false);
      setUpgradeModalReason('class_limit');
      return;
    }

    const entryCode = Math.random().toString(36).substring(2, 8).toUpperCase();

    try {
      const { data, error } = await supabase
        .from('classes')
        .insert({
          teacher_id: user.id,
          name: newClassData.name,
          subject: newClassData.class_type === 'homeroom' ? '담임' : newClassData.subject,
          class_type: newClassData.class_type,
          entry_mode: newClassData.entry_mode,
          show_student_number: !!newClassData.show_student_number,
          student_guide_prompt: newClassData.student_guide_prompt || '수업 시간에 배운 내용과 본인의 활동 역할을 구체적으로 작성하세요. 단답형이나 단순 감상평은 지양해 주세요. 의미없이 반복되는 문장이나 맥락상 전혀 이해 할 수 없는 아무 의미없는 내용을 작성하는 것도 지양해 주세요. 글의 일부에라도 같은 글자·자음·모음이 의미 없이 반복되는 부분이 있다면, 앞부분에 정상적인 내용이 있더라도 반드시 반려 처리해 주세요.',
          teacher_report_prompt: newClassData.teacher_report_prompt || '교육부 기재 요령을 준수하여 사실 기반의 객관적인 문체(~함, ~임)로 작성해줘. 학생의 개별적인 성취가 잘 드러나야 해.',
          min_obs_chars: newClassData.min_obs_chars || 0,
          blocked_keywords: newClassData.blocked_keywords || [],
          ai_review_enabled: newClassData.ai_review_enabled ?? !isFreeCreditPlan(profile),
          weekly_plan: newClassData.weekly_plan.filter((item: any) => item.topic.trim()),
          entry_code: entryCode,
          start_date: newClassData.start_date || null,
          end_date: newClassData.end_date || null,
          class_start_time: newClassData.class_start_time || null,
          class_end_time: newClassData.class_end_time || null,
          end_alarm_minutes: newClassData.end_alarm_minutes || [],
          break_times: (newClassData.break_times || []).filter((t) => t),
          schedule_mode: newClassData.schedule_mode,
          class_days_of_week: newClassData.class_days_of_week || [],
          class_specific_dates: (newClassData.class_specific_dates || []).filter((d) => d),
          unit_label: newClassData.unit_label ?? recommendUnit(newClassData),
        })
        .select()
        .single();

      if (error) throw error;

      setIsCreateModalOpen(false);
      setNewClassData({
        name: '',
        subject: '',
        class_type: 'subject',
        entry_mode: 'roster' as EntryMode,
        show_student_number: false,
        student_guide_prompt: '',
        teacher_report_prompt: '',
        weekly_plan: [{ week: 1, topic: '', url: '', requires_result: true, requires_activity: true }],
        min_obs_chars: 0,
        blocked_keywords: [],
        ai_review_enabled: !isFreeCreditPlan(profile),
        start_date: '',
        end_date: '',
        class_start_time: '',
        class_end_time: '',
        end_alarm_minutes: [],
        break_times: [],
        schedule_mode: null,
        class_days_of_week: [],
        class_specific_dates: [],
        unit_label: null,
      });
      await fetchClasses();
      if (data) setActiveClassId(data.id);
      showToast("학급이 성공적으로 생성되었습니다. ✨");
    } catch (error: any) {
      console.error('Error creating class:', error);
      if (typeof error?.message === 'string' && error.message.includes('CLASS_LIMIT_EXCEEDED')) {
        setUpgradeModalReason('class_limit');
      } else {
        showToast("학급 생성 중 오류가 발생했습니다.");
      }
    }
  };

  const handleUpdateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    const isSubjectRequired = updateClassData?.class_type === 'subject';
    if (!updateClassData?.name || (isSubjectRequired && !updateClassData?.subject) || !user) return;

    // 하위 클래스에 공통 적용할 설정값
    const sharedSettings = {
      student_guide_prompt: updateClassData.student_guide_prompt,
      teacher_report_prompt: updateClassData.teacher_report_prompt,
      min_obs_chars: updateClassData.min_obs_chars || 0,
      blocked_keywords: updateClassData.blocked_keywords || [],
      ai_review_enabled: updateClassData.ai_review_enabled ?? true,
      show_learning_journey: updateClassData.show_learning_journey ?? true,
      show_attendance_summary: updateClassData.show_attendance_summary ?? true,
      start_date: updateClassData.start_date || null,
      end_date: updateClassData.end_date || null,
      is_closed: updateClassData.is_closed ?? false,
      class_start_time: updateClassData.class_start_time || null,
      class_end_time: updateClassData.class_end_time || null,
      end_alarm_minutes: updateClassData.end_alarm_minutes || [],
      break_times: (updateClassData.break_times || []).filter((t: string) => t),
      schedule_mode: updateClassData.schedule_mode || null,
      class_days_of_week: updateClassData.class_days_of_week || [],
      class_specific_dates: (updateClassData.class_specific_dates || []).filter((d: string) => d),
      unit_label: toUnitLabel(updateClassData.unit_label),
    };

    try {
      const { error } = await supabase
        .from('classes')
        .update({
          name: updateClassData.name,
          subject: updateClassData.subject,
          weekly_plan: updateClassData.weekly_plan || [],
          shared_survey_form_id: updateClassData.shared_survey_form_id || null,
          entry_mode: updateClassData.entry_mode || 'roster',
          show_student_number: !!updateClassData.show_student_number,
          auto_quiz_set_id: updateClassData.auto_quiz_set_id || null,
          // 현장 명단 모드로 새로 바꾸거나, 선생님이 "입장 방식 바꾸기"/"전체 취소"로 직접 다시 연 경우에만 수락 상태를 처음으로 되돌림
          // (일반 학급 수정 저장은 수업 중 학생 화면을 바꾸지 않도록 건드리지 않음)
          ...(updateClassData.entry_mode === 'live_roster' && (
            classes.find((c: any) => c.id === updateClassData.id)?.entry_mode !== 'live_roster'
            || updateClassData._reopenLiveRoster
          ) ? { live_roster_accepted: false } : {}),
          ...sharedSettings,
        })
        .eq('id', updateClassData.id);

      if (error) throw error;

      // 클래스명이 바뀌었으면 협업보드 세션 class_name도 동기화
      await supabase.from('class_board_sessions')
        .update({ class_name: updateClassData.name })
        .eq('class_id', updateClassData.id);

      // 학교 프로젝트 부모 클래스이면 하위 클래스 전체에 공통 설정 cascade
      if (updateClassData.school_project_id && !updateClassData.parent_class_id) {
        // 하위 반이 따로 정한 수업일·수업 시간이 덮어써지지 않게 제외 (전체 반에 값이 있을 때만 시간 복사)
        const { schedule_mode: _sm, class_specific_dates: _sd, ...cascade } = sharedSettings as any;
        if (!cascade.class_start_time) {
          delete cascade.class_start_time; delete cascade.class_end_time; delete cascade.end_alarm_minutes; delete cascade.break_times;
        }
        await supabase.from('classes').update(cascade).eq('parent_class_id', updateClassData.id);
      }

      setIsUpdateModalOpen(false);
      setUpdateClassData(null);
      setEditingClassMaterials([]);
      setMaterialDropdownIdx(null);
      await fetchClasses();
      showToast("학급 정보가 성공적으로 수정되었습니다. 💾");
    } catch (error: any) {
      console.error('Error updating class:', error);
      if (String(error?.message || '').includes('CLASS_LIMIT_EXCEEDED')) {
        setIsUpdateModalOpen(false);
        setUpgradeModalReason('class_limit');
        return;
      }
      showToast("학급 수정 중 오류가 발생했습니다.");
    }
  };

  // 오늘 날짜(YYYY-MM-DD) 및 학급 종료 여부(수동 종료 또는 종료일 경과) 판정
  const getTodayStr = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  };
  const isClassClosed = (c: any) => !!c.is_closed || (!!c.end_date && c.end_date < getTodayStr());

  // 학급 설정(수정) 모달 열기 — ClassSelector와 종료된 학급 탭에서 공용으로 사용
  // 입장 방식을 다시 고르기 위해 여는 경우: 저장하면 현장 입력을 처음 상태로 되돌린다
  const handleReopenEntryMode = (c: any) => handleOpenEditClass({ ...c, _reopenLiveRoster: true });

  const handleOpenEditClass = async (c: any) => {
    setUpdateClassData(c);
    if (c.parent_class_id) setEditModalTab('basic');
    setBreakGenEdit(DEFAULT_BREAK_GEN);
    setUpdateModalFull(true); // 열 때 바로 전체화면 (우측 토글로 작게 보기 가능)
    setIsUpdateModalOpen(true);
    setMaterialDropdownIdx(null);
    setIsArchiveModalOpen(false);
    const { data } = await supabase
      .from('class_materials')
      .select('id, week_number, title')
      .eq('class_id', c.id)
      .order('week_number', { ascending: true });
    setEditingClassMaterials(data || []);
    const { data: forms } = await supabase
      .from('survey_forms')
      .select('id, title')
      .eq('class_id', c.id)
      .order('created_at', { ascending: false });
    setEditingClassSurveyForms(forms || []);
    // 연동 학급이면 원본 담임 학급 기준으로 퀴즈·보드가 저장되어 있음
    const quizBoardClassId = c.linked_class_id || c.id;
    const { data: quizSets } = await supabase
      .from('quiz_sets')
      .select('id, title')
      .eq('class_id', quizBoardClassId)
      .order('created_at', { ascending: false });
    setEditingClassQuizSets(quizSets || []);
    const { data: boards } = await supabase
      .from('whiteboards')
      .select('id, title')
      .eq('class_id', quizBoardClassId)
      .is('session_id', null)
      .is('archived_at', null)
      .order('created_at', { ascending: false });
    setEditingClassBoards(boards || []);
  };

  const handleToggleClassClosed = async (classId: string, currentIsClosed: boolean) => {
    const newState = !currentIsClosed;
    const msg = newState
      ? '수업을 종료하면 학생들은 활동기록 작성과 결과 제출을 할 수 없습니다. 수업을 종료하시겠습니까?'
      : '수업을 다시 진행 중으로 변경하시겠습니까?';
    if (!await appConfirm(msg)) return;
    try {
      const { error } = await supabase.from('classes').update({ is_closed: newState }).eq('id', classId);
      if (error) throw error;
      await fetchClasses();
      showToast(newState ? '수업이 종료되었습니다.' : '수업이 재개되었습니다.');
    } catch (e: any) {
      if (String(e?.message || '').includes('CLASS_LIMIT_EXCEEDED')) {
        setUpgradeModalReason('class_limit');
        return;
      }
      showToast('상태 변경 중 오류가 발생했습니다.');
    }
  };

  const handleDeleteClass = async (id: string) => {
    if (!await appConfirm('정말 이 학급을 삭제하시겠습니까? 삭제된 학급은 아카이브함으로 이동하며, 언제든지 복원할 수 있습니다.')) return;
    
    try {
      const { error } = await supabase
        .from('classes')
        .update({ is_archived: true })
        .eq('id', id);

      if (error) throw error;
      
      showToast("학급이 아카이브함으로 이동되었습니다. 📦");
      
      // 만약 삭제한 학급이 현재 활성화된 학급이면 다른 학급으로 전환
      if (id === activeClassId) {
        const remainingClasses = classes.filter(c => c.id !== id);
        if (remainingClasses.length > 0) {
          setActiveClassId(remainingClasses[0].id);
        } else {
          setActiveClassId(null);
          setClassInfo(null);
          setStudents([]);
        }
      }
      
      await fetchClasses();
    } catch (error) {
      console.error('Error deleting class:', error);
      showToast("학급 삭제 중 오류가 발생했습니다.");
    }
  };

  const fetchArchivedClasses = async () => {
    try {
      setArchiveLoading(true);
      const { data, error } = await supabase
        .from('classes')
        .select('*')
        .eq('teacher_id', user?.id)
        .eq('is_archived', true)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setArchivedClasses(data || []);
    } catch (error) {
      console.error('Error fetching archived classes:', error);
    } finally {
      setArchiveLoading(false);
    }
  };

  const handleRestoreClass = async (id: string) => {
    try {
      const { error } = await supabase
        .from('classes')
        .update({ is_archived: false })
        .eq('id', id);

      if (error) throw error;
      
      showToast("학급이 복원되었습니다. ✨");
      await fetchArchivedClasses();
      await fetchClasses();
    } catch (error: any) {
      console.error('Error restoring class:', error);
      if (String(error?.message || '').includes('CLASS_LIMIT_EXCEEDED')) {
        setUpgradeModalReason('class_limit');
        return;
      }
      showToast("학급 복원 중 오류가 발생했습니다.");
    }
  };

  const handlePermanentDelete = async (id: string, name: string) => {
    if (!await appConfirm(`"${name}" 학급을 영구적으로 삭제하시겠습니까? 이 작업은 되돌릴 수 없으며 모든 관련 데이터(학생, 기록 등)가 사라질 수 있습니다.`)) return;
    
    try {
      const filePaths = await collectClassResultPaths(id);
      const { error } = await supabase
        .from('classes')
        .delete()
        .eq('id', id);

      if (error) throw error;
      await removeStoragePaths(filePaths);

      showToast("학급이 영구적으로 삭제되었습니다.");
      await fetchArchivedClasses();
    } catch (error) {
      console.error('Error permanent deleting class:', error);
      showToast("영구 삭제 중 오류가 발생했습니다.");
    }
  };

  const handleExportCSV = () => {
    if (students.length === 0) return;
    const headers = ['이름', '번호', '태그', '최근 활동', '기록 시간'];
    const rows = students.map(s => [s.name, s.number, s.tag, s.activity, s.time]);
    const csvContent = ['\uFEFF' + headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${classInfo?.name || '학급'}_명단.csv`;
    link.click();
  };

  const loadGroupMap = async (classId: string) => {
    const { data: groups } = await supabase
      .from('class_groups')
      .select('id, name, color')
      .eq('class_id', classId)
      .eq('is_archived', false);
    if (!groups || groups.length === 0) { setGroupMap({}); return; }

    const { data: members } = await supabase
      .from('class_group_members')
      .select('group_id, student_id')
      .in('group_id', groups.map((g: any) => g.id));

    const map: Record<string, { name: string; color: string }> = {};
    (members || []).forEach((m: any) => {
      const g = groups.find((g: any) => g.id === m.group_id);
      if (g) map[m.student_id] = { name: g.name, color: g.color };
    });
    setGroupMap(map);
  };

  const [tempList, setTempList] = useState<{ id: string; name: string }[]>([]);

  const fetchStudents = async (classId: string) => {
    if (!classInfo) setLoading(true);

    const targetClassId = classId;

    try {
      // 1. 학생 명단 조회
      let query = supabase
        .from('students')
        .select(`
          id,
          full_name,
          student_number,
          tag,
          avatar_url,
          created_at,
          memo,
          pin,
          registered_via,
          observations(id, student_id, content, activity_name, created_at, teacher_id, status, is_student_record),
          reports(is_published)
        `)
        .eq('class_id', targetClassId);

      const { data, error } = await query.order('full_name');

      if (error) throw error;

      // 선생님(임시 참여자)으로 분류된 칸은 일반 조회에서 숨겨져 있어 전용 함수로 따로 가져온다
      const { data: tempRows } = await supabase.rpc('list_temp_participants', { p_class_id: targetClassId });
      setTempList(((tempRows as any[]) || []).map(r => ({ id: r.id, name: r.full_name })));
      // 학생별 마지막 입장 시각 (목록 불러올 때 1번만, 추가 폴링 없음)
      const { data: entryRows } = await supabase.rpc('class_entry_status', { p_class_id: targetClassId });
      const entryMap: Record<string, number> = {};
      ((entryRows as any[]) || []).forEach(r => { entryMap[r.student_id] = new Date(r.last_entry).getTime(); });

      if (data) {
        const formattedStudents = data.map(s => {
          const latestObs = s.observations && s.observations.length > 0 
            ? [...s.observations].sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0]
            : null;
          
          const report = s.reports && s.reports.length > 0 ? s.reports[0] : null;

          return {
            id: s.id,
            name: s.full_name,
            number: s.student_number || '-',
            tag: s.tag === '일반' ? '학생' : (s.tag || '학생'),
            memo: s.memo || '',
            pin: s.pin || null,
            pending: s.registered_via === 'assistant_pending',
            isTeacher: s.registered_via === 'teacher',
            lastEntry: entryMap[s.id] || null,
            avatar: s.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(s.full_name)}&background=random`,
            activity: latestObs ? latestObs.activity_name : '기록 없음',
            time: latestObs ? new Date(latestObs.created_at).toLocaleDateString('ko-KR') : '-',
            status: report ? (report.is_published ? '발행됨' : '초안 완료') : (s.observations && s.observations.length > 0 ? '기록 제출됨' : '미작성'),
            created_at: new Date(s.created_at).getTime(),
            activity_time: latestObs ? new Date(latestObs.created_at).getTime() : 0,
            all_observations: s.observations || [],
            // teacher_id 필터: 다른 선생님(예: 담임)의 pending 기록이 과목선생님 승인 대기 카운트에 포함되지 않도록
            pending_obs_ids: (s.observations || []).filter((o: any) => o.status === 'pending' && o.teacher_id === user?.id).map((o: any) => o.id),
            // 반려→재제출이 쌓이므로 같은 활동은 마지막 제출만 보고 반려 여부 판단
            has_rejected: collapseObservationsByActivity(s.observations || []).latest.some((o: any) => o.status === 'rejected')
          };
        });
        setStudents(formattedStudents);
      }
    } catch (error) {
      console.error('Error fetching students:', error);
    } finally {
      setLoading(false);
    }
  };


  const handleCopyLink = () => {
    if (classInfo?.entry_code) {
      const url = `${window.location.origin}/classroom-entry?code=${classInfo.entry_code}`;
      navigator.clipboard.writeText(url);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
      showToast('🔗 학생 입장 링크가 복사되었습니다.');
    }
  };

  // 담당 선생님은 로그인 상태로 열면 명단·PIN 없이 바로 학생 페이지로 입장된다
  // 도우미 칸 "바로가기": 입장 코드 창을 열고 코드를 복사해 둔다
  const handleShowEntryCode = () => {
    if (!classInfo) return;
    setIsQRModalOpen(true);
    const code = classInfo.entry_code;
    if (!code) return;
    const done = () => showToast(`✅ 입장 코드 ${code} 가 복사됐어요`);
    const fallback = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = code; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) done(); else showToast('입장 코드를 복사하지 못했어요. 화면의 코드를 직접 복사해 주세요');
      } catch { showToast('입장 코드를 복사하지 못했어요. 화면의 코드를 직접 복사해 주세요'); }
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(done, fallback); else fallback();
  };

  // "수업 시작하기" 단계 표시는 이 브라우저에만 기억한다 (출석 체크로 이동했을 때)
  const lessonKey = `classroom_lesson_started_${activeClassId || ''}`;
  const [lessonStarted, setLessonStarted] = useState(false);
  useEffect(() => {
    try { setLessonStarted(localStorage.getItem(lessonKey) === '1'); } catch { setLessonStarted(false); }
  }, [lessonKey]);
  const markLessonStarted = () => {
    setLessonStarted(true);
    try { localStorage.setItem(lessonKey, '1'); } catch { /* 저장 못 해도 화면은 정상 */ }
  };

  // 바로가기 버튼(전역)에 이 클래스룸의 전체 메뉴를 맡긴다. (전체 명단 탭에서도 보임)
  useEffect(() => {
    if (!classInfo) { setQuickDock({ items: null, hidden: false }); return; }
    setQuickDock({
      hidden: false,
      items: [
        activeTab !== 'activities' && { key: 'acts', label: '설문·퀴즈·게시판', icon: Radio, run: openActivities },
        { key: 'preview', label: '학생 화면 미리보기', icon: Smartphone, run: () => setIsStudentPreviewOpen(true) },
        classInfo.school_project_id && classInfo.entry_code && { key: 'submit', label: '학생 결과 제출 링크', icon: Share2, run: () => setIsSubmitLinkOpen(true) },
        classInfo.class_type !== 'homeroom' && { key: 'qr', label: '학생 입장 코드 확인', icon: QrCode, run: handleShowEntryCode },
        { key: 'res', label: '수업 자료실', icon: BookOpen, run: () => { if (activeClassId) fetchResources(activeClassId); setIsResourceModalOpen(true); } },
        classInfo.entry_code && { key: 'page', label: '학생 페이지 이동', icon: ExternalLink, run: handleOpenStudentPage },
        { key: 'share', label: '교사용 결과 공유', icon: Share2, run: () => setIsTeacherShareQRModalOpen(true) },
        classInfo.class_type !== 'homeroom' && user && { key: 'gallery', label: '수업 사진·동의', icon: Camera, run: () => setIsGalleryOpen(true), badge: galleryPending },
        classInfo.class_type !== 'homeroom' && { key: 'export', label: '내보내기', icon: Download, run: handleExportCSV },
      ].filter(Boolean) as QuickItem[],
    });
  });
  useEffect(() => () => setQuickDock({ items: null, hidden: false }), []);

  const handleOpenStudentPage = () => {
    if (!classInfo?.entry_code) return;
    window.open(`${window.location.origin}/classroom-entry?code=${classInfo.entry_code}`, '_blank', 'noopener');
  };

  const handleShareTeacher = () => {
    if (!activeClassId) return;
    const url = `${window.location.origin}/share/${activeClassId}`;
    navigator.clipboard.writeText(url);
    setShareTeacherSuccess(true);
    setTimeout(() => setShareTeacherSuccess(false), 2000);
    showToast('📋 학교 선생님 공유 링크가 복사되었습니다.');
  };

  const fetchSchools = async () => {
    if (!user) return;
    setSchoolsLoading(true);
    try {
      const { data } = await supabase
        .from('schools')
        .select('id, name, entry_code, share_enabled, share_require_code, share_mask_names, created_at')
        .eq('teacher_id', user.id)
        .order('created_at', { ascending: false });
      setSchools(data || []);
    } finally {
      setSchoolsLoading(false);
    }
  };

  const handleCreateSchool = async () => {
    if (!newSchoolName.trim() || !user) return;
    setSchoolCreating(true);
    try {
      const entryCode = Math.random().toString(36).substring(2, 8).toUpperCase();
      const { data, error } = await supabase
        .from('schools')
        .insert({ name: newSchoolName.trim(), teacher_id: user.id, entry_code: entryCode })
        .select()
        .single();
      if (error) throw error;
      setNewSchoolName('');
      setSchools(prev => [data, ...prev]);
      showToast(`🏫 "${data.name}" 학교 그룹이 생성되었습니다.`);
    } catch (err: any) {
      showToast('학교 그룹 생성 중 오류가 발생했습니다.');
    } finally {
      setSchoolCreating(false);
    }
  };

  const handleAssignClassToSchool = async (classId: string, schoolId: string | null) => {
    setAssigningClassId(classId);
    try {
      const { error } = await supabase
        .from('classes')
        .update({ school_id: schoolId })
        .eq('id', classId);
      if (error) throw error;
      setClasses(prev => prev.map(c => c.id === classId ? { ...c, school_id: schoolId } : c));
      showToast(schoolId ? '✅ 학급이 학교 그룹에 배정되었습니다.' : '✅ 학교 그룹 배정이 해제되었습니다.');
    } catch (err) {
      showToast('배정 중 오류가 발생했습니다.');
    } finally {
      setAssigningClassId(null);
    }
  };

  const handleCopySchoolLink = (schoolId: string) => {
    const url = `${window.location.origin}/school-share/${schoolId}`;
    navigator.clipboard.writeText(url);
    setSchoolCopiedId(schoolId);
    setTimeout(() => setSchoolCopiedId(null), 2000);
    showToast('🏫 학교 전체 공유 링크가 복사되었습니다.');
  };

  const handleCopySchoolCode = (schoolId: string, code: string) => {
    navigator.clipboard.writeText(code);
    setSchoolCodeCopiedId(schoolId);
    setTimeout(() => setSchoolCodeCopiedId(null), 2000);
    showToast('입장코드가 복사되었습니다.');
  };

  const handleUpdateSchool = async (schoolId: string) => {
    if (!editingSchoolName.trim()) return;
    setSchoolUpdating(true);
    try {
      const { error } = await supabase
        .from('schools')
        .update({ name: editingSchoolName.trim() })
        .eq('id', schoolId);
      if (error) throw error;
      setSchools(prev => prev.map(s => s.id === schoolId ? { ...s, name: editingSchoolName.trim() } : s));
      setEditingSchoolId(null);
      showToast('✅ 학교 이름이 수정되었습니다.');
    } catch (_e) {
      showToast('수정 중 오류가 발생했습니다.');
    } finally {
      setSchoolUpdating(false);
    }
  };

  const handleDeleteSchool = async (schoolId: string, schoolName: string) => {
    if (!await appConfirm(`"${schoolName}" 학교 그룹을 삭제할까요?\n배정된 학급은 그룹에서 해제되지만 삭제되지는 않습니다.`)) return;
    setDeletingSchoolId(schoolId);
    try {
      const { error } = await supabase.from('schools').delete().eq('id', schoolId);
      if (error) throw error;
      setSchools(prev => prev.filter(s => s.id !== schoolId));
      setClasses(prev => prev.map(c => c.school_id === schoolId ? { ...c, school_id: null } : c));
      showToast('🗑️ 학교 그룹이 삭제되었습니다.');
    } catch (_e) {
      showToast('삭제 중 오류가 발생했습니다.');
    } finally {
      setDeletingSchoolId(null);
    }
  };

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClassId || !newStudentData.name) return;

    // 플랜별 학생 수 제한 체크
    const studentLimit = getStudentLimit(profile);
    if (realStudents.length >= studentLimit) {
      appToast(`한 클래스에는 최대 ${studentLimit}명까지 등록할 수 있습니다.\n학급 규모가 더 크다면 클래스를 나누어 등록해 주세요.`);
      return;
    }

    // 동명 학생 중복 등록 경고
    const trimmedName = newStudentData.name.trim();
    const isDuplicateName = students.some(s => (s.full_name || '').trim() === trimmedName);
    if (isDuplicateName) {
      const proceed = await appConfirm(`'${trimmedName}' 학생이 이미 이 반에 등록되어 있어요.\n그래도 추가하시겠어요?`);
      if (!proceed) return;
    }

    try {
      teacherAddingUntil.current = Date.now() + 5000;
      const { error } = await supabase
        .from('students')
        .insert({
          class_id: activeClassId,
          full_name: newStudentData.name,
          student_number: newStudentData.number.trim() || null,
          tag: '학생'
        });

      if (error) throw error;
      setNewStudentData({ name: '', number: '' });
      fetchStudents(activeClassId);
    } catch (err: any) {
      console.error('Error adding student:', err);
      if (typeof err?.message === 'string' && err.message.includes('STUDENT_LIMIT_EXCEEDED')) {
        appToast(`한 클래스에는 최대 ${studentLimit}명까지 등록할 수 있습니다.\n학급 규모가 더 크다면 클래스를 나누어 등록해 주세요.`);
      }
    }
  };

  const handleEditStudent = async (id: string, number: string, name: string) => {
    if (!activeClassId) return;
    try {
      const { error } = await supabase
        .from('students')
        .update({ student_number: number || null, full_name: name })
        .eq('id', id);
      if (error) throw error;
      fetchStudents(activeClassId);
    } catch (err) {
      console.error('Error editing student:', err);
    }
  };

  const handleBulkRegister = async () => {
    if (!activeClassId || !bulkNames.trim()) return;

    const names = bulkNames.split('\n')
      .map(n => n.trim())
      .filter(n => n.length > 0);

    if (names.length === 0) return;

    // 플랜별 학생 수 제한 체크 (일괄 등록 포함)
    const studentLimit = getStudentLimit(profile);
    const realCount = students.filter((st: any) => !st.isTeacher).length;
    if (realCount + names.length > studentLimit) {
      const remaining = Math.max(0, studentLimit - realCount);
      appToast(`한 클래스에는 최대 ${studentLimit}명까지 등록할 수 있습니다.\n현재 ${realCount}명 등록 중 — ${remaining}명만 추가 가능합니다.\n학급 규모가 더 크다면 클래스를 나누어 등록해 주세요.`);
      return;
    }

    try {
      const newStudents = names.map(rawText => {
        let name = rawText;
        let number = null;
        const match = rawText.match(/(\d+)번?/);
        if (match) {
          number = match[1];
          name = rawText.replace(match[0], '').trim();
          name = name.replace(/^[\s.\-]+|[\s.\-]+$/g, '');
        }

        return {
          class_id: activeClassId,
          full_name: name,
          student_number: number,
          tag: '학생'
        };
      });

      // 동명 학생 중복 등록 경고 (기존 등록 학생 + 이번 배치 내부)
      const existingNames = new Set(students.map(s => (s.full_name || '').trim()));
      const seenInBatch = new Set<string>();
      const duplicateNames = new Set<string>();
      for (const s of newStudents) {
        const n = (s.full_name || '').trim();
        if (existingNames.has(n) || seenInBatch.has(n)) {
          duplicateNames.add(n);
        }
        seenInBatch.add(n);
      }
      if (duplicateNames.size > 0) {
        const proceed = await appConfirm(`같은 이름이 중복돼요: ${Array.from(duplicateNames).join(', ')}\n그래도 등록하시겠어요?`);
        if (!proceed) return;
      }

      teacherAddingUntil.current = Date.now() + 5000;
      const { error } = await supabase.from('students').insert(newStudents);
      if (error) throw error;

      setBulkNames('');
      setIsStudentModalOpen(false);
      fetchStudents(activeClassId);
    } catch (err: any) {
      console.error('Error bulk registering students:', err);
      if (typeof err?.message === 'string' && err.message.includes('STUDENT_LIMIT_EXCEEDED')) {
        appToast(`한 클래스에는 최대 ${studentLimit}명까지 등록할 수 있습니다.\n학급 규모가 더 크다면 클래스를 나누어 등록해 주세요.`);
      }
    }
  };

  const handleSelectStudent = (id: string) => {
    setSelectedStudentIds(prev => 
      prev.includes(id) ? prev.filter(studentId => studentId !== id) : [...prev, id]
    );
  };

  const handleSelectAll = (isSelect: boolean) => {
    if (isSelect) {
      setSelectedStudentIds(students.filter((st: any) => !st.isTeacher).map(s => s.id));
    } else {
      setSelectedStudentIds([]);
    }
  };

  const handleBulkApprove = async () => {
    const pendingIds = students.flatMap(s => s.pending_obs_ids || []);
    if (pendingIds.length === 0) {
      showToast('승인 대기 중인 활동 기록이 없습니다.');
      return;
    }
    if (!await appConfirm(`이 반의 승인 대기 기록 ${pendingIds.length}건을 모두 승인하시겠습니까?`)) return;

    try {
      const { error } = await supabase
        .from('observations')
        .update({ status: 'approved' })
        .in('id', pendingIds);

      if (error) throw error;

      setStudents(prev => prev.map(s => ({
        ...s,
        pending_obs_ids: [],
        all_observations: s.all_observations.map((o: any) =>
          s.pending_obs_ids?.includes(o.id) ? { ...o, status: 'approved' } : o
        )
      })));

      showToast(`✅ ${pendingIds.length}건 일괄 승인 완료!`);
    } catch (err) {
      console.error(err);
      showToast('일괄 승인 중 오류가 발생했습니다.');
    }
  };

  const handleBulkMarkTeacher = async () => {
    const ids = [...selectedStudentIds];
    if (ids.length === 0) return;
    if (!await appConfirm(`선택한 ${ids.length}명을 선생님(임시 참여자)으로 분류할까요?\n학생 수·출석·조 편성·결과 공유에서 빠지고, 목록 아래 "선생님" 칸으로 옮겨져요. 언제든 되돌릴 수 있어요.`)) return;
    const results = await Promise.all(ids.map(id => supabase.rpc('set_student_teacher_flag', { p_student_id: id, p_is_teacher: true })));
    const failed = results.filter(r => r.error).length;
    showToast(failed ? `${ids.length - failed}명 분류, ${failed}명은 실패했어요.` : `${ids.length}명을 선생님(임시 참여자)으로 분류했어요.`);
    setSelectedStudentIds([]);
    fetchStudents(activeClassId!);
  };

  const handleBulkDelete = async () => {
    const count = selectedStudentIds.length;
    if (count === 0) return;
    if (!await appConfirm(`선택한 ${count}명의 학생 정보를 모두 삭제하시겠습니까? 기록된 모든 데이터가 영구적으로 사라집니다.`)) return;

    try {
      const filePaths = await collectStudentResultPaths(selectedStudentIds);
      const { error } = await supabase
        .from('students')
        .delete()
        .in('id', selectedStudentIds);

      if (error) throw error;
      await removeStoragePaths(filePaths);
      showToast(`${count}명의 학생이 성공적으로 삭제되었습니다. ✨`);
      setSelectedStudentIds([]);
      fetchStudents(activeClassId!);
    } catch (err) {
      console.error('Error bulk deleting students:', err);
      showToast('일괄 삭제 중 오류가 발생했습니다.');
    }
  };

  const handleResetPin = async (studentId: string) => {
    if (!await appConfirm('이 학생의 PIN을 초기화하시겠습니까? 학생이 다음 접속 시 새 PIN을 설정하게 됩니다.')) return;
    try {
      const { error } = await supabase.from('students').update({ pin: null }).eq('id', studentId);
      if (error) throw error;
      showToast('PIN이 초기화되었습니다. 🔑');
    } catch (err) {
      showToast('PIN 초기화 중 오류가 발생했습니다.');
    }
  };

  const handleConfirmPendingStudent = async (studentId: string) => {
    try {
      const { error } = await supabase.from('students').update({ registered_via: 'teacher_roster' }).eq('id', studentId);
      if (error) throw error;
      fetchStudents(activeClassId!);
    } catch (err) {
      console.error('Error confirming pending student:', err);
    }
  };

  const handleMarkTeacher = async (studentId: string) => {
    const name = students.find(s => s.id === studentId)?.name || '';
    if (!await appConfirm(`"${name}" 님을 선생님(임시 참여자)으로 분류할까요?\n학생 수·출석·조 편성·결과 공유에서 빠지고, 목록 아래 "선생님" 칸으로 옮겨져요. 언제든 되돌릴 수 있어요.`)) return;
    const { error } = await supabase.rpc('set_student_teacher_flag', { p_student_id: studentId, p_is_teacher: true });
    if (error) { showToast('분류하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    showToast('선생님(임시 참여자)으로 분류했어요.');
    fetchStudents(activeClassId!);
  };

  const handleUnmarkTeacher = async (studentId: string) => {
    const { error } = await supabase.rpc('set_student_teacher_flag', { p_student_id: studentId, p_is_teacher: false });
    if (error) { showToast('되돌리지 못했어요.'); return; }
    showToast('학생으로 되돌렸어요.');
    fetchStudents(activeClassId!);
  };

  const handleDeleteTempParticipant = async (studentId: string, name: string) => {
    if (!await appConfirm(`"${name}" 임시 참여자를 삭제할까요? 기록된 데이터도 사라져요.`)) return;
    const { error } = await supabase.rpc('delete_temp_participant', { p_student_id: studentId });
    if (error) { showToast('삭제하지 못했어요.'); return; }
    fetchStudents(activeClassId!);
  };

  const handleDeleteStudent = async (studentId: string, studentName: string) => {
    if (!await appConfirm(`"${studentName}" 학생의 정보를 삭제하시겠습니까? 기록된 모든 데이터가 사라집니다.`)) return;
    try {
      const filePaths = await collectStudentResultPaths([studentId]);
      const { error } = await supabase.from('students').delete().eq('id', studentId);
      if (error) throw error;
      await removeStoragePaths(filePaths);
      fetchStudents(activeClassId!);
    } catch (err) {
      console.error('Error deleting student:', err);
    }
  };

  const fetchBoard = async (classId: string, silent = false, isRetry = false) => {
    if (boardClassRef.current !== classId) { boardClassRef.current = classId; boardCountRef.current = 0; setBoardConnError(false); } // 반이 바뀌면 처음부터
    if (!silent) setBoardLoading(true); // 자동 새로고침은 로딩 화면 없이 조용히
    try {
      const norm = (s: string) => s?.replace(/\s+/g, '').toLowerCase() || '';

      // 1. 학생 목록 + 수업 weekly_plan 병렬 조회
      const [{ data: studentList, error: studentErr }, { data: classInfoData, error: classErr }] = await Promise.all([
        supabase.from('students').select('id, full_name').eq('class_id', classId),
        supabase.from('classes').select('weekly_plan, parent_class_id').eq('id', classId).single(),
      ]);
      // 오류가 났거나, 보던 게시물이 있는데 갑자기 학생 목록이 비면(로그인 만료 등) 화면을 지우지 않는다
      if (studentErr || classErr || ((studentList || []).length === 0 && boardCountRef.current > 0)) {
        throw new Error('board-connection');
      }
      const studentIds = (studentList || []).map((s: any) => s.id);
      const nameMap: Record<string, string> = Object.fromEntries(
        (studentList || []).map((s: any) => [s.id, s.full_name])
      );

      // 하위 클래스인 경우 부모 클래스의 weekly_plan 로드
      let resolvedWeeklyPlan: any[] = classInfoData?.weekly_plan || [];
      if (classInfoData?.parent_class_id && resolvedWeeklyPlan.length === 0) {
        const { data: parentData } = await supabase.from('classes').select('weekly_plan').eq('id', classInfoData.parent_class_id).single();
        if (parentData?.weekly_plan) resolvedWeeklyPlan = parentData.weekly_plan;
      }

      // activity_name → week_number 매핑 (weekly_plan 기반)
      const topicWeekMap: Record<string, number> = {};
      (resolvedWeeklyPlan as any[]).forEach((p: any) => {
        if (p.topic && p.week) topicWeekMap[norm(p.topic)] = Number(p.week);
      });

      if (studentIds.length === 0) { boardCountRef.current = 0; setBoardPosts([]); setBoardConnError(false); setBoardLoading(false); return; }

      // 2. 관찰기록 + 결과 병렬 조회 (최신 150건씩 제한)
      const [{ data: obs, error: obsErr }, { data: results, error: resErr }] = await Promise.all([
        supabase
          .from('observations')
          .select('id, student_id, activity_name, content, created_at, status')
          .in('student_id', studentIds)
          .eq('is_student_record', true)
          .eq('status', 'approved')
          .order('created_at', { ascending: false })
          .limit(150),
        supabase
          .from('student_results')
          .select('id, student_id, week_number, title, text_content, storage_path, storage_paths, display_name, link_url, result_type, submission_group, is_group_submission, group_id, created_at, showcase_pick')
          .in('student_id', studentIds)
          .order('created_at', { ascending: false })
          .limit(300),
      ]);

      if (obsErr || resErr || ((obs || []).length === 0 && (results || []).length === 0 && boardCountRef.current > 0)) {
        throw new Error('board-connection');
      }

      // 3. student_name 매핑 + 관찰기록에 week_number 부여
      const obsPosts = (obs || []).map((o: any) => ({
        ...o,
        week_number: topicWeekMap[norm(o.activity_name)] ?? null,
        student_name: nameMap[o.student_id] || '학생',
        _type: 'obs' as const,
      }));

      // 2단계 그룹핑: 같은 제출(submission_group)을 1카드로, 조별은 group_id로 병합
      const pass1Key = (r: any): string => {
        if (r.submission_group) return r.submission_group;
        const b = Math.floor(new Date(r.created_at).getTime() / (1000 * 60 * 10));
        return `s_${r.student_id}_w_${r.week_number ?? 0}_b_${b}`;
      };
      const pass1: Record<string, any[]> = {};
      (results || []).forEach((r: any) => {
        const key = pass1Key(r);
        if (!pass1[key]) pass1[key] = [];
        pass1[key].push(r);
      });
      const groupMap: Record<string, any[]> = {};
      Object.values(pass1).forEach((group: any[]) => {
        const rep = group[0];
        const anyGroupId = group.find((r: any) => r.group_id)?.group_id;
        const anyIsGroup = group.some((r: any) => r.is_group_submission);
        let finalKey: string;
        if (anyIsGroup && anyGroupId) {
          const b = Math.floor(new Date(rep.created_at).getTime() / (1000 * 60 * 30));
          finalKey = `g_${anyGroupId}_w_${rep.week_number ?? 0}_b_${b}`;
        } else {
          finalKey = pass1Key(rep);
        }
        if (!groupMap[finalKey]) groupMap[finalKey] = [];
        groupMap[finalKey].push(...group);
      });

      const resPosts = Object.values(groupMap).map((group: any[]) => {
        const rep = group[0];
        const imageItem = group.find((r: any) => r.result_type === 'image');
        const fileItem  = group.find((r: any) => r.result_type === 'file');
        const textItem  = group.find((r: any) => r.result_type === 'text');
        const linkItem  = group.find((r: any) => r.result_type === 'link');

        let image_url: string | null = null;
        let image_original_url: string | null = null;
        let file_url: string | null = null;

        const image_urls = getResultImagePublicUrls(supabase.storage, imageItem);
        if (image_urls.length > 0) {
          image_original_url = image_urls[0];
          image_url = image_original_url;
        }
        if (fileItem?.storage_path) {
          const { data: urlData } = supabase.storage.from('student-attachments').getPublicUrl(fileItem.storage_path);
          file_url = urlData?.publicUrl || null;
        }

        const uniqueStudentIds = new Set(group.map((r: any) => r.student_id));
        const isGroupSub = group.some((r: any) => r.is_group_submission) || uniqueStudentIds.size > 1;

        return {
          ...rep,
          text_content: textItem?.text_content || null,
          link_url: linkItem?.link_url || null,
          display_name: fileItem?.display_name || rep.display_name,
          student_name: nameMap[rep.student_id] || '학생',
          image_url,
          image_original_url,
          image_urls,
          file_url,
          _type: 'result' as const,
          _group: group,
          _types: [...new Set(group.map((r: any) => r.result_type))] as string[],
          _isGroupSub: isGroupSub,
          ...boardMemberInfo(group, nameMap),
        };
      });

      // 3단계: 같은 학생 + 같은 주차 + 같은 날짜(달력 기준)에 여러 번 제출한 건을
      // 하나의 카드로 합침 — 가장 먼저 제출한 건을 대표로, 나머지는 모달에서 시간순 표시
      // (카드의 "제출 시각"은 가장 최근 제출 기준)
      const dayMergeMap: Record<string, any[]> = {};
      resPosts.forEach((post: any) => {
        const d = new Date(post.created_at);
        const dayStr = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
        const key = `${post.student_id}_w${post.week_number ?? 0}_${dayStr}`;
        if (!dayMergeMap[key]) dayMergeMap[key] = [];
        dayMergeMap[key].push(post);
      });
      const mergedResPosts = Object.values(dayMergeMap).map((subs: any[]) => mergeDaySubmissions(subs));
      const groupNames = await fetchGroupNameMap(results || []);

      const nextPosts = sortBoardPosts(attachGroupNames([...obsPosts, ...mergedResPosts], groupNames));
      boardCountRef.current = nextPosts.length;
      setBoardPosts(nextPosts);
      setBoardConnError(false);
    } catch (err) {
      console.error('fetchBoard error:', err);
      // 보던 게시물은 그대로 두고 안내만 띄운 뒤, 한 번만 조용히 다시 시도
      setBoardConnError(true);
      if (!isRetry) setTimeout(() => fetchBoard(classId, true, true), 4000);
    } finally {
      setBoardLoading(false);
    }
  };

  const fetchResources = async (classId: string) => {
    try {
      // 서브클래스인 경우 부모 클래스의 자료를 사용
      const sourceId = classInfo?.parent_class_id || classId;
      // 주차별 계획(학교 프로젝트 전체 적용)이 가리키는 자료는 특정 반이 아니라
      // 프로젝트 공용 자료실(class_id = null)에 있을 수 있으므로 별도로 함께 조회한다.
      const effectivePlan: any[] = effectivePlanInfo.plan;
      const planMaterialIds = [...new Set(effectivePlan.map((p: any) => p.material_id).filter(Boolean))] as string[];

      const [matsRes, generalRes, toolsRes, planMatsRes] = await Promise.all([
        supabase.from('class_materials').select('id, title, content, week_number, is_published, activity_urls, attachments, content_updated_at, viewer_style').eq('class_id', sourceId).order('week_number', { ascending: true }),
        supabase.from('class_general_materials').select('*').eq('class_id', sourceId).order('created_at', { ascending: false }),
        supabase.from('class_enabled_tools').select('tool_id, is_published, auto_synced').eq('class_id', classId),
        planMaterialIds.length > 0
          ? supabase.from('class_materials').select('id, title, content, week_number, is_published, activity_urls, attachments, content_updated_at, viewer_style').in('id', planMaterialIds)
          : Promise.resolve({ data: [] as any[] }),
      ]);
      const mergedMaterials = [...(matsRes.data || [])];
      (planMatsRes.data || []).forEach((m: any) => {
        if (!mergedMaterials.some(x => x.id === m.id)) mergedMaterials.push(m);
      });
      setClassMaterials(mergedMaterials);
      // 배정받은 하위 반이면 내 수업용 복사본을 함께 불러온다 (읽기에서 원본 대신 사용)
      if (classInfo?.parent_class_id && classInfo?.assigned_teacher_id === user?.id) {
        try {
          const map = await fetchOverrides(classId);
          setPlanOverrides(Object.fromEntries(map));
        } catch (e) {
          console.error('fetchOverrides error:', e);
          setPlanOverrides({});
        }
      } else {
        setPlanOverrides({});
      }
      setGeneralMaterials(generalRes.data || []);
      const toolMap: Record<string, boolean> = {};
      const autoMap: Record<string, boolean> = {};
      (toolsRes.data || []).forEach((t: any) => { toolMap[t.tool_id] = t.is_published; if (t.auto_synced) autoMap[t.tool_id] = true; });
      setEnabledTools(toolMap);
      setAutoSyncedTools(autoMap);
    } catch (err) {
      console.error('Error fetching resources:', err);
    }
  };

  const handleToggleTool = async (toolId: string) => {
    if (!activeClassId) return;
    const next = !enabledTools[toolId];
    setTogglingToolId(toolId);
    try {
      const { error } = await supabase
        .from('class_enabled_tools')
        .upsert({ class_id: activeClassId, tool_id: toolId, is_published: next, updated_at: new Date().toISOString() }, { onConflict: 'class_id,tool_id' });
      if (error) throw error;
      setEnabledTools(prev => ({ ...prev, [toolId]: next }));
    } catch (err) {
      console.error('handleToggleTool error:', err);
      showToast('학습 도구 공개 설정 변경 중 오류가 발생했습니다.');
    } finally {
      setTogglingToolId(null);
    }
  };

  // 내장 학습 도구 추가/제거 — class_enabled_tools 행이 있어야 학습 도구 목록에 보인다 (추가 직후는 비공개)
  const [showToolPicker, setShowToolPicker] = useState(false);
  const handleAddBuiltinTool = async (toolId: string) => {
    if (!activeClassId) return;
    setTogglingToolId(toolId);
    try {
      const { error } = await supabase
        .from('class_enabled_tools')
        .upsert({ class_id: activeClassId, tool_id: toolId, is_published: false, updated_at: new Date().toISOString() }, { onConflict: 'class_id,tool_id' });
      if (error) throw error;
      setEnabledTools(prev => ({ ...prev, [toolId]: false }));
      setShowToolPicker(false);
    } catch (err) {
      console.error('handleAddBuiltinTool error:', err);
      showToast('학습 도구를 추가하는 중 오류가 발생했습니다.');
    } finally {
      setTogglingToolId(null);
    }
  };
  const handleRemoveBuiltinTool = async (toolId: string, label: string) => {
    if (!activeClassId) return;
    if (!await appConfirm(`이 클래스의 학습 도구에서 "${label}"을(를) 뺄까요?\n학생 화면에서도 사라지며, 다시 추가할 수 있어요.`)) return;
    setTogglingToolId(toolId);
    try {
      const { error } = await supabase
        .from('class_enabled_tools')
        .delete()
        .eq('class_id', activeClassId)
        .eq('tool_id', toolId);
      if (error) throw error;
      setEnabledTools(prev => { const n = { ...prev }; delete n[toolId]; return n; });
    } catch (err) {
      console.error('handleRemoveBuiltinTool error:', err);
      showToast('학습 도구를 빼는 중 오류가 발생했습니다.');
    } finally {
      setTogglingToolId(null);
    }
  };

  // AIServiceHub 연동 앱 연결 해제 — class_enabled_tools 행 삭제(메인 도구였다면 지정도 해제). 이미 만든 주차 자료는 그대로 둔다
  const handleDisconnectHubApp = async (toolId: string, appName: string) => {
    if (!activeClassId) return;
    if (!await appConfirm(`이 클래스에서 "${appName}" 연결을 끊을까요?\n학생 화면의 학습 도구에서도 사라져요. 이미 만든 주차 자료는 그대로 남고, 다시 연결할 수 있어요.`)) return;
    setTogglingToolId(toolId);
    try {
      const { error } = await supabase
        .from('class_enabled_tools')
        .delete()
        .eq('class_id', activeClassId)
        .eq('tool_id', toolId);
      if (error) throw error;
      if (classInfo?.primary_tool_id === toolId) {
        const { error: primaryError } = await supabase.from('classes').update({ primary_tool_id: null }).eq('id', activeClassId);
        if (primaryError) throw primaryError;
        setClassInfo((prev: any) => prev ? { ...prev, primary_tool_id: null } : prev);
      }
      setEnabledTools(prev => {
        const next = { ...prev };
        delete next[toolId];
        return next;
      });
      showToast(`"${appName}" 연결을 해제했습니다.`);
    } catch (err) {
      console.error('handleDisconnectHubApp error:', err);
      showToast('연결을 해제하는 중 오류가 발생했습니다.');
    } finally {
      setTogglingToolId(null);
    }
  };

  // AIServiceHub 연동 앱을 "메인 수업도구"로 지정 — 공개 처리 + 1~4주차 자료에 앱 링크 자동 연결(공통 자료함에 연결된 자료가 있으면 그걸로, 없으면 빈 틀 생성)
  const [settingPrimaryToolId, setSettingPrimaryToolId] = useState<string | null>(null);
  const handleSetPrimaryTool = async (toolId: string, app: AiApp) => {
    if (!activeClassId) return;
    setSettingPrimaryToolId(toolId);
    try {
      if (!enabledTools[toolId]) {
        const { error: toggleError } = await supabase
          .from('class_enabled_tools')
          .upsert({ class_id: activeClassId, tool_id: toolId, is_published: true, updated_at: new Date().toISOString() }, { onConflict: 'class_id,tool_id' });
        if (toggleError) throw toggleError;
        setEnabledTools(prev => ({ ...prev, [toolId]: true }));
      }

      const { error: updateError } = await supabase
        .from('classes')
        .update({ primary_tool_id: toolId })
        .eq('id', activeClassId);
      if (updateError) throw updateError;
      setClassInfo((prev: any) => prev ? { ...prev, primary_tool_id: toolId } : prev);

      await linkPrimaryToolMaterials({ classId: activeClassId, teacherId: user?.id ?? '', app, existingMaterials: classMaterials });
      const { data: freshPlan } = await supabase.from('classes').select('weekly_plan').eq('id', activeClassId).single();
      if (freshPlan) setClassInfo((prev: any) => prev ? { ...prev, weekly_plan: freshPlan.weekly_plan } : prev);
      await fetchResources(activeClassId);
      showToast(`"${app.name}"을(를) 메인 수업도구로 설정하고 1~${PRIMARY_TOOL_AUTO_WEEKS}${unit} 자료에 링크를 연결했습니다.`);
    } catch (err) {
      console.error('handleSetPrimaryTool error:', err);
      showToast('메인 수업도구 설정 중 오류가 발생했습니다.');
    } finally {
      setSettingPrimaryToolId(null);
    }
  };

  // 연동 학급(교과/협력 교사)의 class row는 linked_class_id로 원본 담임 학급을 가리킴 —
  // 학생은 담임반 입장코드로 로그인하므로, 공지도 항상 담임반 id 기준으로 저장/조회해야 학생 화면에 보임
  const resolveClassId = (classId: string | null) => {
    if (!classId) return classId;
    const cls = classes.find(c => c.id === classId);
    return cls?.linked_class_id || classId;
  };

  const fetchAnnouncements = async (classId: string) => {
    setAnnouncementLoading(true);
    try {
      const { data } = await supabase
        .from('class_announcements')
        .select('*')
        .eq('class_id', resolveClassId(classId))
        .order('is_pinned', { ascending: false })
        .order('created_at', { ascending: false });
      setAnnouncements(data || []);
    } catch (err) {
      console.error('fetchAnnouncements error:', err);
    } finally {
      setAnnouncementLoading(false);
    }
  };

  const handleAddAnnouncement = async () => {
    if (!activeClassId || !user) return;
    if (!announcementForm.title.trim()) { showToast('제목을 입력해주세요.'); return; }
    setSavingAnnouncement(true);
    try {
      const { error } = await supabase.from('class_announcements').insert({
        class_id: resolveClassId(activeClassId),
        teacher_id: user.id,
        title: announcementForm.title.trim(),
        content: announcementForm.content.trim(),
        is_pinned: false,
      });
      if (error) throw error;
      setAnnouncementForm({ title: '', content: '' });
      setShowAnnouncementForm(false);
      await fetchAnnouncements(activeClassId);
      showToast('공지사항이 등록되었습니다.');
    } catch (err) {
      console.error('handleAddAnnouncement error:', err);
      showToast('등록 중 오류가 발생했습니다.');
    } finally {
      setSavingAnnouncement(false);
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    if (!activeClassId) return;
    setDeletingAnnouncementId(id);
    try {
      await supabase.from('class_announcements').delete().eq('id', id);
      setAnnouncements(prev => prev.filter(a => a.id !== id));
      showToast('공지사항이 삭제되었습니다.');
    } catch {
      showToast('삭제 중 오류가 발생했습니다.');
    } finally {
      setDeletingAnnouncementId(null);
    }
  };

  const handleTogglePin = async (id: string, currentPinned: boolean) => {
    setPinningAnnouncementId(id);
    try {
      await supabase.from('class_announcements').update({ is_pinned: !currentPinned }).eq('id', id);
      if (activeClassId) await fetchAnnouncements(activeClassId);
    } catch {
      showToast('핀 변경 중 오류가 발생했습니다.');
    } finally {
      setPinningAnnouncementId(null);
    }
  };

  const handleToggleAnnouncementVisibility = async (id: string, currentVisible: boolean) => {
    setTogglingVisibilityId(id);
    try {
      await supabase.from('class_announcements').update({ is_visible: !currentVisible }).eq('id', id);
      if (activeClassId) await fetchAnnouncements(activeClassId);
      showToast(currentVisible ? '학생에게 숨겼습니다.' : '학생에게 공개했습니다.');
    } catch {
      showToast('공개 설정 변경 중 오류가 발생했습니다.');
    } finally {
      setTogglingVisibilityId(null);
    }
  };

  const fetchPrivateMaterials = async (classId: string) => {
    setPrivateMatLoading(true);
    try {
      const { data } = await supabase
        .from('teacher_private_materials')
        .select('*')
        .eq('class_id', classId)
        .order('created_at', { ascending: false });
      setPrivateMatList(data || []);
    } catch (err) {
      console.error('fetchPrivateMaterials error:', err);
    } finally {
      setPrivateMatLoading(false);
    }
  };

  const handleEditPrivateMat = (m: any) => {
    setEditingPrivateMatId(m.id);
    setPrivateMatForm({
      title: m.title || '',
      content: m.type === 'note' ? (m.content || '') : '',
      type: m.type,
      url: m.type === 'link' ? (m.url || '') : '',
      file: null,
      materialId: m.type === 'material' ? (m.material_id || null) : null,
    });
    setShowPrivateMatForm(true);
  };

  const handleSavePrivateMat = async () => {
    if (!activeClassId || !user) return;
    if (!privateMatForm.title.trim()) { showToast('제목을 입력해주세요.'); return; }
    if (privateMatForm.type === 'link' && !privateMatForm.url.trim()) { showToast('링크 URL을 입력해주세요.'); return; }
    if (privateMatForm.type === 'file' && !editingPrivateMatId && !privateMatForm.file) { showToast('파일을 선택해주세요.'); return; }
    if (privateMatForm.type === 'file' && privateMatForm.file && privateMatForm.file.size > 50 * 1024 * 1024) { showToast('파일 크기는 50MB 이하여야 합니다.'); return; }
    if (privateMatForm.type === 'material' && !privateMatForm.materialId) { showToast('자료에디터/공통자료함에서 자료를 선택해주세요.'); return; }
    setSavingPrivateMat(true);
    try {
      const editingTarget = editingPrivateMatId ? privateMatList.find(m => m.id === editingPrivateMatId) : null;
      let filePath: string | null = editingTarget?.file_path ?? null;
      let fileName: string | null = editingTarget?.file_name ?? null;
      let fileSize: number | null = editingTarget?.file_size ?? null;

      if (privateMatForm.type === 'file' && privateMatForm.file) {
        const ext = privateMatForm.file.name.split('.').pop() || '';
        const path = `private-materials/${activeClassId}/${Date.now()}.${ext}`;
        const { error: upErr } = await supabase.storage.from('student-attachments').upload(path, privateMatForm.file);
        if (upErr) throw toStorageUploadError(upErr);
        if (editingTarget?.file_path) {
          await supabase.storage.from('student-attachments').remove([editingTarget.file_path]);
        }
        filePath = path;
        fileName = privateMatForm.file.name;
        fileSize = privateMatForm.file.size;
      }

      const payload = {
        title: privateMatForm.title.trim(),
        content: privateMatForm.type === 'note' ? privateMatForm.content.trim() : '',
        type: privateMatForm.type,
        url: privateMatForm.type === 'link' ? privateMatForm.url.trim() : null,
        file_path: filePath,
        file_name: fileName,
        file_size: fileSize,
        material_id: privateMatForm.type === 'material' ? privateMatForm.materialId : null,
      };

      if (editingPrivateMatId) {
        const { error } = await supabase.from('teacher_private_materials').update(payload).eq('id', editingPrivateMatId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('teacher_private_materials').insert({
          class_id: activeClassId,
          teacher_id: user.id,
          ...payload,
        });
        if (error) throw error;
      }
      setPrivateMatForm({ title: '', content: '', type: 'note', url: '', file: null, materialId: null });
      setEditingPrivateMatId(null);
      setShowPrivateMatForm(false);
      await fetchPrivateMaterials(activeClassId);
      showToast(editingPrivateMatId ? '자료가 수정되었습니다.' : '자료가 등록되었습니다.');
    } catch (err) {
      console.error('handleSavePrivateMat error:', err);
      showToast(isStorageQuotaError(err) ? '저장 공간이 가득 찼습니다. 지난 자료를 정리하거나 Pro로 업그레이드해 주세요.' : editingPrivateMatId ? '수정 중 오류가 발생했습니다.' : '등록 중 오류가 발생했습니다.');
    } finally {
      setSavingPrivateMat(false);
    }
  };

  const handleDeletePrivateMat = async (id: string, filePath?: string | null) => {
    setDeletingPrivateMatId(id);
    try {
      if (filePath) {
        await supabase.storage.from('student-attachments').remove([filePath]);
      }
      await supabase.from('teacher_private_materials').delete().eq('id', id);
      setPrivateMatList(prev => prev.filter(m => m.id !== id));
      if (editingPrivateMatId === id) {
        setEditingPrivateMatId(null);
        setShowPrivateMatForm(false);
        setPrivateMatForm({ title: '', content: '', type: 'note', url: '', file: null, materialId: null });
      }
      showToast('자료가 삭제되었습니다.');
    } catch {
      showToast('삭제 중 오류가 발생했습니다.');
    } finally {
      setDeletingPrivateMatId(null);
    }
  };

  // 자료에디터/공통자료함에서 가져온 자료는 원본을 실시간 조회해서 보여줌
  const handleOpenLinkedMaterial = async (privateMatId: string, materialId: string) => {
    setOpeningPrivateMatId(privateMatId);
    try {
      const { data, error } = await supabase
        .from('class_materials')
        .select('title, content, activity_urls, attachments')
        .eq('id', materialId)
        .single();
      if (error || !data) { showToast('원본 자료를 찾을 수 없습니다. 삭제되었을 수 있어요.'); return; }
      setFullscreenMaterial({ title: data.title, content: data.content || '', activity_urls: data.activity_urls, attachments: data.attachments });
    } catch {
      showToast('자료를 불러오는 중 오류가 발생했습니다.');
    } finally {
      setOpeningPrivateMatId(null);
    }
  };

  // 일반 자료(링크/파일) 열기 — 수업 자료실 목록과 발표 화면 자료함 패널이 공유
  const openGeneralMaterial = async (mat: any) => {
    if (mat.type === 'link') {
      window.open(mat.url, '_blank');
      return;
    }
    const { data } = supabase.storage.from('student-attachments').getPublicUrl(mat.file_path);
    const fileName = (mat.file_name || '').toLowerCase();
    if (fileName.endsWith('.html') || fileName.endsWith('.htm')) {
      const res = await fetch(data.publicUrl);
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/html' });
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank');
    } else {
      window.open(data.publicUrl, '_blank');
    }
  };

  // 발표 화면 "자료함" 패널에 넘길 일반 자료(링크/파일) 목록 — 실제 여는 동작은 openGeneralMaterial이 담당
  const presentationResources = useMemo(() => (
    [...generalMaterials]
      .sort((a: any, b: any) => (a.title || '').localeCompare(b.title || '', 'ko', { numeric: true, sensitivity: 'base' }))
      .map((m: any) => ({
        id: m.id,
        title: m.title,
        subtitle: m.type === 'link' ? m.url : m.file_name,
        type: m.type as 'link' | 'file',
        onOpen: () => openGeneralMaterial(m),
      }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [generalMaterials]);

  const handleEditGeneralMat = (m: any) => {
    setEditingGeneralMatId(m.id);
    setGeneralMatForm({
      title: m.title || '',
      type: m.type,
      url: m.type === 'link' ? (m.url || '') : '',
      file: null,
      weeks: (m.week_numbers && m.week_numbers.length > 0) ? m.week_numbers : (m.week_number != null ? [m.week_number] : []),
    });
    setShowAddGeneralForm(true);
  };

  const handleAddGeneralMat = async () => {
    if (!activeClassId || !user) return;
    if (!generalMatForm.title.trim()) { showToast('제목을 입력해주세요.'); return; }
    if (generalMatForm.type === 'link' && !generalMatForm.url.trim()) { showToast('링크 URL을 입력해주세요.'); return; }
    if (generalMatForm.type === 'file' && !editingGeneralMatId && !generalMatForm.file) { showToast('파일을 선택해주세요.'); return; }
    if (generalMatForm.type === 'file' && generalMatForm.file && generalMatForm.file.size > 50 * 1024 * 1024) { showToast('파일 크기는 50MB 이하여야 합니다.'); return; }

    setGeneralMatUploading(true);
    try {
      const editingTarget = editingGeneralMatId ? generalMaterials.find(m => m.id === editingGeneralMatId) : null;
      let filePath: string | null = editingTarget?.file_path ?? null;
      let fileName: string | null = editingTarget?.file_name ?? null;
      let fileSize: number | null = editingTarget?.file_size ?? null;

      if (generalMatForm.type === 'file' && generalMatForm.file) {
        const ext = generalMatForm.file.name.split('.').pop() || '';
        const path = `general-materials/${activeClassId}/${Date.now()}.${ext}`;
        const { error: upErr } = await supabase.storage.from('student-attachments').upload(path, generalMatForm.file);
        if (upErr) throw toStorageUploadError(upErr);
        if (editingTarget?.file_path) {
          await supabase.storage.from('student-attachments').remove([editingTarget.file_path]);
        }
        filePath = path;
        fileName = generalMatForm.file.name;
        fileSize = generalMatForm.file.size;
      }

      const payload = {
        title: generalMatForm.title.trim(),
        type: generalMatForm.type,
        url: generalMatForm.type === 'link' ? generalMatForm.url.trim() : null,
        file_path: filePath,
        file_name: fileName,
        file_size: fileSize,
        week_numbers: [...generalMatForm.weeks].sort((a, b) => a - b),
        week_number: generalMatForm.weeks.length > 0 ? Math.min(...generalMatForm.weeks) : null,
      };

      if (editingGeneralMatId) {
        const { error } = await supabase.from('class_general_materials').update(payload).eq('id', editingGeneralMatId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('class_general_materials').insert({
          class_id: activeClassId,
          teacher_id: user.id,
          ...payload,
          is_published: true,
        });
        if (error) throw error;
      }

      await fetchResources(activeClassId);
      setGeneralMatForm({ title: '', type: 'link', url: '', file: null, weeks: [] });
      setEditingGeneralMatId(null);
      setShowAddGeneralForm(false);
      showToast(editingGeneralMatId ? '자료가 수정되었습니다.' : '자료가 등록되었습니다.');
    } catch (err) {
      console.error('handleAddGeneralMat error:', err);
      showToast(isStorageQuotaError(err) ? '저장 공간이 가득 찼습니다. 지난 자료를 정리하거나 Pro로 업그레이드해 주세요.' : editingGeneralMatId ? '수정 중 오류가 발생했습니다.' : '등록 중 오류가 발생했습니다.');
    } finally {
      setGeneralMatUploading(false);
    }
  };

  const handleDeleteGeneralMat = async (id: string, filePath?: string | null) => {
    setDeletingGeneralMatId(id);
    try {
      if (filePath) {
        await supabase.storage.from('student-attachments').remove([filePath]);
      }
      await supabase.from('class_general_materials').delete().eq('id', id);
      setGeneralMaterials(prev => prev.filter(m => m.id !== id));
      if (editingGeneralMatId === id) {
        setEditingGeneralMatId(null);
        setShowAddGeneralForm(false);
        setGeneralMatForm({ title: '', type: 'link', url: '', file: null, weeks: [] });
      }
      showToast('자료가 삭제되었습니다.');
    } catch (err) {
      console.error('handleDeleteGeneralMat error:', err);
      showToast('삭제 중 오류가 발생했습니다.');
    } finally {
      setDeletingGeneralMatId(null);
    }
  };

  const handleToggleEditorMatPublish = async (mat: any) => {
    setTogglingEditorMatId(mat.id);
    try {
      const next = !mat.is_published;
      const { error } = await supabase.from('class_materials').update({ is_published: next, updated_at: new Date().toISOString() }).eq('id', mat.id);
      if (error) throw error;
      setClassMaterials(prev => prev.map(m => m.id === mat.id ? { ...m, is_published: next } : m));
    } catch (err) {
      console.error('handleToggleEditorMatPublish error:', err);
      showToast('공개 설정 변경 중 오류가 발생했습니다.');
    } finally {
      setTogglingEditorMatId(null);
    }
  };

  const handleDeleteEditorMat = async (id: string) => {
    // 주차별 자료(weekly_plan)에 연결된 자료인지 확인 — 연결된 채로 삭제하면 주차별 자료실에서 끊어진 링크가 남는다
    const effectivePlan: any[] = effectivePlanInfo.plan;
    const linkedWeeks = effectivePlan.filter((p: any) => p.material_id === id).map((p: any) => p.week);
    if (linkedWeeks.length > 0) {
      const ok = await appConfirm(`이 자료는 ${linkedWeeks.join(', ')}${unit} ${unit}별 자료에 연결되어 있습니다.\n삭제하면 해당 ${unit}에서 자료를 열 수 없게 됩니다. 그래도 삭제하시겠습니까?`);
      if (!ok) return;
    }
    setDeletingEditorMatId(id);
    try {
      if (linkedWeeks.length > 0) {
        const ownerClassId = effectivePlanInfo.fromSelf ? activeClassId : classInfo?.parent_class_id;
        const newPlan = effectivePlan.map((p: any) => p.material_id === id ? { ...p, material_id: '' } : p);
        const { error: planError } = await supabase.from('classes').update({ weekly_plan: newPlan }).eq('id', ownerClassId);
        if (planError) throw planError;
        if (!effectivePlanInfo.fromSelf) {
          setParentWeeklyPlan(newPlan);
        } else {
          setClassInfo((prev: any) => prev ? { ...prev, weekly_plan: newPlan } : prev);
        }
      }
      const { error } = await supabase.from('class_materials').delete().eq('id', id);
      if (error) throw error;
      setClassMaterials(prev => prev.filter(m => m.id !== id));
      showToast('자료가 삭제되었습니다.');
    } catch (err) {
      console.error('handleDeleteEditorMat error:', err);
      showToast('삭제 중 오류가 발생했습니다.');
    } finally {
      setDeletingEditorMatId(null);
    }
  };

  // 주차 자료 "내 수업용 복사본" 동작 — 원본은 그대로 두고 내 반에만 복사본을 만든다
  const canForkPlanMaterial = !!classInfo?.parent_class_id && classInfo?.assigned_teacher_id === user?.id;
  const runOverrideAction = async (originalId: string, action: () => Promise<PlanMaterialRow>, okMsg: string) => {
    setOverrideBusyId(originalId);
    try {
      const row = await action();
      setPlanOverrides(prev => ({ ...prev, [originalId]: row }));
      showToast(okMsg);
    } catch (err) {
      console.error('plan override action error:', err);
      showToast('처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setOverrideBusyId(null);
    }
  };
  const handleForkPlanMat = (originalId: string) => {
    if (!activeClassId || !user) return;
    runOverrideAction(
      originalId,
      () => forkPlanMaterial({ originalId, classId: activeClassId, teacherId: user.id }),
      '내 수업용 복사본을 만들었어요. 원본은 그대로예요.',
    );
  };
  const handleApplyOrigin = async (originalId: string) => {
    const copy = planOverrides[originalId];
    if (!copy) return;
    if (!await appConfirm('내 버전을 원본 내용으로 바꿀까요?\n바꾸기 직전 내용은 한 번 되돌릴 수 있게 보관돼요.')) return;
    runOverrideAction(originalId, () => applyOriginUpdate(copy), '원본 내용으로 바꿨어요. 필요하면 되돌릴 수 있어요.');
  };
  const handleUndoOrigin = (originalId: string) => {
    const copy = planOverrides[originalId];
    if (!copy) return;
    runOverrideAction(originalId, () => undoOriginUpdate(copy), '이전 내 버전으로 되돌렸어요.');
  };
  const handleDismissOrigin = (originalId: string, originalUpdatedAt: string) => {
    const copy = planOverrides[originalId];
    if (!copy) return;
    runOverrideAction(originalId, () => dismissOriginUpdate(copy, originalUpdatedAt), '내 버전을 유지할게요. 원본이 또 바뀌면 알려드려요.');
  };

  // ImportMaterialModal에서 선택한 자료를 이 클래스에서 쓰기
  // 이미 이 클래스 소속이면 공개 처리만. 다른 클래스/자료함 자료는 복사하지 않고 주차 계획이 원본을 가리키게 한다(주차 고르기 모달)
  const [pendingEditorMat, setPendingEditorMat] = useState<ImportableMaterial | null>(null);
  const [linkingEditorMat, setLinkingEditorMat] = useState(false);
  const handleImportEditorMat = async (m: ImportableMaterial) => {
    if (!activeClassId || !user) return;
    if (m.class_id === activeClassId) {
      try {
        const { error } = await supabase.from('class_materials').update({ is_published: true, updated_at: new Date().toISOString() }).eq('id', m.id);
        if (error) throw error;
        await fetchResources(activeClassId);
        showToast('자료가 추가되었습니다.');
      } catch (err) {
        console.error('handleImportEditorMat error:', err);
        showToast('자료를 추가하는 중 오류가 발생했습니다.');
      }
      return;
    }
    if (classInfo?.parent_class_id) {
      showToast('학교 프로젝트에서 배정받은 반은 학교 화면의 주차 계획에서 자료를 골라 주세요.');
      return;
    }
    setPendingEditorMat(m);
  };
  // 복사 없이 선택한 주차 칸에 원본의 번호표(material_id)만 적는다. weekIdx === -1 이면 맨 뒤에 새 주차 추가
  const linkEditorMatToWeek = async (weekIdx: number) => {
    if (!activeClassId || !pendingEditorMat) return;
    const m = pendingEditorMat;
    setLinkingEditorMat(true);
    try {
      const { data: fresh, error: readErr } = await supabase.from('classes').select('weekly_plan').eq('id', activeClassId).single();
      if (readErr) throw readErr;
      const next: any[] = Array.isArray(fresh?.weekly_plan) ? [...fresh.weekly_plan] : [];
      const idx = weekIdx === -1 || weekIdx >= next.length ? next.length : weekIdx;
      if (idx === next.length) next.push({ week: idx + 1, topic: '', url: '', requires_result: true, requires_activity: true });
      const cur = next[idx];
      if (cur.material_id && cur.material_id !== m.id &&
        !await appConfirm(`${idx + 1}${unit}에는 이미 다른 자료가 걸려 있어요. 이 자료로 바꿀까요? (기존 자료는 자료함에 그대로 남아요)`)) {
        return;
      }
      next[idx] = { ...cur, material_id: m.id, url: '', topic: (cur.topic || '').trim() ? cur.topic : m.title };
      const { error: upErr } = await supabase.from('classes').update({ weekly_plan: next }).eq('id', activeClassId);
      if (upErr) throw upErr;
      setClassInfo((prev: any) => prev ? { ...prev, weekly_plan: next } : prev);
      setPendingEditorMat(null);
      await fetchResources(activeClassId);
      showToast(`${idx + 1}${unit}에 자료를 연결했어요.`);
    } catch (err) {
      console.error('linkEditorMatToWeek error:', err);
      showToast('자료를 연결하는 중 오류가 발생했습니다.');
    } finally {
      setLinkingEditorMat(false);
    }
  };

  const handleSort = (key: SortKey) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const sortedStudents = [...students].filter(s => 
    s.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
    s.number.toLowerCase().includes(searchQuery.toLowerCase())
  ).sort((a, b) => {
    let valA = a[sortConfig.key];
    let valB = b[sortConfig.key];
    if (sortConfig.key === 'number') {
      // 번호를 쓰지 않는 학급은 이름 가나다순, 번호가 같거나 없으면 이름순으로 정렬
      if (!classInfo?.show_student_number) return a.name.localeCompare(b.name, 'ko');
      const numA = parseInt(valA) || 0;
      const numB = parseInt(valB) || 0;
      if (numA === numB) return a.name.localeCompare(b.name, 'ko');
      return sortConfig.direction === 'asc' ? numA - numB : numB - numA;
    }
    if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
    if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
    return 0;
  });

  // 선생님이 테스트로 들어온 임시 칸은 집계·출석·조·결과에서 빼고, 목록 아래 따로 보여 줌
  const realStudents = students.filter((st: any) => !st.isTeacher);
  const sortedRealStudents = sortedStudents.filter((st: any) => !st.isTeacher);
  const tempParticipants = tempList;

  return (
    <>
    {answersMaterial && (
      <MaterialAnswersModal material={answersMaterial} mdComponents={materialMdComponents} onClose={() => setAnswersMaterial(null)} />
    )}
    {previewMaterial && (
      <BodyPortal>
        <StudentMaterialPage
          title={previewMaterial.title || '수업 자료'}
          content={previewMaterial.content}
          links={previewMaterial.activity_urls}
          attachments={previewMaterial.attachments}
          mdComponents={materialMdComponents}
          answers={PREVIEW_ANSWERS}
          viewerStyle={previewMaterial.viewer_style}
          progressKey="preview"
          relatedMaterials={previewMaterial.weekNumber != null
            ? (generalMaterials as any[]).filter(g => (g.week_numbers && g.week_numbers.length > 0) ? g.week_numbers.includes(previewMaterial.weekNumber) : g.week_number === previewMaterial.weekNumber)
            : []}
          onOpenFile={(mat, download) => {
            const full = (generalMaterials as any[]).find(g => g.id === mat.id);
            if (!full?.file_path) return;
            const { data } = supabase.storage.from('student-attachments').getPublicUrl(full.file_path);
            if (download) downloadFile(data.publicUrl, full.file_name || full.title);
            else openGeneralMaterial(full);
          }}
          teacherTools
          boardsClassId={previewMaterial.class_id ?? activeClassId ?? null}
          onShowAnswers={previewMaterial.id ? () => setAnswersMaterial({ id: previewMaterial.plan_origin_id ?? previewMaterial.id!, class_id: previewMaterial.class_id ?? activeClassId ?? null, title: previewMaterial.title, content: previewMaterial.content, activity_urls: previewMaterial.activity_urls, viewer_style: previewMaterial.viewer_style }) : undefined}
          previewOnly
          onClose={() => setPreviewMaterial(null)}
        />
      </BodyPortal>
    )}
    {fullscreenMaterial && (
      <PresentationModal
        material={fullscreenMaterial}
        onClose={() => setFullscreenMaterial(null)}
        unit={unit}
        weekNav={
          fullscreenMaterial.weekNumber != null && weekNavList.length > 1
            ? { weeks: weekNavList.map((w: any) => ({ week: w.week, title: w.title })), currentWeek: fullscreenMaterial.weekNumber, onNavigate: handleNavigateWeek }
            : undefined
        }
        resources={presentationResources}
      />
    )}
    {slideModeMaterial && (
      <Suspense fallback={null}>
        <SlideModeView
          material={slideModeMaterial}
          onClose={() => setSlideModeMaterial(null)}
        />
      </Suspense>
    )}
    {isDemoTeacher(user) && activeClassId && (
      <DemoModeBanner
        classId={activeClassId}
        extraAction={classInfo?.entry_code ? {
          label: '학생 화면 체험하기',
          onClick: () => {
            setDemoTourState({
              roleLabel: '🧑‍🎓 학생 시점',
              stageTitle: '학생 입장 → 활동기록 제출 → 퀴즈 참여',
              classId: activeClassId,
              entryCode: classInfo.entry_code,
            });
            navigate(`/classroom-entry?code=${classInfo.entry_code}`);
          },
        } : undefined}
      />
    )}
    {(location.state as { fromHome?: boolean } | null)?.fromHome && (
      <button
        onClick={() => navigate('/dashboard')}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary-container text-primary hover:opacity-80 font-bold text-[13px] transition-opacity mb-3"
      >
        <ArrowLeft size={14} /> 시작 화면으로
      </button>
    )}
    <div className="flex flex-col relative bg-surface-container-low/20 rounded-[2rem] border border-white/40 shadow-2xl">
      {/* 1. 상단 학급 선택기 (기존 사이드바에서 수평형으로 전환) */}
      <ClassSelector
        classes={classes}
        activeClassId={activeClassId}
        onSelectClass={setActiveClassId}
        onCreateClass={() => {
          if (isDemoTeacher(user)) {
            showToast('체험 계정에서는 새 학급을 만들 수 없어요. 무료로 가입하면 나만의 학급을 만들 수 있어요!');
            return;
          }
          setBreakGenNew(DEFAULT_BREAK_GEN);
          setIsCreateModalOpen(true);
        }}
        schoolName={profile?.school_name || ''}
        onSchoolSettings={() => navigate('/settings')}
        onEditClass={handleOpenEditClass}
        onDeleteClass={handleDeleteClass}
        currentUserId={user?.id}
        schoolSchedules={schoolSchedules}
        projectProDaysLeft={(() => {
          // 유료 플랜·베타가 아니고 프로젝트 기간제 Pro만 남은 경우에만 표시 (Settings의 isProjectPro와 동일 조건)
          const until = profile?.project_pro_until ? new Date(profile.project_pro_until).getTime() : 0;
          if (!until || until <= Date.now()) return null;
          if (['pro', 'school', 'admin'].includes(profile?.plan ?? 'free')) return null;
          if (profile?.beta_expires_at && new Date(profile.beta_expires_at) > new Date()) return null;
          return Math.ceil((until - Date.now()) / 86400000);
        })()}
        onOpenArchive={() => {
          setArchiveModalTab('archived');
          fetchArchivedClasses();
          setIsArchiveModalOpen(true);
        }}
        onOpenClosedClasses={() => {
          setArchiveModalTab('closed');
          setIsArchiveModalOpen(true);
        }}
        closedClassesCount={classes.filter(isClassClosed).length}
      />

      {/* 2. 메인 대시보드 영역 (통합 스크롤) */}
      <main className="flex flex-col relative">
        <div className="fixed top-24 right-4 md:right-10 z-[9999] flex flex-col gap-3 pointer-events-none max-w-[calc(100vw-2rem)]">
          <AnimatePresence>
            {realtimeToasts.map((toast) => (
              <motion.div
                key={toast.id}
                initial={{ opacity: 0, x: 60, scale: 0.9 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 60, scale: 0.9 }}
                className="bg-neutral-900/90 backdrop-blur-xl text-white px-8 py-5 rounded-[1.5rem] shadow-2xl text-sm font-black flex items-center gap-4 pointer-events-auto border border-white/10"
              >
                <div className="w-2.5 h-2.5 bg-primary rounded-full animate-pulse shadow-[0_0_12px_rgba(var(--primary-rgb),0.8)]" />
                {toast.msg}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        <div className="p-4 md:p-8 lg:p-12 max-w-[1600px] mx-auto w-full">
          {/* 상단 버튼 행 */}
          <div className="flex items-center justify-between mb-4 md:mb-6">
            {/* 전체 학생 검색 버튼 */}
            {classes.length > 0 && (
              <button
                onClick={() => setIsGlobalSearchOpen(true)}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:border-primary/40 hover:text-primary text-on-surface font-bold text-[15px] transition-colors"
              >
                <Search size={14} className="group-hover:scale-110 transition-transform" />
                <span>전체 학생 검색</span>
                <span className="hidden sm:inline text-[11px] font-bold text-neutral-500 bg-neutral-100 px-1.5 py-0.5 rounded-md">⌘K</span>
              </button>
            )}
            {/* 우측 버튼 그룹 */}
            <div className="ml-auto flex items-center gap-2">
              {/* 학교 그룹 관리 버튼 */}
              <button
                onClick={() => { fetchSchools(); setIsSchoolModalOpen(true); }}
                title="담당 선생님께 공유할 수 있는 학교 단위 묶음이에요 (공유 링크 생성 가능)"
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:border-primary/40 hover:text-primary text-on-surface font-bold text-[15px] transition-colors"
              >
                <GraduationCap size={14} />
                <span className="hidden sm:inline">학교 그룹</span>
              </button>
              {/* 이동 중 브리핑 버튼 */}
              {activeClassId && (
                <button
                  onClick={() => setIsBriefingOpen(true)}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:border-primary/40 hover:text-primary text-on-surface font-bold text-[15px] transition-colors"
                >
                  <Headphones size={14} />
                  <span className="hidden sm:inline">이동 중 브리핑</span>
                </button>
              )}
            </div>
          </div>

          {/* 학교 프로젝트 최상위 클래스 → 허브 뷰 */}
          {classInfo?.school_project_id && !classInfo?.parent_class_id && (
            <SchoolProjectHub
              classInfo={classInfo}
              onOpenResources={() => {
                if (activeClassId) fetchResources(activeClassId);
                setIsResourceModalOpen(true);
              }}
              onOpenProjectModal={async () => {
                if (!classInfo?.school_project_id) return;
                const { data } = await supabase
                  .from('school_projects')
                  .select('*')
                  .eq('id', classInfo.school_project_id)
                  .single();
                setEditingProject(data || null);
                setIsProjectModalOpen(true);
              }}
              onSaved={async () => {
                if (!activeClassId) return;
                const { data } = await supabase.from('classes').select('*').eq('id', activeClassId).single();
                if (data) {
                  setClassInfo(data);
                  setClasses(prev => prev.map(c => c.id === data.id ? data : c));
                }
              }}
            />
          )}

          {/* 진행 중인 학급이 하나도 없을 때(전부 종료됨) 안내 */}
          {!loading && !activeClassId && classes.length > 0 && (
            <div className="flex flex-col items-center text-center gap-4 py-16 md:py-24 px-6 border border-dashed border-slate-300 dark:border-slate-700 rounded-3xl bg-surface-container-lowest">
              <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                <Lock size={24} className="text-slate-500" />
              </div>
              <div>
                <p className="text-xl font-black text-on-surface">현재 진행 중인 학급이 없어요</p>
                <p className="mt-2 text-[15px] text-on-surface-variant leading-relaxed">
                  지금 있는 학급은 모두 수업이 끝났어요.<br />새 학급을 만들거나, 종료된 학급을 열어 볼 수 있어요.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  onClick={() => {
                    if (isDemoTeacher(user)) {
                      showToast('체험 계정에서는 새 학급을 만들 수 없어요. 무료로 가입하면 나만의 학급을 만들 수 있어요!');
                      return;
                    }
                    setBreakGenNew(DEFAULT_BREAK_GEN);
                    setIsCreateModalOpen(true);
                  }}
                  className="px-5 py-3 rounded-xl bg-primary text-white font-bold text-[15px] hover:opacity-90 transition-opacity"
                >
                  새 학급 만들기
                </button>
                <button
                  onClick={() => { setArchiveModalTab('closed'); setIsArchiveModalOpen(true); }}
                  className="px-5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-surface-container-lowest text-on-surface font-bold text-[15px] hover:border-primary/40 hover:text-primary transition-colors"
                >
                  종료된 학급 보기 ({classes.filter(isClassClosed).length})
                </button>
              </div>
            </div>
          )}

          {/* 2.1 Cohesive Segmented Control - 일반 클래스만 표시 */}
          {!(!loading && !activeClassId && classes.length > 0) && (!classInfo?.school_project_id || classInfo?.parent_class_id) && (
          <>
          <ActivityProvider>
          <div className="mb-8 md:mb-10 border-b border-slate-200 dark:border-slate-700">
            <div
              ref={tabBarRef}
              onMouseDown={handleTabBarMouseDown}
              onMouseMove={handleTabBarMouseMove}
              onMouseUp={endTabBarDrag}
              onMouseLeave={endTabBarDrag}
              onWheel={handleTabBarWheel}
              onClickCapture={handleTabBarClickCapture}
              className="flex items-stretch gap-0.5 overflow-x-auto overflow-y-hidden max-w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,#000_calc(100%-32px),transparent)] cursor-grab active:cursor-grabbing select-none"
            >
              {[
                { id: 'list', label: '전체 명단', icon: LayoutDashboard },
                { id: 'attendance', label: '출석 체크', icon: ClipboardList },
                { id: 'activities', label: '수업 활동', icon: Radio },
                { id: 'teacher_materials', label: '선생님 자료', icon: Lock },
                { id: 'groups', label: '조 편성', icon: Layers, divider: true },
                { id: 'board', label: '우리반 보드', icon: Users2 },
                { id: 'notice', label: '공지사항', icon: Megaphone },
                { id: 'units', label: '단원 관리', icon: BookOpen, divider: true },
                { id: 'grading', label: '결과 일괄 채점', icon: Wand2 },
                { id: 'ai', label: 'AI 분석 인사이트', icon: Sparkles }
              ].map((tab) => {
                const isActive = activeTab === tab.id;
                const pendingBadge = tab.id === 'list'
                  ? students.reduce((acc, st) => acc + (st.pending_obs_ids?.length || 0), 0)
                  : 0;
                return (
                  <div key={tab.id} className="flex items-stretch shrink-0">
                    {tab.divider && <span aria-hidden className="self-center w-px h-6 bg-slate-200 dark:bg-slate-700 mx-2" />}
                    <button
                      data-tour={tab.id === 'list' ? 'tab-list' : tab.id === 'grading' ? 'tab-grading' : tab.id === 'attendance' ? 'tab-attendance' : tab.id === 'board' ? 'tab-board' : tab.id === 'activities' ? 'tab-activities' : undefined}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => {
                        setActiveTab(tab.id as 'list' | 'ai' | 'units' | 'attendance' | 'board' | 'groups' | 'notice' | 'teacher_materials' | 'grading' | 'activities');
                        if (tab.id === 'board' && activeClassId) fetchBoard(activeClassId);
                        if (tab.id === 'notice' && activeClassId) fetchAnnouncements(activeClassId);
                        if (tab.id === 'teacher_materials' && activeClassId) fetchPrivateMaterials(activeClassId);
                      }}
                      className={`relative flex items-center gap-2 px-3 py-3 text-[15px] font-semibold whitespace-nowrap border-b-[3px] -mb-px transition-colors ${
                        isActive
                          ? 'text-primary font-bold border-primary'
                          : 'text-on-surface-variant border-transparent hover:text-on-surface hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <tab.icon size={16} className={isActive ? 'text-primary' : 'text-on-surface-variant/60'} />
                      <span>{tab.label}</span>
                      {pendingBadge > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-primary text-white text-[12px] font-black inline-flex items-center justify-center">
                          {pendingBadge}
                        </span>
                      )}
                      {tab.id === 'activities' && <ActivityTabMark />}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {classInfo?.school_project_id && classInfo?.parent_class_id && classInfo?.assigned_teacher_id === user?.id && (
            <InstructorStartGuide schoolProjectId={classInfo.school_project_id} />
          )}

          <ActivityStrip onOpenTab={() => setActiveTab('activities')} />
          <ActivityPanel visible={activeTab === 'activities'}>
            {classInfo?.school_project_id && classInfo?.parent_class_id && classInfo?.assigned_teacher_id === user?.id && (
              <ClassProjectSurveyPanel classId={classInfo.id} />
            )}
            {classInfo?.school_project_id && classInfo?.parent_class_id && classInfo?.assigned_teacher_id === user?.id && (
              <ClassProjectQuizPanel classId={classInfo.id} teacherId={user!.id} />
            )}
            {classInfo && (classInfo.teacher_id === user?.id || classInfo.assigned_teacher_id === user?.id) && (
              <ClassOwnSurveyPanel classId={classInfo.id} teacherId={user!.id} />
            )}
            {classInfo && (classInfo.teacher_id === user?.id || classInfo.assigned_teacher_id === user?.id) && (
              <ClassProjectQuizPanel
                classId={classInfo.linked_class_id || classInfo.id}
                teacherId={user!.id}
                filter={classInfo.school_project_id && classInfo.parent_class_id ? 'own' : 'all'}
              />
            )}
            {classInfo && (classInfo.teacher_id === user?.id || classInfo.assigned_teacher_id === user?.id) && (
              <ClassLiveBoardPanel classId={classInfo.linked_class_id || classInfo.id} teacherId={user!.id} />
            )}
            {classInfo && (classInfo.teacher_id === user?.id || classInfo.assigned_teacher_id === user?.id) && (
              <ClassStudioProgressPanel
                classId={classInfo.linked_class_id || classInfo.id}
                supported={aiHubApps.some(app => (app.tags || []).includes(PROGRESS_APP_TAG) && Object.prototype.hasOwnProperty.call(enabledTools, `external:${app.id}`))}
              />
            )}
          </ActivityPanel>
          </ActivityProvider>

          {classInfo && (
            <ClassroomGuideTour
              activeTab={activeTab}
              classId={classInfo.id}
              eligible={!loading && !!(classInfo.school_project_id && classInfo.parent_class_id && classInfo.assigned_teacher_id === user?.id)}
              entryCode={classInfo.class_type !== 'homeroom' ? classInfo.entry_code : undefined}
              entryMode={classInfo.entry_mode || 'roster'}
              studentCount={realStudents.length}
              unit={unit}
            />
          )}

          <div className="xl:flex xl:items-start xl:gap-6 space-y-6 xl:space-y-0">
            <div className="min-w-0 flex-1">
          {loading && !classInfo ? (
            <DashboardSkeleton />
          ) : (
            <>
              {activeTab === 'units' && classInfo && (
                <div className="max-w-3xl mx-auto">
                  <UnitManager
                    classId={activeClassId!}
                    teacherId={user?.id || ''}
                  />
                </div>
              )}

              {activeTab === 'attendance' && classInfo && (
                <div className="max-w-4xl mx-auto" data-tour="attendance-panel">
                  <AttendanceTab classId={activeClassId!} students={sortedRealStudents} unit={unit} />
                </div>
              )}

              {activeTab === 'groups' && classInfo && (
                <div className="max-w-5xl mx-auto">
                  <GroupTab
                    classId={activeClassId!}
                    students={sortedRealStudents.map(s => ({ id: s.id, name: s.name, number: s.number }))}
                    onGroupsChanged={() => loadGroupMap(activeClassId!)}
                  />
                </div>
              )}

              {activeTab === 'grading' && classInfo && (
                <AutoGradingPanel
                  unit={unit}
                  classId={activeClassId!}
                  teacherId={user?.id || ''}
                  weeklyPlan={classInfo.weekly_plan || []}
                  students={sortedRealStudents.map(s => ({ id: s.id, name: s.name, number: s.number }))}
                />
              )}

              {activeTab === 'ai' && classInfo && (
                <div className="min-h-[600px] flex flex-col items-center justify-center">
                  <AIInsightBanner
                    className={classInfo.name}
                    classId={activeClassId ?? undefined}
                    students={sortedRealStudents}
                    onOpenReport={() => setIsAIReportOpen(true)}
                    onOpenChat={() => { setAiChatFocusStudentId(null); setIsAIChatOpen(true); }}
                  />
                  {sortedRealStudents.length > 0 && (
                     <p className="mt-10 text-on-surface-variant/70 text-sm font-bold flex items-center gap-2">
                       <Sparkles size={16} /> 
                       명단 데이터를 기반으로 분석된 실시간 결과입니다.
                     </p>
                  )}
                </div>
              )}

              {activeTab === 'board' && activeClassId && (
                <div>
                  {/* 보드 헤더 */}
                  <div className="flex items-center justify-between mb-8 flex-wrap gap-4" data-tour="board-header">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-indigo-100 flex items-center justify-center">
                        <Users2 size={20} className="text-indigo-600" />
                      </div>
                      <div>
                        <h2 className="text-xl font-bold">우리반 보드</h2>
                        <p className="text-[14px] text-on-surface-variant/80 font-bold">승인된 활동 기록·결과를 한눈에</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => activeClassId && fetchBoard(activeClassId)}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 font-bold text-[14px] hover:bg-indigo-100 transition-all"
                      >
                        <RefreshCw size={13} /> 새로고침
                      </button>
                      <button
                        onClick={() => window.open(`/board/${activeClassId}`, '_blank')}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold text-[14px] hover:bg-indigo-700 transition-all shadow-sm"
                      >
                        <Maximize2 size={13} /> 전체화면
                      </button>
                    </div>
                  </div>

                  {/* 필터 바 */}
                  <div className="flex items-center gap-3 mb-8 flex-wrap">
                    <div className="flex items-center gap-1 bg-slate-100 rounded-xl p-1">
                      {[
                        { key: 'all', label: '전체' },
                        { key: 'obs', label: '📝 활동 기록' },
                        { key: 'result', label: '📁 결과' },
                      ].map(f => (
                        <button
                          key={f.key}
                          onClick={() => setBoardTypeFilter(f.key as any)}
                          className={`px-3 py-1.5 rounded-lg text-[14px] font-bold transition-all ${
                            boardTypeFilter === f.key ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5 overflow-x-auto">
                      <button
                        onClick={() => setBoardWeekFilter('all')}
                        className={`shrink-0 px-3 py-1.5 rounded-xl text-[14px] font-bold border transition-all ${
                          boardWeekFilter === 'all' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-500 border-slate-200 hover:border-indigo-300'
                        }`}
                      >
                        전체 {unit}
                      </button>
                      {Array.from(new Set(boardPosts.map(p => p.week_number).filter(Boolean))).sort((a, b) => a - b).map(w => (
                        <button
                          key={w}
                          onClick={() => setBoardWeekFilter(w)}
                          className={`shrink-0 px-3 py-1.5 rounded-xl text-[14px] font-bold border transition-all ${
                            boardWeekFilter === w ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-500 border-slate-200 hover:border-indigo-300'
                          }`}
                        >
                          {w}{unit}
                        </button>
                      ))}
                    </div>
                    <div className="ml-auto">
                      <BoardDownloadButton
                        weekFilter={boardWeekFilter}
                        unit={unit}
                        posts={filterBoardPosts(boardPosts, { type: boardTypeFilter, week: boardWeekFilter, query: boardSearch })}
                      />
                    </div>
                  </div>

                  {/* 보기 방식(전체/개인별/조별) + 검색 */}
                  <div className="flex items-center gap-3 mb-6 flex-wrap">
                    <BoardViewToggle value={boardView} onChange={setBoardView} />
                    <BoardSearchBox value={boardSearch} onChange={setBoardSearch} />
                  </div>

                  <NewArrivalToast count={boardNewCount} onClose={dismissBoardNew} />
                  <BoardConnBanner show={boardConnError} onRetry={() => activeClassId && fetchBoard(activeClassId)} />

                  {/* 보드 콘텐츠 */}
                  {boardLoading ? (
                    <div className="flex items-center justify-center py-24">
                      <Loader2 size={32} className="animate-spin text-indigo-400" />
                    </div>
                  ) : (() => {
                    const filtered = filterBoardPosts(boardPosts, { type: boardTypeFilter, week: boardWeekFilter, query: boardSearch });
                    if (boardPosts.length === 0) return (
                      <div className="flex flex-col items-center py-24 space-y-4">
                        <div className="w-20 h-20 rounded-2xl bg-indigo-50 flex items-center justify-center">
                          <StickyNote size={36} className="text-indigo-200" />
                        </div>
                        <p className="font-bold text-on-surface opacity-60">아직 승인된 게시물이 없어요</p>
                        <p className="text-sm text-on-surface-variant/75 font-bold">학생 제출물을 승인하면 보드에 나타납니다</p>
                      </div>
                    );
                    const sections = buildBoardSections(filtered, boardView);
                    const tilesMode = boardView === 'tiles';
                    const paged = limitSections(sections, paging.limit);
                    const shownSections = tilesMode ? sections.filter((s) => s.key === paging.openTile) : paged.sections;
                    if (filtered.length === 0 || sections.length === 0) return <BoardNoMatch query={boardSearch} mode={boardView} />;
                    return (
                      <>
                      <RecentStrip posts={filtered} now={boardNow} onOpen={setBoardSelectedPost} />
                      {tilesMode && <BoardNameTiles sections={sections} now={boardNow} openKey={paging.openTile} onToggle={paging.toggleTile} />}
                      {shownSections.map(section => (
                      <div key={section.key} className="mb-10">
                      <BoardSectionHeader section={section} />
                      <BoardSectionPosts
                        section={section}
                        variant="teacher"
                        ctx={{
                          unit: toUnitLabel(classes.find((c: any) => c.id === activeClassId)?.unit_label),
                          now: boardNow,
                          freshKeys: boardFreshKeys,
                          onOpen: setBoardSelectedPost,
                          onOpenFile: (f) => openResultFile(f, setViewerFile),
                        }}
                      />
                      </div>
                      ))}
                      {!tilesMode && <BoardMoreButton shown={paged.shown} total={paged.total} onMore={paging.more} />}
                      </>
                    );
                  })()}
                </div>
              )}

              {/* ─── 공지사항 탭 ─── */}
              {activeTab === 'notice' && activeClassId && (
                <div className="max-w-2xl mx-auto space-y-6">
                  {/* 헤더 */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-amber-100 flex items-center justify-center">
                        <Megaphone size={20} className="text-amber-600" />
                      </div>
                      <div>
                        <h2 className="text-xl font-bold">공지사항</h2>
                        <p className="text-[14px] text-on-surface-variant/70 font-bold">학생에게 전달할 공지를 작성하세요</p>
                      </div>
                    </div>
                    <button
                      onClick={() => setShowAnnouncementForm(v => !v)}
                      className="flex items-center gap-2 px-4 py-2.5 bg-amber-500 text-white rounded-2xl text-sm font-bold hover:bg-amber-600 transition-all active:scale-95 shadow-sm"
                    >
                      <Plus size={16} /> 공지 작성
                    </button>
                  </div>

                  {/* 작성 폼 */}
                  {showAnnouncementForm && (
                    <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
                      className="p-5 bg-amber-50 border border-amber-200 rounded-2xl space-y-3">
                      <input
                        value={announcementForm.title}
                        onChange={e => setAnnouncementForm(f => ({ ...f, title: e.target.value }))}
                        placeholder="공지 제목"
                        className="w-full px-4 py-3 rounded-2xl border border-amber-200 bg-white text-sm font-bold focus:outline-none focus:ring-2 focus:ring-amber-400 placeholder:font-normal"
                      />
                      <div className="rounded-2xl border border-amber-200 overflow-hidden bg-white">
                        <RichEditor
                          value={announcementForm.content}
                          onChange={content => setAnnouncementForm(f => ({ ...f, content }))}
                          minHeight="140px"
                          stickyToolbar={false}
                        />
                      </div>
                      <div className="flex gap-2 justify-end">
                        <button onClick={() => { setShowAnnouncementForm(false); setAnnouncementForm({ title: '', content: '' }); }}
                          className="px-4 py-2 rounded-xl text-sm font-bold text-on-surface-variant hover:bg-amber-100 transition-all">취소</button>
                        <button onClick={handleAddAnnouncement} disabled={savingAnnouncement}
                          className="flex items-center gap-2 px-5 py-2 rounded-xl bg-amber-500 text-white text-sm font-bold hover:bg-amber-600 transition-all disabled:opacity-50">
                          {savingAnnouncement ? <Loader2 size={14} className="animate-spin" /> : null}
                          등록
                        </button>
                      </div>
                    </motion.div>
                  )}

                  {/* 목록 */}
                  {announcementLoading ? (
                    <div className="flex items-center justify-center py-12">
                      <Loader2 size={24} className="animate-spin text-amber-500" />
                    </div>
                  ) : announcements.length === 0 ? (
                    <div className="text-center py-16 text-on-surface-variant">
                      <Megaphone size={40} className="mx-auto mb-3 opacity-20" />
                      <p className="text-sm font-bold">아직 공지사항이 없습니다</p>
                      <p className="text-[14px] mt-1">위 버튼으로 첫 공지를 작성해보세요</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {announcements.map(a => (
                        <motion.div key={a.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                          className={`p-5 rounded-2xl border-2 ${a.is_visible === false ? 'border-surface-container bg-surface-container/40 opacity-60' : a.is_pinned ? 'border-amber-400 bg-amber-50' : 'border-surface-container bg-white'}`}>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap mb-1">
                                {a.is_pinned && (
                                  <span className="flex items-center gap-1 text-[14px] font-bold px-2 py-0.5 bg-amber-200 text-amber-800 rounded-full">
                                    <Pin size={9} /> 고정
                                  </span>
                                )}
                                {a.is_visible === false && (
                                  <span className="flex items-center gap-1 text-[14px] font-bold px-2 py-0.5 bg-surface-container-high text-on-surface-variant/60 rounded-full">
                                    <EyeOff size={9} /> 학생에게 숨김
                                  </span>
                                )}
                                <p className="text-sm font-bold">{a.title}</p>
                              </div>
                              {a.content && (
                                <div className="mt-1">
                                  <ReactMarkdown components={announcementMdComponents} remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw]}>
                                    {a.content}
                                  </ReactMarkdown>
                                </div>
                              )}
                              <p className="text-[14px] text-on-surface-variant font-bold mt-2">
                                {new Date(a.created_at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => handleToggleAnnouncementVisibility(a.id, a.is_visible !== false)}
                                disabled={togglingVisibilityId === a.id}
                                className={`p-2 rounded-xl transition-all ${a.is_visible === false ? 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high' : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'}`}
                                title={a.is_visible === false ? '학생에게 공개하기' : '학생에게 숨기기'}
                              >
                                {togglingVisibilityId === a.id ? <Loader2 size={13} className="animate-spin" /> : a.is_visible === false ? <EyeOff size={13} /> : <Eye size={13} />}
                              </button>
                              <button
                                onClick={() => handleTogglePin(a.id, a.is_pinned)}
                                disabled={pinningAnnouncementId === a.id}
                                className={`p-2 rounded-xl transition-all ${a.is_pinned ? 'bg-amber-200 text-amber-700 hover:bg-amber-300' : 'bg-surface-container text-on-surface-variant hover:bg-amber-100 hover:text-amber-600'}`}
                                title={a.is_pinned ? '핀 해제' : '상단 고정'}
                              >
                                {pinningAnnouncementId === a.id ? <Loader2 size={13} className="animate-spin" /> : <Pin size={13} />}
                              </button>
                              <button
                                onClick={() => handleDeleteAnnouncement(a.id)}
                                disabled={deletingAnnouncementId === a.id}
                                className="p-2 rounded-xl bg-surface-container text-on-surface-variant hover:bg-red-100 hover:text-red-500 transition-all"
                                title="삭제"
                              >
                                {deletingAnnouncementId === a.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                              </button>
                            </div>
                          </div>
                        </motion.div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ─── 선생님 전용 자료 탭 ─── */}
              {activeTab === 'teacher_materials' && activeClassId && (
                <div className="max-w-2xl mx-auto space-y-6">
                  {classInfo?.school_project_id && classInfo?.parent_class_id && (
                    <ProjectMaterialsForTeacher schoolId={classInfo.school_project_id} classId={classInfo.id} unit={unit} />
                  )}
                  {/* 헤더 */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-violet-100 flex items-center justify-center">
                        <Lock size={20} className="text-violet-600" />
                      </div>
                      <div>
                        <h2 className="text-xl font-bold">선생님 전용 자료</h2>
                        <p className="text-[14px] text-on-surface-variant/70 font-bold">학생에게 보이지 않는 교사 전용 노트 · 링크</p>
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        if (showPrivateMatForm && !editingPrivateMatId) {
                          setShowPrivateMatForm(false);
                        } else {
                          setEditingPrivateMatId(null);
                          setPrivateMatForm({ title: '', content: '', type: 'note', url: '', file: null, materialId: null });
                          setShowPrivateMatForm(true);
                        }
                      }}
                      className="flex items-center gap-2 px-4 py-2.5 bg-violet-600 text-white rounded-2xl text-sm font-bold hover:bg-violet-700 transition-all active:scale-95 shadow-sm"
                    >
                      <Plus size={16} /> 자료 추가
                    </button>
                  </div>

                  {/* 작성 폼 */}
                  {showPrivateMatForm && (
                    <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
                      className="p-5 bg-violet-50 border border-violet-200 rounded-2xl space-y-3">
                      {editingPrivateMatId && (
                        <p className="text-[14px] font-bold text-violet-600">자료 수정 중</p>
                      )}
                      <div className="flex gap-2">
                        {(['note', 'link', 'file', 'material'] as const).map(t => (
                          <button key={t}
                            disabled={!!editingPrivateMatId && privateMatForm.type !== t}
                            onClick={() => setPrivateMatForm(f => ({ ...f, type: t, file: null, materialId: t === 'material' ? f.materialId : null }))}
                            className={`flex-1 py-2 rounded-xl text-[14px] font-bold transition-all ${privateMatForm.type === t ? 'bg-violet-600 text-white' : 'bg-white text-on-surface-variant border border-violet-200 hover:bg-violet-100'} ${!!editingPrivateMatId && privateMatForm.type !== t ? 'opacity-30 cursor-not-allowed hover:bg-white' : ''}`}>
                            {t === 'note' ? '📝 노트' : t === 'link' ? '🔗 링크' : t === 'file' ? '📎 파일' : '🔗 자료함'}
                          </button>
                        ))}
                      </div>
                      <input
                        value={privateMatForm.title}
                        onChange={e => setPrivateMatForm(f => ({ ...f, title: e.target.value }))}
                        placeholder="제목"
                        className="w-full px-4 py-3 rounded-2xl border border-violet-200 bg-white text-sm font-bold focus:outline-none focus:ring-2 focus:ring-violet-400 placeholder:font-normal"
                      />
                      {privateMatForm.type === 'material' ? (
                        privateMatForm.materialId ? (
                          <div className="flex items-center gap-3 p-4 bg-white border border-violet-200 rounded-2xl">
                            <div className="w-9 h-9 rounded-xl bg-secondary/10 text-secondary flex items-center justify-center shrink-0">
                              <Library size={16} />
                            </div>
                            <p className="flex-1 text-sm font-bold truncate">{privateMatForm.title || '선택된 자료'}</p>
                            <button onClick={() => setShowMaterialPicker(true)}
                              className="px-3 py-1.5 rounded-xl text-[14px] font-bold text-violet-600 hover:bg-violet-100 transition-all shrink-0">
                              다시 선택
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setShowMaterialPicker(true)}
                            className="w-full flex flex-col items-center gap-2 p-4 bg-white border-2 border-dashed border-violet-200 rounded-2xl hover:border-violet-400 transition-all"
                          >
                            <Library size={20} className="text-violet-400" />
                            <span className="text-[14px] font-bold text-on-surface-variant">자료에디터 · 공통 자료함에서 선택</span>
                          </button>
                        )
                      ) : privateMatForm.type === 'note' ? (
                        <textarea
                          value={privateMatForm.content}
                          onChange={e => setPrivateMatForm(f => ({ ...f, content: e.target.value }))}
                          placeholder="노트 내용"
                          rows={5}
                          className="w-full px-4 py-3 rounded-2xl border border-violet-200 bg-white text-sm font-bold focus:outline-none focus:ring-2 focus:ring-violet-400 placeholder:font-normal resize-none"
                        />
                      ) : privateMatForm.type === 'link' ? (
                        <input
                          value={privateMatForm.url}
                          onChange={e => setPrivateMatForm(f => ({ ...f, url: e.target.value }))}
                          placeholder="https://..."
                          className="w-full px-4 py-3 rounded-2xl border border-violet-200 bg-white text-sm font-bold focus:outline-none focus:ring-2 focus:ring-violet-400 placeholder:font-normal"
                        />
                      ) : (
                        (() => {
                          const overLimit = !!privateMatForm.file && privateMatForm.file.size > 50 * 1024 * 1024;
                          const sizeMB = privateMatForm.file ? (privateMatForm.file.size / (1024 * 1024)).toFixed(1) : null;
                          const editingFileName = editingPrivateMatId ? privateMatList.find(m => m.id === editingPrivateMatId)?.file_name : null;
                          return (
                            <div className="space-y-1.5">
                              {editingFileName && !privateMatForm.file && (
                                <p className="text-[14px] font-bold text-on-surface-variant/60">현재 파일: {editingFileName} (새 파일을 선택하면 교체됩니다)</p>
                              )}
                              <label {...plainDrop(files => setPrivateMatForm(prev => ({ ...prev, file: files[0] })))} className={`flex flex-col items-center gap-2 p-4 bg-white border-2 border-dashed rounded-2xl cursor-pointer transition-all data-[over=true]:border-primary data-[over=true]:bg-primary/5 ${overLimit ? 'border-red-400 hover:border-red-500' : 'border-violet-200 hover:border-violet-400'}`}>
                                <Upload size={20} className={overLimit ? 'text-red-400' : 'text-violet-400'} />
                                <span className={`text-[14px] font-bold ${overLimit ? 'text-red-500' : 'text-on-surface-variant'}`}>
                                  {privateMatForm.file ? privateMatForm.file.name : (editingFileName ? '새 파일 선택 (선택 안 하면 기존 파일 유지)' : '파일 선택 또는 끌어다 놓기 (PDF, PPT, HWP 등)')}
                                </span>
                                {sizeMB && (
                                  <span className={`text-[14px] font-bold ${overLimit ? 'text-red-500' : 'text-on-surface-variant'}`}>
                                    {sizeMB}MB {overLimit ? '— 50MB 초과! 더 작은 파일을 선택해주세요' : '/ 50MB'}
                                  </span>
                                )}
                                {!privateMatForm.file && !editingFileName && (
                                  <span className="text-[14px] text-on-surface-variant/60 font-bold">최대 50MB</span>
                                )}
                                <input type="file" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) setPrivateMatForm(prev => ({ ...prev, file: f })); }} />
                              </label>
                            </div>
                          );
                        })()
                      )}
                      <div className="flex gap-2 justify-end">
                        <button onClick={() => { setShowPrivateMatForm(false); setEditingPrivateMatId(null); setPrivateMatForm({ title: '', content: '', type: 'note', url: '', file: null, materialId: null }); }}
                          className="px-4 py-2 rounded-xl text-sm font-bold text-on-surface-variant hover:bg-violet-100 transition-all">취소</button>
                        <button onClick={handleSavePrivateMat} disabled={savingPrivateMat || (privateMatForm.type === 'file' && !!privateMatForm.file && privateMatForm.file.size > 50 * 1024 * 1024) || (privateMatForm.type === 'material' && !privateMatForm.materialId)}
                          className="flex items-center gap-2 px-5 py-2 rounded-xl bg-violet-600 text-white text-sm font-bold hover:bg-violet-700 transition-all disabled:opacity-50">
                          {savingPrivateMat ? <Loader2 size={14} className="animate-spin" /> : null}
                          {editingPrivateMatId ? '수정 완료' : '저장'}
                        </button>
                      </div>
                    </motion.div>
                  )}

                  {showMaterialPicker && user && (
                    <ImportMaterialModal
                      userId={user.id}
                      onClose={() => setShowMaterialPicker(false)}
                      onSelect={(m: ImportableMaterial) => {
                        setPrivateMatForm(f => ({ ...f, materialId: m.id, title: f.title.trim() ? f.title : m.title }));
                      }}
                    />
                  )}

                  {/* 목록 */}
                  {privateMatLoading ? (
                    <div className="flex items-center justify-center py-12">
                      <Loader2 size={24} className="animate-spin text-violet-500" />
                    </div>
                  ) : privateMatList.length === 0 ? (
                    <div className="text-center py-16 text-on-surface-variant">
                      <NotebookPen size={40} className="mx-auto mb-3 opacity-20" />
                      <p className="text-sm font-bold">아직 자료가 없습니다</p>
                      <p className="text-[14px] mt-1">위 버튼으로 첫 번째 전용 자료를 추가해보세요</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {privateMatList.map(m => (
                        <motion.div key={m.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                          className="p-5 rounded-2xl border border-violet-200 bg-white">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3 flex-1 min-w-0">
                              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${m.type === 'link' ? 'bg-blue-100' : m.type === 'file' ? 'bg-amber-100' : m.type === 'material' ? 'bg-secondary/10' : 'bg-violet-100'}`}>
                                {m.type === 'link' ? <Link2 size={16} className="text-blue-600" /> : m.type === 'file' ? <File size={16} className="text-amber-600" /> : m.type === 'material' ? <Library size={16} className="text-secondary" /> : <NotebookPen size={16} className="text-violet-600" />}
                              </div>
                              <div className="flex-1 min-w-0">
                                {m.type === 'material' ? (
                                  <button
                                    onClick={() => m.material_id && handleOpenLinkedMaterial(m.id, m.material_id)}
                                    disabled={openingPrivateMatId === m.id}
                                    className="flex items-center gap-2 text-sm font-bold hover:text-secondary transition-colors truncate text-left"
                                  >
                                    {openingPrivateMatId === m.id && <Loader2 size={12} className="animate-spin shrink-0" />}
                                    {m.title}
                                  </button>
                                ) : m.type === 'file' && m.file_path ? (
                                  <button
                                    onClick={async () => {
                                      const { data } = supabase.storage.from('student-attachments').getPublicUrl(m.file_path);
                                      const fileName = (m.file_name || '').toLowerCase();
                                      if (fileName.endsWith('.html') || fileName.endsWith('.htm')) {
                                        const res = await fetch(data.publicUrl);
                                        const text = await res.text();
                                        const blob = new Blob([text], { type: 'text/html' });
                                        window.open(URL.createObjectURL(blob), '_blank');
                                      } else {
                                        window.open(data.publicUrl, '_blank');
                                      }
                                    }}
                                    className="text-sm font-bold hover:text-amber-600 transition-colors truncate block text-left"
                                  >{m.title}</button>
                                ) : (
                                  <p className="text-sm font-bold">{m.title}</p>
                                )}
                                {m.type === 'link' && m.url && (
                                  <a href={m.url} target="_blank" rel="noopener noreferrer"
                                    className="flex items-center gap-1 text-[14px] font-bold text-blue-600 hover:underline mt-1 truncate">
                                    <ExternalLink size={11} />{m.url}
                                  </a>
                                )}
                                {m.type === 'file' && m.file_name && (
                                  <p className="text-[14px] text-on-surface-variant mt-1 truncate">{m.file_name}</p>
                                )}
                                {m.type === 'material' && (
                                  <p className="flex items-center gap-1 text-[14px] font-bold text-secondary mt-1">
                                    <Library size={10} /> 자료에디터 · 공통자료함 연동
                                  </p>
                                )}
                                {m.type === 'note' && m.content && (
                                  <button
                                    onClick={() => setSelectedPrivateMat(selectedPrivateMat?.id === m.id ? null : m)}
                                    className="text-[14px] font-bold text-on-surface-variant/60 hover:text-violet-600 mt-1 transition-colors text-left">
                                    {selectedPrivateMat?.id === m.id ? '접기 ▲' : '내용 보기 ▼'}
                                  </button>
                                )}
                                {selectedPrivateMat?.id === m.id && m.type === 'note' && (
                                  <p className="text-[14px] font-bold text-on-surface-variant mt-2 leading-relaxed whitespace-pre-wrap p-3 bg-violet-50 rounded-xl border border-violet-100">
                                    {m.content}
                                  </p>
                                )}
                                <p className="text-[14px] text-on-surface-variant font-bold mt-2">
                                  {new Date(m.created_at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {m.type === 'file' && m.file_path && (
                                <button
                                  onClick={async () => {
                                    const { data } = supabase.storage.from('student-attachments').getPublicUrl(m.file_path);
                                    const res = await fetch(data.publicUrl);
                                    const blob = await res.blob();
                                    const blobUrl = URL.createObjectURL(blob);
                                    const a = document.createElement('a');
                                    a.href = blobUrl;
                                    a.download = m.file_name || m.title;
                                    a.click();
                                    URL.revokeObjectURL(blobUrl);
                                  }}
                                  className="p-2 rounded-xl text-amber-600 hover:bg-amber-100 transition-all"
                                  title="다운로드"
                                >
                                  <Download size={13} />
                                </button>
                              )}
                            <button
                              onClick={() => handleEditPrivateMat(m)}
                              className="p-2 rounded-xl text-on-surface-variant hover:bg-violet-100 hover:text-violet-600 transition-all"
                              title="수정"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              onClick={() => handleDeletePrivateMat(m.id, m.file_path)}
                              disabled={deletingPrivateMatId === m.id}
                              className="p-2 rounded-xl text-on-surface-variant hover:bg-red-100 hover:text-red-500 transition-all">
                              {deletingPrivateMatId === m.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                            </button>
                            </div>
                          </div>
                        </motion.div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'list' && classInfo && realStudents.length === 0 && !(classInfo.entry_mode === 'live_roster' && !classInfo.live_roster_accepted) && (
                <div data-tour="entry-mode-banner" className="mb-6 flex flex-wrap items-center justify-between gap-3 px-5 py-4 bg-primary-container/50 border border-primary/30 rounded-xl">
                  <p className="text-[16px] font-medium text-on-surface">{classInfo.entry_mode === 'common_named' || classInfo.entry_mode === 'common_anon'
                    ? `지금은 '${classInfo.entry_mode === 'common_named' ? '이름만 입력' : '익명'}' 입장 방식이에요. 명단으로 입장하거나 다른 방식으로 바꿀 수 있어요.`
                    : '오늘 학생 명단이 없나요? 학생이 직접 입력하거나, 명단 없이 입장하게 바꿀 수 있어요.'}</p>
                  <button type="button" onClick={() => handleReopenEntryMode(classInfo)} className="px-4 py-2 rounded-xl bg-surface-container-lowest border border-slate-200 dark:border-slate-700 text-[15px] font-bold text-on-surface hover:border-primary/40 hover:text-primary transition-all">입장 방식 바꾸기</button>
                </div>
              )}

              {activeTab === 'list' && classInfo?.entry_mode === 'live_roster' && !classInfo.live_roster_accepted && (
                <LiveRosterPanel
                  classId={classInfo.id}
                  onReset={() => handleReopenEntryMode(classInfo)}
                  onAccepted={async () => {
                    const { data } = await supabase.from('classes').select('*').eq('id', classInfo.id).single();
                    if (data) {
                      setClassInfo(data);
                      setClasses(prev => prev.map(c => c.id === data.id ? data : c));
                    }
                    await fetchStudents(classInfo.id);
                    showToast('명단을 확정했어요. 학생 화면이 이름 선택 화면으로 넘어갑니다.');
                  }}
                />
              )}

              {activeTab === 'list' && classInfo && (() => {
                const now = new Date();
                const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                const autoClosedByDate = classInfo.end_date && classInfo.end_date < today;
                const isClosed = classInfo.is_closed || autoClosedByDate;
                return isClosed ? (
                  <div className="mb-6 flex items-center justify-between gap-4 px-6 py-4 bg-rose-50 border border-rose-200 rounded-2xl">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-rose-100 flex items-center justify-center shrink-0">
                        <Lock size={16} className="text-rose-500" />
                      </div>
                      <div>
                        <p className="text-sm font-black text-rose-700">수업이 종료된 학급입니다</p>
                        <p className="text-xs font-bold text-rose-400 mt-0.5">
                          {autoClosedByDate && !classInfo.is_closed
                            ? `종료일(${classInfo.end_date}) 경과로 자동 종료`
                            : '선생님이 수업 종료를 선언했습니다'}
                          · 학생의 활동기록·결과 제출이 차단됩니다.
                        </p>
                      </div>
                    </div>
                    {!autoClosedByDate && (
                      <button
                        onClick={() => handleToggleClassClosed(classInfo.id, true)}
                        className="shrink-0 flex items-center gap-1.5 px-4 py-2 bg-white border border-rose-200 text-rose-600 rounded-xl text-xs font-black hover:bg-rose-100 transition-all"
                      >
                        <Unlock size={13} /> 수업 재개
                      </button>
                    )}
                  </div>
                ) : null;
              })()}

              {(classInfo?.teacher_id === user?.id || classInfo?.assigned_teacher_id === user?.id) && students.some((st: any) => st.pending) && (
                <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4">
                  <p className="text-sm font-black text-amber-800">임시 학생 {students.filter((st: any) => st.pending).length}명, 확정할까요?</p>
                  <p className="text-xs font-bold text-amber-700/80 mt-0.5">보조 선생님이 수업 중에 넣은 친구예요. 확정하면 정식 학생이 되고, 지우면 출석 기록도 함께 사라져요.</p>
                  <ul className="mt-3 space-y-2">
                    {students.filter((st: any) => st.pending).map((st: any) => (
                      <li key={st.id} className="flex items-center gap-2 bg-white border border-amber-100 rounded-xl px-3 py-2">
                        <span className="flex-1 min-w-0 text-sm font-bold text-gray-800 [overflow-wrap:anywhere]">{st.name}{st.number !== '-' && <span className="ml-1.5 text-xs text-gray-400">{st.number}번</span>}</span>
                        <button type="button" onClick={() => handleConfirmPendingStudent(st.id)} className="shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-black">확정</button>
                        <button type="button" onClick={() => handleDeleteStudent(st.id, st.name)} className="shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 text-xs font-bold">삭제</button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {activeTab === 'list' && (
                classInfo?.class_type === 'homeroom' ? (
                  <HomeroomDashboard
                    classInfo={classInfo}
                    students={sortedRealStudents}
                    onInviteTeachers={async () => {
                      if (classInfo?.school_project_id) {
                        const { data } = await supabase
                          .from('school_projects')
                          .select('*')
                          .eq('id', classInfo.school_project_id)
                          .single();
                        setEditingProject(data || null);
                        setIsProjectModalOpen(true);
                      } else {
                        setUpgradeModalReason('teacher_invite');
                      }
                    }}
                    onSelectStudent={(id) => {
                      setDetailedStudentId(id);
                      setIsDrawerOpen(true);
                    }}
                    searchQuery={searchQuery}
                    setSearchQuery={setSearchQuery}
                    copySuccess={copySuccess}
                    onCopyCode={handleCopyLink}
                    selectedIds={selectedStudentIds}
                    onSelectStudentToggle={handleSelectStudent}
                    onSelectAll={handleSelectAll}
                    onAddStudent={() => setIsStudentModalOpen(true)}
                    linkedClasses={linkedClasses}
                    onSelectClass={(id) => setActiveClassId(id)}
                    onEditStudent={handleEditStudent}
                    onDeleteStudent={(id) => handleDeleteStudent(id, students.find(s => s.id === id)?.name || '')}
                    onMarkTeacher={handleMarkTeacher}
                    onBulkApprove={handleBulkApprove}
                    onResetPin={handleResetPin}
                    groupMap={groupMap}
                  />
                ) : (
                  <SubjectDashboard
                    classInfo={classInfo}
                    students={sortedRealStudents}
                    viewMode={viewMode}
                    setViewMode={setViewMode}
                    searchQuery={searchQuery}
                    setSearchQuery={setSearchQuery}
                    onAddStudent={() => setIsStudentModalOpen(true)}
                    onEditStudent={handleEditStudent}
                    onDeleteStudent={(id) => handleDeleteStudent(id, students.find(s => s.id === id)?.name || '')}
                    onMarkTeacher={handleMarkTeacher}
                    onNavigateAI={(id) => {
                      setDetailedStudentId(id);
                      setIsDrawerOpen(true);
                    }}
                    onSort={handleSort}
                    sortConfig={sortConfig}
                    selectedIds={selectedStudentIds}
                    onSelectStudent={handleSelectStudent}
                    onSelectAll={handleSelectAll}
                    onBulkApprove={handleBulkApprove}
                    onResetPin={handleResetPin}
                    groupMap={groupMap}
                    statsRefreshKey={statsRefreshKey}
                  />
                )
              )}

              {activeTab === 'list' && tempParticipants.length > 0 && (
                <div className="mt-4 rounded-2xl border border-dashed border-primary/40 bg-primary/5 p-4" data-testid="temp-participants">
                  <p className="text-sm font-black text-primary mb-1">선생님 · 임시 참여자 {tempParticipants.length}명</p>
                  <p className="text-sm text-on-surface-variant mb-3">테스트로 학생처럼 들어온 선생님이에요. 학생 수·출석·조 편성·결과 공유에는 포함되지 않아요.</p>
                  <div className="flex flex-wrap gap-2">
                    {tempParticipants.map((t: any) => (
                      <span key={t.id} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-primary/20 text-sm font-bold">
                        {t.name}
                        <span className="text-xs font-black text-primary">선생님</span>
                        <button
                          onClick={() => handleUnmarkTeacher(t.id)}
                          className="text-on-surface-variant/60 hover:text-primary text-xs font-bold"
                          title="학생으로 되돌리기"
                        >학생으로 되돌리기</button>
                        <button
                          onClick={() => handleDeleteTempParticipant(t.id, t.name)}
                          className="text-on-surface-variant/60 hover:text-red-500 text-xs font-bold"
                          title="임시 참여자 지우기"
                        >지우기</button>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
            </div>
          {classInfo && activeTab === 'list' && (
            <ClassroomHelperRail
              userId={user?.id}
              classId={classInfo.id}
              entryCode={classInfo.class_type !== 'homeroom' ? classInfo.entry_code : undefined}
              studentCount={realStudents.length}
              rosterAccepted={classInfo.entry_mode !== 'live_roster' || !!classInfo.live_roster_accepted}
              lessonStarted={lessonStarted}
              onShowCode={classInfo.class_type !== 'homeroom' ? handleShowEntryCode : undefined}
              onGoRoster={() => setActiveTab('list')}
              onOpenActivities={openActivities}
              onGoAttendance={() => { markLessonStarted(); setActiveTab('attendance'); }}
              onOpenStudentPreview={() => setIsStudentPreviewOpen(true)}
              onOpenResources={() => {
                if (activeClassId) fetchResources(activeClassId);
                setIsResourceModalOpen(true);
              }}
              onOpenStudentPage={classInfo.entry_code ? handleOpenStudentPage : undefined}
              onOpenTeacherShareQR={() => setIsTeacherShareQRModalOpen(true)}
              galleryPending={galleryPending}
              onOpenSubmitLink={classInfo.school_project_id && classInfo.entry_code ? () => setIsSubmitLinkOpen(true) : undefined}
              onOpenGallery={classInfo.class_type !== 'homeroom' && user ? () => setIsGalleryOpen(true) : undefined}
              onExport={classInfo.class_type !== 'homeroom' ? handleExportCSV : undefined}
            />
          )}
          </div>
          </>
          )}
        </div>
      </main>

      {/* 2.5 Bulk Action Bar */}
      <AnimatePresence>
        {selectedStudentIds.length > 0 && (
          <motion.div 
            initial={{ y: 100, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 100, opacity: 0 }}
            className="fixed bottom-10 left-1/2 -translate-x-1/2 z-[1000] w-full max-w-xl px-4"
          >
            <div className="bg-neutral-900/90 backdrop-blur-2xl p-6 rounded-[1.75rem] border border-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.3)] flex items-center justify-between gap-8">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-primary rounded-2xl flex items-center justify-center text-white shadow-lg shadow-primary/20">
                  <Users size={20} />
                </div>
                <div>
                  <h4 className="text-white font-black text-lg tracking-tight">
                    <span className="text-primary">{selectedStudentIds.length}명</span> 선택됨
                  </h4>
                  <p className="text-xs text-neutral-300 font-bold uppercase tracking-widest">선택된 학생에 대해 일괄 작업</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button 
                  onClick={() => setSelectedStudentIds([])}
                  className="px-6 py-3 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-black transition-all"
                >
                  선택 취소
                </button>
                <button 
                  onClick={handleBulkMarkTeacher}
                  className="px-6 py-3 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-black transition-all flex items-center gap-2"
                >
                  <UserCog size={16} />
                  선생님으로 분류
                </button>
                <button 
                  onClick={handleBulkDelete}
                  className="px-8 py-3 bg-error hover:bg-error/90 text-white rounded-xl text-xs font-black shadow-lg shadow-error/20 transition-all active:scale-95 flex items-center gap-2"
                >
                  <Trash2 size={16} />
                  일괄 삭제
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 3. 모달 레이어 */}
      <GlobalStudentSearch
        isOpen={isGlobalSearchOpen}
        onClose={() => setIsGlobalSearchOpen(false)}
        classes={classes}
      />

      <AIReportModal
        isOpen={isAIReportOpen}
        onClose={() => setIsAIReportOpen(false)}
        className={classInfo?.name || ''}
        classId={activeClassId ?? undefined}
        students={realStudents}
      />

      <AIChatModal
        isOpen={isAIChatOpen}
        onClose={() => { setIsAIChatOpen(false); setAiChatFocusStudentId(null); }}
        className={classInfo?.name || ''}
        classId={activeClassId ?? undefined}
        students={realStudents}
        focusStudentId={aiChatFocusStudentId}
        onClearFocus={() => setAiChatFocusStudentId(null)}
      />

      <StudentDetailDrawer
        isOpen={isDrawerOpen}
        onClose={() => {
          setIsDrawerOpen(false);
          setDetailedStudentId(null);
        }}
        studentId={detailedStudentId}
        fromClassId={activeClassId || undefined}
        onAskAI={(studentId) => {
          setIsDrawerOpen(false);
          setDetailedStudentId(null);
          setAiChatFocusStudentId(studentId);
          setIsAIChatOpen(true);
        }}
      />

      <AnimatePresence>
        {isCreateModalOpen && (
          <BodyPortal><div className={`fixed inset-0 z-[500] flex items-center justify-center bg-on-surface/20 backdrop-blur-sm ${createModalFull ? 'p-0 overflow-hidden' : 'p-4 md:p-6 overflow-y-auto'}`} onClick={() => setIsCreateModalOpen(false)}>
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className={`w-full bg-white p-6 md:p-10 space-y-8 shadow-2xl border border-neutral-200 ${createModalFull ? 'max-w-none h-full overflow-y-auto rounded-none md:px-16 lg:px-24 md:py-12' : 'max-w-md rounded-[1.75rem] my-auto'}`} onClick={e => e.stopPropagation()}>
              <div className={`flex items-center gap-2 ${createModalFull ? 'justify-start max-w-3xl mx-auto w-full' : 'justify-center'}`}>
                <h3 className="text-2xl font-black text-neutral-900">새 학급 만들기</h3>
                <button type="button" onClick={() => setCreateModalFull(v => !v)} title={createModalFull ? '작게 보기' : '전체화면으로 보기'} className="hidden sm:flex p-2 rounded-xl text-neutral-400 hover:bg-neutral-100 hover:text-primary transition-all">
                  {createModalFull ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                </button>
              </div>
              <form onSubmit={handleCreateClass} className={`space-y-5 ${createModalFull ? 'max-w-3xl mx-auto w-full' : ''}`}>
                <div className="space-y-1.5">
                  <label className="text-xs font-black text-neutral-600 ml-1 uppercase tracking-widest">학급 명칭</label>
                  <input type="text" placeholder="예: 2학년 3반" value={newClassData.name} onChange={e => setNewClassData({...newClassData, name: e.target.value})} className="w-full px-5 py-3.5 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-xl font-bold text-neutral-900 transition-all outline-none placeholder:text-neutral-400" required />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-neutral-600 ml-1 uppercase tracking-widest flex items-center gap-1.5">
                    <CalendarDays size={13} /> 수업 기간 <span className="text-error">*</span>
                  </label>
                  <ClassPeriodInput
                    variant="neutral"
                    startDate={newClassData.start_date}
                    endDate={newClassData.end_date}
                    onChange={v => setNewClassData(prev => ({
                      ...prev,
                      start_date: v.startDate,
                      end_date: v.endDate,
                      // 날짜 직접 선택이면 출석 알림 날짜도 같은 날짜로 맞춤
                      ...(v.mode === 'dates'
                        ? { schedule_mode: 'dates' as const, class_specific_dates: v.dates }
                        : v.leftDatesMode && prev.schedule_mode === 'dates'
                          ? { schedule_mode: null, class_specific_dates: [] }
                          : {}),
                    }))}
                  />
                </div>

                <UnitLabelPicker
                  value={newClassData.unit_label ?? recommendUnit(newClassData)}
                  recommended={recommendUnit(newClassData)}
                  onChange={u => setNewClassData(prev => ({ ...prev, unit_label: u }))}
                />

                <div className="space-y-2">
                  <label className="text-xs font-black text-neutral-600 ml-1 uppercase tracking-widest flex items-center gap-1.5">
                    <Clock size={13} /> 수업 시간 & 시작·종료 알람 (선택)
                  </label>
                  <div className="flex items-center gap-3">
                    <div className="flex-1 space-y-1">
                      <p className="text-[10px] font-black text-neutral-400 ml-1">시작 시각</p>
                      <input
                        type="time"
                        value={newClassData.class_start_time}
                        onChange={e => setNewClassData({...newClassData, class_start_time: e.target.value})}
                        className="w-full px-4 py-3 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-xl font-bold text-sm text-neutral-900 transition-all outline-none"
                      />
                    </div>
                    <span className="text-neutral-400 font-black text-sm mt-5">~</span>
                    <div className="flex-1 space-y-1">
                      <p className="text-[10px] font-black text-neutral-400 ml-1">종료 시각</p>
                      <input
                        type="time"
                        value={newClassData.class_end_time}
                        onChange={e => setNewClassData({...newClassData, class_end_time: e.target.value})}
                        className="w-full px-4 py-3 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-xl font-bold text-sm text-neutral-900 transition-all outline-none"
                      />
                    </div>
                  </div>
                  {newClassData.class_start_time && (
                    <p className="text-[11px] text-blue-500 font-bold ml-1">매일 시작 시각이 되면 출석체크 알림이 자동으로 울립니다.</p>
                  )}
                  {newClassData.class_end_time && (
                    <div className="flex items-center gap-4 pt-1 animate-in fade-in slide-in-from-top-2 duration-300">
                      {[30, 15, 10].map((m) => (
                        <label key={m} onClick={(e) => e.stopPropagation()} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newClassData.end_alarm_minutes.includes(m)}
                            onChange={(e) => {
                              const minutes = e.target.checked
                                ? [...newClassData.end_alarm_minutes, m]
                                : newClassData.end_alarm_minutes.filter((x) => x !== m);
                              setNewClassData({ ...newClassData, end_alarm_minutes: minutes });
                            }}
                            className="w-3.5 h-3.5 rounded accent-primary"
                          />
                          <span className="text-xs font-black text-neutral-600">{m}분 전</span>
                        </label>
                      ))}
                    </div>
                  )}
                  <p className="text-[11px] text-neutral-400 font-bold ml-1">매일 설정한 종료 시각 기준으로 플로팅 알림이 울립니다.</p>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-black text-neutral-600 ml-1 uppercase tracking-widest flex items-center gap-1.5">
                    <CalendarDays size={13} /> 출석 알림 요일 (선택)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {([
                      { mode: null, label: '매일' },
                      { mode: 'weekday', label: '요일 지정' },
                      { mode: 'dates', label: '날짜 지정' },
                    ] as const).map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setNewClassData({ ...newClassData, schedule_mode: opt.mode })}
                        className={`flex-1 py-2 text-[11px] font-black rounded-lg border transition-all ${newClassData.schedule_mode === opt.mode ? 'bg-white shadow-sm text-primary border-primary/30' : 'text-neutral-500 border-transparent hover:text-neutral-700 hover:bg-neutral-100'}`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {newClassData.schedule_mode === 'weekday' && (
                    <div className="flex items-center gap-1.5 pt-1 animate-in fade-in slide-in-from-top-2 duration-300">
                      {['일', '월', '화', '수', '목', '금', '토'].map((label, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            const current = newClassData.class_days_of_week || [];
                            const days = current.includes(idx) ? current.filter((d) => d !== idx) : [...current, idx];
                            setNewClassData({ ...newClassData, class_days_of_week: days });
                          }}
                          className={`flex-1 py-2 text-xs font-black rounded-lg border transition-all ${(newClassData.class_days_of_week || []).includes(idx) ? 'bg-primary text-white border-primary' : 'bg-neutral-100 text-neutral-500 border-neutral-200 hover:border-neutral-300'}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                  {newClassData.schedule_mode === 'dates' && (
                    <div className="space-y-2 pt-1 animate-in fade-in slide-in-from-top-2 duration-300">
                      {newClassData.class_specific_dates.map((date, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="date"
                            value={date}
                            onChange={e => {
                              const dates = [...newClassData.class_specific_dates];
                              dates[idx] = e.target.value;
                              setNewClassData({ ...newClassData, class_specific_dates: dates });
                            }}
                            className="flex-1 px-4 py-3 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-xl font-bold text-sm text-neutral-900 transition-all outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setNewClassData({ ...newClassData, class_specific_dates: newClassData.class_specific_dates.filter((_, i) => i !== idx) })}
                            className="w-9 h-9 rounded-lg flex items-center justify-center text-neutral-400 hover:text-error hover:bg-error/10 transition-colors shrink-0"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => setNewClassData({ ...newClassData, class_specific_dates: [...newClassData.class_specific_dates, ''] })}
                        className="flex items-center gap-1.5 text-xs font-black text-primary hover:text-primary/80 transition-colors ml-1"
                      >
                        <Plus size={13} /> 날짜 추가
                      </button>
                    </div>
                  )}
                  <p className="text-[11px] text-neutral-400 font-bold ml-1">
                    {newClassData.schedule_mode === 'weekday' ? '선택한 요일에만 출석체크 알림이 울립니다.' : newClassData.schedule_mode === 'dates' ? '선택한 날짜에만 출석체크 알림이 울립니다.' : '수업 기간 내 매일 출석체크 알림이 울립니다.'}
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-black text-neutral-600 ml-1 uppercase tracking-widest flex items-center gap-1.5">
                    <Clock size={13} /> 쉬는시간 알림 (선택)
                  </label>

                  <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2.5">
                    <div className="flex items-center gap-1.5">
                      {SCHOOL_LEVEL_PRESETS.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => setBreakGenNew({ ...breakGenNew, periodMinutes: p.periodMinutes, breakMinutes: p.breakMinutes })}
                          className={`flex-1 py-2 text-[11px] font-black rounded-lg border transition-all ${breakGenNew.periodMinutes === p.periodMinutes && breakGenNew.breakMinutes === p.breakMinutes ? 'bg-white shadow-sm text-primary border-primary/30' : 'text-neutral-500 border-transparent hover:text-neutral-700 hover:bg-white'}`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="flex-1 space-y-1">
                        <p className="text-[10px] font-black text-neutral-400 ml-1">1교시 수업시간(분)</p>
                        <input
                          type="number"
                          min={1}
                          value={breakGenNew.periodMinutes || ''}
                          onChange={e => setBreakGenNew({ ...breakGenNew, periodMinutes: parseInt(e.target.value, 10) || 0 })}
                          className="w-full px-3 py-2 bg-white border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 rounded-lg font-bold text-sm text-neutral-900 transition-all outline-none"
                        />
                      </div>
                      <div className="flex-1 space-y-1">
                        <p className="text-[10px] font-black text-neutral-400 ml-1">쉬는시간(분)</p>
                        <input
                          type="number"
                          min={0}
                          value={breakGenNew.breakMinutes}
                          onChange={e => setBreakGenNew({ ...breakGenNew, breakMinutes: parseInt(e.target.value, 10) || 0 })}
                          className="w-full px-3 py-2 bg-white border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 rounded-lg font-bold text-sm text-neutral-900 transition-all outline-none"
                        />
                      </div>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer ml-1">
                      <input
                        type="checkbox"
                        checked={breakGenNew.lunchEnabled}
                        onChange={e => setBreakGenNew({ ...breakGenNew, lunchEnabled: e.target.checked })}
                        className="w-3.5 h-3.5 rounded accent-primary"
                      />
                      <span className="text-xs font-black text-neutral-600">점심시간 포함</span>
                    </label>
                    {breakGenNew.lunchEnabled && (
                      <div className="flex items-center gap-3 pl-5 animate-in fade-in slide-in-from-top-2 duration-300">
                        <div className="flex-1 space-y-1">
                          <p className="text-[10px] font-black text-neutral-400 ml-1">몇 교시 후</p>
                          <input
                            type="number"
                            min={1}
                            value={breakGenNew.lunchAfterPeriod}
                            onChange={e => setBreakGenNew({ ...breakGenNew, lunchAfterPeriod: parseInt(e.target.value, 10) || 1 })}
                            className="w-full px-3 py-2 bg-white border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 rounded-lg font-bold text-sm text-neutral-900 transition-all outline-none"
                          />
                        </div>
                        <div className="flex-1 space-y-1">
                          <p className="text-[10px] font-black text-neutral-400 ml-1">점심시간(분)</p>
                          <input
                            type="number"
                            min={1}
                            value={breakGenNew.lunchMinutes}
                            onChange={e => setBreakGenNew({ ...breakGenNew, lunchMinutes: parseInt(e.target.value, 10) || 0 })}
                            className="w-full px-3 py-2 bg-white border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 rounded-lg font-bold text-sm text-neutral-900 transition-all outline-none"
                          />
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (!newClassData.class_start_time || !newClassData.class_end_time) {
                          showToast('먼저 수업 시작·종료 시각을 입력해주세요.');
                          return;
                        }
                        const times = generateBreakTimes(newClassData.class_start_time, newClassData.class_end_time, breakGenNew);
                        setNewClassData({ ...newClassData, break_times: times });
                      }}
                      className="w-full flex items-center justify-center gap-1.5 py-2.5 bg-primary/10 hover:bg-primary/15 text-primary text-xs font-black rounded-lg transition-colors"
                    >
                      <Sparkles size={13} /> 쉬는시간 자동 생성
                    </button>
                  </div>

                  <div className="space-y-2">
                    {newClassData.break_times.map((time, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="time"
                          value={time}
                          onChange={e => {
                            const times = [...newClassData.break_times];
                            times[idx] = e.target.value;
                            setNewClassData({ ...newClassData, break_times: times });
                          }}
                          className="flex-1 px-4 py-3 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-xl font-bold text-sm text-neutral-900 transition-all outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setNewClassData({ ...newClassData, break_times: newClassData.break_times.filter((_, i) => i !== idx) })}
                          className="w-9 h-9 rounded-lg flex items-center justify-center text-neutral-400 hover:text-error hover:bg-error/10 transition-colors shrink-0"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setNewClassData({ ...newClassData, break_times: [...newClassData.break_times, ''] })}
                    className="flex items-center gap-1.5 text-xs font-black text-primary hover:text-primary/80 transition-colors ml-1"
                  >
                    <Plus size={13} /> 쉬는시간 추가
                  </button>
                  <p className="text-[11px] text-neutral-400 font-bold ml-1">매일 설정한 쉬는시간 시작 5분 전에 플로팅 알림이 울립니다.</p>
                </div>

                {newClassData.class_type === 'subject' && (
                  <div className="space-y-1.5 animate-in fade-in slide-in-from-top-2 duration-300">
                    <label className="text-xs font-black text-neutral-600 ml-1 uppercase tracking-widest">담당 과목</label>
                    <input type="text" placeholder="예: 국어" value={newClassData.subject} onChange={e => setNewClassData({...newClassData, subject: e.target.value})} className="w-full px-5 py-3.5 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-xl font-bold text-neutral-900 transition-all outline-none placeholder:text-neutral-400" required />
                  </div>
                )}
                <div className="flex p-1.5 bg-neutral-100 border border-neutral-200 rounded-2xl">
                  <button type="button" onClick={() => setNewClassData({...newClassData, class_type: 'subject'})} className={`flex-1 py-3 text-xs font-black rounded-xl transition-all ${newClassData.class_type === 'subject' ? 'bg-white shadow-sm text-primary border border-primary/10' : 'text-neutral-500 hover:text-neutral-700'}`}>과목 수업 (세특 기반)</button>
                  <button type="button" onClick={() => setNewClassData({...newClassData, class_type: 'homeroom'})} className={`flex-1 py-3 text-xs font-black rounded-xl transition-all ${newClassData.class_type === 'homeroom' ? 'bg-white shadow-sm text-secondary border border-secondary/10' : 'text-neutral-500 hover:text-neutral-700'}`}>담임 반 (행특 기반)</button>
                </div>
                <EntryModeSelect value={newClassData.entry_mode} onChange={v => setNewClassData({...newClassData, entry_mode: v})} />
                <StudentNumberToggle value={!!newClassData.show_student_number} onChange={v => setNewClassData({...newClassData, show_student_number: v})} />
                
                <div className="pt-2 animate-in fade-in slide-in-from-top-2 duration-500 space-y-3">
                  <details className="group [&_summary::-webkit-details-marker]:hidden [&_summary]:list-none">
                    <summary className="flex items-center justify-between gap-2 text-xs font-black text-secondary cursor-pointer select-none py-3 px-5 bg-secondary/5 rounded-2xl hover:bg-secondary/10 transition-all">
                      <div className="flex items-center gap-2">
                        <BookOpen size={14} />
                        {editUnit}별 수업 계획 (Syllabus)
                      </div>
                      <ChevronDown size={14} className="group-open:rotate-180 transition-transform duration-300" />
                    </summary>
                    <div className="space-y-4 pt-4 px-1">
                      {(() => {
                        const plan = newClassData.weekly_plan;
                        const planLen = plan.length;
                        const curIdx = Math.min(selectedNewWeekIdx, planLen - 1);
                        const item = plan[curIdx];
                        const goTo = (i: number) => {
                          setSelectedNewWeekIdx(i);
                          requestAnimationFrame(() => newWeekTabRefs.current[i]?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }));
                        };
                        const updateItem = (patch: any) => {
                          const next = plan.map((w: any, i: number) => i === curIdx ? { ...w, ...patch } : w);
                          setNewClassData({ ...newClassData, weekly_plan: next });
                        };
                        return (
                          <div className="space-y-3">
                            <div className="flex items-start gap-2">
                              <div
                                role="tablist"
                                aria-label="차시 선택"
                                className="flex-1 min-w-0 flex gap-2 overflow-x-auto pb-2 -mx-1 px-1 snap-x"
                                style={{ WebkitOverflowScrolling: 'touch', scrollbarWidth: 'thin' }}
                              >
                                {plan.map((w: any, i: number) => {
                                  const active = i === curIdx;
                                  const empty = !(w.topic || '').trim();
                                  return (
                                    <button
                                      key={i}
                                      ref={el => { newWeekTabRefs.current[i] = el; }}
                                      type="button"
                                      role="tab"
                                      aria-selected={active}
                                      onClick={() => goTo(i)}
                                      className={`snap-start shrink-0 min-h-[40px] px-4 rounded-xl text-sm font-black border-2 transition-all flex items-center gap-1.5 ${
                                        active
                                          ? 'bg-secondary text-white border-secondary shadow-md'
                                          : 'bg-white text-neutral-600 border-neutral-200 hover:border-secondary/40'
                                      }`}
                                    >
                                      {w.week}{editUnit}
                                      {empty && <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-white/80' : 'bg-amber-400'}`} title="주제 미입력" />}
                                    </button>
                                  );
                                })}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setNewClassData({ ...newClassData, weekly_plan: [...plan, { week: planLen + 1, topic: '', url: '', requires_result: true, requires_activity: true }] });
                                  goTo(planLen);
                                }}
                                className="shrink-0 min-h-[40px] px-4 rounded-xl text-sm font-black border-2 border-dashed border-neutral-300 text-neutral-500 hover:border-secondary/40 hover:text-secondary transition-all"
                              >+ 추가</button>
                            </div>

                            {item && (
                              <div className="p-4 sm:p-6 bg-neutral-50 rounded-2xl border border-neutral-200 space-y-4 relative">
                                {curIdx > 0 && (
                                  <button
                                    type="button"
                                    aria-label="이 차시 삭제"
                                    onClick={() => {
                                      setNewClassData({ ...newClassData, weekly_plan: plan.filter((_: any, i: number) => i !== curIdx) });
                                      setSelectedNewWeekIdx(Math.max(0, curIdx - 1));
                                    }}
                                    className="absolute top-3 right-3 p-2 text-neutral-400 hover:text-error transition-colors"
                                  ><X size={16} /></button>
                                )}
                                <div className="flex items-start sm:items-center gap-3 sm:gap-4">
                                  <div className="w-12 h-12 bg-white border-2 border-neutral-100 rounded-xl flex flex-col items-center justify-center shrink-0">
                                    <span className="text-[10px] font-black text-neutral-500 uppercase">Week</span>
                                    <span className="text-sm font-black text-secondary">{item.week}</span>
                                  </div>
                                  <div className="flex-1 min-w-0 space-y-4 pr-6">
                                    <div className="space-y-1">
                                      <label className="text-xs font-black text-neutral-600 uppercase tracking-widest ml-1">수업 주제</label>
                                      <input type="text" value={item.topic} onChange={(e) => updateItem({ topic: e.target.value })} placeholder="주제 (예: 국어의 기술)" className="w-full px-4 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm font-bold outline-none focus:border-secondary/40" />
                                    </div>
                                    <div className="space-y-1">
                                      <label className="text-xs font-black text-neutral-600 uppercase tracking-widest ml-1">자료 링크 (URL)</label>
                                      <input type="text" value={item.url} onChange={(e) => updateItem({ url: e.target.value })} placeholder="https://..." className="w-full px-4 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm font-bold outline-none focus:border-secondary/40" />
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                      <label className="flex items-center gap-2 cursor-pointer min-h-[28px]">
                                        <input type="checkbox" checked={item.requires_result !== false} onChange={(e) => updateItem({ requires_result: e.target.checked })} className="w-4 h-4 rounded accent-secondary" />
                                        <span className="text-xs font-black text-neutral-600">결과제출 필요</span>
                                      </label>
                                      <label className="flex items-center gap-2 cursor-pointer min-h-[28px]">
                                        <input type="checkbox" checked={item.requires_activity !== false} onChange={(e) => updateItem({ requires_activity: e.target.checked })} className="w-4 h-4 rounded accent-secondary" />
                                        <span className="text-xs font-black text-neutral-600">기록 필요</span>
                                      </label>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            )}

                            {planLen > 1 && (
                              <div className="flex items-center gap-3">
                                <button type="button" disabled={curIdx === 0} onClick={() => goTo(curIdx - 1)} className="flex-1 min-h-[44px] rounded-xl border border-neutral-200 bg-white text-sm font-black text-neutral-600 hover:border-secondary/40 hover:text-secondary transition-all disabled:opacity-40 disabled:cursor-not-allowed">← 이전 차시</button>
                                <span className="text-xs font-black text-neutral-500 shrink-0">{curIdx + 1} / {planLen}</span>
                                <button type="button" disabled={curIdx === planLen - 1} onClick={() => goTo(curIdx + 1)} className="flex-1 min-h-[44px] rounded-xl border border-neutral-200 bg-white text-sm font-black text-neutral-600 hover:border-secondary/40 hover:text-secondary transition-all disabled:opacity-40 disabled:cursor-not-allowed">다음 차시 →</button>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </details>

                  <details className="group [&_summary::-webkit-details-marker]:hidden [&_summary]:list-none">
                    <summary className="flex items-center justify-between gap-2 text-xs font-black text-primary cursor-pointer select-none py-3 px-5 bg-primary/5 rounded-2xl hover:bg-primary/10 transition-all">
                      <div className="flex items-center gap-2">
                        <Sparkles size={14} />
                        고급 AI 설정 (선택 사항)
                      </div>
                      <ChevronDown size={14} className="group-open:rotate-180 transition-transform duration-300" />
                    </summary>
                    <div className="space-y-4 pt-4 px-1">
                      <div className="space-y-1.5">
                        <label className="text-xs font-black text-neutral-600 uppercase tracking-widest ml-1">학생 활동 가이드</label>
                        <textarea value={newClassData.student_guide_prompt} onChange={e => setNewClassData({...newClassData, student_guide_prompt: e.target.value})} placeholder="미입력 시 기본 지침이 적용됩니다." className="w-full h-24 px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs font-bold focus:bg-white outline-none resize-none" />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-black text-neutral-600 uppercase tracking-widest ml-1">AI 초안 작성 지침</label>
                        <textarea value={newClassData.teacher_report_prompt} onChange={e => setNewClassData({...newClassData, teacher_report_prompt: e.target.value})} placeholder="미입력 시 기본 지침이 적용됩니다." className="w-full h-24 px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs font-bold focus:bg-white outline-none resize-none" />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-black text-neutral-600 uppercase tracking-widest ml-1">최소 제출 글자수</label>
                        <div className="flex items-center gap-3">
                          <input
                            type="number"
                            min={0}
                            max={500}
                            value={newClassData.min_obs_chars || ''}
                            onChange={e => setNewClassData({...newClassData, min_obs_chars: parseInt(e.target.value) || 0})}
                            placeholder="0 (제한 없음)"
                            className="w-40 px-4 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl text-xs font-black focus:bg-white outline-none"
                          />
                          <span className="text-xs font-bold text-neutral-500">자 미만이면 제출 차단 (0 = 제한 없음)</span>
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-black text-neutral-600 uppercase tracking-widest ml-1">제출 금지어 (하드 차단)</label>
                        <textarea
                          value={(newClassData.blocked_keywords || []).join('\n')}
                          onChange={e => {
                            const raw = e.target.value;
                            const keywords = raw.split('\n').map(k => k.trim()).filter(Boolean);
                            setNewClassData({...newClassData, blocked_keywords: keywords});
                          }}
                          placeholder={"한 줄에 하나씩 입력\n예: 모름\n예: 복붙\n예: 없음"}
                          className="w-full h-20 px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs font-bold focus:bg-white outline-none resize-none"
                        />
                        <span className="text-xs font-bold text-neutral-500 ml-1">입력한 단어/문장이 포함되면 제출 즉시 차단</span>
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between px-1">
                          <div>
                            <p className="text-xs font-black text-neutral-600 uppercase tracking-widest">AI 내용 품질 검토</p>
                            <p className="text-xs font-bold text-neutral-500 mt-0.5">꺼두면 글자수·금지어만 차단</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setNewClassData({...newClassData, ai_review_enabled: !newClassData.ai_review_enabled})}
                            className={`relative w-11 h-6 rounded-full transition-colors duration-200 ${newClassData.ai_review_enabled ? 'bg-primary' : 'bg-neutral-300'}`}
                          >
                            <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform duration-200 ${newClassData.ai_review_enabled ? 'translate-x-5' : 'translate-x-0'}`} />
                          </button>
                        </div>
                        <div className={`rounded-xl px-3 py-2.5 text-[10px] font-bold leading-relaxed transition-colors ${newClassData.ai_review_enabled ? 'bg-primary/5 text-primary/80 border border-primary/10' : 'bg-neutral-100 text-neutral-400 border border-neutral-200'}`}>
                          {newClassData.ai_review_enabled ? (
                            <>
                              <span className="font-black">ON</span> — 학생이 제출하면 AI가 내용의 구체성·관련성을 판단합니다.<br />
                              교사 지침에 맞지 않으면 자동으로 <span className="font-black">반려 플래그</span>가 붙어 교사 화면에 표시됩니다.<br />
                              <span className="text-primary/50">※ 글자수·금지어 차단은 AI와 무관하게 항상 작동합니다.</span>
                              {isFreeCreditPlan(profile) && <><br /><span className="font-black text-amber-600">※ 무료 플랜: 학생 제출 1건마다 4크레딧이 내 AI 크레딧에서 차감됩니다. 크레딧이 없으면 AI 검토 없이 제출만 통과됩니다.</span></>}
                            </>
                          ) : (
                            <>
                              <span className="font-black">OFF</span> — AI 검토 없이 글자수·금지어 조건만 통과하면 즉시 승인됩니다.<br />
                              <span className="text-neutral-400">Gemini API가 호출되지 않으므로 비용이 발생하지 않습니다.</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </details>
                </div>

                <div className="flex gap-3 pt-4">
                  <button type="button" onClick={() => setIsCreateModalOpen(false)} className="flex-1 py-4 bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 rounded-2xl font-black text-neutral-700 transition-all">취소</button>
                  <button
                    type="submit"
                    disabled={!newClassData.start_date || !newClassData.end_date}
                    className="flex-1 py-4 bg-primary hover:bg-primary/90 text-white rounded-2xl font-black shadow-lg shadow-primary/20 transition-all hover:scale-[1.02] active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed disabled:scale-100 disabled:shadow-none"
                  >생성하기</button>
                </div>
              </form>
            </motion.div>
          </div></BodyPortal>
        )}

        {isUpdateModalOpen && updateClassData && (
          <BodyPortal><div className={`fixed inset-0 z-[500] flex items-center justify-center bg-black/30 backdrop-blur-md ${updateModalFull ? 'p-0 overflow-hidden' : 'p-4 md:p-6 overflow-y-auto'}`} onClick={() => { setIsUpdateModalOpen(false); setEditModalTab('basic'); }}>
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className={`w-full bg-white p-8 md:p-10 space-y-8 shadow-2xl border border-neutral-200 ${updateModalFull ? 'max-w-none h-full overflow-y-auto rounded-none md:px-16 lg:px-24 md:py-12' : 'max-w-2xl rounded-[2rem] my-auto'}`} onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h3 className="text-2xl font-black text-neutral-900">학급 정보 관리</h3>
                  <button type="button" onClick={() => setUpdateModalFull(v => !v)} title={updateModalFull ? '작게 보기' : '전체화면으로 보기'} className="hidden sm:flex p-2 rounded-xl text-neutral-400 hover:bg-neutral-100 hover:text-primary transition-all">
                    {updateModalFull ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                  </button>
                </div>
                {!updateClassData.parent_class_id && <div className="flex p-1 bg-neutral-100 rounded-2xl border border-neutral-200">
                  <button type="button" onClick={() => setEditModalTab('basic')} className={`px-6 py-2 text-xs font-black rounded-xl transition-all ${editModalTab === 'basic' ? 'bg-white shadow-sm text-primary' : 'text-neutral-500 hover:text-neutral-700'}`}>기본 정보</button>
                  <button type="button" onClick={() => setEditModalTab('syllabus')} className={`px-6 py-2 text-xs font-black rounded-xl transition-all ${editModalTab === 'syllabus' ? 'bg-white shadow-sm text-primary' : 'text-neutral-500 hover:text-neutral-700'}`}>주차별 계획</button>
                  <button type="button" onClick={() => setEditModalTab('ai')} className={`px-6 py-2 text-xs font-black rounded-xl transition-all ${editModalTab === 'ai' ? 'bg-white shadow-sm text-primary' : 'text-neutral-500 hover:text-neutral-700'}`}>AI 지침 설정</button>
                </div>}
              </div>

              {/* 학교 프로젝트 부모 클래스 안내 */}
              {updateClassData.school_project_id && !updateClassData.parent_class_id && (
                <div className="flex items-center gap-3 px-4 py-3 bg-violet-50 border border-violet-200 rounded-2xl">
                  <School size={15} className="text-violet-500 shrink-0" />
                  <p className="text-xs font-bold text-violet-700">
                    AI 지침·수업 기간 등 공통 설정은 <strong>하위 반 전체에 동일하게 적용</strong>됩니다.
                  </p>
                </div>
              )}

              <form onSubmit={handleUpdateClass} className="space-y-6">
                <AnimatePresence mode="wait">
                  {editModalTab === 'basic' ? (
                    <motion.div 
                      key="basic"
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: 10 }}
                      className="space-y-5"
                    >
                      <div className="space-y-1.5">
                        <label className="text-xs font-black text-neutral-600 ml-1 uppercase tracking-widest">학급 명칭</label>
                        <input type="text" placeholder="학급 명칭" value={updateClassData.name} onChange={e => setUpdateClassData({...updateClassData, name: e.target.value})} className="w-full px-5 py-3.5 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-xl font-bold text-neutral-900 transition-all outline-none" required />
                      </div>
                      {updateClassData.class_type === 'subject' && (
                        <div className="space-y-1.5 animate-in fade-in slide-in-from-top-2 duration-300">
                          <label className="text-xs font-black text-neutral-600 ml-1 uppercase tracking-widest">담당 과목</label>
                          <input type="text" placeholder="담당 과목" value={updateClassData.subject} onChange={e => setUpdateClassData({...updateClassData, subject: e.target.value})} className="w-full px-5 py-3.5 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-xl font-bold text-neutral-900 transition-all outline-none" required />
                        </div>
                      )}
                      <EntryModeSelect value={(updateClassData.entry_mode || 'roster') as EntryMode} onChange={v => setUpdateClassData({...updateClassData, entry_mode: v})} />
                      <StudentNumberToggle value={!!updateClassData.show_student_number} onChange={v => setUpdateClassData({...updateClassData, show_student_number: v})} />

                      {/* 학교 프로젝트 하위 반은 기간·시간·종료 설정을 프로젝트에서 관리하므로 숨김 */}
                      {!updateClassData.parent_class_id && (<>
                      {/* 수업 기간 */}
                      <div className="space-y-2 pt-1">
                        <label className="text-xs font-black text-neutral-600 ml-1 uppercase tracking-widest flex items-center gap-1.5">
                          <CalendarDays size={13} /> 수업 기간 (선택)
                        </label>
                        <ClassPeriodInput
                          key={updateClassData.id}
                          variant="neutral"
                          startDate={updateClassData.start_date || ''}
                          endDate={updateClassData.end_date || ''}
                          initialDates={(() => {
                            // 저장된 날짜 목록이 시작~종료일과 정확히 맞을 때만 '날짜 직접 선택'으로 열기
                            const ds: string[] = updateClassData.schedule_mode === 'dates' ? normalizeDates(updateClassData.class_specific_dates || []) : [];
                            return ds.length > 0 && ds[0] === updateClassData.start_date && ds[ds.length - 1] === updateClassData.end_date ? ds : undefined;
                          })()}
                          onChange={v => setUpdateClassData((prev: any) => ({
                            ...prev,
                            start_date: v.startDate || null,
                            end_date: v.endDate || null,
                            // 날짜 직접 선택이면 알림 날짜도 맞추고, 벗어나면 '날짜 지정' 알림만 매일로 되돌림
                            ...(v.mode === 'dates'
                              ? { schedule_mode: 'dates', class_specific_dates: v.dates }
                              : v.leftDatesMode && prev.schedule_mode === 'dates'
                                ? { schedule_mode: null, class_specific_dates: [] }
                                : {}),
                          }))}
                        />
                      </div>

                      {/* 수업 시간 & 시작·종료 알람 */}
                      <div className="space-y-2 pt-1">
                        <label className="text-xs font-black text-neutral-600 ml-1 uppercase tracking-widest flex items-center gap-1.5">
                          <Clock size={13} /> 수업 시간 & 시작·종료 알람 (선택)
                        </label>
                        <div className="flex items-center gap-3">
                          <div className="flex-1 space-y-1">
                            <p className="text-[10px] font-black text-neutral-400 ml-1">시작 시각</p>
                            <input
                              type="time"
                              value={updateClassData.class_start_time || ''}
                              onChange={e => setUpdateClassData({...updateClassData, class_start_time: e.target.value || null})}
                              className="w-full px-4 py-3 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-xl font-bold text-sm text-neutral-900 transition-all outline-none"
                            />
                          </div>
                          <span className="text-neutral-400 font-black text-sm mt-5">~</span>
                          <div className="flex-1 space-y-1">
                            <p className="text-[10px] font-black text-neutral-400 ml-1">종료 시각</p>
                            <input
                              type="time"
                              value={updateClassData.class_end_time || ''}
                              onChange={e => setUpdateClassData({...updateClassData, class_end_time: e.target.value || null})}
                              className="w-full px-4 py-3 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-xl font-bold text-sm text-neutral-900 transition-all outline-none"
                            />
                          </div>
                        </div>
                        {updateClassData.class_start_time && (
                          <p className="text-[11px] text-blue-500 font-bold ml-1">매일 시작 시각이 되면 출석체크 알림이 자동으로 울립니다.</p>
                        )}
                        {updateClassData.class_end_time && (
                          <div className="flex items-center gap-4 pt-1 animate-in fade-in slide-in-from-top-2 duration-300">
                            {[30, 15, 10].map((m) => (
                              <label key={m} onClick={(e) => e.stopPropagation()} className="flex items-center gap-2 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={(updateClassData.end_alarm_minutes || []).includes(m)}
                                  onChange={(e) => {
                                    const current: number[] = updateClassData.end_alarm_minutes || [];
                                    const minutes = e.target.checked
                                      ? [...current, m]
                                      : current.filter((x) => x !== m);
                                    setUpdateClassData({ ...updateClassData, end_alarm_minutes: minutes });
                                  }}
                                  className="w-3.5 h-3.5 rounded accent-primary"
                                />
                                <span className="text-xs font-black text-neutral-600">{m}분 전</span>
                              </label>
                            ))}
                          </div>
                        )}
                        <p className="text-[11px] text-neutral-400 font-bold ml-1">매일 설정한 종료 시각 기준으로 플로팅 알림이 울립니다.</p>
                      </div>

                      {/* 수업 시작 때 자동으로 열 퀴즈 */}
                      <div className="space-y-2 pt-1">
                        <label className="text-xs font-black text-neutral-600 ml-1 uppercase tracking-widest flex items-center gap-1.5">
                          <Clock size={13} /> 수업 시작 때 자동으로 열 퀴즈 (선택)
                        </label>
                        <select
                          value={updateClassData.auto_quiz_set_id || ''}
                          onChange={e => setUpdateClassData({...updateClassData, auto_quiz_set_id: e.target.value || null})}
                          disabled={!updateClassData.class_start_time}
                          className="w-full px-4 py-3 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-xl font-bold text-sm text-neutral-900 transition-all outline-none disabled:opacity-50"
                        >
                          <option value="">사용 안 함</option>
                          {autoQuizOptions.map(q => <option key={q.id} value={q.id}>{q.title}</option>)}
                        </select>
                        <p className="text-[11px] text-neutral-400 font-bold ml-1">
                          {updateClassData.class_start_time
                            ? '시작 시각이 되면 퀴즈 대기실이 자동으로 열리고, 종료 시각이 되면 자동으로 닫힙니다. 선생님이 수업도구 퀴즈 화면에서 직접 시작·종료하는 것도 그대로 가능합니다.'
                            : '먼저 위에서 수업 시작 시각을 정해 주세요.'}
                        </p>
                      </div>

                      {/* 출석 알림 요일 */}
                      <div className="space-y-2 pt-1">
                        <label className="text-xs font-black text-neutral-600 ml-1 uppercase tracking-widest flex items-center gap-1.5">
                          <CalendarDays size={13} /> 출석 알림 요일 (선택)
                        </label>
                        <div className="flex items-center gap-1.5">
                          {([
                            { mode: null, label: '매일' },
                            { mode: 'weekday', label: '요일 지정' },
                            { mode: 'dates', label: '날짜 지정' },
                          ] as const).map((opt) => (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() => setUpdateClassData({ ...updateClassData, schedule_mode: opt.mode })}
                              className={`flex-1 py-2 text-[11px] font-black rounded-lg border transition-all ${(updateClassData.schedule_mode || null) === opt.mode ? 'bg-white shadow-sm text-primary border-primary/30' : 'text-neutral-500 border-transparent hover:text-neutral-700 hover:bg-neutral-100'}`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        {updateClassData.schedule_mode === 'weekday' && (
                          <div className="flex items-center gap-1.5 pt-1 animate-in fade-in slide-in-from-top-2 duration-300">
                            {['일', '월', '화', '수', '목', '금', '토'].map((label, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => {
                                  const current: number[] = updateClassData.class_days_of_week || [];
                                  const days = current.includes(idx) ? current.filter((d: number) => d !== idx) : [...current, idx];
                                  setUpdateClassData({ ...updateClassData, class_days_of_week: days });
                                }}
                                className={`flex-1 py-2 text-xs font-black rounded-lg border transition-all ${(updateClassData.class_days_of_week || []).includes(idx) ? 'bg-primary text-white border-primary' : 'bg-neutral-100 text-neutral-500 border-neutral-200 hover:border-neutral-300'}`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        )}
                        {updateClassData.schedule_mode === 'dates' && (
                          <div className="space-y-2 pt-1 animate-in fade-in slide-in-from-top-2 duration-300">
                            {(updateClassData.class_specific_dates || []).map((date: string, idx: number) => (
                              <div key={idx} className="flex items-center gap-2">
                                <input
                                  type="date"
                                  value={date}
                                  onChange={e => {
                                    const dates = [...(updateClassData.class_specific_dates || [])];
                                    dates[idx] = e.target.value;
                                    setUpdateClassData({ ...updateClassData, class_specific_dates: dates });
                                  }}
                                  className="flex-1 px-4 py-3 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-xl font-bold text-sm text-neutral-900 transition-all outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => setUpdateClassData({ ...updateClassData, class_specific_dates: (updateClassData.class_specific_dates || []).filter((_: string, i: number) => i !== idx) })}
                                  className="w-9 h-9 rounded-lg flex items-center justify-center text-neutral-400 hover:text-error hover:bg-error/10 transition-colors shrink-0"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={() => setUpdateClassData({ ...updateClassData, class_specific_dates: [...(updateClassData.class_specific_dates || []), ''] })}
                              className="flex items-center gap-1.5 text-xs font-black text-primary hover:text-primary/80 transition-colors ml-1"
                            >
                              <Plus size={13} /> 날짜 추가
                            </button>
                          </div>
                        )}
                        <p className="text-[11px] text-neutral-400 font-bold ml-1">
                          {updateClassData.schedule_mode === 'weekday' ? '선택한 요일에만 출석체크 알림이 울립니다.' : updateClassData.schedule_mode === 'dates' ? '선택한 날짜에만 출석체크 알림이 울립니다.' : '수업 기간 내 매일 출석체크 알림이 울립니다.'}
                        </p>
                      </div>

                      <UnitLabelPicker
                        value={toUnitLabel(updateClassData.unit_label)}
                        recommended={recommendUnit(updateClassData)}
                        onChange={u => setUpdateClassData((prev: any) => ({ ...prev, unit_label: u }))}
                      />

                      {/* 쉬는시간 알림 */}
                      <div className="space-y-2 pt-1">
                        <label className="text-xs font-black text-neutral-600 ml-1 uppercase tracking-widest flex items-center gap-1.5">
                          <Clock size={13} /> 쉬는시간 알림 (선택)
                        </label>

                        <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2.5">
                          <div className="flex items-center gap-1.5">
                            {SCHOOL_LEVEL_PRESETS.map((p) => (
                              <button
                                key={p.label}
                                type="button"
                                onClick={() => setBreakGenEdit({ ...breakGenEdit, periodMinutes: p.periodMinutes, breakMinutes: p.breakMinutes })}
                                className={`flex-1 py-2 text-[11px] font-black rounded-lg border transition-all ${breakGenEdit.periodMinutes === p.periodMinutes && breakGenEdit.breakMinutes === p.breakMinutes ? 'bg-white shadow-sm text-primary border-primary/30' : 'text-neutral-500 border-transparent hover:text-neutral-700 hover:bg-white'}`}
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="flex-1 space-y-1">
                              <p className="text-[10px] font-black text-neutral-400 ml-1">1교시 수업시간(분)</p>
                              <input
                                type="number"
                                min={1}
                                value={breakGenEdit.periodMinutes || ''}
                                onChange={e => setBreakGenEdit({ ...breakGenEdit, periodMinutes: parseInt(e.target.value, 10) || 0 })}
                                className="w-full px-3 py-2 bg-white border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 rounded-lg font-bold text-sm text-neutral-900 transition-all outline-none"
                              />
                            </div>
                            <div className="flex-1 space-y-1">
                              <p className="text-[10px] font-black text-neutral-400 ml-1">쉬는시간(분)</p>
                              <input
                                type="number"
                                min={0}
                                value={breakGenEdit.breakMinutes}
                                onChange={e => setBreakGenEdit({ ...breakGenEdit, breakMinutes: parseInt(e.target.value, 10) || 0 })}
                                className="w-full px-3 py-2 bg-white border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 rounded-lg font-bold text-sm text-neutral-900 transition-all outline-none"
                              />
                            </div>
                          </div>
                          <label className="flex items-center gap-2 cursor-pointer ml-1">
                            <input
                              type="checkbox"
                              checked={breakGenEdit.lunchEnabled}
                              onChange={e => setBreakGenEdit({ ...breakGenEdit, lunchEnabled: e.target.checked })}
                              className="w-3.5 h-3.5 rounded accent-primary"
                            />
                            <span className="text-xs font-black text-neutral-600">점심시간 포함</span>
                          </label>
                          {breakGenEdit.lunchEnabled && (
                            <div className="flex items-center gap-3 pl-5 animate-in fade-in slide-in-from-top-2 duration-300">
                              <div className="flex-1 space-y-1">
                                <p className="text-[10px] font-black text-neutral-400 ml-1">몇 교시 후</p>
                                <input
                                  type="number"
                                  min={1}
                                  value={breakGenEdit.lunchAfterPeriod}
                                  onChange={e => setBreakGenEdit({ ...breakGenEdit, lunchAfterPeriod: parseInt(e.target.value, 10) || 1 })}
                                  className="w-full px-3 py-2 bg-white border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 rounded-lg font-bold text-sm text-neutral-900 transition-all outline-none"
                                />
                              </div>
                              <div className="flex-1 space-y-1">
                                <p className="text-[10px] font-black text-neutral-400 ml-1">점심시간(분)</p>
                                <input
                                  type="number"
                                  min={1}
                                  value={breakGenEdit.lunchMinutes}
                                  onChange={e => setBreakGenEdit({ ...breakGenEdit, lunchMinutes: parseInt(e.target.value, 10) || 0 })}
                                  className="w-full px-3 py-2 bg-white border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 rounded-lg font-bold text-sm text-neutral-900 transition-all outline-none"
                                />
                              </div>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (!updateClassData.class_start_time || !updateClassData.class_end_time) {
                                showToast('먼저 수업 시작·종료 시각을 입력해주세요.');
                                return;
                              }
                              const times = generateBreakTimes(updateClassData.class_start_time, updateClassData.class_end_time, breakGenEdit);
                              setUpdateClassData({ ...updateClassData, break_times: times });
                            }}
                            className="w-full flex items-center justify-center gap-1.5 py-2.5 bg-primary/10 hover:bg-primary/15 text-primary text-xs font-black rounded-lg transition-colors"
                          >
                            <Sparkles size={13} /> 쉬는시간 자동 생성
                          </button>
                        </div>

                        <div className="space-y-2">
                          {(updateClassData.break_times || []).map((time: string, idx: number) => (
                            <div key={idx} className="flex items-center gap-2">
                              <input
                                type="time"
                                value={time}
                                onChange={e => {
                                  const times = [...(updateClassData.break_times || [])];
                                  times[idx] = e.target.value;
                                  setUpdateClassData({ ...updateClassData, break_times: times });
                                }}
                                className="flex-1 px-4 py-3 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-xl font-bold text-sm text-neutral-900 transition-all outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setUpdateClassData({ ...updateClassData, break_times: (updateClassData.break_times || []).filter((_: string, i: number) => i !== idx) })}
                                className="w-9 h-9 rounded-lg flex items-center justify-center text-neutral-400 hover:text-error hover:bg-error/10 transition-colors shrink-0"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setUpdateClassData({ ...updateClassData, break_times: [...(updateClassData.break_times || []), ''] })}
                          className="flex items-center gap-1.5 text-xs font-black text-primary hover:text-primary/80 transition-colors ml-1"
                        >
                          <Plus size={13} /> 쉬는시간 추가
                        </button>
                        <p className="text-[11px] text-neutral-400 font-bold ml-1">매일 설정한 쉬는시간 시작 5분 전에 플로팅 알림이 울립니다.</p>
                      </div>

                      {/* 수업 종료 선언 */}
                      {(() => {
                        const endDatePassed = !!updateClassData.end_date && updateClassData.end_date < getTodayStr();
                        return (
                        <div className="space-y-2">
                          <div className={`flex items-center justify-between p-4 rounded-2xl border-2 transition-all ${updateClassData.is_closed ? 'bg-rose-50 border-rose-200' : 'bg-neutral-50 border-neutral-200'}`}>
                            <div className="flex items-center gap-3">
                              {updateClassData.is_closed ? <Lock size={18} className="text-rose-500 shrink-0" /> : <Unlock size={18} className="text-neutral-400 shrink-0" />}
                              <div>
                                <p className={`text-sm font-black ${updateClassData.is_closed ? 'text-rose-700' : 'text-neutral-700'}`}>수업 종료 선언</p>
                                <p className="text-[11px] font-bold text-neutral-400 mt-0.5">
                                  {updateClassData.is_closed
                                    ? '현재 수업이 종료된 상태입니다.'
                                    : endDatePassed
                                      ? '토글은 꺼져 있지만 종료일이 지나 여전히 종료된 상태입니다.'
                                      : '수업을 종료하면 학생의 기록·제출이 차단됩니다.'}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setUpdateClassData({...updateClassData, is_closed: !updateClassData.is_closed})}
                              className={`relative w-12 h-6 rounded-full transition-all duration-300 ${updateClassData.is_closed ? 'bg-rose-500' : 'bg-neutral-300'}`}
                            >
                              <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all duration-300 ${updateClassData.is_closed ? 'left-6' : 'left-0.5'}`} />
                            </button>
                          </div>
                          {endDatePassed && (
                            <p className="text-[11px] font-bold text-amber-600 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 flex items-start gap-1.5">
                              <span>⚠</span>
                              <span>이 토글과 무관하게, 위의 종료일({updateClassData.end_date})이 지나 수업이 자동 종료된 상태예요. 수업을 재개하려면 종료일을 오늘 이후 날짜로 변경하거나 비워야 합니다.</span>
                            </p>
                          )}
                        </div>
                        );
                      })()}
                      </>)}
                    </motion.div>
                  ) : editModalTab === 'syllabus' ? (
                    <motion.div 
                      key="syllabus"
                      initial={{ opacity: 0, x: 10 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -10 }}
                      className="space-y-5"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between ml-1 text-primary">
                          <label className="text-xs font-black uppercase tracking-widest">{editUnit}별 수업 계획 (Syllabus)</label>
                          <button
                            type="button"
                            onClick={() => {
                              const plan = updateClassData.weekly_plan || [];
                              setUpdateClassData({
                                ...updateClassData,
                                weekly_plan: [...plan, { week: plan.length + 1, topic: '', url: '', requires_result: true, requires_activity: true }]
                              });
                              setSelectedWeekIdx(plan.length);
                            }}
                            className="text-xs font-black px-3 py-1 bg-primary/10 rounded-lg hover:bg-primary hover:text-white transition-all"
                          >+ {editUnit} 추가</button>
                        </div>
                        {(updateClassData.weekly_plan || []).length > 0 && (() => {
                          const planLen = (updateClassData.weekly_plan || []).length;
                          const curIdx = Math.min(selectedWeekIdx, planLen - 1);
                          return (
                            <div
                              role="tablist"
                              aria-label="차시 선택"
                              className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1 snap-x"
                              style={{ WebkitOverflowScrolling: 'touch', scrollbarWidth: 'thin' }}
                            >
                              {(updateClassData.weekly_plan || []).map((w: any, i: number) => {
                                const active = i === curIdx;
                                const empty = !(w.topic || '').trim();
                                return (
                                  <button
                                    key={i}
                                    ref={el => { weekTabRefs.current[i] = el; }}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    onClick={() => {
                                      setSelectedWeekIdx(i);
                                      setMaterialDropdownIdx(null);
                                      weekTabRefs.current[i]?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                                    }}
                                    className={`snap-start shrink-0 min-h-[40px] px-4 rounded-xl text-sm font-black border-2 transition-all flex items-center gap-1.5 ${
                                      active
                                        ? 'bg-primary text-white border-primary shadow-md'
                                        : 'bg-white text-neutral-600 border-neutral-200 hover:border-primary/40'
                                    }`}
                                  >
                                    {w.week}{editUnit}
                                    {empty && <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-white/80' : 'bg-amber-400'}`} title="주제 미입력" />}
                                  </button>
                                );
                              })}
                            </div>
                          );
                        })()}
                        <div className="space-y-3">
                          {(updateClassData.weekly_plan || []).map((item: any, idx: number) => idx !== Math.min(selectedWeekIdx, (updateClassData.weekly_plan || []).length - 1) ? null : (
                            <div key={idx} className="p-4 sm:p-6 bg-neutral-50 rounded-2xl border border-neutral-200 space-y-4 relative group">
                              <button 
                                type="button"
                                onClick={() => {
                                  const plan = updateClassData.weekly_plan.filter((_: any, i: number) => i !== idx);
                                  setUpdateClassData({ ...updateClassData, weekly_plan: plan });
                                  setSelectedWeekIdx(Math.max(0, idx - 1));
                                }}
                                aria-label="이 차시 삭제"
                                className="absolute top-3 right-3 p-2 text-neutral-300 hover:text-error transition-colors"
                              ><X size={16} /></button>

                              <div className="flex items-start sm:items-center gap-3 sm:gap-4">
                                <div className="w-12 h-12 bg-white border-2 border-neutral-100 rounded-xl flex flex-col items-center justify-center shrink-0">
                                  <span className="text-[10px] font-black text-neutral-500 uppercase">Week</span>
                                  <span className="text-sm font-black text-primary">{item.week}</span>
                                </div>
                                <div className="flex-1 space-y-4">
                                  <div className="space-y-1">
                                    <label className="text-xs font-black text-neutral-600 uppercase tracking-widest ml-1">수업 주제</label>
                                    <input 
                                      type="text" 
                                      value={item.topic} 
                                      onChange={(e) => {
                                        const plan = [...updateClassData.weekly_plan];
                                        plan[idx].topic = e.target.value;
                                        setUpdateClassData({ ...updateClassData, weekly_plan: plan });
                                      }}
                                      placeholder="예: 구운몽의 환상 구조 탐구"
                                      className="w-full px-4 py-2 bg-white border border-neutral-200 rounded-xl text-sm font-bold focus:border-primary/40 outline-none"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-xs font-black text-neutral-600 uppercase tracking-widest ml-1">자료 링크 (URL)</label>
                                    <input
                                      type="text"
                                      value={item.url || ''}
                                      disabled={!!item.material_id}
                                      onChange={(e) => {
                                        const plan = [...updateClassData.weekly_plan];
                                        plan[idx].url = e.target.value;
                                        plan[idx].material_id = '';
                                        setUpdateClassData({ ...updateClassData, weekly_plan: plan });
                                      }}
                                      placeholder={item.material_id ? '에디터 자료가 연결됨' : 'https://...'}
                                      className={`w-full px-4 py-2 border rounded-xl text-sm font-bold focus:border-primary/40 outline-none transition-all ${
                                        item.material_id
                                          ? 'bg-neutral-100 border-neutral-100 text-neutral-400 cursor-not-allowed'
                                          : 'bg-white border-neutral-200'
                                      }`}
                                    />
                                    <div className="flex items-center gap-4 mt-1">
                                      <label className="flex items-center gap-2 cursor-pointer">
                                        <input type="checkbox" checked={item.requires_result !== false} onChange={(e) => {
                                          const plan = [...updateClassData.weekly_plan];
                                          plan[idx].requires_result = e.target.checked;
                                          setUpdateClassData({ ...updateClassData, weekly_plan: plan });
                                        }} className="w-3.5 h-3.5 rounded accent-primary" />
                                        <span className="text-xs font-black text-neutral-600">결과제출 필요</span>
                                      </label>
                                      <label className="flex items-center gap-2 cursor-pointer">
                                        <input type="checkbox" checked={item.requires_activity !== false} onChange={(e) => {
                                          const plan = [...updateClassData.weekly_plan];
                                          plan[idx].requires_activity = e.target.checked;
                                          setUpdateClassData({ ...updateClassData, weekly_plan: plan });
                                        }} className="w-3.5 h-3.5 rounded accent-primary" />
                                        <span className="text-xs font-black text-neutral-600">기록 필요</span>
                                      </label>
                                    </div>
                                  </div>

                                  {/* ── 에디터 자료 연결 ── */}
                                  <div className="space-y-1">
                                    <label className="text-xs font-black text-neutral-600 uppercase tracking-widest ml-1">
                                      수업자료 에디터 연결 {editingClassMaterials.length === 0 && <span className="normal-case font-bold text-neutral-400">(에디터에서 작성한 자료 없음)</span>}
                                    </label>

                                    {item.material_id ? (
                                      /* 선택된 자료 표시 */
                                      <div className="flex items-center gap-2 px-3 py-2 bg-primary/5 border-2 border-primary/20 rounded-xl">
                                        <BookOpen size={14} className="text-primary shrink-0" />
                                        <span className="text-sm font-black text-primary flex-1 truncate">
                                          {editingClassMaterials.find(m => m.id === item.material_id)?.title || '선택된 자료'}
                                        </span>
                                        {(() => {
                                          const linkedTitle = editingClassMaterials.find(m => m.id === item.material_id)?.title;
                                          if (!linkedTitle || (item.topic || '').trim() === linkedTitle.trim()) return null;
                                          return (
                                            <button
                                              type="button"
                                              title="이미 학생 기록이 쌓인 차시라면, 주제를 바꾸면 이전 기록이 이 차시에서 분리될 수 있어요"
                                              onClick={async () => {
                                                if ((item.topic || '').trim() && !await appConfirm('수업 주제를 에디터 제목으로 바꿉니다.\n이미 학생 활동 기록이 쌓인 차시라면, 이전 기록이 이 차시와 연결되지 않을 수 있어요.\n계속할까요?')) return;
                                                const plan = [...updateClassData.weekly_plan];
                                                plan[idx].topic = linkedTitle;
                                                setUpdateClassData({ ...updateClassData, weekly_plan: plan });
                                              }}
                                              className="shrink-0 px-2 py-1 rounded-lg bg-white border border-primary/30 text-[10px] font-black text-primary hover:bg-primary/10 transition-colors"
                                            >에디터 제목으로 맞추기</button>
                                          );
                                        })()}
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const plan = [...updateClassData.weekly_plan];
                                            plan[idx].material_id = '';
                                            setUpdateClassData({ ...updateClassData, weekly_plan: plan });
                                          }}
                                          className="p-0.5 text-neutral-400 hover:text-error transition-colors"
                                        >
                                          <X size={14} />
                                        </button>
                                      </div>
                                    ) : (
                                      /* 자료 선택 드롭다운 */
                                      <div className="relative">
                                        <button
                                          type="button"
                                          disabled={editingClassMaterials.length === 0}
                                          onClick={() => setMaterialDropdownIdx(materialDropdownIdx === idx ? null : idx)}
                                          className={`w-full flex items-center justify-between px-4 py-2 border rounded-xl text-sm font-bold transition-all ${
                                            editingClassMaterials.length === 0
                                              ? 'bg-neutral-50 border-neutral-100 text-neutral-300 cursor-not-allowed'
                                              : 'bg-white border-neutral-200 hover:border-primary/40 cursor-pointer'
                                          }`}
                                        >
                                          <span className="text-neutral-400">에디터 자료 선택...</span>
                                          <ChevronDown size={14} className="text-neutral-300" />
                                        </button>

                                        {materialDropdownIdx === idx && editingClassMaterials.length > 0 && (
                                          <div className="mt-1 bg-white rounded-xl shadow-md border border-neutral-200 max-h-80 overflow-y-auto">
                                            {editingClassMaterials.map(mat => (
                                              <button
                                                key={mat.id}
                                                type="button"
                                                onClick={() => {
                                                  const plan = [...updateClassData.weekly_plan];
                                                  plan[idx].material_id = mat.id;
                                                  plan[idx].url = '';
                                                  // 수업 주제가 비어 있을 때만 에디터 제목을 자동 입력 (기존 주제는 활동 기록 매칭에 쓰이므로 덮어쓰지 않음)
                                                  if (!(plan[idx].topic || '').trim()) plan[idx].topic = mat.title || '';
                                                  setUpdateClassData({ ...updateClassData, weekly_plan: plan });
                                                  setMaterialDropdownIdx(null);
                                                }}
                                                className="w-full text-left px-4 py-2.5 hover:bg-primary/5 transition-colors flex items-center gap-2"
                                              >
                                                <span className="w-6 h-6 rounded-lg bg-primary/10 text-primary text-[10px] font-black flex items-center justify-center shrink-0">
                                                  {mat.week_number}
                                                </span>
                                                <span className="text-sm font-bold truncate">{mat.title}</span>
                                              </button>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  {/* ── 오늘 수업 키워드 (학생 활동 기록 작성 시 "오늘 뭘 했지?" 떠올리는 단서) ── */}
                                  <div className="space-y-2 p-3 bg-amber-50/60 border border-amber-200/70 rounded-xl">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <label className="text-xs font-black text-neutral-700 ml-1">
                                        💡 오늘 수업 키워드 <span className="normal-case font-bold text-neutral-500">(학생 기록 화면에 힌트로 보여요)</span>
                                      </label>
                                      <button
                                        type="button"
                                        disabled={!item.material_id || recapBusyIdx !== null}
                                        onClick={() => handleGenerateRecap(idx)}
                                        title={item.material_id ? '' : '수업자료 에디터 자료를 연결하면 AI가 키워드 초안을 만들어 줘요'}
                                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-primary/30 text-xs font-black text-primary hover:bg-primary/10 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                      >
                                        {recapBusyIdx === idx ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                                        {recapBusyIdx === idx ? '만드는 중...' : 'AI로 초안 만들기'}
                                      </button>
                                    </div>
                                    {!item.material_id && (
                                      <p className="text-[11px] font-bold text-neutral-500 ml-1">에디터 자료를 연결하면 AI 초안을 만들 수 있어요. 직접 입력도 가능해요.</p>
                                    )}
                                    {(item.recap || []).length > 0 && (
                                      <div className="flex flex-wrap gap-1.5">
                                        {(item.recap as string[]).map((kw: string, ki: number) => (
                                          <span key={ki} className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 bg-white border border-amber-300 rounded-full text-xs font-bold text-neutral-800">
                                            {kw}
                                            <button
                                              type="button"
                                              onClick={() => setRecapAt(idx, (item.recap as string[]).filter((_: string, i: number) => i !== ki))}
                                              className="p-0.5 text-neutral-400 hover:text-error transition-colors"
                                              aria-label="키워드 삭제"
                                            ><X size={12} /></button>
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                    <div className="flex items-center gap-2">
                                      <input
                                        type="text"
                                        value={recapDraft[idx] || ''}
                                        maxLength={40}
                                        onChange={(e) => setRecapDraft(prev => ({ ...prev, [idx]: e.target.value }))}
                                        onKeyDown={(e) => {
                                          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                                          e.preventDefault();
                                          const v = (recapDraft[idx] || '').trim();
                                          if (!v || (item.recap || []).length >= 5) return;
                                          setRecapAt(idx, [...(item.recap || []), v]);
                                          setRecapDraft(prev => ({ ...prev, [idx]: '' }));
                                        }}
                                        placeholder={(item.recap || []).length >= 5 ? '키워드는 최대 5개까지예요' : '직접 추가 (입력 후 Enter) 예: 코드 진행 만들기'}
                                        disabled={(item.recap || []).length >= 5}
                                        className="flex-1 px-3 py-2 bg-white border border-neutral-200 rounded-lg text-xs font-bold focus:border-primary/40 outline-none disabled:bg-neutral-50"
                                      />
                                    </div>
                                  </div>

                                  {/* ── 퀴즈 / 화이트보드 연결 (학생 자료 페이지 주차 카드에 함께 표시) ── */}
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    {([
                                      { key: 'quiz_set_id', label: '퀴즈 연결', empty: '연결할 퀴즈 없음', options: editingClassQuizSets },
                                      { key: 'whiteboard_id', label: '화이트보드 연결', empty: '연결할 보드 없음', options: editingClassBoards },
                                    ] as const).map(f => (
                                      <div key={f.key} className="space-y-1">
                                        <label className="text-xs font-black text-neutral-600 uppercase tracking-widest ml-1">
                                          {f.label} {f.options.length === 0 && <span className="normal-case font-bold text-neutral-400">({f.empty})</span>}
                                        </label>
                                        <select
                                          value={item[f.key] || ''}
                                          disabled={f.options.length === 0 && !item[f.key]}
                                          onChange={e => {
                                            const plan = [...updateClassData.weekly_plan];
                                            plan[idx] = { ...plan[idx], [f.key]: e.target.value };
                                            if (!e.target.value) delete plan[idx][f.key];
                                            setUpdateClassData({ ...updateClassData, weekly_plan: plan });
                                          }}
                                          className="w-full px-3 py-2 bg-white border border-neutral-200 rounded-xl text-sm font-bold text-neutral-700 disabled:bg-neutral-50 disabled:text-neutral-300"
                                        >
                                          <option value="">선택 안 함</option>
                                          {item[f.key] && !f.options.some(o => o.id === item[f.key]) && <option value={item[f.key]}>(삭제됐거나 다른 학급의 항목)</option>}
                                          {f.options.map(o => <option key={o.id} value={o.id}>{o.title}</option>)}
                                        </select>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            </div>
                          ))}
                          {(updateClassData.weekly_plan || []).length > 1 && (() => {
                            const planLen = updateClassData.weekly_plan.length;
                            const curIdx = Math.min(selectedWeekIdx, planLen - 1);
                            const go = (i: number) => {
                              setSelectedWeekIdx(i);
                              setMaterialDropdownIdx(null);
                              requestAnimationFrame(() => weekTabRefs.current[i]?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }));
                            };
                            return (
                              <div className="flex items-center gap-3">
                                <button
                                  type="button"
                                  disabled={curIdx === 0}
                                  onClick={() => go(curIdx - 1)}
                                  className="flex-1 min-h-[44px] rounded-xl border border-neutral-200 bg-white text-sm font-black text-neutral-600 hover:border-primary/40 hover:text-primary transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                                >← 이전 차시</button>
                                <span className="text-xs font-black text-neutral-500 shrink-0">{curIdx + 1} / {planLen}</span>
                                <button
                                  type="button"
                                  disabled={curIdx === planLen - 1}
                                  onClick={() => go(curIdx + 1)}
                                  className="flex-1 min-h-[44px] rounded-xl border border-neutral-200 bg-white text-sm font-black text-neutral-600 hover:border-primary/40 hover:text-primary transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                                >다음 차시 →</button>
                              </div>
                            );
                          })()}
                          {(!updateClassData.weekly_plan || updateClassData.weekly_plan.length === 0) && (
                            <div className="py-10 text-center border-2 border-dashed border-neutral-100 rounded-[1.5rem]">
                              <p className="text-xs font-bold text-neutral-400">등록된 {unit}별 계획이 없습니다. 상단 [+ {unit} 추가] 버튼을 눌러보세요!</p>
                            </div>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  ) : editModalTab === 'ai' ? (
                    <motion.div 
                      key="ai"
                      initial={{ opacity: 0, x: 10 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -10 }}
                      className="space-y-5"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between ml-1">
                          <label className="text-xs font-black text-primary uppercase tracking-widest">학생 활동 가이드 (Guide Prompt)</label>
                          <span className="text-xs text-neutral-500 font-bold">학생 입력 시 AI가 참고할 지침</span>
                        </div>
                        <textarea
                          value={updateClassData.student_guide_prompt}
                          onChange={e => { setUpdateClassData({...updateClassData, student_guide_prompt: e.target.value}); setGuideValidation(null); }}
                          className="w-full h-32 px-5 py-4 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-2xl font-bold text-sm text-neutral-800 transition-all outline-none resize-none"
                          placeholder="학생들에게 강조하고 싶은 기록 요령을 입력하세요..."
                        />
                        <AiCreditCost feature="prompt_validate" />
                        <button
                          type="button"
                          disabled={isValidatingGuide || !updateClassData.student_guide_prompt?.trim()}
                          onClick={async () => {
                            setIsValidatingGuide(true);
                            setGuideValidation(null);
                            const result = await validateStudentGuidePrompt(updateClassData.student_guide_prompt);
                            setGuideValidation(result);
                            setIsValidatingGuide(false);
                          }}
                          className="mt-2 flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all border disabled:opacity-40 disabled:cursor-not-allowed bg-white border-primary/30 text-primary hover:bg-primary/5"
                        >
                          {isValidatingGuide ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                          {isValidatingGuide ? '검증 중...' : '가이드 동작 검증'}
                        </button>
                        {guideValidation && (
                          <div className={`mt-2 p-4 rounded-2xl border-2 text-sm font-bold space-y-1.5 ${guideValidation.feasible ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
                            <div className="flex items-center gap-2 font-black">
                              {guideValidation.feasible ? <CheckCircle2 size={15} className="text-emerald-600" /> : <AlertCircle size={15} className="text-rose-500" />}
                              {guideValidation.feasible ? 'AI가 이 가이드로 학생 제출물을 정상 판단할 수 있습니다' : 'AI가 이 가이드로 정확히 판단하기 어렵습니다'}
                            </div>
                            <p className="text-xs leading-relaxed">{guideValidation.message}</p>
                            {guideValidation.guide && (
                              <p className="text-xs leading-relaxed pt-1 border-t border-rose-200 text-rose-700">
                                💡 {guideValidation.guide}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between ml-1">
                          <label className="text-xs font-black text-secondary uppercase tracking-widest">
                            {updateClassData.class_type === 'homeroom' ? 'AI 행특 초안 작성 지침' : 'AI 세특 초안 작성 지침'}
                          </label>
                          <span className="text-xs text-neutral-500 font-bold">AI 분석 및 생성 시 적용할 스타일</span>
                        </div>
                        <textarea
                          value={updateClassData.teacher_report_prompt}
                          onChange={e => { setUpdateClassData({...updateClassData, teacher_report_prompt: e.target.value}); setPromptValidation(null); }}
                          className="w-full h-32 px-5 py-4 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-secondary/40 focus:bg-white rounded-2xl font-bold text-sm text-neutral-800 transition-all outline-none resize-none"
                          placeholder="AI가 문구를 작성할 때 특별히 반영하길 원하는 스타일을 입력하세요..."
                        />
                        <AiCreditCost feature="prompt_validate" />
                        <button
                          type="button"
                          disabled={isValidatingPrompt || !updateClassData.teacher_report_prompt?.trim()}
                          onClick={async () => {
                            setIsValidatingPrompt(true);
                            setPromptValidation(null);
                            const result = await validateTeacherPrompt(updateClassData.teacher_report_prompt);
                            setPromptValidation(result);
                            setIsValidatingPrompt(false);
                          }}
                          className="mt-2 flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all border disabled:opacity-40 disabled:cursor-not-allowed bg-white border-secondary/30 text-secondary hover:bg-secondary/5"
                        >
                          {isValidatingPrompt ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                          {isValidatingPrompt ? '검증 중...' : '지침 동작 검증'}
                        </button>
                        {promptValidation && (
                          <div className={`mt-2 p-4 rounded-2xl border-2 text-sm font-bold space-y-1.5 ${promptValidation.feasible ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
                            <div className="flex items-center gap-2 font-black">
                              {promptValidation.feasible ? <CheckCircle2 size={15} className="text-emerald-600" /> : <AlertCircle size={15} className="text-rose-500" />}
                              {promptValidation.feasible ? '이 지침은 정상적으로 동작합니다' : '이 지침은 동작하지 않는 내용을 포함합니다'}
                            </div>
                            <p className="text-xs leading-relaxed">{promptValidation.message}</p>
                            {promptValidation.guide && (
                              <p className="text-xs leading-relaxed pt-1 border-t border-rose-200 text-rose-700">
                                💡 {promptValidation.guide}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between ml-1">
                          <label className="text-xs font-black text-rose-500 uppercase tracking-widest">최소 제출 글자수</label>
                          <span className="text-xs text-neutral-500 font-bold">미달 시 학생 제출 차단</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <input
                            type="number"
                            min={0}
                            max={500}
                            value={updateClassData.min_obs_chars || ''}
                            onChange={e => setUpdateClassData({...updateClassData, min_obs_chars: parseInt(e.target.value) || 0})}
                            placeholder="0"
                            className="w-40 px-5 py-3 bg-neutral-100 border-2 border-neutral-200 hover:border-rose-200 focus:border-rose-400 focus:bg-white rounded-2xl font-black text-sm outline-none transition-all"
                          />
                          <span className="text-xs font-bold text-neutral-500">자 미만 제출 차단 <span className="text-neutral-400">(0 = 제한 없음)</span></span>
                        </div>
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between ml-1">
                          <label className="text-xs font-black text-orange-500 uppercase tracking-widest">제출 금지어 (하드 차단)</label>
                          <span className="text-xs text-neutral-500 font-bold">포함 시 즉시 제출 차단</span>
                        </div>
                        <textarea
                          value={(updateClassData.blocked_keywords || []).join('\n')}
                          onChange={e => {
                            const raw = e.target.value;
                            const keywords = raw.split('\n').map((k: string) => k.trim()).filter(Boolean);
                            setUpdateClassData({...updateClassData, blocked_keywords: keywords});
                          }}
                          placeholder={"한 줄에 하나씩 입력\n예: 모름\n예: 복붙\n예: 없음"}
                          className="w-full h-28 px-5 py-4 bg-neutral-100 border-2 border-neutral-200 hover:border-orange-200 focus:border-orange-400 focus:bg-white rounded-2xl font-bold text-sm text-neutral-800 transition-all outline-none resize-none"
                        />
                        <span className="text-xs font-bold text-neutral-400 ml-1">입력한 단어/문장이 내용에 포함되면 AI 검토 없이 즉시 차단</span>
                      </div>
                      <div className="space-y-3">
                        <div className="flex items-center justify-between px-1 py-1">
                          <div>
                            <p className="text-xs font-black text-primary uppercase tracking-widest">AI 내용 품질 검토</p>
                            <p className="text-xs font-bold text-neutral-400 mt-0.5">꺼두면 글자수·금지어만 차단</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setUpdateClassData({...updateClassData, ai_review_enabled: !(updateClassData.ai_review_enabled ?? true)})}
                            className={`relative w-12 h-6 rounded-full transition-colors duration-200 ${(updateClassData.ai_review_enabled ?? true) ? 'bg-primary' : 'bg-neutral-300'}`}
                          >
                            <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform duration-200 ${(updateClassData.ai_review_enabled ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                          </button>
                        </div>
                        <div className={`rounded-2xl px-4 py-3 text-xs font-bold leading-relaxed transition-colors ${(updateClassData.ai_review_enabled ?? true) ? 'bg-primary/5 text-primary/80 border border-primary/10' : 'bg-neutral-100 text-neutral-400 border border-neutral-200'}`}>
                          {(updateClassData.ai_review_enabled ?? true) ? (
                            <>
                              <span className="font-black">ON</span> — 학생이 제출하면 AI가 내용의 구체성·관련성을 판단합니다.<br />
                              교사 지침에 맞지 않으면 자동으로 <span className="font-black">반려 플래그</span>가 붙어 교사 화면에 표시됩니다.<br />
                              <span className="text-primary/50 text-[11px]">※ 글자수·금지어 차단은 AI와 무관하게 항상 작동합니다.</span>
                              {isFreeCreditPlan(profile) && <><br /><span className="text-[11px] font-black text-amber-600">※ 무료 플랜: 학생 제출 1건마다 4크레딧이 내 AI 크레딧에서 차감됩니다. 크레딧이 없으면 AI 검토 없이 제출만 통과됩니다.</span></>}
                            </>
                          ) : (
                            <>
                              <span className="font-black">OFF</span> — AI 검토 없이 글자수·금지어 조건만 통과하면 즉시 승인됩니다.<br />
                              <span className="text-[11px]">Gemini API가 호출되지 않으므로 비용이 발생하지 않습니다.</span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="space-y-3">
                        <div className="flex items-center justify-between px-1 py-1">
                          <div>
                            <p className="text-xs font-black text-primary uppercase tracking-widest">학교 공유페이지 - 학습 여정 탭 표시</p>
                            <p className="text-xs font-bold text-neutral-400 mt-0.5">클래스로그 도입 전 수업 등 여정 표시가 애매하면 꺼두세요</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setUpdateClassData({...updateClassData, show_learning_journey: !(updateClassData.show_learning_journey ?? true)})}
                            className={`relative w-12 h-6 rounded-full transition-colors duration-200 ${(updateClassData.show_learning_journey ?? true) ? 'bg-primary' : 'bg-neutral-300'}`}
                          >
                            <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform duration-200 ${(updateClassData.show_learning_journey ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                          </button>
                        </div>
                        <div className={`rounded-2xl px-4 py-3 text-xs font-bold leading-relaxed transition-colors ${(updateClassData.show_learning_journey ?? true) ? 'bg-primary/5 text-primary/80 border border-primary/10' : 'bg-neutral-100 text-neutral-400 border border-neutral-200'}`}>
                          {(updateClassData.show_learning_journey ?? true) ? (
                            <>
                              <span className="font-black">ON</span> — 학교 전체 공유페이지(/school-share)에서 이 학급의 <span className="font-black">학습 여정</span> 탭이 학부모/선생님에게 노출됩니다.
                            </>
                          ) : (
                            <>
                              <span className="font-black">OFF</span> — 학습 여정 탭이 숨겨지고, 공유페이지는 결과 확인 탭부터 보여집니다.
                            </>
                          )}
                        </div>
                      </div>
                      <div className="space-y-3">
                        <div className="flex items-center justify-between px-1 py-1">
                          <div>
                            <p className="text-xs font-black text-primary uppercase tracking-widest">학교 공유페이지 - 출석 요약 표시</p>
                            <p className="text-xs font-bold text-neutral-400 mt-0.5">학생별 상세 없이 학급 전체 출석 통계만 노출됩니다</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setUpdateClassData({...updateClassData, show_attendance_summary: !(updateClassData.show_attendance_summary ?? true)})}
                            className={`relative w-12 h-6 rounded-full transition-colors duration-200 ${(updateClassData.show_attendance_summary ?? true) ? 'bg-primary' : 'bg-neutral-300'}`}
                          >
                            <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform duration-200 ${(updateClassData.show_attendance_summary ?? true) ? 'translate-x-6' : 'translate-x-0'}`} />
                          </button>
                        </div>
                        <div className={`rounded-2xl px-4 py-3 text-xs font-bold leading-relaxed transition-colors ${(updateClassData.show_attendance_summary ?? true) ? 'bg-primary/5 text-primary/80 border border-primary/10' : 'bg-neutral-100 text-neutral-400 border border-neutral-200'}`}>
                          {(updateClassData.show_attendance_summary ?? true) ? (
                            <>
                              <span className="font-black">ON</span> — 공유페이지에 학급 전체 <span className="font-black">출석률·상태별 건수</span> 요약 카드가 노출됩니다.
                            </>
                          ) : (
                            <>
                              <span className="font-black">OFF</span> — 출석 요약 카드가 숨겨집니다.
                            </>
                          )}
                        </div>
                      </div>
                      <div className="space-y-3">
                        <div className="px-1 py-1">
                          <p className="text-xs font-black text-primary uppercase tracking-widest">학교 공유페이지 - 설문 결과 공개</p>
                          <p className="text-xs font-bold text-neutral-400 mt-0.5">선택한 설문 1개의 집계 결과만 노출됩니다 (응답자 이름은 노출되지 않음)</p>
                        </div>
                        <select
                          value={updateClassData.shared_survey_form_id || ''}
                          onChange={e => setUpdateClassData({...updateClassData, shared_survey_form_id: e.target.value || null})}
                          className="w-full px-5 py-3.5 bg-neutral-100 border-2 border-neutral-200 hover:border-neutral-300 focus:border-primary/40 focus:bg-white rounded-xl font-bold text-neutral-900 transition-all outline-none"
                        >
                          <option value="">공개 안 함</option>
                          {editingClassSurveyForms.map(f => (
                            <option key={f.id} value={f.id}>{f.title}</option>
                          ))}
                        </select>
                        {editingClassSurveyForms.length === 0 && (
                          <p className="text-xs font-bold text-neutral-400 ml-1">이 학급에 생성된 설문이 아직 없습니다.</p>
                        )}
                      </div>
                    </motion.div>
                  ) : null}
                </AnimatePresence>

                <div className="flex gap-3 pt-4">
                  <button type="button" onClick={() => {
                    setIsUpdateModalOpen(false);
                    setEditModalTab('basic');
                  }} className="flex-1 py-4 bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 rounded-2xl font-black text-neutral-700 transition-all">취소</button>
                  <button type="submit" className="flex-1 py-4 bg-primary hover:bg-primary/90 text-white rounded-2xl font-black shadow-lg shadow-primary/20 transition-all hover:scale-[1.02] active:scale-95">설정 저장하기</button>
                </div>
              </form>
            </motion.div>
          </div></BodyPortal>
        )}

        {isGalleryOpen && activeClassId && user && (
          <ClassGalleryModal userId={user.id} classId={activeClassId} className={classInfo?.name ?? '수업'} onClose={() => setIsGalleryOpen(false)} />
        )}
        {isStudentPreviewOpen && activeClassId && (
          <StudentPreviewModal
            classId={activeClassId}
            students={realStudents.map((st: any) => ({ id: st.id, name: st.name, number: st.number }))}
            onClose={() => setIsStudentPreviewOpen(false)}
          />
        )}

        {isSubmitLinkOpen && classInfo && (() => {
          const link = `https://classlog-ai.vercel.app/classroom-entry?code=${classInfo.entry_code}&mode=submit`;
          const nameOnly = classInfo.entry_mode === 'common_named';
          const on = !!classInfo.submit_link_enabled;
          return (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center p-6 bg-on-surface/40 backdrop-blur-sm" onClick={() => setIsSubmitLinkOpen(false)}>
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="w-full max-w-md bg-surface-container-lowest p-8 rounded-2xl space-y-5 relative shadow-lg border border-slate-200 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <button onClick={() => setIsSubmitLinkOpen(false)} className="absolute top-5 right-5 p-2 rounded-full hover:bg-surface-container"><X size={22} /></button>
              <div className="space-y-1">
                <h3 className="text-[22px] font-bold text-on-surface">학생 결과 제출 링크</h3>
                <p className="text-[15px] text-on-surface-variant">{classInfo.name} · 학생이 이름만 쓰고 수업 결과만 올리는 링크예요.</p>
              </div>
              <p className="text-[14px] leading-relaxed text-on-surface-variant bg-surface-container-low rounded-xl p-4">
                ① 이 링크로 새로 들어온 학생은 <b>수업 결과 내기 화면만</b> 보여요. 아래 두 설정은 <b>이 전용 링크에만</b> 적용돼요.<br />
                ② 반의 <b>일반 입장 링크</b>(입장코드)는 따로 열려 있고, 이 설정과 상관없이 전체 기능이 보여요.<br />
                ③ 이미 입장해 둔 브라우저는 예전 화면이 남아요. 시험할 때는 <b>새 탭(또는 시크릿 창)에서 이 링크로</b> 들어가 보세요.
              </p>
              {!nameOnly && (
                <p className="text-[15px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-4 leading-relaxed">
                  이 반은 '이름만 입력' 입장 방식이 아니라서 링크를 쓸 수 없어요. 반 수정에서 입장 방식을 '이름만 입력'으로 바꾼 뒤 다시 열어 주세요.
                </p>
              )}
              <label className="flex items-center justify-between gap-4 p-4 rounded-xl border border-slate-200">
                <span className="text-[16px] font-bold text-on-surface">제출 링크 켜기</span>
                <input type="checkbox" className="w-6 h-6 accent-primary" disabled={!nameOnly || submitLinkBusy} checked={on}
                  onChange={e => saveSubmitLink(e.target.checked ? { submit_link_enabled: true, result_review: true } : { submit_link_enabled: false })} />
              </label>
              <label className="flex items-center justify-between gap-4 p-4 rounded-xl border border-slate-200">
                <span>
                  <span className="block text-[16px] font-bold text-on-surface">선생님이 확인한 뒤 공개</span>
                  <span className="block text-[14px] text-on-surface-variant">끄면 학생이 내자마자 공유 페이지에 보여요.</span>
                </span>
                <input type="checkbox" className="w-6 h-6 accent-primary" disabled={!nameOnly || submitLinkBusy} checked={!!classInfo.result_review}
                  onChange={e => saveSubmitLink({ result_review: e.target.checked })} />
              </label>
              {on && nameOnly && (
                <div className="space-y-3 text-center">
                  <div className="bg-white p-4 rounded-xl border border-slate-200 inline-block">
                    <img src={`https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(link)}`} alt="결과 제출 QR" className="w-48 h-48 object-contain" />
                  </div>
                  <p className="text-[13px] text-on-surface-variant break-all select-all">{link}</p>
                  <button
                    onClick={() => { navigator.clipboard?.writeText(link).then(() => showToast('🔗 결과 제출 링크가 복사되었습니다.'), () => showToast('복사하지 못했어요. 위 주소를 직접 복사해 주세요.')); }}
                    className="w-full py-3.5 bg-primary text-white rounded-xl text-[16px] font-bold hover:bg-primary/90 transition-all"
                  >링크 복사</button>
                </div>
              )}
            </motion.div>
          </div>
          );
        })()}

        {isQRModalOpen && classInfo && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center p-6 bg-on-surface/40 backdrop-blur-sm" onClick={() => setIsQRModalOpen(false)}>
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="w-full max-w-sm bg-surface-container-lowest p-8 rounded-2xl text-center space-y-6 relative shadow-lg border border-slate-200 dark:border-slate-700" onClick={e => e.stopPropagation()}>
              <button onClick={() => setIsQRModalOpen(false)} className="absolute top-6 right-6 p-2 rounded-full hover:bg-surface-container transition-all"><X size={22} /></button>
              <div className="space-y-2">
                <h3 className="text-[26px] font-bold text-on-surface">{classInfo.name}</h3>
                <p className="text-[15px] text-on-surface-variant">학생 입장 코드 확인</p>
              </div>
              <div className="bg-white p-5 rounded-xl border border-slate-200 inline-block aspect-square">
                <img src={`https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(`https://classlog-ai.vercel.app/classroom-entry?code=${classInfo.entry_code}`)}`} alt="QR Code" className="w-full h-full object-contain" />
              </div>
              <div className="bg-primary-container/50 border border-primary/30 p-5 rounded-xl space-y-1">
                <p className="text-[14px] font-bold text-primary">입장 코드</p>
                <p className="text-4xl font-bold text-primary tracking-[0.2em]">{classInfo.entry_code}</p>
              </div>
            </motion.div>
          </div>
        )}

        {isTeacherShareQRModalOpen && classInfo && (
          <div className="fixed inset-0 z-[1000] overflow-y-auto bg-on-surface/40 backdrop-blur-sm" onClick={() => setIsTeacherShareQRModalOpen(false)}>
           <div className="min-h-full flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="w-full max-w-sm bg-surface-container-lowest p-8 rounded-2xl text-center space-y-6 relative shadow-lg border border-slate-200 dark:border-slate-700" onClick={e => e.stopPropagation()}>
              <button onClick={() => setIsTeacherShareQRModalOpen(false)} className="absolute top-6 right-6 p-2 rounded-full hover:bg-surface-container transition-all"><X size={22} /></button>
              <div className="space-y-2">
                <h3 className="text-[26px] font-bold text-on-surface">{classInfo.name}</h3>
                <p className="text-[15px] text-on-surface-variant">학교 선생님 공유용 QR 코드</p>
              </div>
              <div className="bg-white p-5 rounded-xl border border-slate-200 inline-block aspect-square">
                <img src={`https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(`https://classlog-ai.vercel.app/share/${classInfo.id}`)}`} alt="QR Code" className="w-full h-full object-contain" />
              </div>
              <p className="text-[14px] text-on-surface-variant leading-relaxed">
                이 QR을 스캔하면 로그인 없이<br />학급 공유 페이지로 바로 이동합니다.
              </p>
              <button onClick={handleShareTeacher} className="w-full py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:bg-primary-container/50 font-bold text-[15px] text-on-surface transition-all flex items-center justify-center gap-2">
                {shareTeacherSuccess ? <Check size={16} /> : <Copy size={16} />}
                {shareTeacherSuccess ? '복사됨!' : '링크 복사'}
              </button>
              <ShareAccessSettings
                table="classes"
                id={classInfo.id}
                requireCode={classInfo.share_require_code !== false}
                maskNames={classInfo.share_mask_names !== false}
                onChange={(patch) => {
                  setClassInfo((prev: any) => (prev ? { ...prev, ...patch } : prev));
                  setClasses((prev: any[]) => prev.map(c => (c.id === classInfo.id ? { ...c, ...patch } : c)));
                }}
              />
            </motion.div>
           </div>
          </div>
        )}

        {/* 학생 명찰 관리 모달 (개별 추가/일괄 등록) */}
        {isStudentModalOpen && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center p-6 bg-on-surface/40 backdrop-blur-xl" onClick={() => setIsStudentModalOpen(false)}>
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-lg surface-card shadow-2xl p-10 rounded-[2rem] space-y-8 relative" onClick={e => e.stopPropagation()}>
              <button onClick={() => setIsStudentModalOpen(false)} className="absolute top-8 right-8 p-2 rounded-full hover:bg-surface-container transition-all"><X size={24} /></button>
              <h3 className="text-3xl font-black font-manrope">학생 명단 관리</h3>
              <div className="flex p-1 bg-surface-container rounded-2xl mb-6">
                <button onClick={() => setRegisterMode('bulk')} className={`flex-1 py-3 text-sm font-black rounded-xl transition-all ${registerMode === 'bulk' ? 'bg-white shadow-sm text-primary' : 'text-on-surface-variant'}`}>명렬표 일괄 붙여넣기</button>
                <button onClick={() => setRegisterMode('single')} className={`flex-1 py-3 text-sm font-black rounded-xl transition-all ${registerMode === 'single' ? 'bg-white shadow-sm text-primary' : 'text-on-surface-variant'}`}>개별 추가</button>
              </div>
              {registerMode === 'bulk' ? (
                <div className="space-y-4">
                  <textarea value={bulkNames} onChange={(e) => setBulkNames(e.target.value)} placeholder="홍길동&#10;김철수..." className="w-full h-48 px-6 py-4 bg-neutral-100 border-2 border-transparent focus:border-primary/20 rounded-2xl text-sm font-bold focus:bg-white border-none resize-none transition-all shadow-inner" />
                  <button onClick={handleBulkRegister} className="w-full py-5 btn-gradient rounded-2xl font-black text-lg shadow-xl shadow-primary/20">총 {bulkNames.split('\n').filter(n => n.trim()).length}명 등록하기</button>
                </div>
              ) : (
                <form onSubmit={handleAddStudent} className="space-y-4">
                  <input type="text" value={newStudentData.name} onChange={(e) => setNewStudentData({...newStudentData, name: e.target.value})} placeholder="이름" className="w-full px-6 py-4 bg-neutral-100 border-2 border-transparent focus:border-primary/20 rounded-2xl font-bold transition-all focus:bg-white" required />
                  {classInfo?.show_student_number && <input type="text" value={newStudentData.number} onChange={(e) => setNewStudentData({...newStudentData, number: e.target.value})} placeholder="번호 (선택)" className="w-full px-6 py-4 bg-neutral-100 border-2 border-transparent focus:border-primary/20 rounded-2xl font-bold transition-all focus:bg-white" />}
                  <button type="submit" className="w-full py-5 btn-gradient rounded-2xl font-black text-lg shadow-xl shadow-primary/20">학생 추가하기</button>
                </form>
              )}
            </motion.div>
          </div>
        )}

        {isArchiveModalOpen && (() => {
          const closedClasses = classes.filter(isClassClosed);
          const today = getTodayStr();
          return (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center p-6 bg-on-surface/40 backdrop-blur-xl" onClick={() => setIsArchiveModalOpen(false)}>
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-2xl glass p-10 rounded-[2rem] space-y-6 relative shadow-2xl border border-white/20" onClick={e => e.stopPropagation()}>
              <button onClick={() => setIsArchiveModalOpen(false)} className="absolute top-8 right-8 p-2 rounded-full hover:bg-surface-container transition-all"><X size={24} /></button>
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-secondary/10 rounded-2xl flex items-center justify-center text-secondary shadow-sm">
                  {archiveModalTab === 'archived' ? <Archive size={24} /> : <Lock size={24} />}
                </div>
                <div className="space-y-1">
                  <h3 className="text-3xl font-black font-manrope">{archiveModalTab === 'archived' ? '학급 아카이브함' : '종료된 학급'}</h3>
                  <p className="text-xs font-bold text-on-surface-variant/80 uppercase tracking-widest">
                    {archiveModalTab === 'archived' ? '아카이브된 학급 목록' : '수업이 종료되었지만 데이터는 남아있는 학급'}
                  </p>
                </div>
              </div>

              {/* 탭 스위처 */}
              <div className="flex gap-2 p-1.5 bg-surface-container rounded-2xl w-fit">
                <button
                  onClick={() => setArchiveModalTab('archived')}
                  className={`px-4 py-2 rounded-xl text-xs font-black transition-all ${archiveModalTab === 'archived' ? 'bg-white shadow-sm text-secondary' : 'text-on-surface-variant/60 hover:text-on-surface'}`}
                >
                  아카이브함 {archivedClasses.length > 0 && `(${archivedClasses.length})`}
                </button>
                <button
                  onClick={() => setArchiveModalTab('closed')}
                  className={`px-4 py-2 rounded-xl text-xs font-black transition-all ${archiveModalTab === 'closed' ? 'bg-white shadow-sm text-secondary' : 'text-on-surface-variant/60 hover:text-on-surface'}`}
                >
                  종료된 학급 {closedClasses.length > 0 && `(${closedClasses.length})`}
                </button>
              </div>

              <div className="space-y-4 max-h-[500px] overflow-y-auto custom-scrollbar pr-2">
                {archiveModalTab === 'archived' ? (
                  archiveLoading ? (
                    <div className="py-20 text-center space-y-4 opacity-70">
                      <RefreshCcw size={40} className="mx-auto animate-spin" />
                      <p className="text-xs font-black uppercase tracking-widest">아카이브 불러오는 중...</p>
                    </div>
                  ) : archivedClasses.length > 0 ? (
                    archivedClasses.map(c => (
                      <div key={c.id} className="flex items-center justify-between p-6 bg-white/60 rounded-[1.5rem] border border-surface-container-high transition-all hover:bg-white hover:shadow-soft">
                        <div className="flex items-center gap-5">
                           <div className="w-12 h-12 rounded-xl bg-surface-container flex items-center justify-center text-on-surface-variant/60"><GraduationCap size={24} /></div>
                           <div className="flex flex-col">
                              <h4 className="text-lg font-black tracking-tight">{c.name}</h4>
                              <p className="text-xs font-black uppercase tracking-widest text-on-surface-variant/70">{c.subject}</p>
                           </div>
                        </div>
                        <div className="flex items-center gap-2">
                           <button onClick={() => handleRestoreClass(c.id)} className="flex items-center gap-2 px-5 py-2.5 bg-primary/5 hover:bg-primary/10 text-primary rounded-xl text-xs font-black border border-primary/10 transition-all">
                              <RefreshCcw size={14} /> 복원하기
                           </button>
                           <button onClick={() => handlePermanentDelete(c.id, c.name)} className="p-2.5 hover:bg-error/10 text-error/60 hover:text-error transition-all rounded-xl" title="영구 삭제">
                              <Trash2 size={16} />
                           </button>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="py-20 text-center space-y-6 flex flex-col items-center">
                      <div className="w-20 h-20 bg-surface-container rounded-[1.5rem] flex items-center justify-center opacity-50"><Archive size={32} /></div>
                      <div className="space-y-2">
                        <p className="text-base font-black tracking-tight">아카이브함이 비어 있습니다.</p>
                        <p className="text-xs font-bold text-on-surface-variant/60 uppercase tracking-widest">아카이브된 학급이 없습니다.</p>
                      </div>
                    </div>
                  )
                ) : (
                  closedClasses.length > 0 ? (
                    closedClasses.map(c => {
                      const autoClosedByDate = c.end_date && c.end_date < today;
                      const canResume = c.is_closed && !autoClosedByDate;
                      return (
                        <div key={c.id} className="flex items-center justify-between p-6 bg-white/60 rounded-[1.5rem] border border-surface-container-high transition-all hover:bg-white hover:shadow-soft gap-4">
                          <div className="flex items-center gap-5 min-w-0">
                             <div className="w-12 h-12 rounded-xl bg-rose-50 flex items-center justify-center text-rose-400 shrink-0"><Lock size={20} /></div>
                             <div className="flex flex-col min-w-0">
                                <h4 className="text-lg font-black tracking-tight truncate">{c.name}</h4>
                                <p className="text-xs font-black uppercase tracking-widest text-on-surface-variant/70 truncate">{c.subject}</p>
                                <p className="text-[11px] font-bold text-rose-400 mt-1">
                                  {autoClosedByDate ? `종료일(${c.end_date}) 경과로 자동 종료` : '선생님이 수업 종료를 선언함'}
                                </p>
                             </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                             <button onClick={() => { setActiveClassId(c.id); setIsArchiveModalOpen(false); }} className="flex items-center gap-2 px-5 py-2.5 bg-primary/5 hover:bg-primary/10 text-primary rounded-xl text-xs font-black border border-primary/10 transition-all">
                                열기
                             </button>
                             {canResume ? (
                               <button onClick={() => handleToggleClassClosed(c.id, true)} className="flex items-center gap-2 px-4 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-500 rounded-xl text-xs font-black border border-rose-100 transition-all">
                                  <Unlock size={13} /> 수업 재개
                               </button>
                             ) : (
                               <button onClick={() => handleOpenEditClass(c)} title="종료일을 변경하려면 학급 설정을 여세요" className="p-2.5 hover:bg-surface-container text-on-surface-variant/60 hover:text-on-surface transition-all rounded-xl">
                                  <Settings2 size={16} />
                               </button>
                             )}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="py-20 text-center space-y-6 flex flex-col items-center">
                      <div className="w-20 h-20 bg-surface-container rounded-[1.5rem] flex items-center justify-center opacity-50"><Lock size={32} /></div>
                      <div className="space-y-2">
                        <p className="text-base font-black tracking-tight">종료된 학급이 없습니다.</p>
                        <p className="text-xs font-bold text-on-surface-variant/60 uppercase tracking-widest">진행 중인 학급만 있어요.</p>
                      </div>
                    </div>
                  )
                )}
              </div>

              {archiveModalTab === 'archived' && (
                <div className="bg-error/5 p-6 rounded-2xl flex items-start gap-4 border border-error/10">
                  <AlertCircle size={20} className="text-error/70 mt-0.5" />
                  <p className="text-xs text-error/70 leading-relaxed font-bold">
                    아카이브함의 학급을 영구 삭제하면 학생 명단과 해당 학급에 기록된 모든 관찰 데이터가 영구적으로 손실됩니다. <br />
                    중요한 데이터는 사전에 [데이터 내보내기] 기능을 통해 백업하세요.
                  </p>
                </div>
              )}
            </motion.div>
          </div>
          );
        })()}

        {/* 이동 중 브리핑 모달 */}
        {isBriefingOpen && activeClassId && classInfo && (
          <BriefingModal
            classId={activeClassId}
            unit={unit}
            className={classInfo.name + (classInfo.subject ? ` · ${classInfo.subject}` : '')}
            onClose={() => setIsBriefingOpen(false)}
          />
        )}

        {/* 보드 카드 상세 모달 */}
        {boardSelectedPost && (() => {
          const p = boardSelectedPost;
          const isObs = p._type === 'obs';
          return (
            <BodyPortal>
              <motion.div
                key="board-backdrop"
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                onClick={() => setBoardSelectedPost(null)}
                className="fixed inset-0 z-[2000] bg-black/50 backdrop-blur-sm"
              />
              <motion.div
                key="board-modal"
                initial={{ opacity: 0, scale: 0.92, y: 24 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.92, y: 24 }}
                transition={{ type: 'spring', stiffness: 340, damping: 28 }}
                className="fixed inset-0 z-[2000] flex items-center justify-center p-4 pointer-events-none"
              >
                <div
                  onClick={e => e.stopPropagation()}
                  className={`pointer-events-auto ${boardFull ? 'w-full h-[calc(100vh-2rem)] max-w-none' : 'w-full max-w-lg max-h-[85vh]'} overflow-y-auto rounded-2xl border-2 shadow-2xl bg-white ${
                    isObs ? 'border-violet-200' : 'border-emerald-200'
                  }`}
                >
                  {/* 모달 헤더 */}
                  <div className={`sticky top-0 flex items-center justify-between gap-3 px-6 py-4 border-b ${
                    isObs ? 'bg-violet-50 border-violet-100' : 'bg-emerald-50 border-emerald-100'
                  }`}>
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-2xl flex items-center justify-center text-base shrink-0 ${
                        isObs ? 'bg-violet-100' : 'bg-emerald-100'
                      }`}>
                        {isObs ? '📝' : '📁'}
                      </div>
                      <div className="min-w-0">
                        <p className="font-black truncate">{p.student_name}</p>
                        <p className="text-[11px] text-on-surface-variant font-bold">
                          {p.week_number ? `${p.week_number}${unit} · ` : ''}
                          {new Date(p.created_at).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' })}
                          &nbsp;·&nbsp;
                          <span className={isObs ? 'text-violet-600' : 'text-emerald-600'}>
                            {isObs ? '활동 기록' : '결과물'}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0"><ExpandToggle full={boardFull} onToggle={() => setBoardFull(v => !v)} /><button
                      onClick={() => setBoardSelectedPost(null)}
                      className="shrink-0 w-9 h-9 rounded-xl hover:bg-surface-container flex items-center justify-center transition-all"
                    >
                      <X size={16} />
                    </button></div>
                  </div>
                  {/* 모달 본문 */}
                  <div className="p-6 space-y-5" style={boardFull ? { zoom: 1.25 } : undefined}>
                    <h2 className="text-lg font-black leading-snug">
                      {isObs ? p.activity_name : p.title}
                    </h2>
                    {!isObs && !boardFull && p._submissions?.length > 1 && <SubmissionChips subs={p._submissions} />}
                    {/* 조별 제출 정보 */}
                    {!isObs && p._isGroupSub && boardGroupModalInfo && (
                      <div className="flex items-start gap-3 px-4 py-3 rounded-2xl bg-indigo-50 border border-indigo-100">
                        <span className="text-lg shrink-0">👥</span>
                        <div>
                          <p className="text-sm font-black text-indigo-700">{boardGroupModalInfo.name}</p>
                          {boardGroupModalInfo.memberNames.length > 0 && (
                            <p className="text-xs text-indigo-500 font-bold mt-0.5">
                              {boardGroupModalInfo.memberNames.join(' · ')}
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                    {isObs && p.content && (
                      <div className="space-y-1.5">
                        <p className="text-[10px] font-black text-violet-500 uppercase tracking-widest">관찰 내용</p>
                        <p className="text-sm text-on-surface-variant font-bold leading-relaxed whitespace-pre-wrap">{p.content}</p>
                      </div>
                    )}
                    {isObs && p.feeling && (
                      <div className="px-4 py-3 rounded-2xl bg-violet-50 border border-violet-100">
                        <p className="text-sm text-on-surface-variant/70 font-bold italic leading-relaxed">💬 {p.feeling}</p>
                      </div>
                    )}
                    {!isObs && (<div className={boardFull && p._submissions?.length > 1 ? 'grid gap-8 grid-cols-1 md:grid-cols-2 items-start' : 'space-y-5'}>{(p._submissions || [p]).map((sub: any, idx: number, arr: any[]) => (
                      <div key={sub.id}
                        id={`sub-${sub.id}`}
                        style={boardFull && arr.length > 1 ? { borderTopWidth: 0, paddingTop: 0 } : undefined} className={arr.length > 1 ? `space-y-3 ${idx > 0 ? 'pt-4 border-t border-dashed border-surface-container-high' : ''}` : 'space-y-3'}>
                        {arr.length > 1 && (
                          <p className="text-[10px] font-black text-on-surface-variant/60 uppercase tracking-widest">
                            {idx + 1}번째 제출 · {new Date(sub.created_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        )}
                        {!isObs && activeClassId && <PickShowcaseItems rows={sub._group || [sub]} onDone={() => fetchBoard(activeClassId, true)} />}
                        {sub.text_content && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2"><p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest">내용</p><CopyButton kind={{ type: 'text', value: sub.text_content }} /></div>
                            <p className="text-sm text-on-surface-variant font-bold leading-relaxed whitespace-pre-wrap">{sub.text_content}</p>
                          </div>
                        )}
                        {sub.image_urls?.length > 0 && (
                          <div className="space-y-2"><ImageCarousel
                            urls={sub.image_urls}
                            thumbClassName="w-full rounded-2xl object-contain max-h-96 cursor-zoom-in"
                          /><ImageCopyRow urls={sub.image_urls} /></div>
                        )}
                        {sub.link_url && (
                          <div className="flex items-center gap-2"><a href={sub.link_url} target="_blank" rel="noopener noreferrer"
                            className="flex-1 min-w-0 flex items-center gap-2 px-4 py-3 rounded-2xl bg-blue-50 border border-blue-100 text-blue-600 font-black text-sm hover:bg-blue-100 transition-all">
                            <ExternalLink size={15} /><span className="truncate">{sub.link_url}</span>
                          </a><CopyButton kind={{ type: 'text', value: sub.link_url }} /></div>
                        )}
                        {sub._group && sub._group.filter((r: any) => r.result_type === 'link' && r.link_url !== sub.link_url).map((r: any) => (
                          <div className="flex items-center gap-2"><a key={r.id} href={r.link_url} target="_blank" rel="noopener noreferrer"
                            className="flex-1 min-w-0 flex items-center gap-2 px-4 py-3 rounded-2xl bg-blue-50 border border-blue-100 text-blue-600 font-black text-sm hover:bg-blue-100 transition-all">
                            <ExternalLink size={15} /><span className="truncate">{r.link_url}</span>
                          </a><CopyButton kind={{ type: 'text', value: r.link_url }} /></div>
                        ))}
                        {sub.file_url && (
                          <div className="w-full flex items-center gap-2 px-4 py-3.5 bg-amber-50 border border-amber-100 rounded-2xl">
                            <File size={16} className="text-amber-500 shrink-0" />
                            <span className="text-sm font-black text-amber-700 truncate flex-1">{sub.display_name || '첨부 파일'}</span>
                            {getViewerKind(sub.display_name || '') !== 'unsupported' && (
                              <button
                                onClick={() => openResultFile({ url: sub.file_url, name: sub.display_name || '첨부파일' }, setViewerFile)}
                                title="미리보기"
                                className="w-8 h-8 rounded-lg hover:bg-amber-100 flex items-center justify-center text-amber-500 hover:text-amber-700 transition-colors shrink-0"
                              >
                                <ExternalLink size={15} />
                              </button>
                            )}
                            <button
                              onClick={() => openFile(sub.file_url, sub.display_name || '첨부파일')}
                              title="다운로드"
                              className="w-8 h-8 rounded-lg hover:bg-amber-100 flex items-center justify-center text-amber-400 hover:text-amber-600 transition-colors shrink-0"
                            >
                              <Download size={14} />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}</div>)}
                  </div>
                </div>
              </motion.div>
            </BodyPortal>
          );
        })()}

        {/* 수업 자료실 모달 */}
        {isResourceModalOpen && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center p-3 sm:p-6 bg-on-surface/40 backdrop-blur-sm" onClick={() => { setIsResourceModalOpen(false); setShowAddGeneralForm(false); }}>
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="w-full max-w-2xl bg-surface-container-lowest p-4 sm:p-8 rounded-2xl space-y-4 sm:space-y-6 relative shadow-lg border border-slate-200 dark:border-slate-700 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <button onClick={() => { setIsResourceModalOpen(false); setShowAddGeneralForm(false); }} className="absolute top-3 right-3 sm:top-6 sm:right-6 p-2 rounded-full hover:bg-surface-container transition-all"><X size={22} /></button>

              {/* 헤더 */}
              <div className="pr-8">
                <h3 className="text-[22px] sm:text-[26px] font-bold text-on-surface">수업 자료실</h3>
                <p className="text-[14px] text-on-surface-variant mt-1">클릭하면 새 탭으로 열립니다</p>
              </div>

              {/* 목록 */}
              {(() => {
                // 서브클래스면 부모 weekly_plan, 아니면 본인 weekly_plan 사용
                const effectivePlan = effectivePlanInfo.plan;
                // weekly_plan 에서 url 또는 material_id 가 있는 항목만 추출
                const planItems: any[] = normalizePlan(effectivePlan as any[]).filter(
                  (p: any) => p.url?.trim() || p.material_id
                );
                const hasAnything = planItems.length > 0;

                return (
                  <div className="space-y-2 max-h-[55vh] overflow-y-auto custom-scrollbar pr-1">

                    {/* 주차별 자료 (weekly_plan 기반) */}
                    {planItems.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[14px] font-bold text-on-surface-variant  px-1">{unit}별 자료</p>
                        {planItems.map((item: any, itemIdx: number) => {
                          const isNotice = isNoticeItem(item);
                          const prevItem = itemIdx > 0 ? planItems[itemIdx - 1] : null;
                          const sectionTitle = isNotice
                            ? (prevItem && isNoticeItem(prevItem) ? '' : '공지·전달사항')
                            : (item.group?.trim() && item.group.trim() !== (prevItem && !isNoticeItem(prevItem) ? prevItem.group?.trim() : '') ? item.group.trim() : '');
                          const isMaterial = !!item.material_id;
                          const origInfo = isMaterial
                            ? classMaterials.find((m: any) => m.id === item.material_id)
                            : null;
                          const myCopy = isMaterial ? planOverrides[item.material_id] : undefined;
                          const matInfo = (myCopy ?? origInfo) as any;
                          const originUpdated = !!(myCopy && origInfo && hasOriginUpdate(origInfo, myCopy));
                          const overrideBusy = overrideBusyId === item.material_id;

                          return (
                            <div key={`plan-${item.week}`} className="space-y-1">
                            {sectionTitle && (
                              <p className={`text-[14px] font-black px-1 pt-2 ${isNotice ? 'text-amber-700' : 'text-primary'}`}>
                                {sectionTitle}
                                {!isNotice && (() => { const rest = planItems.slice(itemIdx).filter((x: any) => !isNoticeItem(x)); const n = rest.findIndex((x: any) => (x.group || '').trim() !== (item.group || '').trim()); const c = n === -1 ? rest.length : n; return c > 0 ? <span className="ml-2 text-xs font-bold text-on-surface-variant/70">{c}{unit}</span> : null; })()}
                              </p>
                            )}
                            <div
                              className={`w-full flex flex-wrap sm:flex-nowrap items-center gap-x-2 gap-y-2 sm:gap-3 p-3 sm:p-4 bg-white rounded-2xl border border-surface-container-high group transition-all ${
                                isMaterial && !matInfo ? 'opacity-50' : ''
                              }`}
                            >
                              <button
                                onClick={() => {
                                  if (isMaterial) {
                                    if (matInfo) {
                                      setPreviewMaterial({ id: matInfo.id, plan_origin_id: (matInfo as any).plan_origin_id ?? null, class_id: matInfo.class_id, title: matInfo.title, content: matInfo.content || '', weekNumber: item.week, activity_urls: matInfo.activity_urls, attachments: matInfo.attachments, viewer_style: matInfo.viewer_style ?? origInfo?.viewer_style });
                                    } else {
                                      showToast('연결된 자료를 불러오지 못했어요. 원본이 비공개이거나 삭제됐을 수 있어요. 원본 주인에게 공개로 바꿔 달라고 요청해 주세요.');
                                    }
                                  } else {
                                    window.open(item.url, '_blank');
                                  }
                                }}
                                className={`flex items-center gap-2.5 sm:gap-3 flex-1 basis-full sm:basis-0 min-w-0 text-left transition-all ${
                                  isMaterial ? 'hover:text-secondary' : 'hover:text-primary'
                                }`}
                              >
                                {/* 아이콘 */}
                                <div className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                  isMaterial ? 'bg-secondary/10' : 'bg-primary/10'
                                }`}>
                                  {isMaterial
                                    ? <BookOpen size={16} className="text-secondary" />
                                    : <Link2 size={16} className="text-primary" />
                                  }
                                </div>

                                {/* 텍스트 */}
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-bold break-words">
                                    {isMaterial
                                      ? (matInfo ? (matInfo.title || '수업 자료 에디터') : '연결된 자료가 안 보여요 (원본 비공개/삭제)')
                                      : (item.topic || item.url)
                                    }
                                  </p>
                                  <p className="text-[14px] text-on-surface-variant truncate">
                                    {isNotice ? '공지' : `${item.week}${unit}`}
                                    {isMaterial ? ' · 수업 자료 에디터' : ` · ${item.url}`}
                                  </p>
                                </div>

                                {/* 뱃지 */}
                                {myCopy && (
                                  <span className="text-[13px] font-bold px-1.5 py-0.5 bg-primary-container text-primary rounded-md shrink-0">내 버전</span>
                                )}
                                {isMaterial && matInfo?.is_published && (
                                  <span className="text-[13px] font-bold px-1.5 py-0.5 bg-secondary/10 text-secondary rounded-md shrink-0">공개</span>
                                )}
                              </button>

                              {isMaterial && matInfo && (<button
                                onClick={() => setAnswersMaterial({ id: (matInfo as any).plan_origin_id ?? matInfo.id, class_id: matInfo.class_id ?? activeClassId ?? null, title: matInfo.title, content: matInfo.content || '', activity_urls: matInfo.activity_urls, viewer_style: matInfo.viewer_style ?? origInfo?.viewer_style })}
                                title="학생 답변 보기"
                                className="shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-xl font-bold text-[14px] bg-primary-container/50 text-primary hover:bg-primary-container transition-colors"
                              >
                                학생 답변
                              </button>)}
                              {/* 내 수업용으로 수정 (원본은 그대로 두고 내 반에만 복사본 생성) */}
                              {canForkPlanMaterial && isMaterial && origInfo && !myCopy && (
                                <button
                                  onClick={() => handleForkPlanMat(item.material_id)}
                                  disabled={overrideBusy}
                                  title="내 수업용으로 수정 — 원본은 그대로 두고, 내 반에만 복사본을 만들어 고칠 수 있어요"
                                  className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl font-bold text-[14px] bg-primary text-white hover:opacity-90 active:scale-[0.98] transition-all disabled:opacity-60"
                                >
                                  {overrideBusy ? <Loader2 size={13} className="animate-spin" /> : <Pencil size={13} />} 내 수업용 수정
                                </button>
                              )}
                              {/* 자료와 함께 저장된 링크 (자료가 있어도 링크는 따로 열 수 있게) */}
                              {isMaterial && item.url?.trim() && (
                                <button
                                  onClick={() => window.open(item.url.trim(), '_blank', 'noopener,noreferrer')}
                                  title={`연결된 링크 열기 — ${item.url.trim()}`}
                                  className="p-2 rounded-xl text-on-surface-variant hover:bg-primary/10 hover:text-primary transition-colors shrink-0"
                                >
                                  <Link2 size={16} />
                                </button>
                              )}
                              {/* 슬라이드 모드로 보기 (자료 에디터 자료만) */}
                              {isMaterial && matInfo && (
                                <button
                                  onClick={() => setSlideModeMaterial({ title: matInfo.title, content: matInfo.content || '', activity_urls: matInfo.activity_urls, attachments: matInfo.attachments })}
                                  title="슬라이드 모드로 보기"
                                  className="p-2 rounded-xl text-on-surface-variant hover:bg-primary-container/50 hover:text-primary transition-colors shrink-0"
                                >
                                  <GalleryHorizontal size={16} />
                                </button>
                              )}

                              <button
                                onClick={() => {
                                  if (isMaterial) {
                                    if (matInfo) {
                                      setPreviewMaterial({ id: matInfo.id, plan_origin_id: (matInfo as any).plan_origin_id ?? null, class_id: matInfo.class_id, title: matInfo.title, content: matInfo.content || '', weekNumber: item.week, activity_urls: matInfo.activity_urls, attachments: matInfo.attachments, viewer_style: matInfo.viewer_style ?? origInfo?.viewer_style });
                                    } else {
                                      showToast('연결된 자료를 불러오지 못했어요. 원본이 비공개이거나 삭제됐을 수 있어요. 원본 주인에게 공개로 바꿔 달라고 요청해 주세요.');
                                    }
                                  } else {
                                    window.open(item.url, '_blank');
                                  }
                                }}
                                title={isMaterial ? '수업 자료 페이지 보기' : '새 탭에서 링크 열기'}
                                className={`hidden sm:block p-2 rounded-xl text-on-surface-variant transition-colors shrink-0 ${
                                  isMaterial ? 'hover:bg-secondary/10 hover:text-secondary' : 'hover:bg-primary/10 hover:text-primary'
                                }`}
                              >
                                {isMaterial
                                  ? <Maximize2 size={14} />
                                  : <ExternalLink size={14} />
                                }
                              </button>
                            </div>


                            {/* 내 버전 편집: 자료 에디터에서 열기 */}
                            {myCopy && (
                              <button
                                onClick={() => navigate('/teaching-tools', { state: { activeToolId: 'material-editor', openMaterialId: myCopy.id } })}
                                className="w-full flex items-center justify-center gap-2 py-2 rounded-2xl bg-primary-container/50 text-primary border border-primary/30 text-[14px] font-bold hover:bg-primary-container transition-all"
                              >
                                <Pencil size={13} /> 내 버전 편집하기
                              </button>
                            )}

                            {/* 원본으로 되돌리기: 원본 업데이트 여부와 관계없이 항상 노출 */}
                            {myCopy && origInfo && !originUpdated && (
                              <button
                                onClick={() => handleApplyOrigin(item.material_id)}
                                disabled={overrideBusy}
                                title="내가 고친 내용을 버리고 원본 자료로 되돌려요 (직전 내용은 한 번 복구 가능)"
                                className="w-full flex items-center justify-center gap-2 py-2 rounded-2xl bg-white text-on-surface-variant border border-slate-200 dark:border-slate-700 text-[14px] font-bold hover:bg-surface-container transition-all disabled:opacity-50"
                              >
                                <RotateCcw size={13} /> 원본으로 되돌리기
                              </button>
                            )}

                            {/* 원본이 업데이트됐을 때 안내 */}
                            {originUpdated && origInfo && (
                              <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-primary-container/50 border border-primary/30 rounded-xl">
                                <span className="text-[14px] font-bold text-primary flex-1 min-w-[10rem]">원본이 업데이트됐어요</span>
                                <button
                                  onClick={() => handleApplyOrigin(item.material_id)}
                                  disabled={overrideBusy}
                                  className="text-[14px] font-bold px-2 py-1 rounded-lg bg-primary text-white hover:bg-primary transition-all disabled:opacity-50"
                                >원본으로 교체</button>
                                <button
                                  onClick={() => handleDismissOrigin(item.material_id, origInfo.content_updated_at)}
                                  disabled={overrideBusy}
                                  className="text-[14px] font-bold px-2 py-1 rounded-lg bg-white text-primary border border-primary/30 hover:bg-primary-container transition-all disabled:opacity-50"
                                >내 버전 유지</button>
                              </div>
                            )}

                            {/* 원본으로 교체한 직후 되돌리기 */}
                            {myCopy?.origin_backup && !originUpdated && (
                              <div className="flex justify-end px-1">
                                <button
                                  onClick={() => handleUndoOrigin(item.material_id)}
                                  disabled={overrideBusy}
                                  className="text-[14px] font-bold text-on-surface-variant/60 hover:bg-surface-container px-2 py-1 rounded-lg transition-all disabled:opacity-50"
                                >원본으로 교체하기 전으로 되돌리기</button>
                              </div>
                            )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* 빈 상태 */}
                    {!hasAnything && (
                      <div className="text-center py-6 text-on-surface-variant">
                        <BookOpen size={28} className="mx-auto mb-2 opacity-30" />
                        <p className="text-sm font-bold">{unit}별 자료 없음</p>
                        <p className="text-[14px] mt-0.5">학급 수정에서 {unit}별 계획에 URL 또는 에디터를 연결해보세요</p>
                      </div>
                    )}

                    {/* ── 자료 에디터 섹션 ── */}
                    <div className="pt-2">
                      <div className="flex items-center justify-between mb-2 px-1">
                        <p className="text-[14px] font-bold text-on-surface-variant ">자료 에디터</p>
                        <button
                          onClick={() => setShowEditorMatPicker(true)}
                          className="flex items-center gap-1 text-[14px] font-bold text-secondary hover:bg-secondary/10 px-2 py-1 rounded-lg transition-all"
                        >
                          <Plus size={11} /> 추가
                        </button>
                      </div>

                      {classMaterials.length === 0 ? (
                        <div className="text-center py-6 text-on-surface-variant">
                          <BookOpen size={28} className="mx-auto mb-2 opacity-30" />
                          <p className="text-[14px] font-bold">등록된 자료 에디터 자료가 없습니다</p>
                        </div>
                      ) : (() => {
                        const matsWithLinks = classMaterials.map((mat: any) => ({
                          mat,
                          linkedWeeks: effectivePlan.filter((p: any) => p.material_id === mat.id).map((p: any) => p.week),
                        }));
                        const unlinkedMats = matsWithLinks.filter(({ linkedWeeks }) => linkedWeeks.length === 0);
                        
                        const renderMatRow = ({ mat, linkedWeeks }: { mat: any; linkedWeeks: number[] }) => (
                          <div key={mat.id} className="flex flex-wrap sm:flex-nowrap items-center gap-x-2 gap-y-2 sm:gap-3 p-3 bg-white rounded-2xl border border-surface-container-high group">
                            <button
                              onClick={() => setPreviewMaterial({ id: mat.id, plan_origin_id: (mat as any).plan_origin_id ?? null, class_id: mat.class_id, title: mat.title, content: mat.content || '', weekNumber: linkedWeeks.length === 1 ? linkedWeeks[0] : undefined, activity_urls: mat.activity_urls, attachments: mat.attachments, viewer_style: mat.viewer_style })}
                              className="flex items-center gap-3 flex-1 basis-full sm:basis-0 min-w-0 text-left"
                            >
                              <div className="w-8 h-8 rounded-xl bg-secondary/10 text-secondary flex items-center justify-center shrink-0">
                                <BookOpen size={14} />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center flex-wrap gap-x-1.5 gap-y-1">
                                  <p className="text-sm font-bold break-words group-hover:text-secondary transition-colors">{mat.title}</p>
                                  {linkedWeeks.length > 0 && (
                                    <span className="text-[13px] font-bold px-1.5 py-0.5 bg-primary-container text-primary rounded-md shrink-0">{linkedWeeks.join(', ')}주차 연결됨</span>
                                  )}
                                </div>
                                {mat.week_number != null && (
                                  <p className="text-[14px] text-on-surface-variant truncate">{mat.week_number}{unit}</p>
                                )}
                              </div>
                            </button>
                            <button
                                onClick={() => setAnswersMaterial({ id: (mat as any).plan_origin_id ?? mat.id, class_id: mat.class_id ?? activeClassId ?? null, title: mat.title, content: mat.content || '', activity_urls: mat.activity_urls, viewer_style: mat.viewer_style })}
                                title="학생 답변 보기"
                                className="shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-xl font-bold text-[14px] bg-primary-container/50 text-primary hover:bg-primary-container transition-colors"
                              >
                                학생 답변
                              </button>
                            <button
                              onClick={() => setSlideModeMaterial({ title: mat.title, content: mat.content || '', activity_urls: mat.activity_urls, attachments: mat.attachments })}
                              title="슬라이드 모드로 보기"
                              className="p-2 rounded-xl text-on-surface-variant hover:bg-primary-container/50 hover:text-primary transition-colors shrink-0"
                            >
                              <GalleryHorizontal size={16} />
                            </button>
                            {(classInfo?.teacher_id === user?.id || classInfo?.assigned_teacher_id === user?.id) && (
                              <>
                                <button
                                  onClick={() => handleToggleEditorMatPublish(mat)}
                                  disabled={togglingEditorMatId === mat.id}
                                  title={mat.is_published ? '비공개로 전환' : '학생에게 공개'}
                                  className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-[14px] transition-colors ${
                                    mat.is_published
                                      ? 'bg-primary-container text-primary hover:bg-primary'
                                      : 'bg-surface-container text-on-surface-variant hover:bg-primary/10 hover:text-primary'
                                  }`}
                                >
                                  {togglingEditorMatId === mat.id ? (
                                    <Loader2 size={13} className="animate-spin" />
                                  ) : mat.is_published ? (
                                    <><Unlock size={13} /> 공개 중</>
                                  ) : (
                                    <><Lock size={13} /> 비공개</>
                                  )}
                                </button>
                                <button
                                  onClick={() => handleDeleteEditorMat(mat.id)}
                                  disabled={deletingEditorMatId === mat.id}
                                  className="p-2.5 text-error bg-error/10 hover:bg-error/20 rounded-xl transition-all shrink-0"
                                >
                                  {deletingEditorMatId === mat.id ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                                </button>
                              </>
                            )}
                          </div>
                        );

                        return (
                          <div className="space-y-1.5">
                            {unlinkedMats.map(renderMatRow)}

                            {unlinkedMats.length === 0 && (
                              <p className="text-[14px] text-on-surface-variant px-1 py-2">{unit}에 연결된 자료는 위쪽 “{unit}별 자료”에서 볼 수 있어요.</p>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* ── 학습 도구 섹션 ── */}
                    {(classInfo?.teacher_id === user?.id || classInfo?.assigned_teacher_id === user?.id) && (
                      <div className="pt-2">
                        <div className="flex items-center justify-between mb-2 px-1">
                          <p className="text-[14px] font-bold text-on-surface-variant ">학습 도구</p>
                          <button
                            onClick={() => setShowToolPicker(v => !v)}
                            className="flex items-center gap-1 text-[14px] font-bold text-primary hover:bg-primary/10 px-2 py-1 rounded-lg transition-all"
                          >
                            <Plus size={11} /> 추가
                          </button>
                        </div>
                        {showToolPicker && (() => {
                          const addableBuiltin = LEARNING_TOOLS.filter(t => !Object.prototype.hasOwnProperty.call(enabledTools, t.id));
                          const addableHub = aiHubApps.filter(app => !Object.prototype.hasOwnProperty.call(enabledTools, `external:${app.id}`));
                          return (
                            <div className="mb-2 p-2 bg-primary/5 border border-primary/20 rounded-2xl space-y-1 max-h-72 overflow-y-auto">
                              <p className="text-[14px] font-bold text-on-surface-variant px-2 py-1">이 반에 넣을 학습 도구를 고르세요 (넣은 뒤에는 비공개 상태로 시작해요)</p>
                              {addableBuiltin.map(tool => (
                                <button
                                  key={tool.id}
                                  onClick={() => handleAddBuiltinTool(tool.id)}
                                  disabled={togglingToolId === tool.id}
                                  className="w-full flex items-center gap-3 p-2.5 bg-white rounded-xl text-left hover:bg-primary/10 transition-colors disabled:opacity-50"
                                >
                                  <div className="w-7 h-7 rounded-lg bg-secondary/10 text-secondary flex items-center justify-center shrink-0">{tool.icon}</div>
                                  <span className="text-sm font-bold break-words">{tool.label}</span>
                                </button>
                              ))}
                              {addableHub.map(app => (
                                <button
                                  key={app.id}
                                  onClick={() => handleAddBuiltinTool(`external:${app.id}`)}
                                  disabled={togglingToolId === `external:${app.id}`}
                                  className="w-full flex items-center gap-3 p-2.5 bg-white rounded-xl text-left hover:bg-primary/10 transition-colors disabled:opacity-50"
                                >
                                  <div className="w-7 h-7 rounded-lg bg-secondary/10 text-secondary flex items-center justify-center shrink-0"><Sparkles size={14} /></div>
                                  <span className="text-sm font-bold break-words">{app.name}</span>
                                </button>
                              ))}
                              {addableBuiltin.length === 0 && addableHub.length === 0 && (
                                <p className="text-[14px] font-bold text-on-surface-variant/60 px-2 py-1.5">추가할 수 있는 도구가 모두 들어와 있어요.</p>
                              )}
                            </div>
                          );
                        })()}
                        <div className="space-y-1.5">
                          {LEARNING_TOOLS.filter(t => Object.prototype.hasOwnProperty.call(enabledTools, t.id)).map(tool => {
                            const isPublished = !!enabledTools[tool.id];
                            return (
                              <div key={tool.id} className="flex items-center gap-3 p-3 bg-white rounded-2xl border border-surface-container-high">
                                <div className="flex items-center gap-3 flex-1 min-w-0">
                                  <div className="w-8 h-8 rounded-xl bg-secondary/10 text-secondary flex items-center justify-center shrink-0">
                                    {tool.icon}
                                  </div>
                                  <p className="text-sm font-bold truncate">{tool.label}</p>
                                </div>
                                <button
                                  onClick={() => handleToggleTool(tool.id)}
                                  disabled={togglingToolId === tool.id}
                                  title={isPublished ? '비공개로 전환' : '학생에게 공개'}
                                  className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-[14px] transition-colors ${
                                    isPublished
                                      ? 'bg-primary-container text-primary hover:bg-primary'
                                      : 'bg-surface-container text-on-surface-variant hover:bg-primary/10 hover:text-primary'
                                  }`}
                                >
                                  {togglingToolId === tool.id ? (
                                    <Loader2 size={13} className="animate-spin" />
                                  ) : isPublished ? (
                                    <><Unlock size={13} /> 공개 중</>
                                  ) : (
                                    <><Lock size={13} /> 비공개</>
                                  )}
                                </button>
                                <button
                                  onClick={() => handleRemoveBuiltinTool(tool.id, tool.label)}
                                  disabled={togglingToolId === tool.id}
                                  title="학습 도구에서 빼기"
                                  className="shrink-0 p-1.5 rounded-xl text-on-surface-variant hover:text-red-500 hover:bg-red-50 transition-colors disabled:opacity-50"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            );
                          })}
                          {aiHubApps.filter(app => Object.prototype.hasOwnProperty.call(enabledTools, `external:${app.id}`)).map(app => {
                            const toolId = `external:${app.id}`;
                            const isPublished = !!enabledTools[toolId];
                            const isPrimary = classInfo?.primary_tool_id === toolId;
                            const isAutoSynced = !!autoSyncedTools[toolId];
                            return (
                              <div key={toolId} className="flex flex-col gap-2 p-3 bg-white rounded-2xl border border-surface-container-high">
                                <div className="flex items-center gap-3">
                                  <div className="flex items-center gap-3 flex-1 min-w-0">
                                    <div className="w-8 h-8 rounded-xl bg-secondary/10 text-secondary flex items-center justify-center shrink-0">
                                      <Sparkles size={14} />
                                    </div>
                                    <p className="text-sm font-bold truncate">{app.name}</p>
                                    {isPrimary && (
                                      <span className="shrink-0 text-[14px] font-bold text-primary bg-primary-container px-2 py-0.5 rounded-full">메인 도구</span>
                                    )}
                                    {isAutoSynced && (
                                      <span title="학교 프로젝트 자료에 연결된 앱이라 자동으로 들어왔어요. 학생에게 보일지는 오른쪽 버튼으로 정할 수 있어요." className="shrink-0 text-[14px] font-bold text-fuchsia-700 bg-fuchsia-100 px-2 py-0.5 rounded-full">학교 자료로 배정됨</span>
                                    )}
                                  </div>
                                  <button
                                    onClick={() => handleToggleTool(toolId)}
                                    disabled={togglingToolId === toolId}
                                    title={isPublished ? '비공개로 전환' : '학생에게 공개'}
                                    className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-[14px] transition-colors ${
                                      isPublished
                                        ? 'bg-primary-container text-primary hover:bg-primary'
                                        : 'bg-surface-container text-on-surface-variant hover:bg-primary/10 hover:text-primary'
                                    }`}
                                  >
                                    {togglingToolId === toolId ? (
                                      <Loader2 size={13} className="animate-spin" />
                                    ) : isPublished ? (
                                      <><Unlock size={13} /> 공개 중</>
                                    ) : (
                                      <><Lock size={13} /> 비공개</>
                                    )}
                                  </button>
                                  {!isAutoSynced && (
                                    <button
                                      onClick={() => handleDisconnectHubApp(toolId, app.name)}
                                      disabled={togglingToolId === toolId}
                                      title="이 클래스에서 연결 해제"
                                      className="shrink-0 p-1.5 rounded-xl text-on-surface-variant hover:text-red-500 hover:bg-red-50 transition-colors disabled:opacity-50"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                                {!isPrimary && (
                                  <button
                                    onClick={() => handleSetPrimaryTool(toolId, app)}
                                    disabled={settingPrimaryToolId === toolId}
                                    className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl font-bold text-[14px] text-primary bg-primary/10 hover:bg-primary/20 transition-colors disabled:opacity-50"
                                  >
                                    {settingPrimaryToolId === toolId ? (
                                      <><Loader2 size={13} className="animate-spin" /> 설정 중...</>
                                    ) : (
                                      <><Sparkles size={13} /> 메인 수업도구로 사용 (1~{PRIMARY_TOOL_AUTO_WEEKS}{unit} 자료 자동 생성)</>
                                    )}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* ── 일반 자료 섹션 ── */}
                    <div className="pt-2">
                      <div className="flex items-center justify-between mb-2 px-1">
                        <p className="text-[14px] font-bold text-on-surface-variant ">일반 자료</p>
                        <button
                          onClick={() => {
                            if (showAddGeneralForm && !editingGeneralMatId) {
                              setShowAddGeneralForm(false);
                            } else {
                              setEditingGeneralMatId(null);
                              setGeneralMatForm({ title: '', type: 'link', url: '', file: null, weeks: [] });
                              setShowAddGeneralForm(true);
                            }
                          }}
                          className="flex items-center gap-1 text-[14px] font-bold text-primary hover:bg-primary/10 px-2 py-1 rounded-lg transition-all"
                        >
                          <Plus size={11} /> 추가
                        </button>
                      </div>

                      {/* 추가/수정 폼 */}
                      {showAddGeneralForm && (
                        <div className="mb-3 p-4 bg-primary/5 border border-primary/20 rounded-2xl space-y-3">
                          {editingGeneralMatId && (
                            <p className="text-[14px] font-bold text-primary">자료 수정 중</p>
                          )}
                          <input
                            type="text"
                            placeholder="자료 제목"
                            value={generalMatForm.title}
                            onChange={e => setGeneralMatForm(f => ({ ...f, title: e.target.value }))}
                            className="w-full px-3 py-2 bg-white border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold focus:border-primary/40 outline-none"
                          />
                          {(() => {
                            const planList = effectivePlanInfo.plan as any[];
                            if (planList.length === 0) return null;
                            return (
                              <div className="bg-white border border-slate-200 dark:border-slate-700 rounded-xl p-2">
                                <div className="flex items-center justify-between px-1 pb-1.5">
                                  <p className="text-[14px] font-bold text-on-surface-variant">표시할 차시 (여러 개 선택 가능 · 선택 안 하면 일반 자료 탭에만 표시)</p>
                                  {generalMatForm.weeks.length > 0 && (
                                    <button type="button" onClick={() => setGeneralMatForm(f => ({ ...f, weeks: [] }))} className="text-[14px] font-bold text-primary hover:underline shrink-0 ml-2">모두 해제</button>
                                  )}
                                </div>
                                <div className="max-h-44 overflow-y-auto space-y-0.5">
                                  {planList.map((w: any) => {
                                    const checked = generalMatForm.weeks.includes(w.week);
                                    return (
                                      <label key={w.week} className={`flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer text-[14px] font-bold transition-colors ${checked ? 'bg-primary/10 text-primary' : 'hover:bg-surface-container-low'}`}>
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() => setGeneralMatForm(f => ({ ...f, weeks: checked ? f.weeks.filter(n => n !== w.week) : [...f.weeks, w.week] }))}
                                          className="accent-primary"
                                        />
                                        <span className="truncate">{w.week}차시{w.topic ? ` · ${w.topic}` : ''}</span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })()}
                          <div className="flex gap-2">
                            <button
                              disabled={!!editingGeneralMatId}
                              onClick={() => setGeneralMatForm(f => ({ ...f, type: 'link', file: null }))}
                              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-[14px] font-bold border-2 transition-all ${generalMatForm.type === 'link' ? 'border-primary bg-primary text-white' : 'border-slate-200 dark:border-slate-700 text-on-surface-variant hover:border-primary/30'} ${!!editingGeneralMatId && generalMatForm.type !== 'link' ? 'opacity-30 cursor-not-allowed hover:border-slate-200 dark:border-slate-700' : ''}`}
                            >
                              <Link2 size={12} /> 링크
                            </button>
                            <button
                              disabled={!!editingGeneralMatId}
                              onClick={() => setGeneralMatForm(f => ({ ...f, type: 'file', url: '' }))}
                              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-[14px] font-bold border-2 transition-all ${generalMatForm.type === 'file' ? 'border-primary bg-primary text-white' : 'border-slate-200 dark:border-slate-700 text-on-surface-variant hover:border-primary/30'} ${!!editingGeneralMatId && generalMatForm.type !== 'file' ? 'opacity-30 cursor-not-allowed hover:border-slate-200 dark:border-slate-700' : ''}`}
                            >
                              <Upload size={12} /> 파일
                            </button>
                          </div>
                          {generalMatForm.type === 'link' ? (
                            <input
                              type="url"
                              placeholder="https://..."
                              value={generalMatForm.url}
                              onChange={e => setGeneralMatForm(f => ({ ...f, url: e.target.value }))}
                              className="w-full px-3 py-2 bg-white border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold focus:border-primary/40 outline-none"
                            />
                          ) : (
                            (() => {
                              const overLimit = !!generalMatForm.file && generalMatForm.file.size > 50 * 1024 * 1024;
                              const sizeMB = generalMatForm.file ? (generalMatForm.file.size / (1024 * 1024)).toFixed(1) : null;
                              const editingFileName = editingGeneralMatId ? generalMaterials.find(m => m.id === editingGeneralMatId)?.file_name : null;
                              return (
                                <div className="space-y-1">
                                  {editingFileName && !generalMatForm.file && (
                                    <p className="text-[14px] font-bold text-on-surface-variant/60">현재 파일: {editingFileName} (새 파일을 선택하면 교체됩니다)</p>
                                  )}
                                  <label {...plainDrop(files => setGeneralMatForm(prev => ({ ...prev, file: files[0] })))} className={`flex flex-col items-center gap-1.5 p-3 bg-white border-2 border-dashed rounded-xl cursor-pointer transition-all data-[over=true]:border-primary data-[over=true]:bg-primary/5 ${overLimit ? 'border-red-400 hover:border-red-500' : 'border-slate-200 dark:border-slate-700 hover:border-primary/40'}`}>
                                    <Upload size={18} className={overLimit ? 'text-red-400' : 'text-primary/60'} />
                                    <span className={`text-[14px] font-bold ${overLimit ? 'text-red-500' : 'text-on-surface-variant'}`}>
                                      {generalMatForm.file ? generalMatForm.file.name : (editingFileName ? '새 파일 선택 (선택 안 하면 기존 파일 유지)' : '파일 선택 또는 끌어다 놓기 (PDF, PPT, HWP 등)')}
                                    </span>
                                    {sizeMB && (
                                      <span className={`text-[14px] font-bold ${overLimit ? 'text-red-500' : 'text-on-surface-variant'}`}>
                                        {sizeMB}MB {overLimit ? '— 50MB 초과! 더 작은 파일을 선택해주세요' : '/ 50MB'}
                                      </span>
                                    )}
                                    {!generalMatForm.file && !editingFileName && (
                                      <span className="text-[14px] text-on-surface-variant/60 font-bold">최대 50MB</span>
                                    )}
                                    <input type="file" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) setGeneralMatForm(prev => ({ ...prev, file: f })); }} />
                                  </label>
                                </div>
                              );
                            })()
                          )}
                          <div className="flex gap-2">
                            <button
                              onClick={() => { setShowAddGeneralForm(false); setEditingGeneralMatId(null); setGeneralMatForm({ title: '', type: 'link', url: '', file: null, weeks: [] }); }}
                              className="flex-1 py-2 rounded-xl text-[14px] font-bold border border-slate-200 dark:border-slate-700 text-on-surface-variant hover:bg-surface-container-low transition-all"
                            >취소</button>
                            <button
                              onClick={handleAddGeneralMat}
                              disabled={generalMatUploading || (generalMatForm.type === 'file' && !!generalMatForm.file && generalMatForm.file.size > 50 * 1024 * 1024)}
                              className="flex-1 py-2 rounded-xl text-[14px] font-bold bg-primary text-white hover:bg-primary/90 disabled:opacity-50 transition-all flex items-center justify-center gap-1"
                            >
                              {generalMatUploading ? <Loader2 size={12} className="animate-spin" /> : null}
                              {generalMatUploading ? (editingGeneralMatId ? '수정 중...' : '등록 중...') : (editingGeneralMatId ? '수정 완료' : '등록')}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* 일반 자료 목록 */}
                      {generalMaterials.length === 0 && !showAddGeneralForm ? (
                        <div className="text-center py-6 text-on-surface-variant">
                          <FileText size={28} className="mx-auto mb-2 opacity-30" />
                          <p className="text-[14px] font-bold">등록된 일반 자료가 없습니다</p>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {[...generalMaterials].sort((a, b) => (a.title || '').localeCompare(b.title || '', 'ko', { numeric: true, sensitivity: 'base' })).map(mat => (
                            <div key={mat.id} className="flex flex-wrap sm:flex-nowrap items-center gap-x-2 gap-y-2 sm:gap-3 p-3 bg-white rounded-2xl border border-surface-container-high group">
                              <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${mat.type === 'file' ? 'bg-primary-container' : 'bg-cyan-100'}`}>
                                {mat.type === 'file' ? <File size={14} className="text-primary" /> : <Link2 size={14} className="text-cyan-600" />}
                              </div>
                              <div className="flex-1 basis-[calc(100%-2.75rem)] sm:basis-0 min-w-0">
                                {mat.type === 'link' ? (
                                  <a href={mat.url} target="_blank" rel="noopener noreferrer" className="text-sm font-bold hover:text-primary transition-colors truncate block">{mat.title}</a>
                                ) : (
                                  <button
                                    onClick={() => openGeneralMaterial(mat)}
                                    className="text-sm font-bold hover:text-primary transition-colors truncate block text-left"
                                  >{mat.title}</button>
                                )}
                                <p className="text-[14px] text-on-surface-variant truncate">
                                  {(() => {
                                    const ws: number[] = (mat.week_numbers && mat.week_numbers.length > 0) ? mat.week_numbers : (mat.week_number != null ? [mat.week_number] : []);
                                    return ws.length > 0 ? <span className="mr-1.5 px-1.5 py-0.5 rounded-md bg-cyan-100 text-cyan-700 font-bold">{ws.join('·')}차시</span> : null;
                                  })()}
                                  {mat.type === 'link' ? mat.url : mat.file_name}
                                </p>
                              </div>
                              {mat.type === 'file' && (
                                <button
                                  onClick={async () => {
                                    const { data } = supabase.storage.from('student-attachments').getPublicUrl(mat.file_path);
                                    const res = await fetch(data.publicUrl);
                                    const blob = await res.blob();
                                    const blobUrl = URL.createObjectURL(blob);
                                    const a = document.createElement('a');
                                    a.href = blobUrl;
                                    a.download = mat.file_name || mat.title;
                                    a.click();
                                    URL.revokeObjectURL(blobUrl);
                                  }}
                                  className="p-2.5 text-primary bg-primary/10 hover:bg-primary/20 rounded-xl transition-all shrink-0"
                                  title="다운로드"
                                >
                                  <Download size={17} />
                                </button>
                              )}
                              {(classInfo?.teacher_id === user?.id || classInfo?.assigned_teacher_id === user?.id) && (
                                <>
                                  <button
                                    onClick={() => handleEditGeneralMat(mat)}
                                    className="p-2.5 text-on-surface-variant bg-surface-container-high hover:bg-primary/10 hover:text-primary rounded-xl transition-all shrink-0"
                                    title="수정"
                                  >
                                    <Pencil size={17} />
                                  </button>
                                  <button
                                    onClick={() => handleDeleteGeneralMat(mat.id, mat.file_path)}
                                    disabled={deletingGeneralMatId === mat.id}
                                    className="p-2.5 text-error bg-error/10 hover:bg-error/20 rounded-xl transition-all shrink-0"
                                  >
                                    {deletingGeneralMatId === mat.id ? <Loader2 size={17} className="animate-spin" /> : <Trash2 size={17} />}
                                  </button>
                                </>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {showEditorMatPicker && user && (
        <ImportMaterialModal
          userId={user.id}
          onClose={() => setShowEditorMatPicker(false)}
          onSelect={(m: ImportableMaterial) => { handleImportEditorMat(m); }}
        />
      )}

      {pendingEditorMat && (
        <BodyPortal>
          <div className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/40 px-4" onClick={() => !linkingEditorMat && setPendingEditorMat(null)}>
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md max-h-[80vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
              <div className="flex items-center gap-3 px-5 py-4 border-b border-surface-container shrink-0">
                <div className="flex-1 min-w-0">
                  <p className="font-black text-sm text-on-surface break-words">"{pendingEditorMat.title}" 수업에 쓰기</p>
                  <p className="text-[14px] text-on-surface-variant mt-0.5">몇 {unit}에 쓸지 고르세요 (복사 없이 원본을 그대로 가리켜요)</p>
                </div>
                <button onClick={() => setPendingEditorMat(null)} disabled={linkingEditorMat} className="p-1.5 rounded-xl hover:bg-surface-container transition-colors text-on-surface-variant shrink-0">
                  <X size={16} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-1.5">
                {(Array.isArray(classInfo?.weekly_plan) ? classInfo.weekly_plan : []).map((it: any, i: number) => {
                  const mine = it.material_id === pendingEditorMat.id;
                  const other = !!it.material_id && !mine;
                  return (
                    <button
                      key={i}
                      disabled={linkingEditorMat || mine}
                      onClick={() => linkEditorMatToWeek(i)}
                      className={`flex items-center gap-3 w-full text-left px-4 py-3 rounded-2xl border border-transparent transition-all ${mine ? 'opacity-50 cursor-not-allowed' : 'hover:bg-surface-container-low'}`}
                    >
                      <span className="w-7 h-7 rounded-lg bg-primary/10 text-primary text-[14px] font-black flex items-center justify-center shrink-0">{i + 1}</span>
                      <span className="font-bold text-sm flex-1 text-on-surface break-words">{it.topic?.trim() || '(주제 없음)'}</span>
                      {mine && <span className="text-[14px] font-black text-primary bg-primary/10 px-2 py-0.5 rounded-full shrink-0">이 자료</span>}
                      {other && <span className="text-[14px] font-black text-on-surface-variant bg-surface-container px-2 py-0.5 rounded-full shrink-0">다른 자료 있음</span>}
                    </button>
                  );
                })}
                <button
                  disabled={linkingEditorMat}
                  onClick={() => linkEditorMatToWeek(-1)}
                  className="flex items-center gap-3 w-full text-left px-4 py-3 rounded-2xl border border-dashed border-primary/40 text-primary font-bold text-sm hover:bg-primary/5 transition-all"
                >
                  <Plus size={15} /> 새 {unit}로 추가 ({(Array.isArray(classInfo?.weekly_plan) ? classInfo.weekly_plan.length : 0) + 1}{unit})
                </button>
              </div>
              <div className="flex items-center gap-2 px-5 py-4 border-t border-surface-container shrink-0">
                <p className="flex-1 text-[14px] font-bold text-on-surface-variant">{linkingEditorMat ? '저장 중…' : '고르면 바로 학생에게 보여요'}</p>
                {linkingEditorMat && <Loader2 size={14} className="animate-spin text-primary" />}
              </div>
            </div>
          </div>
        </BodyPortal>
      )}

      <UpgradeModal
        isOpen={!!upgradeModalReason}
        onClose={() => setUpgradeModalReason(null)}
        reason={upgradeModalReason ?? 'class_limit'}
      />

      {/* ── 학교 프로젝트 관리 모달 ── */}
      <SchoolProjectModal
        isOpen={isProjectModalOpen}
        onClose={() => { setIsProjectModalOpen(false); setEditingProject(null); }}
        onSaved={() => {}}
        editProject={editingProject}
      />

      {/* ── 학교 그룹 관리 모달 ── */}
      <AnimatePresence>
        {isSchoolModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[200] flex items-center justify-center p-4"
            onClick={() => setIsSchoolModalOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              {/* 헤더 */}
              <div className="bg-gradient-to-r from-violet-600 to-indigo-600 px-8 py-6 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-white/20 rounded-2xl flex items-center justify-center">
                    <GraduationCap size={20} className="text-white" />
                  </div>
                  <div>
                    <h2 className="text-white font-black text-base">학교 그룹 관리</h2>
                    <p className="text-violet-200 text-[11px] font-semibold">같은 학교 학급을 묶어 담당 선생님께 공유 링크 전달</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsSchoolModalOpen(false)}
                  className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-6 space-y-6 max-h-[70vh] overflow-y-auto">
                {/* 새 학교 그룹 만들기 */}
                <div className="space-y-3">
                  <p className="text-xs font-black text-gray-500 uppercase tracking-widest">새 학교 그룹 만들기</p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newSchoolName}
                      onChange={e => setNewSchoolName(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && handleCreateSchool()}
                      placeholder="예: ○○고등학교"
                      className="flex-1 px-4 py-3 bg-gray-50 border-2 border-gray-200 focus:border-violet-400 focus:bg-white rounded-xl font-bold text-gray-900 outline-none transition-all text-sm placeholder:text-gray-400"
                    />
                    <button
                      onClick={handleCreateSchool}
                      disabled={!newSchoolName.trim() || schoolCreating}
                      className="px-5 py-3 bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white font-black rounded-xl text-sm flex items-center gap-2 transition-all"
                    >
                      {schoolCreating ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
                      만들기
                    </button>
                  </div>
                </div>

                {/* 학교 목록 */}
                <div className="space-y-3">
                  <p className="text-xs font-black text-gray-500 uppercase tracking-widest">내 학교 그룹</p>
                  {schoolsLoading ? (
                    <div className="flex items-center justify-center py-8">
                      <Loader2 size={24} className="animate-spin text-violet-400" />
                    </div>
                  ) : schools.length === 0 ? (
                    <div className="py-8 text-center bg-gray-50 rounded-2xl border border-dashed border-gray-200">
                      <GraduationCap size={28} className="text-gray-300 mx-auto mb-2" />
                      <p className="text-sm font-bold text-gray-400">아직 학교 그룹이 없습니다</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {schools.map(school => {
                        const assignedClasses = classes.filter(c => c.school_id === school.id);
                        const isCopied = schoolCopiedId === school.id;
                        const isEditing = editingSchoolId === school.id;
                        const isDeleting = deletingSchoolId === school.id;
                        return (
                          <div key={school.id} className="bg-gray-50 rounded-2xl border border-gray-100 p-4 space-y-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex-1 min-w-0">
                                {/* 학교 이름 — 인라인 편집 */}
                                {isEditing ? (
                                  <div className="flex items-center gap-2">
                                    <input
                                      autoFocus
                                      type="text"
                                      value={editingSchoolName}
                                      onChange={e => setEditingSchoolName(e.target.value)}
                                      onKeyDown={e => {
                                        if (e.key === 'Enter') handleUpdateSchool(school.id);
                                        if (e.key === 'Escape') setEditingSchoolId(null);
                                      }}
                                      className="flex-1 px-3 py-1.5 bg-white border-2 border-violet-400 rounded-lg text-sm font-black text-gray-900 outline-none"
                                    />
                                    <button
                                      onClick={() => handleUpdateSchool(school.id)}
                                      disabled={schoolUpdating}
                                      className="px-3 py-1.5 bg-violet-600 text-white text-xs font-black rounded-lg hover:bg-violet-700 disabled:opacity-50 flex items-center gap-1"
                                    >
                                      {schoolUpdating ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                                      저장
                                    </button>
                                    <button
                                      onClick={() => setEditingSchoolId(null)}
                                      className="px-3 py-1.5 bg-gray-200 text-gray-600 text-xs font-black rounded-lg hover:bg-gray-300"
                                    >
                                      취소
                                    </button>
                                  </div>
                                ) : (
                                  <p className="font-black text-gray-900 text-sm truncate">{school.name}</p>
                                )}
                                <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                                  <button
                                    onClick={() => handleCopySchoolCode(school.id, school.entry_code)}
                                    className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border-2 transition-all ${
                                      schoolCodeCopiedId === school.id
                                        ? 'bg-green-50 border-green-300 text-green-700'
                                        : 'bg-violet-50 border-violet-200 hover:border-violet-400 text-violet-700'
                                    }`}
                                    title="클릭하여 입장코드 복사"
                                  >
                                    <span className="text-[10px] font-bold text-gray-400">입장코드</span>
                                    <span className="text-base font-black tracking-[0.2em] font-mono">
                                      {schoolCodeCopiedId === school.id ? '복사됨!' : school.entry_code}
                                    </span>
                                    {schoolCodeCopiedId === school.id
                                      ? <CheckCircle2 size={14} className="text-green-500 shrink-0" />
                                      : <Copy size={13} className="text-violet-400 shrink-0" />
                                    }
                                  </button>
                                  <span className="text-[10px] font-bold text-gray-400">배정된 학급: {assignedClasses.length}개</span>
                                </div>
                                <details className="mt-2">
                                  <summary className="text-[12px] font-black text-violet-700 cursor-pointer">공유 페이지 입장 설정 {school.share_require_code === false ? '· 코드 없이 공개 중' : ''}</summary>
                                  <div className="mt-2 max-w-md">
                                    <ShareAccessSettings
                                      table="schools"
                                      id={school.id}
                                      requireCode={school.share_require_code !== false}
                                      maskNames={school.share_mask_names !== false}
                                      onChange={(patch) => setSchools((prev: any[]) => prev.map(x => (x.id === school.id ? { ...x, ...patch } : x)))}
                                    />
                                  </div>
                                </details>
                              </div>
                              {/* 링크복사 / 수정 / 삭제 버튼 */}
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  onClick={() => handleCopySchoolLink(school.id)}
                                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black transition-all ${
                                    isCopied ? 'bg-green-500 text-white' : 'bg-violet-100 hover:bg-violet-200 text-violet-700'
                                  }`}
                                >
                                  <Link2 size={12} />
                                  {isCopied ? '복사됨!' : '학교 페이지 링크'}
                                </button>
                                {!isEditing && (
                                  <button
                                    onClick={() => { setEditingSchoolId(school.id); setEditingSchoolName(school.name); }}
                                    className="w-8 h-8 rounded-xl bg-gray-200 hover:bg-gray-300 flex items-center justify-center text-gray-500 transition-all"
                                    title="이름 수정"
                                  >
                                    <RefreshCw size={13} />
                                  </button>
                                )}
                                <button
                                  onClick={() => handleDeleteSchool(school.id, school.name)}
                                  disabled={isDeleting}
                                  className="w-8 h-8 rounded-xl bg-red-50 hover:bg-red-100 flex items-center justify-center text-red-400 hover:text-red-600 transition-all disabled:opacity-50"
                                  title="삭제"
                                >
                                  {isDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                                </button>
                              </div>
                            </div>

                            {/* 클래스 배정 */}
                            <div className="space-y-1.5">
                              <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">학급 배정</p>
                              <div className="flex flex-wrap gap-1.5">
                                {classes.map(cls => {
                                  const isAssigned = cls.school_id === school.id;
                                  const isAssigning = assigningClassId === cls.id;
                                  return (
                                    <button
                                      key={cls.id}
                                      onClick={() => handleAssignClassToSchool(cls.id, isAssigned ? null : school.id)}
                                      disabled={isAssigning || (cls.school_id !== null && cls.school_id !== school.id)}
                                      className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-black transition-all disabled:opacity-40 ${
                                        isAssigned
                                          ? 'bg-violet-600 text-white shadow-sm'
                                          : cls.school_id !== null && cls.school_id !== school.id
                                            ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                                            : 'bg-white border border-gray-200 text-gray-600 hover:border-violet-300 hover:text-violet-600'
                                      }`}
                                      title={
                                        cls.school_id !== null && cls.school_id !== school.id
                                          ? '다른 학교 그룹에 이미 배정됨'
                                          : isAssigned ? '클릭하여 배정 해제' : '클릭하여 배정'
                                      }
                                    >
                                      {isAssigning
                                        ? <Loader2 size={10} className="animate-spin" />
                                        : isAssigned ? <CheckCircle2 size={10} /> : null
                                      }
                                      {cls.name}
                                      {cls.subject && cls.subject !== '담임' && (
                                        <span className="opacity-60">· {cls.subject}</span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                              {assignedClasses.length > 0 && (
                                <p className="text-[10px] text-violet-600 font-semibold pt-1">
                                  배정됨: {assignedClasses.map(c => c.name).join(', ')}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="pt-2 pb-1">
                  <p className="text-[11px] text-gray-400 leading-relaxed text-center">
                    학교 링크를 복사하여 관리자·부장 선생님께 공유하세요.<br />
                    입장 코드를 알면 학교 전체 반의 결과를 탭으로 볼 수 있습니다.
                  </p>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    <SubmissionViewerModal
      isOpen={!!viewerFile}
      onClose={() => setViewerFile(null)}
      fileUrl={viewerFile?.url || ''}
      fileName={viewerFile?.name || ''}
    />
    </>
  );
};

const DashboardSkeleton = () => (
  <div className="space-y-8 animate-pulse">
    <div className="h-44 bg-surface-container rounded-[1.75rem]" />
    <div className="grid grid-cols-12 gap-8">
      <div className="col-span-3 h-96 bg-surface-container rounded-[1.75rem]" />
      <div className="col-span-9 h-96 bg-surface-container rounded-[1.75rem]" />
    </div>
  </div>
);

export default Classroom;
