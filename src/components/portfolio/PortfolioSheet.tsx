import { motion } from 'framer-motion';
import { GraduationCap, ChevronRight } from 'lucide-react';
import type { PortfolioData } from '../../lib/portfolioData';

export interface PortfolioClassItem {
  id: string;
  name: string;
  subject: string | null;
  period: string;
  materialCount: number;
  planTitle?: string;
  onOpen?: () => void;
}

interface Props {
  name: string;
  avatarUrl: string | null;
  intro: string;
  portfolio: PortfolioData;
  classes: PortfolioClassItem[];
  /** 위쪽에 [포트폴리오 | 이력서] 전환 막대 등을 끼워 넣는 자리 */
  header?: React.ReactNode;
  /** 펼쳐 보여 줄 수업계획서 상자 */
  detail?: React.ReactNode;
}

const H2 = ({ children, sub }: { children: React.ReactNode; sub?: string }) => (
  <div className="flex items-baseline justify-between gap-4 flex-wrap mb-6">
    <h2 className="text-[22px] md:text-[28px] font-semibold tracking-[-0.015em]">{children}</h2>
    {sub && <p className="text-sm font-medium text-port-ink/60">{sub}</p>}
  </div>
);

/** 포트폴리오 탭: 이 강사가 어떤 수업을 해 왔고, 어떤 수업을 할 수 있는지 */
const PortfolioSheet = ({ name, avatarUrl, intro, portfolio, classes, header, detail }: Props) => {
  const offerings = portfolio.offerings.filter(o => o.title.trim());
  const strengths = portfolio.strengths.filter(s => s.trim());
  return (
    <div className="min-h-screen bg-port-cream text-port-ink font-pretendard">
      {header}
      <section className="max-w-[1000px] mx-auto px-5 md:px-6 pt-14 md:pt-20 pb-12">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
          <div className="flex items-center gap-4 mb-6">
            <div className="w-[72px] h-[72px] rounded-full overflow-hidden shrink-0 bg-port-ink/10 flex items-center justify-center">
              {avatarUrl ? <img src={avatarUrl} alt={name} className="w-full h-full object-cover" /> : <GraduationCap size={30} className="text-port-ink/40" />}
            </div>
            <h1 className="text-[34px] md:text-[56px] leading-[1.05] font-bold tracking-[-0.02em]" style={{ textWrap: 'balance' }}>{name || '선생님'}</h1>
          </div>
          {intro.trim() && <p className="text-[16px] md:text-lg leading-relaxed text-port-ink/70 max-w-[62ch] whitespace-pre-wrap">{intro}</p>}
        </motion.div>
      </section>

      {offerings.length > 0 && (
        <section className="max-w-[1000px] mx-auto px-5 md:px-6 pb-14">
          <H2 sub="이런 수업을 부탁하실 수 있어요">할 수 있는 수업</H2>
          <div className="grid md:grid-cols-2 gap-4">
            {offerings.map((o, i) => (
              <div key={i} className="bg-port-card border border-port-ink/15 rounded-[12px] p-5">
                <p className="text-lg font-semibold tracking-[-0.01em]">{o.title}</p>
                {o.desc.trim() && <p className="mt-1.5 text-[15px] leading-[1.6] text-port-ink/70">{o.desc}</p>}
                {(o.target.trim() || o.format.trim()) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {o.target.trim() && <span className="text-[13px] font-semibold px-3 py-1 rounded-full border border-port-ink/15">{o.target}</span>}
                    {o.format.trim() && <span className="text-[13px] font-semibold px-3 py-1 rounded-full border border-port-ink/15">{o.format}</span>}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {strengths.length > 0 && (
        <section className="max-w-[1000px] mx-auto px-5 md:px-6 pb-14">
          <H2>수업 방식 · 강점</H2>
          <ul className="space-y-2">
            {strengths.map((s, i) => (
              <li key={i} className="flex gap-3 text-[16px] leading-[1.6]"><span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-port-ink shrink-0" />{s}</li>
            ))}
          </ul>
        </section>
      )}

      {classes.length > 0 && (
        <section className="max-w-[1000px] mx-auto px-5 md:px-6 pb-14">
          <H2 sub={classes.some(c => c.onOpen) ? '수업계획서가 있는 항목은 눌러서 볼 수 있어요' : undefined}>진행해 온 수업</H2>
          <div className="border-t border-port-ink">
            {classes.map(c => {
              const Row = c.onOpen ? 'button' : 'div';
              return (
                <Row key={c.id} onClick={c.onOpen} className={`w-full flex items-center gap-4 py-5 px-1 border-b border-port-ink/12 text-left ${c.onOpen ? 'cursor-pointer hover:bg-port-ink/[0.03]' : ''}`}>
                  <div className="flex-1 min-w-0">
                    <p className="text-[17px] md:text-lg font-semibold">{c.planTitle || c.name}</p>
                    <p className="mt-1 text-sm text-port-ink/60">{[c.planTitle ? c.name : '', c.period].filter(Boolean).join(' · ')}</p>
                  </div>
                  {c.subject && <span className="text-xs font-bold px-3 py-1 rounded-full bg-port-cream border border-port-ink/12 shrink-0">{c.subject}</span>}
                  <span className="hidden sm:inline text-[13px] text-port-ink/40 whitespace-nowrap">자료 {c.materialCount}건</span>
                  {c.onOpen && <ChevronRight size={16} className="text-port-ink/40 shrink-0" />}
                </Row>
              );
            })}
          </div>
          {detail}
        </section>
      )}

      {portfolio.contact.trim() && (
        <section className="max-w-[1000px] mx-auto px-5 md:px-6 pb-14">
          <H2>문의 안내</H2>
          <p className="text-[16px] leading-[1.7] whitespace-pre-wrap">{portfolio.contact}</p>
        </section>
      )}

      <footer className="border-t border-port-ink">
        <div className="max-w-[1000px] mx-auto px-5 md:px-6 py-8 flex items-center justify-between flex-wrap gap-3">
          <p className="text-[13px] text-port-ink/60">{name}</p>
          <p className="text-[13px] text-port-ink/60">클래스로그로 만든 포트폴리오입니다</p>
        </div>
      </footer>
    </div>
  );
};

export default PortfolioSheet;
