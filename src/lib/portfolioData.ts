// 강사 "포트폴리오" 탭 데이터 (teacher_portfolios.portfolio jsonb)
// 소개글은 기존 intro 칼럼을 그대로 쓰고, 여기에는 "할 수 있는 수업·강점·문의 안내"만 담는다.

export interface PortfolioOffering {
  title: string;   // 수업 이름
  desc: string;    // 한 줄 설명
  target: string;  // 대상 (예: 초등 고학년, 교사 연수)
  format: string;  // 시간·인원·진행 방식
}

export interface PortfolioData {
  offerings: PortfolioOffering[];
  strengths: string[];  // 수업 방식·강점
  contact: string;      // 문의 안내 한 줄
}

export const emptyPortfolio: PortfolioData = {
  offerings: [],
  strengths: [],
  contact: '',
};

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strArr = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

export function normalizePortfolio(raw: unknown): PortfolioData {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    offerings: Array.isArray(r.offerings)
      ? r.offerings.map((o: any) => ({
          title: str(o?.title),
          desc: str(o?.desc),
          target: str(o?.target),
          format: str(o?.format),
        }))
      : [],
    strengths: strArr(r.strengths),
    contact: str(r.contact),
  };
}

/** 소개글(intro)은 별도 칼럼이라 인자로 따로 받는다 */
export function hasPortfolioContent(p: PortfolioData | null | undefined, intro?: string | null): boolean {
  if (!p) return !!intro?.trim();
  return (
    !!intro?.trim() ||
    p.offerings.some(o => o.title.trim()) ||
    p.strengths.some(s => s.trim()) ||
    !!p.contact.trim()
  );
}
