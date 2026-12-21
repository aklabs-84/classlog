import { useState, useEffect, useMemo } from 'react';
import { DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy, arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import SortablePlanRow from '../components/classroom/SortablePlanRow';
import { finalizePlan, normalizePlan } from '../lib/planOrder';
import RecapKeywordsEditor from '../components/classroom/RecapKeywordsEditor';
import { createPortal } from 'react-dom';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { toUnitLabel } from '../lib/unitLabel';
import { useAuth } from '../lib/auth';
import SchoolProjectSurveyTab from '../components/classroom/SchoolProjectSurveyTab';
import ProjectTeacherStatus from '../components/classroom/ProjectTeacherStatus';
import ProjectResultSummary from '../components/classroom/ProjectResultSummary';
import InstructorDocsAdminTab from '../components/classroom/InstructorDocsAdminTab';
import ProjectQuizTab from '../components/classroom/ProjectQuizTab';
import SendBoardTab from '../components/classroom/SendBoardTab';
import {
  ArrowLeft,
  School,
  Search,
  MapPin,
  Users,
  GraduationCap,
  ChevronDown,
  ChevronRight,
  Plus,
  X,
  AlertTriangle,
  Loader2,
  MoreVertical,
  FolderInput,
  Archive,
  ArchiveRestore,
  Trash2,
  BookOpen,
  Pencil,
  Copy,
  Check,
  UserPlus,
  UserMinus,
  Link as LinkIcon,
  Save,
  CalendarRange,
  Lightbulb,
  HelpCircle,
  ChevronUp,
  Camera,
  GripVertical, Megaphone,
} from 'lucide-react';
import ClassPeriodInput from '../components/common/ClassPeriodInput';
import SchoolInfoEditModal from '../components/classroom/SchoolInfoEditModal';
import SchoolMaterialsTab from '../components/classroom/SchoolMaterialsTab';
import { appConfirm, appToast } from '../lib/appDialog';

interface ImportableMaterial {
  id: string;
  title: string;
  content: string | null;
  week_number: number | null;
  class_id: string | null;
  className: string;
  activity_urls?: { url: string; label: string }[];
}

interface WeeklyPlanItem {
  week: number;
  kind?: 'notice';
  group?: string;
  topic: string;
  url?: string;
  material_id?: string;
  recap?: string[];
  requires_result?: boolean;
  requires_activity?: boolean;
}

const PAGE_TABS = [
  { key: 'schools', label: '학교 목록' },
  { key: 'teachers', label: '강사 관리' },
  { key: 'docs', label: '강사 제출 서류' },
  { key: 'materials', label: '수업 자료' },
  { key: 'quiz', label: '공통 퀴즈' },
  { key: 'board', label: '공통 보드' },
  { key: 'plan', label: '주차별 계획' },
  { key: 'survey', label: '설문' },
  { key: 'summary', label: '결과 요약' },
] as const;
type PageTabKey = (typeof PAGE_TABS)[number]['key'];

const TAB_GUIDES: Record<string, { title: string; steps: string[] }> = {
  schools: {
    title: '참여하는 학교를 등록하고 관리하는 곳입니다',
    steps: [
      '오른쪽 위 [학교 추가]로 이 프로젝트에 참여하는 학교를 등록하세요.',
      '학교 담당자에게는 위쪽의 [학교 담당자 공유 URL]을 보내 주세요. 로그인 없이 학교 현황을 볼 수 있습니다.',
      '학교 이름을 누르면 그 학교의 반·학생 현황을 자세히 볼 수 있고, 오른쪽 ⋮ 버튼으로 수정·보관·삭제할 수 있습니다.',
    ],
  },
  teachers: {
    title: '반을 만들고 담당 선생님을 정하는 곳입니다',
    steps: [
      '[반 추가]로 학교별 반을 만들고 담당 선생님을 정하세요.',
      '선생님은 위쪽의 [강사 참가코드]로 합류하거나, 직접 검색해서 배정할 수 있습니다.',
      '같은 수업을 여러 선생님이 진행한다면 [과목 묶음]으로 묶어 두세요. 결과 요약에서 학교가 달라도 합산해 볼 수 있습니다.',
    ],
  },
  docs: {
    title: '배정된 강사에게 받을 서류를 정하고, 냈는지 확인하는 곳입니다',
    steps: [
      '[서류 추가]로 이 사업에 필요한 서류를 만드세요. 파일 올리기·동의 체크·동의 서명·계약서 서명 중에서 고를 수 있습니다.',
      '강사는 배정받은 반 화면 맨 위의 "시작 안내"에서 이 서류들을 보고 바로 제출합니다.',
      '아래 제출 현황은 실시간으로 바뀝니다. 동그라미를 눌러 파일을 열어 보고 "확인 완료"나 "다시 내 주세요"를 정하세요.',
    ],
  },
  quiz: {
    title: '내가 만든 퀴즈를 여러 반에 한꺼번에 보내는 곳입니다',
    steps: [
      '먼저 수업 도구의 퀴즈에서 보낼 퀴즈를 만들어 두세요.',
      '보낼 퀴즈를 고르고, 받을 반(학교 전체도 가능)에 체크하세요.',
      '[보내기]를 누르면 각 반 담당 강사의 퀴즈 목록에 복사본이 생깁니다. 점수와 진행은 반마다 따로입니다.',
    ],
  },
  board: {
    title: '내가 만든 화이트보드를 여러 반에 "보드 틀"로 보내는 곳입니다',
    steps: [
      '먼저 수업 도구의 화이트보드에서 활동지처럼 내용을 채운 보드를 만들어 두세요.',
      '보낼 보드를 고르고 받을 반에 체크한 뒤 [보내기]를 누르세요.',
      '각 반 강사가 [조별 보드 만들기]에서 이 틀을 고르면 조마다 같은 내용의 보드가 만들어집니다. 조 수는 반마다 달라도 됩니다.',
    ],
  },
  materials: {
    title: '모든 반이 함께 쓰는 공용 수업 자료를 올리는 곳입니다',
    steps: [
      '[자료 추가]로 일반 자료나 주차별 자료를 만드세요.',
      '자료는 \'공개(발행)\' 상태로 바꿔야 각 반의 담당 선생님에게 보입니다. 준비 중인 자료는 비공개로 두세요.',
    ],
  },
  plan: {
    title: '주차별 수업 계획을 한 번에 정하는 곳입니다',
    steps: [
      '\'편집 대상\'이 \'공통 계획(전체)\'이면 모든 학교의 모든 반에 같은 계획이 적용됩니다. 새로 추가되는 학교에도 자동 반영됩니다.',
      '특정 반만 다르게 하고 싶으면 편집 대상에서 그 반을 골라 따로 수정하세요. 따로 수정한 반은 공통 계획이 바뀌어도 영향을 받지 않습니다.',
    ],
  },
  survey: {
    title: '사전·사후 설문을 만들고 응답을 모으는 곳입니다',
    steps: [
      '설문을 만들면 프로젝트 전체가 같은 PIN으로 참여할 수 있습니다.',
      '수업 시작 전에는 사전 설문을, 끝난 뒤에는 사후 설문을 안내하세요. 두 결과의 비교는 [결과 요약]에서 볼 수 있습니다.',
    ],
  },
  summary: {
    title: '프로젝트 전체의 학생·출석·제출 현황을 한눈에 보는 곳입니다',
    steps: [
      '수업이 진행되어 출석과 제출 기록이 쌓이면 학교별, 과목별로 합산된 숫자가 나타납니다.',
      '처음에는 숫자가 0으로 보이는 것이 정상입니다. 학교·반·선생님 등록을 먼저 마쳐 주세요.',
    ],
  },
};

const START_STEPS = [
  '[학교 추가]로 참여 학교를 등록합니다.',
  '[강사 참가코드]를 선생님들께 전달합니다. (가입 신청이 오면 승인해 주세요.)',
  '[강사 관리] 탭에서 반을 만들고 담당 선생님을 정합니다.',
  '[수업 자료], [주차별 계획] 탭에서 공용 자료와 계획을 등록합니다.',
  '수업이 시작되면 [설문]과 [결과 요약]으로 현황을 확인합니다.',
];

const GUIDE_DISMISSED_KEY = 'school-project-guide-dismissed';
const START_GUIDE_KEY = 'school-project-start-guide';

function readDismissedGuides(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(GUIDE_DISMISSED_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}


interface SchoolRow {
  id: string;
  name: string;
  school_name: string | null;
  region: string | null;
  status: string;
  entry_code: string | null;
  created_at: string;
  start_date: string | null;
  end_date: string | null;
  rootClassId: string | null;
  classCount: number;
  teacherCount: number;
  unassignedCount: number;
  studentCount: number;
  photoTotal: number;
  photoPending: number;
  consentOk: number;
  classes: { id: string; name: string; entry_code: string; assigned_teacher_id: string | null; teacherName: string | null; studentCount: number; course_id: string | null }[];
}

// 같은 수업을 여러 선생님이 각자 반으로 진행할 때 묶는 이름표(사업 단위 → 학교가 달라도 합산 가능)
interface CourseRow {
  id: string;
  name: string;
}

const NEW_COURSE = '__new__';

const STATUS_META: Record<string, { label: string; className: string }> = {
  active: { label: '진행 중', className: 'bg-green-100 text-green-600' },
  closed: { label: '수업 종료', className: 'bg-orange-100 text-orange-600' },
  archived: { label: '보관됨', className: 'bg-gray-100 text-gray-500' },
};

const generateEntryCode = () => Math.random().toString(36).substring(2, 8).toUpperCase();

const SchoolProjectSchoolsPage = () => {
  const { projectId } = useParams<{ projectId: string }>();
  const { user, profile } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [program, setProgram] = useState<{ id: string; name: string; school_name: string | null; share_token: string | null; entry_code: string | null; start_date: string | null; end_date: string | null } | null>(null);
  const [copiedProjectShare, setCopiedProjectShare] = useState<'code' | 'url' | null>(null);
  const [schools, setSchools] = useState<SchoolRow[]>([]);

  const [search, setSearch] = useState('');
  const [regionFilter, setRegionFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [addOpen, setAddOpen] = useState(false);
  const [newSchoolName, setNewSchoolName] = useState('');
  const [newRegion, setNewRegion] = useState('');
  const [newStartDate, setNewStartDate] = useState('');
  const [newEndDate, setNewEndDate] = useState('');
  // 기간 없이 계속 쓰는 학교(강사 연수·시범 수업 등): 켜면 수업 기간을 비워 둔다
  const [newNoPeriod, setNewNoPeriod] = useState(false);
  const [saving, setSaving] = useState(false);
  const [addError, setAddError] = useState('');

  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SchoolRow | null>(null);
  const [editTarget, setEditTarget] = useState<SchoolRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [moveTarget, setMoveTarget] = useState<SchoolRow | null>(null);
  const [moveOptions, setMoveOptions] = useState<{ id: string; name: string }[] | null>(null);
  const [moveToId, setMoveToId] = useState('');
  const [moving, setMoving] = useState(false);
  const [archivingId, setArchivingId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<PageTabKey>('schools');
  const [dismissedGuides, setDismissedGuides] = useState<string[]>(readDismissedGuides);
  const [startGuidePref, setStartGuidePref] = useState<string | null>(() => {
    try { return localStorage.getItem(START_GUIDE_KEY); } catch { return null; }
  });
  const [projectRootClassId, setProjectRootClassId] = useState<string | null>(null);
  const [weeklyPlan, setWeeklyPlan] = useState<WeeklyPlanItem[]>([]);
  const [planTarget, setPlanTarget] = useState<string>('common'); // 'common' 또는 반 id
  const [commonPlan, setCommonPlan] = useState<WeeklyPlanItem[]>([]);
  const [classPlans, setClassPlans] = useState<Record<string, WeeklyPlanItem[]>>({});
  const [planLoading, setPlanLoading] = useState(false);
  const [planSaving, setPlanSaving] = useState(false);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>('all');
  const [customFlags, setCustomFlags] = useState<Record<string, boolean>>({});
  const [classUnits, setClassUnits] = useState<Record<string, string>>({});
  const [planView, setPlanView] = useState<'status' | 'edit'>('status');
  const [planToast, setPlanToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [planMaterials, setPlanMaterials] = useState<ImportableMaterial[]>([]);
  const [planMaterialsLoading, setPlanMaterialsLoading] = useState(false);
  const [planMaterialDropdownIdx, setPlanMaterialDropdownIdx] = useState<number | null>(null);
  const [planMaterialSearch, setPlanMaterialSearch] = useState('');

  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [addClassOpen, setAddClassOpen] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newClassSchoolId, setNewClassSchoolId] = useState('');
  const [savingClass, setSavingClass] = useState(false);
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [newClassCourseId, setNewClassCourseId] = useState('');
  const [newClassCourseName, setNewClassCourseName] = useState('');
  const [courseDraft, setCourseDraft] = useState('');
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [editingClassName, setEditingClassName] = useState('');
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [editingCourseName, setEditingCourseName] = useState('');
  const [courseError, setCourseError] = useState('');
  const [assigningClassId, setAssigningClassId] = useState<string | null>(null);
  const [teacherSearchQuery, setTeacherSearchQuery] = useState('');
  const [projectTeachers, setProjectTeachers] = useState<{ id: string; full_name: string; avatar_url: string | null; school_code?: string | null }[]>([]);
  const [searchedTeachers, setSearchedTeachers] = useState<{ id: string; full_name: string; avatar_url: string | null; school_code: string | null }[]>([]);

  // 가입 신청 대기 목록
  const [joinRequests, setJoinRequests] = useState<{ id: string; class_id: string; class_name: string; teacher_id: string; teacher_name: string; teacher_email: string; requested_at: string }[]>([]);
  const [joinRequestsLoading, setJoinRequestsLoading] = useState(false);
  const [decidingRequestId, setDecidingRequestId] = useState<string | null>(null);

  useEffect(() => {
    // 처음 들어오거나 다른 프로젝트로 바뀔 때만 전체 로딩 화면을 보여준다 (저장 뒤 재조회는 화면 유지)
    if (projectId) { setLoading(true); fetchData(); }
  }, [projectId]);

  const fetchPlan = async () => {
    if (!projectId) return;
    setPlanLoading(true);
    try {
      const { data } = await supabase
        .from('classes')
        .select('id, weekly_plan')
        .eq('school_project_id', projectId)
        .is('parent_class_id', null)
        .maybeSingle();
      setProjectRootClassId(data?.id || null);
      const common = (data?.weekly_plan || []) as WeeklyPlanItem[];
      setCommonPlan(common);
      setWeeklyPlan(common);
      setPlanTarget('common');
      const classIds = schools.flatMap(sc => [...(sc.rootClassId ? [sc.rootClassId] : []), ...sc.classes.map(c => c.id)]);
      if (classIds.length > 0) {
        const { data: rows } = await supabase.from('classes').select('id, weekly_plan, weekly_plan_custom, unit_label').in('id', classIds);
        const map: Record<string, WeeklyPlanItem[]> = {};
        const flags: Record<string, boolean> = {};
        const units: Record<string, string> = {};
        (rows || []).forEach((r: any) => { map[r.id] = r.weekly_plan || []; flags[r.id] = !!r.weekly_plan_custom; units[r.id] = r.unit_label || ''; });
        setClassUnits(units);
        setClassPlans(map);
        setCustomFlags(flags);
      } else {
        setClassPlans({});
        setCustomFlags({});
        setClassUnits({});
      }
    } finally {
      setPlanLoading(false);
    }
  };

  useEffect(() => {
    if (projectId && activeTab === 'plan') {
      fetchPlan();
      fetchPlanMaterials();
    }
  }, [projectId, activeTab]);

  const fetchPlanMaterials = async () => {
    if (!user) return;
    setPlanMaterialsLoading(true);
    try {
      setPlanMaterials(await loadImportableMaterials());
    } finally {
      setPlanMaterialsLoading(false);
    }
  };

  useEffect(() => {
    if (!planToast) return;
    const timer = setTimeout(() => setPlanToast(null), 4500);
    return () => clearTimeout(timer);
  }, [planToast]);

  const samePlan = (a: WeeklyPlanItem[], b: WeeklyPlanItem[]) => JSON.stringify(a) === JSON.stringify(b);
  // 개별 관리 중인 반 = 고정 표시가 있거나, 공통 계획과 다르게 직접 입력된 반 (빈 계획은 공통을 따르는 것으로 본다)
  const isCustomOf = (classId: string, plans: Record<string, WeeklyPlanItem[]>, flags: Record<string, boolean>, common: WeeklyPlanItem[]) => {
    if (flags[classId]) return true;
    const plan = plans[classId] || [];
    return plan.length > 0 && !samePlan(plan, common);
  };
  const isCustomPlan = (classId: string) => isCustomOf(classId, classPlans, customFlags, commonPlan);
  // 학교 단위 편집 대상은 'school:<학교id>' 형태
  const schoolOfTarget = (target: string) => target.startsWith('school:') ? schools.find(sc => sc.id === target.slice(7)) : undefined;
  const planForTarget = (target: string): WeeklyPlanItem[] => {
    if (target === 'common') return commonPlan;
    const sc = schoolOfTarget(target);
    const key = sc ? sc.rootClassId : target;
    if (key && customFlags[key]) return classPlans[key] || [];
    return (key && classPlans[key]?.length) ? classPlans[key] : commonPlan;
  };
  const isCustomSchool = (sc: SchoolRow) => !!(sc.rootClassId && customFlags[sc.rootClassId]);
  const currentPlanBaseline = planForTarget(planTarget);

  const handleChangePlanTarget = async (next: string) => {
    if (next === planTarget) return;
    if (!samePlan(weeklyPlan, currentPlanBaseline) && !await appConfirm('저장하지 않은 변경 내용이 있습니다. 버리고 이동할까요?')) return;
    setPlanTarget(next);
    setPlanMaterialDropdownIdx(null);
    setWeeklyPlan(planForTarget(next));
  };

  // 학교 단위로 계획 저장 (그 학교 전체 반 + 학교 대표 반, 학교 단위 고정)
  const persistSchoolPlan = async (sc: SchoolRow, plan: WeeklyPlanItem[]) => {
    const ids = [...(sc.rootClassId ? [sc.rootClassId] : []), ...sc.classes.map(c => c.id)];
    const { error } = await supabase.from('classes').update({ weekly_plan: plan, weekly_plan_custom: true }).in('id', ids);
    if (error) throw error;
    setClassPlans(prev => { const next = { ...prev }; ids.forEach(id => { next[id] = plan; }); return next; });
    setCustomFlags(prev => { const next = { ...prev }; ids.forEach(id => { next[id] = true; }); return next; });
  };

  // 공통 계획 저장 (개별로 고정된 반·학교는 건너뜀)
  const persistCommonPlan = async (plan: WeeklyPlanItem[]) => {
    const rootIds = [projectRootClassId, ...schools.filter(s => !isCustomSchool(s)).map(s => s.rootClassId).filter(Boolean)] as string[];
    const allClassIds = schools.flatMap(sc => sc.classes.map(c => c.id));
    const fixedSchoolClassIds = new Set(schools.filter(isCustomSchool).flatMap(sc => sc.classes.map(c => c.id)));
    const skipped = allClassIds.filter(id => isCustomPlan(id) || fixedSchoolClassIds.has(id));
    const followIds = allClassIds.filter(id => !skipped.includes(id));
    const { error } = await supabase.from('classes').update({ weekly_plan: plan }).in('id', [...rootIds, ...followIds]);
    if (error) throw error;
    setCommonPlan(plan);
    setClassPlans(prev => {
      const next = { ...prev };
      followIds.forEach(id => { next[id] = plan; });
      return next;
    });
    return { followIds, skipped };
  };

  const handleSavePlan = async () => {
    if (!projectRootClassId) return;
    const finalPlan = finalizePlan(weeklyPlan);
    setPlanSaving(true);
    try {
      const targetSchool = schoolOfTarget(planTarget);
      if (targetSchool) {
        await persistSchoolPlan(targetSchool, finalPlan);
        setPlanToast({ msg: `'${targetSchool.name}' 전체 ${targetSchool.classes.length}개 반에 적용되었고, 이 학교는 개별로 고정되었습니다`, type: 'success' });
        setPlanView('status');
        return;
      }
      if (planTarget !== 'common') {
        const { error } = await supabase.from('classes').update({ weekly_plan: finalPlan, weekly_plan_custom: true }).eq('id', planTarget);
        if (error) throw error;
        setClassPlans(prev => ({ ...prev, [planTarget]: finalPlan }));
        setCustomFlags(prev => ({ ...prev, [planTarget]: true }));
        const clsName = schools.flatMap(sc => sc.classes).find(c => c.id === planTarget)?.name || '이 반';
        setPlanToast({
          msg: samePlan(finalPlan, commonPlan)
            ? `'${clsName}'이(가) 개별 반으로 고정되었습니다 (내용은 공통과 같고, 이후 공통 계획이 바뀌어도 이 반은 그대로예요)`
            : `'${clsName}'의 주차별 계획이 저장되었습니다 (이 반만 적용)`,
          type: 'success',
        });
        setPlanView('status');
        return;
      }
      const { followIds, skipped } = await persistCommonPlan(finalPlan);
      setPlanToast({
        msg: skipped.length > 0
          ? `공통 계획이 저장되었습니다 · ${followIds.length}개 반에 적용, 개별 수정된 ${skipped.length}개 반은 건너뛰었습니다`
          : `공통 계획이 저장되었습니다 · ${followIds.length}개 반 모두에 적용되었습니다`,
        type: 'success',
      });
      setWeeklyPlan(finalPlan);
      setPlanView('status');
    } catch (err) {
      console.error('handleSavePlan error:', err);
      setPlanToast({ msg: '저장 중 오류가 발생했습니다. 다시 시도해 주세요.', type: 'error' });
    } finally {
      setPlanSaving(false);
    }
  };

  // 학교 선택 바: 선택한 학교가 없어졌으면 '전체'로 본다
  const activeSchoolId = schools.some(sc => sc.id === selectedSchoolId) ? selectedSchoolId : 'all';
  const visibleSchools = useMemo(
    () => (activeSchoolId === 'all' ? schools : schools.filter(sc => sc.id === activeSchoolId)),
    [schools, activeSchoolId]
  );

  // 개별 수정된 반을 공통 계획으로 되돌리기
  const handleResetClassPlan = async (classId: string) => {
    const clsName = schools.flatMap(sc => sc.classes).find(c => c.id === classId)?.name || '이 반';
    if (!await appConfirm(`'${clsName}'의 개별 수정을 지우고 공통 계획으로 되돌릴까요?`)) return;
    const { error } = await supabase.from('classes').update({ weekly_plan: commonPlan, weekly_plan_custom: false }).eq('id', classId);
    if (error) {
      setPlanToast({ msg: '되돌리는 중 오류가 발생했습니다.', type: 'error' });
      return;
    }
    setClassPlans(prev => ({ ...prev, [classId]: commonPlan }));
    setCustomFlags(prev => ({ ...prev, [classId]: false }));
    if (planTarget === classId) setWeeklyPlan(commonPlan);
    setPlanToast({ msg: `'${clsName}'을(를) 공통 계획으로 되돌렸습니다`, type: 'success' });
  };

  // 학교 단위로 개별 고정된 학교를 공통 계획으로 되돌리기
  const handleResetSchoolPlan = async (sc: SchoolRow) => {
    if (!await appConfirm(`'${sc.name}' 전체 반을 공통 계획으로 되돌릴까요? 이 학교 반들의 개별 내용이 모두 공통 계획으로 바뀝니다.`)) return;
    const ids = [...(sc.rootClassId ? [sc.rootClassId] : []), ...sc.classes.map(c => c.id)];
    const { error } = await supabase.from('classes').update({ weekly_plan: commonPlan, weekly_plan_custom: false }).in('id', ids);
    if (error) {
      setPlanToast({ msg: '되돌리는 중 오류가 발생했습니다.', type: 'error' });
      return;
    }
    setClassPlans(prev => { const next = { ...prev }; ids.forEach(id => { next[id] = commonPlan; }); return next; });
    setCustomFlags(prev => { const next = { ...prev }; ids.forEach(id => { next[id] = false; }); return next; });
    if (planTarget === `school:${sc.id}`) setWeeklyPlan(commonPlan);
    setPlanToast({ msg: `'${sc.name}'을(를) 공통 계획으로 되돌렸습니다`, type: 'success' });
  };

  // 적용 현황 계산: 주차별로 공통/개별 구분
  const planStatus = useMemo(() => {
    const allClasses = visibleSchools.flatMap(sc => sc.classes.map(c => ({ ...c, schoolName: sc.name })));
    // 학교를 하나 골랐고 그 학교가 학교 단위로 고정돼 있으면, 그 학교의 계획이 기준이 된다
    const scopeSchool = activeSchoolId !== 'all' ? schools.find(sc => sc.id === activeSchoolId) : undefined;
    const schoolFixed = !!(scopeSchool && isCustomSchool(scopeSchool));
    const basePlan = schoolFixed ? (classPlans[scopeSchool!.rootClassId!] || []) : commonPlan;
    const customClasses = schoolFixed
      ? allClasses.filter(c => (classPlans[c.id] || []).length > 0 && !samePlan(classPlans[c.id] || [], basePlan))
      : allClasses.filter(c => isCustomOf(c.id, classPlans, customFlags, commonPlan));
    const unitIds = allClasses.map(c => c.id);
    const unit = toUnitLabel(unitIds.length > 0 && unitIds.every(id => classUnits[id] === '차시') ? '차시' : '주차');
    const weekSet = new Set<number>(basePlan.map(p => p.week));
    customClasses.forEach(c => (classPlans[c.id] || []).forEach(p => weekSet.add(p.week)));
    const weeks = Array.from(weekSet).sort((a, b) => a - b).map(week => {
      const base = basePlan.find(p => p.week === week);
      const diffs = customClasses.flatMap(c => {
        const item = (classPlans[c.id] || []).find(p => p.week === week);
        if (JSON.stringify(item ?? null) === JSON.stringify(base ?? null)) return [];
        return [{ classId: c.id, className: c.name, schoolName: c.schoolName, topic: item ? (item.topic || '(주제 없음)') : `(이 ${unit} 없음)` }];
      });
      return { week, base, diffs };
    });
    return { totalClasses: allClasses.length, customClasses, weeks, basePlan, schoolFixed, scopeSchool, unit };
  }, [classUnits, visibleSchools, activeSchoolId, schools, classPlans, commonPlan, customFlags]);

  // 주차 삭제 / 계획 전체 삭제 (선택한 범위: 전체=공통 계획, 학교=그 학교 전체 반)
  const handleDeletePlanWeeks = async (week: number | 'all') => {
    const sc = planStatus.scopeSchool;
    const scopeLabel = sc ? `'${sc.name}' 전체 반` : '공통 계획';
    const un = planStatus.unit;
    const msg = week === 'all'
      ? (sc ? `${scopeLabel}의 주차별 계획을 모두 삭제할까요?` : `공통 계획의 ${un}를 모두 삭제할까요? 개별로 고정된 반·학교는 그대로 남습니다.`)
      : (sc ? `${scopeLabel}에서 ${week}${un}를 삭제할까요?` : `공통 계획에서 ${week}${un}를 삭제할까요? 개별로 고정된 반·학교는 그대로 남습니다.`);
    if (!await appConfirm(msg)) return;
    const base = planStatus.basePlan;
    const nextPlan = week === 'all' ? [] : base.filter(p => p.week !== week).map((p, i) => ({ ...p, week: i + 1 }));
    setPlanSaving(true);
    try {
      if (sc) await persistSchoolPlan(sc, nextPlan);
      else await persistCommonPlan(nextPlan);
      if ((sc && planTarget === `school:${sc.id}`) || (!sc && planTarget === 'common')) setWeeklyPlan(nextPlan);
      setPlanToast({
        msg: week === 'all' ? `${scopeLabel}의 주차별 계획을 모두 삭제했습니다` : `${scopeLabel}에서 ${week}${un}를 삭제했습니다 (뒤 ${un} 번호는 앞으로 당겨졌어요)`,
        type: 'success',
      });
    } catch (err) {
      console.error('handleDeletePlanWeeks error:', err);
      setPlanToast({ msg: '삭제 중 오류가 발생했습니다. 다시 시도해 주세요.', type: 'error' });
    } finally {
      setPlanSaving(false);
    }
  };

  const loadImportableMaterials = async (): Promise<ImportableMaterial[]> => {
    if (!user) return [];
    const classMap: Record<string, string> = {};
    schools.forEach(s => s.classes.forEach(c => { classMap[c.id] = `${s.name} · ${c.name}`; }));

    const { data: myClasses } = await supabase
      .from('classes')
      .select('id, name')
      .eq('teacher_id', user.id);
    (myClasses || []).forEach(c => {
      if (!classMap[c.id]) classMap[c.id] = c.name;
    });

    const { data } = await supabase
      .from('class_materials')
      .select('id, title, content, week_number, class_id, activity_urls')
      .eq('teacher_id', user.id)
      .order('created_at', { ascending: false });
    return (data || []).map(m => ({
      id: m.id,
      title: m.title,
      content: m.content,
      week_number: m.week_number,
      class_id: m.class_id,
      className: m.class_id ? (classMap[m.class_id] || '') : '자료실 (수업 미배정)',
      activity_urls: m.activity_urls || [],
    }));
  };

  const planSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const handlePlanDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    setWeeklyPlan(prev => normalizePlan(arrayMove(prev, Number(active.id), Number(over.id))));
  };
  const setPlanKind = (idx: number, kind: 'week' | 'notice') => {
    setWeeklyPlan(prev => {
      const cur = prev[idx];
      if (!cur || (kind === 'notice') === (cur.kind === 'notice')) return prev;
      const next = [...prev];
      next[idx] = kind === 'notice'
        ? { ...cur, kind: 'notice', group: undefined, requires_result: false, requires_activity: false }
        : { ...cur, kind: undefined, requires_result: true, requires_activity: true };
      return normalizePlan(next);
    });
  };

  const handlePickPlanMaterial = async (idx: number, m: ImportableMaterial) => {
    const plan = [...weeklyPlan];
    plan[idx] = { ...plan[idx], topic: m.title, material_id: m.id, url: m.activity_urls?.[0]?.url || plan[idx].url };
    setWeeklyPlan(plan);
    setPlanMaterialDropdownIdx(null);
    // 주차별 계획에 연결된 자료는 학교 프로젝트의 다른 강사/학생도 봐야 하므로 공개 상태로 전환
    await supabase.from('class_materials').update({ is_published: true, updated_at: new Date().toISOString() }).eq('id', m.id);
  };

  const handleUnlinkPlanMaterial = (idx: number) => {
    const plan = [...weeklyPlan];
    plan[idx] = { ...plan[idx], material_id: '' };
    setWeeklyPlan(plan);
  };

  useEffect(() => {
    if (!menuOpenId) return;
    const close = () => setMenuOpenId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuOpenId]);

  useEffect(() => {
    if (planMaterialDropdownIdx === null) return;
    const close = () => setPlanMaterialDropdownIdx(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [planMaterialDropdownIdx]);

  const fetchData = async () => {
    if (!projectId) return;
    try {
      const { data: proj } = await supabase
        .from('school_projects')
        .select('id, name, school_name, share_token, entry_code, start_date, end_date')
        .eq('id', projectId)
        .single();
      setProgram(proj || null);

      const { data: courseRows } = await supabase
        .from('school_project_courses')
        .select('id, name')
        .eq('project_id', projectId)
        .order('sort_order')
        .order('created_at');
      setCourses(courseRows || []);

      const { data: subProjects } = await supabase
        .from('school_projects')
        .select('id, name, school_name, region, status, entry_code, created_at, start_date, end_date')
        .eq('parent_project_id', projectId)
        .order('created_at', { ascending: false });

      if (!subProjects || subProjects.length === 0) {
        setSchools([]);
        return;
      }

      const schoolIds = subProjects.map(s => s.id);

      const { data: allClasses } = await supabase
        .from('classes')
        .select('id, name, entry_code, school_project_id, parent_class_id, assigned_teacher_id, course_id')
        .in('school_project_id', schoolIds);

      const teachingClasses = (allClasses || []).filter(c => c.parent_class_id !== null);
      const rootClassBySchool: Record<string, string> = {};
      (allClasses || []).filter(c => c.parent_class_id === null).forEach(c => {
        rootClassBySchool[c.school_project_id] = c.id;
      });
      const teacherIds = [...new Set(teachingClasses.map(c => c.assigned_teacher_id).filter(Boolean))] as string[];

      const teacherMap: Record<string, string> = {};
      if (teacherIds.length > 0) {
        const { data: profiles } = await supabase.from('teacher_cards').select('id, full_name').in('id', teacherIds);
        (profiles || []).forEach((p: any) => { teacherMap[p.id] = p.full_name; });
      }

      const classIds = teachingClasses.map(c => c.id);
      const studentCountByClass: Record<string, number> = {};
      if (classIds.length > 0) {
        const { data: allStudents } = await supabase.from('students').select('class_id').in('class_id', classIds);
        (allStudents || []).forEach((s: any) => {
          studentCountByClass[s.class_id] = (studentCountByClass[s.class_id] || 0) + 1;
        });
      }

      // 학교별 사진 장수·동의 인원(숫자만; 서명 이미지·이름은 반 주인만 볼 수 있다)
      const statBySchool: Record<string, { photo: number; pending: number; ok: number }> = {};
      const { data: stats } = await supabase.rpc('get_project_gallery_consent_stats', { p_project_id: projectId });
      (stats || []).forEach((r: any) => {
        const a = statBySchool[r.school_project_id] ||= { photo: 0, pending: 0, ok: 0 };
        a.photo += r.photo_total; a.pending += r.photo_pending; a.ok += r.consent_ok;
      });

      const rows: SchoolRow[] = subProjects.map(s => {
        const myClasses = teachingClasses.filter(c => c.school_project_id === s.id);
        const assigned = myClasses.filter(c => c.assigned_teacher_id);
        return {
          id: s.id,
          name: s.name,
          school_name: s.school_name,
          region: s.region,
          status: s.status,
          entry_code: s.entry_code,
          created_at: s.created_at,
          // 학교에 저장된 날짜 그대로 둔다. 비어 있으면 '기간 정하지 않은 학교'다
          // (예전엔 프로젝트 날짜로 채웠는데, 그러면 수정 창에서 저장할 때 그 날짜가 학교에 들어가 버렸다)
          start_date: s.start_date ?? null,
          end_date: s.end_date ?? null,
          rootClassId: rootClassBySchool[s.id] || null,
          classCount: myClasses.length,
          teacherCount: new Set(assigned.map(c => c.assigned_teacher_id)).size,
          unassignedCount: myClasses.length - assigned.length,
          studentCount: myClasses.reduce((sum, c) => sum + (studentCountByClass[c.id] || 0), 0),
          photoTotal: statBySchool[s.id]?.photo ?? 0,
          photoPending: statBySchool[s.id]?.pending ?? 0,
          consentOk: statBySchool[s.id]?.ok ?? 0,
          classes: myClasses.map(c => ({
            id: c.id,
            name: c.name,
            entry_code: c.entry_code,
            assigned_teacher_id: c.assigned_teacher_id,
            teacherName: c.assigned_teacher_id ? (teacherMap[c.assigned_teacher_id] || null) : null,
            studentCount: studentCountByClass[c.id] || 0,
            course_id: c.course_id ?? null,
          })),
        };
      });

      setSchools(rows);

      // 프로젝트 자체에 기간이 없으면 학교들의 가장 빠른 시작일~가장 늦은 종료일로 자동 계산
      const starts = rows.map(r => r.start_date).filter(Boolean) as string[];
      const ends = rows.map(r => r.end_date).filter(Boolean) as string[];
      setProgram(prev => prev ? {
        ...prev,
        start_date: prev.start_date ?? (starts.length ? starts.reduce((a, b) => (a < b ? a : b)) : null),
        end_date: prev.end_date ?? (ends.length ? ends.reduce((a, b) => (a > b ? a : b)) : null),
      } : prev);
    } finally {
      setLoading(false);
    }
  };

  // 강사별 현황 표용: 이미 불러온 반 목록에서 강사 이름표와 "배정이 바뀌었는지" 신호를 만든다
  const teacherNames = useMemo(() => {
    const map: Record<string, string> = {};
    schools.forEach(s => s.classes.forEach(c => {
      if (c.assigned_teacher_id && c.teacherName) map[c.assigned_teacher_id] = c.teacherName;
    }));
    return map;
  }, [schools]);
  const teacherSchools = useMemo(() => {
    const map: Record<string, string[]> = {};
    schools.forEach(s => s.classes.forEach(c => {
      if (!c.assigned_teacher_id) return;
      const arr = map[c.assigned_teacher_id] || (map[c.assigned_teacher_id] = []);
      if (!arr.includes(s.id)) arr.push(s.id);
    }));
    return map;
  }, [schools]);
  const teacherAssignKey = useMemo(
    () => schools.flatMap(s => s.classes.map(c => `${c.id}:${c.assigned_teacher_id ?? ''}`)).join('|'),
    [schools],
  );

  const regions = useMemo(
    () => [...new Set(schools.map(s => s.region).filter(Boolean))] as string[],
    [schools]
  );

  const filteredSchools = useMemo(() => {
    return schools.filter(s => {
      if (search.trim() && !`${s.name} ${s.school_name || ''}`.toLowerCase().includes(search.trim().toLowerCase())) return false;
      if (regionFilter !== 'all' && s.region !== regionFilter) return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      return true;
    });
  }, [schools, search, regionFilter, statusFilter]);

  const totals = useMemo(() => ({
    schoolCount: schools.length,
    teacherCount: schools.reduce((sum, s) => sum + s.teacherCount, 0),
    studentCount: schools.reduce((sum, s) => sum + s.studentCount, 0),
    photoTotal: schools.reduce((sum, s) => sum + s.photoTotal, 0),
    needsAttention: schools.filter(s => s.unassignedCount > 0).length,
  }), [schools]);

  const handleAddSchool = async () => {
    if (!newSchoolName.trim() || !user || !projectId || !program) return;
    if (!newNoPeriod && (!newStartDate || !newEndDate)) {
      setAddError('수업 시작일과 종료일을 입력하거나, "기간 정하지 않기"를 켜 주세요.');
      return;
    }
    if (!newNoPeriod && newEndDate < newStartDate) {
      setAddError('종료일은 시작일 이후여야 합니다.');
      return;
    }
    setSaving(true);
    setAddError('');
    try {
      const { data: newProject, error: projError } = await supabase
        .from('school_projects')
        .insert({
          name: newSchoolName.trim(),
          school_name: newSchoolName.trim(),
          admin_id: user.id,
          parent_project_id: projectId,
          region: newRegion.trim() || null,
          start_date: newNoPeriod ? null : newStartDate,
          end_date: newNoPeriod ? null : newEndDate,
          entry_code: generateEntryCode(),
          status: 'active',
        })
        .select('id')
        .single();

      if (projError || !newProject) {
        setAddError('학교 추가에 실패했습니다. 다시 시도해주세요.');
        return;
      }

      const { data: programRoot } = await supabase
        .from('classes')
        .select('weekly_plan')
        .eq('school_project_id', projectId)
        .is('parent_class_id', null)
        .maybeSingle();

      await supabase.from('classes').insert({
        name: `${newSchoolName.trim()} (전체)`,
        subject: program.name,
        teacher_id: user.id,
        entry_code: generateEntryCode(),
        school_project_id: newProject.id,
        weekly_plan: programRoot?.weekly_plan || [],
      });

      setNewSchoolName('');
      setNewRegion('');
      setNewStartDate('');
      setNewEndDate('');
      setNewNoPeriod(false);
      setAddOpen(false);
      fetchData();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchive = async (school: SchoolRow) => {
    const nextStatus = school.status === 'archived' ? 'active' : 'archived';
    setArchivingId(school.id);
    setMenuOpenId(null);
    try {
      await supabase.from('school_projects').update({ status: nextStatus }).eq('id', school.id);
      setSchools(prev => prev.map(s => s.id === school.id ? { ...s, status: nextStatus } : s));
    } finally {
      setArchivingId(null);
    }
  };

  const openMoveModal = async (school: SchoolRow) => {
    setMoveTarget(school);
    setMoveToId('');
    setMoveOptions(null);
    if (!user) return;
    const { data } = await supabase
      .from('school_projects')
      .select('id, name')
      .eq('admin_id', user.id)
      .is('parent_project_id', null)
      .neq('id', projectId || '')
      .neq('status', 'archived')
      .order('created_at', { ascending: false });
    setMoveOptions(data || []);
  };

  const handleMoveSchool = async () => {
    if (!moveTarget || !moveToId) return;
    setMoving(true);
    try {
      const { error } = await supabase.rpc('move_school_to_project', { p_school_id: moveTarget.id, p_target_project_id: moveToId });
      if (error) { appToast('옮기지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
      const dest = moveOptions?.find(o => o.id === moveToId)?.name || '선택한 프로젝트';
      setSchools(prev => prev.filter(s => s.id !== moveTarget.id));
      setMoveTarget(null);
      appToast(`'${dest}'(으)로 옮겼어요.`);
      fetchData();
    } finally {
      setMoving(false);
    }
  };

  const handleDeleteSchool = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await supabase.from('classes').delete().eq('school_project_id', deleteTarget.id);
      await supabase.from('school_projects').delete().eq('id', deleteTarget.id);
      setSchools(prev => prev.filter(s => s.id !== deleteTarget.id));
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1500);
  };

  useEffect(() => {
    if (!profile?.school_code) return;
    (async () => {
      const { data } = await supabase
        .from('teacher_cards')
        .select('id, full_name, avatar_url')
        .eq('school_code', profile.school_code)
        .eq('role', 'teacher');
      setProjectTeachers(data || []);
    })();
  }, [profile?.school_code]);

  // 이름을 입력하면 소속과 무관하게 가입된 모든 강사에서 검색
  useEffect(() => {
    const q = teacherSearchQuery.trim();
    if (!assigningClassId || !q) { setSearchedTeachers([]); return; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const escaped = q.replace(/[%_\\]/g, m => '\\' + m);
      const { data } = await supabase
        .from('teacher_cards')
        .select('id, full_name, avatar_url, school_code')
        .eq('role', 'teacher')
        .ilike('full_name', `%${escaped}%`)
        .limit(20);
      if (!cancelled) setSearchedTeachers(data || []);
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [teacherSearchQuery, assigningClassId]);

  const filteredTeachers = teacherSearchQuery.trim() ? searchedTeachers : projectTeachers;

  const handleAddClass = async () => {
    const targetSchool = schools.find(s => s.id === newClassSchoolId);
    if (!newClassName.trim() || !user || !targetSchool?.rootClassId || !program) return;
    if (newClassCourseId === NEW_COURSE && !newClassCourseName.trim()) return;
    setSavingClass(true);
    setCourseError('');
    try {
      let courseId: string | null = newClassCourseId || null;
      if (newClassCourseId === NEW_COURSE) {
        courseId = await createCourse(newClassCourseName);
        if (!courseId) return;
      }
      const { error } = await supabase.from('classes').insert({
        name: newClassName.trim(),
        subject: program.name,
        teacher_id: user.id,
        entry_code: generateEntryCode(),
        school_project_id: newClassSchoolId,
        parent_class_id: targetSchool.rootClassId,
        course_id: courseId,
      });
      if (error) { setCourseError('반을 추가하지 못했습니다. 다시 시도해주세요.'); return; }
      setNewClassName('');
      setNewClassCourseId('');
      setNewClassCourseName('');
      setAddClassOpen(false);
      fetchData();
    } finally {
      setSavingClass(false);
    }
  };

  // 과목 이름표 만들기 (성공하면 새 과목 id, 실패하면 null)
  const createCourse = async (rawName: string): Promise<string | null> => {
    const name = rawName.trim();
    if (!name || !projectId) return null;
    const { data, error } = await supabase
      .from('school_project_courses')
      .insert({ project_id: projectId, name, sort_order: courses.length })
      .select('id')
      .single();
    if (error || !data) { setCourseError('과목을 만들지 못했습니다. 다시 시도해주세요.'); return null; }
    return data.id as string;
  };

  const handleAddCourse = async () => {
    setCourseError('');
    const id = await createCourse(courseDraft);
    if (id) { setCourseDraft(''); fetchData(); }
  };

  const handleRenameCourse = async () => {
    const name = editingCourseName.trim();
    if (!editingCourseId || !name) return;
    setCourseError('');
    const { error } = await supabase.from('school_project_courses').update({ name }).eq('id', editingCourseId);
    if (error) { setCourseError('과목 이름을 바꾸지 못했습니다. 다시 시도해주세요.'); return; }
    setEditingCourseId(null);
    fetchData();
  };

  const handleRenameClass = async () => {
    const name = editingClassName.trim();
    if (!editingClassId || !name) return;
    setCourseError('');
    const { error } = await supabase.from('classes').update({ name }).eq('id', editingClassId);
    if (error) { setCourseError('반 이름을 바꾸지 못했습니다. 다시 시도해주세요.'); return; }
    setEditingClassId(null);
    fetchData();
  };

  const handleDeleteCourse = async (course: CourseRow) => {
    if (!await appConfirm(`'${course.name}' 과목을 삭제하시겠습니까? 소속된 반은 삭제되지 않고 "과목 없음"으로 돌아갑니다.`)) return;
    setCourseError('');
    const { error } = await supabase.from('school_project_courses').delete().eq('id', course.id);
    if (error) { setCourseError('과목을 삭제하지 못했습니다. 다시 시도해주세요.'); return; }
    fetchData();
  };

  // 이미 만든 반을 다른 과목으로 옮기기 (값이 비면 "과목 없음")
  const handleChangeClassCourse = async (classId: string, courseId: string) => {
    setCourseError('');
    const { error } = await supabase.from('classes').update({ course_id: courseId || null }).eq('id', classId);
    if (error) { setCourseError('반의 과목을 바꾸지 못했습니다. 다시 시도해주세요.'); return; }
    fetchData();
  };

  const handleAssignTeacher = async (teacherId: string, classId: string, school: SchoolRow, newTeacherName?: string) => {
    // 한 반에는 강사가 한 명뿐이라, 이미 다른 강사가 있으면 교체된다는 점을 먼저 확인받는다.
    const target = school.classes.find(c => c.id === classId);
    if (target?.assigned_teacher_id && target.assigned_teacher_id !== teacherId) {
      const oldName = target.teacherName ? `${target.teacherName} 선생님` : '기존 강사';
      const newName = newTeacherName ? `${newTeacherName} 선생님` : '선택한 강사';
      if (!await appConfirm(`'${target.name}' 반에는 이미 ${oldName}이 배정되어 있습니다.\n${newName}으로 교체하면 ${oldName}은 이 반에서 빠집니다.\n\n같은 수업을 여러 선생님이 하려면 반을 따로 추가해 같은 과목으로 묶어 주세요.\n\n그래도 교체하시겠습니까?`)) return;
    }
    const { error } = await supabase.rpc('assign_teacher_to_subclass', {
      p_class_id: classId,
      p_teacher_id: teacherId,
      p_project_id: school.id,
    });
    if (!error) {
      setAssigningClassId(null);
      setTeacherSearchQuery('');
      fetchData();
    }
  };

  const handleRemoveTeacher = async (classId: string, teacherId: string) => {
    await supabase.rpc('remove_teacher_from_subclass', { p_class_id: classId, p_teacher_id: teacherId });
    fetchData();
  };

  const fetchJoinRequests = async () => {
    if (!projectId) return;
    setJoinRequestsLoading(true);
    try {
      const { data } = await supabase.rpc('get_project_join_requests', { p_project_id: projectId });
      setJoinRequests(data || []);
    } finally {
      setJoinRequestsLoading(false);
    }
  };

  useEffect(() => {
    if (projectId) fetchJoinRequests();
  }, [projectId]);

  const handleApproveJoinRequest = async (requestId: string) => {
    setDecidingRequestId(requestId);
    try {
      const { data } = await supabase.rpc('approve_teacher_join_request', { p_request_id: requestId });
      if (data?.error) {
        appToast(data.error === 'ALREADY_ASSIGNED' ? '이미 다른 선생님이 배정된 반입니다.' : '승인에 실패했습니다.');
      } else {
        appToast('승인했습니다. 선생님이 해당 반의 담당으로 배정되었고, 선생님 대시보드에 반이 나타납니다.');
      }
      fetchJoinRequests();
      fetchData();
    } finally {
      setDecidingRequestId(null);
    }
  };

  const handleRejectJoinRequest = async (requestId: string) => {
    setDecidingRequestId(requestId);
    try {
      await supabase.rpc('reject_teacher_join_request', { p_request_id: requestId });
      fetchJoinRequests();
    } finally {
      setDecidingRequestId(null);
    }
  };

  const handleDeleteClass = async (classId: string) => {
    if (!await appConfirm('이 반을 삭제하시겠습니까? 소속 학생과 출결 기록도 함께 삭제됩니다.')) return;
    await supabase.from('classes').delete().eq('id', classId);
    fetchData();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="animate-spin text-primary" size={28} />
      </div>
    );
  }

  const setGuideDismissed = (key: string, dismissed: boolean) => {
    setDismissedGuides(prev => {
      const next = dismissed ? Array.from(new Set([...prev, key])) : prev.filter(k => k !== key);
      try { localStorage.setItem(GUIDE_DISMISSED_KEY, JSON.stringify(next)); } catch { /* 저장 실패 시 무시 */ }
      return next;
    });
  };
  const startGuideOpen = startGuidePref ? startGuidePref === 'open' : schools.length === 0;
  const toggleStartGuide = () => {
    const next = startGuideOpen ? 'closed' : 'open';
    setStartGuidePref(next);
    try { localStorage.setItem(START_GUIDE_KEY, next); } catch { /* 저장 실패 시 무시 */ }
  };
  const currentGuide = TAB_GUIDES[activeTab];
  const guideDismissed = dismissedGuides.includes(activeTab);

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
      <button
        onClick={() => navigate('/classes')}
        className="flex items-center gap-1.5 text-xs font-bold text-on-surface-variant hover:text-primary transition-colors"
      >
        <ArrowLeft size={14} /> 대시보드로
      </button>

      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <p className="text-xs font-bold text-primary uppercase tracking-wide mb-1">사업 관리</p>
          <h1 className="text-2xl font-black">{program?.name || '학교 목록'}</h1>
          {program?.school_name && <p className="text-sm text-on-surface-variant mt-0.5">{program.school_name}</p>}
        </div>
        {activeTab === 'schools' && (
          <button
            onClick={() => setAddOpen(true)}
            className="flex items-center gap-1.5 text-sm font-bold text-white bg-primary hover:bg-primary-dim px-4 py-2.5 rounded-xl transition-all"
          >
            <Plus size={16} /> 학교 추가
          </button>
        )}
      </div>

      <div className="rounded-2xl border border-amber-200 bg-amber-50/60">
        <button
          onClick={toggleStartGuide}
          className="w-full flex items-center gap-2 px-4 py-3 text-left"
        >
          <Lightbulb size={16} className="text-amber-600 shrink-0" />
          <span className="flex-1 text-sm font-black text-amber-900">처음이신가요? 이렇게 시작하세요</span>
          {startGuideOpen ? <ChevronUp size={16} className="text-amber-700" /> : <ChevronDown size={16} className="text-amber-700" />}
        </button>
        {startGuideOpen && (
          <ol className="px-4 pb-4 space-y-2">
            {START_STEPS.map((text, i) => (
              <li key={i} className="flex items-start gap-2.5 text-xs text-on-surface-variant">
                <span className="w-5 h-5 rounded-full bg-amber-500 text-white text-[11px] font-black flex items-center justify-center shrink-0">{i + 1}</span>
                <span className="pt-0.5">{text}</span>
              </li>
            ))}
          </ol>
        )}
      </div>

      {(program?.share_token || program?.entry_code) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {program?.entry_code && (
            <div className="min-w-0 p-4 bg-secondary/5 rounded-2xl border border-secondary/10 space-y-2">
              <div className="flex items-center gap-2">
                <UserPlus size={14} className="text-secondary" />
                <p className="text-xs font-black text-on-surface uppercase tracking-widest">강사 참가코드</p>
              </div>
              <div className="flex gap-2 items-center">
                <div className="flex-1 min-w-0 px-3 py-2.5 bg-surface-container-lowest rounded-xl text-sm font-black font-mono text-secondary border-2 border-secondary/20 tracking-widest text-center">
                  {program.entry_code}
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(program.entry_code!);
                    setCopiedProjectShare('code');
                    setTimeout(() => setCopiedProjectShare(null), 2000);
                  }}
                  className="px-3 py-2.5 bg-secondary hover:bg-secondary-dim text-white rounded-xl text-xs font-black flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
                >
                  {copiedProjectShare === 'code' ? <><Check size={13} /> 복사됨</> : <><Copy size={13} /> 복사</>}
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-on-surface-variant">
                선생님이 이 코드로 맡고 싶은 반을 신청하면 아래에 <b>신청 대기 목록</b>이 뜹니다. <b>승인</b>하면 그 반의 담당 선생님으로 배정되어 선생님 대시보드에 반이 나타납니다.
              </p>
            </div>
          )}

          {program?.share_token && (
            <div className="min-w-0 p-4 bg-surface-container rounded-2xl border border-surface-container-high space-y-2">
              <div className="flex items-center gap-2">
                <LinkIcon size={14} className="text-on-surface-variant" />
                <p className="text-xs font-black text-on-surface-variant uppercase tracking-widest">학교 담당자 공유 URL</p>
              </div>
              <div className="flex gap-2 items-center">
                <div className="flex-1 min-w-0 px-3 py-2.5 bg-surface-container-lowest rounded-xl text-[11px] font-mono text-on-surface-variant border border-surface-container-high truncate">
                  {window.location.origin}/school-project/{program.share_token}
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(`${window.location.origin}/school-project/${program.share_token}`);
                    setCopiedProjectShare('url');
                    setTimeout(() => setCopiedProjectShare(null), 2000);
                  }}
                  className="px-3 py-2.5 bg-primary hover:bg-primary-dim text-white rounded-xl text-xs font-black flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
                >
                  {copiedProjectShare === 'url' ? <><Check size={13} /> 복사됨</> : <><Copy size={13} /> 복사</>}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {joinRequests.length > 0 && (
        <div className="p-4 bg-amber-50 rounded-2xl border border-amber-200 space-y-3">
          <div className="flex items-center gap-2">
            <UserPlus size={14} className="text-amber-600" />
            <p className="text-xs font-black text-amber-800 uppercase tracking-widest">
              담당 신청 대기 {joinRequestsLoading ? '' : `(${joinRequests.length})`}
            </p>
          </div>
          <p className="text-[11px] text-amber-800/80">선생님이 맡고 싶다고 신청한 반입니다. 승인하면 그 선생님이 해당 반의 담당이 됩니다.</p>
          <div className="space-y-2">
            {joinRequests.map(req => (
              <div key={req.id} className="flex items-center gap-3 p-3 bg-white rounded-xl border border-amber-100">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-black truncate">{req.teacher_name || req.teacher_email}</p>
                  <p className="text-xs text-on-surface-variant truncate">{req.class_name} 반 담당 신청</p>
                </div>
                <button
                  onClick={() => handleApproveJoinRequest(req.id)}
                  disabled={decidingRequestId === req.id}
                  className="px-3 py-2 bg-primary hover:bg-primary-dim text-white rounded-lg text-xs font-black disabled:opacity-40 transition-all active:scale-95 shrink-0"
                >
                  승인
                </button>
                <button
                  onClick={() => handleRejectJoinRequest(req.id)}
                  disabled={decidingRequestId === req.id}
                  className="px-3 py-2 bg-surface-container hover:bg-surface-container-high text-on-surface-variant rounded-lg text-xs font-black disabled:opacity-40 transition-all active:scale-95 shrink-0"
                >
                  거절
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 탭 */}
      <div className="flex gap-1 border-b border-surface-container-high overflow-x-auto">
        {PAGE_TABS.map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-2.5 text-sm font-bold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === tab.key
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {tab.key === 'plan' ? `${planStatus.unit}별 계획` : tab.label}
            {tab.key === 'teachers' && joinRequests.length > 0 && (
              <span className="ml-1.5 inline-flex min-w-[18px] h-[18px] px-1 items-center justify-center rounded-full bg-amber-500 text-white text-[10px] font-black">
                {joinRequests.length}
              </span>
            )}
          </button>
        ))}
        {guideDismissed && currentGuide && (
          <button
            onClick={() => setGuideDismissed(activeTab, false)}
            className="ml-auto flex items-center gap-1 px-2 py-2.5 text-xs font-bold text-on-surface-variant hover:text-primary transition-colors shrink-0"
          >
            <HelpCircle size={14} /> 이 탭 사용법
          </button>
        )}
      </div>

      {currentGuide && !guideDismissed && (
        <div className="relative flex items-start gap-3 p-4 pr-10 bg-primary/5 rounded-2xl border border-primary/10">
          <HelpCircle size={16} className="text-primary mt-0.5 shrink-0" />
          <div className="space-y-1.5">
            <p className="text-sm font-black text-on-surface">{currentGuide.title}</p>
            <ul className="space-y-1">
              {currentGuide.steps.map((t, i) => (
                <li key={i} className="text-xs text-on-surface-variant leading-relaxed">· {t}</li>
              ))}
            </ul>
          </div>
          <button
            onClick={() => setGuideDismissed(activeTab, true)}
            className="absolute top-3 right-3 p-1 rounded-lg text-on-surface-variant/60 hover:text-on-surface hover:bg-surface-container-high transition-all"
            title="안내 닫기"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {(activeTab === 'teachers' || activeTab === 'plan') && schools.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-black text-on-surface-variant mr-1">학교</span>
          {[{ id: 'all', name: '전체' }, ...schools.map(sc => ({ id: sc.id, name: sc.name }))].map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setSelectedSchoolId(opt.id);
                if (activeTab === 'plan' && planView === 'edit' && planTarget !== 'common' && opt.id !== 'all') {
                  const belongs = planTarget === `school:${opt.id}` || schools.find(sc => sc.id === opt.id)?.classes.some(c => c.id === planTarget);
                  if (!belongs) handleChangePlanTarget(`school:${opt.id}`);
                }
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all ${activeSchoolId === opt.id ? 'bg-primary text-white' : 'bg-surface-container text-on-surface-variant hover:text-on-surface'}`}
            >
              {opt.name}
            </button>
          ))}
        </div>
      )}

      {activeTab === 'schools' && (
      <>
      {/* KPI 요약 */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: '참여 학교', value: totals.schoolCount, icon: School, color: 'text-primary' },
          { label: '전체 강사', value: totals.teacherCount, icon: GraduationCap, color: 'text-secondary' },
          { label: '전체 학생', value: totals.studentCount, icon: Users, color: 'text-accent' },
          { label: '수집된 사진', value: totals.photoTotal, icon: Camera, color: 'text-primary' },
          { label: '확인 필요 학교', value: totals.needsAttention, icon: AlertTriangle, color: totals.needsAttention > 0 ? 'text-orange-500' : 'text-on-surface-variant/50' },
        ].map(kpi => (
          <div key={kpi.label} className="surface-card p-4 border border-surface-container-high">
            <kpi.icon size={18} className={kpi.color} />
            <p className="text-2xl font-black mt-2 tabular-nums">{kpi.value}</p>
            <p className="text-xs text-on-surface-variant mt-0.5">{kpi.label}</p>
          </div>
        ))}
      </div>

      {/* 검색 & 필터 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant/50" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="학교명으로 검색"
            className="w-full pl-9 pr-3 py-2 rounded-xl text-sm bg-surface-container border border-transparent focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/30"
          />
        </div>
        {regions.length > 0 && (
          <div className="relative">
            <select
              value={regionFilter}
              onChange={e => setRegionFilter(e.target.value)}
              className="appearance-none pl-3 pr-8 py-2 rounded-xl text-sm font-bold bg-surface-container border border-transparent focus:outline-none focus:ring-2 focus:ring-primary/20 cursor-pointer"
            >
              <option value="all">전체 지역</option>
              {regions.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
            <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-on-surface-variant/50" />
          </div>
        )}
        <div className="relative">
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="appearance-none pl-3 pr-8 py-2 rounded-xl text-sm font-bold bg-surface-container border border-transparent focus:outline-none focus:ring-2 focus:ring-primary/20 cursor-pointer"
          >
            <option value="all">전체 상태</option>
            <option value="active">진행 중</option>
            <option value="closed">수업 종료</option>
            <option value="archived">보관됨</option>
          </select>
          <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-on-surface-variant/50" />
        </div>
      </div>

      {/* 학교 목록 */}
      {schools.length === 0 ? (
        <button
          onClick={() => setAddOpen(true)}
          className="w-full surface-card p-10 border-2 border-dashed border-surface-container-high hover:border-primary/40 text-center text-on-surface-variant/60 hover:text-primary transition-all"
        >
          <School size={32} className="mx-auto mb-2" />
          <p className="text-sm font-bold">아직 등록된 학교가 없습니다</p>
          <p className="text-xs mt-1 opacity-70">여기를 눌러 첫 번째 학교를 추가하세요. 학교를 등록한 뒤에 반 만들기와 선생님 배정을 할 수 있습니다</p>
        </button>
      ) : filteredSchools.length === 0 ? (
        <div className="surface-card p-10 text-center text-on-surface-variant/60 text-sm">
          검색 조건에 맞는 학교가 없습니다.
        </div>
      ) : (
        <div className="surface-card border border-surface-container-high overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-surface-container-high text-left text-xs text-on-surface-variant/70">
                  <th className="px-4 py-3 font-bold">학교</th>
                  <th className="px-4 py-3 font-bold">지역</th>
                  <th className="px-4 py-3 font-bold">상태</th>
                  <th className="px-4 py-3 font-bold text-right">반</th>
                  <th className="px-4 py-3 font-bold text-right">강사</th>
                  <th className="px-4 py-3 font-bold text-right">학생</th>
                  <th className="px-4 py-3 font-bold text-right">사진</th>
                  <th className="px-4 py-3 font-bold text-right">얼굴 동의</th>
                  <th className="px-4 py-3 font-bold"></th>
                </tr>
              </thead>
              <tbody>
                {filteredSchools.map(s => {
                  const statusMeta = STATUS_META[s.status] || STATUS_META.archived;
                  return (
                    <tr
                      key={s.id}
                      onClick={() => navigate(`/school-projects/${projectId}/schools/${s.id}`)}
                      className="border-b border-surface-container-high last:border-0 hover:bg-surface-container-low/60 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-bold">{s.name}</span>
                          {s.unassignedCount > 0 && (
                            <span className="flex items-center gap-1 text-[10px] font-bold text-orange-500 bg-orange-50 px-1.5 py-0.5 rounded-full">
                              <AlertTriangle size={10} /> 미배정 {s.unassignedCount}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-on-surface-variant">
                        {s.region ? (
                          <span className="flex items-center gap-1"><MapPin size={12} />{s.region}</span>
                        ) : <span className="text-on-surface-variant/40">-</span>}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${statusMeta.className}`}>
                          {statusMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{s.classCount}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{s.teacherCount}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{s.studentCount}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {s.photoTotal === 0 ? <span className="text-on-surface-variant/50">없음</span> : s.photoTotal}
                        {s.photoPending > 0 && <span className="ml-1 text-[11px] font-bold text-orange-500">대기 {s.photoPending}</span>}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {s.studentCount === 0 ? <span className="text-on-surface-variant/50">-</span>
                          : <span className={s.consentOk < s.studentCount ? 'text-orange-500 font-bold' : ''}>{s.consentOk}/{s.studentCount}</span>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <div className="relative">
                            <button
                              onClick={e => {
                                e.stopPropagation();
                                if (menuOpenId === s.id) {
                                  setMenuOpenId(null);
                                  return;
                                }
                                const rect = e.currentTarget.getBoundingClientRect();
                                setMenuPos({ top: rect.bottom + 4, left: rect.right - 160 });
                                setMenuOpenId(s.id);
                              }}
                              className="p-1.5 rounded-lg text-on-surface-variant/50 hover:text-on-surface hover:bg-surface-container-high transition-all"
                            >
                              <MoreVertical size={14} />
                            </button>
                            {menuOpenId === s.id && menuPos && createPortal(
                              <div
                                onClick={e => e.stopPropagation()}
                                style={{ position: 'fixed', top: menuPos.top, left: menuPos.left }}
                                className="w-40 bg-surface-container-lowest border border-surface-container-high rounded-xl shadow-lg z-50 overflow-hidden py-1"
                              >
                                <button
                                  onClick={() => { setMenuOpenId(null); setEditTarget(s); }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-on-surface-variant hover:bg-surface-container-high transition-all"
                                >
                                  <Pencil size={13} /> 정보 수정
                                </button>
                                <button
                                  onClick={() => { setMenuOpenId(null); openMoveModal(s); }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-on-surface-variant hover:bg-surface-container-high transition-all"
                                >
                                  <FolderInput size={13} /> 다른 프로젝트로 옮기기
                                </button>
                                <button
                                  onClick={() => { setMenuOpenId(null); handleToggleArchive(s); }}
                                  disabled={archivingId === s.id}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-on-surface-variant hover:bg-surface-container-high transition-all disabled:opacity-50"
                                >
                                  {s.status === 'archived' ? <ArchiveRestore size={13} /> : <Archive size={13} />}
                                  {s.status === 'archived' ? '보관 해제' : '보관하기'}
                                </button>
                                <button
                                  onClick={() => { setMenuOpenId(null); setDeleteTarget(s); }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-red-500 hover:bg-red-50 transition-all"
                                >
                                  <Trash2 size={13} /> 삭제
                                </button>
                              </div>,
                              document.body
                            )}
                          </div>
                          <ChevronRight size={14} className="text-on-surface-variant/50" />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </>
      )}

      {activeTab === 'teachers' && (
        <div className="space-y-4">
          {projectId && <ProjectTeacherStatus
            projectId={projectId}
            teacherNames={teacherNames}
            refreshKey={teacherAssignKey}
            onlyTeacherIds={activeSchoolId === 'all' ? undefined : visibleSchools.flatMap(sc => sc.classes.map(c => c.assigned_teacher_id).filter((x): x is string => !!x))}
          />}
          <div className="flex items-center justify-between">
            <p className="text-xs text-on-surface-variant">
              이 사업의 모든 학교에 걸쳐 반을 만들고 담당 강사를 배정합니다. 강사에게는 강사 참가코드를 전달하거나, 직접 강사를 검색해 배정할 수 있습니다.
            </p>
            <button
              onClick={() => { setNewClassSchoolId(activeSchoolId !== 'all' ? activeSchoolId : (schools[0]?.id || '')); setNewClassCourseId(''); setNewClassCourseName(''); setCourseError(''); setAddClassOpen(true); }}
              disabled={schools.length === 0}
              className="flex items-center gap-1.5 text-sm font-bold text-white bg-primary hover:bg-primary-dim disabled:opacity-40 px-4 py-2.5 rounded-xl transition-all shrink-0"
            >
              <Plus size={16} /> 반 추가
            </button>
          </div>

          <div className="surface-card border border-surface-container-high p-4 space-y-3">
            <div>
              <p className="text-sm font-bold">과목 묶음</p>
              <p className="text-xs text-on-surface-variant mt-0.5">
                같은 수업을 여러 선생님이 각자의 반으로 진행할 때 과목으로 묶어 두면, 학교가 달라도 출석과 과제 제출을 한꺼번에 합산해서 볼 수 있습니다.
              </p>
            </div>
            {courses.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {courses.map(course => {
                  const count = schools.reduce((n, s) => n + s.classes.filter(c => c.course_id === course.id).length, 0);
                  return editingCourseId === course.id ? (
                    <div key={course.id} className="flex items-center gap-1">
                      <input
                        autoFocus
                        value={editingCourseName}
                        onChange={e => setEditingCourseName(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') handleRenameCourse(); if (e.key === 'Escape') setEditingCourseId(null); }}
                        className="px-3 py-1.5 rounded-xl text-sm bg-surface-container border border-transparent focus:outline-none focus:ring-2 focus:ring-primary/20"
                      />
                      <button onClick={handleRenameCourse} disabled={!editingCourseName.trim()} className="p-1.5 rounded-lg text-primary hover:bg-primary/10 disabled:opacity-40" title="저장">
                        <Check size={14} />
                      </button>
                      <button onClick={() => setEditingCourseId(null)} className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-high" title="취소">
                        <X size={14} />
                      </button>
                    </div>
                  ) : (
                    <span key={course.id} className="flex items-center gap-1.5 text-sm font-bold bg-primary/10 text-primary pl-3 pr-1.5 py-1 rounded-full">
                      {course.name}
                      <span className="text-[10px] font-black opacity-70">{count}개 반</span>
                      <button
                        onClick={() => { setEditingCourseId(course.id); setEditingCourseName(course.name); }}
                        title="이름 바꾸기"
                        className="p-1 rounded-full hover:bg-primary/15"
                      >
                        <Pencil size={11} />
                      </button>
                      <button onClick={() => handleDeleteCourse(course)} title="과목 삭제" className="p-1 rounded-full hover:bg-red-100 hover:text-red-500">
                        <Trash2 size={11} />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
            <div className="flex items-center gap-2">
              <input
                value={courseDraft}
                onChange={e => setCourseDraft(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleAddCourse(); }}
                placeholder="새 과목 이름 (예: 해양 생물을 지키는 AI 만들기)"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl text-sm bg-surface-container border border-transparent focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
              <button
                onClick={handleAddCourse}
                disabled={!courseDraft.trim()}
                className="flex items-center gap-1 text-sm font-bold text-primary bg-primary/10 hover:bg-primary/15 disabled:opacity-40 px-3 py-2 rounded-xl transition-all shrink-0"
              >
                <Plus size={14} /> 과목 추가
              </button>
            </div>
            {courseError && <p className="text-xs font-bold text-red-500">{courseError}</p>}
          </div>

          {schools.every(s => s.classes.length === 0) ? (
            <div className="w-full surface-card p-10 border-2 border-dashed border-surface-container-high text-center text-on-surface-variant/60">
              <GraduationCap size={32} className="mx-auto mb-2" />
              <p className="text-sm font-bold">아직 생성된 반이 없습니다</p>
              <p className="text-xs mt-1 opacity-70">반을 추가하고 강사 참가코드를 강사에게 전달하세요</p>
            </div>
          ) : (
            <div className="space-y-4">
              {visibleSchools.filter(s => s.classes.length > 0).map(school => (
                <div key={school.id} className="surface-card border border-surface-container-high overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-surface-container-high bg-surface-container-low/40 flex items-center justify-between">
                    <span className="text-sm font-bold flex items-center gap-1.5">
                      <School size={13} className="text-on-surface-variant/50" />
                      {school.name}
                    </span>
                    {school.unassignedCount > 0 && (
                      <span className="flex items-center gap-1 text-[10px] font-bold text-orange-500 bg-orange-50 px-1.5 py-0.5 rounded-full">
                        <AlertTriangle size={10} /> 미배정 {school.unassignedCount}
                      </span>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-surface-container-high text-left text-xs text-on-surface-variant/70">
                          <th className="px-4 py-2.5 font-bold">반 이름</th>
                          <th className="px-4 py-2.5 font-bold">과목</th>
                          <th className="px-4 py-2.5 font-bold">담당 강사</th>
                          <th className="px-4 py-2.5 font-bold">학생 입장코드</th>
                          <th className="px-4 py-2.5 font-bold text-right">학생</th>
                          <th className="px-4 py-2.5 font-bold"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {school.classes.map(c => (
                          <tr
                            key={c.id}
                            onClick={() => navigate(`/school-projects/${projectId}/schools/${school.id}/classes/${c.id}`)}
                            className="border-b border-surface-container-high last:border-0 hover:bg-surface-container-low/60 cursor-pointer transition-colors"
                          >
                            <td className="px-4 py-2.5 font-bold" onClick={editingClassId === c.id ? e => e.stopPropagation() : undefined}>
                              {editingClassId === c.id ? (
                                <div className="flex items-center gap-1">
                                  <input
                                    autoFocus
                                    value={editingClassName}
                                    onChange={e => setEditingClassName(e.target.value)}
                                    onKeyDown={e => {
                                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleRenameClass();
                                      if (e.key === 'Escape') setEditingClassId(null);
                                    }}
                                    className="w-full min-w-[10rem] px-2 py-1 rounded-lg text-sm font-bold bg-surface-container border border-primary/30 focus:outline-none focus:ring-2 focus:ring-primary/20"
                                  />
                                  <button onClick={handleRenameClass} className="p-1 text-primary hover:bg-primary/10 rounded" title="저장"><Check size={14} /></button>
                                  <button onClick={() => setEditingClassId(null)} className="p-1 text-on-surface-variant/60 hover:bg-surface-container-high rounded" title="취소"><X size={14} /></button>
                                </div>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 group">
                                  {c.name}
                                  <button
                                    onClick={e => { e.stopPropagation(); setEditingClassId(c.id); setEditingClassName(c.name); }}
                                    className="p-1 text-on-surface-variant/40 hover:text-primary rounded"
                                    title="반 이름 수정"
                                  >
                                    <Pencil size={12} />
                                  </button>
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                              <select
                                value={c.course_id ?? ''}
                                onChange={e => handleChangeClassCourse(c.id, e.target.value)}
                                disabled={courses.length === 0}
                                title={courses.length === 0 ? '위에서 과목을 먼저 추가해주세요' : undefined}
                                className="max-w-[11rem] px-2 py-1 rounded-lg text-xs font-bold bg-surface-container border border-transparent focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50"
                              >
                                <option value="">과목 없음</option>
                                {courses.map(course => <option key={course.id} value={course.id}>{course.name}</option>)}
                              </select>
                            </td>
                            <td className="px-4 py-2.5">
                              <button
                                onClick={e => { e.stopPropagation(); setAssigningClassId(c.id); }}
                                className="flex items-center gap-1.5 hover:text-primary transition-all"
                              >
                                {c.teacherName ? (
                                  <span>{c.teacherName}</span>
                                ) : (
                                  <span className="text-[10px] font-black text-orange-500 bg-orange-50 px-2 py-0.5 rounded-full">미배정</span>
                                )}
                                <UserPlus size={12} className="text-on-surface-variant/40" />
                              </button>
                            </td>
                            <td className="px-4 py-2.5">
                              <button
                                onClick={e => { e.stopPropagation(); handleCopyCode(c.entry_code); }}
                                className="flex items-center gap-1 text-xs font-bold text-on-surface-variant hover:text-primary transition-all"
                              >
                                {copiedCode === c.entry_code ? <Check size={12} className="text-green-500" /> : <Copy size={12} />}
                                {c.entry_code}
                              </button>
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{c.studentCount}</td>
                            <td className="px-4 py-2.5">
                              <div className="flex items-center justify-end gap-1">
                                {c.assigned_teacher_id && (
                                  <button
                                    onClick={e => { e.stopPropagation(); handleRemoveTeacher(c.id, c.assigned_teacher_id!); }}
                                    title="담당 강사 해제"
                                    className="p-1.5 rounded-lg text-on-surface-variant/50 hover:text-orange-500 hover:bg-orange-50 transition-all"
                                  >
                                    <UserMinus size={14} />
                                  </button>
                                )}
                                <button
                                  onClick={e => { e.stopPropagation(); handleDeleteClass(c.id); }}
                                  title="반 삭제"
                                  className="p-1.5 rounded-lg text-on-surface-variant/50 hover:text-red-500 hover:bg-red-50 transition-all"
                                >
                                  <Trash2 size={14} />
                                </button>
                                <ChevronRight size={14} className="text-on-surface-variant/40" />
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'docs' && projectId && (
        <InstructorDocsAdminTab projectId={projectId} teacherNames={teacherNames} schools={schools.map(sc => ({ id: sc.id, name: sc.name }))} teacherSchools={teacherSchools} />
      )}

      {activeTab === 'quiz' && projectId && (
        <ProjectQuizTab projectId={projectId} schools={schools.map(sc => ({ id: sc.id, name: sc.name }))} teacherNames={teacherNames} />
      )}

      {activeTab === 'board' && (
        <SendBoardTab schools={schools.map(sc => ({ id: sc.id, name: sc.name }))} teacherNames={teacherNames} />
      )}

      {activeTab === 'materials' && projectId && (
        <SchoolMaterialsTab projectId={projectId} schoolId={null} schools={schools.map(sc => ({ id: sc.id, name: sc.name }))} />
      )}

      {activeTab === 'plan' && (
        <div className="space-y-4">
          <div className="flex gap-1 p-1 bg-surface-container rounded-xl w-fit">
            {([['status', '적용 현황'], ['edit', '편집']] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPlanView(key)}
                className={`px-4 py-1.5 rounded-lg text-xs font-black transition-all ${planView === key ? 'bg-surface-container-lowest text-primary shadow-sm' : 'text-on-surface-variant hover:text-on-surface'}`}
              >
                {label}
              </button>
            ))}
          </div>

          {planView === 'status' && (planLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="animate-spin text-primary" size={24} />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-black px-3 py-1.5 rounded-full bg-primary/10 text-primary">
                  공통 적용 {planStatus.totalClasses - planStatus.customClasses.length}개 반
                </span>
                <span className={`text-xs font-black px-3 py-1.5 rounded-full ${planStatus.customClasses.length > 0 ? 'bg-amber-100 text-amber-700' : 'bg-surface-container text-on-surface-variant'}`}>
                  개별 수정 {planStatus.customClasses.length}개 반
                </span>
                <div className="ml-auto flex items-center gap-2">
                  {planStatus.basePlan.length > 0 && (
                    <button
                      type="button"
                      disabled={planSaving}
                      onClick={() => handleDeletePlanWeeks('all')}
                      className="text-xs font-bold text-red-500 hover:bg-red-50 px-3 py-1.5 rounded-xl border border-red-200 disabled:opacity-50"
                    >
                      계획 전체 삭제
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => { handleChangePlanTarget(planStatus.scopeSchool ? `school:${planStatus.scopeSchool.id}` : 'common'); setPlanView('edit'); }}
                    className="text-xs font-bold text-primary hover:text-primary-dim px-3 py-1.5 rounded-xl border border-primary/20"
                  >
                    {planStatus.scopeSchool ? '이 학교 계획 편집' : '공통 계획 편집'}
                  </button>
                </div>
              </div>

              {planStatus.weeks.length === 0 ? (
                <p className="text-sm text-on-surface-variant/60 text-center py-10">아직 등록된 {planStatus.unit}별 계획이 없습니다. '편집'에서 추가해 주세요.</p>
              ) : (
                <div className="space-y-2">
                  {planStatus.weeks.map(w => (
                    <div key={w.week} className="surface-card p-4 border border-surface-container-high space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-black px-2 py-1 rounded-full bg-primary/10 text-primary shrink-0">{w.week}{planStatus.unit}</span>
                        <span className="text-sm font-bold text-on-surface flex-1 min-w-0 truncate">{w.base ? (w.base.topic || '(주제 없음)') : '(공통 계획 없음)'}</span>
                        {w.diffs.length === 0 ? (
                          <span className="text-[11px] font-black px-2 py-1 rounded-full bg-primary/10 text-primary shrink-0">공통</span>
                        ) : (
                          <span className="text-[11px] font-black px-2 py-1 rounded-full bg-amber-100 text-amber-700 shrink-0">{w.diffs.length}개 반 개별</span>
                        )}
                        {w.base && (
                          <button
                            type="button"
                            disabled={planSaving}
                            onClick={() => handleDeletePlanWeeks(w.week)}
                            title={`${w.week}${planStatus.unit} 삭제`}
                            className="p-1.5 rounded-lg text-on-surface-variant/50 hover:text-red-500 hover:bg-red-50 transition-all shrink-0 disabled:opacity-50"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                      {w.diffs.length > 0 && (
                        <ul className="space-y-1 pl-1">
                          {w.diffs.map(d => (
                            <li key={d.classId} className="text-xs text-on-surface-variant">
                              <span className="font-bold text-amber-700">{d.schoolName} · {d.className}</span> → {d.topic}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {visibleSchools.some(isCustomSchool) && (
                <div className="space-y-2">
                  <p className="text-xs font-black text-on-surface-variant">학교 단위로 고정된 학교</p>
                  {visibleSchools.filter(isCustomSchool).map(sc => (
                    <div key={sc.id} className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-amber-50 border border-amber-100">
                      <span className="text-xs font-bold text-on-surface flex-1 min-w-0 truncate">{sc.name} · 전체 {sc.classes.length}개 반</span>
                      <button
                        type="button"
                        onClick={() => { handleChangePlanTarget(`school:${sc.id}`); setPlanView('edit'); }}
                        className="text-xs font-bold text-primary px-2 py-1"
                      >
                        이 학교 편집
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResetSchoolPlan(sc)}
                        className="text-xs font-bold text-on-surface-variant hover:text-red-500 px-2 py-1"
                      >
                        공통으로 되돌리기
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {planStatus.customClasses.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-black text-on-surface-variant">개별 수정된 반</p>
                  {planStatus.customClasses.map(c => (
                    <div key={c.id} className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-amber-50 border border-amber-100">
                      <span className="text-xs font-bold text-on-surface flex-1 min-w-0 truncate">{c.schoolName} · {c.name}</span>
                      <button
                        type="button"
                        onClick={() => { handleChangePlanTarget(c.id); setPlanView('edit'); }}
                        className="text-xs font-bold text-primary px-2 py-1"
                      >
                        이 반 편집
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResetClassPlan(c.id)}
                        className="text-xs font-bold text-on-surface-variant hover:text-red-500 px-2 py-1"
                      >
                        공통으로 되돌리기
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}

          {planView === 'edit' && (<>
          <div className="flex items-start gap-3 p-4 bg-primary/5 rounded-2xl border border-primary/10">
            <CalendarRange size={16} className="text-primary mt-0.5 shrink-0" />
            <p className="text-xs text-on-surface-variant">
              {planTarget === 'common' ? (
                <>
                  공통 계획은 <span className="font-bold text-primary">프로젝트 전체(모든 학교의 모든 반)</span>에 자동 적용됩니다.
                  새로 추가되는 학교에도 반영되며, <span className="font-bold text-primary">개별 수정된 반은 건너뜁니다.</span>
                </>
              ) : schoolOfTarget(planTarget) ? (
                <>선택한 <span className="font-bold text-primary">이 학교의 모든 반</span>에 적용되고 학교 단위로 고정됩니다. 다른 학교와 공통 계획은 바뀌지 않습니다.</>
              ) : (
                <>선택한 <span className="font-bold text-primary">이 반에만</span> 적용됩니다. 다른 반과 공통 계획은 바뀌지 않습니다.</>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-black text-on-surface-variant shrink-0">편집 대상</label>
            <select
              value={planTarget}
              onChange={e => handleChangePlanTarget(e.target.value)}
              className="flex-1 min-w-[12rem] px-3 py-2 rounded-xl bg-surface-container text-sm font-bold text-on-surface outline-none"
            >
              <option value="common">공통 계획 (전체)</option>
              {visibleSchools.filter(sc => sc.classes.length > 0).map(sc => (
                <optgroup key={sc.id} label={sc.name}>
                  <option value={`school:${sc.id}`}>{sc.name} 전체 반{isCustomSchool(sc) ? ' · 학교 단위 고정' : ''}</option>
                  {sc.classes.map(c => (
                    <option key={c.id} value={c.id}>{c.name}{isCustomPlan(c.id) ? ' · 개별 수정됨' : ''}</option>
                  ))}
                </optgroup>
              ))}
            </select>
            {schoolOfTarget(planTarget) && isCustomSchool(schoolOfTarget(planTarget)!) && (
              <button
                type="button"
                onClick={() => handleResetSchoolPlan(schoolOfTarget(planTarget)!)}
                className="text-xs font-bold text-primary hover:text-primary-dim px-2 py-1.5"
              >
                공통 계획으로 되돌리기
              </button>
            )}
            {planTarget !== 'common' && !schoolOfTarget(planTarget) && isCustomPlan(planTarget) && (
              <button
                type="button"
                onClick={() => handleResetClassPlan(planTarget)}
                className="text-xs font-bold text-primary hover:text-primary-dim px-2 py-1.5"
              >
                공통 계획으로 되돌리기
              </button>
            )}
          </div>

          {planLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="animate-spin text-primary" size={24} />
            </div>
          ) : (
            <>
              <datalist id="plan-group-names-common">{Array.from(new Set(weeklyPlan.map(x => (x.group || '').trim()).filter(Boolean))).map(g => <option key={g} value={g} />)}</datalist>
              <DndContext sensors={planSensors} collisionDetection={closestCenter} onDragEnd={handlePlanDragEnd}>
              <SortableContext items={weeklyPlan.map((_, i) => String(i))} strategy={verticalListSortingStrategy}>
              <div className="space-y-3">
                {weeklyPlan.map((item, idx) => (
                  <SortablePlanRow key={idx} id={String(idx)}>{({ attributes, listeners, setActivatorNodeRef }) => (
                  <div className="surface-card p-4 border border-surface-container-high space-y-2.5">
                    <div className="flex items-center gap-2">
                      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label="끌어서 순서 바꾸기" title="끌어서 순서 바꾸기"
                        style={{ touchAction: 'none' }}
                        className="-ml-1 p-1 text-on-surface-variant/40 hover:text-primary cursor-grab active:cursor-grabbing shrink-0">
                        <GripVertical size={16} />
                      </button>
                      <span className={`text-[11px] font-black px-2 py-1 rounded-full shrink-0 ${item.kind === 'notice' ? 'text-amber-700 bg-amber-100' : 'text-primary bg-primary/10'}`}>
                        {item.kind === 'notice' ? '공지' : `${idx + 1}${planStatus.unit}`}
                      </span>
                      <input
                        type="text"
                        value={item.topic}
                        onChange={e => {
                          const plan = [...weeklyPlan];
                          plan[idx] = { ...plan[idx], topic: e.target.value };
                          setWeeklyPlan(plan);
                        }}
                        placeholder="주제/제목"
                        className="flex-1 px-3 py-2 bg-surface-container rounded-lg text-sm font-bold outline-none focus:ring-2 focus:ring-primary/20"
                      />
                      <button
                        onClick={() => setWeeklyPlan(weeklyPlan.filter((_, i) => i !== idx))}
                        className="p-1.5 rounded-lg text-on-surface-variant/50 hover:text-red-500 hover:bg-red-50 transition-all shrink-0"
                      >
                        <X size={14} />
                      </button>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-black text-on-surface-variant">종류</span>
                      <div className="inline-flex rounded-lg bg-surface-container p-0.5">
                        {([['week', `${planStatus.unit} 수업`], ['notice', '공지·전달사항']] as const).map(([k, l]) => (
                          <button key={k} type="button" onClick={() => setPlanKind(idx, k)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-black transition-all ${(item.kind === 'notice') === (k === 'notice') ? 'bg-primary text-white' : 'text-on-surface-variant hover:text-primary'}`}>{l}</button>
                        ))}
                      </div>
                      {item.kind !== 'notice' && (
                        <input type="text" list="plan-group-names-common" value={item.group || ''}
                          onChange={e => { const plan = [...weeklyPlan]; plan[idx] = { ...plan[idx], group: e.target.value }; setWeeklyPlan(plan); }}
                          placeholder="묶음 이름 (예: DAY 1, 선택)"
                          className="flex-1 min-w-[140px] px-3 py-1.5 bg-surface-container rounded-lg text-xs font-bold outline-none focus:ring-2 focus:ring-primary/20" />
                      )}
                    </div>

                    <div className="relative">
                      {item.material_id ? (
                        <div className="flex items-center gap-2 px-3 py-2 bg-primary/5 border-2 border-primary/20 rounded-xl">
                          <BookOpen size={14} className="text-primary shrink-0" />
                          <span className="text-xs font-black text-primary flex-1 truncate">
                            {planMaterials.find(m => m.id === item.material_id)?.title || '연결된 자료'} 연결됨
                          </span>
                          <button
                            type="button"
                            onClick={() => handleUnlinkPlanMaterial(idx)}
                            className="p-0.5 text-on-surface-variant/50 hover:text-error transition-colors shrink-0"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={(e) => { e.stopPropagation(); setPlanMaterialSearch(''); setPlanMaterialDropdownIdx(planMaterialDropdownIdx === idx ? null : idx); }}
                          className="flex items-center gap-1.5 text-xs font-bold text-primary hover:text-primary-dim transition-colors"
                        >
                          <BookOpen size={13} /> 수업 자료에서 가져오기
                        </button>
                      )}
                      {planMaterialDropdownIdx === idx && (
                        <div className="absolute z-10 mt-1.5 w-full max-w-sm bg-surface-container-lowest border border-surface-container-high rounded-xl shadow-lg max-h-64 overflow-y-auto" onClick={e => e.stopPropagation()}>
                          {planMaterialsLoading ? (
                            <div className="flex items-center justify-center py-6">
                              <Loader2 className="animate-spin text-primary" size={16} />
                            </div>
                          ) : planMaterials.length === 0 ? (
                            <p className="text-xs text-on-surface-variant/60 text-center py-6 px-3">가져올 수 있는 수업 자료가 없습니다.</p>
                          ) : (
                            <>
                              <div className="sticky top-0 bg-surface-container-lowest px-2 pt-2 pb-1 border-b border-surface-container-high">
                                <input
                                  type="text"
                                  autoFocus
                                  value={planMaterialSearch}
                                  onChange={e => setPlanMaterialSearch(e.target.value)}
                                  placeholder="제목 또는 수업 이름으로 검색"
                                  className="w-full px-3 py-2 bg-surface-container rounded-lg text-xs font-bold outline-none focus:ring-2 focus:ring-primary/20"
                                />
                              </div>
                              <p className="text-[10px] text-on-surface-variant/60 px-3 pt-2.5 pb-1">반 페이지에서 열람하려면 자료를 "공개" 상태로 발행해야 합니다.</p>
                              {planMaterials.filter(m => {
                                const q = planMaterialSearch.trim().toLowerCase();
                                return !q || m.title.toLowerCase().includes(q) || (m.className || '').toLowerCase().includes(q);
                              }).length === 0 && (
                                <p className="text-xs text-on-surface-variant/60 text-center py-5 px-3">검색 결과가 없습니다.</p>
                              )}
                              {planMaterials.filter(m => {
                                const q = planMaterialSearch.trim().toLowerCase();
                                return !q || m.title.toLowerCase().includes(q) || (m.className || '').toLowerCase().includes(q);
                              }).map(m => (
                                <button
                                  key={m.id}
                                  onClick={() => handlePickPlanMaterial(idx, m)}
                                  className="w-full text-left px-3 py-2 hover:bg-surface-container transition-colors"
                                >
                                  <p className="text-xs font-bold text-on-surface truncate">{m.title}</p>
                                  <p className="text-[10px] text-on-surface-variant/60">{m.className}</p>
                                </button>
                              ))}
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    <input
                      type="text"
                      value={item.url || ''}
                      onChange={e => {
                        const plan = [...weeklyPlan];
                        plan[idx] = { ...plan[idx], url: e.target.value };
                        setWeeklyPlan(plan);
                      }}
                      placeholder="자료 링크 (URL, 선택)"
                      className="w-full px-3 py-2 bg-surface-container rounded-lg text-xs font-bold outline-none focus:ring-2 focus:ring-primary/20"
                    />
                    <div className="flex items-center gap-4 mt-1">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.requires_result !== false}
                          onChange={e => {
                            const plan = [...weeklyPlan];
                            plan[idx] = { ...plan[idx], requires_result: e.target.checked };
                            setWeeklyPlan(plan);
                          }}
                          className="w-3.5 h-3.5 rounded accent-primary"
                        />
                        <span className="text-xs font-black text-neutral-600">결과제출 필요</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.requires_activity !== false}
                          onChange={e => {
                            const plan = [...weeklyPlan];
                            plan[idx] = { ...plan[idx], requires_activity: e.target.checked };
                            setWeeklyPlan(plan);
                          }}
                          className="w-3.5 h-3.5 rounded accent-primary"
                        />
                        <span className="text-xs font-black text-neutral-600">기록 필요</span>
                      </label>
                    </div>

                    <RecapKeywordsEditor
                      recap={item.recap}
                      materialId={item.material_id}
                      topic={item.topic}
                      classId={projectRootClassId || undefined}
                      onChange={recap => {
                        const plan = [...weeklyPlan];
                        plan[idx] = { ...plan[idx], recap };
                        setWeeklyPlan(plan);
                      }}
                    />
                  </div>
                  )}</SortablePlanRow>
                ))}
              </div>
              </SortableContext>
              </DndContext>

              <div className="flex gap-2">
                <button
                  onClick={() => setWeeklyPlan(prev => { const w = prev.filter(x => x.kind !== 'notice'); const n = prev.filter(x => x.kind === 'notice'); const g = w.length ? w[w.length - 1].group : undefined; return [...w, { week: w.length + 1, topic: '', url: '', requires_result: true, requires_activity: true, group: g }, ...n]; })}
                  className="flex-1 py-3 rounded-xl border-2 border-dashed border-surface-container-high hover:border-primary/40 text-sm font-bold text-on-surface-variant/60 hover:text-primary transition-all flex items-center justify-center gap-1.5"
                >
                  <Plus size={16} /> {planStatus.unit} 추가
                </button>
                <button
                  onClick={() => setWeeklyPlan(prev => [...prev, { week: prev.length + 1, topic: '', url: '', kind: 'notice', requires_result: false, requires_activity: false }])}
                  className="flex-1 py-3 rounded-xl border-2 border-dashed border-surface-container-high hover:border-amber-400 text-sm font-bold text-on-surface-variant/60 hover:text-amber-700 transition-all flex items-center justify-center gap-1.5"
                >
                  <Megaphone size={16} /> 공지·전달사항 추가
                </button>
              </div>

              <button
                onClick={handleSavePlan}
                disabled={planSaving || !projectRootClassId}
                className="w-full py-3 rounded-xl text-sm font-bold text-white bg-primary hover:bg-primary-dim disabled:opacity-50 transition-all flex items-center justify-center gap-1.5"
              >
                {planSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                {planTarget === 'common' ? `공통 ${planStatus.unit}별 계획 저장` : schoolOfTarget(planTarget) ? '이 학교 전체 반에 저장' : `이 반의 ${planStatus.unit}별 계획 저장`}
              </button>
            </>
          )}
          </>)}
        </div>
      )}

      {planToast && createPortal(
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] px-4 w-full max-w-md pointer-events-none">
          <div className={`flex items-start gap-2 px-4 py-3 rounded-2xl shadow-xl border bg-surface-container-lowest ${planToast.type === 'success' ? 'border-primary/30' : 'border-red-300'}`}>
            {planToast.type === 'success'
              ? <Check size={16} className="text-primary mt-0.5 shrink-0" />
              : <AlertTriangle size={16} className="text-red-500 mt-0.5 shrink-0" />}
            <span className="text-sm font-bold text-on-surface">{planToast.msg}</span>
          </div>
        </div>,
        document.body
      )}

      {activeTab === 'survey' && projectId && (
        <SchoolProjectSurveyTab projectId={projectId} schools={schools} />
      )}

      {activeTab === 'summary' && projectId && (
        <ProjectResultSummary
          projectId={projectId}
          program={program ? { name: program.name, school_name: program.school_name, start_date: program.start_date, end_date: program.end_date } : null}
          totals={totals}
          onSchoolClick={(schoolId) => navigate(`/school-projects/${projectId}/schools/${schoolId}`)}
        />
      )}

      {/* 학교 추가 모달 */}
      {addOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => !saving && setAddOpen(false)}>
          <div className="bg-surface-container-lowest rounded-2xl p-6 w-full max-w-sm max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-black text-lg">학교 추가</h2>
              <button onClick={() => setAddOpen(false)} className="p-1 rounded-lg hover:bg-surface-container-high text-on-surface-variant">
                <X size={18} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-on-surface-variant">학교명</label>
                <input
                  autoFocus
                  type="text"
                  value={newSchoolName}
                  onChange={e => setNewSchoolName(e.target.value)}
                  placeholder="예: OO중학교"
                  className="w-full mt-1 px-3 py-2.5 rounded-xl text-sm bg-surface-container border border-transparent focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-on-surface-variant">지역 (선택)</label>
                <input
                  type="text"
                  value={newRegion}
                  onChange={e => setNewRegion(e.target.value)}
                  placeholder="예: 서울"
                  className="w-full mt-1 px-3 py-2.5 rounded-xl text-sm bg-surface-container border border-transparent focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-on-surface-variant">수업 기간{newNoPeriod ? '' : ' *'}</label>
                <label className="mt-1 flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newNoPeriod}
                    onChange={e => { setNewNoPeriod(e.target.checked); setAddError(''); }}
                    className="mt-0.5 accent-primary"
                  />
                  <span className="text-xs text-on-surface-variant leading-relaxed">
                    <span className="font-bold text-on-surface">기간 정하지 않기</span> — 강사 연수·시범 수업처럼 날짜 없이 계속 쓰는 학교. 기간이 끝나 자동으로 닫히지 않아요.
                  </span>
                </label>
                {!newNoPeriod && (
                  <div className="mt-2">
                    <ClassPeriodInput
                      startDate={newStartDate}
                      endDate={newEndDate}
                      onChange={v => { setNewStartDate(v.startDate); setNewEndDate(v.endDate); }}
                    />
                  </div>
                )}
              </div>
              {addError && <p className="text-xs text-red-500 font-bold">{addError}</p>}
            </div>
            <div className="flex gap-2 mt-5">
              <button
                onClick={() => setAddOpen(false)}
                disabled={saving}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold bg-surface-container hover:bg-surface-container-high transition-all"
              >
                취소
              </button>
              <button
                onClick={handleAddSchool}
                disabled={saving || !newSchoolName.trim() || (!newNoPeriod && (!newStartDate || !newEndDate))}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white bg-primary hover:bg-primary-dim disabled:opacity-50 transition-all"
              >
                {saving ? '추가 중...' : '추가'}
              </button>
            </div>
          </div>
        </div>
      )}

      {editTarget && (
        <SchoolInfoEditModal
          schoolId={editTarget.id}
          initialName={editTarget.school_name || editTarget.name}
          initialRegion={editTarget.region}
          initialStartDate={editTarget.start_date}
          initialEndDate={editTarget.end_date}
          onClose={() => setEditTarget(null)}
          onSaved={() => fetchData()}
        />
      )}

      {/* 학교 옮기기 모달 */}
      {moveTarget && createPortal(
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => !moving && setMoveTarget(null)}>
          <div className="bg-surface-container-lowest rounded-2xl p-6 w-full max-w-sm" onClick={e => e.stopPropagation()}>
            <h2 className="font-black text-lg mb-1">다른 프로젝트로 옮기기</h2>
            <p className="text-sm text-on-surface-variant">
              <span className="font-bold text-on-surface">{moveTarget.school_name || moveTarget.name}</span>을(를) 통째로 옮겨요. 반·학생·제출 결과·입장 코드는 그대로 따라가요.
            </p>
            <label className="block text-xs font-bold text-on-surface-variant mt-4 mb-1">옮길 프로젝트</label>
            {moveOptions === null ? (
              <p className="text-sm text-on-surface-variant py-2">불러오는 중...</p>
            ) : moveOptions.length === 0 ? (
              <p className="text-sm text-on-surface-variant py-2">옮길 수 있는 다른 프로젝트가 없어요. 먼저 새 프로젝트를 만들어 주세요.</p>
            ) : (
              <select
                value={moveToId}
                onChange={e => setMoveToId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-surface-container-high bg-surface-container-lowest text-sm"
              >
                <option value="">프로젝트를 고르세요</option>
                {moveOptions.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            )}
            <ul className="text-xs text-on-surface-variant mt-3 space-y-1 list-disc pl-4">
              <li>반에 지정된 '과정'은 비워져요. 새 프로젝트에서 다시 지정해 주세요.</li>
              <li>이 프로젝트의 공지·자료·설문은 따라가지 않아요.</li>
            </ul>
            <div className="flex gap-2 mt-5">
              <button onClick={() => setMoveTarget(null)} disabled={moving} className="flex-1 py-2.5 rounded-xl text-sm font-bold bg-surface-container hover:bg-surface-container-high transition-all">취소</button>
              <button onClick={handleMoveSchool} disabled={moving || !moveToId} className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white bg-primary hover:opacity-90 disabled:opacity-50 transition-all">{moving ? '옮기는 중...' : '옮기기'}</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* 학교 삭제 확인 모달 */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => !deleting && setDeleteTarget(null)}>
          <div className="bg-surface-container-lowest rounded-2xl p-6 w-full max-w-sm" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-3 text-red-500">
              <AlertTriangle size={20} />
              <h2 className="font-black text-lg">학교 삭제</h2>
            </div>
            <p className="text-sm text-on-surface-variant">
              <span className="font-bold text-on-surface">{deleteTarget.name}</span>의 모든 반, 학생, 출결 기록이 함께 삭제됩니다. 이 작업은 되돌릴 수 없습니다.
            </p>
            <div className="flex gap-2 mt-5">
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold bg-surface-container hover:bg-surface-container-high transition-all"
              >
                취소
              </button>
              <button
                onClick={handleDeleteSchool}
                disabled={deleting}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white bg-red-500 hover:bg-red-600 disabled:opacity-50 transition-all"
              >
                {deleting ? '삭제 중...' : '삭제'}
              </button>
            </div>
          </div>
        </div>
      )}


      {/* 반 추가 모달 */}
      {addClassOpen && createPortal(
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => !savingClass && setAddClassOpen(false)}>
          <div className="bg-surface-container-lowest rounded-2xl p-6 w-full max-w-sm max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-black text-lg">반 추가</h2>
              <button onClick={() => setAddClassOpen(false)} className="p-1 rounded-lg hover:bg-surface-container-high text-on-surface-variant">
                <X size={18} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-on-surface-variant">학교</label>
                <select
                  value={newClassSchoolId}
                  onChange={e => setNewClassSchoolId(e.target.value)}
                  className="w-full mt-1 px-3 py-2.5 rounded-xl text-sm bg-surface-container border border-transparent focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  {schools.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-on-surface-variant">반 이름</label>
                <input
                  autoFocus
                  type="text"
                  value={newClassName}
                  onChange={e => setNewClassName(e.target.value)}
                  placeholder="예: 1반"
                  className="w-full mt-1 px-3 py-2.5 rounded-xl text-sm bg-surface-container border border-transparent focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-on-surface-variant">과목 (선택)</label>
                <select
                  value={newClassCourseId}
                  onChange={e => setNewClassCourseId(e.target.value)}
                  className="w-full mt-1 px-3 py-2.5 rounded-xl text-sm bg-surface-container border border-transparent focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="">과목 없음</option>
                  {courses.map(course => <option key={course.id} value={course.id}>{course.name}</option>)}
                  <option value={NEW_COURSE}>+ 새 과목 만들기</option>
                </select>
                {newClassCourseId === NEW_COURSE && (
                  <input
                    type="text"
                    value={newClassCourseName}
                    onChange={e => setNewClassCourseName(e.target.value)}
                    placeholder="새 과목 이름"
                    className="w-full mt-2 px-3 py-2.5 rounded-xl text-sm bg-surface-container border border-transparent focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                )}
              </div>
              {courseError && <p className="text-xs font-bold text-red-500">{courseError}</p>}
            </div>
            <div className="flex gap-2 mt-5">
              <button
                onClick={() => setAddClassOpen(false)}
                disabled={savingClass}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold bg-surface-container hover:bg-surface-container-high transition-all"
              >
                취소
              </button>
              <button
                onClick={handleAddClass}
                disabled={savingClass || !newClassName.trim() || !newClassSchoolId || (newClassCourseId === NEW_COURSE && !newClassCourseName.trim())}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white bg-primary hover:bg-primary-dim disabled:opacity-50 transition-all"
              >
                {savingClass ? '추가 중...' : '추가'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* 담당 강사 지정 모달 */}
      {assigningClassId && createPortal(
        <div
          className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4"
          onClick={() => { setAssigningClassId(null); setTeacherSearchQuery(''); }}
        >
          <div className="bg-surface-container-lowest rounded-2xl p-6 w-full max-w-sm max-h-[85vh] overflow-y-auto flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4 shrink-0">
              <h2 className="font-black text-lg">담당 강사 지정</h2>
              <button
                onClick={() => { setAssigningClassId(null); setTeacherSearchQuery(''); }}
                className="p-1 rounded-lg hover:bg-surface-container-high text-on-surface-variant"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-surface-container mb-3 shrink-0">
              <Search size={14} className="text-on-surface-variant/50" />
              <input
                type="text"
                placeholder="선생님 이름 검색..."
                value={teacherSearchQuery}
                onChange={e => setTeacherSearchQuery(e.target.value)}
                className="flex-1 text-sm font-bold outline-none bg-transparent text-on-surface"
                autoFocus
              />
            </div>
            <div className="overflow-y-auto -mx-2">
              {filteredTeachers.length === 0 ? (
                <p className="text-xs text-on-surface-variant/50 text-center py-6">
                  {teacherSearchQuery.trim() ? '검색 결과 없음' : '같은 소속 선생님이 없습니다. 이름으로 검색해 보세요'}
                </p>
              ) : (
                filteredTeachers.map(t => {
                  const school = schools.find(s => s.classes.some(c => c.id === assigningClassId));
                  return (
                    <button
                      key={t.id}
                      onClick={() => school && handleAssignTeacher(t.id, assigningClassId, school, t.full_name)}
                      className="w-full flex items-center gap-3 px-2 py-2.5 rounded-xl hover:bg-primary/5 text-left transition-all"
                    >
                      <img
                        src={t.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(t.full_name)}&background=random`}
                        alt={t.full_name}
                        className="w-8 h-8 rounded-full object-cover shrink-0"
                      />
                      <p className="text-sm font-bold text-on-surface">{t.full_name} 선생님</p>
                      {teacherSearchQuery.trim() && t.school_code !== profile?.school_code && (
                        <span className="ml-auto text-[10px] font-bold text-on-surface-variant/60">{t.school_code ? '다른 소속' : '소속 없음'}</span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default SchoolProjectSchoolsPage;
