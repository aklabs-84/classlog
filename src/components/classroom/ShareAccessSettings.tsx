import { useState } from 'react';
import { ShieldAlert, Lock } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { appConfirm, appToast } from '../../lib/appDialog';

/**
 * 공유 페이지 "입장 코드 사용" / "학생 이름 가리기" 스위치.
 * table: 'classes'(반 공유 페이지) | 'schools'(학교 공유 페이지)
 * 끄는 순간 경고를 띄우고, 서버 쪽(공유 함수)도 같은 값을 따른다.
 */
export default function ShareAccessSettings({
  table, id, requireCode, maskNames, onChange,
}: {
  table: 'classes' | 'schools';
  id: string;
  requireCode: boolean;
  maskNames: boolean;
  onChange: (patch: { share_require_code?: boolean; share_mask_names?: boolean }) => void;
}) {
  const [saving, setSaving] = useState(false);

  const save = async (patch: { share_require_code?: boolean; share_mask_names?: boolean }) => {
    setSaving(true);
    const { error } = await supabase.from(table).update(patch).eq('id', id);
    setSaving(false);
    if (error) { appToast('설정을 저장하지 못했어요. 권한을 확인해 주세요.', 'error'); return; }
    onChange(patch);
    appToast('공유 설정을 저장했어요.', 'success');
  };

  const toggleCode = async () => {
    if (requireCode) {
      const ok = await appConfirm(
        '입장 코드를 끄면, 이 공유 링크를 아는 사람은 누구나 볼 수 있어요.\n링크를 메신저나 SNS에 올리면 막을 수 없습니다.\n\n정말 끌까요? (학생 이름은 아래 설정에 따라 가려집니다)',
        { confirmLabel: '코드 없이 공개', danger: true },
      );
      if (!ok) return;
    }
    await save({ share_require_code: !requireCode });
  };

  return (
    <div className="text-left space-y-3 rounded-xl border border-slate-200 p-4">
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" className="mt-1 w-5 h-5 accent-violet-600" checked={requireCode} disabled={saving} onChange={toggleCode} />
        <span className="text-[14px] leading-snug">
          <b className="flex items-center gap-1"><Lock size={14} /> 입장 코드 사용</b>
          <span className="text-slate-500">{requireCode ? '켜짐 · 코드를 아는 사람만 들어올 수 있어요.' : '꺼짐 · 링크만 알면 누구나 열 수 있어요.'}</span>
        </span>
      </label>
      {!requireCode && (
        <>
          <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" className="mt-1 w-5 h-5 accent-violet-600" checked={maskNames} disabled={saving} onChange={() => save({ share_mask_names: !maskNames })} />
            <span className="text-[14px] leading-snug">
              <b>학생 이름 가리기</b>
              <span className="text-slate-500 block">{maskNames ? '켜짐 · "학생 3"처럼 번호로 보이고, 사진·표시 이름은 숨겨요.' : '꺼짐 · 학생 이름과 사진이 그대로 보여요.'}</span>
            </span>
          </label>
          <p className="flex items-start gap-2 text-[12px] text-amber-700 bg-amber-50 rounded-lg p-2.5">
            <ShieldAlert size={14} className="shrink-0 mt-0.5" />
            학생이 직접 쓴 글 속의 이름이나 발표회 보드 속 이름은 자동으로 가려지지 않아요. 공개 전에 한 번 확인해 주세요.
          </p>
        </>
      )}
    </div>
  );
}
