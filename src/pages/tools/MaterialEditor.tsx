import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import type { DragEvent as ReactDragEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth, checkIsBasicOrAbove } from '../../lib/auth';
import { filterMyTeachingClasses } from '../../lib/projectClassFilter';
import { isDemoTeacher, getDemoClassId } from '../../lib/demo';
import { reorganizeMaterialContent, validateReorganizeInstruction, MATERIAL_REORG_PROMPTS, generateCoverPromptSuggestions, embedText, proofreadMaterialContent, type ProofreadIssue } from '../../lib/gemini';
import { LessonPlanModal } from '../../components/LessonPlanModal';
import AiServiceLinkPicker from '../../components/AiServiceLinkPicker';
import { type ActivityLink } from '../../components/ActivityLinksButton';
import { type MaterialAttachment, formatFileSize } from '../../components/MaterialAttachments';
import { toStorageUploadError, isStorageQuotaError } from '../../lib/storageCleanup';
import rehypeRaw from 'rehype-raw';
import remarkGfm from 'remark-gfm';

// ── WebP 변환 + 리사이즈 (최대 1280px) ───────────────────────────────────────
const compressToWebP = (file: File, maxWidth = 1280, quality = 0.85): Promise<File> =>
  new Promise(resolve => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      let { width, height } = img;
      if (width > maxWidth) { height = Math.round((height * maxWidth) / width); width = maxWidth; }
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(url);
      canvas.toBlob(blob => {
        resolve(blob
          ? new File([blob], file.name.replace(/\.[^.]+$/, '.webp'), { type: 'image/webp' })
          : file);
      }, 'image/webp', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
import ReactMarkdown from 'react-markdown';
import {
  Save, Trash2, Copy, Plus, Paperclip,
  Loader2, ChevronDown, Globe, Lock, Send,
  BookOpen, Pencil, ArrowLeft, Eye,
  Users, Presentation, ChevronRight, X as XIcon,
  Download, Sparkles, RotateCcw, AlertCircle, History, Check,
  Library, Link2, FileDown, Image as ImageIcon, Upload, Lightbulb, Wand2, GalleryHorizontal, FileText,
  Folder, FolderOpen, Undo2, Redo2, FolderPlus, FolderInput, CheckSquare, Search, SpellCheck2, LayoutGrid, List, PenLine, HelpCircle,
} from 'lucide-react';
import StudentScreenTour, { type StudentScreenStep } from '../../components/student/StudentScreenTour';
import { mdComponents } from '../../components/materialMdComponents';
import RichEditor from '../../components/RichEditor';
import StudentMaterialPage, { AnswerPreviewMarkdown } from '../../components/StudentMaterialPage';
import { MATERIAL_TEMPLATES } from '../../lib/materialTemplates';
import { VIEWER_STYLES, normalizeViewerStyle, viewerStyleInfo, readViewerTheme, type ViewerStyle } from '../../components/materialSkins';
import { keepsOriginalFields } from '../../lib/answerFieldSignature';
import MaterialAnswersModal from '../../components/MaterialAnswersModal';
import PresentationModal from '../../components/PresentationModal';
// Marp 렌더링 라이브러리가 무거워 슬라이드 보기 모드를 실제로 열 때만 불러오도록 지연 로딩한다
const SlideModeView = lazy(() => import('../../components/SlideModeView'));
import MaterialCoverPage from '../../components/MaterialCoverPage';
import MaterialThumbTile from '../../components/MaterialThumbTile';
import { toUnitLabel } from '../../lib/unitLabel';
import MaterialTocPage, { type TocSection } from '../../components/MaterialTocPage';
import LimitToast, { useLimitToast, ActionToast, useActionToast } from '../../components/ui/LimitToast';
import IdeaPRDWizard from '../../components/idea/IdeaPRDWizard';
import type { LessonPRD } from '../../lib/gemini';
import AiCreditCost from '../../components/common/AiCreditCost';
import { appConfirm, appToast } from '../../lib/appDialog';
import { plainDrop } from '../../hooks/useFileDrop';

// 목차는 마크다운을 파싱하지 않고 헤딩 텍스트를 그대로 출력하므로, 저장 시 이스케이프된
// 특수문자(\[, \] 등)와 강조 마크(**bold**, `code`)를 사람이 읽는 순수 텍스트로 되돌린다.
const unescapeMarkdownText = (text: string) =>
  text
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/`(.+?)`/g, '$1');

// PDF 목차 페이지용 — 본문 마크다운 소제목(#~###)을 순서대로 추출
const extractHeadingsForToc = (content: string): TocSection[] => {
  const sections: TocSection[] = [];
  const re = /^(#{1,3})\s+(.+)$/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    sections.push({ level: m[1].length, text: unescapeMarkdownText(m[2].trim()) });
  }
  return sections;
};

// AI로 정리한 결과 히스토리 (학습가이드/발표자료 등 여러 버전을 보관)
interface AiVersion {
  id: string;
  mode: 'guide' | 'presentation';
  label: string;
  content: string;
  created_at: string;
}

interface Material {
  id: string;
  source_lesson_plan_id?: string | null;
  class_id: string | null;
  week_number: number;
  title: string;
  content: string;
  url: string;
  activity_urls?: ActivityLink[];
  attachments?: MaterialAttachment[];
  is_published: boolean;
  created_at: string;
  updated_at: string;
  view_count?: number;
  ai_versions?: AiVersion[];
  teacher_id?: string | null;
  source_material_id?: string | null;
  plan_origin_id?: string | null; // 학교 프로젝트 주차 자료의 "내 수업용 복사본"이면 원본 id
  cover_image_url?: string | null;
  cover_source?: 'template' | 'upload' | null;
  folder_id?: string | null;
  viewer_style?: string | null;
}

interface MaterialFolder {
  id: string;
  teacher_id: string;
  class_id: string | null;
  name: string;
  parent_id?: string | null;
  created_at: string;
}

const MAX_FOLDER_DEPTH = 5;

const formatVersionDate = (iso: string) => {
  try {
    return new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  } catch { return ''; }
};

// 발표 모드 컴포넌트는 src/components/PresentationModal.tsx로 분리됨 (Classroom.tsx와 공유)

// ── 다른 클래스·공통 자료함에서 가져오기 모달 ─────────────────────────────────
const ImportFromClassModal = ({
  currentClassId,
  userId,
  onImport,
  onClose,
}: {
  currentClassId?: string;
  userId: string;
  onImport: (title: string, content: string, weekNumber: number, sourceMaterialId: string, sourceIsLibrary: boolean, attachments: MaterialAttachment[], cover?: { url: string | null; source: 'template' | 'upload' }) => void;
  onClose: () => void;
}) => {
  const [step, setStep] = useState<'class' | 'material'>('class');
  const [classes, setClasses] = useState<any[]>([]);
  const [selectedClass, setSelectedClass] = useState<any>(null);
  const [isLibrary, setIsLibrary] = useState(false);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let query = supabase
      .from('classes')
      .select('id, name, school_project_id, parent_class_id, assigned_teacher_id')
      .eq('teacher_id', userId)
      .eq('is_archived', false);
    if (currentClassId) query = query.neq('id', currentClassId);
    query
      .order('created_at', { ascending: false })
      .then(({ data }) => { setClasses(filterMyTeachingClasses(data, userId)); setLoading(false); });
  }, []);

  const handleSelectClass = async (cls: any) => {
    setSelectedClass(cls);
    setIsLibrary(false);
    setLoading(true);
    const { data, error } = await supabase
      .from('class_materials')
      .select('id, title, content, is_published, week_number, created_at, attachments, cover_image_url, cover_source, source_lesson_plan_id')
      .eq('class_id', cls.id)
      .order('week_number', { ascending: true });
    if (error) console.error('[ImportModal] class_materials fetch error:', error);
    setMaterials((data || []) as Material[]);
    setLoading(false);
    setStep('material');
  };

  const handleSelectLibrary = async () => {
    setSelectedClass(null);
    setIsLibrary(true);
    setLoading(true);
    const { data, error } = await supabase
      .from('class_materials')
      .select('id, title, content, is_published, week_number, created_at, attachments, cover_image_url, cover_source, source_lesson_plan_id')
      .is('class_id', null)
      .eq('teacher_id', userId)
      .order('created_at', { ascending: false });
    if (error) console.error('[ImportModal] library materials fetch error:', error);
    setMaterials((data || []) as Material[]);
    setLoading(false);
    setStep('material');
  };

  const handleSelectMaterial = async (material: Material) => {
    if (!await appConfirm(`"${material.title}" 내용을 현재 에디터에 복사하시겠습니까?\n현재 작성 중인 내용이 있다면 덮어씁니다.`)) return;
    onImport(material.title, material.content ?? '', material.week_number ?? 1, material.id, isLibrary, material.attachments ?? [], { url: material.cover_image_url ?? null, source: material.cover_source === 'upload' ? 'upload' : 'template' });
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/40 px-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl w-full max-w-md max-h-[80vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* 헤더 */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-surface-container shrink-0">
          {step === 'material' && (
            <button
              onClick={() => { setStep('class'); setSelectedClass(null); setIsLibrary(false); setMaterials([]); }}
              className="p-1.5 rounded-xl hover:bg-surface-container transition-colors text-on-surface-variant"
            >
              <ArrowLeft size={16} />
            </button>
          )}
          <div className="flex-1 min-w-0">
            <p className="font-black text-sm text-on-surface">
              {step === 'class' ? '다른 자료에서 가져오기' : isLibrary ? '공통 자료함' : selectedClass?.name}
            </p>
            <p className="text-xs text-on-surface-variant mt-0.5">
              {step === 'class' ? '가져올 자료가 있는 클래스나 공통 자료함을 선택하세요' : '가져올 자료를 선택하세요'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-surface-container transition-colors text-on-surface-variant shrink-0"
          >
            <XIcon size={16} />
          </button>
        </div>

        {/* 본문 */}
        <div className="flex-1 overflow-y-auto p-3">
          {loading ? (
            <div className="flex justify-center py-12">
              <Loader2 size={24} className="animate-spin text-primary" />
            </div>
          ) : step === 'class' ? (
            <div className="flex flex-col gap-1.5">
              <button
                onClick={handleSelectLibrary}
                className="flex items-center gap-3 w-full text-left px-4 py-3 rounded-2xl hover:bg-surface-container-low transition-colors group"
              >
                <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Library size={15} />
                </div>
                <span className="font-bold text-sm flex-1 text-on-surface">공통 자료함</span>
                <ChevronRight size={14} className="text-on-surface-variant group-hover:text-primary transition-colors" />
              </button>
              {classes.length === 0 ? (
                <div className="flex flex-col items-center py-12 gap-3 opacity-40">
                  <BookOpen size={36} />
                  <p className="font-black text-sm">다른 클래스가 없습니다</p>
                </div>
              ) : (
                classes.map(cls => (
                  <button
                    key={cls.id}
                    onClick={() => handleSelectClass(cls)}
                    className="flex items-center gap-3 w-full text-left px-4 py-3 rounded-2xl hover:bg-surface-container-low transition-colors group"
                  >
                    <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <BookOpen size={15} />
                    </div>
                    <span className="font-bold text-sm flex-1 text-on-surface">{cls.name}</span>
                    <ChevronRight size={14} className="text-on-surface-variant group-hover:text-primary transition-colors" />
                  </button>
                ))
              )}
            </div>
          ) : (
            materials.length === 0 ? (
              <div className="flex flex-col items-center py-12 gap-3 opacity-40">
                <BookOpen size={36} />
                <p className="font-black text-sm">{isLibrary ? '공통 자료함에 자료가 없습니다' : '이 클래스에 자료가 없습니다'}</p>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {materials.map(m => (
                  <button
                    key={m.id}
                    onClick={() => handleSelectMaterial(m)}
                    className="flex items-center gap-3 w-full text-left px-4 py-3 rounded-2xl hover:bg-primary/5 border border-transparent hover:border-primary/20 transition-all group"
                  >
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                      m.is_published ? 'bg-emerald-100 text-emerald-700' : 'bg-surface-container text-on-surface-variant'
                    }`}>
                      <BookOpen size={15} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm text-on-surface truncate">{m.title}</p>
                      {m.content && (
                        <p className="text-xs text-on-surface-variant mt-0.5 line-clamp-1 opacity-60">
                          {m.content.slice(0, 60)}…
                        </p>
                      )}
                    </div>
                    <Download size={14} className="text-on-surface-variant group-hover:text-primary transition-colors shrink-0" />
                  </button>
                ))}
              </div>
            )
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

// ── 내 자료함 → 수업에 쓰기 모달 ──────────────────────────────────────────────
// 복사본을 만들지 않는다. 고른 클래스의 "주차별 계획" 칸에 자료의 번호표(material_id)만 적는다.
// (학생 화면·학생 답변·공개 처리는 모두 이 번호표를 따라간다. 공개는 DB 장치가 자동으로 켠다.)
const LinkToClassModal = ({
  material,
  classes,
  onClose,
  onLinked,
}: {
  material: Material;
  classes: any[];
  onClose: () => void;
  onLinked: () => void;
}) => {
  const [classId, setClassId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // 학교 프로젝트에서 배정받은 하위 반은 학교 화면의 주차 계획에서 고른다
  const usable = classes.filter(c => !c._assignedOnly && !c.parent_class_id);
  const cls = usable.find(c => c.id === classId) ?? null;
  const plan: any[] = Array.isArray(cls?.weekly_plan) ? cls.weekly_plan : [];
  const unit = toUnitLabel(cls?.unit_label);

  // weekIdx === -1 이면 맨 뒤에 새 주차를 추가한다
  const useOnWeek = async (weekIdx: number) => {
    if (!cls) return;
    setSaving(true);
    setError('');
    try {
      // 다른 곳에서 바뀌었을 수 있으니 저장 직전에 최신 계획을 다시 읽는다
      const { data: fresh, error: readErr } = await supabase.from('classes').select('weekly_plan').eq('id', cls.id).single();
      if (readErr) throw readErr;
      const next: any[] = Array.isArray(fresh?.weekly_plan) ? [...fresh.weekly_plan] : [];
      const idx = weekIdx === -1 || weekIdx >= next.length ? next.length : weekIdx;
      if (idx === next.length) next.push({ week: idx + 1, topic: '', url: '', requires_result: true, requires_activity: true });
      const cur = next[idx];
      if (cur.material_id && cur.material_id !== material.id &&
        !await appConfirm(`${idx + 1}${unit}에는 이미 다른 자료가 걸려 있어요. 이 자료로 바꿀까요? (기존 자료는 자료함에 그대로 남아요)`)) {
        setSaving(false);
        return;
      }
      next[idx] = { ...cur, material_id: material.id, url: '', topic: (cur.topic || '').trim() ? cur.topic : material.title };
      const { error: upErr } = await supabase.from('classes').update({ weekly_plan: next }).eq('id', cls.id);
      if (upErr) throw upErr;
      onLinked();
      onClose();
    } catch (err: any) {
      setError(`저장하지 못했어요. ${err?.message || ''}`);
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/40 px-4" onClick={onClose}>
      <div
        className="bg-white rounded-3xl shadow-2xl w-full max-w-md max-h-[80vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 py-4 border-b border-surface-container shrink-0">
          <div className="flex-1 min-w-0">
            <p className="font-black text-sm text-on-surface truncate">"{material.title}" 수업에 쓰기</p>
            <p className="text-xs text-on-surface-variant mt-0.5">
              {cls ? `몇 ${unit}에 쓸지 고르세요 (복사 없이 이 자료를 그대로 가리켜요)` : '쓸 클래스를 고르세요'}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-xl hover:bg-surface-container transition-colors text-on-surface-variant shrink-0">
            <XIcon size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {!cls ? (
            usable.length === 0 ? (
              <div className="flex flex-col items-center py-12 gap-3 opacity-40">
                <BookOpen size={36} />
                <p className="font-black text-sm">쓸 수 있는 클래스가 없습니다</p>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {usable.map(c => (
                  <button
                    key={c.id}
                    onClick={() => setClassId(c.id)}
                    className="flex items-center gap-3 w-full text-left px-4 py-3 rounded-2xl border border-transparent hover:bg-surface-container-low transition-all"
                  >
                    <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-surface-container text-on-surface-variant">
                      <BookOpen size={15} />
                    </div>
                    <span className="font-bold text-sm flex-1 text-on-surface">{c.name}</span>
                    {(Array.isArray(c.weekly_plan) ? c.weekly_plan : []).some((it: any) => it.material_id === material.id) && (
                      <span className="text-[10px] font-black text-primary bg-primary/10 px-2 py-0.5 rounded-full shrink-0">쓰는 중</span>
                    )}
                  </button>
                ))}
                {hiddenNote(classes.length - usable.length)}
              </div>
            )
          ) : (
            <div className="flex flex-col gap-1.5">
              <button onClick={() => setClassId(null)} className="self-start text-xs font-bold text-primary px-2 py-1 hover:underline">
                ← 클래스 다시 고르기 ({cls.name})
              </button>
              {plan.map((it, i) => {
                const mine = it.material_id === material.id;
                const other = !!it.material_id && !mine;
                return (
                  <button
                    key={i}
                    disabled={saving || mine}
                    onClick={() => useOnWeek(i)}
                    className={`flex items-center gap-3 w-full text-left px-4 py-3 rounded-2xl border transition-all ${mine ? 'border-transparent opacity-50 cursor-not-allowed' : 'border-transparent hover:bg-surface-container-low'}`}
                  >
                    <span className="w-7 h-7 rounded-lg bg-primary/10 text-primary text-[11px] font-black flex items-center justify-center shrink-0">{i + 1}</span>
                    <span className="font-bold text-sm flex-1 text-on-surface truncate">{it.topic?.trim() || '(주제 없음)'}</span>
                    {mine && <span className="text-[10px] font-black text-primary bg-primary/10 px-2 py-0.5 rounded-full shrink-0">이 자료</span>}
                    {other && <span className="text-[10px] font-black text-on-surface-variant bg-surface-container px-2 py-0.5 rounded-full shrink-0">다른 자료 있음</span>}
                  </button>
                );
              })}
              <button
                disabled={saving}
                onClick={() => useOnWeek(-1)}
                className="flex items-center gap-3 w-full text-left px-4 py-3 rounded-2xl border border-dashed border-primary/40 text-primary font-bold text-sm hover:bg-primary/5 transition-all"
              >
                <Plus size={15} /> 새 {unit}로 추가 ({plan.length + 1}{unit})
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 px-5 py-4 border-t border-surface-container shrink-0">
          <p className={`flex-1 text-xs font-bold ${error ? 'text-red-500' : 'text-on-surface-variant'}`}>
            {saving ? '저장 중…' : error || '고르면 바로 학생에게 보여요'}
          </p>
          {saving && <Loader2 size={14} className="animate-spin text-primary" />}
        </div>
      </div>
    </div>,
    document.body
  );
};

const hiddenNote = (n: number) => n > 0
  ? <p key="hidden" className="px-3 pt-2 text-[11px] font-bold text-on-surface-variant">학교 프로젝트에서 배정받은 반 {n}개는 학교 화면의 주차 계획에서 자료를 골라 주세요.</p>
  : null;

// ── 미리보기 전체화면 모달 ────────────────────────────────────────────────────
// 학생 화면(본문 + 목차)과 똑같이 보여 주고, 입력칸은 써볼 수 있지만 저장하지 않는다.
const PREVIEW_ANSWERS = { load: async () => ({}), save: async () => {} };
const PreviewFullscreenModal = ({
  title,
  content,
  links,
  attachments,
  viewerStyle,
  onShowAnswers,
  onClose,
}: {
  title: string;
  content: string;
  links?: ActivityLink[];
  attachments?: MaterialAttachment[];
  viewerStyle?: ViewerStyle;
  /** 반에 연결된 저장된 자료일 때만 넘김 — "학생 답변" 버튼을 보여 준다 */
  onShowAnswers?: () => void;
  onClose: () => void;
}) => {
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return createPortal(
    <StudentMaterialPage
      title={title || '미리보기'}
      content={highlightFillPlaceholders(content)}
      links={links}
      attachments={attachments}
      mdComponents={mdComponents}
      answers={PREVIEW_ANSWERS}
      viewerStyle={viewerStyle}
      progressKey="preview"
      teacherTools
      onShowAnswers={onShowAnswers}
      previewOnly
      onClose={onClose}
    />,
    document.body
  );
};

// ── AI가 남긴 "[여기에 구체적인 내용을 입력해 주세요...]" 자리를 미리보기에서 눈에 띄게 표시 ──
const PLACEHOLDER_PATTERN = /\[여기에 구체적인 내용을 입력해 주세요[^\]]*\]/g;
const highlightFillPlaceholders = (markdown: string) =>
  markdown.replace(PLACEHOLDER_PATTERN, (match) => `<mark class="ai-fill-placeholder">${match}</mark>`);


// ── AI 재구성 모달 (학습 가이드) ─────────────────────────────────
type ReorganizeStep = 'configure' | 'loading' | 'preview' | 'error';

const AiReorganizeModal = ({
  rawContent,
  classId,
  viewerStyle,
  onChangeViewerStyle,
  fromLessonPlan = false,
  onApply,
  onClose,
}: {
  rawContent: string;
  classId?: string;
  /** 강사가 고른 보기 모양 — 학습 가이드의 분량 단계(간단/자세히)를 정한다 */
  viewerStyle?: string;
  /** 안내 상자에서 보기 모양을 바로 바꿀 수 있게 에디터의 선택값을 갱신한다 */
  onChangeViewerStyle?: (v: ViewerStyle) => void;
  /** 학습 계획서에서 이미 한 번 AI가 정리해 넘어온 자료인지 — 맞다면 "학습 가이드" 모드는 중복이라 숨긴다 */
  fromLessonPlan?: boolean;
  onApply: (newContent: string, mode: 'guide' | 'presentation') => void;
  onClose: () => void;
}) => {
  const [step, setStep] = useState<ReorganizeStep>('configure');
  const [mode, setMode] = useState<'guide' | 'presentation'>(fromLessonPlan ? 'presentation' : 'guide');
  const [userInstruction, setUserInstruction] = useState('');
  const [showBasePrompt, setShowBasePrompt] = useState(false);
  const [result, setResult] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [validating, setValidating] = useState(false);
  const [validationWarning, setValidationWarning] = useState<{ message: string; guide?: string } | null>(null);

  const runGenerate = async () => {
    setStep('loading');
    setFeedback(null);
    try {
      const generated = await reorganizeMaterialContent(rawContent, mode, userInstruction, classId, viewerStyle);
      setResult(generated.content);
      setFeedback(generated.feedback);
      setStep('preview');
    } catch (err: any) {
      setErrorMessage(
        err?.message === 'AI_LIMIT_EXCEEDED'
          ? '이번 달 AI 크레딧을 모두 사용했어요. 다음 달 1일에 새로 채워져요.'
          : (err?.message || 'AI 정리 중 오류가 발생했습니다.')
      );
      setStep('error');
    }
  };

  const handleGenerate = async () => {
    const trimmed = userInstruction.trim();
    if (!trimmed) {
      setValidationWarning(null);
      await runGenerate();
      return;
    }
    setValidating(true);
    setValidationWarning(null);
    const check = await validateReorganizeInstruction(trimmed, mode);
    setValidating(false);
    if (!check.feasible) {
      setValidationWarning({ message: check.message, guide: check.guide });
      return;
    }
    await runGenerate();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9995] flex items-center justify-center bg-black/40 px-4"
      onClick={step === 'loading' ? undefined : onClose}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* 헤더 */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-surface-container shrink-0">
          <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Sparkles size={15} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-black text-sm text-on-surface">AI로 정리</p>
            <p className="text-xs text-on-surface-variant mt-0.5">
              {step === 'configure' && (mode === 'guide' ? '학습 가이드로 정리' : '발표 자료(슬라이드)로 정리')}
              {step === 'loading' && 'AI가 정리하는 중입니다...'}
              {step === 'preview' && '결과를 확인하세요'}
              {step === 'error' && '오류가 발생했습니다'}
            </p>
          </div>
          {step !== 'loading' && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl hover:bg-surface-container transition-colors text-on-surface-variant shrink-0"
            >
              <XIcon size={16} />
            </button>
          )}
        </div>

        {/* 본문 */}
        <div className="flex-1 overflow-y-auto p-5">
          {step === 'configure' && (
            <div className="space-y-3">
              {fromLessonPlan && (
                <div className="flex items-start gap-2 px-3 py-2.5 rounded-2xl bg-surface-container-low text-on-surface-variant">
                  <BookOpen size={14} className="shrink-0 mt-0.5" />
                  <p className="text-xs font-bold leading-relaxed">
                    학습 계획서에서 이미 한 번 정리된 내용이라 "학습 가이드" 모드는 생략했어요. 발표 자료로만 다듬을 수 있어요.
                  </p>
                </div>
              )}
              <div className="flex items-center gap-2 p-1 rounded-2xl bg-surface-container-low">
                {!fromLessonPlan && (
                  <button
                    onClick={() => { setMode('guide'); setValidationWarning(null); }}
                    className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black transition-all ${mode === 'guide' ? 'bg-white text-primary shadow' : 'text-on-surface-variant hover:text-on-surface'}`}
                  >
                    <BookOpen size={14} /> 학습 가이드
                  </button>
                )}
                <button
                  onClick={() => { setMode('presentation'); setValidationWarning(null); }}
                  className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black transition-all ${mode === 'presentation' ? 'bg-white text-primary shadow' : 'text-on-surface-variant hover:text-on-surface'}`}
                >
                  <Presentation size={14} /> 발표 자료(슬라이드)
                </button>
              </div>
              {mode === 'guide' && (() => {
                const info = viewerStyleInfo(viewerStyle);
                const detailed = viewerStyle === 'note' || viewerStyle === 'challenge' || viewerStyle === 'manual';
                return (
                  <div className="px-3.5 py-3 rounded-2xl bg-primary/5 border border-primary/20 space-y-2">
                    <p className="text-xs font-black text-on-surface">📐 고른 보기 모양에 맞춰 글의 양이 달라져요</p>
                    <p className="text-xs text-on-surface-variant leading-relaxed">
                      지금 보기 모양은 <b className="text-on-surface">{info.label}</b>이에요.{' '}
                      {detailed
                        ? '그래서 설명을 비유와 이유까지 자세히, 쓰는 칸도 넉넉하게 정리해요.'
                        : '그래서 학생이 겁먹지 않게 짧고 가볍게, 쓰는 칸도 적게 정리해요.'}
                    </p>
                    {viewerStyle === 'default' && (
                      <p className="text-xs font-bold text-amber-700 leading-relaxed">아직 보기 모양을 고르지 않았어요. 학생 나이에 맞는 모양을 고르면 더 알맞게 정리돼요.</p>
                    )}
                    {onChangeViewerStyle && (
                      <label className="flex items-center gap-2">
                        <span className="text-xs font-black text-on-surface-variant shrink-0">모양 바꾸기</span>
                        <select
                          value={normalizeViewerStyle(viewerStyle)}
                          onChange={e => onChangeViewerStyle(normalizeViewerStyle(e.target.value))}
                          className="flex-1 min-w-0 px-2.5 py-1.5 bg-white rounded-xl border border-surface-container font-black text-xs focus:outline-none focus:border-primary/40"
                        >
                          {VIEWER_STYLES.map(v => <option key={v.id} value={v.id}>{v.label} · {v.grade}</option>)}
                        </select>
                      </label>
                    )}
                    <p className="text-[11px] text-on-surface-variant leading-relaxed">짧게는 A·B·기본, 자세히는 C·D예요. 정리한 뒤 화면 위쪽 "보기 모양"에서 언제든 다시 바꿀 수 있어요.</p>
                  </div>
                );
              })()}
              <p className="text-xs text-on-surface-variant leading-relaxed px-0.5">
                {mode === 'guide'
                  ? '학생이 순서대로 따라가는 STEP 단계 구조로 정리합니다.'
                  : '이미 쓴 내용을 바꾸지 않고, 16:9 슬라이드 화면 크기에 맞게 나눠 다듬어드려요. 정리 후 "슬라이드로 보기"에서 장면별로 넘겨볼 수 있어요.'}
              </p>
              <button
                onClick={() => setShowBasePrompt(s => !s)}
                className="flex items-center gap-1.5 text-xs font-bold text-primary hover:opacity-70 transition-opacity"
              >
                {showBasePrompt ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                AI에게 전달되는 기본 지침 보기
              </button>
              {showBasePrompt && (
                <pre className="whitespace-pre-wrap text-xs leading-relaxed text-on-surface-variant bg-surface-container-low rounded-2xl p-4 font-sans">
                  {MATERIAL_REORG_PROMPTS[mode]}
                </pre>
              )}
              <div>
                <p className="text-xs font-black text-on-surface-variant mb-1.5">추가로 반영하고 싶은 요청사항 (선택)</p>
                <textarea
                  value={userInstruction}
                  onChange={e => { setUserInstruction(e.target.value); setValidationWarning(null); }}
                  placeholder="예: 중학생 눈높이로 쉽게 풀어줘"
                  rows={3}
                  className="w-full px-3 py-2.5 bg-white rounded-xl border border-surface-container text-sm focus:outline-none focus:border-primary/40 resize-none"
                />
              </div>
              {validationWarning && (
                <div className="flex items-start gap-2 px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <div className="text-xs font-bold leading-relaxed space-y-1">
                    <p>{validationWarning.message}</p>
                    {validationWarning.guide && (
                      <p className="text-amber-700">💡 {validationWarning.guide}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 'loading' && (
            <div className="flex flex-col items-center py-16 gap-3">
              <Loader2 size={28} className="animate-spin text-primary" />
              <p className="text-sm font-bold text-on-surface-variant">AI가 정리하는 중입니다...</p>
            </div>
          )}

          {step === 'preview' && (
            <>
              {feedback && (
                <div className="flex items-start gap-2 px-4 py-3 mb-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <div className="text-xs font-bold leading-relaxed whitespace-pre-line">{feedback}</div>
                </div>
              )}
              <div className="max-h-[50vh] overflow-auto">
                <ReactMarkdown components={mdComponents} remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw]}>{result}</ReactMarkdown>
              </div>
            </>
          )}

          {step === 'error' && (
            <div className="flex flex-col items-center py-12 gap-3 text-center">
              <AlertCircle size={32} className="text-red-400" />
              <p className="text-sm font-bold text-on-surface-variant">{errorMessage}</p>
            </div>
          )}
        </div>

        {/* 하단 액션 */}
        {step !== 'loading' && (
          <div className="flex items-center gap-2 px-5 py-4 border-t border-surface-container bg-surface-container-low/50 shrink-0">
            {step === 'configure' && (
              <>
                <button
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl font-bold text-sm text-on-surface-variant hover:bg-surface-container transition-colors"
                >
                  취소
                </button>
                <div className="flex-1" />
                <AiCreditCost feature="material_reorganize" />
                <button
                  onClick={handleGenerate}
                  disabled={validating}
                  className="flex items-center gap-2 px-6 py-2.5 btn-gradient rounded-xl font-black text-sm text-white shadow-lg hover:scale-[1.02] active:scale-95 disabled:opacity-60 disabled:hover:scale-100 transition-all"
                >
                  {validating
                    ? <><Loader2 size={15} className="animate-spin" /> 요청사항 확인 중...</>
                    : <><Sparkles size={15} /> 정리 시작</>}
                </button>
              </>
            )}
            {step === 'preview' && (
              <>
                <button
                  onClick={() => { setFeedback(null); setStep('configure'); }}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-sm text-on-surface-variant hover:bg-surface-container transition-colors"
                >
                  <RotateCcw size={14} /> 다시 요청
                </button>
                <div className="flex-1" />
                <button
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl font-bold text-sm text-on-surface-variant hover:bg-surface-container transition-colors"
                >
                  취소
                </button>
                <button
                  onClick={() => onApply(result, mode)}
                  className="flex items-center gap-2 px-6 py-2.5 btn-gradient rounded-xl font-black text-sm text-white shadow-lg hover:scale-[1.02] active:scale-95 transition-all"
                >
                  <Save size={15} /> 적용
                </button>
              </>
            )}
            {step === 'error' && (
              <>
                <div className="flex-1" />
                <button
                  onClick={() => setStep('configure')}
                  className="px-4 py-2 rounded-xl font-bold text-sm text-on-surface-variant hover:bg-surface-container transition-colors"
                >
                  뒤로
                </button>
                <button
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl font-black text-sm text-white bg-red-400 hover:bg-red-500 transition-colors"
                >
                  닫기
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

// ── 오탈자 검수 모달 ──────────────────────────────────────────────────────
// AI로 정리(재구성)와 달리 문서 구조를 바꾸지 않고, 맞춤법·띄어쓰기·오탈자만 짚어 목록으로 보여준다.
// 선생님이 항목별로 골라서 적용하면 그 부분만 원문에 find&replace로 반영된다.
type ProofreadStep = 'idle' | 'loading' | 'result' | 'error';

const ProofreadModal = ({
  rawContent,
  classId,
  onApply,
  onClose,
}: {
  rawContent: string;
  classId?: string;
  onApply: (newContent: string) => void;
  onClose: () => void;
}) => {
  const [step, setStep] = useState<ProofreadStep>('idle');
  const [issues, setIssues] = useState<ProofreadIssue[]>([]);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    (async () => {
      setStep('loading');
      try {
        const found = await proofreadMaterialContent(rawContent, classId);
        setIssues(found);
        setChecked(new Set(found.map((_, i) => i)));
        setStep('result');
      } catch (err: any) {
        setErrorMessage(
          err?.message === 'AI_LIMIT_EXCEEDED'
            ? '이번 달 AI 크레딧을 모두 사용했어요. 다음 달 1일에 새로 채워져요.'
            : (err?.message || '오탈자 검수 중 오류가 발생했습니다.')
        );
        setStep('error');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (i: number) => {
    setChecked(prev => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i); else next.add(i);
      return next;
    });
  };

  const handleApply = () => {
    let next = rawContent;
    issues.forEach((issue, i) => {
      if (checked.has(i)) next = next.replace(issue.original, issue.corrected);
    });
    onApply(next);
  };

  return createPortal(
    <div className="fixed inset-0 z-[9995] flex items-center justify-center bg-black/40 px-4" onClick={step === 'loading' ? undefined : onClose}>
      <div
        className="bg-white rounded-3xl shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 py-4 border-b border-surface-container shrink-0">
          <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <SpellCheck2 size={15} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-black text-sm text-on-surface">오탈자 검수</p>
            <p className="text-xs text-on-surface-variant mt-0.5">
              {step === 'loading' && 'AI가 맞춤법·오탈자를 찾는 중입니다...'}
              {step === 'result' && (issues.length > 0 ? `${issues.length}건을 찾았어요. 적용할 항목을 고르세요.` : '틀린 곳을 찾지 못했어요.')}
              {step === 'error' && '오류가 발생했습니다'}
            </p>
          </div>
          {step !== 'loading' && (
            <button onClick={onClose} className="p-1.5 rounded-xl hover:bg-surface-container transition-colors text-on-surface-variant shrink-0">
              <XIcon size={16} />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {step === 'loading' && (
            <div className="flex flex-col items-center py-16 gap-3">
              <Loader2 size={28} className="animate-spin text-primary" />
              <p className="text-sm font-bold text-on-surface-variant">문서를 꼼꼼히 읽는 중이에요...</p>
            </div>
          )}

          {step === 'result' && issues.length === 0 && (
            <div className="flex flex-col items-center py-12 gap-2 text-center">
              <Check size={28} className="text-emerald-500" />
              <p className="text-sm font-bold text-on-surface-variant">맞춤법·오탈자가 발견되지 않았어요.</p>
            </div>
          )}

          {step === 'result' && issues.length > 0 && (
            <div className="space-y-2">
              {issues.map((issue, i) => (
                <label
                  key={i}
                  className={`flex items-start gap-3 p-3 rounded-2xl border cursor-pointer transition-colors ${checked.has(i) ? 'border-primary/30 bg-primary/5' : 'border-surface-container bg-surface-container-low/50'}`}
                >
                  <input
                    type="checkbox"
                    checked={checked.has(i)}
                    onChange={() => toggle(i)}
                    className="mt-1 accent-primary shrink-0"
                  />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="leading-relaxed">
                      <span className="line-through text-on-surface-variant">{issue.original}</span>
                      {' → '}
                      <span className="font-black text-primary">{issue.corrected}</span>
                    </p>
                    <p className="text-xs text-on-surface-variant mt-1">{issue.reason}</p>
                  </div>
                </label>
              ))}
            </div>
          )}

          {step === 'error' && (
            <div className="flex flex-col items-center py-12 gap-3 text-center">
              <AlertCircle size={32} className="text-red-400" />
              <p className="text-sm font-bold text-on-surface-variant">{errorMessage}</p>
            </div>
          )}
        </div>

        {step !== 'loading' && (
          <div className="flex items-center gap-2 px-5 py-4 border-t border-surface-container bg-surface-container-low/50 shrink-0">
            <div className="flex-1" />
            {step === 'result' && issues.length > 0 && (
              <>
                <button onClick={onClose} className="px-4 py-2 rounded-xl font-bold text-sm text-on-surface-variant hover:bg-surface-container transition-colors">
                  취소
                </button>
                <button
                  onClick={handleApply}
                  disabled={checked.size === 0}
                  className="flex items-center gap-2 px-6 py-2.5 btn-gradient rounded-xl font-black text-sm text-white shadow-lg hover:scale-[1.02] active:scale-95 disabled:opacity-40 disabled:hover:scale-100 transition-all"
                >
                  <Save size={15} /> 선택한 {checked.size}건 적용
                </button>
              </>
            )}
            {(step === 'result' && issues.length === 0) || step === 'error' ? (
              <button onClick={onClose} className="px-4 py-2 rounded-xl font-black text-sm text-white bg-primary hover:opacity-90 transition-colors">
                닫기
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

// ── PDF 표지 설정 모달 ────────────────────────────────────────────────────
const CoverPickerModal = ({
  title,
  subtitle,
  classId,
  coverImageUrl,
  coverSource,
  uploading,
  onUpload,
  onUseTemplate,
  onRemoveImage,
  onPickExisting,
  teacherId,
  excludeMaterialId,
  onClose,
}: {
  title: string;
  subtitle?: string | null;
  classId?: string;
  coverImageUrl: string | null;
  coverSource: 'template' | 'upload';
  uploading: boolean;
  onUpload: (file: File) => void;
  onUseTemplate: () => void;
  onRemoveImage: () => void;
  onPickExisting: (url: string) => void;
  teacherId?: string;
  excludeMaterialId?: string;
  onClose: () => void;
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewImageUrl = coverSource === 'upload' ? coverImageUrl : null;

  // 내가 다른 자료에 이미 올려 둔 표지 이미지 목록 (같은 주소는 한 번만, 최근 순 최대 24개)
  const [pastCovers, setPastCovers] = useState<string[]>([]);
  const [pastLoading, setPastLoading] = useState(false);
  useEffect(() => {
    if (!teacherId) return;
    let cancelled = false;
    setPastLoading(true);
    (async () => {
      let q = supabase
        .from('class_materials')
        .select('cover_image_url')
        .eq('teacher_id', teacherId)
        .eq('cover_source', 'upload')
        .not('cover_image_url', 'is', null)
        .order('updated_at', { ascending: false })
        .limit(200);
      if (excludeMaterialId) q = q.neq('id', excludeMaterialId);
      const { data } = await q;
      if (cancelled) return;
      const seen = new Set<string>();
      const urls: string[] = [];
      (data ?? []).forEach((r: any) => {
        const u = r.cover_image_url as string | null;
        if (u && !seen.has(u)) { seen.add(u); urls.push(u); }
      });
      // 같은 이미지를 여러 번 올리면 파일 이름만 다른 사본이 생기므로, 파일 크기가 같으면 같은 이미지로 보고 하나만 남긴다
      const cand = urls.slice(0, 60);
      const sizes = await Promise.all(cand.map(async (u) => {
        try {
          const res = await fetch(u, { method: 'HEAD' });
          return res.headers.get('content-length');
        } catch { return null; }
      }));
      if (cancelled) return;
      const seenSize = new Set<string>();
      const unique = cand.filter((_, i) => {
        const sz = sizes[i];
        if (!sz) return true;
        if (seenSize.has(sz)) return false;
        seenSize.add(sz);
        return true;
      });
      setPastCovers(unique.slice(0, 24));
      setPastLoading(false);
    })();
    return () => { cancelled = true; };
  }, [teacherId, excludeMaterialId]);

  const [promptSuggestions, setPromptSuggestions] = useState<string[]>([]);
  const [generatingPrompts, setGeneratingPrompts] = useState(false);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const handleGeneratePrompts = async () => {
    setGeneratingPrompts(true);
    setPromptError(null);
    try {
      const suggestions = await generateCoverPromptSuggestions(title, subtitle, classId);
      setPromptSuggestions(suggestions);
    } catch (err: any) {
      setPromptError(
        err?.message === 'AI_LIMIT_EXCEEDED'
          ? '이번 달 AI 크레딧을 모두 사용했어요. 다음 달 1일에 새로 채워져요.'
          : (err?.message || 'AI 프롬프트 생성 중 오류가 발생했습니다.')
      );
    } finally {
      setGeneratingPrompts(false);
    }
  };

  const handleCopyPrompt = (text: string, index: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(i => (i === index ? null : i)), 1500);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9995] flex items-center justify-center bg-black/40 px-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 py-4 border-b border-surface-container">
          <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <ImageIcon size={15} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-black text-sm text-on-surface">PDF 표지 설정</p>
            <p className="text-xs text-on-surface-variant mt-0.5">다운로드 시 맨 앞에 자동으로 붙습니다</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-surface-container transition-colors">
            <XIcon size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="w-full aspect-[210/297] max-h-72 mx-auto rounded-2xl overflow-hidden border border-surface-container">
            <MaterialCoverPage
              title={title || '(제목 없음)'}
              subtitle={subtitle}
              dateLabel={new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' })}
              imageUrl={previewImageUrl}
            />
          </div>

          <div className="flex gap-2">
            <button
              onClick={onUseTemplate}
              className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl font-black text-xs transition-colors border ${
                coverSource === 'template'
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface-container text-on-surface-variant border-surface-container hover:bg-surface-container-low'
              }`}
            >
              <Sparkles size={12} /> 기본 템플릿
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              {...plainDrop(files => onUpload(files[0]), { accept: 'image/*', disabled: uploading })}
              className={`data-[over=true]:ring-2 data-[over=true]:ring-primary flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl font-black text-xs transition-colors border disabled:opacity-50 ${
                coverSource === 'upload'
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface-container text-on-surface-variant border-surface-container hover:bg-surface-container-low'
              }`}
            >
              {uploading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
              {uploading ? '업로드 중...' : '이미지 업로드 · 끌어다 놓기'}
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={e => {
              const file = e.target.files?.[0];
              if (file) onUpload(file);
              e.target.value = '';
            }}
          />
          {coverSource === 'upload' && coverImageUrl && (
            <button
              onClick={onRemoveImage}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl font-bold text-xs text-red-500 hover:bg-red-50 transition-colors"
            >
              <Trash2 size={12} /> 업로드한 이미지 삭제하고 기본 템플릿으로
            </button>
          )}

          {(pastLoading || pastCovers.length > 0) && (
            <div className="pt-1 border-t border-surface-container">
              <p className="text-xs font-black text-on-surface mt-3 mb-2">이미 올린 표지에서 고르기</p>
              {pastLoading ? (
                <p className="text-[11px] text-on-surface-variant flex items-center gap-1.5">
                  <Loader2 size={12} className="animate-spin" /> 이전 표지를 불러오는 중...
                </p>
              ) : (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {pastCovers.map(url => {
                    const selected = coverSource === 'upload' && coverImageUrl === url;
                    return (
                      <button
                        key={url}
                        type="button"
                        onClick={() => onPickExisting(url)}
                        title="이 이미지를 표지로 쓰기"
                        className={`relative shrink-0 w-16 aspect-[210/297] rounded-lg overflow-hidden border-2 transition-colors ${
                          selected ? 'border-primary' : 'border-surface-container hover:border-primary/50'
                        }`}
                      >
                        <img src={url} alt="" loading="lazy" className="w-full h-full object-cover" />
                        {selected && (
                          <span className="absolute inset-0 bg-primary/30 flex items-center justify-center">
                            <Check size={18} className="text-white" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="pt-1 border-t border-surface-container">
            <AiCreditCost feature="cover_prompt_suggest" />
            <button
              onClick={handleGeneratePrompts}
              disabled={generatingPrompts}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 mt-3 rounded-xl font-black text-xs text-primary bg-primary/10 hover:bg-primary/15 transition-colors disabled:opacity-50"
            >
              {generatingPrompts ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
              {generatingPrompts ? 'AI가 표지 프롬프트를 만드는 중...' : 'AI로 표지 이미지 프롬프트 제안받기'}
            </button>
            <p className="text-[11px] text-on-surface-variant mt-1.5 leading-relaxed">
              이미지를 바로 만들어주진 않아요. 아래 문구를 복사해 이미지 생성 도구에 붙여넣으세요.
            </p>

            {promptError && (
              <p className="text-xs font-bold text-red-500 mt-2">{promptError}</p>
            )}

            {promptSuggestions.length > 0 && (
              <div className="space-y-2 mt-3">
                {promptSuggestions.map((s, i) => (
                  <div key={i} className="flex items-start gap-2 bg-surface-container-low rounded-xl p-3">
                    <p className="flex-1 text-xs text-on-surface leading-relaxed">{s}</p>
                    <button
                      onClick={() => handleCopyPrompt(s, i)}
                      className="shrink-0 p-1.5 rounded-lg hover:bg-surface-container transition-colors text-on-surface-variant"
                      title="복사"
                    >
                      {copiedIndex === i ? <Check size={13} className="text-green-600" /> : <Copy size={13} />}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

const FREE_MATERIAL_LIMIT = 5;

// 자료 쓰는 화면 도움말 (보기 전용, 처음 한 번 자동 + 헤더 ? 버튼으로 다시 보기)
const EDITOR_SCREENS: Record<string, StudentScreenStep> = {
  edit: {
    target: 'me-title',
    title: '① 자료 제목을 써요',
    lead: '별표(*)가 붙은 이 칸은 꼭 써야 저장돼요. 학생에게 보이는 자료 이름이에요.',
    more: [
      {
        target: 'me-editor',
        title: '② 본문을 써요',
        lead: '여기에 수업 내용을 직접 써요. 빈 줄에서 / (슬래시)를 누르고 이름을 이어 쓰면 넣을 수 있는 것들이 나와요.',
        points: [
          '/제목, /번호, /표처럼 이름을 쓰면 목록이 걸러져요. 방향키로 고르고 Enter를 눌러요.',
          '토글(접고 펴기)·콜아웃(강조 상자)·구분선·영상 넣기도 같은 방법이에요.',
          '"학생 입력 · 메모 표"를 고르면 학생이 화면에서 직접 적는 빈칸이 생겨요.',
          '글자를 굵게·색깔로 바꾸려면 글자를 고른 뒤 위쪽 도구줄을 눌러요.',
        ],
      },
      {
        target: 'me-tools',
        title: '③ AI 도구로 다듬어요',
        lead: '내용을 쓴 뒤에 쓸 수 있어요. 내용이 없으면 버튼이 꺼져 있어요.',
        points: [
          'AI로 정리: 쓴 글을 학습 가이드나 발표 슬라이드 모양으로 나눠 다듬어요. 결과는 정리 히스토리에서 다시 볼 수 있어요.',
          '오탈자 검수: 내용은 바꾸지 않고 맞춤법·띄어쓰기만 짚어 줘요.',
        ],
      },
      {
        target: 'me-preview',
        title: '④ 학생 화면으로 미리 봐요',
        lead: '"미리보기"를 누르면 학생이 보는 모양 그대로 전체화면으로 열려요. 저장 전에 한 번 확인해 보세요.',
      },
      {
        target: 'me-bottom',
        title: '⑤ 공개하고 저장해요',
        lead: '왼쪽 버튼으로 학생에게 공개할지 정하고, 오른쪽 "수정 완료(저장)"로 마무리해요.',
        points: [
          '"비공개"일 때는 학생이 수업 자료 탭에서 볼 수 없어요.',
          '쓰는 동안 자동 저장되지만, 마지막에 "수정 완료"를 눌러야 확실해요.',
          '내 버전은 내 반 학생에게만 보이고, 원본은 그대로 남아요.',
        ],
        missing: '이 칸은 자료 쓰기 화면 맨 아래에 있어요. 아래로 내려 보세요.',
      },
    ],
  },
};

const LIST_SCREENS: Record<string, StudentScreenStep> = {
  pick: {
    target: 'me-class-select',
    title: '먼저 어느 반의 자료인지 골라요',
    lead: '여기를 누르면 내 반 목록이 나와요. 반을 고르면 그 반의 수업 자료가 아래에 보여요.',
    points: [
      '처음 화면이 "내 자료함"이에요. 반을 고르지 않고 바로 새 자료를 쓰면 되고, 여러 반에 같이 쓸 자료가 여기 모여요.',
      '프로젝트로 배정받은 반은 원본을 고칠 수 없고, "내 버전"만 고칠 수 있어요.',
    ],
  },
  list: {
    target: 'me-class-select',
    title: '① 어느 반 자료인지 골라요',
    lead: '지금 보고 있는 반이 여기에 적혀 있어요. 눌러서 다른 반으로 바꿀 수 있어요.',
    more: [
      {
        target: 'me-library-btn',
        title: '② 내 자료함',
        lead: '반 구분 없이 쓸 자료를 모아 두는 보관함이에요. 여기서 만든 자료는 나중에 원하는 반에 연결해서 쓸 수 있어요.',
        points: [
          '카드의 지구본 버튼: 반을 골라 그 반 학생에게 바로 공개해요.',
          '카드의 연결(사슬) 버튼: 비공개 복사본으로 반에 붙여요.',
        ],
      },
      {
        target: 'me-new-btn',
        title: '③ 새 자료를 써요',
        lead: '눌러서 빈 자료 쓰기 화면으로 가요. 제목과 본문을 쓰고 저장하면 이 목록에 카드로 생겨요.',
        missing: '이 반은 프로젝트로 배정받은 반이라 새 자료는 만들 수 없어요. 아래 카드의 "내 버전"만 고칠 수 있어요.',
      },
      {
        target: 'me-ai-btn',
        title: '④ AI와 아이디어로 만들어요',
        lead: '아이디어만 말하면 AI가 자료 초안을 만들어 줘요. 초안은 쓰기 화면에서 마음대로 고칠 수 있어요.',
      },
      {
        target: 'me-card-actions',
        title: '⑤ 자료 카드로 관리해요',
        lead: '카드를 누르면 쓰기 화면이 열려요. 카드 아래 작은 버튼들(지금 표시된 줄)로 바로 관리할 수 있어요.',
        points: [
          '자물쇠/지구본: 학생에게 공개할지 비공개로 둘지 바꿔요.',
          '복사: 다른 주차로 복사해요. 폴더 모양: 폴더로 옮겨요.',
          '연필: 수정. 휴지통: 삭제(되돌릴 수 없어요).',
          '"학생 답변": 학생이 자료에 직접 적은 답을 모아 봐요.',
          '"프로젝트 자료 · 내 버전" 표시는 원본을 내 수업에 맞게 고친 자료예요.',
        ],
        missing: '아직 이 반에는 자료가 없어요. "새 자료 작성"으로 첫 자료를 만들어 보세요.',
      },
    ],
  },
};

const MaterialEditor = () => {
  const [editorHelpSignal, setEditorHelpSignal] = useState(0);
  const [listHelpSignal, setListHelpSignal] = useState(0);
  const { user, profile } = useAuth();
  const { limitToastMessage, showLimitToast } = useLimitToast();
  const { actionToastMessage, showActionToast } = useActionToast();
  const location = useLocation();
  const navigate = useNavigate();
  // 아이디어 기록(나의 노트)에서 "수업 자료로 만들기"로 넘어온 초안 — 첫 자동저장 완료 시 원본 노트에 연결 기록
  const pendingDraftNoteIdRef = useRef<string | null>(null);
  const draftHandledRef = useRef(false);
  const draftMaterialsHandledRef = useRef(false);
  const openMaterialHandledRef = useRef(false);
  // 아이디어 기록의 "참고할 만한 자료" 패널을 통해 이 자료로 넘어온 경우 — 에디터 상단에 돌아가기 링크를 보여준다
  const [cameFromIdeaRecord, setCameFromIdeaRecord] = useState(false);
  // 계획서 → 수업 자료 초안 생성 시 함께 받은 "이어서 확장하면 좋을 방향" 가이드 — 언제든 다시 열어볼 수 있게 유지
  const [expansionGuide, setExpansionGuide] = useState<string[] | null>(null);
  const [showExpansionGuide, setShowExpansionGuide] = useState(false);

  // 클래스
  const [classes, setClasses] = useState<any[]>([]);
  const [selectedClass, setSelectedClass] = useState<any>(null);
  const unit = toUnitLabel(selectedClass?.unit_label);
  const [classDropdownOpen, setClassDropdownOpen] = useState(false);
  // 공통 자료함 — 클래스 선택 없이 만들어두고 나중에 원하는 클래스에 연결
  // 첫 화면은 클래스 선택 없이 바로 "내 자료함"(원본 보관함) — 거기서 바로 새 자료를 쓴다
  const [libraryMode, setLibraryMode] = useState(true);
  const [linkingMaterial, setLinkingMaterial] = useState<Material | null>(null);
  // 공통 자료함 자료가 "어디에 쓰이는지" (학교 프로젝트 주차 계획 + 클래스에 만든 복사본)
  type MaterialUsage = { projects: string[]; classes: string[] };
  const [usageMap, setUsageMap] = useState<Record<string, MaterialUsage>>({});
  const [usageFilter, setUsageFilter] = useState<'all' | 'project' | 'class' | 'none'>('all');
  const [searchText, setSearchText] = useState('');
  const [sortMode, setSortMode] = useState<'week' | 'recent'>('week');

  // 자료 목록
  const [materials, setMaterials] = useState<Material[]>([]);
  const [materialsLoading, setMaterialsLoading] = useState(false);

  // 폴더 — 클래스별 또는 공통 자료함별로 자료를 정리
  const [folders, setFolders] = useState<MaterialFolder[]>([]);
  // 'all' = 전체, null = 미분류, 그 외 = 특정 폴더 id
  const [activeFolderId, setActiveFolderId] = useState<'all' | 'unfiled' | string | null>('all');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  // 이름 입력칸을 어느 쪽(왼쪽 폴더 목록/가운데 카드)에서 띄울지. 둘이 동시에 뜨면 서로 포커스를 뺏어 닫히므로 한쪽만 띄운다
  const [renamingFolderWhere, setRenamingFolderWhere] = useState<'tree' | 'grid'>('grid');
  const [renamingFolderName, setRenamingFolderName] = useState('');
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const isCreatingFolderRef = useRef(false);
  const [moveMenuFor, setMoveMenuFor] = useState<string | null>(null);
  // 여러 자료 한 번에 옮기기: 선택 모드, 체크한 자료, 아래 막대의 폴더 목록
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);
  const [moreOpenFor, setMoreOpenFor] = useState<string | null>(null);
  const [deleteFolderConfirmId, setDeleteFolderConfirmId] = useState<string | null>(null);
  // 파인더식 폴더 트리: 펼친 폴더, 끌어서 옮기는 중인 항목, 놓을 자리 강조, 모바일 폴더 서랍
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const dragItemRef = useRef<{ kind: 'material' | 'folder'; id: string } | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null | 'root'>(null);
  const [folderDrawerOpen, setFolderDrawerOpen] = useState(false);

  // 에디터 열림 여부
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('material-editor-open', { detail: isEditorOpen }));
    return () => { window.dispatchEvent(new CustomEvent('material-editor-open', { detail: false })); };
  }, [isEditorOpen]);
  const [editingMaterial, setEditingMaterial] = useState<Material | null>(null);

  // 폼 필드
  const [title, setTitle] = useState('');
  const [weekNumber, setWeekNumber] = useState(1);
  const [content, setContent] = useState('');
  const [viewerStyle, setViewerStyle] = useState<ViewerStyle>('default');
  const [aiIdeaModalOpen, setAiIdeaModalOpen] = useState(false);
  const [aiIdeaText, setAiIdeaText] = useState('');
  const [aiWizardOpen, setAiWizardOpen] = useState(false);
  const [isPublished, setIsPublished] = useState(false);
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(null);
  const [coverSource, setCoverSource] = useState<'template' | 'upload'>('template');
  const [showCoverModal, setShowCoverModal] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  // 자료와 연결할 외부 체험 활동 앱 링크들 (예: AIServiceHub 앱) — 학생 화면에 "체험해보기" 버튼으로 표시됨
  // 자료 목록 보기 방식 (카드 / 리스트) — 브라우저에 기억
  const [viewLayout, setViewLayout] = useState<'card' | 'list'>(() => {
    try { return localStorage.getItem('materialEditorLayout') === 'list' ? 'list' : 'card'; } catch { return 'card'; }
  });
  const changeViewLayout = (v: 'card' | 'list') => {
    setViewLayout(v);
    try { localStorage.setItem('materialEditorLayout', v); } catch { /* 저장 실패해도 화면은 정상 */ }
  };
  const [activityLinks, setActivityLinks] = useState<ActivityLink[]>([]);
  const [showAiServicePicker, setShowAiServicePicker] = useState(false);
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [attachments, setAttachments] = useState<MaterialAttachment[]>([]);
  const [attachUploading, setAttachUploading] = useState(false);
  const attachInputRef = useRef<HTMLInputElement>(null);

  // 수업 첨부파일 업로드 — 클래스에 연결할 때 같은 파일을 그대로 가리키므로 다시 올릴 필요가 없다
  const handleUploadAttachments = async (files: FileList | File[] | null) => {
    if (!user || !files || files.length === 0) return;
    const picked = Array.from(files);
    if (picked.some(f => f.size > 50 * 1024 * 1024)) {
      appToast('파일 크기는 50MB 이하여야 합니다.');
      return;
    }
    setAttachUploading(true);
    const added: MaterialAttachment[] = [];
    try {
      for (const file of picked) {
        const ext = file.name.includes('.') ? file.name.split('.').pop() : '';
        const path = `material-attachments/${user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext ? `.${ext}` : ''}`;
        const { error } = await supabase.storage.from('student-attachments').upload(path, file);
        if (error) throw toStorageUploadError(error);
        added.push({ name: file.name, path, size: file.size });
      }
    } catch (err: any) {
      appToast(isStorageQuotaError(err)
        ? '저장 용량을 초과했어요. 안 쓰는 파일을 정리하거나 플랜을 확인해주세요.'
        : `첨부파일 업로드 중 오류가 발생했습니다.\n${err?.message || JSON.stringify(err)}`);
    } finally {
      if (added.length > 0) setAttachments(prev => [...prev, ...added]);
      setAttachUploading(false);
      if (attachInputRef.current) attachInputRef.current.value = '';
    }
  };

  // UI 상태
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  // 에디터를 열 때(신규/수정 진입) 폼 필드가 초기값으로 세팅되면서 발생하는 최초 1회 변경은
  // 자동저장 대상이 아니므로 건너뛰기 위한 플래그
  const autosaveSkipRef = useRef(true);
  // 대기 중인 자동저장 타이머 / 이번 편집 중 자동저장이 한 번이라도 서버에 반영됐는지 (목록 새로고침 판단용)
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSavedRef = useRef(false);
  // 아직 한 번도 저장되지 않은 새 자료를 생성하는 insert가 수동 저장/자동 저장에서 동시에
  // 일어나면(예: 자동저장 debounce가 막 돌 때 사용자가 저장 버튼을 누른 경우) 같은 내용이
  // 두 번 insert돼 중복 자료가 생긴다. 진행 중인 생성 Promise를 공유해 insert가 한 번만 나가도록 막는다.
  const creatingMaterialPromiseRef = useRef<Promise<Material> | null>(null);

  const [presentingMaterial, setPresentingMaterial] = useState<Material | null>(null);
  // 발표 모드에서 "저장" 시 어디에 반영할지 (원본 draft / 특정 AI 버전 / DB 직접 저장 등 호출부마다 다름)
  const [presentingOnSave, setPresentingOnSave] = useState<((newContent: string) => void) | null>(null);
  const closePresenting = () => { setPresentingMaterial(null); setPresentingOnSave(null); };
  const [slideModeMaterial, setSlideModeMaterial] = useState<{ title: string; content: string; coverImageUrl: string | null; activity_urls?: ActivityLink[]; attachments?: MaterialAttachment[] } | null>(null);
  const [fullscreenPreview, setFullscreenPreview] = useState<{ title: string; content: string; links?: ActivityLink[]; attachments?: MaterialAttachment[]; viewerStyle?: ViewerStyle; answersSource?: Material | null } | null>(null);
  const [answersMaterial, setAnswersMaterial] = useState<Material | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showAiReorganize, setShowAiReorganize] = useState(false);
  const [showProofread, setShowProofread] = useState(false);
  const [showLessonPlan, setShowLessonPlan] = useState(false);
  const [aiVersions, setAiVersions] = useState<AiVersion[]>([]);
  // 학습 계획서 → "수업 자료 만들기"로 넘어온 자료인지. 이 경우 내용이 이미 AI가 한 번 정리해서 만든 것이라
  // "AI로 정리 → 학습 가이드" 모드는 기본으로 숨긴다(직접 쓴 자료는 그대로 노출).
  const [fromLessonPlan, setFromLessonPlan] = useState(false);
  // 수업 계획서에서 "가이드 만든 뒤 슬라이드도"로 넘어온 경우 — 슬라이드를 이어서 만들 재료
  const [thenSlide, setThenSlide] = useState<{ title: string; content: string; classId: string | null } | null>(null);
  const [returnToPlanId, setReturnToPlanId] = useState<string | null>(null);
  // 이 자료가 계획서에서 만들어졌는데 그 계획서로 만든 슬라이드가 아직 없으면 [슬라이드 만들기]를 계속 보여준다
  const [needsSlideForPlanId, setNeedsSlideForPlanId] = useState<string | null>(null);
  useEffect(() => {
    const planId = editingMaterial?.source_lesson_plan_id ?? null;
    if (!planId) { setNeedsSlideForPlanId(null); return; }
    let cancelled = false;
    supabase.from('slide_decks').select('id', { count: 'exact', head: true }).eq('source_lesson_plan_id', planId)
      .then(({ count, error }) => { if (!cancelled) setNeedsSlideForPlanId(!error && (count ?? 0) === 0 ? planId : null); });
    return () => { cancelled = true; };
  }, [editingMaterial?.id, editingMaterial?.source_lesson_plan_id]);
  const [showVersionMenu, setShowVersionMenu] = useState(false);
  // 목록 화면에서 자료별로 "원본" 또는 AI 정리 버전 중 어떤 걸 보고 있는지 (null = 원본)
  const [selectedVersionId, setSelectedVersionId] = useState<Record<string, string | null>>({});
  const [versionMenuFor, setVersionMenuFor] = useState<string | null>(null);

  const getActiveVersion = (material: Material): { content: string; label: string } => {
    const selId = selectedVersionId[material.id];
    const v = selId ? material.ai_versions?.find(v => v.id === selId) : undefined;
    return v ? { content: v.content, label: v.label } : { content: material.content, label: '원본' };
  };

  useEffect(() => {
    if (user) fetchClasses();
    if (user && !isDemoTeacher(user)) { fetchLibraryMaterials(); fetchFolders(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const fetchClasses = async () => {
    const { data } = await supabase
      .from('classes')
      .select('id, name, subject, class_type, weekly_plan, parent_class_id, school_project_id, assigned_teacher_id, unit_label')
      .eq('teacher_id', user!.id)
      .eq('is_archived', false)
      .order('created_at', { ascending: false });
    // 학교 프로젝트에서 배정받은 하위 반도 함께 보여준다 ("프로젝트 자료 · 내 버전" 편집용)
    const { data: assigned } = await supabase
      .from('classes')
      .select('id, name, subject, class_type, weekly_plan, parent_class_id, unit_label')
      .eq('assigned_teacher_id', user!.id)
      .not('parent_class_id', 'is', null)
      .eq('is_archived', false)
      .order('created_at', { ascending: false });
    // 학교 프로젝트용 반(예: "○○학교 (전체)")은 담당자의 내 반이 아니므로 목록에서 뺀다
    const merged: any[] = [...filterMyTeachingClasses(data ?? [], user!.id)];
    (assigned ?? []).forEach(c => { if (!merged.some(x => x.id === c.id)) merged.push({ ...c, _assignedOnly: true }); });
    // 체험 계정은 여러 방문자가 함께 쓰므로 내 체험 학급만 보여주고 바로 선택해 둔다
    if (isDemoTeacher(user)) {
      const demoId = getDemoClassId();
      const mine = merged.filter(c => c.id === demoId);
      if (mine.length > 0) {
        setClasses(mine);
        setSelectedClass(mine[0]);
        setLibraryMode(false);
        fetchMaterials(mine[0].id);
        fetchFolders(mine[0].id);
      }
      return;
    }
    if (merged.length > 0) setClasses(merged);
  };

  const fetchMaterials = async (classId: string) => {
    setMaterialsLoading(true);
    try {
      const { data } = await supabase
        .from('class_materials')
        .select('*')
        .eq('class_id', classId)
        .order('week_number', { ascending: true });

      if (data && data.length > 0) {
        // 열람 수 집계
        const { data: viewData } = await supabase
          .from('student_material_views')
          .select('material_id')
          .in('material_id', data.map(m => m.id));

        const viewCounts: Record<string, number> = {};
        viewData?.forEach(v => {
          viewCounts[v.material_id] = (viewCounts[v.material_id] || 0) + 1;
        });

        setMaterials(data.map(m => ({ ...m, view_count: viewCounts[m.id] || 0 })));
      } else {
        setMaterials(data || []);
      }
    } finally {
      setMaterialsLoading(false);
    }
  };

  const fetchLibraryMaterials = async () => {
    setMaterialsLoading(true);
    try {
      const { data } = await supabase
        .from('class_materials')
        .select('*')
        .is('class_id', null)
        .eq('teacher_id', user!.id)
        .order('created_at', { ascending: false });
      setMaterials(data ?? []);
      fetchUsage((data ?? []).map((m: any) => m.id));
    } finally {
      setMaterialsLoading(false);
    }
  };

  // 자료마다 "학교 프로젝트 주차에 연결된 곳"과 "클래스에 복사해 둔 곳"을 모아 꼬리표로 보여준다
  const fetchUsage = async (materialIds: string[]) => {
    if (materialIds.length === 0) { setUsageMap({}); return; }
    try {
      const [clsRes, copyRes] = await Promise.all([
        supabase.from('classes')
          .select('id, name, parent_class_id, school_project_id, weekly_plan')
          .or(`teacher_id.eq.${user!.id},assigned_teacher_id.eq.${user!.id}`)
          .eq('is_archived', false),
        supabase.from('class_materials')
          .select('source_material_id, class_id, classes(name)')
          .in('source_material_id', materialIds),
      ]);
      const ids = new Set(materialIds);
      const map: Record<string, { projects: Set<string>; classes: Set<string> }> = {};
      const slot = (id: string) => (map[id] ??= { projects: new Set(), classes: new Set() });
      ((clsRes.data ?? []) as any[]).forEach(c => {
        const isProject = !!(c.school_project_id || c.parent_class_id);
        (Array.isArray(c.weekly_plan) ? c.weekly_plan : []).forEach((p: any) => {
          if (!p?.material_id || !ids.has(p.material_id)) return;
          if (isProject) slot(p.material_id).projects.add(c.school_project_id || c.parent_class_id || c.id);
          else slot(p.material_id).classes.add(c.name || c.id);
        });
      });
      ((copyRes.data ?? []) as any[]).forEach(r => {
        if (r.source_material_id && ids.has(r.source_material_id)) {
          slot(r.source_material_id).classes.add(r.classes?.name || r.class_id);
        }
      });
      const out: Record<string, MaterialUsage> = {};
      Object.entries(map).forEach(([k, v]) => { out[k] = { projects: [...v.projects], classes: [...v.classes] }; });
      setUsageMap(out);
    } catch (e) {
      console.error('Error fetching material usage:', e);
    }
  };

  // ── 폴더 ──────────────────────────────────────────────────────────────────
  const fetchFolders = async (classId: string | null) => {
    let query = supabase.from('material_folders').select('*').eq('teacher_id', user!.id);
    query = classId ? query.eq('class_id', classId) : query.is('class_id', null);
    const { data } = await query.order('created_at', { ascending: true });
    setFolders(data ?? []);
    setActiveFolderId('all');
  };

  const handleCreateFolder = async () => {
    const name = newFolderName.trim();
    if (!name || isCreatingFolderRef.current) return;
    isCreatingFolderRef.current = true;
    try {
      const { data, error } = await supabase
        .from('material_folders')
        .insert({ teacher_id: user!.id, class_id: libraryMode ? null : selectedClass?.id ?? null, name, parent_id: currentFolderId })
        .select()
        .single();
      if (error) { appToast(`폴더 생성 중 오류가 발생했습니다.\n${error.message}`); return; }
      if (data) setFolders(prev => [...prev, data as MaterialFolder]);
      if (currentFolderId) setExpandedFolders(prev => ({ ...prev, [currentFolderId]: true }));
      setNewFolderName('');
      setNewFolderOpen(false);
    } finally {
      isCreatingFolderRef.current = false;
    }
  };

  const handleRenameFolder = async (folderId: string) => {
    const name = renamingFolderName.trim();
    if (!name) { setRenamingFolderId(null); return; }
    const { error } = await supabase.from('material_folders').update({ name }).eq('id', folderId);
    if (error) { appToast(`폴더 이름 변경 중 오류가 발생했습니다.\n${error.message}`); return; }
    setFolders(prev => prev.map(f => f.id === folderId ? { ...f, name } : f));
    setRenamingFolderId(null);
  };

  const handleDeleteFolder = async (folderId: string) => {
    setDeleteFolderConfirmId(null);
    const { error } = await supabase.from('material_folders').delete().eq('id', folderId);
    if (error) { appToast(`폴더 삭제 중 오류가 발생했습니다.\n${error.message}`); return; }
    // 안의 폴더·자료는 지워지지 않고 한 단계 위로 올라간다 (DB 트리거와 같은 규칙)
    const upId = folders.find(f => f.id === folderId)?.parent_id ?? null;
    setFolders(prev => prev.filter(f => f.id !== folderId).map(f => f.parent_id === folderId ? { ...f, parent_id: upId } : f));
    setMaterials(prev => prev.map(m => m.folder_id === folderId ? { ...m, folder_id: upId } : m));
    if (activeFolderId === folderId) setActiveFolderId(upId);
  };

  // 되돌리기/다시 실행: 옮긴 기록(어디서 → 어디로)을 쌓아 둔다 (화면을 열어 둔 동안만 유지)
  type MoveRecord = { kind: 'material' | 'folder' | 'batch'; id: string; from: string | null; to: string | null; label: string; items?: { id: string; from: string | null }[] };
  const moveHistoryRef = useRef<{ undo: MoveRecord[]; redo: MoveRecord[] }>({ undo: [], redo: [] });
  const [, setHistoryTick] = useState(0);
  const pushMoveRecord = (r: MoveRecord) => {
    moveHistoryRef.current.undo.push(r);
    if (moveHistoryRef.current.undo.length > 30) moveHistoryRef.current.undo.shift();
    moveHistoryRef.current.redo = [];
    setHistoryTick(t => t + 1);
  };

  const handleMoveToFolder = async (material: Material, folderId: string | null, record = true) => {
    setMoveMenuFor(null);
    const from = material.folder_id ?? null;
    if (from === folderId) return false;
    const { error } = await supabase.from('class_materials').update({ folder_id: folderId }).eq('id', material.id);
    if (error) { appToast(`자료 이동 중 오류가 발생했습니다.\n${error.message}`); return false; }
    setMaterials(prev => prev.map(m => m.id === material.id ? { ...m, folder_id: folderId } : m));
    const folderName = folderId ? folders.find(f => f.id === folderId)?.name ?? '폴더' : '미지정';
    if (record) {
      pushMoveRecord({ kind: 'material', id: material.id, from, to: folderId, label: `"${material.title || '자료'}" 이동` });
      showActionToast(`"${folderName}"(으)로 이동했습니다. (↶ 되돌리기 가능)`);
    }
    return true;
  };

  // 체크한 자료를 한 번에 폴더로 옮기기 (null = 미지정). 보이는 목록 안의 자료만 옮긴다
  const toggleSelected = (id: string) => setSelectedIds(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const exitSelectMode = () => { setSelectMode(false); setSelectedIds(new Set()); setBulkMenuOpen(false); };
  const handleBulkMove = async (folderId: string | null) => {
    setBulkMenuOpen(false);
    const targets = visibleMaterials.filter(m => selectedIds.has(m.id) && (m.folder_id ?? null) !== folderId);
    if (targets.length === 0) { showActionToast('선택한 자료가 이미 그 폴더에 있어요.'); return; }
    const ids = targets.map(m => m.id);
    const { error } = await supabase.from('class_materials').update({ folder_id: folderId }).in('id', ids);
    if (error) { appToast(`자료 이동 중 오류가 발생했습니다.\n${error.message}`); return; }
    setMaterials(prev => prev.map(m => ids.includes(m.id) ? { ...m, folder_id: folderId } : m));
    pushMoveRecord({ kind: 'batch', id: '', from: null, to: folderId, label: `자료 ${ids.length}개 이동`, items: targets.map(m => ({ id: m.id, from: m.folder_id ?? null })) });
    const folderName = folderId ? folders.find(f => f.id === folderId)?.name ?? '폴더' : '미지정';
    showActionToast(`자료 ${ids.length}개를 "${folderName}"(으)로 옮겼어요. (↶ 한 번에 되돌리기 가능)`);
    exitSelectMode();
  };
  // 폴더를 바꾸거나 검색어를 바꾸면 체크를 풀어, 안 보이는 자료가 같이 옮겨지는 일을 막는다
  useEffect(() => { setSelectedIds(new Set()); setBulkMenuOpen(false); }, [activeFolderId, searchText]);

  // 폴더를 다른 폴더 안으로 옮기기 (null = 맨 위 단계)
  const handleMoveFolder = async (folderId: string, newParentId: string | null, record = true) => {
    const f = folders.find(x => x.id === folderId);
    if (!f || (f.parent_id ?? null) === newParentId) return false;
    if (newParentId && folderPathOf(newParentId).some(x => x.id === folderId)) { appToast('폴더를 자기 안으로는 옮길 수 없어요.'); return false; }
    const { error } = await supabase.from('material_folders').update({ parent_id: newParentId }).eq('id', folderId);
    if (error) { appToast(`폴더 이동 중 오류가 발생했습니다.\n${error.message}`); return false; }
    setFolders(prev => prev.map(x => x.id === folderId ? { ...x, parent_id: newParentId } : x));
    if (newParentId) setExpandedFolders(prev => ({ ...prev, [newParentId]: true }));
    if (record) {
      pushMoveRecord({ kind: 'folder', id: folderId, from: f.parent_id ?? null, to: newParentId, label: `"${f.name}" 폴더 이동` });
      showActionToast(`"${f.name}" 폴더를 옮겼습니다. (↶ 되돌리기 가능)`);
    }
    return true;
  };

  const applyMoveRecord = async (r: MoveRecord, target: string | null, undo = false) => {
    if (r.kind === 'batch') {
      // 여러 자료를 한 번에 옮긴 기록: 되돌리기는 자료마다 원래 폴더로, 다시 실행은 옮겼던 폴더로
      let any = false;
      for (const it of r.items ?? []) {
        const m = materials.find(x => x.id === it.id);
        const dest = undo ? it.from : r.to;
        if (!m || (dest && !folders.some(f => f.id === dest))) continue;
        if (await handleMoveToFolder(m, dest, false)) any = true;
      }
      return any;
    }
    if (r.kind === 'material') {
      const m = materials.find(x => x.id === r.id);
      if (!m) return false;
      if (target && !folders.some(f => f.id === target)) return false;
      return handleMoveToFolder(m, target, false);
    }
    if (!folders.some(f => f.id === r.id)) return false;
    if (target && !folders.some(f => f.id === target)) return false;
    return handleMoveFolder(r.id, target, false);
  };
  const handleUndoMove = async () => {
    const h = moveHistoryRef.current;
    const r = h.undo[h.undo.length - 1];
    if (!r) return;
    if (await applyMoveRecord(r, r.from, true)) {
      h.undo.pop(); h.redo.push(r);
      showActionToast(`되돌렸어요: ${r.label}`);
    } else {
      h.undo.pop();
      showActionToast('되돌릴 수 없어요. (폴더나 자료가 바뀌었어요)');
    }
    setHistoryTick(t => t + 1);
  };
  const handleRedoMove = async () => {
    const h = moveHistoryRef.current;
    const r = h.redo[h.redo.length - 1];
    if (!r) return;
    if (await applyMoveRecord(r, r.to)) {
      h.redo.pop(); h.undo.push(r);
      showActionToast(`다시 실행했어요: ${r.label}`);
    } else {
      h.redo.pop();
      showActionToast('다시 실행할 수 없어요. (폴더나 자료가 바뀌었어요)');
    }
    setHistoryTick(t => t + 1);
  };
  // Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z (입력칸 안에서는 글자 되돌리기를 방해하지 않는다)
  const undoRedoRef = useRef({ undo: handleUndoMove, redo: handleRedoMove });
  undoRedoRef.current = { undo: handleUndoMove, redo: handleRedoMove };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input, textarea, select, [contenteditable="true"]'))) return;
      if (!document.querySelector('[data-folder-ui]')) return;
      e.preventDefault();
      if (e.shiftKey) void undoRedoRef.current.redo(); else void undoRedoRef.current.undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // 끌어서 놓기: 자료든 폴더든 대상 폴더(null = 맨 위)로 이동
  const handleDropOn = (targetId: string | null) => {
    const item = dragItemRef.current;
    dragItemRef.current = null;
    setDropTargetId(null);
    if (!item) return;
    if (item.kind === 'material') {
      const m = materials.find(x => x.id === item.id);
      if (m) handleMoveToFolder(m, targetId);
    } else {
      handleMoveFolder(item.id, targetId);
    }
  };

  const resetForm = () => {
    autoSavedRef.current = false;
    setTitle(''); setWeekNumber(1); setContent(''); setViewerStyle('default'); setIsPublished(false);
    setEditingMaterial(null); setAiVersions([]);
    setCoverImageUrl(null); setCoverSource('template');
    setActivityLinks([]); setNewLinkUrl(''); setAttachments([]);
    setExpansionGuide(null); setShowExpansionGuide(false);
    setFromLessonPlan(false);
  };

  // 아이디어 기록에서 "수업 자료로 만들기"로 넘어온 경우 — 공통 자료함에 초안을 프리필한 채 에디터를 바로 연다
  useEffect(() => {
    if (draftHandledRef.current) return;
    const draft = (location.state as { draftMaterial?: { noteId: string; title: string; content: string; classId?: string | null; expansionGuide?: string[]; fromLessonPlan?: boolean; viewerStyle?: string } } | null)?.draftMaterial;
    if (!draft) return;
    draftHandledRef.current = true;
    resetForm();
    setTitle(draft.title);
    setContent(draft.content);
    setViewerStyle(normalizeViewerStyle(draft.viewerStyle));
    setLibraryMode(true);
    setSelectedClass(null);
    pendingDraftNoteIdRef.current = draft.noteId;
    autosaveSkipRef.current = true;
    setAutoSaveStatus('idle');
    setIsEditorOpen(true);
    setFromLessonPlan(!!draft.fromLessonPlan);
    const st = location.state as { returnToPlanId?: string; draftMaterial?: { thenSlide?: { title: string; content: string; classId: string | null } } } | null;
    setThenSlide(st?.draftMaterial?.thenSlide ?? null);
    setReturnToPlanId(st?.returnToPlanId ?? null);
    if (draft.expansionGuide && draft.expansionGuide.length > 0) {
      setExpansionGuide(draft.expansionGuide);
      setShowExpansionGuide(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 수업계획서가 2차시 이상이면 차시별 자료 초안이 배열로 넘어온다 — 각각 검토 없이 바로 저장하고 목록으로 돌아간다.
  useEffect(() => {
    if (draftMaterialsHandledRef.current) return;
    const multiState = location.state as { draftMaterials?: Array<{ title: string; content: string; classId?: string | null; expansionGuide?: string[]; viewerStyle?: string }>; returnToPlanId?: string; thenSlide?: { title: string; content: string; classId: string | null } } | null;
    const drafts = multiState?.draftMaterials;
    const planId = multiState?.returnToPlanId;
    if (!drafts || drafts.length === 0) return;
    draftMaterialsHandledRef.current = true;
    (async () => {
      if (!checkIsBasicOrAbove(profile)) {
        const { count } = await supabase
          .from('class_materials')
          .select('id', { count: 'exact', head: true })
          .eq('teacher_id', user!.id);
        if ((count ?? 0) + drafts.length > FREE_MATERIAL_LIMIT) {
          showLimitToast(`무료 플랜은 자료를 최대 ${FREE_MATERIAL_LIMIT}개까지 만들 수 있습니다. Pro 플랜으로 업그레이드하면 무제한으로 만들 수 있어요.`);
          return;
        }
      }
      const rows = drafts.map(draft => ({
        class_id: null,
        teacher_id: user!.id,
        week_number: 1,
        title: draft.title.trim() || '수업 교안',
        content: (draft.content ?? '').trim(),
        is_published: false,
        ai_versions: [],
        viewer_style: normalizeViewerStyle(draft.viewerStyle),
        source_lesson_plan_id: planId ?? null,
      }));
      const { data: inserted, error } = await supabase.from('class_materials').insert(rows).select('*');
      if (error) {
        appToast(`수업 자료 생성 중 오류가 발생했습니다.\n${error.message}`);
        return;
      }
      (inserted ?? []).forEach(row => syncMaterialEmbedding(row.id, row.title, row.content));
      setLibraryMode(true);
      setSelectedClass(null);
      setThenSlide(multiState?.thenSlide ?? null);
      setReturnToPlanId(planId ?? null);
      await fetchLibraryMaterials();
      // 방금 만든 첫 차시 자료의 편집 화면을 바로 연다 (나머지 차시는 목록에서 찾을 수 있다)
      if (inserted && inserted.length > 0) {
        const sorted = [...inserted].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
        handleEdit(drafts.length > 0 ? (inserted.find(r => r.title === (drafts[0].title.trim() || '수업 교안')) ?? sorted[0]) as Material : sorted[0] as Material);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNew = async () => {
    if (!isDemoTeacher(user) && !checkIsBasicOrAbove(profile)) {
      const { count } = await supabase
        .from('class_materials')
        .select('id', { count: 'exact', head: true })
        .eq('teacher_id', user!.id);
      if ((count ?? 0) >= FREE_MATERIAL_LIMIT) {
        showLimitToast(`무료 플랜은 자료를 최대 ${FREE_MATERIAL_LIMIT}개까지 만들 수 있습니다. Pro 플랜으로 업그레이드하면 무제한으로 만들 수 있어요.`);
        return;
      }
    }
    resetForm();
    autosaveSkipRef.current = true;
    setAutoSaveStatus('idle');
    setIsEditorOpen(true);
  };

  // "AI와 아이디어로 만들기" — 자유 텍스트 아이디어 입력 → 질문 위저드 → 승인 시 새 자료로 프리필해 연다
  const handleStartAiIdea = () => {
    if (!aiIdeaText.trim()) return;
    setAiIdeaModalOpen(false);
    setAiWizardOpen(true);
  };

  const handleAiWizardApprove = async (draftContent: string, prd: LessonPRD) => {
    setAiWizardOpen(false);
    if (!checkIsBasicOrAbove(profile)) {
      const { count } = await supabase
        .from('class_materials')
        .select('id', { count: 'exact', head: true })
        .eq('teacher_id', user!.id);
      if ((count ?? 0) >= FREE_MATERIAL_LIMIT) {
        showLimitToast(`무료 플랜은 자료를 최대 ${FREE_MATERIAL_LIMIT}개까지 만들 수 있습니다. Pro 플랜으로 업그레이드하면 무제한으로 만들 수 있어요.`);
        return;
      }
    }
    resetForm();
    setTitle(prd.title || '제목 없는 자료');
    setContent(draftContent);
    autosaveSkipRef.current = true;
    setAutoSaveStatus('idle');
    setIsEditorOpen(true);
    setAiIdeaText('');
  };

  const handleEdit = (material: Material) => {
    setEditingMaterial(material);
    setTitle(material.title || '');
    setWeekNumber(material.week_number ?? 1);
    setContent(material.content || '');
    setViewerStyle(normalizeViewerStyle(material.viewer_style));
    setIsPublished(material.is_published || false);
    setAiVersions(material.ai_versions ?? []);
    setCoverImageUrl(material.cover_image_url ?? null);
    setCoverSource(material.cover_source ?? 'template');
    setActivityLinks(material.activity_urls ?? []);
    setAttachments(material.attachments ?? []);
    setNewLinkUrl('');
    autosaveSkipRef.current = true;
    setAutoSaveStatus('idle');
    setIsEditorOpen(true);
  };

  // 아이디어 기록의 "참고할 만한 자료" 패널에서 특정 자료로 바로 이동한 경우 — id로 조회해 에디터를 연다
  useEffect(() => {
    if (openMaterialHandledRef.current) return;
    const state = location.state as { openMaterialId?: string; fromIdeaRecord?: boolean } | null;
    const openId = state?.openMaterialId;
    if (!openId) return;
    openMaterialHandledRef.current = true;
    if (state?.fromIdeaRecord) setCameFromIdeaRecord(true);
    (async () => {
      const { data } = await supabase.from('class_materials').select('*').eq('id', openId).single();
      if (!data) return;
      if (data.class_id) {
        const { data: cls } = await supabase.from('classes').select('*').eq('id', data.class_id).single();
        setSelectedClass(cls ?? null);
        setLibraryMode(false);
        fetchMaterials(data.class_id);
        fetchFolders(data.class_id);
      } else {
        setSelectedClass(null);
        setLibraryMode(true);
        fetchLibraryMaterials();
        fetchFolders(null);
      }
      handleEdit(data as Material);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── 이미지 업로드 — WebP 변환 후 Supabase 저장 ───────────────────────────
  const handleUploadImage = async (file: File): Promise<string> => {
    if (!user) throw new Error('로그인 필요');
    if (file.size > 50 * 1024 * 1024) {
      appToast('파일 크기가 너무 큽니다. 50MB 이하 이미지만 업로드 가능합니다.');
      throw new Error('파일 크기 초과');
    }
    setUploading(true);
    try {
      const compressed = await compressToWebP(file);
      if (compressed.size > 20 * 1024 * 1024) {
        appToast('변환 후에도 20MB를 초과합니다. 더 작은 이미지를 사용해주세요.');
        throw new Error('파일 크기 초과');
      }
      const path = `materials/${user.id}/${Date.now()}.webp`;
      const { error } = await supabase.storage.from('student-attachments').upload(path, compressed);
      if (error) throw error;
      const { data } = supabase.storage.from('student-attachments').getPublicUrl(path);
      return data.publicUrl;
    } finally {
      setUploading(false);
    }
  };

  // ── 표지 이미지 업로드 — WebP 변환 후 Supabase 저장 ───────────────────────
  const handleUploadCoverImage = async (file: File) => {
    if (!user) return;
    if (file.size > 50 * 1024 * 1024) {
      appToast('파일 크기가 너무 큽니다. 50MB 이하 이미지만 업로드 가능합니다.');
      return;
    }
    setCoverUploading(true);
    try {
      const compressed = await compressToWebP(file, 1600);
      const path = `materials/covers/${user.id}/${Date.now()}.webp`;
      const { error } = await supabase.storage.from('student-attachments').upload(path, compressed);
      if (error) throw error;
      const { data } = supabase.storage.from('student-attachments').getPublicUrl(path);
      setCoverImageUrl(data.publicUrl);
      setCoverSource('upload');
    } catch (err: any) {
      console.error('[MaterialEditor] cover upload error:', err);
      appToast(`표지 이미지 업로드 중 오류가 발생했습니다.\n${err?.message || JSON.stringify(err)}`);
    } finally {
      setCoverUploading(false);
    }
  };

  // ── 저장 ──────────────────────────────────────────────────────────────────
  // 저장된 자료의 임베딩을 백그라운드로 갱신 — 아이디어 기록에서 "참고할 만한 자료" 검색에 쓰인다.
  const syncMaterialEmbedding = (materialId: string, materialTitle: string, materialContent: string) => {
    embedText(`${materialTitle}\n${materialContent}`.trim())
      .then(vector => {
        if (vector.length === 0) return;
        return supabase.from('class_materials').update({ embedding: vector }).eq('id', materialId);
      })
      .catch(err => console.error('[MaterialEditor] 임베딩 갱신 오류:', err));
  };

  // 아직 저장된 적 없는 새 자료의 최초 insert를 한 번만 실행하도록 보장한다.
  // 이미 생성이 진행 중이면 그 Promise를 그대로 기다렸다가 같은 결과를 반환한다.
  const createMaterialOnce = async (payload: Record<string, any>): Promise<Material> => {
    if (creatingMaterialPromiseRef.current) return creatingMaterialPromiseRef.current;
    const promise = (async () => {
      const insertPayload = {
        ...payload,
        folder_id: activeFolderId && activeFolderId !== 'all' && activeFolderId !== 'unfiled' ? activeFolderId : null,
        source_lesson_plan_id: returnToPlanId ?? null,
      };
      const { data, error } = await supabase.from('class_materials').insert(insertPayload).select().single();
      if (error) throw error;
      return data as Material;
    })();
    creatingMaterialPromiseRef.current = promise;
    try {
      return await promise;
    } finally {
      creatingMaterialPromiseRef.current = null;
    }
  };

  const handleSave = async () => {
    if (!libraryMode && !selectedClass) { appToast('클래스를 선택해주세요.'); return; }
    if (!title.trim()) { appToast('제목을 입력해주세요.'); return; }
    // 내 수업용 수정본은 학생 답이 원본에 저장되므로 원본의 입력칸(순서·종류)은 그대로 둬야 한다(맨 뒤에 더하는 것만 허용)
    if (editingMaterial?.plan_origin_id && (content ?? '').trim() !== (editingMaterial.content ?? '').trim()) {
      const { data: orig } = await supabase.from('class_materials').select('content').eq('id', editingMaterial.plan_origin_id).maybeSingle();
      if (orig && !keepsOriginalFields(orig.content ?? '', content ?? '')) {
        appToast('원본에 있던 입력칸(빈 칸, [ ], ___)이 지워지거나 순서가 바뀌었어요.\n\n학생 답은 원본에 함께 저장돼서, 원본의 입력칸은 그대로 두어야 해요. 새 입력칸은 글 맨 뒤에만 더할 수 있어요.\n\n입력칸을 마음대로 바꾸고 싶다면 내 자료함에 새 자료를 따로 만들어 쓰세요.');
        return;
      }
    }
    // 학생이 이미 답을 쓴 자료의 내용을 고치면 입력칸 순서가 밀려 답이 엉뚱한 칸에 보일 수 있어 먼저 알린다
    if (editingMaterial && (content ?? '').trim() !== (editingMaterial.content ?? '').trim()) {
      const { count } = await supabase
        .from('student_material_answers')
        .select('id', { count: 'exact', head: true })
        .eq('material_id', editingMaterial.plan_origin_id ?? editingMaterial.id);
      if ((count ?? 0) > 0 && !await appConfirm('이 자료에는 학생들이 이미 쓴 답이 있어요.\n입력칸(빈 칸, [ ], ___)을 추가하거나 지우면 학생 답이 엉뚱한 칸에 보일 수 있어요.\n\n그래도 저장할까요?')) return;
    }
    setSaving(true);
    try {
      const payload = {
        class_id: libraryMode ? null : selectedClass.id,
        teacher_id: user!.id,
        week_number: weekNumber,
        title: title.trim(),
        content: (content ?? '').trim(),
        viewer_style: viewerStyle,
        is_published: libraryMode ? false : isPublished,
        ai_versions: aiVersions,
        cover_image_url: coverSource === 'upload' ? coverImageUrl : null,
        cover_source: coverSource,
        activity_urls: activityLinks,
        attachments,
        updated_at: new Date().toISOString(),
      };
      if (editingMaterial) {
        // 내 자료함 자료는 공개 여부를 이 화면에서 정하지 않는다(이미 수업에 쓰이며 공개된 자료를 저장만으로 비공개로 되돌리지 않기 위해)
        const { is_published: _keep, ...updatePayload } = payload;
        const { error } = await supabase.from('class_materials').update(libraryMode ? updatePayload : payload).eq('id', editingMaterial.id);
        if (error) throw error;
        syncMaterialEmbedding(editingMaterial.id, payload.title, payload.content);
      } else {
        const inserted = await createMaterialOnce(payload);
        syncMaterialEmbedding(inserted.id, payload.title, payload.content);
      }
      if (libraryMode) await fetchLibraryMaterials(); else await fetchMaterials(selectedClass.id);
      setIsEditorOpen(false);
      resetForm();
    } catch (err: any) {
      console.error('[MaterialEditor] save error:', err);
      appToast(`저장 중 오류가 발생했습니다.\n${err?.message || JSON.stringify(err)}`);
    }
    finally { setSaving(false); }
  };

  // ── 자동 저장 ─────────────────────────────────────────────────────────────
  // 수동 저장(handleSave)과 달리 창을 닫거나 폼을 리셋하지 않고, 조용히 DB에만 반영한다.
  // 반환값: 서버 반영에 실패했으면 false (저장할 게 없어 건너뛴 경우는 true)
  const doAutoSave = async (): Promise<boolean> => {
    if (saving) return true; // 수동 저장이 진행 중이면 충돌 방지를 위해 건너뜀
    if (!libraryMode && !selectedClass) return true;
    if (!title.trim()) return true;
    setAutoSaveStatus('saving');
    try {
      const payload = {
        class_id: libraryMode ? null : selectedClass.id,
        teacher_id: user!.id,
        week_number: weekNumber,
        title: title.trim(),
        content: (content ?? '').trim(),
        viewer_style: viewerStyle,
        is_published: libraryMode ? false : isPublished,
        ai_versions: aiVersions,
        cover_image_url: coverSource === 'upload' ? coverImageUrl : null,
        cover_source: coverSource,
        activity_urls: activityLinks,
        attachments,
        updated_at: new Date().toISOString(),
      };
      if (editingMaterial) {
        // select()로 실제 수정된 행이 있는지 확인 — 권한 문제 등으로 0행이 수정돼도 오류가 나지 않기 때문
        const { is_published: _keep, ...updatePayload } = payload;
        const { data: updated, error } = await supabase.from('class_materials').update(libraryMode ? updatePayload : payload).eq('id', editingMaterial.id).select('id');
        if (error) throw error;
        if (!updated || updated.length === 0) throw new Error('저장된 행이 없습니다');
        syncMaterialEmbedding(editingMaterial.id, payload.title, payload.content);
      } else {
        // 아직 한 번도 저장된 적 없는 새 자료 — 첫 자동저장 시 생성하고, 이후엔 위 update 경로를 탄다
        const data = await createMaterialOnce(payload);
        setEditingMaterial(data);
        syncMaterialEmbedding(data.id, payload.title, payload.content);
        if (pendingDraftNoteIdRef.current) {
          const noteId = pendingDraftNoteIdRef.current;
          pendingDraftNoteIdRef.current = null;
          supabase.from('teacher_notes').update({ linked_material_id: data.id }).eq('id', noteId)
            .then(({ error: linkError }) => { if (linkError) console.error('[MaterialEditor] linked_material_id 기록 오류:', linkError); });
        }
      }
      autoSavedRef.current = true;
      setAutoSaveStatus('saved');
      return true;
    } catch (err) {
      console.error('[MaterialEditor] autosave error:', err);
      setAutoSaveStatus('error');
      return false;
    }
  };

  // 에디터를 닫고 목록으로 돌아간다. 대기 중인 자동저장이 있으면 먼저 끝내고,
  // 자동저장으로 바뀐 내용이 목록에 보이도록 목록을 다시 불러온다.
  const closeEditor = async () => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
      const ok = await doAutoSave();
      if (!ok) {
        appToast('저장에 실패했습니다. 잠시 후 다시 시도해주세요.\\n(내용은 아직 화면에 남아 있습니다)');
        return;
      }
    }
    const needRefresh = autoSavedRef.current;
    autoSavedRef.current = false;
    setIsEditorOpen(false);
    resetForm();
    if (needRefresh) {
      if (libraryMode) await fetchLibraryMaterials();
      else if (selectedClass) await fetchMaterials(selectedClass.id);
    }
  };

  // 제목/주차/내용/공개여부/표지 변경 시 1.5초 debounce 후 자동 저장
  useEffect(() => {
    if (!isEditorOpen) return;
    if (autosaveSkipRef.current) { autosaveSkipRef.current = false; return; }
    const timer = setTimeout(() => { autosaveTimerRef.current = null; doAutoSave(); }, 1500);
    autosaveTimerRef.current = timer;
    return () => { clearTimeout(timer); if (autosaveTimerRef.current === timer) autosaveTimerRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, weekNumber, content, isPublished, coverImageUrl, coverSource, activityLinks, attachments, viewerStyle]);

  // ── PDF 다운로드 (브라우저 인쇄 → PDF로 저장) ────────────────────────────────
  const handlePrintPdf = () => {
    if (!content.trim()) return;
    const prevDocTitle = document.title;
    document.title = title.trim() || '수업자료';
    const restoreTitle = () => {
      document.title = prevDocTitle;
      window.removeEventListener('afterprint', restoreTitle);
    };
    window.addEventListener('afterprint', restoreTitle);
    window.print();
  };

  // ── 삭제 ──────────────────────────────────────────────────────────────────
  const handleDelete = async (id: string) => {
    if (!await appConfirm('이 수업 자료를 삭제하시겠습니까?')) return;
    const { error } = await supabase.from('class_materials').delete().eq('id', id);
    if (error) { showActionToast('삭제하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    if (libraryMode) await fetchLibraryMaterials(); else await fetchMaterials(selectedClass.id);
    showActionToast('🗑️ 수업 자료를 삭제했어요.');
  };

  // ── 복사 ──────────────────────────────────────────────────────────────────
  const handleCopy = async (material: Material) => {
    if (!await appConfirm(`"${material.title}"을(를) 복사하시겠습니까?`)) return;
    if (!checkIsBasicOrAbove(profile)) {
      const { count } = await supabase
        .from('class_materials')
        .select('id', { count: 'exact', head: true })
        .eq('teacher_id', user!.id);
      if ((count ?? 0) >= FREE_MATERIAL_LIMIT) {
        showLimitToast(`무료 플랜은 자료를 최대 ${FREE_MATERIAL_LIMIT}개까지 만들 수 있습니다. Pro 플랜으로 업그레이드하면 무제한으로 만들 수 있어요.`);
        return;
      }
    }
    const { error } = await supabase.from('class_materials').insert({
      class_id: selectedClass.id,
      week_number: material.week_number,
      title: `${material.title} (복사)`,
      content: material.content ?? '',
      viewer_style: material.viewer_style ?? 'default',
      is_published: false,
    });
    if (error) { showActionToast('복사하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    await fetchMaterials(selectedClass.id);
    showActionToast(`📄 "${material.title} (복사)"를 만들었어요. (비공개 상태)`);
  };

  // ── 공개/비공개 토글 ──────────────────────────────────────────────────────
  const handleTogglePublish = async (material: Material) => {
    const next = !material.is_published;
    const { error } = await supabase
      .from('class_materials')
      .update({ is_published: next, updated_at: new Date().toISOString() })
      .eq('id', material.id);
    if (error) { showActionToast('공개 상태를 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    setMaterials(prev => prev.map(m => m.id === material.id ? { ...m, is_published: next } : m));
    showActionToast(next ? '🌐 학생에게 공개했어요.' : '🔒 비공개로 바꿨어요. 학생에게 더 이상 보이지 않아요.');
  };

  // ── AI 정리 히스토리 개별 삭제 (편집 화면) ────────────────────────────────
  const handleDeleteAiVersion = async (v: AiVersion) => {
    if (!await appConfirm(`"${v.label}" 버전을 삭제하시겠습니까?`)) return;
    const next = aiVersions.filter(x => x.id !== v.id);
    setAiVersions(next);
    if (editingMaterial?.id) {
      const { error } = await supabase
        .from('class_materials')
        .update({ ai_versions: next, updated_at: new Date().toISOString() })
        .eq('id', editingMaterial.id);
      if (!error) setMaterials(prev => prev.map(m => m.id === editingMaterial.id ? { ...m, ai_versions: next } : m));
    }
  };

  // ── AI 정리 히스토리 개별 삭제 (목록 화면) ────────────────────────────────
  const handleDeleteMaterialVersion = async (material: Material, v: AiVersion) => {
    if (!await appConfirm(`"${v.label}" 버전을 삭제하시겠습니까?`)) return;
    const nextVersions = (material.ai_versions ?? []).filter(x => x.id !== v.id);
    const { error } = await supabase
      .from('class_materials')
      .update({ ai_versions: nextVersions, updated_at: new Date().toISOString() })
      .eq('id', material.id);
    if (!error) {
      setMaterials(prev => prev.map(m => m.id === material.id ? { ...m, ai_versions: nextVersions } : m));
      if (selectedVersionId[material.id] === v.id) {
        setSelectedVersionId(prev => ({ ...prev, [material.id]: null }));
      }
      showActionToast(`"${v.label}" 버전을 삭제했어요.`);
    }
  };

  // ── 목록 화면 발표 모드에서 편집 저장 (원본 또는 특정 AI 버전) ────────────────
  const persistMaterialVersion = async (material: Material, versionId: string | null, newContent: string) => {
    if (versionId) {
      const nextVersions = (material.ai_versions ?? []).map(v => v.id === versionId ? { ...v, content: newContent } : v);
      const { error } = await supabase
        .from('class_materials')
        .update({ ai_versions: nextVersions, updated_at: new Date().toISOString() })
        .eq('id', material.id);
      if (!error) setMaterials(prev => prev.map(m => m.id === material.id ? { ...m, ai_versions: nextVersions } : m));
    } else {
      const { error } = await supabase
        .from('class_materials')
        .update({ content: newContent, updated_at: new Date().toISOString() })
        .eq('id', material.id);
      if (!error) setMaterials(prev => prev.map(m => m.id === material.id ? { ...m, content: newContent } : m));
    }
  };

  // 주차 오름차순 → 같은 주차(또는 주차 없음)는 제목 자연 정렬. 주차 없는 자료는 맨 뒤
  const byWeekThenTitle = (a: Material, b: Material) => {
    const wa = a.week_number ?? Infinity;
    const wb = b.week_number ?? Infinity;
    if (wa !== wb) return wa < wb ? -1 : 1;
    return a.title.localeCompare(b.title, 'ko', { numeric: true, sensitivity: 'base' });
  };
  const usageOf = (id: string): MaterialUsage => usageMap[id] ?? { projects: [], classes: [] };
  const matchesUsageFilter = (m: Material) => {
    if (!libraryMode || usageFilter === 'all') return true;
    const u = usageOf(m.id);
    if (usageFilter === 'project') return u.projects.length > 0;
    if (usageFilter === 'class') return u.classes.length > 0;
    return u.projects.length === 0 && u.classes.length === 0;
  };
  // ── 파인더식 폴더 계산 ──
  const currentFolderId: string | null = activeFolderId === 'all' || activeFolderId === 'unfiled' ? null : activeFolderId;
  const isSearching = searchText.trim() !== '';
  const childFoldersOf = (parentId: string | null) =>
    folders.filter(f => (f.parent_id ?? null) === parentId)
      .sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true, sensitivity: 'base' }));
  const folderPathOf = (id: string | null): MaterialFolder[] => {
    const path: MaterialFolder[] = [];
    let cur = id ? folders.find(f => f.id === id) : undefined;
    while (cur && path.length < 10) {
      path.unshift(cur);
      cur = cur.parent_id ? folders.find(f => f.id === cur!.parent_id) : undefined;
    }
    return path;
  };
  const folderDepthOf = (id: string) => folderPathOf(id).length;
  const folderTreeFlat: { folder: MaterialFolder; depth: number }[] = [];
  const walkFolders = (parentId: string | null, depth: number) => {
    childFoldersOf(parentId).forEach(f => {
      folderTreeFlat.push({ folder: f, depth });
      if (depth < 10) walkFolders(f.id, depth + 1);
    });
  };
  walkFolders(null, 0);
  const materialCountIn = (folderId: string): number => {
    const ids = new Set<string>([folderId]);
    let grew = true;
    while (grew) {
      grew = false;
      folders.forEach(f => { if (f.parent_id && ids.has(f.parent_id) && !ids.has(f.id)) { ids.add(f.id); grew = true; } });
    }
    return materials.filter(m => m.folder_id && ids.has(m.folder_id)).length;
  };
  const visibleFolders = isSearching || activeFolderId === 'unfiled' ? [] : childFoldersOf(currentFolderId);
  const unfiledCount = materials.filter(m => !m.folder_id).length;
  // '미지정' 칸: 자료만 받는다 (폴더를 놓으면 무시)
  const unfiledDropProps = {
    onDragOver: (e: ReactDragEvent) => { if (dragItemRef.current?.kind === 'material') { e.preventDefault(); e.stopPropagation(); if (dropTargetId !== 'unfiled') setDropTargetId('unfiled'); } },
    onDragLeave: () => { if (dropTargetId === 'unfiled') setDropTargetId(null); },
    onDrop: (e: ReactDragEvent) => { e.preventDefault(); e.stopPropagation(); if (dragItemRef.current?.kind === 'material') handleDropOn(null); },
  };
  const dropProps = (targetId: string | null) => {
    const key = targetId ?? 'root';
    return {
      onDragOver: (e: ReactDragEvent) => { if (dragItemRef.current) { e.preventDefault(); e.stopPropagation(); if (dropTargetId !== key) setDropTargetId(key); } },
      onDragLeave: () => { if (dropTargetId === key) setDropTargetId(null); },
      onDrop: (e: ReactDragEvent) => { e.preventDefault(); e.stopPropagation(); handleDropOn(targetId); },
    };
  };
  const folderDragProps = (folderId: string) => ({
    draggable: true,
    onDragStart: (e: ReactDragEvent) => { dragItemRef.current = { kind: 'folder' as const, id: folderId }; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', folderId); } catch { /* 일부 브라우저 */ } },
    onDragEnd: () => { dragItemRef.current = null; setDropTargetId(null); },
  });
  const materialDragProps = (materialId: string) => ({
    draggable: true,
    onDragStart: (e: ReactDragEvent) => { dragItemRef.current = { kind: 'material' as const, id: materialId }; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', materialId); } catch { /* 일부 브라우저 */ } },
    onDragEnd: () => { dragItemRef.current = null; setDropTargetId(null); },
  });
  const renderFolderNode = (folder: MaterialFolder, depth: number): ReactNode => {
    const kids = childFoldersOf(folder.id);
    const isOpen = !!expandedFolders[folder.id];
    const isActive = activeFolderId === folder.id;
    const isDrop = dropTargetId === folder.id;
    return (
      <div key={folder.id}>
        <div
          {...folderDragProps(folder.id)}
          {...dropProps(folder.id)}
          style={{ paddingLeft: 6 + depth * 14 }}
          className={`group flex items-center gap-1 pr-1.5 py-1.5 rounded-lg cursor-pointer text-[14px] font-semibold transition-colors ${
            isDrop ? 'outline outline-2 outline-dashed outline-primary bg-primary-container/60'
              : isActive ? 'bg-primary-container text-primary font-bold' : 'text-on-surface hover:bg-surface-container-low'
          }`}
        >
          <button
            type="button"
            onClick={() => kids.length > 0 && setExpandedFolders(prev => ({ ...prev, [folder.id]: !prev[folder.id] }))}
            title={isOpen ? '접기' : '펼치기'}
            className={`shrink-0 w-5 h-5 grid place-items-center rounded text-on-surface-variant ${kids.length ? 'hover:bg-black/5' : 'invisible'}`}
          >
            <ChevronRight size={13} className={`transition-transform ${isOpen ? 'rotate-90' : ''}`} />
          </button>
          {renamingFolderId === folder.id && renamingFolderWhere === 'tree' ? (
            <input
              autoFocus
              value={renamingFolderName}
              onChange={e => setRenamingFolderName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleRenameFolder(folder.id); if (e.key === 'Escape') setRenamingFolderId(null); }}
              onBlur={() => handleRenameFolder(folder.id)}
              className="min-w-0 flex-1 px-1.5 py-0.5 rounded bg-white text-on-surface text-[14px] font-semibold border border-primary/40 focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => { setActiveFolderId(folder.id); setFolderDrawerOpen(false); }}
              onDoubleClick={() => { setRenamingFolderWhere('tree'); setRenamingFolderId(folder.id); setRenamingFolderName(folder.name); }}
              className="min-w-0 flex-1 flex items-center gap-1.5 text-left"
              title={folder.name}
            >
              {isActive || isOpen ? <FolderOpen size={15} className="shrink-0 text-amber-500" /> : <Folder size={15} className="shrink-0 text-amber-500" />}
              <span className="truncate">{folder.name}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => { setRenamingFolderWhere('tree'); setRenamingFolderId(folder.id); setRenamingFolderName(folder.name); }}
            title="이름 바꾸기"
            className="shrink-0 p-1 rounded hover:bg-black/10 md:opacity-0 md:group-hover:opacity-100 transition-opacity"
          >
            <Pencil size={12} />
          </button>
          <button
            type="button"
            onClick={() => setDeleteFolderConfirmId(folder.id)}
            title="폴더 삭제"
            className="shrink-0 p-1 rounded hover:bg-black/10 md:opacity-0 md:group-hover:opacity-100 transition-opacity"
          >
            <XIcon size={12} />
          </button>
        </div>
        {isOpen && kids.map(k => renderFolderNode(k, depth + 1))}
      </div>
    );
  };
  // 선택 모드에서는 카드 어디를 눌러도 체크만 되고, 보기·수정 같은 버튼은 눌리지 않는다
  const selectCardProps = (id: string) => selectMode ? {
    onClickCapture: (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); toggleSelected(id); },
  } : {};
  const renderSelectBox = (id: string) => (
    <span
      aria-hidden
      className={`shrink-0 w-6 h-6 rounded-md border-2 grid place-items-center ${selectedIds.has(id) ? 'bg-primary border-primary text-white' : 'bg-white border-slate-400 text-transparent'}`}
    ><Check size={15} strokeWidth={3} /></span>
  );
  const visibleMaterials = (activeFolderId === 'all' || isSearching
    ? [...materials]
    : activeFolderId === null ? []
    : activeFolderId === 'unfiled' ? materials.filter(m => !m.folder_id)
    : materials.filter(m => m.folder_id === activeFolderId)
  ).filter(matchesUsageFilter).filter(m => {
    const q = searchText.trim().toLowerCase();
    return !q || (m.title ?? '').toLowerCase().includes(q) || (m.content ?? '').toLowerCase().includes(q);
  }).sort(sortMode === 'recent'
    ? (a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '')
    : byWeekThenTitle);

  // 공통 자료함 카드의 "쓰는 곳" 꼬리표 (공개/비공개 대신 — 쓰이는 순간 학생에게 자동으로 보인다)
  const renderUsageChips = (m: Material) => {
    const u = usageOf(m.id);
    const base = 'shrink-0 whitespace-nowrap text-[14px] font-semibold px-2.5 py-0.5 rounded-full';
    if (u.projects.length === 0 && u.classes.length === 0) {
      return <span className={`${base} bg-surface-container text-on-surface-variant`}>○ 아직 안 씀</span>;
    }
    const hiddenFromOthers = !m.is_published && u.projects.length > 0;
    return (
      <>
        {hiddenFromOthers && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); handleTogglePublish(m); }}
            title="이 자료가 비공개라 배정받은 강사와 학생에게 보이지 않아요. 누르면 공개로 바꿔요."
            className={`${base} bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200 transition-colors`}
          >
            ⚠ 강사·학생에게 안 보여요 · 눌러서 공개
          </button>
        )}
        {u.projects.length > 0 && (
          <span className={`${base} bg-primary-container text-primary`} title="학교 프로젝트 주차 계획에 연결됨 (복사 없이 원본을 그대로 사용)">
            ● 학교 프로젝트 {u.projects.length}곳
          </span>
        )}
        {u.classes.length > 0 && (
          <span className={`${base} bg-surface-container-low text-on-surface`} title={u.classes.join(', ')}>
            ● 클래스 {u.classes.length}곳
          </span>
        )}
      </>
    );
  };

  // 카드/리스트 보기가 함께 쓰는 자료별 빠른 보기 버튼 (발표 모드·슬라이드·미리보기)
  const renderQuickButtons = (material: Material, size = 16, compact = false, part: 'all' | 'view' | 'extra' = 'all') => {
    const qcls = part !== 'all' ? 'flex items-center gap-1.5 px-3 py-2 rounded-lg text-[14px] font-semibold border border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:bg-primary-container/50' : compact ? 'p-1.5 rounded-lg bg-surface-container-low' : 'p-2.5 rounded-xl bg-white/90';
    const lbl = (t: string) => (part !== 'all' ? <span>{t}</span> : null);
    const showExtra = part !== 'view';
    const showView = part !== 'extra';
    return (
      <>
                      {showExtra && material.content && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            const versionId = selectedVersionId[material.id] ?? null;
                            setPresentingMaterial({ ...material, content: getActiveVersion(material).content });
                            // AI 정리 버전 편집은 그대로 저장하되, 원본(versionId 없음)은 발표 화면 편집으로 덮어쓰지 않는다
                            setPresentingOnSave(() => (updated: string) => {
                              if (versionId) persistMaterialVersion(material, versionId, updated);
                            });
                          }}
                          title="전체화면 발표 모드"
                          className={`${qcls} text-on-surface transition-colors`}
                        >
                          <Presentation size={size} />{lbl('발표 모드')}
                        </button>
                      )}
                      {showExtra && material.content && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setSlideModeMaterial({
                              title: material.title,
                              content: getActiveVersion(material).content,
                              coverImageUrl: material.cover_source === 'upload' ? (material.cover_image_url ?? null) : null,
                              activity_urls: material.activity_urls,
                              attachments: material.attachments,
                            });
                          }}
                          title="슬라이드로 보기"
                          className={`${qcls} text-on-surface transition-colors`}
                        >
                          <GalleryHorizontal size={size} />{lbl('슬라이드로 보기')}
                        </button>
                      )}
                      {showView && <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setFullscreenPreview({ title: material.title, content: getActiveVersion(material).content, links: material.activity_urls, attachments: material.attachments, viewerStyle: normalizeViewerStyle(material.viewer_style), answersSource: material.content ? material : null });
                        }}
                        title="내용 미리보기"
                        className={`${qcls} text-on-surface hover:bg-white transition-colors`}
                      >
                        <Eye size={size} />{lbl('보기')}
                      </button>}
      </>
    );
  };

  // 카드/리스트 보기가 함께 쓰는 자료별 액션 버튼 줄 (공개 전환·복사·폴더 이동·수정·삭제 등)
  const renderMaterialActions = (material: Material, compact = false, tourFirst = false) => (
                    <div data-tour={tourFirst ? 'me-card-actions' : undefined} className={compact ? 'flex flex-col items-start sm:items-end gap-2' : 'flex flex-col gap-2 mt-auto pt-2 border-t border-slate-200 dark:border-slate-700'}>
                      <div className="flex items-center gap-2 flex-wrap">
                      {/* 학생이 표·체크박스·밑줄에 적은 답변 보기 (반에 연결된 자료만) — 마우스를 올리지 않아도 항상 보이게 글자 버튼으로 둔다 */}
                      {material.class_id && material.content && (
                        <button
                          onClick={(e) => { e.stopPropagation(); setAnswersMaterial(material); }}
                          title="학생들이 자료에 적은 답변 보기"
                          className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-lg text-[14px] font-semibold text-primary bg-primary-container hover:bg-primary-container/70 transition-colors"
                        >
                          <PenLine size={15} />
                          <span>학생 답변</span>
                        </button>
                      )}
                        {compact && renderQuickButtons(material, 15, true, 'view')}
                        <button
                          onClick={() => handleEdit(material)}
                          title="수정"
                          className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[14px] font-bold bg-primary text-white hover:bg-primary/90 transition-colors"
                        >
                          <Pencil size={15} /> 수정
                        </button>
                        <button
                          onClick={() => setMoreOpenFor(v => v === material.id ? null : material.id)}
                          aria-expanded={moreOpenFor === material.id}
                          title="발표·복사·폴더 이동·삭제 등 더 보기"
                          className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[14px] font-semibold border border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:bg-primary-container/50 text-on-surface transition-colors"
                        >
                          ⋯ 더보기
                        </button>
                      </div>
                      {moreOpenFor === material.id && (
                      <div className="flex items-center gap-2 flex-wrap w-full p-2 rounded-xl bg-surface-container-low">
                        {compact && renderQuickButtons(material, 15, true, 'extra')}
                      {/* 원본/AI 정리 버전 선택 — 목록 화면에서도 선택해서 볼 수 있게 */}
                      {(material.ai_versions?.length ?? 0) > 0 && (
                        <div className="relative shrink-0">
                          <button
                            onClick={() => setVersionMenuFor(v => v === material.id ? null : material.id)}
                            title="보고 싶은 버전 선택 (원본 / AI 정리 결과)"
                            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[14px] font-semibold border border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:bg-primary-container/50 text-on-surface transition-colors"
                          >
                            <History size={15} /> 버전 선택
                          </button>
                          {versionMenuFor === material.id && (
                            <>
                              <div className="fixed inset-0 z-40" onClick={() => setVersionMenuFor(null)} />
                              <div className="absolute bottom-full mb-1 left-0 bg-white rounded-2xl shadow-xl border border-surface-container z-50 w-64 overflow-hidden">
                                <p className="px-4 pt-3 pb-2 text-[11px] font-black uppercase tracking-widest text-on-surface-variant">
                                  어떤 버전을 볼까요?
                                </p>
                                <div className="max-h-64 overflow-y-auto">
                                  <button
                                    onClick={() => { setSelectedVersionId(prev => ({ ...prev, [material.id]: null })); setVersionMenuFor(null); showActionToast('원본 버전으로 보여드려요.'); }}
                                    className="w-full flex items-center gap-2 text-left px-4 py-2.5 hover:bg-surface-container-low transition-colors"
                                  >
                                    <span className="flex-1 min-w-0"><span className="block text-xs font-black">원본</span></span>
                                    {!selectedVersionId[material.id] && <Check size={13} className="text-emerald-500 shrink-0" />}
                                  </button>
                                  {material.ai_versions!.map(v => (
                                    <div key={v.id} className="flex items-center group hover:bg-surface-container-low transition-colors">
                                      <button
                                        onClick={() => { setSelectedVersionId(prev => ({ ...prev, [material.id]: v.id })); setVersionMenuFor(null); showActionToast(`"${v.label}" 버전으로 보여드려요.`); }}
                                        className="flex-1 min-w-0 flex items-center gap-2 text-left pl-4 pr-2 py-2.5"
                                      >
                                        {v.mode === 'guide'
                                          ? <BookOpen size={13} className="text-primary shrink-0" />
                                          : <Presentation size={13} className="text-violet-600 shrink-0" />}
                                        <span className="flex-1 min-w-0">
                                          <span className="block text-xs font-black truncate">{v.label}</span>
                                          <span className="block text-[10px] font-bold text-on-surface-variant">{formatVersionDate(v.created_at)}</span>
                                        </span>
                                        {selectedVersionId[material.id] === v.id && <Check size={13} className="text-emerald-500 shrink-0" />}
                                      </button>
                                      <button
                                        onClick={() => handleDeleteMaterialVersion(material, v)}
                                        title="이 버전 삭제"
                                        className="shrink-0 p-1.5 mr-2 rounded-lg text-on-surface-variant hover:bg-red-50 hover:text-red-600 transition-colors opacity-0 group-hover:opacity-100"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      )}

                      {libraryMode ? (
                        <>
                          {/* 수업에 쓰기 — 복사 없이 클래스의 주차 계획에 이 자료를 가리키게 한다 */}
                          <button
                            onClick={() => { setLinkingMaterial(material); }}
                            title="클래스를 골라 이 자료의 복사본을 만들고 학생에게 바로 공개해요. (학교 프로젝트는 주차 계획에서 고르면 복사 없이 연결돼요)"
                            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[14px] font-semibold border border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:bg-primary-container/50 text-on-surface transition-colors"
                          >
                            <Send size={15} /> 수업에 쓰기
                          </button>
                        </>
                      ) : (
                        <>
                          {/* 공개/비공개 토글 */}
                          <button
                            onClick={() => handleTogglePublish(material)}
                            title={material.is_published ? '비공개로 전환' : '학생에게 공개'}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[14px] font-semibold border border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:bg-primary-container/50 text-on-surface transition-colors"
                          >
                            {material.is_published ? <Lock size={15} /> : <Globe size={15} />}
                            {material.is_published ? '비공개로 전환' : '학생에게 공개'}
                          </button>
                          {/* 복사 */}
                          <button
                            onClick={() => handleCopy(material)}
                            title={`다른 ${unit}로 복사`}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[14px] font-semibold border border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:bg-primary-container/50 text-on-surface transition-colors"
                          >
                            <Copy size={15} /> 다른 {unit}로 복사
                          </button>
                        </>
                      )}
                      {/* 폴더로 이동 */}
                      <div className="relative shrink-0">
                        <button
                          onClick={() => setMoveMenuFor(v => v === material.id ? null : material.id)}
                          title="폴더로 이동"
                          className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[14px] font-semibold border border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:bg-primary-container/50 text-on-surface transition-colors"
                        >
                          <FolderInput size={15} /> 폴더로 이동
                        </button>
                        {moveMenuFor === material.id && (
                          <>
                            <div className="fixed inset-0 z-40" onClick={() => setMoveMenuFor(null)} />
                            <div className="absolute bottom-full mb-1 left-0 bg-white rounded-2xl shadow-xl border border-surface-container z-50 w-52 overflow-hidden">
                              <p className="px-4 pt-3 pb-2 text-[11px] font-black uppercase tracking-widest text-on-surface-variant">
                                이동할 폴더
                              </p>
                              <div className="max-h-64 overflow-y-auto">
                                <button
                                  onClick={() => handleMoveToFolder(material, null)}
                                  className="w-full flex items-center gap-2 text-left px-4 py-2.5 hover:bg-surface-container-low transition-colors"
                                >
                                  <span className="flex-1 min-w-0 text-xs font-black">미지정 (폴더에서 빼기)</span>
                                  {!material.folder_id && <Check size={13} className="text-emerald-500 shrink-0" />}
                                </button>
                                {folderTreeFlat.map(({ folder, depth }) => (
                                  <button
                                    key={folder.id}
                                    onClick={() => handleMoveToFolder(material, folder.id)}
                                    style={{ paddingLeft: 16 + depth * 14 }}
                                    className="w-full flex items-center gap-2 text-left pr-4 py-2.5 hover:bg-surface-container-low transition-colors"
                                  >
                                    <Folder size={13} className="text-primary shrink-0" />
                                    <span className="flex-1 min-w-0 text-xs font-black truncate">{folder.name}</span>
                                    {material.folder_id === folder.id && <Check size={13} className="text-emerald-500 shrink-0" />}
                                  </button>
                                ))}
                                {folders.length === 0 && (
                                  <p className="px-4 py-3 text-xs font-bold text-on-surface-variant opacity-60">폴더가 없습니다. 위의 '새 폴더'로 먼저 만들어주세요.</p>
                                )}
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                      {/* 삭제 */}
                      <button
                        onClick={() => handleDelete(material.id)}
                        title="삭제"
                        className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[14px] font-semibold border border-red-200 text-red-600 hover:bg-red-50 transition-colors ml-auto"
                      >
                        <Trash2 size={15} /> 삭제
                      </button>
                      </div>
                      )}
                    </div>
  );

  return (
    <>
    <LimitToast message={limitToastMessage} />
    <ActionToast message={actionToastMessage} />
    {/* PDF 다운로드용 인쇄 전용 영역 — 화면엔 보이지 않고 인쇄(PDF 저장) 시에만 노출됨 */}
    {isEditorOpen && createPortal(
      <div className="print-only">
        <div className="cover-print-page">
          <MaterialCoverPage
            title={title.trim() || '(제목 없음)'}
            subtitle={libraryMode ? null : selectedClass?.name}
            dateLabel={new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' })}
            imageUrl={coverImageUrl}
          />
        </div>
        {(() => {
          const tocSections = extractHeadingsForToc(content);
          return tocSections.length >= 2 ? (
            <div className="toc-print-page">
              <MaterialTocPage title={title.trim() || '(제목 없음)'} sections={tocSections} />
            </div>
          ) : null;
        })()}
        {(() => {
          // 고른 보기 모양(스킨)이 있으면 학생 화면과 같은 모양으로 인쇄한다
          const skin = normalizeViewerStyle(viewerStyle);
          const skinned = skin !== 'default';
          return (
            <div
              className={`px-8 py-6 ${skinned ? `mv-skin-${skin}` : ''}`}
              data-mv-theme={skinned ? readViewerTheme(skin) : undefined}
            >
              <div className={`print-material ${skinned ? 'mv-article' : ''}`}>
                {/* 본문이 큰 제목(# )으로 시작하면 자료 제목은 빼서 제목이 두 번 나오지 않게 한다 */}
                {!/^\s*#\s/.test(content) && (
                  <h1 className={skinned ? '' : 'text-2xl font-black mb-5 text-on-surface'}>{title.trim() || '(제목 없음)'}</h1>
                )}
                {/* 화면과 같은 입력칸이 종이에도 나오게(손으로 쓰는 빈칸) */}
                <AnswerPreviewMarkdown content={content} mdComponents={mdComponents} />
              </div>
            </div>
          );
        })()}
      </div>,
      document.body
    )}
    {presentingMaterial && (
      <PresentationModal
        material={presentingMaterial}
        onClose={closePresenting}
        onSave={presentingOnSave ?? undefined}
      />
    )}
    {slideModeMaterial && (
      <Suspense fallback={null}>
        <SlideModeView
          material={slideModeMaterial}
          coverImageUrl={slideModeMaterial.coverImageUrl}
          onClose={() => setSlideModeMaterial(null)}
        />
      </Suspense>
    )}
    {showImportModal && user && (
      <ImportFromClassModal
        currentClassId={selectedClass?.id}
        userId={user.id}
        onImport={(importedTitle, importedContent, importedWeek, _sourceMaterialId, _sourceIsLibrary, importedAttachments, importedCover) => {
          setTitle(importedTitle ?? '');
          setWeekNumber(importedWeek ?? 1);
          setContent(importedContent ?? '');
          setAttachments(importedAttachments);
          if (importedCover) { setCoverImageUrl(importedCover.url); setCoverSource(importedCover.source); }
        }}
        onClose={() => setShowImportModal(false)}
      />
    )}
    {showAiServicePicker && (
      <AiServiceLinkPicker
        onSelect={(url, label) => setActivityLinks(prev => [...prev, { url, label }])}
        onClose={() => setShowAiServicePicker(false)}
      />
    )}
    {deleteFolderConfirmId && createPortal(
      <div className="fixed inset-0 z-[9999] bg-black/40 flex items-center justify-center p-4" onClick={() => setDeleteFolderConfirmId(null)}>
        <div className="bg-surface rounded-2xl shadow-xl max-w-sm w-full p-5" onClick={(e) => e.stopPropagation()}>
          <h3 className="font-bold text-on-surface mb-2">폴더를 삭제할까요?</h3>
          <p className="text-sm text-on-surface-variant whitespace-pre-line mb-5">
            폴더 안의 자료와 폴더는 삭제되지 않고 한 단계 위로 올라갑니다.
          </p>
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setDeleteFolderConfirmId(null)}
              className="px-3 py-1.5 rounded-lg text-sm font-bold text-on-surface-variant hover:bg-surface-container"
            >
              취소
            </button>
            <button
              onClick={() => handleDeleteFolder(deleteFolderConfirmId)}
              className="px-3 py-1.5 rounded-lg text-sm font-bold bg-red-600 text-white hover:opacity-90"
            >
              삭제
            </button>
          </div>
        </div>
      </div>,
      document.body
    )}
    {fullscreenPreview && (
      <PreviewFullscreenModal
        title={fullscreenPreview.title}
        content={fullscreenPreview.content}
        links={fullscreenPreview.links}
        attachments={fullscreenPreview.attachments}
        viewerStyle={fullscreenPreview.viewerStyle}
        onShowAnswers={fullscreenPreview.answersSource ? () => setAnswersMaterial(fullscreenPreview.answersSource!) : undefined}
        onClose={() => setFullscreenPreview(null)}
      />
    )}
    {answersMaterial && (
      <MaterialAnswersModal
        material={{ ...answersMaterial, id: answersMaterial.plan_origin_id ?? answersMaterial.id }}
        mdComponents={mdComponents}
        onClose={() => setAnswersMaterial(null)}
      />
    )}
    {showCoverModal && (
      <CoverPickerModal
        title={title.trim()}
        subtitle={libraryMode ? null : selectedClass?.name}
        classId={selectedClass?.id}
        coverImageUrl={coverImageUrl}
        coverSource={coverSource}
        uploading={coverUploading}
        onUpload={handleUploadCoverImage}
        onUseTemplate={() => setCoverSource('template')}
        onRemoveImage={() => { setCoverImageUrl(null); setCoverSource('template'); }}
        onPickExisting={(url) => { setCoverImageUrl(url); setCoverSource('upload'); }}
        teacherId={user?.id}
        excludeMaterialId={editingMaterial?.id}
        onClose={() => setShowCoverModal(false)}
      />
    )}
    {showAiReorganize && (
      <AiReorganizeModal
        rawContent={content}
        classId={selectedClass?.id}
        viewerStyle={viewerStyle}
        onChangeViewerStyle={setViewerStyle}
        fromLessonPlan={fromLessonPlan}
        onApply={(newContent, mode) => {
          const newVersion: AiVersion = {
            id: crypto.randomUUID(),
            mode,
            label: mode === 'guide' ? '학습 가이드' : '발표 자료',
            content: newContent,
            created_at: new Date().toISOString(),
          };
          // 원본(content)은 절대 건드리지 않고, 결과는 히스토리에만 추가한다
          setAiVersions(prev => [newVersion, ...prev]);
          setShowAiReorganize(false);
          // 방금 만든 결과를 바로 발표 모드로 열어서 확인/편집할 수 있게 한다
          setPresentingMaterial({
            id: editingMaterial?.id ?? 'draft',
            class_id: selectedClass?.id ?? null,
            week_number: weekNumber,
            title: `${title.trim() || '(제목 없음)'} · ${newVersion.label}`,
            content: newVersion.content,
            url: '',
            activity_urls: activityLinks,
            attachments,
            is_published: isPublished,
            created_at: newVersion.created_at,
            updated_at: newVersion.created_at,
          });
          setPresentingOnSave(() => (updated: string) => {
            setAiVersions(prev => prev.map(v => v.id === newVersion.id ? { ...v, content: updated } : v));
          });
        }}
        onClose={() => setShowAiReorganize(false)}
      />
    )}
    {showProofread && (
      <ProofreadModal
        rawContent={content}
        classId={selectedClass?.id}
        onApply={(newContent) => {
          setContent(newContent);
          setShowProofread(false);
          showActionToast('오탈자를 반영했어요.');
        }}
        onClose={() => setShowProofread(false)}
      />
    )}
    {showLessonPlan && editingMaterial && (
      <LessonPlanModal
        materials={[editingMaterial]}
        classId={selectedClass?.id}
        classSubject={selectedClass?.subject}
        className={selectedClass?.name}
        onClose={() => setShowLessonPlan(false)}
      />
    )}
    {linkingMaterial && user && (
      <LinkToClassModal
        material={linkingMaterial}
        classes={classes}
        onLinked={() => { fetchLibraryMaterials(); fetchClasses(); }}
        onClose={() => setLinkingMaterial(null)}
      />
    )}
    <div className="space-y-5">
      {/* ── 상단: 클래스 선택 + 새 자료 버튼 ── */}
      <div className="flex items-center gap-3 flex-wrap">
        {isEditorOpen && (
          <button
            onClick={closeEditor}
            title={libraryMode ? '내 자료함으로' : '자료 목록으로'}
            className="flex items-center gap-1.5 pl-3 pr-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:bg-primary-container/50 text-on-surface font-semibold text-[15px] transition-colors shrink-0"
          >
            <ArrowLeft size={14} />
            {libraryMode ? '내 자료함' : '자료 목록'}
          </button>
        )}
        <div className="relative" data-tour="me-class-select">
          {classDropdownOpen && <div className="fixed inset-0 z-40" onClick={() => setClassDropdownOpen(false)} />}
          <button
            onClick={() => setClassDropdownOpen(o => !o)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:bg-primary-container/50 transition-all font-semibold text-[15px]"
          >
            {libraryMode ? '클래스별 보기' : (selectedClass ? selectedClass.name : '클래스별 보기')}
            <ChevronDown size={15} className="text-on-surface-variant" />
          </button>
          {classDropdownOpen && (
            <div className="absolute top-full mt-2 left-0 bg-surface-container-lowest rounded-xl shadow-lg border border-slate-200 dark:border-slate-700 z-50 min-w-[200px] overflow-hidden">
              {classes.length === 0 ? (
                <p className="px-4 py-3 text-sm text-on-surface-variant font-bold">클래스 없음</p>
              ) : classes.map(cls => (
                <button
                  key={cls.id}
                  onClick={() => { setSelectedClass(cls); setLibraryMode(false); setClassDropdownOpen(false); fetchMaterials(cls.id); fetchFolders(cls.id); setIsEditorOpen(false); resetForm(); }}
                  className="w-full text-left px-4 py-3 hover:bg-surface-container-low transition-colors text-sm font-bold"
                >
                  {cls.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          data-tour="me-library-btn"
          onClick={() => { setClassDropdownOpen(false); setLibraryMode(true); setSelectedClass(null); setIsEditorOpen(false); resetForm(); fetchLibraryMaterials(); fetchFolders(null); }}
          title="클래스 선택 없이 바로 자료를 쓰고, 나중에 학교 프로젝트 주차나 클래스에 쓸 수 있습니다"
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border transition-all font-semibold text-[15px] ${
            libraryMode
              ? 'bg-primary-container border-primary/40 text-primary'
              : 'border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:bg-primary-container/50'
          }`}
        >
          <Library size={15} /> 내 자료함
        </button>

        {/* 배정받은 프로젝트 반은 "내 버전" 수정만 가능 — 새 자료는 만들 수 없다(권한상 저장도 거부됨) */}
        {(selectedClass || libraryMode) && !isEditorOpen && !(!libraryMode && (selectedClass?._assignedOnly || (selectedClass?.parent_class_id && selectedClass?.teacher_id && selectedClass.teacher_id !== user?.id))) && (
          <button
            data-tour="me-new-btn"
            onClick={() => { setClassDropdownOpen(false); handleNew(); }}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 font-bold text-[15px] text-white transition-all"
          >
            <Plus size={15} /> 새 자료 작성
          </button>
        )}
        {(selectedClass || libraryMode) && !isEditorOpen && (
          <button
            data-tour="me-ai-btn"
            onClick={() => { setClassDropdownOpen(false); isDemoTeacher(user) ? showActionToast('체험에서는 AI 기능을 쓸 수 없어요. 가입하면 바로 쓸 수 있어요!') : setAiIdeaModalOpen(true); }}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-surface-container-lowest hover:bg-primary-container/50 text-on-surface font-semibold text-[15px] transition-all"
          >
            <Wand2 size={15} /> AI와 아이디어로 만들기
          </button>
        )}
        {!isEditorOpen && !isDemoTeacher(user) && (
          <button
            type="button"
            onClick={() => setListHelpSignal(n => n + 1)}
            title="이 화면 도움말"
            aria-label="이 화면 도움말"
            className="ml-auto w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-primary bg-primary-container hover:bg-primary-container/70 transition-colors"
          >
            <HelpCircle size={16} />
          </button>
        )}
      </div>

      {aiIdeaModalOpen && (
        <div className="fixed inset-0 z-[9998] bg-black/40 flex items-center justify-center p-4" onClick={() => setAiIdeaModalOpen(false)}>
          <div
            className="bg-white rounded-3xl shadow-xl w-full max-w-lg p-6 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="text-lg font-black text-on-surface flex items-center gap-2">
              <Wand2 size={18} className="text-primary" /> 아이디어로 자료 만들기
            </h3>
            <p className="text-xs font-bold text-on-surface-variant">
              떠오른 아이디어를 자유롭게 적어주시면, AI가 몇 가지 질문을 드리고 기획서(PRD)를 만들어 확인시켜드려요.
            </p>
            <textarea
              value={aiIdeaText}
              onChange={e => setAiIdeaText(e.target.value)}
              placeholder="예: 3단원 광합성 수업에 모둠 실험 활동을 넣고 싶어요"
              rows={5}
              className="w-full px-4 py-3 rounded-2xl border-2 border-surface-container focus:border-primary/40 outline-none text-sm resize-none"
            />
            <div className="flex gap-2.5">
              <button
                onClick={() => setAiIdeaModalOpen(false)}
                className="flex-1 px-4 py-2.5 rounded-xl bg-surface-container text-on-surface-variant font-black text-sm hover:bg-surface-container-high transition-all"
              >
                취소
              </button>
              <button
                onClick={handleStartAiIdea}
                disabled={!aiIdeaText.trim()}
                className="flex-1 px-4 py-2.5 rounded-xl btn-gradient text-white font-black text-sm shadow-lg disabled:opacity-50 transition-all"
              >
                다음
              </button>
            </div>
          </div>
        </div>
      )}

      {aiWizardOpen && (
        <IdeaPRDWizard
          ideaContent={aiIdeaText}
          format="material"
          relatedMaterials={[]}
          classId={libraryMode ? undefined : selectedClass?.id}
          onClose={() => setAiWizardOpen(false)}
          onApprove={handleAiWizardApprove}
        />
      )}

      {/* ── 에디터 패널 ── */}
      {isEditorOpen && (
        <div className="bg-white rounded-3xl border border-surface-container shadow-sm">

          {/* 에디터 헤더 */}
          <div className="border-b border-surface-container bg-surface-container-low rounded-t-3xl">
            {/* 한 계획서에서 차시별로 나뉘어 만들어진 자료 — 차시끼리 바로 오가는 탭 */}
            {(() => {
              const planId = editingMaterial?.source_lesson_plan_id;
              if (!planId) return null;
              const group = materials.filter(m => m.source_lesson_plan_id === planId).sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
              if (group.length < 2) return null;
              return (
                <div className="flex items-center gap-2 flex-wrap px-3 sm:px-5 pt-3">
                  <span className="text-[13px] font-semibold text-on-surface-variant">이 계획서의 차시별 자료</span>
                  {group.map((m, i) => {
                    const active = m.id === editingMaterial?.id;
                    return (
                      <button key={m.id} type="button" onClick={() => { if (!active) handleEdit(m); }} title={m.title}
                        className={`max-w-[220px] truncate rounded-full px-3 py-1 text-[14px] font-semibold border transition-colors ${active ? 'bg-primary text-white border-primary' : 'bg-surface-container-lowest text-on-surface-variant border-slate-200 dark:border-slate-600 hover:border-primary/50'}`}>
                        {i + 1}/{group.length}차시{active ? ' · 보는 중' : ''}
                      </button>
                    );
                  })}
                </div>
              );
            })()}
            {/* 1줄: 목록 이동 + 제목 + 뷰 모드 + 저장(가장 중요한 것만). 모바일은 폭이 부족하면 줄바꿈 */}
            <div className="flex items-center flex-wrap gap-2 px-3 sm:px-5 pt-4 pb-3.5">
              <span className="hidden sm:inline-block font-bold text-xs text-on-surface-variant truncate">
                {libraryMode
                  ? (editingMaterial ? '공통 자료 수정' : '새 공통 자료 작성')
                  : (editingMaterial ? '수업 자료 수정' : '새 수업 자료 작성')}
              </span>
              <div className="flex items-center gap-2 ml-auto shrink-0">
                <button
                  type="button"
                  onClick={() => setEditorHelpSignal(n => n + 1)}
                  title="이 화면 도움말"
                  aria-label="이 화면 도움말"
                  className="flex items-center justify-center w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-surface-container-lowest text-primary hover:bg-primary-container/50 transition-all shrink-0"
                >
                  <HelpCircle size={16} />
                </button>
                {/* 미리보기: 학생 화면처럼 목차와 함께 전체화면으로 연다 */}
                <button
                  data-tour="me-preview"
                  onClick={() => setFullscreenPreview({ title, content, links: activityLinks, attachments, viewerStyle, answersSource: editingMaterial?.content ? editingMaterial : null })}
                  title="학생 화면처럼 전체화면으로 미리보기"
                  className="flex items-center gap-1 sm:gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-surface-container-lowest text-[14px] font-semibold text-on-surface hover:text-primary hover:bg-primary-container/50 transition-all shrink-0"
                >
                  <Eye size={15} />
                  <span className="hidden sm:inline">미리보기</span>
                </button>
                {/* 저장 (가장 중요한 동작이므로 항상 눈에 띄게 우측 고정) */}
                <button
                  onClick={handleSave}
                  disabled={saving || uploading}
                  title={uploading ? '이미지 업로드 완료 후 저장 가능합니다' : undefined}
                  className="flex items-center gap-1.5 px-5 py-2 bg-primary hover:bg-primary/90 rounded-xl font-bold text-[14px] text-white transition-all disabled:opacity-50 shrink-0"
                >
                  {(saving || uploading) ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                  {editingMaterial ? '수정 완료' : '저장'}
                </button>
              </div>
            </div>

            {/* 2줄: 부가 도구 — 1줄과 위계를 구분 */}
            <div data-tour="me-tools" className="flex items-center flex-wrap gap-x-3 gap-y-2.5 px-3 sm:px-5 pb-4">
              {cameFromIdeaRecord && (
                <button
                  onClick={() => navigate('/ideas')}
                  title="아이디어 기록 페이지로 돌아갑니다"
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary-container text-primary hover:opacity-80 font-semibold text-[14px] transition-opacity"
                >
                  <Lightbulb size={15} /> 아이디어 기록으로
                </button>
              )}
              {/* AI로 정리 */}
              <button
                onClick={() => (isDemoTeacher(user) ? showActionToast('체험에서는 AI 기능을 쓸 수 없어요. 가입하면 바로 쓸 수 있어요!') : setShowAiReorganize(true))}
                disabled={!content.trim()}
                title={content.trim() ? 'AI로 학습 가이드/발표 자료 정리' : '내용을 먼저 작성해주세요'}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary-container text-primary hover:bg-primary-container/70 font-semibold text-[14px] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Sparkles size={15} /> AI로 정리
              </button>
              {/* 오탈자 검수 */}
              <button
                onClick={() => (isDemoTeacher(user) ? showActionToast('체험에서는 AI 기능을 쓸 수 없어요. 가입하면 바로 쓸 수 있어요!') : setShowProofread(true))}
                disabled={!content.trim()}
                title={content.trim() ? 'AI로 맞춤법·오탈자만 검수' : '내용을 먼저 작성해주세요'}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary-container text-primary hover:bg-primary-container/70 font-semibold text-[14px] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <SpellCheck2 size={15} /> 오탈자 검수
              </button>
              {/* AI 정리 히스토리 */}
              {aiVersions.length > 0 && (
                <div className="relative">
                  <button
                    onClick={() => setShowVersionMenu(o => !o)}
                    title="AI로 정리한 이전 결과 보기"
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary-container text-primary hover:bg-primary-container/70 font-semibold text-[14px] transition-colors"
                  >
                    <History size={15} /> 정리 히스토리 ({aiVersions.length})
                  </button>
                  {showVersionMenu && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setShowVersionMenu(false)} />
                      <div className="absolute top-full mt-2 right-0 bg-white rounded-2xl shadow-xl border border-surface-container z-50 w-72 overflow-hidden">
                        <p className="px-4 pt-3 pb-2 text-[11px] font-black uppercase tracking-widest text-on-surface-variant">
                          AI 정리 결과 목록
                        </p>
                        <div className="max-h-64 overflow-y-auto">
                          {aiVersions.map(v => (
                            <div key={v.id} className="flex items-center group hover:bg-surface-container-low transition-colors">
                              <button
                                onClick={() => {
                                  setShowVersionMenu(false);
                                  // 원본(content)은 건드리지 않고, 이 버전만 발표 모드로 열어서 보기/편집한다
                                  setPresentingMaterial({
                                    id: editingMaterial?.id ?? 'draft',
                                    class_id: selectedClass?.id ?? null,
                                    week_number: weekNumber,
                                    title: `${title.trim() || '(제목 없음)'} · ${v.label}`,
                                    content: v.content,
                                    url: '',
                                    activity_urls: activityLinks,
                                    attachments,
                                    is_published: isPublished,
                                    created_at: v.created_at,
                                    updated_at: new Date().toISOString(),
                                  });
                                  setPresentingOnSave(() => (updated: string) => {
                                    setAiVersions(prev => prev.map(x => x.id === v.id ? { ...x, content: updated } : x));
                                  });
                                }}
                                className="flex-1 min-w-0 flex items-center gap-2 text-left pl-4 pr-2 py-2.5"
                              >
                                {v.mode === 'guide'
                                  ? <BookOpen size={13} className="text-primary shrink-0" />
                                  : <Presentation size={13} className="text-violet-600 shrink-0" />}
                                <span className="flex-1 min-w-0">
                                  <span className="block text-xs font-black truncate">{v.label}</span>
                                  <span className="block text-[10px] font-bold text-on-surface-variant">{formatVersionDate(v.created_at)}</span>
                                </span>
                              </button>
                              <button
                                onClick={() => handleDeleteAiVersion(v)}
                                title="이 버전 삭제"
                                className="shrink-0 p-1.5 mr-2 rounded-lg text-on-surface-variant hover:bg-red-50 hover:text-red-600 transition-colors opacity-0 group-hover:opacity-100"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
              {/* 계획서 만들기 */}
              <button
                onClick={() => (isDemoTeacher(user) ? showActionToast('체험에서는 AI 기능을 쓸 수 없어요. 가입하면 바로 쓸 수 있어요!') : setShowLessonPlan(true))}
                disabled={!content.trim() || !editingMaterial}
                title={!editingMaterial ? '먼저 저장한 뒤 이용할 수 있습니다' : (content.trim() ? '수업 자료로 제출용 계획서 초안 만들기' : '내용을 먼저 작성해주세요')}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary-container text-primary hover:bg-primary-container/70 font-semibold text-[14px] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <FileText size={15} /> 계획서 만들기
              </button>
              {/* 계획서 기반 초안 생성 시 함께 받은 확장 가이드 — 언제든 다시 열어볼 수 있는 토글 */}
              {expansionGuide && expansionGuide.length > 0 && (
                <button
                  onClick={() => setShowExpansionGuide(o => !o)}
                  title="이 초안을 어떻게 확장하면 좋을지 AI 제안 보기"
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold text-[14px] transition-colors ${
                    showExpansionGuide ? 'bg-amber-500 text-white' : 'bg-amber-100 text-amber-700 hover:bg-amber-200'
                  }`}
                >
                  <Lightbulb size={15} /> 확장 가이드
                </button>
              )}
              {/* 계획서에서 "가이드 만든 뒤 슬라이드도"를 고른 경우 — 가이드를 다듬은 뒤 같은 계획서로 슬라이드 만들기 */}
              {(thenSlide || needsSlideForPlanId) && (
                <button
                  onClick={() => navigate('/teaching-tools', {
                    state: {
                      activeToolId: 'slide-deck',
                      returnToPlanId: (returnToPlanId ?? needsSlideForPlanId) ?? undefined,
                      draftSlide: thenSlide
                        ? { noteId: '', title: thenSlide.title, content: thenSlide.content, classId: thenSlide.classId }
                        : { noteId: '', title: title || '수업 슬라이드', content, classId: editingMaterial?.class_id ?? selectedClass?.id ?? null },
                    },
                  })}
                  title="가이드를 다 다듬었다면, 같은 계획서로 슬라이드를 이어서 만들어요"
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-white hover:opacity-90 font-semibold text-[14px] transition-colors whitespace-nowrap"
                >
                  <Presentation size={15} /> {thenSlide ? '이어서 슬라이드 만들기' : '슬라이드 만들기'}
                </button>
              )}
              {/* 편집 중인 내용을 바로 발표 모드로 */}
              <button
                onClick={() => {
                  setPresentingMaterial({
                    id: editingMaterial?.id ?? 'draft',
                    class_id: selectedClass?.id ?? '',
                    week_number: weekNumber,
                    title: title.trim() || '(제목 없음)',
                    content,
                    url: '',
                    activity_urls: activityLinks,
                    attachments,
                    is_published: isPublished,
                    created_at: editingMaterial?.created_at ?? new Date().toISOString(),
                    updated_at: new Date().toISOString(),
                  });
                  // 발표 화면에서 슬라이드를 편집해도 원본(content)은 건드리지 않는다 — 편집은 발표 세션 내에서만 반영
                  setPresentingOnSave(() => () => {});
                }}
                disabled={!content.trim()}
                title={content.trim() ? '지금 편집 중인 내용을 바로 발표 모드로 보기' : '내용을 먼저 작성해주세요'}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary-container text-primary hover:bg-primary-container/70 font-semibold text-[14px] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Presentation size={15} /> 발표
              </button>

              <div className="w-px h-4 bg-surface-container mx-0.5" />

              {/* 다른 클래스에서 가져오기 */}
              <button
                onClick={() => setShowImportModal(true)}
                title="다른 클래스·공통 자료함에서 가져오기"
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-primary font-semibold text-[14px] transition-colors"
              >
                <Download size={15} /> 가져오기
              </button>
              {/* 표지 설정 — PDF 다운로드 시 맨 앞에 자동으로 붙는 표지 페이지 */}
              <button
                onClick={() => setShowCoverModal(true)}
                title="PDF 표지 설정"
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-primary font-semibold text-[14px] transition-colors"
              >
                <ImageIcon size={15} /> 표지
              </button>
              {/* PDF 다운로드 — 화면에 보이는 서식 그대로 브라우저 인쇄를 통해 PDF로 저장 */}
              <button
                onClick={handlePrintPdf}
                disabled={!content.trim()}
                title={content.trim() ? '지금 작성된 내용을 PDF로 다운로드 (인쇄창에서 "PDF로 저장" 선택)' : '내용을 먼저 작성해주세요'}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-primary font-semibold text-[14px] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <FileDown size={15} /> PDF 다운로드
              </button>
            </div>
          </div>

          {/* 메타 정보 입력 */}
          <div className="flex flex-wrap gap-2.5 px-5 py-3 border-b border-surface-container bg-surface-container-low/50">
            {editingMaterial?.plan_origin_id && (
              <p className="basis-full text-[13px] leading-relaxed rounded-xl bg-primary-container/50 text-on-surface px-3.5 py-2.5">
                <b>내 수업용으로 고친 자료예요.</b> 학생이 쓴 답은 원본에 함께 저장돼요. 내용·그림·설명은 마음껏 고쳐도 되지만,
                <b> 원본의 입력칸(빈 칸, [ ], ___)은 그대로</b> 두어야 해요. 새 입력칸은 <b>글 맨 뒤에만</b> 더할 수 있어요.
              </p>
            )}
            {!libraryMode && (
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-xs font-black text-on-surface-variant whitespace-nowrap">{unit}</span>
                <input
                  type="number"
                  min={1}
                  value={weekNumber}
                  onChange={e => setWeekNumber(Math.max(1, Number(e.target.value) || 1))}
                  className="w-16 px-2 py-2 bg-white rounded-xl border border-surface-container font-black text-sm text-center focus:outline-none focus:border-primary/40"
                />
              </div>
            )}
            <input
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              data-tour="me-title"
              placeholder="자료 제목을 입력하세요 *"
              className="flex-1 min-w-[180px] px-4 py-2 bg-white rounded-xl border border-surface-container font-black text-sm focus:outline-none focus:border-primary/40"
            />
            <label className="flex items-center gap-1.5 shrink-0" title={viewerStyleInfo(viewerStyle).desc}>
              <span className="text-xs font-black text-on-surface-variant">보기 모양</span>
              <select
                value={viewerStyle}
                onChange={e => setViewerStyle(normalizeViewerStyle(e.target.value))}
                data-tour="me-viewer-style"
                className="px-2.5 py-2 bg-white rounded-xl border border-surface-container font-black text-xs focus:outline-none focus:border-primary/40"
              >
                {VIEWER_STYLES.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>
              <span className="hidden md:inline text-[11px] text-on-surface-variant">{viewerStyleInfo(viewerStyle).grade}</span>
            </label>
          </div>

          {/* 연결할 활동 앱 URL — 학생 화면에 "체험해보기" 버튼으로 표시됨. 여러 개 연결 가능. 관리자 전용 베타 */}
          {profile?.plan === 'admin' && (
          <div className="flex flex-col gap-1.5 px-5 py-2.5 border-b border-surface-container bg-surface-container-low/50">
            {activityLinks.map((link, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <Link2 size={14} className="shrink-0 text-on-surface-variant" />
                <input
                  type="text"
                  value={link.label}
                  onChange={e => setActivityLinks(prev => prev.map((l, idx) => idx === i ? { ...l, label: e.target.value } : l))}
                  placeholder="버튼 이름 (선택)"
                  className="w-32 shrink-0 px-3 py-1.5 bg-white rounded-lg border border-surface-container text-xs font-bold focus:outline-none focus:border-primary/40"
                />
                <input
                  type="text"
                  value={link.url}
                  onChange={e => setActivityLinks(prev => prev.map((l, idx) => idx === i ? { ...l, url: e.target.value } : l))}
                  placeholder="URL"
                  className="flex-1 min-w-0 px-3 py-1.5 bg-white rounded-lg border border-surface-container text-xs font-bold focus:outline-none focus:border-primary/40"
                />
                <button
                  type="button"
                  onClick={() => setActivityLinks(prev => prev.filter((_, idx) => idx !== i))}
                  title="삭제"
                  className="shrink-0 p-1.5 rounded-lg text-on-surface-variant hover:bg-red-50 hover:text-red-600 transition-colors"
                >
                  <XIcon size={13} />
                </button>
              </div>
            ))}
            <div className="flex items-center gap-1.5">
              <Link2 size={14} className="shrink-0 text-on-surface-variant" />
              <input
                type="text"
                value={newLinkUrl}
                onChange={e => setNewLinkUrl(e.target.value)}
                onBlur={() => {
                  // 입력만 해 두고 다른 곳(저장·미리보기 등)을 눌러도 링크가 빠지지 않게 자동으로 추가한다
                  if (newLinkUrl.trim()) {
                    setActivityLinks(prev => [...prev, { url: newLinkUrl.trim(), label: '' }]);
                    setNewLinkUrl('');
                  }
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter' && newLinkUrl.trim()) {
                    setActivityLinks(prev => [...prev, { url: newLinkUrl.trim(), label: '' }]);
                    setNewLinkUrl('');
                  }
                }}
                placeholder="연결할 활동 앱 URL 입력 후 Enter (선택) — 여러 개 추가 가능"
                className="flex-1 min-w-0 px-3 py-1.5 bg-white rounded-lg border border-surface-container text-xs font-bold focus:outline-none focus:border-primary/40"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newLinkUrl.trim()) return;
                  setActivityLinks(prev => [...prev, { url: newLinkUrl.trim(), label: '' }]);
                  setNewLinkUrl('');
                }}
                disabled={!newLinkUrl.trim()}
                title="추가"
                className="shrink-0 p-1.5 rounded-lg bg-white border border-surface-container text-on-surface-variant hover:text-primary hover:border-primary/30 transition-colors disabled:opacity-40"
              >
                <Plus size={13} />
              </button>
              <button
                type="button"
                onClick={() => setShowAiServicePicker(true)}
                className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-surface-container text-on-surface-variant hover:text-primary hover:border-primary/30 font-bold text-[11px] transition-colors"
              >
                <Search size={11} /> 찾아보기
              </button>
            </div>
            <p className="pl-6 text-[11px] text-on-surface-variant">주소를 쓰고 Enter 또는 + 를 누르면 목록에 추가돼요. 다른 곳을 눌러도 자동으로 추가돼요.</p>
          </div>
          )}

          {/* 수업 첨부파일 — 클래스에 연결하면 그대로 따라가고, 수업 화면(학생 포함)에서 내려받을 수 있다 */}
          <div {...plainDrop(files => handleUploadAttachments(files), { multiple: true, disabled: attachUploading })} className="data-[over=true]:bg-primary/10 flex flex-wrap items-center gap-1.5 px-5 py-2.5 border-b border-surface-container bg-surface-container-low/50">
            <input
              ref={attachInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={e => handleUploadAttachments(e.target.files)}
            />
            <button
              type="button"
              onClick={() => attachInputRef.current?.click()}
              disabled={attachUploading}
              className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-surface-container text-on-surface-variant hover:text-primary hover:border-primary/30 font-bold text-[11px] transition-colors disabled:opacity-50"
            >
              <Paperclip size={12} /> {attachUploading ? '올리는 중...' : '수업 첨부파일 추가 · 끌어다 놓기'}
            </button>
            {attachments.length === 0 && !attachUploading && (
              <span className="text-[11px] font-bold text-on-surface-variant/60">여기에 올린 파일은 클래스에 연결해도 다시 올릴 필요가 없어요</span>
            )}
            {attachments.map((a, i) => (
              <span key={`${a.path}-${i}`} className="flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-lg bg-white border border-surface-container text-xs font-bold max-w-[240px]">
                <span className="truncate">{a.name}</span>
                <span className="shrink-0 text-[10px] opacity-50">{formatFileSize(a.size)}</span>
                <button
                  type="button"
                  onClick={() => setAttachments(prev => prev.filter((_, idx) => idx !== i))}
                  title="목록에서 제거"
                  className="shrink-0 p-1 rounded-md text-on-surface-variant hover:bg-red-50 hover:text-red-600 transition-colors"
                >
                  <XIcon size={11} />
                </button>
              </span>
            ))}
          </div>

          {/* 확장 가이드 팝업 — 닫아도 expansionGuide 자체는 유지되어 위 토글 버튼으로 다시 열 수 있다 */}
          {showExpansionGuide && expansionGuide && expansionGuide.length > 0 && (
            <div className="mx-5 mt-3 p-4 bg-amber-50 border border-amber-200 rounded-2xl relative">
              <button
                onClick={() => setShowExpansionGuide(false)}
                title="닫기 (다시 보려면 위 '확장 가이드' 버튼을 눌러주세요)"
                className="absolute top-3 right-3 p-1 rounded-lg text-amber-700 hover:bg-amber-100 transition-colors"
              >
                <XIcon size={14} />
              </button>
              <p className="flex items-center gap-1.5 text-xs font-black text-amber-800 mb-2">
                <Lightbulb size={13} /> 이렇게 이어서 확장해보세요
              </p>
              <ul className="space-y-1.5">
                {expansionGuide.map((tip, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs font-bold text-amber-900">
                    <span className="shrink-0 mt-0.5">·</span>
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* 계획서 기반 초안 생성 시 AI가 구체적인 내용을 채우지 못하고 남겨둔 부분이 있을 때 안내 */}
          {content.includes('여기에 구체적인 내용을 입력해 주세요') && (
            <div className="flex items-start gap-2 mx-5 mt-3 p-3 bg-amber-50 border border-amber-200 rounded-xl">
              <Pencil size={14} className="shrink-0 mt-0.5 text-amber-600" />
              <p className="text-xs font-bold text-amber-800">
                직접 입력이 필요한 부분이 있어요. 아래 <span className="font-black">[여기에 구체적인 내용을 입력해 주세요]</span> 표시를 찾아 실제 내용으로 채워주세요.
              </p>
            </div>
          )}

          <div className="mx-5 mt-4 mb-5 grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          {/* 학생이 직접 입력할 수 있는 요소 안내 */}
          <details className="group rounded-xl border border-slate-200 dark:border-slate-700 bg-surface-container-lowest">
            <summary className="flex items-center gap-2 px-3.5 py-2.5 cursor-pointer list-none select-none">
              <PenLine size={16} className="shrink-0 text-primary" />
              <span className="flex-1 text-[15px] font-bold text-on-surface">학생이 직접 적는 칸 만드는 법</span>
              <ChevronDown size={16} className="shrink-0 text-primary transition-transform group-open:rotate-180" />
            </summary>
            <div className="px-3.5 pb-3.5 pt-1 space-y-2.5 text-[14px] text-on-surface leading-relaxed">
              <p>
                글 쓰는 곳에서 <code className="px-1 rounded bg-white/80">/</code> 를 누르고 <span className="font-bold">"학생 입력"</span>이라고 검색해 보세요.
                아래 3가지 중 하나를 고르면 자료에 바로 들어가고, 학생 화면에서는 <span className="font-bold">직접 적는 칸</span>이 돼요. 표는 필요할 때만 쓰면 돼요.
              </p>
              <ul className="space-y-2">
                <li>
                  <span className="font-bold">✍ 메모 표</span> — 번호와 빈 칸이 있는 표가 들어가요. 학생은 <span className="font-bold">비어 있는 칸</span>에 글을 적어요. 이미 글자가 적힌 칸은 그대로 보여요.
                </li>
                <li>
                  <span className="font-bold">☑ 체크 항목</span> — 학생이 눌러서 체크하는 네모 칸이 들어가요. 뒤에 문장을 이어서 쓰세요. 예) 불편함을 3개 적었어요.
                </li>
                <li>
                  <span className="font-bold">＿ 밑줄 빈칸</span> — "답: ______" 이 들어가요. 학생은 밑줄 자리에 한 줄을 적어요. "답:" 대신 원하는 질문으로 바꿔 쓰세요. 예) 좋아하는 장르는 ______
                </li>
                <li>
                  <span className="font-bold">▭ 넓은 칸</span> — 화면 너비의 큰 입력 칸이 들어가요. 소감이나 생각처럼 길게 쓰는 답에 알맞아요. 칸 바로 위에 질문 문장을 쓰세요.
                </li>
              </ul>
              <ul className="list-disc pl-4 space-y-1 text-on-surface-variant">
                <li>편집 화면에서는 그냥 기호로 보여요. 위쪽 <span className="font-bold">미리보기</span>를 누르면 학생 화면처럼 적어볼 수 있어요. (미리보기에서 적은 내용은 저장되지 않아요)</li>
                <li>학생이 실제로 적으려면 <span className="font-bold">반에 연결하고 공개</span>한 자료여야 해요.</li>
                <li>학생이 적은 답은 자료 목록의 <PenLine size={11} className="inline -mt-0.5" /> <span className="font-bold">학생 답변 보기</span> 버튼에서 학생별로 볼 수 있어요.</li>
                <li>학생이 답을 적기 시작한 뒤에는 적는 칸을 <span className="font-bold">중간에 넣거나 지우지 마세요.</span> 위에서부터 순서대로 답을 저장해서, 뒤쪽 칸의 답이 한 칸씩 밀릴 수 있어요. (글 고치기, 줄 추가는 괜찮아요)</li>
                <li>직접 쓰고 싶다면: 체크 칸은 문장 맨 앞에 <code className="px-1 rounded bg-white/80">[ ]</code>, 밑줄 칸은 <code className="px-1 rounded bg-white/80">_</code> 를 3개 이상 이어서 쓰면 돼요. (밑줄만 한 줄에 혼자 쓰면 구분선이 되니 앞에 글을 꼭 붙이세요)</li>
              </ul>
            </div>
          </details>

          {/* 보기 모양별 틀로 시작하기 — 글이 비어 있으면 펼쳐 보이고, 글이 있으면 한 줄로 접혀 있다 (위쪽 메뉴를 늘리지 않으려고 이 자리에 둠) */}
          <details open={content.trim() === ''} className="group rounded-xl border border-primary/30 bg-primary-container/40">
            <summary className="flex items-center gap-2 px-3.5 py-2.5 cursor-pointer list-none select-none">
              <span className="flex-1 text-[15px] font-bold text-on-surface">✨ 틀로 시작하기 <span className="font-normal text-on-surface-variant text-[14px]">— 누르면 예시가 들어가요</span></span>
              <ChevronDown size={14} className="shrink-0 text-primary transition-transform group-open:rotate-180" />
            </summary>
            <div className="px-3.5 pb-3 grid grid-cols-2 gap-2">
              {MATERIAL_TEMPLATES.map(tpl => (
                <button
                  key={tpl.style}
                  type="button"
                  onClick={async () => {
                    if (content.trim() !== '' && !await appConfirm('지금 쓴 글이 사라지고 틀로 바뀌어요. 계속할까요?')) return;
                    setContent(tpl.build(title));
                    setViewerStyle(tpl.style);
                  }}
                  className="text-left rounded-xl border border-slate-200 dark:border-slate-700 bg-surface-container-lowest px-3 py-2 hover:border-primary/50 transition-colors"
                >
                  <div className="text-[15px] font-bold text-on-surface">{tpl.icon} {tpl.name}</div>
                  <div className="text-[14px] text-on-surface-variant mt-0.5">{tpl.hint}</div>
                </button>
              ))}
            </div>
          </details>
          </div>

          {/* 편집 / 미리보기 영역 */}
          <div data-tour="me-editor">
          <RichEditor
            value={content}
            onChange={setContent}
            onUploadImage={handleUploadImage}
            uploading={uploading}
            toolbarRoundedClassName=""
            contentRoundedClassName="rounded-b-3xl"
            classId={selectedClass?.id}
          />
          </div>

          {/* 하단 액션 바. 설명 텍스트는 모바일에서 숨기고, 취소/저장 버튼은 항상 오른쪽 고정 */}
          <div data-tour="me-bottom" className="flex flex-wrap items-center gap-3 px-4 sm:px-5 py-3 sm:py-4 border-t border-surface-container bg-surface-container-low/50">
            {libraryMode ? (
              <p className="hidden sm:flex min-w-0 text-xs font-bold text-on-surface-variant opacity-60 items-center gap-1.5">
                <Library size={14} className="shrink-0" /> 내 자료함은 자료의 원본 보관함이에요. 학교 프로젝트 주차 계획에서 고르거나 “수업에 쓰기”를 하면 학생에게 보여요.
              </p>
            ) : (
              <>
                {/* 공개 토글 */}
                <button
                  onClick={() => setIsPublished(p => !p)}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl border-2 font-black text-sm transition-all shrink-0 ${
                    isPublished
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                      : 'bg-white border-surface-container text-on-surface-variant hover:border-primary/20'
                  }`}
                >
                  {isPublished ? <><Globe size={14} /> 학생 공개 중</> : <><Lock size={14} /> 비공개</>}
                </button>
                <p className="hidden sm:block text-xs font-bold text-on-surface-variant opacity-60">
                  {isPublished ? '학생이 수업자료 탭에서 볼 수 있습니다' : '저장 후 공개 여부를 설정하세요'}
                </p>
              </>
            )}
            <div className="flex items-center gap-3 ml-auto shrink-0">
              <button
                onClick={closeEditor}
                className="px-4 py-2 rounded-xl font-bold text-sm text-on-surface-variant hover:bg-surface-container transition-colors"
              >
                닫기
              </button>
              <button
                onClick={handleSave}
                disabled={saving || uploading}
                title={uploading ? '이미지 업로드 완료 후 저장 가능합니다' : undefined}
                className="flex items-center gap-2 px-6 py-2.5 btn-gradient rounded-xl font-black text-sm text-white shadow-lg hover:scale-[1.02] active:scale-95 transition-all disabled:opacity-50"
              >
                {saving ? <Loader2 size={15} className="animate-spin" /> : uploading ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                {uploading ? '이미지 업로드 중...' : editingMaterial ? '수정 완료' : '저장'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 자동 저장 상태 — 본문을 스크롤해도 항상 보이도록 화면에 고정 */}
      {isEditorOpen && autoSaveStatus !== 'idle' && (
        <div className="fixed bottom-40 sm:bottom-24 right-4 sm:right-5 z-[60] flex items-center gap-1.5 px-3.5 py-2 rounded-full shadow-lg font-bold text-xs bg-white border border-surface-container">
          {autoSaveStatus === 'saving' ? (
            <span className="text-on-surface-variant flex items-center gap-1.5">
              <Loader2 size={12} className="animate-spin" /> 자동 저장 중...
            </span>
          ) : autoSaveStatus === 'error' ? (
            <span className="text-red-600 flex items-center gap-1.5">
              <Save size={12} /> 저장 실패 — 내용을 수정하면 다시 시도합니다
            </span>
          ) : (
            <span className="text-emerald-600 flex items-center gap-1.5">
              <Save size={12} /> 자동 저장됨
            </span>
          )}
        </div>
      )}

      {/* ── 자료 목록 ── */}
      {(selectedClass || libraryMode) && !isEditorOpen && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[17px] font-bold text-on-surface">
              {libraryMode ? `내 자료함 (${materials.length}개)` : `${selectedClass.name} 수업 자료 (${materials.length}개)`}
            </p>
          </div>
          {libraryMode && classes.some(c => c._assignedOnly) && (
            <p className="text-[13px] text-on-surface-variant -mt-1">
              배정받은 반의 자료(내 버전 포함)는 위쪽 “클래스별 보기”에서 반을 고르면 볼 수 있어요.
            </p>
          )}

          {/* 공통 자료함: 쓰는 곳 필터 */}
          {libraryMode && (
            <div className="flex items-center flex-wrap gap-1.5">
              <span className="w-11 shrink-0 text-[13px] font-black text-on-surface-variant">상태</span>
              {([['all', '전체'], ['project', '학교 프로젝트에 쓰는 중'], ['class', '클래스에 쓰는 중'], ['none', '아직 안 씀']] as const).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setUsageFilter(key)}
                  className={`px-3.5 py-2 rounded-full font-semibold text-[14px] transition-colors ${
                    usageFilter === key ? 'bg-primary text-white' : 'bg-surface-container-low text-on-surface hover:bg-primary-container/50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {/* 자료 찾기: 검색 + 정렬 */}
          <div className="flex items-center flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none" />
              <input
                type="text"
                value={searchText}
                onChange={e => setSearchText(e.target.value)}
                placeholder="제목이나 내용으로 자료 찾기"
                className="w-full pl-9 pr-9 py-2 rounded-full border border-slate-200 bg-surface-container-lowest text-[14px] focus:outline-none focus:border-primary"
              />
              {searchText && (
                <button onClick={() => setSearchText('')} title="검색어 지우기"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-on-surface-variant hover:bg-black/5">
                  <XIcon size={14} />
                </button>
              )}
            </div>
            <div className="inline-flex rounded-full border border-slate-200 overflow-hidden text-[14px] font-semibold">
              {([['week', '주차순'], ['recent', '최근 입력순']] as const).map(([key, label]) => (
                <button key={key} onClick={() => setSortMode(key)}
                  className={`px-3.5 py-2 transition-colors ${sortMode === key ? 'bg-primary text-white' : 'bg-surface-container-lowest text-on-surface hover:bg-primary-container/50'}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* 파인더식 폴더: 왼쪽 폴더 목록 + 오른쪽 그 폴더 안의 내용 */}
          <div data-folder-ui className={`flex flex-col md:flex-row gap-4 items-start ${libraryMode ? 'pt-3 border-t border-slate-200' : ''}`}>
            <aside className={`${folderDrawerOpen ? 'block' : 'hidden'} md:block w-full md:w-60 shrink-0 rounded-xl border border-slate-200 bg-surface-container-lowest p-2 md:sticky md:top-2 md:max-h-[70vh] overflow-y-auto`}>
              <p className="px-2 pt-1 pb-1.5 text-[13px] font-black text-on-surface-variant">폴더</p>
              <button
                type="button"
                onClick={() => { setActiveFolderId('all'); setFolderDrawerOpen(false); }}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-[14px] font-semibold text-left transition-colors ${activeFolderId === 'all' ? 'bg-primary-container text-primary font-bold' : 'text-on-surface hover:bg-surface-container-low'}`}
              >
                <LayoutGrid size={15} className="shrink-0 text-on-surface-variant" />
                <span className="flex-1 truncate">전체 자료</span>
                <span className="text-[12px] text-on-surface-variant">{materials.length}</span>
              </button>
              <button
                type="button"
                onClick={() => { setActiveFolderId(null); setFolderDrawerOpen(false); }}
                {...dropProps(null)}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-[14px] font-semibold text-left transition-colors ${
                  dropTargetId === 'root' ? 'outline outline-2 outline-dashed outline-primary bg-primary-container/60'
                    : activeFolderId === null ? 'bg-primary-container text-primary font-bold' : 'text-on-surface hover:bg-surface-container-low'}`}
              >
                <FolderOpen size={15} className="shrink-0 text-amber-500" />
                <span className="flex-1 truncate">내 자료함 (맨 위)</span>
              </button>
              <div className="mt-0.5">
                {childFoldersOf(null).map(f => renderFolderNode(f, 1))}
              </div>
              <button
                type="button"
                onClick={() => { setActiveFolderId('unfiled'); setFolderDrawerOpen(false); }}
                {...unfiledDropProps}
                className={`mt-0.5 w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-[14px] font-semibold text-left transition-colors ${
                  dropTargetId === 'unfiled' ? 'outline outline-2 outline-dashed outline-primary bg-primary-container/60'
                    : activeFolderId === 'unfiled' ? 'bg-primary-container text-primary font-bold' : 'text-on-surface-variant hover:bg-surface-container-low'}`}
              >
                <Folder size={15} className="shrink-0 text-slate-400" />
                <span className="flex-1 truncate">미지정</span>
                <span className="text-[12px] text-on-surface-variant">{unfiledCount}</span>
              </button>
              {folders.length === 0 && (
                <p className="px-2 py-3 text-[13px] text-on-surface-variant">아직 폴더가 없어요. 오른쪽 위의 '새 폴더'를 눌러 만들어 보세요.</p>
              )}
            </aside>

            <div className="min-w-0 flex-1 w-full space-y-3">
              {/* 경로 + 새 폴더 + 보기 방식 */}
              <div className="flex items-center flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setFolderDrawerOpen(v => !v)}
                  className="md:hidden flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-[14px] font-semibold text-on-surface hover:bg-surface-container-low"
                >
                  <Folder size={15} /> 폴더 목록 {folderDrawerOpen ? '닫기' : '열기'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveFolderId(currentFolderId ? (folders.find(f => f.id === currentFolderId)?.parent_id ?? null) : null)}
                  disabled={activeFolderId === 'all' || (currentFolderId === null && activeFolderId !== 'unfiled')}
                  title="한 단계 위로"
                  className="shrink-0 w-8 h-8 grid place-items-center rounded-lg border border-slate-200 text-on-surface hover:bg-surface-container-low disabled:opacity-35 disabled:cursor-default"
                >
                  <ArrowLeft size={15} />
                </button>
                <nav className="flex items-center flex-wrap gap-0.5 min-w-0 flex-1 max-sm:basis-full max-sm:order-last text-[14px] font-bold" aria-label="폴더 경로">
                  {activeFolderId === 'all' ? (
                    <span className="px-2 py-1 text-primary">전체 자료</span>
                  ) : (
                    <>
                      <button type="button" {...dropProps(null)} onClick={() => setActiveFolderId(null)}
                        className={`px-2 py-1 rounded-md hover:bg-primary-container/50 ${activeFolderId === null ? 'text-primary' : 'text-on-surface'} ${dropTargetId === 'root' ? 'outline outline-2 outline-dashed outline-primary' : ''}`}>
                        내 자료함
                      </button>
                      {folderPathOf(currentFolderId).map((f, i, arr) => (
                        <span key={f.id} className="flex items-center gap-0.5 min-w-0">
                          <ChevronRight size={13} className="shrink-0 text-on-surface-variant" />
                          <button type="button" {...dropProps(f.id)} onClick={() => setActiveFolderId(f.id)}
                            className={`px-2 py-1 rounded-md truncate max-w-[10rem] hover:bg-primary-container/50 ${i === arr.length - 1 ? 'text-primary' : 'text-on-surface'} ${dropTargetId === f.id ? 'outline outline-2 outline-dashed outline-primary' : ''}`}>
                            {f.name}
                          </button>
                        </span>
                      ))}
                      {activeFolderId === 'unfiled' && (
                        <span className="flex items-center gap-0.5">
                          <ChevronRight size={13} className="shrink-0 text-on-surface-variant" />
                          <span className="px-2 py-1 text-primary">미지정</span>
                        </span>
                      )}
                    </>
                  )}
                </nav>
                {newFolderOpen ? (
                  <div className="flex items-center gap-1">
                    <input
                      autoFocus
                      value={newFolderName}
                      onChange={e => setNewFolderName(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleCreateFolder(); if (e.key === 'Escape') { setNewFolderOpen(false); setNewFolderName(''); } }}
                      onBlur={() => { if (!newFolderName.trim()) setNewFolderOpen(false); }}
                      placeholder={currentFolderId ? `"${folders.find(f => f.id === currentFolderId)?.name ?? ''}" 안에 만들 폴더` : '새 폴더 이름'}
                      className="w-44 px-2.5 py-1.5 rounded-xl border border-surface-container text-[14px] font-semibold focus:outline-none focus:border-primary/40"
                    />
                    <button onClick={handleCreateFolder} className="p-1.5 rounded-lg bg-primary text-white"><Check size={14} /></button>
                  </div>
                ) : (
                  <button
                    onClick={() => {
                      if (currentFolderId && folderDepthOf(currentFolderId) >= MAX_FOLDER_DEPTH) { appToast(`폴더는 ${MAX_FOLDER_DEPTH}단계까지만 만들 수 있어요.`); return; }
                      setNewFolderOpen(true);
                    }}
                    title={currentFolderId ? '지금 보고 있는 폴더 안에 새 폴더를 만들어요' : '맨 위 단계에 새 폴더를 만들어요'}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 font-semibold text-[14px] text-on-surface hover:bg-surface-container-low transition-colors"
                  >
                    <FolderPlus size={15} /> 새 폴더
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
                  aria-pressed={selectMode}
                  title="여러 자료를 체크해서 한 번에 폴더로 옮겨요"
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border font-semibold text-[14px] transition-colors ${selectMode ? 'bg-primary text-white border-primary' : 'border-slate-200 text-on-surface hover:bg-surface-container-low'}`}
                >
                  <CheckSquare size={15} /> {selectMode ? '선택 끝내기' : '여러 개 선택'}
                </button>
                <div className="flex items-center gap-0.5">
                  <button type="button" onClick={handleUndoMove} disabled={moveHistoryRef.current.undo.length === 0}
                    title="방금 옮긴 것 되돌리기 (Cmd+Z)"
                    className="w-8 h-8 grid place-items-center rounded-lg border border-slate-200 text-on-surface hover:bg-surface-container-low disabled:opacity-35 disabled:cursor-default"><Undo2 size={15} /></button>
                  <button type="button" onClick={handleRedoMove} disabled={moveHistoryRef.current.redo.length === 0}
                    title="다시 실행 (Cmd+Shift+Z)"
                    className="w-8 h-8 grid place-items-center rounded-lg border border-slate-200 text-on-surface hover:bg-surface-container-low disabled:opacity-35 disabled:cursor-default"><Redo2 size={15} /></button>
                </div>
                <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-surface-container-low">
                  <button
                    onClick={() => changeViewLayout('card')}
                    title="카드로 보기"
                    className={`p-1.5 rounded-lg transition-colors ${viewLayout === 'card' ? 'bg-white text-primary shadow-sm' : 'text-on-surface-variant hover:bg-surface-container'}`}
                  >
                    <LayoutGrid size={14} />
                  </button>
                  <button
                    onClick={() => changeViewLayout('list')}
                    title="리스트로 보기"
                    className={`p-1.5 rounded-lg transition-colors ${viewLayout === 'list' ? 'bg-white text-primary shadow-sm' : 'text-on-surface-variant hover:bg-surface-container'}`}
                  >
                    <List size={14} />
                  </button>
                </div>
              </div>
              {isSearching && (
                <p className="text-[13px] text-on-surface-variant">검색 중에는 모든 폴더의 자료를 한꺼번에 찾아요.</p>
              )}

              {/* 이 폴더 안의 폴더들 (더블클릭/클릭으로 들어가기, 끌어서 옮기기) */}
              {(visibleFolders.length > 0 || activeFolderId === null) && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                  {visibleFolders.map(f => (
                    <div
                      key={f.id}
                      {...folderDragProps(f.id)}
                      draggable={!(renamingFolderId === f.id && renamingFolderWhere === 'grid')}
                      {...dropProps(f.id)}
                      onClick={() => { setActiveFolderId(f.id); setExpandedFolders(prev => ({ ...prev, ...Object.fromEntries(folderPathOf(f.id).map(x => [x.id, true])) })); }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={e => { if (e.key === 'Enter') setActiveFolderId(f.id); }}
                      className={`group relative flex flex-col items-center text-center gap-1 px-3 py-4 rounded-xl border cursor-pointer transition-colors ${
                        dropTargetId === f.id ? 'outline outline-2 outline-dashed outline-primary bg-primary-container/60 border-primary'
                          : 'border-slate-200 bg-surface-container-lowest hover:border-primary/40 hover:bg-surface-container-low'}`}
                    >
                      <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5 md:opacity-0 md:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        <button type="button" title="이름 바꾸기" onClick={e => { e.stopPropagation(); setRenamingFolderWhere('grid'); setRenamingFolderId(f.id); setRenamingFolderName(f.name); }}
                          className="p-1.5 rounded-md bg-white/90 border border-slate-200 text-on-surface-variant hover:text-primary"><Pencil size={13} /></button>
                        <button type="button" title="폴더 삭제" onClick={e => { e.stopPropagation(); setDeleteFolderConfirmId(f.id); }}
                          className="p-1.5 rounded-md bg-white/90 border border-slate-200 text-on-surface-variant hover:text-red-600"><XIcon size={13} /></button>
                      </div>
                      <Folder size={56} strokeWidth={1.5} className="shrink-0 text-amber-500 fill-amber-200" />
                      <div className="min-w-0 w-full">
                        {renamingFolderId === f.id && renamingFolderWhere === 'grid' ? (
                          <input
                            ref={el => { if (el && !el.dataset.ready) { el.dataset.ready = String(Date.now()); setTimeout(() => { el.focus(); el.select(); }, 0); } }}
                            value={renamingFolderName}
                            draggable={false}
                            onClick={e => e.stopPropagation()}
                            onMouseDown={e => e.stopPropagation()}
                            onDragStart={e => { e.preventDefault(); e.stopPropagation(); }}
                            onChange={e => setRenamingFolderName(e.target.value)}
                            onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleRenameFolder(f.id); if (e.key === 'Escape') setRenamingFolderId(null); }}
                            onBlur={e => { if (Date.now() - Number(e.currentTarget.dataset.ready || 0) < 400) { e.currentTarget.focus(); return; } handleRenameFolder(f.id); }}
                            className="w-full px-1.5 py-0.5 rounded bg-white text-on-surface text-[14px] font-bold text-center border border-primary/40 focus:outline-none"
                          />
                        ) : (
                          <p className="font-bold text-[15px] truncate" title={f.name}>{f.name}</p>
                        )}
                        <p className="text-[12px] text-on-surface-variant">자료 {materialCountIn(f.id)}개{childFoldersOf(f.id).length > 0 ? ` · 폴더 ${childFoldersOf(f.id).length}개` : ''}</p>
                      </div>
                    </div>
                  ))}
                  {activeFolderId === null && (
                    <div
                      {...unfiledDropProps}
                      onClick={() => setActiveFolderId('unfiled')}
                      role="button"
                      tabIndex={0}
                      onKeyDown={e => { if (e.key === 'Enter') setActiveFolderId('unfiled'); }}
                      className={`flex flex-col items-center text-center gap-1 px-3 py-4 rounded-xl border cursor-pointer transition-colors ${
                        dropTargetId === 'unfiled' ? 'outline outline-2 outline-dashed outline-primary bg-primary-container/60 border-primary'
                          : 'border-slate-200 bg-surface-container-lowest hover:border-primary/40 hover:bg-surface-container-low'}`}
                    >
                      <Folder size={56} strokeWidth={1.5} className="shrink-0 text-slate-400 fill-slate-200" />
                      <div className="min-w-0 w-full">
                        <p className="font-bold text-[15px]">미지정</p>
                        <p className="text-[12px] text-on-surface-variant">폴더에 안 넣은 자료 {unfiledCount}개</p>
                      </div>
                    </div>
                  )}
                </div>
              )}

          {materialsLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 size={28} className="animate-spin text-primary" />
            </div>
          ) : materials.length === 0 && folders.length === 0 ? (
            <div className="flex flex-col items-center py-16 space-y-3 text-on-surface-variant">
              <BookOpen size={48} className="text-primary/50" />
              <p className="text-xl font-bold text-on-surface">{libraryMode ? '아직 등록된 공통 자료가 없습니다.' : '아직 작성된 수업 자료가 없습니다.'}</p>
              <p className="text-[15px]">위의 '새 자료 작성' 버튼을 눌러 시작하세요.</p>
            </div>
          ) : visibleMaterials.length === 0 ? (
            visibleFolders.length > 0 || activeFolderId === null ? null : (
            <div
              {...dropProps(currentFolderId)}
              className={`flex flex-col items-center py-16 space-y-3 text-on-surface-variant rounded-xl ${dropTargetId === (currentFolderId ?? 'root') ? 'outline outline-2 outline-dashed outline-primary' : ''}`}
            >
              <Folder size={48} className="text-primary/50" />
              <p className="text-lg font-bold text-on-surface">{isSearching ? '검색 결과가 없어요. 다른 낱말로 찾아보세요.' : '이 폴더는 비어 있어요.'}</p>
              {!isSearching && <p className="text-[15px]">자료를 이 화면으로 끌어다 놓거나, '새 폴더'로 하위 폴더를 만들어 보세요.</p>}
            </div>
            )
          ) : viewLayout === 'list' ? (
            <div className="flex flex-col gap-2">
              {visibleMaterials.map((material, idx) => (
                <div key={material.id} {...(selectMode ? {} : materialDragProps(material.id))} {...selectCardProps(material.id)} className={`bg-surface-container-lowest rounded-xl border transition-all hover:border-primary/40 p-3 flex flex-col lg:flex-row lg:items-center gap-2 lg:gap-3 ${selectMode ? 'cursor-pointer' : ''} ${selectedIds.has(material.id) ? 'border-primary ring-2 ring-primary/40 bg-primary-container/30' : 'border-slate-200 dark:border-slate-700'}`}>
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {selectMode && renderSelectBox(material.id)}
                    <div
                      onClick={() => handleEdit(material)}
                      role="button"
                      tabIndex={0}
                      title="열어서 수정"
                      className="shrink-0 w-14 aspect-[210/297] rounded-lg overflow-hidden cursor-pointer border border-surface-container"
                    >
                      <MaterialThumbTile
                        title={material.title}
                        imageUrl={material.cover_source === 'upload' ? (material.cover_image_url ?? null) : null}
                        weekNumber={libraryMode ? null : material.week_number}
                        unit={unit}
                        folderIndex={material.folder_id ? folders.findIndex(f => f.id === material.folder_id) : null}
                        compact
                      />
                    </div>
                    <div className="min-w-0 flex-1 cursor-pointer" onClick={() => handleEdit(material)}>
                      <p className="font-bold text-[17px] truncate" title={material.title}>{material.title}</p>
                      <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                        {libraryMode ? renderUsageChips(material) : (
                          <span className={`shrink-0 whitespace-nowrap text-[14px] font-semibold px-2.5 py-0.5 rounded-full ${
                            material.is_published ? 'bg-primary-container text-primary' : 'bg-surface-container text-on-surface-variant'
                          }`}>
                            {material.is_published ? '● 공개 중' : '● 비공개'}
                          </span>
                        )}
                        {!libraryMode && (
                          <span className="shrink-0 whitespace-nowrap text-[14px] font-semibold text-on-surface-variant bg-surface-container-low px-2.5 py-0.5 rounded-full">{material.week_number}{unit}</span>
                        )}
                        {material.source_lesson_plan_id && (() => {
                          const group = materials.filter(m => m.source_lesson_plan_id === material.source_lesson_plan_id).sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
                          return group.length > 1 ? (
                            <span className="shrink-0 whitespace-nowrap text-[14px] font-semibold text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-full">계획서 {group.findIndex(m => m.id === material.id) + 1}/{group.length}차시</span>
                          ) : null;
                        })()}
                        {material.plan_origin_id && (
                          <span className="shrink-0 whitespace-nowrap text-[14px] font-semibold text-primary bg-primary-container px-2.5 py-0.5 rounded-full">프로젝트 자료 · 내 버전</span>
                        )}
                        {material.content && (
                          <span className="shrink-0 whitespace-nowrap text-[14px] font-semibold text-on-surface-variant bg-surface-container-low px-2.5 py-0.5 rounded-full">내용 있음</span>
                        )}
                        {(material.view_count ?? 0) > 0 && (
                          <span className="shrink-0 whitespace-nowrap flex items-center gap-1 text-[14px] font-semibold text-on-surface-variant bg-surface-container-low px-2.5 py-0.5 rounded-full">
                            <Users size={13} /> {material.view_count}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="lg:shrink-0 lg:max-w-[60%]">
                    {renderMaterialActions(material, true, idx === 0)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div data-tour="me-card-grid" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {visibleMaterials.map((material, idx) => (
                <div key={material.id} {...(selectMode ? {} : materialDragProps(material.id))} {...selectCardProps(material.id)} className={`group relative bg-surface-container-lowest rounded-xl border transition-all hover:border-primary/40 flex flex-col ${selectMode ? 'cursor-pointer' : ''} ${selectedIds.has(material.id) ? 'border-primary ring-2 ring-primary/40' : 'border-slate-200 dark:border-slate-700'}`}>
                  {selectMode && <div className="absolute top-2 left-2 z-20">{renderSelectBox(material.id)}</div>}
                  {/* 표지 썸네일 */}
                  <div
                    onClick={() => handleEdit(material)}
                    role="button"
                    tabIndex={0}
                    title="열어서 수정"
                    className="relative w-full aspect-[210/297] rounded-t-2xl overflow-hidden cursor-pointer"
                  >
                    <MaterialThumbTile
                      title={material.title}
                      imageUrl={material.cover_source === 'upload' ? (material.cover_image_url ?? null) : null}
                      weekNumber={libraryMode ? null : material.week_number}
                      unit={unit}
                      folderIndex={material.folder_id ? folders.findIndex(f => f.id === material.folder_id) : null}
                    />

                    {/* 상태 배지 */}
                    <div className="absolute top-2 inset-x-2 z-10 flex items-center justify-between gap-1">
                      {libraryMode ? (() => {
                        const u = usageOf(material.id);
                        const used = u.projects.length + u.classes.length > 0;
                        return (
                          <span className={`shrink-0 whitespace-nowrap text-[10px] font-black px-2 py-0.5 rounded-full backdrop-blur ${used ? 'bg-emerald-500/90 text-white' : 'bg-black/45 text-white/85'}`}
                            title={[...(u.projects.length ? [`학교 프로젝트 ${u.projects.length}곳`] : []), ...(u.classes.length ? [`클래스: ${u.classes.join(', ')}`] : [])].join(' / ')}>
                            {used ? (!material.is_published && u.projects.length > 0 ? '⚠ 비공개 · 안 보임' : `● 쓰는 중 ${u.projects.length + u.classes.length}곳`) : '○ 아직 안 씀'}
                          </span>
                        );
                      })() : (
                      <span className={`shrink-0 whitespace-nowrap text-[10px] font-black px-2 py-0.5 rounded-full backdrop-blur ${
                        material.is_published ? 'bg-emerald-500/90 text-white' : 'bg-black/45 text-white/85'
                      }`}>
                        {material.is_published ? '● 공개 중' : '● 비공개'}
                      </span>
                      )}
                      {(material.view_count ?? 0) > 0 && (
                        <span className="shrink-0 whitespace-nowrap flex items-center gap-1 text-[10px] font-black text-white bg-black/45 backdrop-blur px-2 py-0.5 rounded-full">
                          <Users size={9} /> {material.view_count}
                        </span>
                      )}
                    </div>

                    {/* 호버 시 빠른 액션 */}
                    <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/0 group-hover:bg-black/40 transition-colors opacity-0 group-hover:opacity-100">
                      {renderQuickButtons(material)}
                    </div>
                  </div>

                  {/* 정보 + 액션 */}
                  <div className="p-3 flex flex-col gap-2 flex-1">
                    <p className="font-bold text-[16px] truncate" title={material.title}>{material.title}</p>

                    {material.plan_origin_id && (
                      <span className="self-start shrink-0 whitespace-nowrap text-[14px] font-semibold text-primary bg-primary-container px-2.5 py-0.5 rounded-full">프로젝트 자료 · 내 버전</span>
                    )}

                    {material.content && (
                      <span className="self-start shrink-0 whitespace-nowrap text-[14px] font-semibold text-on-surface-variant bg-surface-container-low px-2.5 py-0.5 rounded-full">내용 있음</span>
                    )}

                    {renderMaterialActions(material, false, idx === 0)}
                  </div>
                </div>
              ))}
            </div>
          )}
          {selectMode && (
            <div className="sticky bottom-3 z-30 mt-4 flex flex-wrap items-center gap-2 px-4 py-3 rounded-2xl bg-white shadow-xl border border-primary/30">
              <span className="text-[15px] font-black text-on-surface mr-auto">
                {selectedIds.size === 0 ? '옮길 자료를 눌러 체크하세요' : `${selectedIds.size}개 선택됨`}
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds(selectedIds.size === visibleMaterials.length ? new Set() : new Set(visibleMaterials.map(m => m.id)))}
                className="px-3 py-2 rounded-lg border border-slate-200 text-[14px] font-semibold hover:bg-surface-container-low"
              >
                {selectedIds.size === visibleMaterials.length && visibleMaterials.length > 0 ? '선택 해제' : '전체 선택'}
              </button>
              <div className="relative">
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => setBulkMenuOpen(v => !v)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-white text-[14px] font-bold disabled:opacity-40 disabled:cursor-default"
                >
                  <FolderInput size={15} /> 폴더로 이동
                </button>
                {bulkMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setBulkMenuOpen(false)} />
                    <div className="absolute bottom-full mb-2 right-0 bg-white rounded-2xl shadow-xl border border-surface-container z-50 w-64 overflow-hidden">
                      <p className="px-4 pt-3 pb-2 text-[12px] font-black text-on-surface-variant">선택한 {selectedIds.size}개를 옮길 폴더</p>
                      <div className="max-h-64 overflow-y-auto">
                        <button onClick={() => handleBulkMove(null)} className="w-full flex items-center gap-2 text-left px-4 py-2.5 hover:bg-surface-container-low">
                          <span className="flex-1 min-w-0 text-[13px] font-black">미지정 (폴더에서 빼기)</span>
                        </button>
                        {folderTreeFlat.map(({ folder, depth }) => (
                          <button key={folder.id} onClick={() => handleBulkMove(folder.id)} style={{ paddingLeft: 16 + depth * 14 }} className="w-full flex items-center gap-2 text-left pr-4 py-2.5 hover:bg-surface-container-low">
                            <Folder size={13} className="text-primary shrink-0" />
                            <span className="flex-1 min-w-0 text-[13px] font-black truncate">{folder.name}</span>
                          </button>
                        ))}
                        {folders.length === 0 && <p className="px-4 py-3 text-xs font-bold text-on-surface-variant opacity-60">폴더가 없습니다. 위의 '새 폴더'로 먼저 만들어주세요.</p>}
                      </div>
                    </div>
                  </>
                )}
              </div>
              <button type="button" onClick={exitSelectMode} className="px-3 py-2 rounded-lg border border-slate-200 text-[14px] font-semibold hover:bg-surface-container-low">취소</button>
            </div>
          )}
            </div>
          </div>
        </div>
      )}

      {/* 클래스 미선택 안내 */}
      {!selectedClass && !libraryMode && !isEditorOpen && (
        <div className="flex flex-col items-center py-20 space-y-3 text-center px-4">
          <BookOpen size={56} className="text-primary/50" />
          <p className="font-bold text-2xl text-on-surface">먼저 클래스를 골라 주세요</p>
          <p className="text-[15px] text-on-surface-variant">위에서 클래스를 고르면 그 반의 자료가 보입니다. 클래스 없이 만들려면 '공통 자료함'을 누르세요.</p>
        </div>
      )}
    </div>
    <StudentScreenTour
      screenKey={isEditorOpen && !isDemoTeacher(user) ? 'edit' : null}
      screens={EDITOR_SCREENS}
      storagePrefix="material_editor_help_v1"
      hideButton
      openSignal={editorHelpSignal}
    />
    <StudentScreenTour
      screenKey={!isEditorOpen && !isDemoTeacher(user) ? ((selectedClass || libraryMode) ? 'list' : 'pick') : null}
      screens={LIST_SCREENS}
      storagePrefix="material_list_help_v1"
      hideButton
      openSignal={listHelpSignal}
    />
    </>
  );
};

export default MaterialEditor;
