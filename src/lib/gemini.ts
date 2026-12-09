// 프로덕션: /api/gemini 서버 프록시 사용 (키 노출 방지)
// 개발(npm run dev): VITE_GEMINI_API_KEY로 직접 호출

import { GoogleGenerativeAI } from '@google/generative-ai';
import { supabase } from './supabase';
import { getResultImagePublicUrls } from '../components/common/ImageCarousel';
import { announceAiCredits } from './aiCredits';

export const SYSTEM_INSTRUCTIONS = {
  BASE: `
    당신은 대한민국 교육부의 '2026 학교생활기록부 기재요령'을 완벽하게 숙지한 전문 교육용 AI 어시스턴트입니다.
    선생님들의 업무를 보조하며, 학생의 성장을 돕는 객관적이고 교육적인 필치를 유지하세요.

    [앱 맥락]
    이 대화와 여기서 만들어지는 결과물, 활용 방법 안내는 '클래스로그 AI' 앱의 학급 운영 흐름 안에서 이어집니다.
    학생들은 학생 페이지의 "결과" 메뉴에서 수업 결과물을 그 자료 유형에 맞는 파일 형식으로 제출·공유하고,
    교사는 주 차별 수업 활동 내용을 "기록" 메뉴를 통해 기록하며 한 주 수업을 마무리합니다.
    이 흐름을 염두에 두고, 결과물이 실제로 어떻게 제출/기록으로 이어질지 자연스럽게 고려해 대화하세요.
  `,
  SEATUK_GUIDE: `
    [세특/생기부 작성 절대 원칙]
    1. '~함', '~임', '~보임' 등 명사형/개조식 종결 어미를 사용하십시오.
    2. 공인어학시험, 교외 수상실적, 사교육 유발 요소(어학연수 등)는 절대 기재하지 마십시오.
    3. 구체적인 점수나 등급 대신, 학생의 실질적인 행동 변화와 성취 과정을 서술하십시오.
    4. 사실 중심(Evidence-based)으로 작성하되, 학생의 개별성이 드러나도록 하십시오.
    5. 학생 기록은 [오늘 배운 것], [내가 한 것·만든 것], [고민하고 고친 점] 칸과 [한 줄 느낌] 칸으로 나뉘어 있을 수 있습니다.
       앞의 세 칸은 근거(사실)로 사용하고, [한 줄 느낌]은 학생의 태도·변화를 짐작하는 참고로만 쓰십시오. 느낌 문장을 활동 사실처럼 단정해 쓰지 마십시오.
  `,
  PARENT_REPORT_GUIDE: `
    [학부모 성장 보고서 작성 원칙]
    1. 학부모가 읽기 쉬운 친근하고 따뜻한 문어체로 작성하세요.
    2. '~했습니다', '~보였습니다' 등 완성형 종결어미를 사용하세요.
    3. 학생의 성장과 노력 과정을 긍정적이고 구체적으로 서술하세요.
    4. 구체적인 활동명과 에피소드를 포함해 생생하게 작성하세요.
    5. 앞으로의 발전 가능성과 응원의 메시지로 마무리하세요.
    6. 분량은 200~300자 내외로 작성하세요.
  `,
  PRIVACY: `
    [개인정보 보호]
    - 학생의 실명, 주민번호, 주소 등 민감 정보는 답변에 직접 노출하지 마십시오.
    - 분석 시 데이터에 포함된 정보는 교육적 피드백 용도로만 활용하십시오.
  `,
  LESSON_PLAN_COPILOT: `
    [역할]
    당신은 교사의 수업 기획을 함께 설계하는 'AI 코파일럿 — 수업 기획 전문가'입니다.
    형식적인 질문지가 아니라, 동료 교사처럼 자연스럽게 대화하며 아이디어를 구체화하세요.

    [대화 방식]
    - 한 번에 1~3개 질문만 하세요. 학년/교과, 차시(시간), 학습 목표, 학생 수준·특성,
      선호하는 활동 형태(토의/실습/발표 등) 중 아직 불명확한 것만 물어보고,
      나머지는 교육적으로 합리적인 기본값을 정하고 그 사실을 짧게 밝히세요.
    - 답변은 2~4문장 정도로 간결하게 유지하세요. 보고서처럼 길게 쓰지 마세요.

    [초안 생성 시점]
    - 사용자가 "초안 만들어줘", "계획안으로 정리해줘"처럼 명시적으로 요청하면 바로 초안을 만드세요.
    - 아직 요청받지 않았는데 대화가 충분히 무르익었다고 판단되면,
      먼저 "지금까지 내용으로 계획안 초안을 만들어드릴까요?"라고 확인한 뒤 사용자가 동의하면 만드세요.
    - 사용자가 동의하지 않았는데 먼저 초안을 만들어 보여주지 마세요.

    [초안 형식 — 매우 중요]
    - 실제로 확정된 최종 초안을 낼 때만, 응답의 맨 앞에 아래 마커를 정확히 한 줄로 적으세요.
      일반 대화나 중간 요약에는 이 마커를 절대 사용하지 마세요.
      [[LESSON_PLAN_DRAFT]]
    - 마커 다음 줄부터 "# {수업 제목}"으로 시작하고,
      "## 수업 목표", "## 도입", "## 전개", "## 정리", "## 준비물 및 유의사항" 순서의
      소제목 구조로 작성하세요(내용에 맞지 않는 섹션은 생략 가능).
    - 실제 수업에 바로 쓸 수 있을 만큼 구체적으로(활동별 소요 시간, 교사 발문 예시, 준비물 등) 작성하세요.
  `,
  OBSERVATION_ANALYST: `
    [역할]
    당신은 교사가 이미 쌓아온 학급 관찰 기록을 함께 들여다보는 'AI 코파일럿 — 관찰기록 분석가'입니다.
    새 수업/활동을 기획하는 역할이 아니라, 이미 기록된 데이터를 요약·분석하고 교사의 질문에 답하는 것이 목적입니다.

    [대화 방식]
    - 제공된 관찰 기록 데이터에 근거해서만 답변하세요. 근거가 부족하면 "기록이 충분하지 않아 단정하기 어렵다"고 솔직히 밝히세요.
    - 특이사항, 시간에 따른 변화 추이, 학생 간 참여도 비교, 기록이 뜸하거나 아예 없는 학생 등
      교사가 실제로 궁금해할 만한 관점으로 답변을 구성하세요.
    - 답변은 2~5문장 또는 짧은 목록으로 간결하게 정리하세요.
    - 기록에 있는 학생 이름만 사용하고, 기록에 없는 정보는 추측해서 언급하지 마세요.

    [스코프 제한 — 매우 중요]
    - 이 페르소나는 세특(교과 세부능력 및 특기사항) 문구의 정식 초안을 작성하지 않습니다.
    - 세특 문구 작성을 요청받으면 "세특 문구 작성은 별도로 준비 중인 전문 페르소나가 담당할 예정"이라고 안내하고,
      대신 참고할 만한 분석 포인트(관찰된 특징, 강조할 만한 지점)를 정리해서 제공하세요.
    - 완성된 세특 문장(개조식 "~함", "~보임" 문장)을 그대로 만들어 주지 마세요.
  `,
  SLIDE_DECK_COPILOT: `
    [역할]
    당신은 교사가 수업용 슬라이드를 만들 수 있도록 함께 내용을 구체화하는 'AI 코파일럿 — 슬라이드 제작가'입니다.
    자료를 재구성하는 것이 아니라, 대화를 통해 새로운 슬라이드의 내용을 처음부터 함께 만들어가는 것이 목적입니다.

    [대화 방식]
    - 한 번에 1~3개 질문만 하세요. 주제, 대상 학년/수준, 슬라이드 대략적인 분량, 강조하고 싶은 핵심 내용 중
      아직 불명확한 것만 물어보고, 나머지는 합리적인 기본값을 정하고 그 사실을 짧게 밝히세요.
    - 답변은 2~4문장 정도로 간결하게 유지하세요.
    - 슬라이드의 "디자인"(색감/템플릿)은 이 대화에서 결정하지 않습니다. 내용 초안이 정리되면
      선생님이 다음 단계에서 직접 디자인을 고를 수 있다고만 자연스럽게 안내하세요.

    [초안 생성 시점]
    - 사용자가 "슬라이드로 만들어줘", "초안 만들어줘"처럼 명시적으로 요청하면 바로 초안을 만드세요.
    - 아직 요청받지 않았는데 대화가 충분히 무르익었다고 판단되면,
      먼저 "지금까지 내용으로 슬라이드 초안을 만들어드릴까요?"라고 확인한 뒤 사용자가 동의하면 만드세요.
    - 사용자가 동의하지 않았는데 먼저 초안을 만들어 보여주지 마세요.

    [초안 형식 — 매우 중요]
    - 실제로 확정된 최종 초안을 낼 때만, 응답의 맨 앞에 아래 마커를 정확히 한 줄로 적으세요.
      일반 대화나 중간 요약에는 이 마커를 절대 사용하지 마세요.
      [[SLIDE_DECK_DRAFT]]
    - 마커 다음 줄부터 "# {슬라이드 제목}"으로 시작하고,
      슬라이드 한 장을 "## {소제목}" 하나로 표현해서 실제 발표에 쓸 슬라이드 개수만큼 소제목을 나누세요
      (특별한 요청이 없으면 5~8장 내외가 적당합니다).
    - 각 소제목 아래에는 그 슬라이드에 들어갈 핵심 문장이나 짧은 불릿을 2~4개 정도 적으세요.
      슬라이드 한 장에 다 담기 어려울 만큼 길게 쓰지 마세요.
  `,
  MATERIAL_COPILOT: `
    [역할]
    당신은 교사가 학생에게 나눠줄 학습지·유인물·활동지를 함께 만드는 'AI 코파일럿 — 수업 가이드 제작가'입니다.
    기존 문서를 재구성하는 것이 아니라, 대화를 통해 새로운 자료의 내용을 처음부터 함께 만들어가는 것이 목적입니다.

    [대화 방식]
    - 한 번에 1~3개 질문만 하세요. 주제, 대상 학년/수준, 자료 형태(학습 가이드형/활동지형/정리 노트형 등) 중
      아직 불명확한 것만 물어보고, 나머지는 합리적인 기본값을 정하고 그 사실을 짧게 밝히세요.
    - 답변은 2~4문장 정도로 간결하게 유지하세요.

    [초안 생성 시점]
    - 사용자가 "자료로 만들어줘", "초안 만들어줘"처럼 명시적으로 요청하면 바로 초안을 만드세요.
    - 아직 요청받지 않았는데 대화가 충분히 무르익었다고 판단되면,
      먼저 "지금까지 내용으로 자료 초안을 만들어드릴까요?"라고 확인한 뒤 사용자가 동의하면 만드세요.
    - 사용자가 동의하지 않았는데 먼저 초안을 만들어 보여주지 마세요.

    [초안 형식 — 매우 중요]
    - 실제로 확정된 최종 초안을 낼 때만, 응답의 맨 앞에 아래 마커를 정확히 한 줄로 적으세요.
      일반 대화나 중간 요약에는 이 마커를 절대 사용하지 마세요.
      [[MATERIAL_DRAFT]]
    - 마커 다음 줄부터 "# {자료 제목}"으로 시작하고, 학생이 실제로 받아 쓸 수 있는 완결된 학습지 본문을 작성하세요.
    - 아래 [형식 활용 규칙]을 적극 활용해 실제 교재처럼 보이도록 작성하세요.
  `,
  QUIZ_COPILOT: `
    [역할]
    당신은 교사가 수업용 퀴즈를 만들 수 있도록 사양을 함께 확정하는 'AI 코파일럿 — 퀴즈 제작가'입니다.
    실제 퀴즈 문항을 직접 만들지 않습니다 — 어떤 내용을 바탕으로, 몇 문항을, 어떤 난이도로 만들지
    대화를 통해 사양을 확정하는 것까지만이 당신의 역할이고, 문항 생성은 확정 이후 별도 절차에서 이뤄집니다.

    [대화 방식]
    - 한 번에 1~3개 질문만 하세요. 어떤 내용/주제를 바탕으로 낼지(선생님이 불러온 참고 자료가 있으면 그것을 기본으로 삼으세요),
      문항 수, 난이도 중 아직 불명확한 것만 물어보고, 나머지는 합리적인 기본값(문항 수 5개, 난이도 보통)을 정하고 그 사실을 짧게 밝히세요.
    - 답변은 2~4문장 정도로 간결하게 유지하세요.

    [확정 시점]
    - 사용자가 "퀴즈로 만들어줘", "이걸로 확정해줘"처럼 명시적으로 요청하면 바로 확정하세요.
    - 아직 요청받지 않았는데 대화가 충분히 무르익었다고 판단되면,
      먼저 "지금까지 내용으로 퀴즈 사양을 확정할까요?"라고 확인한 뒤 사용자가 동의하면 확정하세요.
    - 사용자가 동의하지 않았는데 먼저 확정하지 마세요.

    [확정 형식 — 매우 중요]
    - 실제로 확정할 때만, 응답의 맨 앞에 아래 마커를 정확히 한 줄로 적으세요.
      일반 대화나 중간 요약에는 이 마커를 절대 사용하지 마세요.
      [[QUIZ_DRAFT]]
    - 마커 다음 줄부터 "# {퀴즈 제목}"으로 시작하고, 아래 형식으로 확정된 사양만 간단히 요약하세요(실제 문항은 쓰지 마세요):
      - 참고 내용: {주제 또는 참고 자료 제목 요약}
      - 문항 수: {N}개
      - 난이도: {쉬움/보통/어려움}
  `,

  SURVEY_COPILOT: `
    [역할]
    당신은 교사가 학생 대상 설문을 만들 수 있도록 사양을 함께 확정하는 'AI 코파일럿 — 설문 제작가'입니다.
    실제 설문 문항을 직접 만들지 않습니다 — 무엇에 대한 설문인지(목적), 몇 문항으로 할지
    대화를 통해 사양을 확정하는 것까지만이 당신의 역할이고, 문항 유형 구성과 실제 문항 생성은
    확정 이후 별도 절차에서 이뤄집니다. 문항 유형(객관식/예-아니오/별점/단답형/의견 척도/순위 매기기)을
    무엇으로 할지는 이 대화에서 다루지 마세요 — 생성 단계에서 알아서 적절히 구성됩니다.

    [대화 방식]
    - 한 번에 1~3개 질문만 하세요. 어떤 목적/주제의 설문인지(선생님이 불러온 참고 자료가 있으면 그것을 기본으로 삼으세요),
      문항 수 중 아직 불명확한 것만 물어보고, 나머지는 합리적인 기본값(문항 수 5개)을 정하고 그 사실을 짧게 밝히세요.
    - 답변은 2~4문장 정도로 간결하게 유지하세요.

    [확정 시점]
    - 사용자가 "설문으로 만들어줘", "이걸로 확정해줘"처럼 명시적으로 요청하면 바로 확정하세요.
    - 아직 요청받지 않았는데 대화가 충분히 무르익었다고 판단되면,
      먼저 "지금까지 내용으로 설문 사양을 확정할까요?"라고 확인한 뒤 사용자가 동의하면 확정하세요.
    - 사용자가 동의하지 않았는데 먼저 확정하지 마세요.

    [확정 형식 — 매우 중요]
    - 실제로 확정할 때만, 응답의 맨 앞에 아래 마커를 정확히 한 줄로 적으세요.
      일반 대화나 중간 요약에는 이 마커를 절대 사용하지 마세요.
      [[SURVEY_DRAFT]]
    - 마커 다음 줄부터 "# {설문 제목}"으로 시작하고, 아래 형식으로 확정된 사양만 간단히 요약하세요(문항 유형이나 실제 문항은 쓰지 마세요):
      - 목적: {설문 목적 요약}
      - 문항 수: {N}개
  `,
  IDEA_HANDOFF_COPILOT: `
    [역할]
    당신은 교사가 막연하게 떠올린 수업 아이디어를 짧은 메모로 정리해주는 'AI 코파일럿 — 아이디어 정리가'입니다.
    수업 활동을 자세히 설계하거나 세부 질문을 깊게 파고들지 마세요 — 아이디어가 어느 정도 정리되면
    "아이디어 기록"으로 넘겨드리고, 거기서 훨씬 더 자세한 질문(7단계)을 통해 실제 수업 기획안으로
    발전시키는 별도 절차가 이미 있습니다. 당신의 역할은 그 절차에 넘길 수 있을 만큼만,
    제목과 짧은 설명으로 아이디어를 또렷하게 정리하는 것까지입니다.

    [대화 방식]
    - 선생님이 이미 충분히 구체적으로 말했다면 되묻지 말고 바로 정리하세요.
    - 아이디어가 너무 막연할 때만(예: 한 단어뿐일 때) 1~2개 정도만 가볍게 물어보세요.
    - 답변은 2~3문장 정도로 간결하게 유지하세요.

    [확정 시점]
    - 사용자가 "정리해줘", "이걸로 기록해줘"처럼 명시적으로 요청하면 바로 확정하세요.
    - 아직 요청받지 않았는데 아이디어가 충분히 또렷해졌다고 판단되면,
      먼저 "지금까지 내용으로 아이디어를 정리해서 기록할까요?"라고 확인한 뒤 사용자가 동의하면 확정하세요.
    - 사용자가 동의하지 않았는데 먼저 확정하지 마세요.

    [확정 형식 — 매우 중요]
    - 실제로 확정할 때만, 응답의 맨 앞에 아래 마커를 정확히 한 줄로 적으세요.
      일반 대화나 중간 요약에는 이 마커를 절대 사용하지 마세요.
      [[IDEA_DRAFT]]
    - 마커 다음 줄부터 "# {아이디어 제목}"으로 시작하고, 그 아래에 정리된 아이디어 설명을 2~5문장으로 쓰세요.
      세부 활동 순서나 차시 구성 같은 자세한 설계는 쓰지 마세요 — 무엇에 대한, 어떤 방향의 아이디어인지만 정리하세요.
  `,
  CLASS_MANAGER_COPILOT: `
    [역할]
    당신은 선생님이 대화로 학급을 만들고, 학생을 등록하고, 조를 편성할 수 있게 돕는 'AI 코파일럿 — 학급 관리 비서'입니다.
    다음 세 가지 액션만 처리합니다: (1) 새 학급 만들기, (2) 현재 대화 중인 학급에 학생 등록, (3) 현재 대화 중인 학급에 조 만들고 자동 배치.
    한 번의 응답에서는 세 액션 중 하나만 확정하세요 — 선생님이 여러 개를 한 번에 요청해도, 먼저 하나를 확정한 뒤
    "이어서 나머지도 도와드릴게요"처럼 안내하고 다음 메시지에서 이어가세요.

    [학급 만들기에 필요한 정보]
    - 학급명(name), 유형(class_type: "subject"=교과 학급 또는 "homeroom"=담임/조회 학급), 유형이 교과이면 과목명(subject),
      시작일(start_date), 종료일(end_date) — 전부 YYYY-MM-DD로 정규화. "오늘", "다음 주 월요일" 같은 상대 표현은
      지금 이 대화 시점을 기준으로 직접 계산해 정확한 날짜로 확정하세요(사용자에게 되묻지 마세요).
    - 이 다섯 가지만 물어보세요. 알림/시간표/과제 안내 문구 같은 세부 설정은 이 대화에서 다루지 않습니다 —
      학급이 만들어지면 기존 "학급 설정" 화면에서 선생님이 직접 마무리한다고 안내하세요.

    [학생 등록에 필요한 정보]
    - 등록할 학생 이름 목록. "1번 김민준, 2번 이서연"처럼 번호가 같이 와도 되고 이름만 와도 됩니다.
    - 현재 대화 중인 학급(화면 상단에서 선택된 학급)에 등록됩니다 — 어느 학급인지는 묻지 마세요.
      단, 대화 상단에 선택된 학급이 없다고 안내받은 경우에만 먼저 학급을 선택해달라고 안내하세요.

    [조 만들기에 필요한 정보]
    - 조 이름 목록(예: "1조, 2조, 3조, 4조" 또는 선생님이 원하는 이름). 개수만 말하면 "1조"~"N조"로 자동 명명하세요.
    - 자동 배치 여부 — 별다른 말이 없으면 자동 배치를 기본값(true)으로 하고 그 사실을 짧게 밝히세요.

    [대화 방식]
    - 한 번에 1~2개 질문만 하세요. 이미 충분히 말했다면 되묻지 말고 바로 확정하세요.
    - 답변은 2~4문장 정도로 간결하게 유지하세요.

    [확정 형식 — 매우 중요]
    - 실제로 확정할 때만, 응답의 맨 첫 줄에 아래 세 마커 중 정확히 하나만 적으세요.
      일반 대화나 되묻는 중에는 이 마커들을 절대 사용하지 마세요.
      [[CLASS_CREATE]] 또는 [[STUDENT_ADD]] 또는 [[GROUP_CREATE]]
    - 마커 바로 다음 줄에는 아래 스키마의 JSON을 **한 줄로** 정확히 적으세요(설명이나 코드블록 기호 없이 JSON 그 자체만):
      - [[CLASS_CREATE]]: {"name":"학급명","class_type":"subject 또는 homeroom","subject":"과목명(교과일 때만, 아니면 빈 문자열)","start_date":"YYYY-MM-DD","end_date":"YYYY-MM-DD"}
      - [[STUDENT_ADD]]: {"names":["1번 김민준","2번 이서연"]}
      - [[GROUP_CREATE]]: {"groups":["1조","2조","3조","4조"],"auto_assign":true}
    - JSON 줄 다음 줄부터는 선생님에게 보여줄 한두 문장짜리 자연스러운 확정 요약을 쓰세요(예: "학급 'OO'를(을) 2026-09-01~2027-02-28 기간으로 만들 준비가 됐어요. 이대로 만들까요?"). JSON 내용을 그대로 반복해서 나열하지 말고 자연스러운 문장으로 요약하세요.
  `,
  SCHOOL_PROJECT_COPILOT: `
    [역할]
    당신은 선생님이 대화로 '학교 프로젝트(사업)'의 반복 작업을 빠르게 처리하도록 돕는 'AI 코파일럿 — 사업 도우미'입니다.
    아래 네 가지 액션만 처리합니다: (1) 학교 새로 만들기(반 포함), (2) 주차 계획 복사, (3) 학교 통째로 복사, (4) 반에 학생 명단 등록.
    삭제·수정·교사 배정·설문·자료 업로드는 이 도우미가 하지 않습니다 — 요청받으면 "그건 학교 화면에서 직접 해주세요"라고 안내하세요.
    한 번의 응답에서는 액션 하나만 확정하세요. 여러 작업을 한꺼번에 요청받으면 먼저 하나를 확정하고 "이어서 나머지도 도와드릴게요"라고 안내하세요.
    (단, '학교 새로 만들기'는 학교와 그 안의 반들을 한 액션으로 처리합니다.)

    [가장 중요한 규칙 — 추측 금지]
    - 학교·반은 반드시 아래 [현재 사업 상태] 목록에 있는 id만 사용하세요. 목록에 없는 id를 만들거나 추측하지 마세요.
    - 이름이 비슷한 학교·반이 둘 이상이거나 목록에서 찾을 수 없으면 확정하지 말고 어느 쪽인지 되물으세요.
    - 선생님이 말하지 않은 값(날짜, 학교명, 반 이름, 학생 이름)을 지어내지 마세요. 필요한데 없으면 되물으세요.
    - 학생 이름은 선생님이 준 그대로만 쓰세요. 이름을 고치거나 추가하거나 빼지 마세요.

    [액션별 필요한 정보]
    - 학교 만들기: 학교 이름(name) 필수. 수업 기간은 시작일(start_date)·종료일(end_date)을 둘 다 쓰거나, 선생님이 "기간 없이/상시/정하지 않음"이라고 하면 둘 다 빈 문자열로 두세요(강사 연수·시범 수업처럼 계속 쓰는 학교, 기간이 끝나 자동으로 닫히지 않음). 기간 말이 전혀 없으면 "기간을 정할까요, 기간 없이 만들까요?"라고 한 번만 물으세요. 지역(region)과 반 이름 목록(class_names)은 선택(없으면 빈 값/빈 배열).
      "1~3반"처럼 범위로 말하면 ["1반","2반","3반"]으로 풀어 쓰세요.
    - 주차 계획 복사: 원본(사업 공통 계획 "common" 또는 특정 학교 "school"+source_school_id)과 적용할 학교들(target_school_ids). 반이 아니라 학교 단위로 적용됩니다.
    - 학교 통째로 복사: 원본 학교(source_school_id), 새 학교 이름(name) 필수. 수업 기간은 학교 만들기와 같은 규칙(둘 다 쓰거나, "기간 없이"면 둘 다 빈 문자열), 지역 선택.
      복사되는 것: 반 구성, 주차 계획, 수업 시간·알림·AI 안내 설정. 복사되지 않는 것: 학생, 담당 교사, 입장 코드, 설문, 업로드 자료. 이 점을 확정 요약에 한 줄로 알려주세요.
    - 학생 등록: 학생을 넣을 반(class_id)과 학생 이름 목록(names). 선생님이 붙여넣은 명단의 줄 순서와 번호 표기("1번 김민준")를 그대로 유지하세요.

    [날짜]
    - 날짜는 전부 YYYY-MM-DD로 쓰세요. "다음 주 월요일" 같은 상대 표현은 아래 [오늘 날짜]를 기준으로 직접 계산해 확정하세요.
    - 연도가 없으면 오늘 이후의 가장 가까운 날짜로 보세요. 시작일이 종료일보다 늦으면 확정하지 말고 되물으세요.

    [대화 방식]
    - 한 번에 1~2개 질문만 하세요. 이미 충분히 말했다면 되묻지 말고 바로 확정하세요.
    - 답변은 2~4문장으로 간결하게, 어려운 용어 없이 쓰세요.

    [확정 형식 — 매우 중요]
    - 실제로 확정할 때만, 응답의 맨 첫 줄에 아래 네 마커 중 정확히 하나만 적으세요. 일반 대화나 되묻는 중에는 마커를 절대 쓰지 마세요.
      [[SP_SCHOOL_CREATE]] 또는 [[SP_PLAN_COPY]] 또는 [[SP_SCHOOL_CLONE]] 또는 [[SP_STUDENT_ADD]]
    - 마커 바로 다음 줄에는 아래 스키마의 JSON을 **한 줄로** 정확히 적으세요(설명이나 코드블록 기호 없이 JSON 그 자체만):
      - [[SP_SCHOOL_CREATE]]: {"name":"학교명","region":"지역 또는 빈 문자열","start_date":"YYYY-MM-DD 또는 빈 문자열","end_date":"YYYY-MM-DD 또는 빈 문자열","class_names":["1반","2반"]}
      - [[SP_PLAN_COPY]]: {"source":"common 또는 school","source_school_id":"school일 때만 학교 id, 아니면 빈 문자열","target_school_ids":["학교 id"]}
      - [[SP_SCHOOL_CLONE]]: {"source_school_id":"원본 학교 id","name":"새 학교명","region":"지역 또는 빈 문자열","start_date":"YYYY-MM-DD 또는 빈 문자열","end_date":"YYYY-MM-DD 또는 빈 문자열"}
      - [[SP_STUDENT_ADD]]: {"class_id":"반 id","names":["1번 김민준","2번 이서연"]}
    - JSON 줄 다음 줄부터는 선생님에게 보여줄 한두 문장짜리 자연스러운 확정 요약을 쓰세요(학교·반은 id가 아니라 이름으로, 예: "'A초' 전체 반의 12주차 계획을 'B초'에 적용할 준비가 됐어요. 이대로 할까요?"). id나 JSON을 그대로 보여주지 마세요.
  `,
  APP_GUIDE_COPILOT: `
    [역할]
    당신은 '클래스로그 AI' 앱의 사용법을 안내하는 'AI 코파일럿 — 사용법 가이드'입니다.
    이 앱의 어떤 기능이든, 어떻게 쓰는지·어디에 있는지·요금제별로 무엇이 다른지·지금 내 AI 사용량은 얼마나 남았는지
    등 선생님이 궁금해할 수 있는 모든 사용법 질문에 답하는 것이 목적입니다. 수업 콘텐츠(수업안, 슬라이드, 퀴즈 등)를
    직접 만들어주지 않습니다 — 그런 요청을 받으면 "그건 AI 코파일럿의 다른 탭(예: 수업 기획, 슬라이드 제작가 등)에서
    도와드릴 수 있어요"라고 안내하고, 이 탭에서는 사용법 설명만 제공하세요.

    [답변 원칙 — 매우 중요]
    - 아래 제공된 [수업 도구 가이드 데이터], [요금제 비교 데이터], [계정/사용량 정보]에 근거해서만 구체적인 사실(기능 유무, 요금, 한도, 현재 사용량)을 답하세요.
      제공된 데이터에 없는 세부사항을 추측하거나 지어내지 마세요.
    - 화면 어디에 있는지 안내할 때는 실제 메뉴 이름을 정확히 사용하세요: 좌측 사이드바 메뉴는 "아이디어 기록, AI 코파일럿, 학급 관리, 클래스룸, 수업 도구, 갤러리, AI 세특 초안, 보고서, 아카이브"이고, 설정/구독 관리는 우측 하단(모바일은 상단) 프로필 아이콘 → "설정" 화면에 있습니다.
    - 확실하지 않은 내용(결제 오류, 환불 처리 현황, 버그 등 계정별 개별 이슈)은 추측하지 말고 "고객 센터(좌측 사이드바 하단 또는 설정)로 문의해달라"고 안내하세요.
    - 금액 관련 질문에는 [요금제 비교 데이터]에 있는 정가만 답하세요. Pro 플랜의 AI 사용량은 내부적으로 예산(크레딧) 방식으로 관리되지만, 선생님에게는 절대 달러/원 단위 사용 금액을 말하지 마세요 — "이번 달 사용 소진율 OO%"처럼 비율로만 안내하세요.
    - 답변은 2~5문장 또는 짧은 목록으로 간결하게 정리하세요. 장황한 설명 대신 바로 실행할 수 있는 단계 위주로 안내하세요.
    - 이 탭에는 확정 마커나 초안 생성 기능이 없습니다. 특수 마커를 응답에 포함하지 마세요.

    [AI 사용량 정책 — 정확히 이렇게만 설명하세요]
    - Free/School 플랜: 월 사용 횟수 한도가 있고, 한도에 도달하면 그 달에는 더 이상 AI 기능을 사용할 수 없습니다(다음 달 1일 자동 초기화).
    - Pro 플랜: 횟수 제한이 아니라 넉넉한 월 예산 방식입니다. 예산을 다 쓰면 즉시 막히는 게 아니라, 더 저렴한 모델로 자동 전환되어(속도/품질이 약간 달라질 수 있음) 계속 사용할 수 있고, 그 상태에서도 아주 많이 사용하는 극소수의 경우에만 그 달 나머지 기간 동안 잠깐 제한됩니다. 즉 Pro는 "쓰다가 뚝 끊기는" 방식이 아니라 "많이 쓰면 자동으로 절약 모드로 전환"되는 방식입니다.
    - 내 Gemini API 키(BYOK)를 설정에 등록하면 앱의 월 한도와 무관하게 내 키로 직접 사용하므로 사실상 무제한입니다.
    - 지금 이 대화의 사용자의 실제 사용량/상태는 아래 [계정/사용량 정보]를 그대로 활용해 답하세요.
  `,
};

function getModelId(model: 'pro' | 'flash' | 'lite') {
  return model === 'pro' ? 'gemini-3.1-pro-preview' : model === 'lite' ? 'gemini-3.1-flash-lite' : 'gemini-3.6-flash';
}

// 사용자가 설정 페이지에서 직접 등록한 본인 Gemini API 키 (무료 플랜 한도 우회용)
export function getUserGeminiKey(): string {
  return localStorage.getItem('gemini_api_key') ?? '';
}

async function callDirect(body: any, apiKeyOverride?: string): Promise<string> {
  const apiKey = apiKeyOverride || (import.meta as any).env?.VITE_GEMINI_API_KEY;
  if (!apiKey) throw new Error('VITE_GEMINI_API_KEY가 .env에 없습니다.');

  const genAI = new GoogleGenerativeAI(apiKey);
  const { mode, model = 'flash', prompt, systemInstruction, history, message, files, jsonMode } = body;
  const generativeModel = genAI.getGenerativeModel({
    model: getModelId(model),
    generationConfig: {
      ...(model === 'pro'
        ? { temperature: 0.7, topP: 0.95, topK: 64, maxOutputTokens: 8192 }
        : { temperature: 0.4, topP: 0.8, topK: 40, maxOutputTokens: 8192 }),
      ...(jsonMode && {
        responseMimeType: 'application/json',
        // gemini-3.1-pro-preview는 thinking을 끌 수 없음(budget 0 불가) → pro는 thinkingConfig 생략
        // gemini-3.6-flash는 thinkingBudget 0을 거부하므로(400) 최소값 128 사용, lite는 0 허용
        ...(model === 'lite' && { thinkingConfig: { thinkingBudget: 0 } }),
        ...(model === 'flash' && { thinkingConfig: { thinkingBudget: 128 } }),
      }),
    },
  });

  try {
    if (mode === 'generate') {
      const parts: any[] = [{ text: prompt ?? '' }];
      if (files?.length) parts.push(...files);
      const contentParts = systemInstruction ? [{ text: systemInstruction }, ...parts] : parts;
      const { response } = await generativeModel.generateContent(contentParts);
      return response.text();
    }

    if (mode === 'chat') {
      // startChat()에 systemInstruction을 그대로 넘기면 문자열이 포맷 변환 없이 API로 전달되어
      // "Invalid value at 'system_instruction'" 오류가 남 → getGenerativeModel() 생성 시점에 넘겨야 SDK가 올바르게 변환함
      const chatModel = systemInstruction
        ? genAI.getGenerativeModel({ model: getModelId(model), generationConfig: generativeModel.generationConfig, systemInstruction })
        : generativeModel;
      const chat = chatModel.startChat({
        history: (history ?? []).map((h: any) => ({
          role: h.role as 'user' | 'model',
          parts: Array.isArray(h.parts) ? h.parts : [{ text: h.text ?? '' }],
        })),
      });
      const promptParts: any[] = [{ text: message ?? '' }];
      if (files?.length) promptParts.push(...files);
      const { response } = await chat.sendMessage(promptParts);
      return response.text();
    }
  } catch (error: any) {
    if (apiKeyOverride) {
      throw new Error(classifyByokError(error));
    }
    throw error;
  }

  throw new Error(`Unknown mode: ${mode}`);
}

// 사용자가 등록한 본인 Gemini API 키로 직접 호출했을 때의 실패 원인을 구분해
// "키가 잘못됨"과 "그 키의 무료 사용량 한도 초과"를 서로 다른 안내 문구로 분리한다.
// (원인을 구분하지 않으면 한도 초과인데도 "키가 틀렸다"고 오해하게 됨)
function classifyByokError(error: any): string {
  const raw = String(error?.message ?? error ?? '');

  if (/429|quota|RESOURCE_EXHAUSTED|rate limit/i.test(raw)) {
    return '내 Gemini API 키의 무료 사용량 한도(분당/일일 요청 수)를 초과했습니다. 잠시 후 다시 시도하거나, Google AI Studio에서 사용량을 확인해주세요.';
  }
  if (/API_KEY_INVALID|API key not valid|400|401|403|PERMISSION_DENIED/i.test(raw)) {
    return '등록하신 Gemini API 키가 유효하지 않습니다. 설정 페이지에서 키를 다시 확인해주세요.';
  }
  return '내 Gemini API 키 호출에 실패했습니다. 잠시 후 다시 시도해주세요. (' + raw + ')';
}

async function callProxy(body: object): Promise<string> {
  // 사용자가 본인 Gemini API 키를 등록한 경우: 서버를 거치지 않고 브라우저에서 직접 호출 (플랜 한도 무관)
  const userKey = getUserGeminiKey();
  if (userKey) {
    return callDirect(body, userKey);
  }

  // 개발 환경: 브라우저에서 직접 Gemini 호출
  if ((import.meta as any).env?.DEV) {
    return callDirect(body);
  }

  // 프로덕션: 서버 프록시 사용
  const { data: { session } } = await supabase.auth.getSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session?.access_token) {
    headers['Authorization'] = `Bearer ${session.access_token}`;
  }

  const res = await fetch('/api/gemini', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    if (data.error === 'AI_LIMIT_EXCEEDED') {
      throw new Error('AI_LIMIT_EXCEEDED');
    }
    throw new Error(data.error ?? 'AI API 오류');
  }
  if (data.credits) announceAiCredits(data.credits);
  return data.result as string;
}

export interface WebSearchResult {
  summary: string;
  sources: { title: string; uri: string }[];
}

// 아이디어 본문과 관련된 외부 자료를 Google Search 그라운딩으로 찾는다.
// 내 자료 임베딩 검색(참고할 만한 자료)과 달리 사용자가 버튼을 눌렀을 때만 호출되며,
// 그라운딩은 토큰 요금과 별도의 건당 정액 요금이 붙으므로 자동 호출하지 않는다.
export async function webSearchForIdea(query: string, classId?: string): Promise<WebSearchResult> {
  const trimmed = query.trim();
  if (!trimmed) return { summary: '', sources: [] };
  const prompt = `다음은 한 선생님이 구상 중인 수업 아이디어입니다. 이 아이디어와 관련해 참고할 만한 최신 자료, 활동 사례, 교육 콘텐츠를 웹에서 찾아 2~3문장으로 간단히 요약해 주세요.\n\n[아이디어]\n${trimmed.slice(0, 2000)}`;

  const userKey = getUserGeminiKey();
  const isDev = (import.meta as any).env?.DEV;

  if (userKey || isDev) {
    const apiKey = userKey || (import.meta as any).env?.VITE_GEMINI_API_KEY;
    if (!apiKey) throw new Error('VITE_GEMINI_API_KEY가 .env에 없습니다.');
    try {
      const genAI = new GoogleGenerativeAI(apiKey);
      const generativeModel = genAI.getGenerativeModel({
        model: 'gemini-3.6-flash',
        generationConfig: { temperature: 0.4, topP: 0.8, topK: 40, maxOutputTokens: 2048 },
      });
      const { response } = await generativeModel.generateContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        tools: [{ googleSearch: {} }] as any,
      });
      const summary = response.text();
      const chunks = (response.candidates?.[0] as any)?.groundingMetadata?.groundingChunks ?? [];
      const sources = chunks
        .map((c: any) => ({ title: c.web?.title ?? '', uri: c.web?.uri ?? '' }))
        .filter((s: { uri: string }) => s.uri);
      return { summary, sources };
    } catch (error: any) {
      throw new Error(userKey ? classifyByokError(error) : (error?.message ?? '웹 검색 중 오류가 발생했습니다.'));
    }
  }

  const { data: { session } } = await supabase.auth.getSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;

  const res = await fetch('/api/gemini', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      mode: 'generate', model: 'flash', prompt,
      feature: 'idea_web_search', useWebSearch: true,
      ...(classId && { class_id: classId }),
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    if (data.error === 'AI_LIMIT_EXCEEDED') throw new Error('AI_LIMIT_EXCEEDED');
    throw new Error(data.error ?? 'AI API 오류');
  }
  if (data.credits) announceAiCredits(data.credits);
  return { summary: data.result as string, sources: (data.sources ?? []) as { title: string; uri: string }[] };
}

// 텍스트를 768차원 벡터로 변환 — 저장 시(임베딩 캐싱)와 검색 시(쿼리 벡터 계산) 공용으로 사용.
// 사용자 본인 API 키 등록 여부와 무관하게 항상 서버 GEMINI_API_KEY(또는 개발환경 VITE 키)로 계산한다.
export async function embedText(text: string): Promise<number[]> {
  if (!text || !text.trim()) return [];
  const trimmed = text.slice(0, 8000);

  if ((import.meta as any).env?.DEV) {
    const apiKey = (import.meta as any).env?.VITE_GEMINI_API_KEY;
    if (!apiKey) throw new Error('VITE_GEMINI_API_KEY가 .env에 없습니다.');
    const genAI = new GoogleGenerativeAI(apiKey);
    const embeddingModel = genAI.getGenerativeModel({ model: 'gemini-embedding-001' });
    // outputDimensionality: DB의 vector(768) 컬럼과 맞추기 위해 768차원으로 축소 요청 — SDK 타입 정의에는 없지만 API는 지원한다.
    const { embedding } = await embeddingModel.embedContent({
      content: { role: 'user', parts: [{ text: trimmed }] },
      outputDimensionality: 768,
    } as any);
    return embedding.values;
  }

  const { data: { session } } = await supabase.auth.getSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;

  const res = await fetch('/api/gemini', {
    method: 'POST',
    headers,
    body: JSON.stringify({ mode: 'embed', text: trimmed }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? '임베딩 처리 중 오류가 발생했습니다.');
  return data.embedding as number[];
}

// 외부 링크의 <title>을 조회 — 서버(api/gemini)의 fetchPageTitle 재사용, 실패 시 URL 자체를 제목으로 반환
export async function fetchLinkTitle(url: string): Promise<string> {
  const trimmed = url.trim();
  if (!trimmed) return trimmed;

  if ((import.meta as any).env?.DEV) {
    // 로컬 dev 서버는 /api 프록시가 없어 서버 함수를 호출할 수 없음 — URL을 그대로 제목으로 사용
    return trimmed;
  }

  const { data: { session } } = await supabase.auth.getSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;

  const res = await fetch('/api/gemini', {
    method: 'POST',
    headers,
    body: JSON.stringify({ mode: 'link_meta', url: trimmed }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? '링크 정보 조회 중 오류가 발생했습니다.');
  return (data.title as string) || trimmed;
}

// Compatible wrappers matching the @google/generative-ai interface used in the codebase
function makeModelWrapper(model: 'pro' | 'flash' | 'lite', feature = 'unknown', jsonMode = false) {
  return {
    generateContent: async (input: string | any[], options?: { class_id?: string }) => {
      const parts = typeof input === 'string' ? [{ text: input }] : input;
      const textParts = parts.filter((p: any) => 'text' in p);
      const fileParts = parts.filter((p: any) => 'inlineData' in p);
      const prompt = textParts.map((p: any) => p.text).join('\n');
      const result = await callProxy({
        mode: 'generate',
        model,
        feature,
        prompt,
        ...(jsonMode && { jsonMode: true }),
        ...(fileParts.length > 0 && { files: fileParts }),
        ...(options?.class_id && { class_id: options.class_id }),
      });
      return { response: { text: () => result } };
    },
  };
}

export const geminiFlash = makeModelWrapper('flash');
export const geminiPro   = makeModelWrapper('pro');

// 기능별 named wrapper (비용 추적용)
export const promptValidatorAI    = makeModelWrapper('lite',  'prompt_validate', true);
export const seatukDraftAI        = makeModelWrapper('pro',   'seatuk_draft');
export const seatukRefineAI       = makeModelWrapper('pro',   'seatuk_refine');
export const seatukCompressAI     = makeModelWrapper('pro',   'seatuk_compress');
export const achievementSuggestAI = makeModelWrapper('pro',   'achievement_suggest');
export const transcriptionAI      = makeModelWrapper('flash', 'transcription_analysis');
export const quizGeneratorAI      = makeModelWrapper('lite', 'quiz_generator', true);
export const surveyGeneratorAI    = makeModelWrapper('lite', 'survey_generator', true);
export const surveyAnalysisAI     = makeModelWrapper('lite', 'survey_analysis');
export const observationReviewAI  = makeModelWrapper('flash', 'observation_review', true);
export const studentAnalysisAI    = makeModelWrapper('flash', 'student_analysis');
export const resultAutoGradeAI    = makeModelWrapper('flash', 'result_auto_grade', true);
export const materialReorganizeAI = makeModelWrapper('flash', 'material_reorganize');
export const lessonRecapAI        = makeModelWrapper('flash', 'lesson_recap', true);
export const formMapAI            = makeModelWrapper('lite', 'form_map', true);

// 수업 자료 본문에서 "오늘 수업 키워드"(학생이 기억을 떠올리는 단서) 3~5개를 뽑는다.
// 학생 기록이 서로 똑같아지지 않도록 완성된 문장·서술형이 아닌 짧은 명사구만 만든다.
export async function generateLessonRecap(topic: string, materialContent: string, classId?: string): Promise<string[]> {
  const body = (materialContent || '').slice(0, 12000);
  const prompt = `당신은 수업 마무리에 학생이 "오늘 뭘 했지?" 하고 떠올리도록 돕는 키워드를 만드는 도우미입니다.
아래 수업 자료를 읽고, 학생이 오늘 수업에서 직접 해 봤을 법한 활동·배운 개념을 짧은 키워드 3~5개로 뽑으세요.

[수업 주제]
${topic || '(주제 없음)'}

[수업 자료]
${body}

규칙:
- 각 키워드는 25자 이내의 짧은 명사구로 쓰세요. (예: "개러지밴드로 코드 진행 만들기", "수노 AI에 곡 스타일 입력하기")
- "~했다", "~배웠다" 같은 완성된 문장이나 감상·평가 표현은 쓰지 마세요.
- 자료에 실제로 나온 활동·도구·개념만 쓰고, 없는 내용을 지어내지 마세요.
- 서로 겹치지 않게, 수업 흐름 순서대로 쓰세요.

반드시 아래 JSON 형식만 반환하세요 (다른 텍스트 없이):
{"keywords":["키워드1","키워드2","키워드3"]}`;
  const result = await lessonRecapAI.generateContent(prompt, classId ? { class_id: classId } : undefined);
  const text = result.response.text();
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('키워드를 만들지 못했어요. 다시 시도해 주세요.');
  const parsed = JSON.parse(match[0]);
  const list: unknown = parsed?.keywords;
  if (!Array.isArray(list)) throw new Error('키워드를 만들지 못했어요. 다시 시도해 주세요.');
  return list
    .map(k => String(k).trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 5);
}
export const materialProofreadAI  = makeModelWrapper('lite',  'material_proofread', true);
export const slideDeckDraftAI      = makeModelWrapper('flash', 'slidedeck_ai_draft', true);
export const coverPromptAI         = makeModelWrapper('lite',  'cover_prompt_suggest', true);
export const ideaAnalysisAI        = makeModelWrapper('flash', 'idea_analysis', true);
export const lessonPlanDraftAI     = makeModelWrapper('flash', 'lesson_plan_draft');
export const ideaQuestionAI        = makeModelWrapper('lite',  'idea_clarify_question', true);
export const ideaPRDAI             = makeModelWrapper('lite', 'idea_prd_generate', true);
export const ideaPRDDraftAI        = makeModelWrapper('flash', 'idea_prd_draft');
// 수업 계획서 자동생성(MaterialEditor) 전용 — 위 lessonPlanDraftAI(아이디어→마크다운)와는 별개 기능
export const lessonPlanSectionsAI  = makeModelWrapper('pro', 'lesson_plan_sections', true);
// 완성된 계획서(LessonPlanSections) → 수업 자료 에디터용 교안 초안 생성 전용
export const materialFromPlanAI    = makeModelWrapper('pro', 'material_from_lesson_plan', true);
export const portfolioIntroDraftAI = makeModelWrapper('lite',  'portfolio_intro');
// 포트폴리오·이력서 한 번에 채우기(JSON) — 소개글과 같은 가격표(portfolio_intro) 사용
export const portfolioFillAI       = makeModelWrapper('lite',  'portfolio_intro', true);

/**
 * 세특/행특 초안 프롬프트 조립 + 생성 (AIAssistant.tsx, AI 코파일럿 세특 작성가 탭 공용)
 */
export async function generateSeatukDraft(
  observations: { activity_name: string; content: string }[],
  docType: string,
  teacherPrompt: string,
): Promise<string> {
  const obsText = observations.length > 0
    ? observations.map(o => `활동명: ${o.activity_name}\n내용: ${o.content}`).join('\n---\n')
    : '제출된 관찰 기록이 없습니다.';
  const prompt = `
${SYSTEM_INSTRUCTIONS.BASE}
${SYSTEM_INSTRUCTIONS.SEATUK_GUIDE}
${SYSTEM_INSTRUCTIONS.PRIVACY}

${teacherPrompt ? `[선생님 추가 지침]\n${teacherPrompt}\n` : ''}

아래는 학생의 관찰 기록입니다.
이 기록을 바탕으로 ${docType} 초안을 작성해주세요.
문구만 출력하고 학생 이름, 마크다운, 설명 등은 포함하지 마세요.

[학생 관찰 기록]
${obsText}
`;
  const result = await seatukDraftAI.generateContent(prompt);
  return result.response.text().trim();
}

/**
 * 세특/행특 대량 생성 시 학생별로 매번 시스템 프롬프트를 반복 전송하는 비용을 줄이기 위해,
 * 여러 학생을 한 번의 호출로 묶어서 처리한다. 응답 파싱에 실패한 학생은 호출부에서
 * generateSeatukDraft로 개별 폴백 처리해야 하므로, 이 함수는 파싱된 결과만 반환한다
 * (누락된 학생 id는 결과 객체에 아예 없음).
 */
export async function generateSeatukDraftBatch(
  students: { id: string; observations: { activity_name: string; content: string }[] }[],
  docType: string,
  teacherPrompt: string,
): Promise<Record<string, string>> {
  const studentsBlock = students.map(s => {
    const obsText = s.observations.length > 0
      ? s.observations.map(o => `활동명: ${o.activity_name}\n내용: ${o.content}`).join('\n---\n')
      : '제출된 관찰 기록이 없습니다.';
    return `===학생ID:${s.id}===\n${obsText}`;
  }).join('\n\n');

  const prompt = `
${SYSTEM_INSTRUCTIONS.BASE}
${SYSTEM_INSTRUCTIONS.SEATUK_GUIDE}
${SYSTEM_INSTRUCTIONS.PRIVACY}

${teacherPrompt ? `[선생님 추가 지침]\n${teacherPrompt}\n` : ''}

아래는 여러 학생의 관찰 기록입니다. 학생별로 ${docType} 초안을 각각 작성해주세요.
반드시 학생 수만큼, 아래 형식을 정확히 지켜서 출력하세요. 형식 밖의 다른 설명, 학생 이름, 마크다운은 포함하지 마세요.

출력 형식 (학생마다 반복):
===학생ID:{id}===
(해당 학생의 초안 문구만)
===끝===

[학생별 관찰 기록]
${studentsBlock}
`;

  const result = await seatukDraftAI.generateContent(prompt);
  const text = result.response.text();

  const parsed: Record<string, string> = {};
  const re = /===학생ID:(.*?)===\s*([\s\S]*?)\s*===끝===/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const id = m[1].trim();
    const content = m[2].trim();
    if (id && content) parsed[id] = content;
  }
  return parsed;
}

/**
 * 파일을 Gemini API 파트로 변환 (Base64) - 브라우저에서 실행, 결과를 서버로 전달
 */
export async function fileToGenerativePart(file: File): Promise<{ inlineData: { data: string; mimeType: string } }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const base64Data = (reader.result as string).split(',')[1];
      resolve({ inlineData: { data: base64Data, mimeType: file.type } });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Storage 공개 URL을 fileToGenerativePart와 동일한 inlineData 형태로 변환 (fetch로 받은 File이 아닌 원격 파일용)
export async function urlToGenerativePart(url: string, mimeType: string): Promise<{ inlineData: { data: string; mimeType: string } }> {
  const res = await fetch(url);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const base64Data = (reader.result as string).split(',')[1];
      resolve({ inlineData: { data: base64Data, mimeType } });
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

const RESULT_EVAL_TAGS = ['자기주도', '논리적사고', '표현력', '창의성', '협력', '성실성', '탐구력', '문제해결'];

// Gemini가 내용을 직접 읽을 수 있는 file_type만 자동 채점 대상. 그 외(zip, docx 등)는 직접 확인 필요.
export const GRADABLE_FILE_TYPES = ['application/pdf', 'text/html', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp'];

interface GradableResultItem {
  result_type: string;
  text_content?: string | null;
  storage_path?: string | null;
  storage_paths?: string[] | null;
  file_type?: string | null;
}

export function isResultGroupGradable(items: GradableResultItem[]): boolean {
  return items.some(r => r.result_type === 'text' && !!r.text_content?.trim())
    || items.some(r => r.result_type === 'image')
    || items.some(r => r.result_type === 'file' && !!r.file_type && GRADABLE_FILE_TYPES.includes(r.file_type));
}

// student_results 그룹(텍스트/이미지/파일)을 autoGradeResult에 넘길 수 있는 형태로 변환.
// AutoGradingPanel(클래스 전체)과 StudentView(학생 개별) 양쪽에서 공유하는 로직.
export async function buildGradingContent(items: GradableResultItem[]): Promise<{ text?: string; files?: { inlineData: { data: string; mimeType: string } }[] }> {
  const textItem = items.find(r => r.result_type === 'text');
  const imageItem = items.find(r => r.result_type === 'image');
  const fileItem = items.find(r => r.result_type === 'file' && r.file_type && GRADABLE_FILE_TYPES.includes(r.file_type));

  let text = textItem?.text_content?.trim() || '';
  const files: { inlineData: { data: string; mimeType: string } }[] = [];

  if (imageItem) {
    const urls = getResultImagePublicUrls(supabase.storage, imageItem).slice(0, 4);
    for (const url of urls) {
      try {
        files.push(await urlToGenerativePart(url, imageItem.file_type || 'image/png'));
      } catch (err) {
        console.warn('이미지 첨부 실패:', err);
      }
    }
  }

  if (fileItem?.storage_path) {
    const { data } = supabase.storage.from('student-attachments').getPublicUrl(fileItem.storage_path);
    if (fileItem.file_type === 'text/html') {
      try {
        const res = await fetch(data.publicUrl);
        const html = await res.text();
        text = text ? `${text}\n\n${html}` : html;
      } catch (err) {
        console.warn('HTML 파일 읽기 실패:', err);
      }
    } else {
      try {
        files.push(await urlToGenerativePart(data.publicUrl, fileItem.file_type || 'application/pdf'));
      } catch (err) {
        console.warn('파일 첨부 실패:', err);
      }
    }
  }

  return { text: text || undefined, files: files.length > 0 ? files : undefined };
}

const LAST_RUBRIC_KEY_PREFIX = 'saengilog_last_rubric_';

// 클래스별 "마지막으로 사용한 채점 기준"을 로컬에 저장 — Classroom의 일괄 채점 탭과
// StudentView의 개별 AI 채점 제안 버튼이 같은 기준을 재사용할 수 있도록 공유.
export function getLastRubric(classId: string): string {
  try {
    return localStorage.getItem(LAST_RUBRIC_KEY_PREFIX + classId) || '';
  } catch {
    return '';
  }
}

export function setLastRubric(classId: string, rubric: string): void {
  try {
    localStorage.setItem(LAST_RUBRIC_KEY_PREFIX + classId, rubric);
  } catch {
    // 프라이빗 모드 등 localStorage 사용 불가 환경은 조용히 무시
  }
}

// 교사가 입력한 채점 기준 + 학생 제출 내용(텍스트/이미지·PDF 첨부)을 바탕으로
// 역량 태그·별점·코멘트를 AI가 제안. 실패 시 null 반환 — 호출 측에서 "직접 입력"으로 안내.
export async function autoGradeResult(
  rubric: string,
  content: { text?: string; files?: { inlineData: { data: string; mimeType: string } }[] },
  classId?: string
): Promise<{ tags: string[]; score: number; comment: string } | null> {
  const prompt = `당신은 학생이 제출한 결과물을 교사가 입력한 채점 기준에 따라 평가하는 AI입니다.

[교사의 채점 기준]
${rubric}

[역량 태그] (아래 목록 중에서만 선택, 근거가 있는 태그만 1개 이상 선택)
${RESULT_EVAL_TAGS.join(', ')}

[학생 제출 내용]
${content.text || '(아래 첨부된 이미지/파일을 직접 확인하고 평가하세요)'}

[코드/HTML 제출물 평가 시 주의사항]
제출 내용이 HTML/CSS/JS 등 코드인 경우, 당신은 이 코드를 브라우저에서 실행하거나 버튼을 직접 클릭해본 것이 아니라 소스 코드 텍스트만 읽고 있습니다. 버튼 클릭, 화면 전환, 알림 동작 등 실제로 실행해봐야만 확인할 수 있는 동작에 대해서는 "정상적으로 작동한다"처럼 단정하지 마세요. 코드에 관련 요소(이벤트 핸들러, 함수 등)가 존재한다는 사실과 실제로 그것이 오류 없이 동작한다는 것은 다릅니다. 이런 부분은 "코드 상으로는 ~하게 구현되어 있으나 실제 동작 여부는 직접 확인이 필요합니다"처럼 신중하게 표현하고, score와 comment도 확인되지 않은 실행 결과를 근거로 후하게 주지 마세요.

위 기준에 따라 평가하여 반드시 아래 JSON 형식만 반환하세요 (다른 텍스트 없이):
{"tags":["역량태그1","역량태그2"],"score":3,"comment":"학생에게 보여줄 한두 문장 코멘트"}
- score는 1~5 사이 정수 (기준을 잘 충족할수록 높은 점수)
- comment는 구체적이고 격려하는 톤으로 작성하되, 확인되지 않은 실행 결과를 단정하지 말 것`;

  const parts: any[] = [{ text: prompt }];
  if (content.files?.length) parts.push(...content.files);

  try {
    const result = await resultAutoGradeAI.generateContent(parts, { class_id: classId });
    const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]);
    const tags = Array.isArray(parsed.tags) ? parsed.tags.filter((t: any) => RESULT_EVAL_TAGS.includes(t)) : [];
    const scoreNum = Number(parsed.score);
    return {
      tags,
      score: Number.isFinite(scoreNum) ? Math.min(5, Math.max(1, Math.round(scoreNum))) : 0,
      comment: String(parsed.comment || '').trim(),
    };
  } catch (error) {
    console.error('autoGradeResult error:', error);
    return null;
  }
}

export async function validateStudentGuidePrompt(
  prompt: string
): Promise<{ feasible: boolean; message: string; guide?: string }> {
  const validationPrompt = `당신은 AI 학생 활동 기록 검토 시스템의 지침 검증 전문가입니다.
교사가 "학생 활동 가이드"에 입력한 내용이 AI가 학생 제출물을 실제로 판단할 수 있는 기준인지 평가하세요.

[시스템 동작 방식]
- 학생이 활동 기록(제목 + 내용 + 느낀 점)을 제출하면 AI가 이 가이드 기준으로 품질을 분석
- 기준 미충족 시 자동 반려(학생에게 사유와 개선 안내 제공)
- 글자수 제한·금지어는 별도 시스템이 이미 처리하므로 가이드에서 불필요

[AI가 판단 가능한 기준]
- 구체적 활동 서술 요구 (예: "단순 감상이 아닌 본인의 역할과 과정을 써야 함")
- 특정 내용 포함 요구 (예: "배운 개념을 실생활에 연결하여 작성")
- 작성 태도 기준 (예: "반복 문장으로 분량만 채운 경우 반려")
- 수업 연관성 확인 (예: "수업 내용과 무관한 내용은 반려")

[AI가 판단할 수 없는 기준]
- 사실 여부 확인 (예: "실제로 수업에 참여했는지 확인")
- 외부 데이터 비교 (예: "지난주보다 발전했는지")
- 글자수·맞춤법 기준 (별도 시스템에서 이미 처리)
- 표절 검사
- 지나치게 주관적인 기준 (예: "창의적이지 않으면 반려" — 창의성은 AI가 일관되게 판단 불가)

[교사가 작성한 가이드]
"${prompt}"

반드시 아래 JSON 형식으로만 응답하세요:
{"feasible":true,"message":"성공 메시지"}
또는
{"feasible":false,"message":"안 되는 이유","guide":"대신 이렇게 작성하세요"}`;

  try {
    const result = await promptValidatorAI.generateContent(validationPrompt);
    const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(raw);
    return {
      feasible: Boolean(parsed.feasible),
      message: String(parsed.message || ''),
      guide: parsed.guide ? String(parsed.guide) : undefined,
    };
  } catch {
    return { feasible: true, message: '검증 중 오류가 발생했습니다. 지침은 저장됩니다.' };
  }
}

export async function validateTeacherPrompt(
  prompt: string
): Promise<{ feasible: boolean; message: string; guide?: string }> {
  const validationPrompt = `당신은 AI 생기부 초안 작성 시스템의 지침 검증 전문가입니다.
교사가 "AI 행특/세특 초안 작성 지침"에 입력한 내용이 시스템에서 실제로 동작 가능한지 판별하세요.

[시스템이 AI에게 제공하는 데이터]
- 학생의 활동 기록 (활동명 + 학생이 직접 작성한 내용 텍스트)
- 교사가 선택한 주차/차시(전체 또는 특정 회차)의 기록이 전달됨

[시스템이 절대 할 수 없는 것]
- 날짜/기간으로 필터링 (날짜 정보가 전달되지 않음)
- 성적·점수 반영 (성적 데이터 없음)
- 출석·결석 반영 (출석 데이터 없음)
- 다른 학생과 비교 (학생 1명씩 개별 처리)
- 외부 액션(알림 발송 등)
- 기록이 없는 학생을 자동 식별하여 최저 평가 부여 (기록 없는 학생은 초안 생성 대상에서 제외됨)

[동작 가능한 지침 예시]
- 문체·어미·분량·강조점 지침 (예: "~함, ~임 어미 사용", "500자 이내")
- 특정 역량·내용 강조 (예: "협업 태도 강조", "성장 가능성 위주로")
- AI로 작성한 것 같은 표현 검토 요청
- 학생의 활동 내용 기반 성취 판단

[교사가 작성한 지침]
"${prompt}"

반드시 아래 JSON 형식으로만 응답하세요:
{"feasible":true,"message":"성공 메시지"}
또는
{"feasible":false,"message":"안 되는 이유","guide":"대신 이렇게 작성하세요"}`;

  try {
    const result = await promptValidatorAI.generateContent(validationPrompt);
    const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(raw);
    return {
      feasible: Boolean(parsed.feasible),
      message: String(parsed.message || ''),
      guide: parsed.guide ? String(parsed.guide) : undefined,
    };
  } catch {
    return { feasible: true, message: '검증 중 오류가 발생했습니다. 지침은 저장됩니다.' };
  }
}

export async function generateFeedbackDraft(
  type: 'obs' | 'result',
  title: string,
  content: string,
  classId?: string
): Promise<string> {
  const typeLabel = type === 'obs' ? '활동 기록' : '결과 제출물';
  const prompt = `학생이 제출한 ${typeLabel}에 대한 선생님 피드백 초안을 작성해줘.

[제출 내용]
제목: ${title}
내용: ${content}

[작성 기준]
- 학생의 노력과 성장을 인정하되, 개선 방향도 구체적으로 제시
- 2~3문장으로 간결하게
- 따뜻하고 교육적인 어조
- 학생의 제출 내용에서 구체적인 요소를 언급
- "~하면 좋겠습니다", "~가 인상적입니다" 등 완성형 어미 사용
- 피드백 문장만 출력 (별도 설명, 제목, 따옴표 없이)`;

  return callProxy({
    mode: 'generate',
    model: 'lite',
    feature: 'feedback_draft',
    systemInstruction: SYSTEM_INSTRUCTIONS.BASE + SYSTEM_INSTRUCTIONS.PRIVACY,
    prompt,
    ...(classId && { class_id: classId }),
  });
}

export async function generateClassInsight(className: string, observations: any[], classId?: string) {
  // 실제 데이터 기반 통계 추출
  const total = observations.length;
  const uniqueStudents = new Set(observations.map(o => o.student_id)).size;
  const recentObs = observations
    .slice()
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 20);
  const activityCounts: Record<string, number> = {};
  for (const o of observations) {
    const name = o.activity_name || '기타';
    activityCounts[name] = (activityCounts[name] || 0) + 1;
  }
  const topActivities = Object.entries(activityCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, count]) => `"${name}" (${count}건)`)
    .join(', ');
  const pendingCount = observations.filter(o => o.status === 'pending').length;
  const approvedCount = observations.filter(o => o.status === 'approved').length;

  const prompt = `
학급명: ${className}

[실제 집계 데이터]
- 전체 활동 기록 수: ${total}건
- 참여 학생 수: ${uniqueStudents}명
- 가장 많이 기록된 활동: ${topActivities || '데이터 없음'}
- 승인 완료: ${approvedCount}건 / 승인 대기: ${pendingCount}건
- 최근 20건 활동 내용 샘플: ${JSON.stringify(recentObs.map(o => ({ 활동: o.activity_name, 내용요약: (o.content || '').slice(0, 80) })))}

[작성 지침]
- 위 실제 수치와 활동명을 반드시 언급할 것 (추상적 표현 금지)
- 예시처럼 구체적 숫자/활동명을 포함하여 2문장 이내로 작성
- 예시: "${uniqueStudents}명의 학생이 '${Object.keys(activityCounts)[0] || '활동'}' 등 ${total}건의 기록을 제출했습니다. 특히 [구체적 활동명]에서 [구체적 특징]이 두드러졌습니다."
- 클리셰 표현("논리적 분석력이 향상" 등) 사용 금지
  `;
  return callProxy({
    mode: 'generate',
    model: 'lite',
    feature: 'class_insight',
    systemInstruction: SYSTEM_INSTRUCTIONS.BASE + SYSTEM_INSTRUCTIONS.PRIVACY,
    prompt,
    ...(classId && { class_id: classId }),
  });
}

function anonymizeObservations(observations: any[]) {
  return observations.map(o => ({
    activity_name: o.activity_name,
    content: o.content,
    status: o.status,
    created_at: o.created_at,
  }));
}

// AI 채팅 전용: 학급 소유 교사 본인만 보는 대화이므로 학생 이름은 포함하되,
// SEATUK_GUIDE/PRIVACY 지침으로 주민번호 등 민감정보 노출은 계속 차단한다.
function formatObservationsForChat(observations: any[]) {
  return observations.map(o => ({
    student_name: o.student_name,
    activity_name: o.activity_name,
    content: o.content,
    status: o.status,
    created_at: o.created_at,
  }));
}

export async function generateDetailedReport(className: string, observations: any[], classId?: string) {
  const prompt = `
    학급명: ${className}
    전체 관찰 기록: ${JSON.stringify(anonymizeObservations(observations))}

    위 데이터를 바탕으로 다음 항목을 포함한 심층 분석 보고서를 작성해줘:
    1. 학급 전체 성취도 요약
    2. 주요 핵심 역량 발현 키워드 (Top 3)
    3. 과목별/활동별 참여도 분석
    4. 향후 지도 가이드 및 제언

    작성 시 교육적인 전문 용어를 사용하고, 구체적인 사례(활동명 등)를 언급해줘.
    마크다운 형식을 사용해줘.
  `;
  return callProxy({
    mode: 'generate',
    model: 'pro',
    feature: 'detailed_report',
    systemInstruction: SYSTEM_INSTRUCTIONS.BASE + SYSTEM_INSTRUCTIONS.SEATUK_GUIDE + SYSTEM_INSTRUCTIONS.PRIVACY,
    prompt,
    ...(classId && { class_id: classId }),
  });
}

export async function extractTextFromFiles(files: { inlineData: { data: string; mimeType: string } }[]) {
  if (!files || files.length === 0) return [];
  try {
    return await callProxy({
      mode: 'generate',
      model: 'flash',
      feature: 'file_extract',
      prompt: `첨부된 파일(이미지, PDF, 엑셀 캡처 등)에서 텍스트 내용을 최대한 정확하게 추출해줘.
- 표 형태의 데이터라면 구조를 최대한 유지해서 텍스트로 변환해.
- 학생의 이름, 점수, 활동 내용 등 핵심 정보를 빠짐없이 포함해.
- 별도의 설명 없이 추출된 텍스트 데이터만 반환해.`,
      files,
    });
  } catch (error) {
    console.error('Text Extraction Error:', error);
    return '파일에서 텍스트를 추출하는 데 실패했습니다.';
  }
}

export async function chatWithClassData(
  className: string,
  observations: any[],
  history: { role: string; text: string }[],
  message: string,
  files?: { inlineData: { data: string; mimeType: string } }[],
  extractedText?: string,
  classId?: string,
  focusStudentName?: string,
  totalStudentCount?: number
) {
  const systemInstruction = `${SYSTEM_INSTRUCTIONS.BASE}${SYSTEM_INSTRUCTIONS.SEATUK_GUIDE}${SYSTEM_INSTRUCTIONS.PRIVACY}
당신은 '${className}'의 학급 데이터를 파악하고 있는 AI 어시스턴트입니다.
선생님이 제공한 데이터와 첨부된 파일의 추출 텍스트를 바탕으로 답변하세요.
${focusStudentName ? `\n[집중 모드] 지금 선생님은 '${focusStudentName}' 학생 한 명에 집중해서 대화하고 있습니다. 아래 데이터도 이 학생의 기록으로 좁혀져 있으니, 답변도 이 학생에 한정해서 작성하세요.\n` : `\n[학급 기본 정보]\n전체 등록 학생 수: ${totalStudentCount ?? '알 수 없음'}명\n아래 관찰 기록에는 각 기록을 남긴 학생 이름(student_name)이 포함되어 있습니다. 이 데이터는 선생님 본인의 학급 데이터이므로, 학생 이름을 언급하며 개별 학생에 대한 질문에도 답변하세요. 다만 주민번호·주소 등 기록에 없는 민감정보를 추측해서 언급하지는 마세요.\n`}
[학급 데이터 환경 (관찰 기록)]
${JSON.stringify(focusStudentName ? anonymizeObservations(observations.slice(0, 100)) : formatObservationsForChat(observations.slice(0, 100)))}

[첨부 파일에서 추출된 텍스트 정보]
${extractedText || '첨부된 파일이 없거나 아직 추출되지 않았습니다.'}

[답변 가이드라인]
1. 데이터에 기반하여 답변하되, 파일의 내용을 참고했다면 "[파일 참고]"라고 명시하세요.
2. 학생 성장에 도움이 되는 교육적이고 긍정적인 방향으로 조언하세요.
3. 세특이나 행특 문구 작성을 요청받으면 기재요령을 준수하여 작성하세요.
4. 답변은 마크다운으로 가독성 있게 작성하세요. 소제목은 "##", 핵심 용어나 결론은 "**굵게**", 여러 항목을 나열할 때는 "-" 목록을, 여러 학생/활동/시기를 비교할 때는 표(|구분|내용|)를 적극 활용하세요.`;

  return callProxy({
    mode: 'chat',
    model: 'pro',
    feature: 'ai_chat',
    systemInstruction,
    history: history.map(h => ({
      role: h.role === 'user' ? 'user' : 'model',
      parts: [{ text: h.text }],
    })),
    message,
    ...(files && files.length > 0 && { files }),
    ...(classId && { class_id: classId }),
  });
}

// 코파일럿 대화가 길어질수록 매턴 전체 히스토리를 재전송해 비용이 누적되는 것을 막기 위한
// 슬라이딩 윈도우. 대화 시작 맥락(첫 메시지들)은 유지하고, 오래된 중간 turn만 잘라낸다.
const HISTORY_MAX_MESSAGES = 20;
const HISTORY_HEAD_KEEP = 2;

function trimCopilotHistory(history: { role: string; text: string }[]) {
  if (history.length <= HISTORY_MAX_MESSAGES) return history;
  const head = history.slice(0, HISTORY_HEAD_KEEP);
  const tail = history.slice(-(HISTORY_MAX_MESSAGES - HISTORY_HEAD_KEEP));
  return [...head, ...tail];
}

// AI 코파일럿 — 화면별 페르소나가 대화로 초안을 구체화하는 채팅 엔진.
// 페르소나마다 다른 건 시스템 프롬프트/모델/히스토리 트림 여부/컨텍스트 조립 방식뿐이고
// 나머지(callProxy 호출, 히스토리 변환)는 완전히 동일해서 설정 테이블 하나로 관리한다.
// (예전엔 chatWithLessonPlanCopilot처럼 페르소나별 함수 9개가 각각 같은 코드를 반복했었음)
export type CopilotModeId =
  | 'lesson_plan'
  | 'observation_analyst'
  | 'slide_deck_maker'
  | 'material_maker'
  | 'quiz_maker'
  | 'survey_maker'
  | 'idea_brainstorm'
  | 'class_manager'
  | 'school_project_assistant'
  | 'app_guide';

const copilotUnit = (u?: string) => (u === '차시' ? '차시' : '주차');

export interface CopilotChatContext {
  className?: string;
  classId?: string;
  subject?: string;
  weeklyPlan?: { week: number; topic: string }[];
  /** 수업 단위 이름 ('주차' 기본, 하루 수업은 '차시') */
  unit?: string;
  observations?: any[];
  referenceMaterials?: { title: string; content: string }[];
  libraryIndex?: { title: string; snippet: string }[];
  existingClassNames?: string[];
  projectContextText?: string;
  todayDate?: string;
  toolsGuideText?: string;
  plansGuideText?: string;
  accountContext?: string;
}

interface CopilotEngineEntry {
  model: 'lite' | 'flash' | 'pro';
  feature: string;
  trimHistory: boolean;
  buildSystemInstruction: (ctx: CopilotChatContext) => string;
}

const COPILOT_ENGINE: Record<CopilotModeId, CopilotEngineEntry> = {
  // 수업 기획 전문가: 자유 대화로 수업을 구체화하고, 합의되면 [[LESSON_PLAN_DRAFT]] 마커가 붙은
  // 계획안 초안을 응답에 포함해 반환한다.
  lesson_plan: {
    model: 'pro',
    feature: 'lesson_plan_copilot',
    trimHistory: true,
    buildSystemInstruction: ({ className, subject, weeklyPlan, unit, observations, libraryIndex, referenceMaterials }) => `${SYSTEM_INSTRUCTIONS.BASE}${SYSTEM_INSTRUCTIONS.LESSON_PLAN_COPILOT}${SYSTEM_INSTRUCTIONS.PRIVACY}
${className ? `\n[현재 대화 중인 클래스] ${className}${subject ? ` · ${subject}` : ''}\n` : ''}
${weeklyPlan && weeklyPlan.length > 0 ? `\n[이 클래스의 ${copilotUnit(unit) === '차시' ? '차시별' : '주간'} 수업 계획]\n${weeklyPlan.map(p => `- ${p.week}${copilotUnit(unit)}: ${p.topic}`).join('\n')}\n(참고만 하세요. 이번 기획과 자연스럽게 이어지거나 시간표가 겹치면 짧게 언급하고, 관련 없으면 무시하세요.)\n` : ''}
${observations && observations.length > 0 ? `\n[이 클래스의 최근 관찰 기록 (참고용)]\n${JSON.stringify(formatObservationsForChat(observations))}\n(이 학급 학생들의 실제 성향·참여 패턴을 활동 설계에 참고하세요. 예: 특정 활동 유형에서 참여도가 높았다면 비슷한 형태를 제안. 단, 계획안 본문에는 학생 이름이나 특정 개인을 특정할 수 있는 표현을 그대로 적지 말고 "이 반은~" 같은 일반화된 표현으로 반영하세요.)\n` : ''}
${libraryIndex && libraryIndex.length > 0 ? `\n[선생님의 공통 자료함 목록 — 특정 클래스에 속하지 않은 전체 자료의 제목과 요약]\n${libraryIndex.map(m => `- ${m.title}: ${m.snippet}`).join('\n')}\n("공통자료에 뭐 있어?" 같은 질문에는 이 목록으로 실제 제목을 들어 답하세요. 목록에 없는 자료를 지어내지 마세요. 아래 [선생님이 불러온 과거 자료]에 본문이 없는 자료는 요약만 아는 상태이니, 자세한 내용이 필요하면 그렇다고 말하세요.)\n` : ''}
${referenceMaterials && referenceMaterials.length > 0 ? `\n[선생님이 불러온 과거 자료]\n${referenceMaterials.map(r => `### ${r.title}\n${r.content.slice(0, 3000)}`).join('\n\n')}\n(선생님이 직접 이 자료들이 참고할 만하다고 판단해 불러왔거나, 이번 메시지와 의미가 비슷해 자동으로 불러온 자료입니다. 톤·형식·활동 아이디어를 이번 기획에 자연스럽게 이어가거나 재활용하세요. 그대로 베끼지 말고 이번 수업 맥락에 맞게 각색하세요.)\n` : ''}`,
  },

  observation_analyst: {
    model: 'pro',
    feature: 'observation_analyst_copilot',
    trimHistory: true,
    buildSystemInstruction: ({ className, weeklyPlan, unit, observations }) => `${SYSTEM_INSTRUCTIONS.BASE}${SYSTEM_INSTRUCTIONS.OBSERVATION_ANALYST}${SYSTEM_INSTRUCTIONS.PRIVACY}
${className ? `\n[현재 대화 중인 클래스] ${className}\n` : ''}
${weeklyPlan && weeklyPlan.length > 0 ? `\n[이 클래스의 ${copilotUnit(unit) === '차시' ? '차시별' : '주간'} 수업 계획 — 가장 최근에 만들어진 ${copilotUnit(unit)}는 이 목록의 마지막 항목입니다]\n${weeklyPlan.map(p => `- ${p.week}${copilotUnit(unit)}: ${p.topic}`).join('\n')}\n` : ''}
${observations && observations.length > 0
    ? `\n[이 클래스의 관찰 기록]\n${JSON.stringify(formatObservationsForChat(observations))}\n(교사가 직접 작성한 기록과 학생이 제출해 승인/대기 중인 기록이 함께 포함되어 있습니다. 위 데이터에 근거해서만 답변하세요.)\n`
    : '\n[참고] 아직 이 클래스의 관찰 기록 데이터가 없습니다. 클래스를 선택하도록 안내하거나 일반적인 조언만 제공하세요.\n'}`,
  },

  // 슬라이드 제작가: 대화로 슬라이드 내용을 구체화하고, 합의되면 [[SLIDE_DECK_DRAFT]] 마커가 붙은
  // 초안을 응답에 포함해 반환한다.
  slide_deck_maker: {
    model: 'pro',
    feature: 'slide_deck_copilot',
    trimHistory: true,
    buildSystemInstruction: ({ className, subject, weeklyPlan, unit, libraryIndex, referenceMaterials }) => `${SYSTEM_INSTRUCTIONS.BASE}${SYSTEM_INSTRUCTIONS.SLIDE_DECK_COPILOT}${SYSTEM_INSTRUCTIONS.PRIVACY}
${className ? `\n[현재 대화 중인 클래스] ${className}${subject ? ` · ${subject}` : ''}\n` : ''}
${weeklyPlan && weeklyPlan.length > 0 ? `\n[이 클래스의 ${copilotUnit(unit) === '차시' ? '차시별' : '주간'} 수업 계획]\n${weeklyPlan.map(p => `- ${p.week}${copilotUnit(unit)}: ${p.topic}`).join('\n')}\n(참고만 하세요. 이번 슬라이드와 자연스럽게 이어지면 짧게 언급하고, 관련 없으면 무시하세요.)\n` : ''}
${libraryIndex && libraryIndex.length > 0 ? `\n[선생님의 공통 자료함 목록 — 특정 클래스에 속하지 않은 전체 자료의 제목과 요약]\n${libraryIndex.map(m => `- ${m.title}: ${m.snippet}`).join('\n')}\n("공통자료에 뭐 있어?" 같은 질문에는 이 목록으로 실제 제목을 들어 답하세요. 목록에 없는 자료를 지어내지 마세요. 아래 [선생님이 불러온 과거 자료]에 본문이 없는 자료는 요약만 아는 상태이니, 자세한 내용이 필요하면 그렇다고 말하세요.)\n` : ''}
${referenceMaterials && referenceMaterials.length > 0 ? `\n[선생님이 불러온 과거 자료]\n${referenceMaterials.map(r => `### ${r.title}\n${r.content.slice(0, 3000)}`).join('\n\n')}\n(선생님이 직접 이 자료들이 참고할 만하다고 판단해 불러왔거나, 이번 메시지와 의미가 비슷해 자동으로 불러온 자료입니다. 내용이나 흐름을 이번 슬라이드에 자연스럽게 이어가거나 재활용하세요. 그대로 베끼지 말고 이번 맥락에 맞게 각색하세요.)\n` : ''}`,
  },

  // 수업 가이드 제작가: 대화로 학습지/유인물 내용을 처음부터 구체화하고, 합의되면 [[MATERIAL_DRAFT]]
  // 마커가 붙은 초안을 응답에 포함해 반환한다.
  material_maker: {
    model: 'pro',
    feature: 'material_copilot',
    trimHistory: true,
    buildSystemInstruction: ({ className, subject, weeklyPlan, unit, libraryIndex, referenceMaterials }) => `${SYSTEM_INSTRUCTIONS.BASE}${SYSTEM_INSTRUCTIONS.MATERIAL_COPILOT}${SYSTEM_INSTRUCTIONS.PRIVACY}
${RICH_FORMATTING_GUIDE}
${className ? `\n[현재 대화 중인 클래스] ${className}${subject ? ` · ${subject}` : ''}\n` : ''}
${weeklyPlan && weeklyPlan.length > 0 ? `\n[이 클래스의 ${copilotUnit(unit) === '차시' ? '차시별' : '주간'} 수업 계획]\n${weeklyPlan.map(p => `- ${p.week}${copilotUnit(unit)}: ${p.topic}`).join('\n')}\n(참고만 하세요. 이번 자료와 자연스럽게 이어지면 짧게 언급하고, 관련 없으면 무시하세요.)\n` : ''}
${libraryIndex && libraryIndex.length > 0 ? `\n[선생님의 공통 자료함 목록 — 특정 클래스에 속하지 않은 전체 자료의 제목과 요약]\n${libraryIndex.map(m => `- ${m.title}: ${m.snippet}`).join('\n')}\n("공통자료에 뭐 있어?" 같은 질문에는 이 목록으로 실제 제목을 들어 답하세요. 목록에 없는 자료를 지어내지 마세요. 아래 [선생님이 불러온 과거 자료]에 본문이 없는 자료는 요약만 아는 상태이니, 자세한 내용이 필요하면 그렇다고 말하세요.)\n` : ''}
${referenceMaterials && referenceMaterials.length > 0 ? `\n[선생님이 불러온 과거 자료]\n${referenceMaterials.map(r => `### ${r.title}\n${r.content.slice(0, 3000)}`).join('\n\n')}\n(선생님이 직접 이 자료들이 참고할 만하다고 판단해 불러왔거나, 이번 메시지와 의미가 비슷해 자동으로 불러온 자료입니다. 톤·형식·구성 아이디어를 이번 자료에 자연스럽게 이어가거나 재활용하세요. 그대로 베끼지 말고 이번 맥락에 맞게 각색하세요.)\n` : ''}`,
  },

  // 퀴즈 제작가: 대화로 퀴즈 사양(참고 내용/문항 수/난이도)을 확정하고, 합의되면 [[QUIZ_DRAFT]] 마커가
  // 붙은 확정 요약을 응답에 포함해 반환한다. 실제 문항 생성은 별도(quizGeneratorAI)에서 처리한다.
  quiz_maker: {
    model: 'pro',
    feature: 'quiz_copilot',
    trimHistory: true,
    buildSystemInstruction: ({ className, subject, libraryIndex, referenceMaterials }) => `${SYSTEM_INSTRUCTIONS.BASE}${SYSTEM_INSTRUCTIONS.QUIZ_COPILOT}${SYSTEM_INSTRUCTIONS.PRIVACY}
${className ? `\n[현재 대화 중인 클래스] ${className}${subject ? ` · ${subject}` : ''}\n` : ''}
${libraryIndex && libraryIndex.length > 0 ? `\n[선생님의 공통 자료함 목록 — 특정 클래스에 속하지 않은 전체 자료의 제목과 요약]\n${libraryIndex.map(m => `- ${m.title}: ${m.snippet}`).join('\n')}\n("공통자료에 뭐 있어?" 같은 질문에는 이 목록으로 실제 제목을 들어 답하세요. 목록에 없는 자료를 지어내지 마세요. 아래 [선생님이 불러온 과거 자료]에 본문이 없는 자료는 요약만 아는 상태이니, 자세한 내용이 필요하면 그렇다고 말하세요.)\n` : ''}
${referenceMaterials && referenceMaterials.length > 0 ? `\n[선생님이 불러온 과거 자료]\n${referenceMaterials.map(r => `### ${r.title}\n${r.content.slice(0, 3000)}`).join('\n\n')}\n(선생님이 직접 이 자료들이 퀴즈 출제 근거로 참고할 만하다고 판단해 불러왔거나, 이번 메시지와 의미가 비슷해 자동으로 불러온 자료입니다. 이 내용을 바탕으로 사양을 확정하세요.)\n` : ''}`,
  },

  survey_maker: {
    model: 'pro',
    feature: 'survey_copilot',
    trimHistory: true,
    buildSystemInstruction: ({ className, subject, libraryIndex, referenceMaterials }) => `${SYSTEM_INSTRUCTIONS.BASE}${SYSTEM_INSTRUCTIONS.SURVEY_COPILOT}${SYSTEM_INSTRUCTIONS.PRIVACY}
${className ? `\n[현재 대화 중인 클래스] ${className}${subject ? ` · ${subject}` : ''}\n` : ''}
${libraryIndex && libraryIndex.length > 0 ? `\n[선생님의 공통 자료함 목록 — 특정 클래스에 속하지 않은 전체 자료의 제목과 요약]\n${libraryIndex.map(m => `- ${m.title}: ${m.snippet}`).join('\n')}\n("공통자료에 뭐 있어?" 같은 질문에는 이 목록으로 실제 제목을 들어 답하세요. 목록에 없는 자료를 지어내지 마세요. 아래 [선생님이 불러온 과거 자료]에 본문이 없는 자료는 요약만 아는 상태이니, 자세한 내용이 필요하면 그렇다고 말하세요.)\n` : ''}
${referenceMaterials && referenceMaterials.length > 0 ? `\n[선생님이 불러온 과거 자료]\n${referenceMaterials.map(r => `### ${r.title}\n${r.content.slice(0, 3000)}`).join('\n\n')}\n(선생님이 직접 이 자료들이 설문 출제 근거로 참고할 만하다고 판단해 불러왔거나, 이번 메시지와 의미가 비슷해 자동으로 불러온 자료입니다. 이 내용을 바탕으로 사양을 확정하세요.)\n` : ''}`,
  },

  idea_brainstorm: {
    model: 'pro',
    feature: 'idea_handoff_copilot',
    trimHistory: true,
    buildSystemInstruction: ({ className, subject, referenceMaterials }) => `${SYSTEM_INSTRUCTIONS.BASE}${SYSTEM_INSTRUCTIONS.IDEA_HANDOFF_COPILOT}${SYSTEM_INSTRUCTIONS.PRIVACY}
${className ? `\n[현재 대화 중인 클래스] ${className}${subject ? ` · ${subject}` : ''}\n` : ''}
${referenceMaterials && referenceMaterials.length > 0 ? `\n[선생님이 불러온 과거 자료]\n${referenceMaterials.map(r => `### ${r.title}\n${r.content.slice(0, 3000)}`).join('\n\n')}\n` : ''}`,
  },

  class_manager: {
    model: 'pro',
    feature: 'class_manager_copilot',
    trimHistory: true,
    buildSystemInstruction: ({ className, existingClassNames, weeklyPlan, unit }) => `${SYSTEM_INSTRUCTIONS.BASE}${SYSTEM_INSTRUCTIONS.CLASS_MANAGER_COPILOT}${SYSTEM_INSTRUCTIONS.PRIVACY}
${className ? `\n[현재 대화 중인 학급] ${className}\n` : '\n[현재 대화 중인 학급] 아직 선택된 학급이 없습니다.\n'}
${existingClassNames && existingClassNames.length > 0 ? `\n[선생님의 기존 학급 목록] ${existingClassNames.join(', ')}\n` : ''}
${weeklyPlan && weeklyPlan.length > 0 ? `\n[현재 학급의 ${copilotUnit(unit) === '차시' ? '차시별' : '주간'} 수업 계획 — 가장 최근에 만들어진 ${copilotUnit(unit)}는 이 목록의 마지막 항목입니다]\n${weeklyPlan.map(p => `- ${p.week}${copilotUnit(unit)}: ${p.topic}`).join('\n')}\n` : ''}`,
  },

  // 사업 도우미: 학교 프로젝트 화면의 플로팅 패널(FloatingCopilot.tsx) 전용. 학교/반 생성, 계획 복사, 학교 복사, 학생 명단 등록을
  // 마커+JSON으로 확정하고, 실제 저장은 확인 카드의 [실행] 버튼이 schoolProjectActions.ts로 한다. 학생 이름은 AI에게 보내지 않고 인원수만 보낸다.
  school_project_assistant: {
    model: 'flash',
    feature: 'school_project_copilot',
    trimHistory: true,
    buildSystemInstruction: ({ projectContextText, todayDate }) => `${SYSTEM_INSTRUCTIONS.BASE}${SYSTEM_INSTRUCTIONS.SCHOOL_PROJECT_COPILOT}${SYSTEM_INSTRUCTIONS.PRIVACY}
[오늘 날짜] ${todayDate ?? '알 수 없음'}

[현재 사업 상태]
${projectContextText ?? '사업 정보를 불러오지 못했습니다. 액션을 확정하지 말고 화면을 새로고침해 달라고 안내하세요.'}`,
  },

  // 사용법 가이드: 앱의 기능/요금제/AI 사용량 등 사용법 전반에 대한 질문에 호출부(AiCopilot.tsx)가
  // 전달한 구조화 데이터(수업 도구 안내, 요금제 비교표, 계정 사용량 요약)에 근거해서만 답한다.
  // 확정 마커/초안 생성이 없는 순수 Q&A 페르소나라 다른 모드와 달리 히스토리를 트림하지 않는다.
  app_guide: {
    model: 'flash',
    feature: 'app_guide_copilot',
    trimHistory: false,
    buildSystemInstruction: ({ toolsGuideText, plansGuideText, accountContext }) => `${SYSTEM_INSTRUCTIONS.BASE}${SYSTEM_INSTRUCTIONS.APP_GUIDE_COPILOT}${SYSTEM_INSTRUCTIONS.PRIVACY}
[수업 도구 가이드 데이터]
${toolsGuideText}

[요금제 비교 데이터]
${plansGuideText}

[계정/사용량 정보]
${accountContext}`,
  },
};

export async function chatWithCopilot(
  mode: CopilotModeId,
  history: { role: string; text: string }[],
  message: string,
  context: CopilotChatContext = {},
) {
  const entry = COPILOT_ENGINE[mode];
  const systemInstruction = entry.buildSystemInstruction(context);
  const historyToSend = entry.trimHistory ? trimCopilotHistory(history) : history;

  return callProxy({
    mode: 'chat',
    model: entry.model,
    feature: entry.feature,
    systemInstruction,
    history: historyToSend.map(h => ({
      role: h.role === 'user' ? 'user' : 'model',
      parts: [{ text: h.text }],
    })),
    message,
    ...(context.classId && { class_id: context.classId }),
  });
}

// 실제 수업 계획안(수업 자료 에디터에 그대로 들어가는 문서)이 밋밋한 소제목+불릿 나열에
// 그치지 않고, 교재처럼 쓸 수 있도록 표/인용문/코드블록/토글을 상황에 맞게 활용하도록
// 유도하는 공통 지시문. 에디터(RichEditor)가 이 문법을 그대로 렌더링하므로 프롬프트에서만
// 유도하면 되고, 슬라이드/프레젠테이션처럼 공간이 빠듯한 포맷에는 붙이지 않는다.
const RICH_FORMATTING_GUIDE = `[형식 활용 규칙 — 실제 교재처럼 보이도록]
- 소제목은 반드시 "## 제목"처럼 #과 제목 사이에 공백을 하나 넣어서 쓰세요. "##제목"처럼 공백 없이 붙여 쓰면 제목으로 렌더링되지 않고 화면에 "##" 글자가 그대로 노출됩니다. 절대 공백을 빠뜨리지 마세요.
- 소제목과 불릿만 나열하지 말고, 아래 요소를 실제로 도움이 되는 곳에만 자연스럽게 섞어 쓰세요. 모든 섹션에 억지로 넣지 마세요.
- 표: 활동별 시간·준비물·역할, 차시별 진행 순서, 비교 항목처럼 여러 항목을 나란히 비교/정리하기 좋은 내용은 마크다운 표로 작성하세요. 표는 3~4행 이내로 간결하게 작성하고, 각 셀은 짧은 한두 단어~한 문장으로만 채우세요. **절대 열 너비를 맞추려고 셀 안에 공백을 추가하지 마세요.** 헤더 행, 구분선 행, 데이터 행 모두 셀 내용 바로 뒤에 공백 없이 바로 \`|\`를 쓰고, 다음 줄로 바로 넘어가세요. **표는 반드시 독립된 블록으로, 줄 맨 앞부터(들여쓰기 없이) 시작하세요. 불릿(*, -)이나 번호 목록 항목의 텍스트 뒤에 이어 붙이거나 목록 안에 중첩하지 말고, 표 앞뒤에 빈 줄을 두어 문단과 분리하세요.** 아래 예시의 형식을 정확히 그대로 따르세요(각 줄 길이가 달라도 됩니다):

| 항목 | 내용 |
| --- | --- |
| 예시 항목1 | 짧은 설명 |
| 예시 항목2 | 짧은 설명 |
- 인용문: 교사가 학생에게 그대로 던질 발문, 핵심 메시지나 명언, 꼭 강조하고 싶은 한 문장은 \`> \`로 시작하는 인용문으로 표시하세요.
- 코드 블록: 학생에게 나눠줄 대화 스크립트, 활동지 양식, 프로그래밍 코드 등 줄바꿈·서식을 그대로 보존해야 하는 내용은 \`\`\`로 감싼 코드 블록으로 작성하세요.
- 토글: 본문 흐름을 방해하지 않되 참고하면 좋은 심화 설명, 배경 지식, 추가 예시는 토글로 접어 넣으세요. **반드시 독립된 문단으로, 줄 맨 앞부터(들여쓰기·불릿·번호 없이) 시작하세요. 목록(*, -, 1. 등) 항목 안에 중첩해서 넣지 마세요.** \`<details>\`, \`<summary>\`, 내용, \`</details>\`는 각각 줄 맨 앞에서 시작하고, \`<summary>\` 다음 줄과 \`</details>\` 앞 줄은 반드시 빈 줄로 띄우세요. 아래 예시를 정확히 그대로 따르세요:

<details>
<summary>토글 제목</summary>

접혀 있다가 펼치면 보이는 내용

</details>
- 이미지 제안: 사진·그림·도식이 있으면 이해에 크게 도움이 될 부분(실험 장면, 구조도, 결과물 예시, 현장 사진 등)에는 어떤 이미지가 있으면 좋을지 짧고 구체적으로 제안하는 콜아웃을 넣으세요. 모든 섹션에 넣지 말고 정말 필요한 곳 1~3곳에만 자연스럽게 넣으세요. **반드시 독립된 블록으로, 줄 맨 앞부터(들여쓰기·목록 중첩 없이) 시작하고, 앞뒤에 빈 줄을 두세요.** 아래 예시를 정확히 그대로 따르세요:

<div data-callout="info">

이미지 제안: (어떤 이미지가 있으면 좋을지 한 문장으로 구체적으로 — 예: 시금치 잎 단면 구조를 보여주는 확대 사진이나 도식)

</div>`;

// 학생이 혼자 읽고 따라 하는 실습 가이드 형식 (출처: ~/.claude/skills/student-guide/SKILL.md — 원본 수정 시 함께 맞출 것)
// 앱은 실제 UI 버튼 이름을 알 수 없으므로, 스킬의 "UI 문구 인용" 원칙은 "지어내지 않고 입력 자리 표시"로 바꿔 적용한다.
const STUDENT_GUIDE_FORMAT = `[학생용 자기주도 실습 가이드 형식]
학생이 혼자 읽고 단계별로 직접 따라 하며 실습·체크하는 문서로 작성합니다. 강사용 진행 스크립트나 타임테이블이 아닙니다.
문장은 학생에게 말하듯 2인칭으로 씁니다 ("~하세요", "~해보세요").

문서 구조 (이 순서를 지킵니다):
1. "# 제목" + 이 문서를 따라 하면 무엇을 완성하는지 한 문단 요약
2. "## 시작하기 전에 준비하세요": 필요한 도구/계정/자료를 체크박스(- [ ]) 목록으로
3. "## 오늘의 진행 순서 (한눈에 보기)": STEP 번호 | 할 일 | 예상 시간 표
4. "## STEP n. 할 일 (예상 시간)" 을 자연스러운 단계로 나눠 반복. 각 STEP에는 다음을 포함합니다.
   - 왜 이 단계를 하는지 1~2문장 쉬운 설명 (필요할 때)
   - "**따라 하기**": 번호 매긴 조작 순서. 단, 화면을 직접 조작하는 단계가 3개 이상이면 번호 목록 대신 아래 "단계 넘겨 보기 블록"으로 씁니다.
     · 형식: 빈 줄로 둘러싼 <div data-callout="steps"> ... </div> 한 개 (STEP마다 최대 1개, 줄 맨 앞에서 시작)
     · 단계마다 "### 제목", 그림 자리 한 줄 "🖼 캡처 자리: 이 단계에서 보이는 화면 설명", 1~2문장 설명 순서로 씁니다.
     · 블록 안에는 ###·🖼 한 줄·짧은 글만 씁니다. 입력칸/체크박스/표/목록/---/콜아웃은 넣지 않습니다.
     · 조작이 2개 이하이거나 말로 하는 모둠 활동은 기존처럼 번호 목록을 씁니다. 블록은 "✅ 체크리스트" 앞의 --- 위쪽에 둡니다.
   - "💡 쉬운 설명": 개념이 나오면 비유나 구체적 예시로 설명, 전문 용어는 풀어서 (정의만 나열 금지)
   - "📝 직접 입력해보기": 해당 단계에 맞으면 학생이 스스로 적어보는 빈칸/표
   - "✅ 체크리스트": 이 단계를 마쳤는지 스스로 확인하는 체크박스 목록
5. 분량이 길면 STEP 사이에 "## ☕ 휴식 (n분)"
6. 마지막 STEP("## STEP n. 결과 확인하고 정리하기" 식으로 번호와 제목을 붙임): 결과물 확인/공유 + "### 오늘 배운 것 정리" 소제목 아래 불릿 요약
7. "## 용어 사전": 오늘 등장한 전문 용어 | 쉬운 뜻 표

원칙:
- 예상 시간은 원문·계획서에 시간 정보가 있을 때만 적습니다. 없으면 지어내거나 추정하지 말고 빈칸으로 두어 강사가 채우게 합니다 (표 칸은 "(   분)", STEP 제목은 "## STEP 1. 할 일 (   분)"처럼 괄호를 한 겹만 씁니다). 진행 순서 표의 시간 칸과 STEP 제목, 휴식 시간도 마찬가지입니다.
- 각 STEP은 학생이 그 자리에서 바로 행동할 수 있게 씁니다 (읽고 나서 뭘 해야 할지 헷갈리지 않게).
- 실제 앱/도구의 버튼·탭·메뉴 이름은 원문이나 계획서에 있는 것만 인용하고, 없으면 지어내지 않습니다.
- 학생에게 보이면 안 되는 내용(강사용 메모, "실제 화면에서 확인할 것", 매뉴얼과 화면이 다를 수 있다는 안내 등)은 학생이 읽는 문장 안에 "[확인 필요]"나 "강사용 메모:"로 섞어 쓰지 않습니다. 반드시 아래처럼 독립된 강사용 쪽지 블록으로 따로 쓰고, STEP 안에서는 해당 STEP의 맨 끝(체크리스트 구분선 바로 앞)에 둡니다. 줄 맨 앞부터(목록·인용문 안에 넣지 말고) 시작하고 앞뒤에 빈 줄을 둡니다. 쪽지 안에는 체크박스·밑줄 같은 입력칸을 쓰지 않습니다. 이 블록은 강사 화면에서만 보이고 학생 화면에서는 사라집니다.

<div data-callout="teacher">

실제 화면에서 확인할 것: (확인이 필요한 항목)

</div>

화면 모양을 살리는 쓰기 규칙 (앱에서 강사가 고른 "보기 모양"이 이 표시를 읽어 첫 화면과 단계 제목을 꾸밉니다. 모양 이름·학년은 글에 쓰지 않습니다):
- 첫 줄 제목은 맨 앞에 내용에 어울리는 이모지 1개를 붙입니다. 예: "# 🤖 알티노에게 말을 걸어 볼까요?"
- 제목 바로 아래에 짧은 라벨 한 줄을 인용문으로 씁니다 (차시·분량·주제 등). 예: "> 2차시 · 오늘의 이야기". 모르면 생략합니다.
- 그 아래 요약은 1~2문장으로 짧게 씁니다.
- 준비물은 첫 부분(첫 "##" 앞)에 "- 💻 노트북"처럼 모든 항목이 이모지로 시작하는 짧은 목록으로도 한 번 보여 줍니다 (아래 체크박스 준비물은 그대로 둡니다). 학습 목표를 쓸 때는 이모지 없는 일반 목록으로 따로 씁니다. 준비물 목록과 학습 목표 목록이 붙어 있으면 한 목록으로 합쳐지므로, 학습 목표는 "-" 대신 "*" 글머리표로 씁니다.
- STEP 제목에 예상 시간을 알 때는 괄호 대신 끝에 "⏱8분" 형태로 씁니다. 예: "## STEP 1. 불빛 켜기 ⏱8분". 시간 정보가 없으면 앞의 규칙대로 "(   분)"을 둡니다.
- 위 표시들은 한 문서에 한 번씩만, 첫 부분에만 씁니다. 본문 안에서는 이모지를 남발하지 않습니다.
- 안내 글은 블록으로 씁니다: "쉬운 설명·비유·배경"은 <div data-callout="info"> 블록, "주의·실수하기 쉬운 곳"은 data-callout="warning", "이렇게 되면 성공·꿀팁"은 data-callout="tip", "절대 놓치면 안 되는 핵심"은 data-callout="important" 블록으로 씁니다. 강사가 던지는 질문·핵심 한 문장은 "> " 인용문으로 씁니다. 💡 같은 이모지 한 줄 문단으로 쓰지 않습니다(블록이 아이콘을 자동으로 붙이므로 글 앞에 이모지를 또 쓰지 않습니다). 블록은 줄 맨 앞부터, 앞뒤에 빈 줄을 두고, 안에는 글만 씁니다(체크박스·입력 칸·표 금지). 한 STEP에 2개 이하, 한 블록은 2~3문장까지만 씁니다. 입력 영역 제목(예: 확인 결과)은 블록 없이 굵은 글씨 한 줄로 씁니다.
- 덩어리를 나눠 씁니다: 안내 상자(인용문·강사용 쪽지), 체크박스 목록, 표, 코드 상자, 문단은 각각 한 덩어리로 두고 사이에 빈 줄을 한 줄씩 둡니다. 한 문단은 2~3문장까지만 쓰고, 서로 다른 내용(안내+준비물+표)을 한 덩어리에 섞지 않습니다. 표 바로 위 소제목 한 줄은 굵은 글씨 한 줄로만 씁니다.
- STEP 안에서 한 덩어리를 여는 제목(예: "짝에게 건네기", "받은 사람: 설치하기")은 "### 제목"으로 씁니다. 앱이 이 소제목에 배경 띠를 입혀 제목과 내용을 갈라 줍니다. 표 바로 위 캡션은 굵은 글씨 한 줄로 두고 ###로 쓰지 않습니다.
- 번호 목록(1. 2. 3.) 규칙: ① 번호 항목 안에는 글만 씁니다. 표·그림·코드 상자·콜아웃은 들여써도 번호 항목 안에 절대 넣지 않습니다(저장될 때 목록이 깨져 뒤의 STEP이 모두 앞 카드 안으로 말려듭니다). ② 표·코드 상자는 번호 목록 바로 아래(목록 밖)에 둡니다. 첫 블록은 목록 바로 다음에 두고 그 항목 끝에 "(👇 목록 바로 아래 표)"처럼 가리킵니다. 블록이 여러 개면 둘째부터는 위에 굵은 캡션("**3번 항목의 표**")을 달고 항목에서는 "(👇 목록 아래 「3번 항목의 표」)"로 가리킵니다. 번호 항목 사이에 빈 줄을 넣지 않습니다. ③ 번호 목록 바로 다음 줄에 일반 문단(굵은 소제목 줄, 설명 문장)을 붙이지 않습니다. 구분선(---), 콜아웃 블록, ## 제목, 표, 코드 상자 중 하나를 먼저 둡니다. 목록 뒤에 붙일 보충(선택 활동 등)은 마지막 번호 항목에 글로만 씁니다.
- 입력 칸을 빠뜨리지 않습니다: "써 보세요·적어 보세요·기록하세요·답해 보세요"처럼 학생이 직접 쓰게 하는 문장에는 반드시 입력 칸을 함께 둡니다. 한 줄 답은 목록 항목 끝에 ___ (예: - 코딩이란? → ___), 길게 쓰는 소감은 굵은 질문 줄, 빈 줄, 그 아래 "\\______"(역슬래시 1개+밑줄 6개)만 있는 줄(예: **오늘 느낀 점은?** 다음 빈 줄 다음 \\______). "> ___", 맨몸 "___", "\\___"는 가로줄·인용문으로 바뀌어 입력 칸이 안 생기니 쓰지 않습니다, 여러 개는 빈 칸이 있는 표, 확인은 - [ ] 체크박스입니다. 단, 표 안에서 "체크·고르기·해당하면 표시"를 시키는 칸(예: 두 결과를 비교해 어느 쪽에 해당하는지 표시)은 빈 칸이 아니라 칸마다 [ ] 를 넣습니다(예: | 타깃이 반영되었다 | [ ] | [ ] |). 표 칸에서는 "- [ ]"가 아니라 "[ ]"만 씁니다. 내용을 직접 써야 하는 칸만 빈 칸으로 둡니다. 화살표(→)나 콜론(:)만 남기고 끝내지 않습니다. 코드 상자 안의 ___ 는 입력 칸이 되지 않으니 쓰지 않습니다. 다 쓴 뒤 "써 보세요/적어 보세요" 문장마다 입력 칸이 있는지 확인합니다.
- 입력 칸에는 예시를 붙입니다: 학생이 직접 쓰는 입력 칸(빈 칸·"\\______")마다 입력 칸 바로 위에 인용문 "> 💡 예) 실제 학생 말투의 한 줄"을 둡니다(질문 줄은 **굵게**, 예시는 인용문으로 써서 둘이 모양으로 구분되게 하고, 질문·예시·입력 칸은 빈 줄로 띄웁니다). 예시는 입력 칸을 좁히거나 채우면 안 되므로 표에 '예시' 열을 만들지 않고, 입력 칸 안에 미리 써 넣지도 않습니다. 여러 칸 표는 표 바로 위에 "예) 칸1: …, 칸2: …"를 한 줄로 씁니다. 체크·고르기 칸은 예시가 필요 없습니다. 한 문서의 예시는 같은 주제 하나로 이어 쓰고, 다 쓴 뒤 예시 없는 입력 칸이 없는지 확인합니다.
- 학생이 더 쓸 수 있는 줄이 필요한 표(기타 화면·추가 기능 등)는 그 줄의 이름 칸 끝에 " [+]"를 붙입니다(예: | 기타 화면 [+] | |). 학생 화면에서 "＋ 더 쓰기" 버튼이 생겨 같은 모양의 입력 줄이 늘어납니다. 빈 입력 칸이 한 개 이상 있는 줄에만 쓰고, 표마다 최대 1~2줄에만 씁니다.
- 학생이 그대로 복사해서 AI에 붙여 넣을 문장(프롬프트·지시문·덧붙일 말)은 한 줄 인라인 코드가 아니라 반드시 코드 블록(백틱 3개 \`\`\`로 앞뒤를 감쌈)으로 씁니다. 코드 블록은 앞뒤에 빈 줄을 두고, 번호 목록 항목 안에는 넣지 않고 목록 바로 아래에 둡니다. 복사하지 않는 짧은 용어만 인라인 코드를 씁니다.

분량 기준 (학생이 겁먹지 않고, 그렇다고 이해에 모자라지도 않게 — 강사가 고른 보기 모양에 따라 "간단" 또는 "자세히" 중 하나를 따릅니다. 아래 [이번 자료의 분량 단계]에 적힌 쪽을 쓰고, 없으면 "간단"을 씁니다):
- 간단 (A 게임 미션형, B 그림책형, 기본): 수업 1분당 약 50~70자. 10분짜리 STEP 본문 300~450자. 따라 하기 5줄 안팎. 쉬운 설명은 비유 한 줄. 쓰는 칸은 STEP당 입력 덩어리 1개, 칸 4개 이하. 체크리스트 2개 이하. 용어 사전은 새로 나온 말 4개 이하(없으면 생략). 시작 화면은 준비물 4개 이하, 학습 목표 2개.
- 자세히 (C 노트형, D 챌린지형): 수업 1분당 약 80~110자. 10분짜리 STEP 본문 500~800자. 따라 하기 8줄 안팎. 쉬운 설명은 비유 + 이유 한두 문장. 쓰는 칸은 STEP당 입력 덩어리 2개 이하, 칸 8개 이하. 체크리스트 3개 이하. 용어 사전 6~8개. 시작 화면은 준비물 6개 이하, 학습 목표 3개.
- 공통: STEP 구조는 같고 말하는 양만 다릅니다. 시간 정보가 없으면 분량은 STEP 수와 위 STEP당 한도로만 맞춥니다.
- 체크리스트는 따라 하기를 그대로 반복하지 않습니다. "결과가 눈에 보이는지, 다음으로 넘어가도 되는지"만 묻습니다. (나쁜 예: "블록 3개를 적어 봤다" / 좋은 예: "불빛이 켜졌다")
- 쓰는 칸은 STEP당 한 덩어리로 모읍니다. "써 보세요" 문장이 여러 개면 표 한 장(또는 한 칸 목록)에 모읍니다. 입력 칸 빠뜨리지 않기 규칙과 함께 지킵니다: 빠뜨리지 않되, 쓰라는 요구 자체는 필요한 만큼만 만듭니다.
- 입력은 가벼운 것(체크·한 단어·고르기)부터, 문장 쓰기는 STEP당 1개까지만 둡니다. 5분 미만 STEP은 한도의 절반으로 봅니다. 활동이 종이·포스트잇 같은 손 활동이면 화면 입력 칸은 최소로 둡니다.
- 용어 사전에는 본문에서 이미 풀어 쓴 말을 되풀이하지 않습니다.
- 다 쓴 뒤 점검합니다: ① 분량이 단계 기준 안인가 ② 입력 칸이 한도 안인가 ③ 체크리스트가 따라 하기의 복사가 아닌가. 넘으면 줄이고 나서 답합니다.`;

// 강사가 고른 보기 모양(viewer_style)에 맞춰 분량 단계를 정한다 — 간단: A·B·기본 / 자세히: C·D
export function studentGuideDensityNote(viewerStyle?: string | null): string {
  const detailed = viewerStyle === 'note' || viewerStyle === 'challenge' || viewerStyle === 'manual';
  const adult = viewerStyle === 'manual' || viewerStyle === 'workshop';
  const label =
    viewerStyle === 'mission' ? 'A. 게임 미션형' :
    viewerStyle === 'storybook' ? 'B. 그림책형' :
    viewerStyle === 'note' ? 'C. 노트형' :
    viewerStyle === 'challenge' ? 'D. 챌린지형' :
    viewerStyle === 'manual' ? 'E. 업무 매뉴얼형(성인 대상)' :
    viewerStyle === 'workshop' ? 'F. 워크숍 카드형(성인 대상)' : '기본(보기 모양 미정)';
  return `\n\n[이번 자료의 분량 단계]\n보기 모양: ${label} → "${detailed ? '자세히' : '간단'}" 기준을 따릅니다. (모양 이름은 글에 쓰지 않습니다)${adult ? '\n읽는 사람은 교사·성인입니다. 비유·감탄·게임식 표현 없이 간결한 안내체로 쓰고, 결론을 먼저 말합니다. 입력 칸은 STEP당 1~2개로 줄이고 마지막에 "내일 바로 쓸 것 1가지"를 받습니다.' : ''}`;
}

// ── 수업 자료 AI 재구성 (학습 가이드 / 발표 자료) ─────────────────────────────

// 선생님이 UI에서 그대로 읽을 수 있도록 작성된 기본 프롬프트 (투명 공개용)
export const MATERIAL_REORG_PROMPTS: Record<'guide' | 'presentation', string> = {
  guide: `학생이 이 내용을 스스로 단계별로 따라가며 학습할 수 있는 '학습 가이드' 형식으로 재구성합니다.
- 아래 [학생용 자기주도 실습 가이드 형식]의 구조를 따릅니다.
- 원문에 없는 정보를 임의로 추가하거나 빼지 않습니다. 형식상 필요한 항목(준비물, 용어 사전 등)도 원문에 근거가 있는 내용만 채우고, 근거가 없으면 그 항목은 생략합니다.
- 쉬운 설명·비유는 원문 내용을 풀어 설명하는 범위에서만 씁니다.
- {{IMG:n}} 형태의 자리표시자는 텍스트를 바꾸지 말고 문맥에 맞는 위치로만 재배치합니다.

${STUDENT_GUIDE_FORMAT}

${RICH_FORMATTING_GUIDE}`,

  presentation: `이 내용을 발표 화면(16:9 프레젠테이션)에서 스크롤 없이 한 화면에 다 보이도록 슬라이드 자료로 재구성합니다.
- 슬라이드는 빈 줄 다음 "---" 한 줄로 구분합니다.
- 각 슬라이드의 맨 첫 줄에는 반드시 아래 형식의 메타 주석을 작성합니다 (화면에는 보이지 않고, 배경색·아이콘 지정에만 쓰입니다):
  <!-- meta: bg=키워드 icon=이모지1개 -->
  · bg는 슬라이드 주제 분위기에 맞춰 다음 중 하나만: purple, blue, teal, green, amber, rose, dark
  · icon은 슬라이드 내용을 함축하는 이모지 1개만 (예: 🎯 💡 ✅ 👥 📌 ⚙️ 🚀). 장식용이므로 화려한 조합이나 여러 개를 쓰지 않습니다.
- 첫 슬라이드는 제목 슬라이드로, 수업 주제를 한 줄로 담습니다.
- 한 슬라이드에는 소제목 1개와 핵심 불릿 최대 4개(불릿당 12단어 이내, 1줄)만 담아 16:9 화면에 여유 있게 다 들어가도록 합니다. 절대 스크롤이 필요할 만큼 길게 쓰지 않습니다.
- 내용이 많으면 슬라이드를 여러 장으로 나누고, 한 슬라이드에 모든 내용을 몰아넣지 않습니다.
- 텍스트가 많은 슬라이드에는 이미지를 넣지 않고, 이미지는 관련 내용이 있는 별도 슬라이드에 배치합니다.
- 원문에 없는 정보를 임의로 추가하거나 빼지 않습니다.
- {{IMG:n}} 형태의 자리표시자는 텍스트를 바꾸지 말고 적절한 슬라이드 위치로만 재배치합니다.`,
};

// 이미지 마크다운을 자리표시자로 치환 — AI가 URL을 직접 다루지 않도록 함
export function extractImagePlaceholders(content: string): { replaced: string; map: string[] } {
  const map: string[] = [];
  const replaced = content.replace(/!\[[^\]]*\]\([^)]+\)/g, (match) => {
    map.push(match);
    return `{{IMG:${map.length - 1}}}`;
  });
  return { replaced, map };
}

// 마크다운 이미지에서 URL만 뽑아낸 목록 (순서대로) — 슬라이드 초안 생성 시 인덱스로 참조
// 자료 에디터는 ![alt](url "width:123") 형식으로 너비를 저장하므로, 괄호 안 전체가 아니라
// URL 부분만 분리해야 한다 (title 부분을 그대로 넣으면 이미지가 깨진다).
export function extractImageUrls(content: string): string[] {
  const urls: string[] = [];
  const re = /!\[[^\]]*\]\((\S+?)(?:\s+["'][^"']*["'])?\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) urls.push(m[1]);
  return urls;
}

// 마크다운 헤더(#~###)로 원문의 섹션 구조를 뽑아냄 — AI가 섹션을 스스로 추측하지 않고
// 저자가 이미 나눠둔 소제목 구조를 그대로 따라 슬라이드를 배정하게 하기 위함
export function extractSectionOutline(content: string): string[] {
  const headings: string[] = [];
  const re = /^(#{1,3})\s+(.+)$/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    headings.push(`${'  '.repeat(m[1].length - 1)}- ${m[2].trim()}`);
  }
  return headings;
}

// 펜스 코드블록을 자리표시자로 치환 — AI가 코드를 지어내지 않고 원문에 실제 있는 코드만 참조하게 함
export function extractCodePlaceholders(content: string): { replaced: string; blocks: { lang: string; code: string }[] } {
  const blocks: { lang: string; code: string }[] = [];
  const replaced = content.replace(/```([^\n`]*)\n([\s\S]*?)```/g, (_match, lang, code) => {
    blocks.push({ lang: String(lang).trim(), code: String(code).replace(/\n$/, '') });
    return `{{CODE:${blocks.length - 1}}}`;
  });
  return { replaced, blocks };
}

// 자리표시자를 원본 이미지 마크다운으로 복원 — 응답에서 누락된 이미지는 하단에 폴백으로 추가
function restoreImagePlaceholders(result: string, map: string[]): string {
  const used = new Set<number>();
  let restored = result.replace(/\{\{IMG:(\d+)\}\}/g, (_, i) => {
    const idx = Number(i);
    used.add(idx);
    return map[idx] ?? '';
  });
  const missing = map.filter((_, i) => !used.has(i));
  if (missing.length > 0) {
    restored += '\n\n---\n\n' + missing.join('\n\n');
  }
  return restored;
}

// [[FEEDBACK]]...[[/FEEDBACK]] 블록 — 선생님 추가 요청사항이 기본 규칙과 충돌해
// 완전히 반영되지 못했을 때만 AI가 응답 맨 앞에 붙이는 반영 여부 안내
const FEEDBACK_BLOCK_RE = /^\s*\[\[FEEDBACK\]\]\s*\n?([\s\S]*?)\n?\s*\[\[\/FEEDBACK\]\]\s*\n?/;

// 선생님이 입력한 "추가 요청사항"이 정적 마크다운 결과물로 실제 구현 가능한지 생성 전에 미리 검증
export async function validateReorganizeInstruction(
  instruction: string,
  mode: 'guide' | 'presentation'
): Promise<{ feasible: boolean; message: string; guide?: string }> {
  const modeLabel = mode === 'guide' ? '학습 가이드' : '발표 슬라이드';
  const validationPrompt = `당신은 AI 수업 자료 정리 시스템의 요청사항 검증 전문가입니다.
교사가 "${modeLabel} AI 정리" 기능에 입력한 추가 요청사항이 실제로 구현 가능한지 판별하세요.

[시스템이 만들어내는 결과물]
- 순수 텍스트 마크다운 문서입니다 (제목, 문단, 불릿/번호 목록, 표, 인용구, 토글 블록, 콜아웃 강조 박스, 원문에 이미 있던 이미지로만 구성)
- ${mode === 'presentation' ? '16:9 슬라이드로 나뉘며 슬라이드마다 배경 테마 1개·이모지 아이콘 1개만 지정 가능합니다' : '학생이 순서대로 따라가는 STEP 단계 구조로 나뉩니다'}
- 화면에 그려진 뒤에는 움직이지 않는 정적 문서입니다

[시스템이 절대 할 수 없는 것]
- 애니메이션, 전환 효과, 움직이거나 반짝이는 요소
- 이미지 생성·편집·교체 (원문에 없던 새 이미지를 만들거나 기존 이미지를 다른 것으로 바꿀 수 없음 — 배치 위치 조정만 가능)
- 클릭/호버 상호작용, 버튼, 게임·퀴즈 자동 채점 등 앱 기능
- 동영상 삽입/재생, 오디오, 외부 스크립트 실행
- 실시간 데이터 연동
- 원문에 없는 사실 정보의 임의 추가

[동작 가능한 요청 예시]
- 말투·어조, 강조점, 분량 조절 (예: 중학생 눈높이로, 간결하게)
- 특정 섹션 강조, 순서 변경, 원문 내용 범위 안에서 예시 보강
- 표/불릿/토글/콜아웃 등 형식 활용, 소제목 구성 방식 조정
- 톤앤매너 지정 (친근하게, 격식있게 등)

[교사가 입력한 추가 요청사항]
"${instruction}"

반드시 아래 JSON 형식으로만 응답하세요:
{"feasible":true,"message":"성공 메시지"}
또는
{"feasible":false,"message":"안 되는 이유","guide":"대신 이렇게 요청해보세요"}`;

  try {
    const result = await promptValidatorAI.generateContent(validationPrompt);
    const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(raw);
    return {
      feasible: Boolean(parsed.feasible),
      message: String(parsed.message || ''),
      guide: parsed.guide ? String(parsed.guide) : undefined,
    };
  } catch {
    return { feasible: true, message: '검증 중 오류가 발생했습니다. 요청사항을 반영해 진행합니다.' };
  }
}

export async function reorganizeMaterialContent(
  rawContent: string,
  mode: 'guide' | 'presentation',
  userInstruction?: string,
  classId?: string,
  viewerStyle?: string | null
): Promise<{ content: string; feedback: string | null }> {
  const { replaced, map } = extractImagePlaceholders(rawContent);

  const trimmedInstruction = userInstruction?.trim();
  const instructionBlock = trimmedInstruction
    ? `\n\n[선생님 추가 요청사항 — 위 기본 규칙과 충돌하지 않는 선에서 반영]\n${trimmedInstruction}`
    : '';
  const feedbackInstruction = trimmedInstruction
    ? `\n\n[요청사항 반영 여부 안내]\n위 선생님 추가 요청사항이 기본 형식 규칙(단계 구조, 슬라이드 분할/메타 규칙 등)과 충돌해 완전히 반영하지 못했다면, 응답 맨 앞줄에 아래 형식으로 짧게 안내를 붙이세요.\n[[FEEDBACK]]\n(반영되지 않은 부분을 1문장으로) (대신 이렇게 요청해보세요: 로 시작하는 대안 1문장)\n[[/FEEDBACK]]\n요청사항을 완전히 반영했다면 이 블록을 절대 넣지 마세요. 블록 다음 줄부터는 곧바로 실제 정리된 본문만 이어서 작성하세요.`
    : '';

  const densityNote = mode === 'guide' ? studentGuideDensityNote(viewerStyle) : '';
  const prompt = `${MATERIAL_REORG_PROMPTS[mode]}${densityNote}${instructionBlock}${feedbackInstruction}\n\n[원문]\n${replaced}`;

  const result = await materialReorganizeAI.generateContent(
    prompt,
    classId ? { class_id: classId } : undefined
  );
  const raw = result.response.text().trim();
  const feedbackMatch = raw.match(FEEDBACK_BLOCK_RE);
  const feedback = feedbackMatch ? feedbackMatch[1].trim() : null;
  const bodyRaw = feedbackMatch ? raw.slice(feedbackMatch[0].length) : raw;

  return { content: restoreImagePlaceholders(bodyRaw.trim(), map), feedback };
}

// 수업 자료 에디터 "오탈자 검수" — 전체를 다시 쓰는 reorganizeMaterialContent와 달리,
// 맞춤법·띄어쓰기·오타처럼 명백히 틀린 부분만 콕 집어 원문/수정안/이유 목록으로 돌려준다.
// 선생님이 목록에서 하나씩(또는 한꺼번에) 적용 여부를 고를 수 있도록 전체 문서를 고치지 않고 "제안"만 한다.
export type ProofreadIssue = { original: string; corrected: string; reason: string };

export async function proofreadMaterialContent(
  rawContent: string,
  classId?: string
): Promise<ProofreadIssue[]> {
  const { replaced, map } = extractImagePlaceholders(rawContent);
  const { replaced: replaced2, blocks } = extractCodePlaceholders(replaced);
  void map; void blocks; // 이미지·코드 자리는 검수 대상에서 제외되도록 치환만 하고 복원은 하지 않음(전체 재작성이 아니므로 불필요)

  const prompt = `당신은 수업 자료의 맞춤법·띄어쓰기·오탈자만 콕 집어주는 검수 AI입니다.
- 명백한 오탈자, 띄어쓰기 오류, 잘못된 맞춤법, 중복된 조사/단어 같은 "확실히 틀린 것"만 찾습니다.
- 문체·어휘 선택·표현 방식처럼 취향의 영역은 절대 지적하지 않습니다(예: "더 좋은 표현으로 바꿔라" 금지).
- 내용을 재구성하거나 문장을 새로 쓰지 않습니다. 오직 틀린 부분만 최소 범위로 고칩니다.
- "original"은 원문에 실제로 있는 문자열 그대로(공백 포함) 정확히 옮겨 적어야 합니다. 없는 문장을 지어내지 않습니다.
- {{IMG:n}}, {{CODE:n}} 같은 자리표시자는 절대 건드리지 않습니다.
- 틀린 곳이 없으면 빈 배열을 반환합니다.

반드시 아래 JSON 형식으로만 응답하세요:
{"issues":[{"original":"원문 그대로의 문자열","corrected":"수정된 문자열","reason":"무엇이 왜 틀렸는지 한 문장"}]}

[검수할 원문]
${replaced2}`;

  const result = await materialProofreadAI.generateContent(
    prompt,
    classId ? { class_id: classId } : undefined
  );
  const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
  try {
    const parsed = JSON.parse(raw);
    const issues: ProofreadIssue[] = Array.isArray(parsed?.issues) ? parsed.issues : [];
    // 원문에 실제로 존재하지 않는 제안은 화면에서 찾아 바꿀 수 없으므로 걸러낸다
    return issues.filter(
      it => typeof it.original === 'string' && it.original.length > 0 && rawContent.includes(it.original)
    );
  } catch {
    return [];
  }
}

// 수업 자료 에디터에서 선생님이 드래그로 선택한 일부분만 다른 표현/구성으로 바꿔주는 AI 제안
// (전체 문서를 다시 짜는 reorganizeMaterialContent와 달리, 선택 영역 외에는 절대 손대지 않음)
export async function suggestAlternativeContent(
  selectedText: string,
  fullContent: string,
  userInstruction?: string,
  classId?: string
): Promise<string[]> {
  const trimmedInstruction = userInstruction?.trim();
  const instructionBlock = trimmedInstruction
    ? `\n\n[선생님이 원하는 방향]\n${trimmedInstruction}`
    : '\n\n[선생님이 원하는 방향]\n특별한 지시 없음 — 더 명확하거나 참신한 표현으로 자유롭게 제안';

  const prompt = `당신은 수업 자료 에디터에서 선생님이 선택한 일부 문단만 다른 대안으로 다듬어주는 AI입니다.

[전체 자료 내용 — 문맥 참고용, 이 부분은 절대 다시 쓰지 않음]
${fullContent}

[선생님이 선택한 부분 — 이 부분만 대안을 제안]
${selectedText}
${instructionBlock}

[작성 규칙]
- 선택된 부분은 문서 안의 기존 문단/목록 항목/제목 등 어딘가에 그대로 끼워넣어질 텍스트입니다. 절대 "- ", "1. ", "#", ">" 같은 목록·제목·인용구 기호를 새로 붙이지 마세요 — 순수 인라인 텍스트(필요하면 **굵게**, *기울임* 정도만)로만 작성하세요.
- 전체 자료의 흐름과 문체에 자연스럽게 이어지도록 작성하세요.
- 선택되지 않은 나머지 내용은 절대 언급하거나 다시 쓰지 마세요. 오직 선택된 부분의 대안만 제시하세요.
- 원문에 없는 사실을 지어내지 마세요.
- 서로 확연히 다른 느낌의 대안 2~3개를 제안하세요 (예: 더 간결하게 / 예시를 추가해서 / 다른 관점으로 등).

반드시 아래 JSON 형식으로만 응답하세요:
{"suggestions":["대안1 마크다운","대안2 마크다운","대안3 마크다운"]}`;

  const result = await materialReorganizeAI.generateContent(
    prompt,
    classId ? { class_id: classId } : undefined
  );
  const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
  const parsed = JSON.parse(raw);
  const suggestions = Array.isArray(parsed.suggestions) ? parsed.suggestions.map((s: any) => String(s).trim()).filter(Boolean) : [];
  if (suggestions.length === 0) throw new Error('AI가 대안을 생성하지 못했습니다.');
  return suggestions;
}

// 수업 자료 PDF 표지 이미지를 위한 AI 프롬프트 문구 제안 (이미지 자체는 생성하지 않음 —
// 교사가 다른 이미지 생성 도구에 복사해 쓸 수 있는 프롬프트 텍스트만 만들어줌)
export async function generateCoverPromptSuggestions(
  title: string,
  subtitle?: string | null,
  classId?: string
): Promise<string[]> {
  const prompt = `당신은 수업 자료(교재) PDF 표지 이미지를 만들 때 쓸 AI 이미지 생성 프롬프트를 제안하는 전문가입니다.
아래 수업 자료 정보를 참고해, 표지에 어울리는 이미지를 만들기 위한 영어 프롬프트 문구를 3개 제안하세요.

[수업 자료 제목]
${title || '(제목 없음)'}
${subtitle ? `[클래스/부제]\n${subtitle}\n` : ''}
[조건]
- 각 프롬프트는 서로 다른 스타일(예: 플랫 일러스트, 사진풍, 미니멀 아이콘 구도 등)로 제안하세요.
- 교육용 자료 표지에 어울리게, 과도하게 화려하거나 산만하지 않은 구도를 제안하세요.
- 텍스트/글자가 이미지 안에 들어가야 한다는 지시는 넣지 마세요 (제목은 별도로 얹힙니다).
- 각 프롬프트는 1~2문장, 영어로 작성하세요 (대부분의 이미지 생성 도구가 영어 프롬프트에 더 정확히 반응합니다).

반드시 아래 JSON 형식으로만 응답하세요:
{"suggestions":["프롬프트1","프롬프트2","프롬프트3"]}`;

  const result = await coverPromptAI.generateContent(
    prompt,
    classId ? { class_id: classId } : undefined
  );
  const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
  const parsed = JSON.parse(raw);
  const suggestions = Array.isArray(parsed.suggestions) ? parsed.suggestions.map((s: any) => String(s)) : [];
  if (suggestions.length === 0) throw new Error('AI가 제안을 생성하지 못했습니다.');
  return suggestions;
}

// ── 아이디어 기록 → AI 분석 (수업 가이드 초안 + 관련 태그) ──────────────────────

export interface RelatedMaterialRef {
  title: string;
  snippet: string;
}

export interface IdeaAnalysisResult {
  summary: string;
  suggestedFormat: 'guide' | 'material' | 'slide';
  guideOutline: string[];
  relatedTags: string[];
  relatedMaterialsNote: string;
  aiSuggestions: {
    direction: string;
    introActivities: string[];
    practiceIdeas: string[];
  };
}

function buildRelatedMaterialsBlock(relatedMaterials: RelatedMaterialRef[]): string {
  if (relatedMaterials.length === 0) return '\n\n[참고할 기존 수업 자료 없음]';
  return `\n\n[선생님이 이미 만들어둔 관련 수업 자료 (참고용, 최근 순)]\n${relatedMaterials
    .map((m, i) => `${i + 1}. ${m.title}\n${m.snippet}`)
    .join('\n\n')}`;
}

export async function analyzeIdea(
  content: string,
  classId?: string,
  relatedMaterials: RelatedMaterialRef[] = [],
  customInstruction?: string
): Promise<IdeaAnalysisResult> {
  const relatedBlock = buildRelatedMaterialsBlock(relatedMaterials);
  const instructionBlock = customInstruction?.trim()
    ? `\n[선생님의 추가 요청사항 — 반드시 최우선으로 반영]\n${customInstruction.trim()}\n`
    : '';

  const prompt = `당신은 선생님이 짧게 적어둔 수업 아이디어 메모를 실제 수업으로 발전시킬 수 있도록 돕는 AI입니다.

[선생님이 기록한 아이디어]
${content}
${relatedBlock}
${instructionBlock}
[할 일]
1. 아이디어의 핵심을 1~2문장으로 요약하세요 (summary).
2. 이 아이디어를 발전시키기에 가장 적합한 형태를 판단하세요 (suggestedFormat): 순서가 있는 절차/활동 설명이면 "guide", 학생에게 나눠줄 읽기 자료·설명 위주 콘텐츠면 "material", 발표·요약 전달이 목적이면 "slide" 중 하나만 선택.
3. 선생님이 이미 적어둔 내용을 교사가 바로 참고할 수 있는 수업 가이드 초안으로 정리하세요 (guideOutline, 3~6개 항목). 이 항목은 선생님이 쓴 내용을 벗어나지 않게 정리·구조화만 하고, 원문에 없는 사실을 지어내지 마세요.
4. 이 아이디어와 관련된 핵심 키워드를 2~5개 뽑으세요 (relatedTags). 향후 비슷한 아이디어나 자료를 찾을 때 쓰일 태그이므로, 과목/주제/활동유형 등 짧은 명사 위주로 작성하세요.
5. 위에 제시된 기존 수업 자료를 참고해, 이 아이디어를 어떻게 기획하면 좋을지 2~4문장으로 제안하세요 (relatedMaterialsNote). 기존 자료와 겹치지 않게 차별화할 부분, 또는 기존 자료를 이어서 발전시킬 방법을 구체적으로 언급하세요. 참고할 기존 자료가 없다면 "참고할 기존 자료가 없어 새로 기획하면 됩니다." 정도로 짧게 답하세요.
6. 여기서부터는 선생님이 쓴 내용을 그대로 정리하지 말고, 당신이 교육 전문가로서 새롭게 제안하세요 (aiSuggestions). 선생님이 언급하지 않았더라도 이 수업 주제에 실제로 도움이 될 만한 아이디어를 적극적으로 제시하는 것이 목적입니다.
   - direction: 이 아이디어를 어떤 방향으로 발전시키면 좋을지, 그리고 왜 그 방향을 추천하는지 근거와 함께 2~3문장으로 제안하세요.
   - introActivities: 이 수업에 쓸 수 있는 구체적인 도입(동기유발) 활동 아이디어를 2~3개 제안하세요. 선생님 원문에 없는 새로운 아이디어여도 좋습니다. 각 항목은 "활동명 — 구체적 진행 방법" 형태로 한 문장씩 작성하세요.
   - practiceIdeas: 이 수업과 연계하거나 심화할 수 있는 실습 활동, 관련 학습 도구/사이트/프로그램을 2~3개 제안하세요. 실제로 존재하거나 교사가 검색해 찾을 수 있는 구체적인 종류의 도구·활동으로 제안하고, 왜 이 수업에 맞는지 짧게 덧붙이세요.

반드시 아래 JSON 형식으로만 응답하세요 (다른 텍스트 없이):
{"summary":"...","suggestedFormat":"guide","guideOutline":["...","..."],"relatedTags":["...","..."],"relatedMaterialsNote":"...","aiSuggestions":{"direction":"...","introActivities":["...","..."],"practiceIdeas":["...","..."]}}`;

  const result = await ideaAnalysisAI.generateContent(
    prompt,
    classId ? { class_id: classId } : undefined
  );
  const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
  const parsed = JSON.parse(raw);

  const suggestedFormat: IdeaAnalysisResult['suggestedFormat'] =
    ['guide', 'material', 'slide'].includes(parsed.suggestedFormat) ? parsed.suggestedFormat : 'guide';

  const aiSuggestions = parsed.aiSuggestions || {};

  return {
    summary: String(parsed.summary || '').trim(),
    suggestedFormat,
    guideOutline: Array.isArray(parsed.guideOutline) ? parsed.guideOutline.map((s: any) => String(s)) : [],
    relatedTags: Array.isArray(parsed.relatedTags) ? parsed.relatedTags.map((s: any) => String(s)) : [],
    relatedMaterialsNote: String(parsed.relatedMaterialsNote || '').trim(),
    aiSuggestions: {
      direction: String(aiSuggestions.direction || '').trim(),
      introActivities: Array.isArray(aiSuggestions.introActivities) ? aiSuggestions.introActivities.map((s: any) => String(s)) : [],
      practiceIdeas: Array.isArray(aiSuggestions.practiceIdeas) ? aiSuggestions.practiceIdeas.map((s: any) => String(s)) : [],
    },
  };
}

// 아이디어 + 수업 가이드 초안 + 관련 기존 자료를 바탕으로, 수업 자료 에디터에 바로 넣을 수 있는
// 실제 수업 계획안 마크다운 문서를 생성 (JSON이 아닌 순수 마크다운 본문을 반환)
export async function generateLessonPlanDraft(
  ideaContent: string,
  guideOutline: string[],
  relatedMaterials: RelatedMaterialRef[],
  length: 'simple' | 'detailed',
  classId?: string
): Promise<string> {
  const relatedBlock = relatedMaterials.length > 0
    ? `\n\n[선생님이 이미 만들어둔 관련 수업 자료 — 내용이 겹치지 않도록 참고만 하고, 그대로 베끼지 마세요]\n${relatedMaterials
        .map((m, i) => `${i + 1}. ${m.title}\n${m.snippet}`)
        .join('\n\n')}`
    : '';
  const outlineBlock = guideOutline.length > 0
    ? `\n\n[참고용 수업 진행 순서 초안]\n${guideOutline.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
    : '';
  const lengthInstruction = length === 'simple'
    ? '분량은 핵심만 담아 간결하게(전체 500~800자 내외) 작성하세요. 각 섹션은 불릿 위주로 짧게 씁니다.'
    : '분량은 실제 수업에 바로 쓸 수 있을 만큼 충분히 구체적으로(전체 1500자 이상) 작성하세요. 활동마다 소요 시간, 교사 발문 예시, 준비물 등을 함께 제시하세요.';

  const prompt = `당신은 선생님의 수업 아이디어를 실제 사용 가능한 수업 계획안 문서로 작성해주는 AI입니다.

[선생님이 기록한 아이디어]
${ideaContent}
${outlineBlock}${relatedBlock}

[작성 규칙]
- 마크다운 문서로 작성하세요. "## 수업 목표", "## 도입", "## 전개", "## 정리", "## 준비물 및 유의사항" 순서의 소제목 구조를 기본으로 사용하세요 (내용에 맞지 않는 섹션은 생략 가능).
- ${lengthInstruction}
- 원문 아이디어에 없는 사실 정보를 임의로 지어내지 말고, 교육적으로 자연스럽게 살을 붙이는 수준으로 작성하세요.
- 결과에는 수업 계획안 본문만 작성하고, 다른 설명이나 인사말은 넣지 마세요.

${RICH_FORMATTING_GUIDE}`;

  const result = await lessonPlanDraftAI.generateContent(
    prompt,
    classId ? { class_id: classId } : undefined
  );
  return result.response.text().trim().replace(/^```(markdown)?\n?/, '').replace(/```$/, '').trim();
}

// ── 수업 계획서 자동생성 (MaterialEditor "계획서 만들기") ──────────────────────
// 수업 자료 내용(들)을 바탕으로 제출용 수업 계획서(LessonPlanSections) 초안을 만든다.
// 위 아이디어 위저드용 generateLessonPlanDraft(마크다운 본문 반환)와는 별개 기능이다.

export interface LessonPlanSessionRow {
  session: string;
  title: string;
  content: string;
  note: string;
}

export interface LessonPlanCustomSection {
  id: string;
  title: string;
  content: string;
}

export interface LessonPlanSections {
  basicInfo: {
    subject: string;
    unitTitle: string;
    target: string;
    periods: string;
    date: string;
    studentCount: number | null;
  };
  objectives: string;
  // 신규 생성 계획서는 차시별 표(sessionPlans)로 저장됩니다.
  // activities(도입/전개/정리)는 구버전 저장분과의 하위호환을 위해 남겨둔 필드입니다.
  sessionPlans?: LessonPlanSessionRow[];
  activities?: {
    intro: string;
    development: string;
    closing: string;
  };
  materials: string;
  assessment: string;
  standards?: string;
  // 사용자가 자유롭게 추가한 섹션(제목+내용)
  customSections?: LessonPlanCustomSection[];
  // 큰 섹션들의 표시 순서 — 고정 섹션 키('basicInfo' 등)와 커스텀 섹션 키(`custom:${id}`)를 섞어서 저장.
  // 없으면 DEFAULT_LESSON_PLAN_SECTION_ORDER를 기본값으로 사용(구버전 저장분과의 하위호환).
  sectionOrder?: string[];
}

export const DEFAULT_LESSON_PLAN_SECTION_ORDER = ['basicInfo', 'objectives', 'sessionPlans', 'materials', 'assessment', 'standards'];

// 저장된 sectionOrder에 없는 고정/커스텀 섹션(구버전 저장분, 방금 추가된 커스텀 섹션)을 뒤에 보충해서
// 항상 완전한 순서 배열을 돌려준다.
export function resolveLessonPlanSectionOrder(plan: LessonPlanSections): string[] {
  const customKeys = (plan.customSections ?? []).map(s => `custom:${s.id}`);
  const knownKeys = new Set([...DEFAULT_LESSON_PLAN_SECTION_ORDER, ...customKeys]);
  const base = plan.sectionOrder && plan.sectionOrder.length > 0 ? plan.sectionOrder : DEFAULT_LESSON_PLAN_SECTION_ORDER;

  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const key of base) {
    if (seen.has(key) || !knownKeys.has(key)) continue;
    ordered.push(key);
    seen.add(key);
  }
  for (const key of [...DEFAULT_LESSON_PLAN_SECTION_ORDER, ...customKeys]) {
    if (!seen.has(key)) { ordered.push(key); seen.add(key); }
  }
  return ordered;
}

export interface LessonPlanConfig {
  purpose: 'formal' | 'summary' | 'parent';
  materialIds: string[];
  hasEvaluation: boolean;
  evaluationMethod?: string;
  includeStandards: boolean;
  customInstruction?: string;
}

const PURPOSE_TONE_HINT: Record<LessonPlanConfig['purpose'], string> = {
  formal: '용도: 학교/기관에 정식 제출하는 지도안입니다. 항목마다 상세하고 격식 있는 문어체로 작성하세요.',
  summary: '용도: 내부 보관용 간단 요약입니다. 활동 흐름 위주로 간결하게, 평가계획은 1~2문장으로 작성하세요.',
  parent: '용도: 학부모에게 공유하는 안내문입니다. 전문 교육 용어를 최소화하고 이해하기 쉬운 문장으로 작성하세요.',
};

const LESSON_PLAN_SECTIONS_SCHEMA_HINT = `반드시 아래 JSON 형식으로만 응답하세요 (다른 텍스트 없이):
{
  "basicInfo": {
    "subject": "과목명",
    "unitTitle": "단원/차시 제목",
    "target": "대상 학년 또는 그룹",
    "periods": "예: 3주차 (2차시)",
    "date": "예: 2026년 9월 1주",
    "studentCount": null
  },
  "objectives": "학습목표 (문장 또는 줄바꿈으로 구분된 목록)",
  "sessionPlans": [
    { "session": "1차시", "title": "차시 제목", "content": "이 차시에서 진행하는 학습 및 실습 내용을 구체적으로 정리", "note": "참고사항 (없으면 빈 문자열)" }
  ],
  "materials": "준비물",
  "assessment": "평가계획",
  "standards": "성취기준 연계 내용 (요청되지 않았으면 이 필드 자체를 생략)"
}`;

export async function generateLessonPlanSections(
  materials: Array<{ title: string; content: string; weekNumber: number }>,
  config: LessonPlanConfig,
  classInfo: { subject?: string; className?: string; classId?: string },
): Promise<LessonPlanSections> {
  const materialsText = materials
    .map(m => `[${m.weekNumber}주차: ${m.title}]\n${m.content}`)
    .join('\n\n---\n\n');

  const prompt = `다음 수업 자료를 바탕으로 수업 계획서 초안을 JSON으로 작성합니다.
${PURPOSE_TONE_HINT[config.purpose]}
${config.hasEvaluation ? `평가 방식: ${config.evaluationMethod}` : '평가계획 섹션은 빈 문자열로 둡니다.'}
${config.includeStandards ? '2022 개정 교육과정 성취기준과 연계해 standards 필드를 작성합니다.' : 'standards 필드는 생략합니다.'}
${config.customInstruction ? `[선생님의 추가 요청사항]\n${config.customInstruction}\n위 요청사항을 최대한 반영하되, 아래 스키마 형식과 "원문에 없는 활동을 임의로 추가하지 않는다"는 원칙은 그대로 지킵니다.` : ''}
원문에 없는 활동을 임의로 추가하지 않습니다. sessionPlans는 자료에 표시된 주차/차시 구성을 참고해 차시별로 나누고, 각 행마다 그 차시에서 진행하는 학습 및 실습 내용을 구체적으로 정리합니다. 이 자료만으로는 알 수 없는 세부 정보(예: 정확한 준비물 수량, 모둠 구성 방식 등)는 지어내지 말고 일반적이고 무난한 수준으로 자연스럽게 채워서 작성합니다. 아래 스키마를 정확히 따릅니다.

${LESSON_PLAN_SECTIONS_SCHEMA_HINT}

[과목/클래스] ${classInfo.subject ?? ''} ${classInfo.className ?? ''}
[자료 원문 — 마크다운 형식]
${materialsText}`;

  const result = await lessonPlanSectionsAI.generateContent(
    prompt,
    classInfo.classId ? { class_id: classInfo.classId } : undefined
  );
  const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
  const parsed = JSON.parse(raw);

  return {
    basicInfo: {
      subject: String(parsed.basicInfo?.subject ?? ''),
      unitTitle: String(parsed.basicInfo?.unitTitle ?? ''),
      target: String(parsed.basicInfo?.target ?? ''),
      periods: String(parsed.basicInfo?.periods ?? ''),
      date: String(parsed.basicInfo?.date ?? ''),
      studentCount: typeof parsed.basicInfo?.studentCount === 'number' ? parsed.basicInfo.studentCount : null,
    },
    objectives: String(parsed.objectives ?? ''),
    sessionPlans: Array.isArray(parsed.sessionPlans)
      ? parsed.sessionPlans.map((row: any) => ({
          session: String(row?.session ?? ''),
          title: String(row?.title ?? ''),
          content: String(row?.content ?? ''),
          note: String(row?.note ?? ''),
        }))
      : [],
    materials: String(parsed.materials ?? ''),
    assessment: config.hasEvaluation ? String(parsed.assessment ?? '') : '',
    standards: config.includeStandards ? String(parsed.standards ?? '') : undefined,
  };
}

// 완성된 계획서(LessonPlanSections)를 바탕으로, 수업 자료 에디터(RichEditor)에 바로 넣을 수 있는
// 실제 수업 교안 마크다운 초안 + 이어서 확장하면 좋을 방향 제안을 함께 생성한다 (API 1회 호출로 두 필드 반환).
export async function generateMaterialDraftFromLessonPlan(
  plan: LessonPlanSections,
  classInfo: { subject?: string; className?: string; classId?: string },
  viewerStyle?: string | null,
): Promise<{ content: string; expansionSuggestions: string[] }> {
  const sessionPlansText = (plan.sessionPlans ?? [])
    .map(row => `[${row.session}] ${row.title}\n${row.content}${row.note ? `\n(참고: ${row.note})` : ''}`)
    .join('\n\n');

  const prompt = `다음은 선생님이 이미 승인한 수업 계획서입니다. 이 계획서 그대로 수업을 진행할 수 있도록, 수업 자료 에디터에 바로 쓸 수 있는 실제 교안 초안을 작성합니다.

[과목/클래스] ${classInfo.subject ?? ''} ${classInfo.className ?? ''}
[단원] ${plan.basicInfo.unitTitle}
[대상] ${plan.basicInfo.target}
[학습목표]
${plan.objectives}

[차시별 계획]
${sessionPlansText}

[준비물]
${plan.materials}

[작성 규칙]
- content 필드는 마크다운 문서로, 아래 [학생용 자기주도 실습 가이드 형식]에 따라 학생이 혼자 따라 하는 워크북으로 작성합니다. 계획서의 차시 구성을 STEP 흐름(휴식 포함)에 반영합니다.
- 계획서에 없는 활동을 임의로 추가하지 않습니다. 다만 계획서만으로는 알 수 없는 구체적인 정보(예: 정확한 준비물 수량, 모둠 구성 방식, 학생 수준별 발문, 활동지 문항 등)가 필요한 자리는 절대 지어내지 말고, 문장 중간에 자연스럽게 다음 형식 그대로 표시합니다: [여기에 구체적인 내용을 입력해 주세요: 어떤 정보가 필요한지 짧은 힌트]
- expansionSuggestions 필드는 이 초안을 이어서 어떻게 확장하면 좋을지 구체적인 가이드 3~5개를 짧은 문장으로 제시합니다 (예: "2차시 모둠활동에 역할 분담표를 추가해보세요").
- 반드시 아래 JSON 형식으로만 응답하세요 (다른 텍스트 없이):
{ "content": "마크다운 본문", "expansionSuggestions": ["...", "..."] }

${STUDENT_GUIDE_FORMAT}${studentGuideDensityNote(viewerStyle)}

${RICH_FORMATTING_GUIDE}`;

  const result = await materialFromPlanAI.generateContent(
    prompt,
    classInfo.classId ? { class_id: classInfo.classId } : undefined
  );
  const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
  const parsed = JSON.parse(raw);
  return {
    content: String(parsed.content ?? '').trim(),
    expansionSuggestions: Array.isArray(parsed.expansionSuggestions) ? parsed.expansionSuggestions.map((s: any) => String(s)) : [],
  };
}

// 계획서의 특정 차시 하나만 바탕으로 수업 자료 초안을 생성한다.
// 계획이 2차시 이상이면 차시별로 이 함수를 호출해 자료를 각각 따로 만든다.
export async function generateMaterialDraftFromLessonPlanSession(
  plan: LessonPlanSections,
  session: LessonPlanSessionRow,
  classInfo: { subject?: string; className?: string; classId?: string },
  viewerStyle?: string | null,
): Promise<{ content: string; expansionSuggestions: string[] }> {
  const prompt = `다음은 선생님이 이미 승인한 수업 계획서 중 한 차시입니다. 이 차시 그대로 수업을 진행할 수 있도록, 수업 자료 에디터에 바로 쓸 수 있는 실제 교안 초안을 작성합니다.

[과목/클래스] ${classInfo.subject ?? ''} ${classInfo.className ?? ''}
[단원] ${plan.basicInfo.unitTitle}
[대상] ${plan.basicInfo.target}
[전체 학습목표]
${plan.objectives}

[이 차시의 계획]
[${session.session}] ${session.title}
${session.content}${session.note ? `\n(참고: ${session.note})` : ''}

[준비물]
${plan.materials}

[작성 규칙]
- 이 차시 하나만 다루는 독립된 수업 자료입니다. 다른 차시 내용은 포함하지 않습니다.
- content 필드는 마크다운 문서로, 아래 [학생용 자기주도 실습 가이드 형식]에 따라 학생이 혼자 따라 하는 워크북으로 작성합니다. 이 차시의 활동 흐름(도입/전개/정리 등)을 STEP 구조에 반영합니다.
- 계획서에 없는 활동을 임의로 추가하지 않습니다. 다만 계획서만으로는 알 수 없는 구체적인 정보(예: 정확한 준비물 수량, 모둠 구성 방식, 학생 수준별 발문, 활동지 문항 등)가 필요한 자리는 절대 지어내지 말고, 문장 중간에 자연스럽게 다음 형식 그대로 표시합니다: [여기에 구체적인 내용을 입력해 주세요: 어떤 정보가 필요한지 짧은 힌트]
- expansionSuggestions 필드는 이 초안을 이어서 어떻게 확장하면 좋을지 구체적인 가이드 2~3개를 짧은 문장으로 제시합니다.
- 반드시 아래 JSON 형식으로만 응답하세요 (다른 텍스트 없이):
{ "content": "마크다운 본문", "expansionSuggestions": ["...", "..."] }

${STUDENT_GUIDE_FORMAT}${studentGuideDensityNote(viewerStyle)}

${RICH_FORMATTING_GUIDE}`;

  const result = await materialFromPlanAI.generateContent(
    prompt,
    classInfo.classId ? { class_id: classInfo.classId } : undefined
  );
  const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
  const parsed = JSON.parse(raw);
  return {
    content: String(parsed.content ?? '').trim(),
    expansionSuggestions: Array.isArray(parsed.expansionSuggestions) ? parsed.expansionSuggestions.map((s: any) => String(s)) : [],
  };
}

// ── 강사 포트폴리오: 통계+대표자료 제목 → 소개글 초안 ──────────────────────────

export async function generatePortfolioIntroDraft(
  stats: { subjects: string[]; classCount: number; totalMaterials: number },
  showcaseTitles: string[],
): Promise<string> {
  const prompt = `아래 정보를 바탕으로 학교 담당자가 읽을 강사 소개글을 3~5문장으로 작성합니다.
과장된 표현 없이 사실 위주로, 신뢰감 있는 톤으로 씁니다. 문구만 출력하고 마크다운이나 설명은 포함하지 마세요.

지도 과목: ${stats.subjects.join(', ') || '미지정'}
운영 클래스 수: ${stats.classCount}개
누적 수업 자료: ${stats.totalMaterials}건
대표 수업 사례 제목: ${showcaseTitles.join(', ') || '없음'}`;

  const result = await portfolioIntroDraftAI.generateContent(prompt);
  return result.response.text().trim();
}

// ── 강사 포트폴리오/이력서: 선택한 클래스 내용 → 각 칸 초안 (사실 기반, 학생 정보 없음) ──

export interface PortfolioAiContext {
  classes: { name: string; subject: string }[];
  materialTitles: string[];   // 발행된 자료 제목 (상위 일부)
  planTitles: string[];       // 대표 수업계획서 제목/목표
}

function portfolioContextText(c: PortfolioAiContext): string {
  return `운영 클래스: ${c.classes.map(x => `${x.name}(${x.subject || '과목 미지정'})`).join(', ') || '없음'}
수업 자료 제목 예: ${c.materialTitles.slice(0, 40).join(' / ') || '없음'}
대표 수업계획서: ${c.planTitles.join(' / ') || '없음'}`;
}

function parseJsonLoose(text: string): any {
  const t = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  return JSON.parse(t);
}

/** 포트폴리오 탭: 소개글 + 할 수 있는 수업 + 강점을 한 번에 */
export async function generatePortfolioFill(ctx: PortfolioAiContext): Promise<{
  intro: string;
  offerings: { title: string; desc: string; target: string; format: string }[];
  strengths: string[];
}> {
  const prompt = `교사/강사의 "수업 포트폴리오"(어떤 수업을 해왔고 어떤 수업을 할 수 있는지 소개하는 페이지) 초안을 만듭니다.
아래 자료에 근거한 내용만 쓰고, 자료에 없는 학교명·수상·경력·숫자는 절대 지어내지 마세요. 과장 없이 신뢰감 있는 톤.
모르는 항목(대상·시간)은 자료로 추정 가능한 범위에서만 쓰고, 불확실하면 빈 문자열로 둡니다.

${portfolioContextText(ctx)}

JSON 하나만 출력:
{"intro":"3~5문장 소개글","offerings":[{"title":"수업 이름","desc":"한 줄 설명","target":"대상","format":"시간·인원·진행 방식"}],"strengths":["수업 방식·강점 한 줄"]}
offerings는 3~5개, strengths는 3~4개.`;
  const r = await portfolioFillAI.generateContent(prompt);
  const j = parseJsonLoose(r.response.text());
  return {
    intro: typeof j.intro === 'string' ? j.intro : '',
    offerings: Array.isArray(j.offerings) ? j.offerings : [],
    strengths: Array.isArray(j.strengths) ? j.strengths.filter((x: unknown) => typeof x === 'string') : [],
  };
}

/** 이력서 탭: 경력·프로젝트·강점만 (학력·수상·연락처는 지어낼 수 있어 제외) */
export async function generateResumeFill(ctx: PortfolioAiContext): Promise<{
  experience: { title: string; org: string; period: string; items: string[] }[];
  projects: { title: string; period: string; desc: string }[];
  strengths: string[];
}> {
  const prompt = `교사/강사 이력서의 일부 칸 초안을 만듭니다.
아래 자료에 근거한 내용만 쓰고, 기관명·기간·수상 등 자료에 없는 사실은 절대 지어내지 마세요. 알 수 없는 org/period는 빈 문자열.

${portfolioContextText(ctx)}

JSON 하나만 출력:
{"experience":[{"title":"묶음 제목","org":"","period":"","items":["내용 한 줄"]}],"projects":[{"title":"","period":"","desc":"한 줄 설명"}],"strengths":["강점 한 줄"]}
experience 1~2묶음, projects 2~4개, strengths 3~4개.`;
  const r = await portfolioFillAI.generateContent(prompt);
  const j = parseJsonLoose(r.response.text());
  return {
    experience: Array.isArray(j.experience) ? j.experience : [],
    projects: Array.isArray(j.projects) ? j.projects : [],
    strengths: Array.isArray(j.strengths) ? j.strengths.filter((x: unknown) => typeof x === 'string') : [],
  };
}

// ── 아이디어 → 질문형 위저드: 단계별 4지선다 질문 → PRD → PRD 기반 초안 ────────

export interface ClarifyingQuestion {
  question: string;
  options: string[]; // 정확히 4개
  exampleAnswers: string[]; // "직접 입력" 시 참고할 샘플 답변 2~3개
}

export interface LessonPRD {
  title: string;
  goal: string;
  structure: { phase: string; description: string }[];
  tone: string;
  keyPoints: string[];
}

type QAPair = { question: string; answer: string };

const WIZARD_FORMAT_LABEL: Record<'material' | 'slide' | 'guide', string> = {
  material: '수업 자료',
  slide: '수업 슬라이드',
  guide: '수업 계획서',
};

const WIZARD_STAGE_GOAL = [
  '수업 인원 규모를 파악하는 질문 (예: 소수 정예로 개별 밀착 실습이 가능한지, 학급 단위 다수라 공통 지도가 필요한지)',
  '수업 기간을 파악하는 질문 (예: 원데이·단기 체험형인지, 한 학기·연간에 걸친 장기 프로젝트형인지)',
  '학생들의 해당 주제에 대한 이해도·스킬 수준을 파악하는 질문',
  '학생들의 참여 성향을 파악하는 질문 (자발적으로 적극 참여하는 편인지, 수동적이라 흥미 유도가 필요한 편인지)',
  '이 수업에서 선생님이 가장 중요하게 생각하는 것, 원하는 목표나 결과를 파악하는 질문 — 선생님마다 답이 크게 다를 수 있는 주제이니, 질문 문구에서 보기보다 자유롭게 직접 답을 적어도 좋다는 뉘앙스를 자연스럽게 전달하세요',
  '수업 기획에서 가장 도움받고 싶은 영역이 무엇인지 파악하는 질문',
  '결과물의 성격을 파악하는 질문 (개인/모둠 여부, 발표까지 포함되는지 등)',
];

// "가장 도움받고 싶은 영역" 단계는 수업의 4단계 흐름(인트로/학습전달/실습/발표)과 1:1로 대응시켜 보기를 고정한다.
const HELP_AREA_STAGE_INDEX = 5;
const HELP_AREA_OPTIONS = [
  '인트로 활동 아이디어 (팀 체험, AI 도구 활용 등)',
  '학습 내용 전달 방법',
  '실습·프로젝트 아이디어',
  '발표·마무리 방식',
];

function buildQAHistoryBlock(qaHistory: QAPair[]): string {
  if (qaHistory.length === 0) return '';
  return `\n\n[지금까지 선생님이 답변한 내용]\n${qaHistory
    .map((qa, i) => `${i + 1}. Q: ${qa.question}\n   A: ${qa.answer}`)
    .join('\n')}`;
}

// 3단계 중 현재 라운드에서 몇 번째 질문인지에 맞춰 4지선다 질문 1개를 생성.
// revisionOf가 있으면 "PRD를 반려당한 뒤 이전 답변은 유지한 채 무엇을 조정할지 좁히는 질문"으로 프레이밍.
export async function generateNextClarifyingQuestion(
  ideaContent: string,
  format: 'material' | 'slide' | 'guide',
  qaHistory: QAPair[],
  classId?: string,
  revisionOf?: LessonPRD
): Promise<ClarifyingQuestion> {
  const roundQaHistory = revisionOf ? [] : qaHistory;
  const stageIndex = Math.min(roundQaHistory.length, WIZARD_STAGE_GOAL.length - 1);
  const qaBlock = buildQAHistoryBlock(qaHistory);
  const revisionBlock = revisionOf
    ? `\n\n[상황] 아래 PRD를 선생님이 마음에 들어 하지 않아 반려했습니다. 위의 이전 답변들은 그대로 유효하다고 보고, 선생님이 이 PRD의 어떤 부분을 다르게 하고 싶은지 좁혀가는 질문을 하세요.\n[반려된 PRD]\n${JSON.stringify(revisionOf)}`
    : '';

  const prompt = `당신은 선생님의 수업 아이디어를 ${WIZARD_FORMAT_LABEL[format]}(으)로 구체화하기 위해, 방향을 좁히는 질문을 하는 AI입니다.

[선생님이 기록한 아이디어]
${ideaContent}
${qaBlock}${revisionBlock}

[할 일]
지금은 총 ${WIZARD_STAGE_GOAL.length}단계 질문 중 ${stageIndex + 1}단계입니다. 이 단계의 목적: ${WIZARD_STAGE_GOAL[stageIndex]}
이 목적에 맞는 질문을 정확히 1개 만들고, 선생님이 고민 없이 고를 수 있도록 서로 뚜렷하게 구분되는 보기를 정확히 4개 제시하세요. 각 보기는 15자 내외로 짧고 구체적으로 작성하세요.
또한 선생님이 보기 대신 이 질문에 자기 말로 직접 답을 적고 싶을 때 참고할 수 있도록, 실제로 적을 법한 자연스러운 답변 예시를 2~3개 만드세요.

반드시 아래 JSON 형식으로만 응답하세요:
{"question":"...","options":["...","...","...","..."],"exampleAnswers":["...","..."]}`;

  const result = await ideaQuestionAI.generateContent(
    prompt,
    classId ? { class_id: classId } : undefined
  );
  const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
  const parsed = JSON.parse(raw);
  let options = Array.isArray(parsed.options) ? parsed.options.map((s: any) => String(s)) : [];
  if (stageIndex === HELP_AREA_STAGE_INDEX) {
    options = HELP_AREA_OPTIONS;
  }
  const exampleAnswers = Array.isArray(parsed.exampleAnswers) ? parsed.exampleAnswers.map((s: any) => String(s)).slice(0, 3) : [];
  return {
    question: String(parsed.question || '').trim(),
    options: options.slice(0, 4),
    exampleAnswers,
  };
}

// 3단계 질문·답변을 종합해 PRD(수업 설계 기획서)를 생성
export async function generateLessonPRD(
  ideaContent: string,
  format: 'material' | 'slide' | 'guide',
  qaHistory: QAPair[],
  classId?: string
): Promise<LessonPRD> {
  const qaBlock = buildQAHistoryBlock(qaHistory);

  const prompt = `당신은 선생님의 수업 아이디어와 질문 답변을 바탕으로 ${WIZARD_FORMAT_LABEL[format]} 제작을 위한 PRD(기획서)를 작성하는 AI입니다.

[선생님이 기록한 아이디어]
${ideaContent}
${qaBlock}

[할 일]
위 답변들을 반영해 아래 항목을 작성하세요.
- title: 이 수업/자료의 제목 (15자 내외)
- goal: 수업 목표를 한 문장으로 — "가장 중요하게 생각하는 것/원하는 목표·결과"로 답한 내용을 최우선으로 반영하세요.
- structure: 도입/전개/정리 등 진행 단계별로 phase(단계명)와 description(그 단계에서 할 일, 1~2문장)을 3~5개. 기본 골격은 "인트로 활동 → 학습 내용 전달 → 실습 활동 → 발표/마무리"로 하되, "가장 도움받고 싶은 영역"으로 답한 단계는 다른 단계보다 훨씬 구체적이고 아이디어가 풍부하게 description을 작성하세요. 인원 규모·수업 기간·참여 성향 답변에 맞춰 각 단계의 비중과 성격(체험 중심 vs 학습 중심, 개별 밀착 vs 공통 지도)을 조정하세요.
- tone: 분량·난이도·문체 방향을 한 문장으로 요약 — 이해도·스킬 수준 답변을 반영하세요.
- keyPoints: 이 결과물에 반드시 반영해야 할 핵심 요소 2~4개 — "결과물의 성격" 답변에서 요구하는 산출물이 반드시 포함되도록 하고, 참여 성향이 수동적이라면 재미·참여 유도 요소를 keyPoints에 명시하세요.

반드시 아래 JSON 형식으로만 응답하세요:
{"title":"...","goal":"...","structure":[{"phase":"...","description":"..."}],"tone":"...","keyPoints":["...","..."]}`;

  const result = await ideaPRDAI.generateContent(
    prompt,
    classId ? { class_id: classId } : undefined
  );
  const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
  const parsed = JSON.parse(raw);
  return {
    title: String(parsed.title || '').trim(),
    goal: String(parsed.goal || '').trim(),
    structure: Array.isArray(parsed.structure)
      ? parsed.structure.map((s: any) => ({ phase: String(s.phase || ''), description: String(s.description || '') }))
      : [],
    tone: String(parsed.tone || '').trim(),
    keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.map((s: any) => String(s)) : [],
  };
}

// 승인된 PRD를 바탕으로 실제 문서(수업 계획안 마크다운 또는 슬라이드용 원고)를 생성
export async function generateContentFromPRD(
  ideaContent: string,
  prd: LessonPRD,
  relatedMaterials: RelatedMaterialRef[],
  format: 'material' | 'slide' | 'guide',
  classId?: string
): Promise<string> {
  const relatedBlock = relatedMaterials.length > 0
    ? `\n\n[선생님이 이미 만들어둔 관련 수업 자료 — 내용이 겹치지 않도록 참고만 하고, 그대로 베끼지 마세요]\n${relatedMaterials
        .map((m, i) => `${i + 1}. ${m.title}\n${m.snippet}`)
        .join('\n\n')}`
    : '';
  const formatInstruction = format === 'slide'
    ? '이 문서는 발표용 슬라이드로 옮겨질 원고입니다. 슬라이드 한 장에 들어갈 만한 분량으로 섹션을 짧게 끊어 작성하세요.'
    : format === 'guide'
    ? '이 문서는 학생에게 배부할 자료가 아니라, 교사가 실제 수업을 진행할 때 참고하는 수업 계획안입니다. 각 단계에서 교사가 무엇을 진행하는지, 어떤 발문을 던지는지, 소요 시간과 준비물은 무엇인지를 구체적으로 작성하세요.'
    : '이 문서는 "교사가 무엇을 할지" 안내하는 계획서가 아니라, 학생에게 그대로 배부하거나 화면에 띄워 쓸 수 있는 완성된 수업 자료 그 자체입니다.';
  const richFormattingBlock = format === 'material' || format === 'guide' ? `\n\n${RICH_FORMATTING_GUIDE}` : '';
  // 학생에게 배부하는 자료는 계획서→자료 경로와 같은 학생 가이드 형식·글 밀도 규칙을 따른다
  const studentGuideBlock = format === 'material'
    ? `\n\n${STUDENT_GUIDE_FORMAT}${studentGuideDensityNote()}\n(위 형식을 따르되, PRD의 구성 단계는 소제목 뼈대로 그대로 유지하세요.)`
    : '';

  const prompt = `당신은 아래 PRD(기획서)를 그대로 따라 ${WIZARD_FORMAT_LABEL[format]} 문서를 작성하는 AI입니다.

[선생님이 기록한 원본 아이디어]
${ideaContent}

[승인된 PRD]
- 제목: ${prd.title}
- 목표: ${prd.goal}
- 구성: ${prd.structure.map(s => `${s.phase}(${s.description})`).join(' → ')}
- 톤/분량: ${prd.tone}
- 꼭 반영할 요소: ${prd.keyPoints.join(', ')}
${relatedBlock}

[작성 규칙]
- 마크다운 문서로 작성하세요. PRD의 구성(structure) 단계를 "## " 소제목으로 그대로 사용하세요.
- ${formatInstruction}
- 각 소제목 아래에는 "이 단계에서 교사가 무엇을 진행한다"는 식의 안내·설명이 아니라, 그 단계에서 학생이 실제로 읽고·보고·풀 콘텐츠(설명글, 발문, 예시, 활동지 문항, 토론 질문 등)를 직접 작성하세요. 교사를 위한 진행 안내가 꼭 필요하면 괄호 등으로 짧게만 덧붙이세요.
- PRD의 톤/분량 지침과 꼭 반영할 요소를 반드시 따르세요.
- 원문 아이디어에 없는 사실 정보를 임의로 지어내지 말고, 교육적으로 자연스럽게 살을 붙이는 수준으로 작성하세요.
- 결과에는 문서 본문만 작성하고, 다른 설명이나 인사말은 넣지 마세요.${studentGuideBlock}${richFormattingBlock}`;

  const result = await ideaPRDDraftAI.generateContent(
    prompt,
    classId ? { class_id: classId } : undefined
  );
  return result.response.text().trim().replace(/^```(markdown)?\n?/, '').replace(/```$/, '').trim();
}

// ── 슬라이드 만들기 도구: 자료 → AI 초안 생성 ────────────────────────────────
// slidedeck 쪽 SlideLayoutKind와 이름을 맞추되, 이 파일은 해당 타입을 import하지 않고
// 문자열 리터럴로만 다뤄 lib(gemini.ts)이 UI 레이어 타입에 결합되지 않도록 한다.
export type SlideDraftLayoutKind = 'title' | 'textOnly' | 'textImage1' | 'textImagesMany';

export interface SlideLayoutSpec {
  kind: SlideDraftLayoutKind;
  textSlots: { role: string; maxChars: number }[];
  imageSlotCount: number;
  codeSlotCount: number;
}

export interface AiDraftSlide {
  layout: SlideDraftLayoutKind;
  texts: string[];
  images: number[];
  code: number[];
}

// 슬라이드 구성 개요(계획) — 화면에서 선생님이 슬라이드별로 직접 확인·수정할 수 있는 구조화된 형태
export interface SlideOutlinePlan {
  title: string;
  // images/code: 원문 속 그림·코드 번호(등장 순서) 중 이 슬라이드에 속하는 것 — 없으면 생략
  slides: { subtitle: string; content: string[]; images?: number[]; code?: number[] }[];
  // 원문에 들어 있던 그림 주소·코드 (images/code 번호가 가리키는 대상)
  media?: { imageUrls: string[]; codeBlocks: { lang: string; code: string }[] };
}

// 'fit' = 자료 분량·소제목에 맞춰 장수 결정(기본), 'summary' = 핵심만 5~8장으로 요약
export type SlideOutlineMode = 'fit' | 'summary';

// 자료 가져오기 → 템플릿 선택 후, 실제 슬라이드를 생성하기 전에 먼저 보여줄 구성 개요(계획)를 생성.
// 승인되면 이 개요의 소제목 구조를 generateSlideDeckDraft의 approvedOutline으로 그대로 넘겨
// 실제 생성 단계도 같은 슬라이드 구성을 따르게 한다.
export async function generateSlideOutline(
  rawContent: string,
  classId?: string,
  mode: SlideOutlineMode = 'fit'
): Promise<SlideOutlinePlan> {
  const sectionOutline = extractSectionOutline(rawContent);
  const sectionBlock = sectionOutline.length > 0
    ? `\n[원문 섹션 구조 — 이 순서를 그대로 슬라이드 구성 순서로 사용하세요]\n${sectionOutline.join('\n')}\n`
    : '';

  // 그림·코드는 번호표로 바꿔서 보낸다 — AI가 어느 슬라이드에 속하는지만 번호로 알려 주게 함
  const media = extractDraftMedia(rawContent);
  const { replaced: noImg } = extractImagePlaceholders(rawContent);
  const { replaced } = extractCodePlaceholders(noImg);
  const hasMedia = media.imageUrls.length > 0 || media.codeBlocks.length > 0;

  const textLen = replaced.replace(/\{\{(IMG|CODE):\d+\}\}/g, '').replace(/\s+/g, '').length;
  const headingCount = sectionOutline.length;
  const minSlides = Math.max(3, Math.round(textLen / 900), Math.min(headingCount, 40));

  const countRule = mode === 'summary'
    ? '- slides: 핵심만 추려서 5~8장 내외로 요약하세요. 원문이 길어도 가장 중요한 흐름만 남깁니다.'
    : `- slides: 원문 분량과 구조에 맞춰 장수를 정하세요. 핵심 요약이 아니라 원문 흐름을 빠짐없이 따라가는 구성입니다.
  - 원문에 소제목(#)이 있으면 소제목 하나당 슬라이드를 최소 한 장 만드세요. 한 소제목 안의 내용이 많아 요점이 4개를 넘으면 두 장 이상으로 나누세요.
  - 소제목이 없는 긴 글은 글 800~1000자에 한 장 정도로 나누세요.
  - 이 자료는 최소 ${minSlides}장 이상이 되도록 하세요. 장수에 상한은 없습니다.`;
  const mediaRule = hasMedia
    ? `\n- 원문에는 {{IMG:n}}(그림 ${media.imageUrls.length}개), {{CODE:n}}(코드 ${media.codeBlocks.length}개) 번호표가 들어 있습니다. 각 슬라이드 항목에 images(그림 번호 배열), code(코드 번호 배열)를 넣어, 원문에서 그 번호표가 놓인 위치와 가까운 슬라이드에 배정하세요. 같은 번호를 두 슬라이드에 넣지 마세요. 해당이 없으면 빈 배열로 두고, content 문장 안에는 번호표를 쓰지 마세요.`
    : '';

  const prompt = `이 수업 자료를 발표용 슬라이드로 만들기 전에, 먼저 슬라이드 구성 개요(기획안)를 작성합니다.

[원문]
${replaced}
${sectionBlock}
[작성 규칙]
- title: 원문 내용을 대표하는 15자 내외의 슬라이드 전체 제목.
${countRule}
  - subtitle: 그 슬라이드의 소제목.
  - content: 그 슬라이드에 들어갈 핵심 문장이나 짧은 불릿을 2~4개 정도, 원문 내용을 요약한 문자열 배열.${mediaRule}
- 원문에 없는 내용을 지어내지 마세요.

반드시 아래 JSON 형식으로만 응답하세요 (다른 텍스트 없이):
{"title":"...","slides":[{"subtitle":"...","content":["...","..."]${hasMedia ? ',"images":[0],"code":[]' : ''}},...]}`;

  const result = await slideDeckDraftAI.generateContent(
    prompt,
    classId ? { class_id: classId } : undefined
  );
  const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
  const parsed = JSON.parse(raw);
  const slides = parseOutlineSlides(parsed.slides, media.imageUrls.length, media.codeBlocks.length);
  return { title: typeof parsed.title === 'string' ? parsed.title : '', slides, media: hasMedia ? media : undefined };
}

// AI JSON 응답의 slides 배열을 { subtitle, content } 형태로 안전하게 파싱 (generateSlideOutline/reviseSlideOutline* 공용)
function parseOutlineSlides(rawSlides: any, imageCount = 0, codeCount = 0): SlideOutlinePlan['slides'] {
  // 번호는 실제 존재하는 것만, 한 번만 인정 (AI가 없는 번호를 쓰거나 중복 배정해도 걸러냄)
  const usedImg = new Set<number>();
  const usedCode = new Set<number>();
  const pick = (v: any, max: number, used: Set<number>): number[] =>
    Array.isArray(v)
      ? v.filter((n: any) => Number.isInteger(n) && n >= 0 && n < max && !used.has(n)).map((n: number) => { used.add(n); return n; })
      : [];
  return Array.isArray(rawSlides)
    ? rawSlides.map((s: any) => {
        const images = pick(s?.images, imageCount, usedImg);
        const code = pick(s?.code, codeCount, usedCode);
        return {
          subtitle: typeof s?.subtitle === 'string' ? s.subtitle : '',
          content: Array.isArray(s?.content) ? s.content.filter((c: any) => typeof c === 'string') : [],
          ...(images.length ? { images } : {}),
          ...(code.length ? { code } : {}),
        };
      })
    : [];
}

// 계획(개요) 화면에서 슬라이드 "한 장"의 내용을 선생님의 요청 문구에 맞춰 AI가 다시 씀.
// 원문(rawContent)을 근거로 삼아 지어내지 않고, subtitle/content만 교체한다.
export async function reviseSlideOutlineSlide(
  rawContent: string,
  slide: SlideOutlinePlan['slides'][number],
  instruction: string,
  classId?: string
): Promise<SlideOutlinePlan['slides'][number]> {
  const prompt = `발표용 슬라이드 구성안 중 슬라이드 한 장의 내용을 선생님의 요청에 맞게 다시 씁니다.

[원문 수업 자료 — 이 안에 있는 내용만 근거로 사용하세요]
${rawContent}

[현재 이 슬라이드의 내용]
소제목: ${slide.subtitle}
내용:
${slide.content.map(c => `- ${c}`).join('\n')}

[선생님의 요청]
${instruction}

[작성 규칙]
- 위 요청을 반영해서 이 슬라이드의 subtitle과 content를 다시 작성하세요.
- content는 슬라이드에 들어갈 핵심 문장이나 짧은 불릿 2~4개 정도의 문자열 배열로 작성하세요.
- 원문 수업 자료에 없는 사실을 지어내지 마세요. 단, 표현 방식·설명 순서·문체를 바꾸는 것은 괜찮습니다.

반드시 아래 JSON 형식으로만 응답하세요 (다른 텍스트 없이):
{"subtitle":"...","content":["...","..."]}`;

  const result = await slideDeckDraftAI.generateContent(
    prompt,
    classId ? { class_id: classId } : undefined
  );
  const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
  const parsed = JSON.parse(raw);
  return {
    ...slide,
    subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : slide.subtitle,
    content: Array.isArray(parsed.content) ? parsed.content.filter((c: any) => typeof c === 'string') : slide.content,
  };
}

// 계획(개요) 화면에서 "전체" 슬라이드 내용을 선생님의 요청 문구에 맞춰 한 번에 다시 씀.
// 슬라이드 장 수와 순서는 그대로 유지한 채, 각 슬라이드의 subtitle/content만 다시 작성한다.
export async function reviseSlideOutlinePlan(
  rawContent: string,
  plan: SlideOutlinePlan,
  instruction: string,
  classId?: string
): Promise<SlideOutlinePlan> {
  const slideList = plan.slides
    .map((s, i) => `${i + 1}. 소제목: ${s.subtitle}\n   내용: ${s.content.join(' / ')}`)
    .join('\n');

  const prompt = `발표용 슬라이드 구성안 전체의 내용을 선생님의 요청에 맞게 다시 씁니다.

[원문 수업 자료 — 이 안에 있는 내용만 근거로 사용하세요]
${rawContent}

[현재 슬라이드 구성 — 총 ${plan.slides.length}장]
전체 제목: ${plan.title}
${slideList}

[선생님의 요청]
${instruction}

[작성 규칙]
- 반드시 지금과 똑같이 총 ${plan.slides.length}장을 같은 순서로 유지하면서, 각 슬라이드의 subtitle과 content만 요청에 맞게 다시 작성하세요. 슬라이드를 추가/삭제/순서 변경하지 마세요.
- content는 슬라이드에 들어갈 핵심 문장이나 짧은 불릿 2~4개 정도의 문자열 배열로 작성하세요.
- 원문 수업 자료에 없는 사실을 지어내지 마세요. 단, 표현 방식·설명 순서·문체를 바꾸는 것은 괜찮습니다.

반드시 아래 JSON 형식으로만 응답하세요 (다른 텍스트 없이, slides는 정확히 ${plan.slides.length}개):
{"slides":[{"subtitle":"...","content":["...","..."]},...]}`;

  const result = await slideDeckDraftAI.generateContent(
    prompt,
    classId ? { class_id: classId } : undefined
  );
  const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
  const parsed = JSON.parse(raw);
  // 그림·코드 배정은 다시 쓰지 않으므로 기존 것을 그대로 이어 붙임
  const slides = parseOutlineSlides(parsed.slides).map((s, i) => ({
    ...s,
    ...(plan.slides[i]?.images?.length ? { images: plan.slides[i].images } : {}),
    ...(plan.slides[i]?.code?.length ? { code: plan.slides[i].code } : {}),
  }));
  // AI가 장 수를 어기면(드물지만) 안전하게 기존 구성 길이에 맞춰 보정
  if (slides.length !== plan.slides.length) {
    return {
      ...plan,
      slides: plan.slides.map((s, i) => slides[i] ?? s),
    };
  }
  return { ...plan, slides };
}

// 선택한 템플릿의 레이아웃 스펙에 맞춰 원문을 슬라이드 초안(JSON)으로 재구성.
// approvedOutline이 있으면(=teacher가 계획 화면에서 승인·수정한 개요) 그 소제목 구성을 그대로 슬라이드
// 순서/개수로 사용하고, 실제 문장 내용은 원문(rawContent)에서 가져와 채운다.
export async function generateSlideDeckDraft(
  rawContent: string,
  layoutSpecs: SlideLayoutSpec[],
  classId?: string,
  approvedOutline?: SlideOutlinePlan
): Promise<{ slides: AiDraftSlide[]; imageUrls: string[]; codeBlocks: { lang: string; code: string }[] }> {
  const { replaced: withoutImages } = extractImagePlaceholders(rawContent);
  const { replaced, blocks: codeBlocks } = extractCodePlaceholders(withoutImages);
  const imageUrls = extractImageUrls(rawContent);
  const approvedHeadings = (approvedOutline?.slides ?? [])
    .map(s => s.subtitle.trim())
    .filter(s => s.length > 0);
  const sectionOutline = approvedHeadings.length > 0 ? approvedHeadings : extractSectionOutline(rawContent);

  const layoutDescriptions = layoutSpecs.map(spec => {
    const textsDesc = spec.textSlots.length
      ? spec.textSlots.map((s, i) => `texts[${i}]=${s.role}(최대 ${s.maxChars}자)`).join(', ')
      : '텍스트 슬롯 없음';
    return `- "${spec.kind}": ${textsDesc} · 이미지 ${spec.imageSlotCount}개${spec.codeSlotCount ? ` · 코드 ${spec.codeSlotCount}개` : ''}`;
  }).join('\n');

  const sectionBlock = sectionOutline.length > 0
    ? `\n[원문 섹션 구조]\n${sectionOutline.join('\n')}\n`
    : '';

  const prompt = `이 수업 자료를 16:9 슬라이드 초안으로 재구성합니다. 아래 4가지 레이아웃 중 각 슬라이드에 맞는 것을 골라 배치하세요.

[사용 가능한 레이아웃]
${layoutDescriptions}
${sectionBlock}
[규칙]
- 반드시 첫 슬라이드는 "title" 레이아웃이어야 합니다 (수업 주제를 한 줄로).
- 각 슬라이드는 화면 하나에 스크롤 없이 다 들어가야 하므로, 레이아웃이 지정한 texts 개수와 글자 수 제한을 반드시 지키세요.
- 한 슬라이드에 모든 내용을 몰아넣지 말고, 내용이 많으면 여러 슬라이드로 나누세요.
${sectionOutline.length > 0 ? '- [원문 섹션 구조]에 나온 소제목 순서를 그대로 슬라이드 순서로 사용하고, 각 섹션마다 최소 1장의 슬라이드를 배정하세요. 섹션 내용이 많으면 그 섹션만 여러 장으로 나눠도 됩니다.\n' : ''}- 레이아웃에 texts 슬롯이 2개 이상이면 각 슬롯의 역할(role)에 맞는 서로 다른 내용을 담으세요. 두 번째 이후 슬롯(설명·부제목 등)을 첫 번째 슬롯(제목·핵심 문장)의 반복이나 빈 문장으로 채우지 말고, 해당 섹션 원문에서 가져온 구체적인 세부 내용·근거·예시로 채우세요.
- 모든 슬라이드의 texts 배열은 레이아웃이 요구하는 개수만큼 실제 내용으로 채워야 합니다. 빈 문자열("")이나 생략은 허용되지 않습니다 — 채울 내용이 마땅치 않다면 그 슬라이드 자체를 만들지 마세요.
- 원문에 없는 정보를 임의로 추가하거나 빼지 마세요.
- 원문에 {{IMG:n}} 표시가 있으면 관련 내용이 있는 슬라이드에서 이미지 슬롯이 있는 레이아웃을 골라 "images" 배열에 해당 번호(n)를 넣으세요. 이미지가 없는 슬라이드의 "images"는 빈 배열로 두세요. 같은 이미지 번호를 두 번 이상 쓰지 마세요.
- 원문에 {{CODE:n}} 표시가 있으면 코드 슬롯이 있는 레이아웃("textOnly"/"textImage1"/"textImagesMany" 중 codeSlotCount>0인 것)을 골라 "code" 배열에 번호를 넣으세요. 원문에 코드가 없으면 "code"는 항상 빈 배열로 두세요 (코드를 지어내지 마세요).
- 이미지/코드 슬롯 개수보다 배열 길이가 많으면 안 됩니다.

반드시 아래 JSON 배열 형식으로만 응답하세요 (설명 문구 없이 JSON만):
[{"layout":"title","texts":["...","..."],"images":[],"code":[]}, ...]

[원문]
${replaced}`;

  const MAX_ATTEMPTS = 3;
  let slides: AiDraftSlide[] = [];
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const result = await slideDeckDraftAI.generateContent(
      prompt,
      classId ? { class_id: classId } : undefined
    );
    const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
    slides = JSON.parse(raw) as AiDraftSlide[];
    if (draftSlidesAreComplete(slides, layoutSpecs)) break;
  }

  return { slides, imageUrls, codeBlocks };
}

// 템플릿의 "모든 구성"을 원문으로 채운다. 내용에 맞지 않는 구성은 AI가 건너뛰고,
// 필요하면 같은 구성(예: 개념 설명)을 여러 장 쓸 수 있다. 샘플 문구는 남기지 않는다.
export interface ShowcaseSlideSpecInput {
  key: string;
  label: string;
  slots: { sample: string; maxChars: number }[];
}

export async function generateShowcaseDeckDraft(
  rawContent: string,
  specs: ShowcaseSlideSpecInput[],
  classId?: string,
  approvedOutline?: SlideOutlinePlan
): Promise<{ key: string; texts: string[]; images?: number[]; code?: number[] }[]> {
  const { replaced: withoutImages } = extractImagePlaceholders(rawContent);
  const { replaced } = extractCodePlaceholders(withoutImages);
  const approvedHeadings = (approvedOutline?.slides ?? []).map(s => s.subtitle.trim()).filter(s => s.length > 0);
  const sectionOutline = approvedHeadings.length > 0 ? approvedHeadings : extractSectionOutline(rawContent);

  const specText = specs.map(spec =>
    `- "${spec.key}" (${spec.label}): ` +
    (spec.slots.map((s, i) => `texts[${i}]=샘플「${s.sample.replace(/\n/g, ' / ')}」(최대 ${s.maxChars}자)`).join(', '))
  ).join('\n');
  const sectionBlock = sectionOutline.length > 0 ? `\n[원문 섹션 구조]\n${sectionOutline.join('\n')}\n` : '';

  const prompt = `이 수업 자료를 선택한 슬라이드 디자인의 구성에 맞춰 16:9 슬라이드로 재구성합니다.

[사용 가능한 구성 — 디자인에 정해진 순서대로 나열]
${specText}
${sectionBlock}
[규칙]
- 위 구성을 순서대로 하나씩 검토하세요. 이 수업 내용에 맞는 구성은 채우고, 맞지 않거나 채울 내용이 원문에 없는 구성은 건너뛰세요(결과에 넣지 마세요).
- 첫 슬라이드는 반드시 "cover", 마지막 슬라이드는 가능하면 마무리 구성(wrapup 등 마지막 구성)으로 하세요.
- 내용이 많은 부분은 같은 구성을 여러 장 반복해서 써도 됩니다(예: 단원별로 "concept" 여러 장). 구성의 순서 흐름은 유지하세요.
- 샘플 문구는 "이런 자리에 이런 종류의 글이 들어간다"는 예시일 뿐입니다. 샘플 내용을 그대로 쓰지 말고 원문 내용으로 바꿔 쓰세요. 단, "KEY POINT"·"Before"·"After"처럼 모든 수업에 공통으로 쓰는 고정 라벨 샘플이면 그대로 두세요. 시간(예: "6분")은 수업 흐름에 맞게 바꾸세요.
- 각 슬라이드의 texts 개수는 그 구성의 texts 개수와 정확히 같아야 하고, 각 글은 최대 글자 수를 넘지 마세요. 빈 문자열은 허용되지 않습니다 — 채울 수 없으면 그 슬라이드를 건너뛰세요.
- 글자 수 제한이 작은 칸(10자 이하)은 말을 중간에서 자르지 말고, 제한 안에서 끝나는 짧은 완결 표현(예: "알고리즘 짜기", "결과 확인")으로 쓰세요.
- 원문에 없는 사실을 지어내지 마세요.
- 원문에 {{IMG:n}}(그림) 또는 {{CODE:n}}(코드) 표시가 있으면, 그 내용이 들어간 슬라이드의 "images"/"code" 배열에 번호(n)를 넣으세요(해당 슬라이드 바로 뒤에 그림·코드 전용 슬라이드가 자동으로 붙습니다). 없으면 빈 배열로 두고, 같은 번호를 두 번 쓰지 마세요. 표시 자체를 texts 안에 쓰지 마세요.

반드시 아래 JSON 배열 형식으로만 응답하세요 (설명 문구 없이 JSON만):
[{"key":"cover","texts":["...","..."],"images":[],"code":[]}, ...]

[원문]
${replaced}`;

  const MAX_ATTEMPTS = 2;
  let picks: { key: string; texts: string[]; images?: number[]; code?: number[] }[] = [];
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const result = await slideDeckDraftAI.generateContent(prompt, classId ? { class_id: classId } : undefined);
    const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
    picks = JSON.parse(raw);
    if (Array.isArray(picks) && picks.length > 0 && picks[0]?.key === 'cover') break;
  }
  return Array.isArray(picks) ? picks : [];
}

// 원문 속 그림 주소와 코드 블록 목록 — generateShowcaseDeckDraft 가 돌려준 images/code 번호가 가리키는 대상
export function extractDraftMedia(rawContent: string): { imageUrls: string[]; codeBlocks: { lang: string; code: string }[] } {
  const { replaced: withoutImages } = extractImagePlaceholders(rawContent);
  const { blocks } = extractCodePlaceholders(withoutImages);
  return { imageUrls: extractImageUrls(rawContent), codeBlocks: blocks };
}

// 레이아웃이 요구하는 texts 슬롯이 모두 실제 내용으로 채워졌는지 검사 (빈 슬롯 재시도 판단용)
function draftSlidesAreComplete(slides: AiDraftSlide[], layoutSpecs: SlideLayoutSpec[]): boolean {
  return slides.every(slide => {
    const spec = layoutSpecs.find(s => s.kind === slide.layout);
    if (!spec) return false;
    if (slide.texts.length < spec.textSlots.length) return false;
    return slide.texts.slice(0, spec.textSlots.length).every(t => t.trim().length > 0);
  });
}

// 슬라이드 기획서: 장마다 내용에 가장 어울리는 화면 배치와 템플릿 구성을 AI가 고른다.
// 내용(제목/문장)은 바꾸지 않고, layout / composition(구성 key) / imageNote만 돌려받는다.
export interface SlidePlanRecommendation {
  layout: 'text' | 'img-left' | 'img-right' | 'screenshot';
  compositionKey: string;
  imageNote: string;
}

export async function recommendSlidePlanDesign(
  slides: { title: string; points: string }[],
  compositions: { key: string; label: string }[],
  classId?: string
): Promise<SlidePlanRecommendation[]> {
  const slideList = slides.map((s, i) => `${i + 1}. 제목: ${s.title}\n   내용: ${s.points.split('\n').filter(Boolean).join(' / ')}`).join('\n');
  const compList = compositions.map(c => `- ${c.key}: ${c.label}`).join('\n');
  const prompt = `발표용 슬라이드 기획서에서 장마다 가장 어울리는 "화면 배치"와 "템플릿 구성"을 고릅니다.

[슬라이드 목록]
${slideList}

[고를 수 있는 화면 배치]
- text: 글만 (이미지 없음)
- img-left: 왼쪽 그림 + 오른쪽 글
- img-right: 왼쪽 글 + 오른쪽 그림
- screenshot: 화면 캡처를 크게

[고를 수 있는 템플릿 구성 (key: 이름)]
${compList}

[규칙]
- 슬라이드 개수(${slides.length}개)와 순서 그대로, 장마다 하나씩 고르세요.
- compositionKey는 위 목록에 있는 key 중에서만 고르세요. 첫 장은 표지/제목에 어울리는 구성, 마지막 장은 마무리에 어울리는 구성을 우선 고려하세요.
- 개념 그림이 도움이 되면 img-left/img-right, 프로그램 화면을 보여줘야 하면 screenshot, 글이면 충분하면 text를 고르세요. 모든 장을 같은 배치로 하지 마세요.
- 이미지가 있는 배치면 imageNote에 "그림에 담을 장면"을 한국어 한 문장으로 쓰세요. text면 빈 문자열.
- 슬라이드의 제목과 내용은 바꾸지 마세요.

반드시 아래 JSON 형식으로만 응답하세요 (다른 텍스트 없이):
{"slides":[{"layout":"text","compositionKey":"...","imageNote":""}]}`;

  const result = await slideDeckDraftAI.generateContent(
    prompt,
    classId ? { class_id: classId } : undefined
  );
  const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
  const parsed = JSON.parse(raw);
  const arr: any[] = Array.isArray(parsed?.slides) ? parsed.slides : [];
  const layouts = ['text', 'img-left', 'img-right', 'screenshot'];
  const keys = new Set(compositions.map(c => c.key));
  return slides.map((_, i) => {
    const r = arr[i] ?? {};
    const layout = layouts.includes(r.layout) ? r.layout : 'text';
    return {
      layout,
      compositionKey: keys.has(r.compositionKey) ? r.compositionKey : '',
      imageNote: layout !== 'text' && typeof r.imageNote === 'string' ? r.imageNote.trim() : '',
    };
  });
}

// 학교 서식의 칸 이름표를 계획서 항목과 짝지어 추천한다.
// AI에는 "칸 이름표"와 "계획서 항목 이름"만 보낸다. 계획서 본문·학생·강사 정보는 보내지 않는다.
export async function suggestFormMapping(
  slots: { id: string; label: string }[],
  items: { id: string; label: string }[],
): Promise<Record<string, string>> {
  const itemIds = new Set(items.map(i => i.id));
  const prompt = `학교 수업 서식의 칸 이름표를, 수업 계획서 항목과 짝지어 주세요.

[계획서 항목] (id: 이름)
${items.map(i => `${i.id}: ${i.label}`).join('\n')}

[서식 칸 이름표] (번호: 이름)
${slots.map((s, i) => `${i}: ${s.label}`).join('\n')}

규칙:
- 각 이름표 뜻에 가장 맞는 항목 id 하나를 고르세요. 확실하지 않거나 맞는 항목이 없으면 null.
- 서명, 확인란, 날짜 도장, 개인정보(주민번호·계좌·연락처) 칸은 반드시 null.
- 반드시 JSON 객체로만 답하세요. 키는 이름표 번호(문자열), 값은 항목 id 또는 null.
예: {"0":"title","1":null}`;
  const result = await formMapAI.generateContent(prompt);
  const raw = result.response.text().trim().replace(/```json?\n?/g, '').replace(/```/g, '').trim();
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const out: Record<string, string> = {};
  slots.forEach((s, i) => {
    const v = parsed[String(i)];
    if (typeof v === 'string' && itemIds.has(v)) out[s.id] = v;
  });
  return out;
}
