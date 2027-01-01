import {menuMeta,intentLabel} from './menu-intent.js';
// One navigation leaf per permission. Former tab links stay searchable.
export const catalog = [
  {workspace:'import',group:'수입차 배차·출고',tasks:[
    {label:'업무 준비',items:[
      {"id":"dashboard","hash":"#/dashboard","icon":"dashboard","label":"수입차 대시보드","description":"오늘의 운송량과 미배차 건수를 확인합니다.","keywords":"수입차 운영 수입차 운영 대시보드 수입차 운영 대시보드"},
      {"id":"mail-flags","hash":"#/mail-flags","icon":"board","label":"메일 특이사항","description":"확인한 운송 변경과 마감 참고사항을 조회합니다.","keywords":"수입차 운영 메일 특이사항 메일 특이사항 배차 메일"},
      {"id":"dispatch-reference","hash":"#/dispatch-reference","icon":"board","label":"순번표·배차 기준","description":"고정차량 순번표와 권역별 배정 조건을 확인합니다.","keywords":"수입차 운영 배차 참고자료 배차 참고자료 고정차량 참고자료"},
    ]},
    {label:'오더와 배차',items:[
      {"id":"delivery-schedule","hash":"#/delivery-schedule","icon":"calendar","label":"배송 예정 정보","description":"BYD 예정표와 테슬라 익일 출고 목록을 배차판과 대조합니다.","keywords":"수입차 출고 예정 정보 배송 예정 미확정 익일 물량 검수 PH선광 BYD 테슬라"},
      {"id":"board","hash":"#/board","icon":"board","label":"배차판","description":"배차 등록과 수정, 미출고·중복 점검, 고객사와 기사 안내를 진행합니다.","keywords":"수입차 운영 배차판·편성 배차판 미출고 출고 조회 PLS PH선광 SONA 긴급 문자 뷰익 GM 중복 점검 고객사 안내 가용 기사 배차 편집 업로드 운송 이력 조회"},
      {"id":"formation","hash":"#/formation?tab=packing","icon":"route","label":"배차 편성","description":"가용 장비와 기사를 확인하고 동선별로 편성한 뒤 초안을 검토합니다.","keywords":"수입차 운영 배차판·편성 배차 편성 동선별 가배차 초안 검토 확정"},
      {"id":"partner-orders","hash":"#/partner-orders","icon":"truck","label":"협력사 오더","description":"업체별 전달·회신·배차팀 확인 건을 조회합니다.","keywords":"수입차 운영 협력사 오더 관리 협력사 오더 관리"},
    ]},
    {label:'별도 운송',items:[
      {"id":"lotte-board","hash":"#/lotte-board","icon":"truck","label":"롯데렌터카 상행","description":"경부선 상행 중심의 월별 물량을 출발일·도착일과 계산서 기준일로 구분합니다.","keywords":"수입차 운영 롯데렌터카 상행 배차 롯데렌터카 상행 배차"},
      {"id":"port-import","hash":"#/port-import","icon":"calendar","label":"입항차 보세운송","description":"PLS·PH선광의 별도 운송 일정과 실제 완료 물량을 관리합니다.","keywords":"수입차 운영 입항차 보세운송 입항차 보세운송"},
    ]},
    {label:'이력과 실적',items:[
      {"id":"monthly-history","hash":"#/monthly-history","icon":"calendar","label":"과거 배차 이력 등록","description":"과거 배차판 엑셀을 대조하고 누락된 운송을 등록합니다.","keywords":"수입차 운영 운송이력·분석 월별 운송이력"},
      {"id":"load-efficiency","hash":"#/load-efficiency","icon":"chart","label":"장비별 적재 효율","description":"장비 정원별 실적과 2대 적재 장비의 활용 가능 구간을 봅니다.","keywords":"수입차 운영 운송이력·분석 적재 대수별 운영 효율"},
    ]},
  ]},
  {workspace:'commercial',group:'상용트럭',tasks:[
    {label:'상용트럭 운송',items:[
      {"id":"commercial-trucks","hash":"#/commercial-trucks","icon":"truck","label":"벤츠 트럭","description":"벤츠 상용트럭의 입항부터 도착까지 단계별 진행을 확인합니다.","keywords":"상용트럭 운영 상용트럭 운송 Mercedes-Benz 트럭 상용트럭 바코드 도착 보고"},
      {"id":"commercial-volvo","hash":"#/commercial-volvo","icon":"truck","label":"볼보 트럭","description":"볼보 상용트럭의 운송 단계와 완료 내역을 확인합니다.","keywords":"상용트럭 운영 상용트럭 운송 Volvo 트럭"},
    ]},
  ]},
  {workspace:'kgm',group:'KGM',tasks:[
    {label:'KGM 내수',items:[
      {"id":"kgm-import","hash":"#/kgm-import","icon":"upload","label":"배차표 불러오기","description":"구글시트 붙여넣기 또는 엑셀 업로드로 저녁·주간 배차를 비교합니다.","keywords":"KGM 운영 KGM 배차 관리 배차표 불러오기"},
      {"id":"kgm-resources","hash":"#/kgm-resources","icon":"truck","label":"KGM 가용 기사·차량","description":"KGM 배차에 쓸 기사와 차량을 확인합니다.","keywords":"KGM 운영 KGM 배차 관리 가용 기사·차량"},
      {"id":"kgm","hash":"#/kgm","icon":"board","label":"KGM 배차판","description":"운송일별 배차와 배송 진행 상태를 확인합니다.","keywords":"KGM 운영 KGM 배차 관리 KGM 전용 배차판"},
      {"id":"kgm-notify","hash":"#/kgm-notify","icon":"link","label":"KGM 고객 안내","description":"배차 확정과 출발 안내의 수신처 및 발송 상태를 확인합니다.","keywords":"KGM 운영 KGM 배차 관리 고객 안내"},
    ]},
    {label:'KGM 수출',items:[
      {"id":"port-export","hash":"#/port-export","icon":"calendar","label":"수출운송 관리","description":"수출차의 운송 일정·항차·완료 대수를 관리합니다.","keywords":"KGM 운영 KGM 수출운송 KGM 수출운송"},
    ]},
  ]},
  {workspace:'forwarding',group:'포워딩',tasks:[
    {label:'접수와 운송',items:[
      {"id":"forwarding","hash":"#/forwarding","icon":"dashboard","label":"포워딩 현황","description":"포워딩 오더와 업무 진행 현황을 한눈에 봅니다.","keywords":"포워딩 운영 포워딩·컨테이너 관리 업무현황"},
      {"id":"forwarding-orders","hash":"#/forwarding-orders","icon":"board","label":"오더 접수","description":"고객 오더와 선적 정보를 접수하고 수정합니다.","keywords":"포워딩 운영 포워딩·컨테이너 관리 오더 관리"},
      {"id":"forwarding-containers","hash":"#/forwarding-containers","icon":"truck","label":"컨테이너 운송","description":"오더별 컨테이너 운송 구간과 진행 사항을 관리합니다.","keywords":"포워딩 운영 포워딩·컨테이너 관리 컨테이너 운송 주선"},
    ]},
    {label:'비용과 정산',items:[
      {"id":"forwarding-advances","hash":"#/forwarding-advances","icon":"chart","label":"대납금 관리","description":"대신 지급한 비용과 회수 내역을 확인합니다.","keywords":"포워딩 운영 포워딩·컨테이너 관리 대납금 관리"},
      {"id":"forwarding-settlement","hash":"#/forwarding-settlement","icon":"chart","label":"포워딩 정산","description":"포워딩 오더별 매출과 매입을 정리합니다.","keywords":"포워딩 운영 포워딩·컨테이너 관리 매출·매입 정산"},
    ]},
  ]},
  {workspace:'fleet',group:'기사·차량',tasks:[
    {label:'기사와 근무',items:[
      {"id":"drivers","hash":"#/drivers","icon":"users","label":"기사 관리","description":"기사 정보와 자격을 관리하고 기사 전체 문자를 엽니다.","keywords":"공통 차량·기사 관리 기사·스케줄 기사 관리 전체 문자 긴급 문자 연락처 기사 관리·평가"},
      {"id":"schedule","hash":"#/schedule","icon":"calendar","label":"출근·휴무 일정","description":"출근·휴무와 권역별 우선 배정 장비를 확인합니다.","keywords":"공통 차량·기사 관리 기사·스케줄 기사 스케줄 가용 차량·스케줄"},
      {"id":"evaluation","hash":"#/evaluation","icon":"chart","label":"기사 평가","description":"월별 또는 지정 기간의 지표와 등급을 확인합니다.","keywords":"공통 차량·기사 관리 기사·스케줄 기사 평가 기사 관리·평가"},
    ]},
    {label:'장비와 가용 현황',items:[
      {"id":"equipment","hash":"#/equipment","icon":"truck","label":"운송장비 관리","description":"운송장비·등록원부·승무 이력, 대관업무와 구청 점검용 계약 현황을 관리합니다.","keywords":"공통 차량·기사 관리 운송·상품차량 운송차량 구청 점검 등록원부 장비대장"},
      {"id":"fleet","hash":"#/fleet","icon":"truck","label":"통합 가용 차량","description":"부서별로 배차 가능한 기사와 장비 조합을 찾습니다.","keywords":"공통 차량·기사 관리 기사·스케줄 통합 가용 차량 선택 가용 차량·스케줄"},
    ]},
    {label:'상품차와 운송 권역',items:[
      {"id":"products","hash":"#/products","icon":"car","label":"상품차 제원","description":"운송할 상품차의 브랜드·대표 모델과 제원을 확인합니다.","keywords":"공통 차량·기사 관리 운송·상품차량 상품차량 차종 모델"},
      {"id":"destination-regions","hash":"#/destination-regions","icon":"route","label":"도착지 권역표","description":"도착지의 권역을 지정해 배차판과 고객 조회에 반영합니다.","keywords":"수입차 운영 고객 안내·배송 문자 도착지·권역 전환표"},
    ]},
  ]},
  {workspace:'notice',group:'고객 안내·현장 앱',tasks:[
    {label:'고객 조회와 문자',items:[
      {"id":"customer-share","hash":"#/customer-share","icon":"link","label":"조회 링크·배송 문자","description":"고객별 조회 링크, 운송 요청 메일 대조, 전시장 배송 문자를 관리합니다.","keywords":"수입차 운영 고객 안내·배송 문자 거래처 배차 안내 전시장 GM 배송 문자 발송 운송 요청 메일 자동 대조 지커"},
      {"id":"notice-monitor","hash":"#/notice-monitor","icon":"chart","label":"배정 문자 현황","description":"브랜드별 배차 마감, 알림, 자동 발송과 전달 결과를 확인합니다.","keywords":"수입차 운영 고객 안내·배송 문자 배정 문자 대시보드"},
    ]},
    {label:'기사 공지',items:[
      {"id":"driver-notices","hash":"#/driver-notices","icon":"mobile","label":"기사 앱 공지","description":"사고 전파와 브랜드별 주의사항을 게시하고 확인 현황을 봅니다.","keywords":"공지·시스템 관리 공지·기사 앱 공지 관리"},
      {"id":"dispatch-advice","hash":"#/dispatch-advice","icon":"route","label":"거점·브랜드 주의사항","description":"거점별 주의사항과 기사 정기 공지를 관리합니다.","keywords":"공지·시스템 관리 공지·기사 앱 거점·브랜드 관리"},
    ]},
    {label:'현장 앱 운영',items:[
      {"id":"agent-app-admin","hash":"#/agent-app-admin","icon":"mobile","label":"주재원 앱·테슬라 검수","description":"테슬라 검수 엑셀을 업로드하고 검수 현황과 위치 반영 결과를 확인합니다.","keywords":"공지·시스템 관리 공지·기사 앱 주재원용 앱 관리 TESLA 주재원용 앱 관리 검차 검수리스트 엑셀 업로드 사진 위치"},
      {"id":"driver-app-admin","hash":"#/driver-app-admin","icon":"mobile","label":"기사 앱 계정","description":"기사별 앱 계정과 차량·배차 연결을 관리합니다.","keywords":"공지·시스템 관리 공지·기사 앱 기사 앱 관리"},
      {"id":"mobile","hash":"#/mobile","icon":"mobile","label":"모바일 접속 안내","description":"기사·주재원·고객의 모바일 화면으로 이동합니다.","keywords":"공지·시스템 관리 공지·기사 앱 현장 모바일"},
    ]},
  ]},
  {workspace:'safety',group:'안전·사고',tasks:[
    {label:'점검과 서류',items:[
      {"id":"safety","hash":"#/safety","icon":"shield","label":"안전점검·만료 일정","description":"차량 점검 및 보험·검사·면허의 갱신 일정을 확인합니다.","keywords":"공통 안전관리 안전점검·만료 일정 안전점검 차량 점검·안전계획서 보험 검사 만료 면허 서류"},
      {"id":"vehicle-safety","hash":"#/vehicle-safety","icon":"shield","label":"일일·분기 점검과 계획서","description":"점검 결과를 검토하고 관리자 안전작업계획서를 작성합니다.","keywords":"공통 안전관리 안전점검·만료 일정 일일·분기 점검 결과 차량 점검·안전계획서 안전작업계획서 작성"},
      {"id":"driver-safety","hash":"#/driver-safety","icon":"truck","label":"고객사 장비조사","description":"기사 앱에서 제출한 점검·고장·사진을 검토합니다.","keywords":"공통 안전관리 안전점검·만료 일정 기존 고객사 장비조사"},
    ]},
    {label:'교육과 사고 처리',items:[
      {"id":"safety-training","hash":"#/safety-training","icon":"calendar","label":"안전교육","description":"교육 일정, 참석 확인, 사진과 교육 자료를 관리합니다.","keywords":"공통 안전관리 안전교육·사고 안전교육·자료"},
      {"id":"incidents","hash":"#/incidents","icon":"alert","label":"사고·클레임","description":"사고와 고객 클레임을 접수하고 처리 경과를 기록합니다.","keywords":"공통 안전관리 안전교육·사고 사고·클레임"},
    ]},
  ]},
  {workspace:'rates',group:'정산·마감',tasks:[
    {label:'거래처 등록',items:[
      {"id":"sale-parties","hash":"#/sale-parties","icon":"users","label":"매출 거래처","description":"사업자를 등록하고 배차판의 거래처명을 연결합니다.","keywords":"정산·마감 거래처 관리 매출 거래처"},
      {"id":"purchase-parties","hash":"#/purchase-parties","icon":"users","label":"매입 거래처","description":"운송회사와 개인사업자를 등록하고 소속 기사를 연결합니다.","keywords":"정산·마감 거래처 관리 매입 거래처"},
    ]},
    {label:'운송 단가',items:[
      {"id":"sale-rates","hash":"#/sale-rates","icon":"chart","label":"매출 단가표","description":"거래처에 청구할 구간별 단가를 확인합니다.","keywords":"정산·마감 운송 단가표 매출 단가표"},
      {"id":"purchase-rates","hash":"#/purchase-rates","icon":"chart","label":"매입 단가표","description":"기사·협력업체에 지급할 운송 단가를 확인합니다.","keywords":"정산·마감 운송 단가표 매입 단가표"},
    ]},
    {label:'마감과 자료 확인',items:[
      {"id":"actual-review","hash":"#/actual-review","icon":"board","label":"실운송 검증","description":"운송 기록을 대조하고 담당 기사와 구간을 확인한 뒤 마감합니다.","keywords":"정산 마감 주간 대조 실운송 검증 운송 확인" },
      {"id":"sale-closing","hash":"#/sale-closing","icon":"chart","label":"매출 마감","description":"매출처와 기간을 선택해 운송 건별로 마감합니다.","keywords":"정산·마감 운송 마감 매출 마감"},
      {"id":"purchase-closing","hash":"#/purchase-closing","icon":"chart","label":"매입 마감","description":"기사 또는 소속회사별 지급 대상 건을 확인하고 마감합니다.","keywords":"정산·마감 운송 마감 매입 마감"},
      {"id":"port-closing","hash":"#/port-closing","icon":"chart","label":"보세·수출운송 마감","description":"별도 운송 건의 매출과 매입을 개별 마감하고 주간 실적을 조회합니다.","keywords":"정산·마감 운송 마감 보세·수출운송 마감"},
      {"id":"division-results","hash":"#/division-results","icon":"chart","label":"부서별 실적·계획","description":"2026년 부서별 실적과 수입차 전표를 대조하고 2027년 사업계획을 수립합니다.","keywords":"정산 마감 연간 월별 손익 전사 전표 수입차 매입 매출 인건비"},
      {"id":"profit","hash":"#/profit","icon":"chart","label":"월별 손익·사업계획","description":"월별 손익과 분기·연간 계획 및 예상 실적을 비교합니다.","keywords":"정산 마감 회의자료 PPT"},
      {"id":"settlement","hash":"#/settlement","icon":"chart","label":"정산 자료","description":"정산·마감 현황과 재무용 자료를 확인합니다.","keywords":"정산·마감 운송 단가표 정산 자료"},
    ]},
  ]},
  {workspace:'office',group:'경영·시스템',tasks:[
    {label:'경영 현황',items:[
      {"id":"executive","hash":"#/executive","icon":"chart","label":"경영진 대시보드","description":"운송·손익·장비와 사업계획 목표를 확인합니다.","keywords":"경영 관리 경영진 대시보드 경영진 대시보드"},
    ]},
    {label:'자동화 운영',items:[
      {"id":"ops-dashboard","hash":"#/ops-dashboard","icon":"chart","label":"자동화 운영 현황","description":"배차 대조, 출고자료, 문자 알림 및 장애 복구를 점검합니다.","keywords":"경영·시스템 자동화 운영 현황 장애 감시 복구 이력 알림"},
    ]},
    {label:'계정과 권한',items:[
      {"id":"staff-accounts","hash":"#/staff-accounts","icon":"users","label":"직원 계정·권한","description":"휴대폰 아이디와 임시 비밀번호 발급, 권한과 사용 상태를 관리합니다.","keywords":"공지·시스템 관리 직원 계정 관리 직원 계정 관리"},
      {"id":"partner-accounts","hash":"#/partner-accounts","icon":"lock","label":"협력사 계정","description":"협력사를 추가하고 업체별 계정과 소속 기사·운송차량을 확인합니다.","keywords":"수입차 운영 협력사 계정 관리 협력사 계정 관리"},
      {"id":"truck-accounts","hash":"#/truck-accounts","icon":"lock","label":"상용트럭 고객 계정","description":"볼보·벤츠 트럭의 고객 담당자 등록, 계정 중지와 로그인 링크를 관리합니다.","keywords":"상용트럭 운영 담당자 계정 관리 담당자 계정 관리"},
    ]},
    {label:'환경 설정',items:[
      {"id":"settings","hash":"#/settings","icon":"settings","label":"설정·연동","description":"구글시트 연결과 운영 기준값을 관리합니다.","keywords":"공지·시스템 관리 설정·관리 설정·연동 구글시트"},
      {"id":"admin","hash":"#/admin","icon":"lock","label":"관리자 도구","description":"관리자 전용 계정 및 시스템 관리 도구를 엽니다.","keywords":"공지·시스템 관리 설정·관리 관리자 페이지"},
    ]},
  ]},
];

export const tabLinks = [
  {
    "label": "운송 이력 조회",
    "id": "board",
    "hash": "#/board?view=period"
  },
  {
    "label": "운송 요청 메일 자동 대조",
    "id": "customer-share",
    "hash": "#/customer-share?tab=zmail"
  },
  {
    "label": "배송 문자 발송",
    "id": "customer-share",
    "hash": "#/customer-share?tab=showrooms"
  },
  {
    "label": "GM 전시장 문자 안내",
    "id": "customer-share",
    "hash": "#/customer-share?tab=showrooms&brand=GM"
  },
  {
    "label": "만료 일정·기사 서류",
    "id": "safety",
    "hash": "#/safety?tab=calendar"
  },
  {
    "label": "관리자 안전작업계획서",
    "id": "vehicle-safety",
    "hash": "#/vehicle-safety?plans=1"
  }
];
// Keep the original formation shortcut paused unless explicitly selected.
for(const group of catalog)for(const task of group.tasks)for(const item of task.items){
 const meta=menuMeta.get(item.id);
 if(!meta?.title||!intentLabel(meta.kind))continue;
 item.previousLabel=item.label;
 item.keywords=[item.keywords,item.label].filter(Boolean).join(' ');
 item.kind=meta.kind;item.label=meta.title;
}
const labels=new Map(catalog.flatMap(group=>group.tasks.flatMap(task=>task.items.map(item=>[item.id,item.label]))));
export const menuLabel=id=>labels.get(id);
export function allowedGroups(allowed,legacy=false,formation=false) {
 return catalog.map(group=>{
   const tasks=group.tasks.map(task=>({...task,items:task.items.filter(item=>item.kind&&(item.id!=='formation'||formation)&&allowed(item.id))})).filter(t=>t.items.length);
   return {...group,tasks,items:tasks.flatMap(t=>t.items)};
 }).filter(g=>g.items.length);
}
export function activeTask(groups,page){
 for(const group of groups)for(const task of group.tasks){
   const item=task.items.find(i=>i.id===page);
   if(item)return {group,task,item};
 }
 return null;
}
