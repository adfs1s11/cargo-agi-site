// Each entry keeps the original route so bookmarks and links in notices still work.
const item = (id, label, icon, description, query = '') => ({
  id, label, icon, description, hash: '#/' + id + query,
});
const task = (label, ...items) => ({label, items});
const group = (workspace, group, ...tasks) => ({workspace, group, tasks});

export const catalog = [
  group('executive','경영 관리',task('경영진 대시보드',item('executive','경영진 대시보드','chart','운송·손익·장비와 사업계획 목표를 확인합니다.'))),
  group('import', '수입차 운영',
    task('수입차 운영 대시보드', item('dashboard','수입차 운영 대시보드','dashboard','오늘의 운송량과 미배차 건수를 확인합니다.')),
    task('배차판·편성',
      item('board','배차판','board','배차 리스트와 회전별 편성 묶음, 가용 기사를 확인합니다.'),
      item('board','운송 이력 조회','calendar','기간별 배차를 브랜드·권역·도착지별로 조회하고 엑셀로 내려받습니다.','?view=period'),
      item('formation','배차 편성','route','가배차와 기사 추천을 검토하고 회전별 편성을 확정합니다.','?tab=packing')),
    task('롯데렌터카 상행 배차',item('lotte-board','롯데렌터카 상행 배차','truck','경부선 상행 중심의 월별 물량을 출발일·도착일과 계산서 기준일로 구분합니다.')),
    task('협력사 오더 관리',item('partner-orders','협력사 오더 관리','truck','업체별 전달·회신·배차팀 확인 건을 조회합니다.')),
    task('협력사 계정 관리',item('partner-accounts','협력사 계정 관리','lock','협력사를 추가하고 업체별 계정과 소속 기사·운송차량을 확인합니다.')),
    task('메일 특이사항',item('mail-flags','메일 특이사항','board','확인한 운송 변경과 마감 참고사항을 조회합니다.')),
    task('배차 참고자료',item('dispatch-reference','배차 참고자료','board','고정차량 순번표와 권역별 배정 조건을 확인합니다.')),
    task('고객 안내·배송 문자',
      item('notice-monitor','배정 문자 대시보드','chart','브랜드별 배차 마감, 알림, 자동 발송과 전달 결과를 확인합니다.'),
      item('customer-share','거래처 배차 안내','link','고객사·딜러 조회 링크를 관리하고 브랜드별 배송 문자 대상과 문안을 검토합니다.'),
      item('customer-share','운송 요청 메일 자동 대조','link','지커 요청서의 하차지·수신처 변경과 누락·취소·회송을 확인합니다.','?tab=zmail'),
      item('customer-share','배송 문자 발송','link','브랜드와 배차 도착지를 연결하고 담당자에게 배정·출발을 안내합니다.','?tab=showrooms'),
      item('customer-share','GM 전시장 문자 안내','link','GM 운영 · GM 배차 도착지 담당자를 지정하고 배정·출발 문자를 보냅니다.','?tab=showrooms&brand=GM'),
      item('destination-regions','도착지·권역 전환표','route','도착지의 권역을 지정해 배차판과 고객 조회에 반영합니다.')),
    task('입항차 보세운송',item('port-import','입항차 보세운송','calendar','PLS·PH선광의 별도 운송 일정과 실제 완료 물량을 관리합니다.')),
    task('운송이력·분석',
      item('monthly-history','월별 운송이력','calendar','과거 배차판 엑셀을 대조하고 누락된 운송을 등록합니다.'),
      item('load-efficiency','적재 대수별 운영 효율','chart','장비 정원별 실적과 2대 적재 장비의 활용 가능 구간을 봅니다.'))),
  group('commercial','상용트럭 운영',
    task('상용트럭 운송',item('commercial-trucks','Mercedes-Benz 트럭','truck','벤츠 상용트럭의 입항부터 도착까지 단계별 진행을 확인합니다.'),
      item('commercial-volvo','Volvo 트럭','truck','볼보 상용트럭의 운송 단계와 완료 내역을 확인합니다.')),
    task('담당자 계정 관리',item('truck-accounts','담당자 계정 관리','lock','볼보·벤츠 트럭의 고객 담당자 등록, 계정 중지와 로그인 링크를 관리합니다.'))),
  group('kgm','KGM 운영',
    task('KGM 수출운송',item('port-export','KGM 수출운송','calendar','수출차의 운송 일정·항차·완료 대수를 관리합니다.')),
    task('KGM 배차 관리',item('kgm','KGM 전용 배차판','board','운송일별 배차와 배송 진행 상태를 확인합니다.'),
      item('kgm-import','배차표 불러오기','upload','구글시트 붙여넣기 또는 엑셀 업로드로 저녁·주간 배차를 비교합니다.'),
      item('kgm-resources','가용 기사·차량','truck','KGM 배차에 쓸 기사와 차량을 확인합니다.'),
      item('kgm-notify','고객 안내','link','배차 확정과 출발 안내의 수신처 및 발송 상태를 확인합니다.'))),
  group('forwarding','포워딩 운영',
    task('포워딩·컨테이너 관리',item('forwarding','업무현황','dashboard','포워딩 오더와 업무 진행 현황을 한눈에 봅니다.'),
      item('forwarding-orders','오더 관리','board','고객 오더와 선적 정보를 접수하고 수정합니다.'),
      item('forwarding-containers','컨테이너 운송 주선','truck','오더별 컨테이너 운송 구간과 진행 사항을 관리합니다.'),
      item('forwarding-settlement','매출·매입 정산','chart','포워딩 오더별 매출과 매입을 정리합니다.'),
      item('forwarding-advances','대납금 관리','chart','대신 지급한 비용과 회수 내역을 확인합니다.'))),
  group('rates','정산·마감',
    task('거래처 관리',item('sale-parties','매출 거래처','users','사업자 정보 등록 · 배차판 거래처명 연결'),
      item('purchase-parties','매입 거래처','users','운송회사·개인사업자 등록 · 소속 기사 연결')),
    task('운송 마감',item('port-closing','보세·수출운송 마감','chart','별도 운송 건의 매출과 매입을 개별 마감하고 주간 실적을 조회합니다.'),
      item('sale-closing','매출 마감','chart','매출처와 기간을 선택해 운송 건별로 마감합니다.'),
      item('purchase-closing','매입 마감','chart','기사 또는 소속회사별 지급 대상 건을 확인하고 마감합니다.')),
    task('운송 단가표',item('sale-rates','매출 단가표','chart','거래처에 청구할 구간별 단가를 확인합니다.'),
      item('purchase-rates','매입 단가표','chart','기사·협력업체에 지급할 운송 단가를 확인합니다.'),
      item('settlement','정산 자료','chart','정산·마감 현황과 재무용 자료를 확인합니다.'))),
  group('fleet','공통 차량·기사 관리',
    task('기사·스케줄',item('drivers','기사 관리','users','기사의 연락처, 자격, 용차 구분과 소속을 관리합니다.'),
      item('evaluation','기사 평가','chart','월별 또는 지정 기간의 지표와 등급을 확인합니다.'),
      item('fleet','통합 가용 차량 선택','truck','부서별로 배차 가능한 기사와 장비 조합을 찾습니다.'),
      item('schedule','기사 스케줄','calendar','출근·휴무와 권역별 우선 배정 장비를 확인합니다.')),
    task('운송·상품차량',item('equipment','운송차량','truck','운송장비·등록원부·승무 이력, 대관업무와 구청 점검용 계약 현황을 관리합니다.'),
      item('products','상품차량','car','운송할 상품차의 브랜드·대표 모델과 제원을 확인합니다.'))),
  group('safety','공통 안전관리',
    task('안전점검·만료 일정',item('safety','안전점검','shield','차량별 점검 현황과 보완이 필요한 장비를 찾습니다.'),
      item('safety','만료 일정·기사 서류','calendar','보험·검사·면허 갱신과 제출 서류를 확인합니다.','?tab=calendar'),
      item('vehicle-safety','일일·분기 점검 결과','shield','기사 셀프점검을 확인하고 장비 담당자가 정기점검을 입력해 분기 결과를 취합합니다.'),
      item('vehicle-safety','관리자 안전작업계획서','shield','등록된 차량·기사 정보로 계획서를 작성하고 엑셀을 내려받습니다.','?plans=1'),
      item('driver-safety','기존 고객사 장비조사','truck','기사 앱에서 제출한 점검·고장·사진을 검토합니다.')),
    task('안전교육·사고',item('safety-training','안전교육·자료','calendar','교육 일정, 참석 확인, 사진과 교육 자료를 관리합니다.'),
      item('incidents','사고·클레임','alert','사고와 고객 클레임을 접수하고 처리 경과를 기록합니다.'))),
  group('office','공지·시스템 관리',
    task('공지·기사 앱',item('driver-notices','공지 관리','mobile','사고 전파와 브랜드별 주의사항을 게시하고 확인 현황을 봅니다.'),
      item('dispatch-advice','거점·브랜드 관리','route','거점별 주의사항과 기사 정기 공지를 관리합니다.'),
      item('agent-app-admin','주재원용 앱 관리','mobile','테슬라 검수 엑셀을 업로드하고 검수 현황과 위치 반영 결과를 확인합니다.'),
      item('driver-app-admin','기사 앱 관리','mobile','기사별 앱 계정과 차량·배차 연결을 관리합니다.'),
      item('mobile','현장 모바일','mobile','기사·주재원·고객의 모바일 화면으로 이동합니다.')),
    task('직원 계정 관리',item('staff-accounts','직원 계정 관리','users','휴대폰 아이디와 임시 비밀번호 발급, 권한과 사용 상태를 관리합니다.')),
    task('설정·관리',item('settings','설정·연동','settings','구글시트 연결과 운영 기준값을 관리합니다.'),
      item('admin','관리자 페이지','lock','관리자 전용 계정 및 시스템 관리 도구를 엽니다.'))),
];

export function allowedGroups(allowed, showPlanned) {
  return catalog.map(group => {
    const tasks = group.tasks.map(task => ({...task, items:task.items.filter(item => allowed(item.id))}))
      .filter(task => task.items.length);
    return {...group, tasks, items:tasks.flatMap(task => task.items)};
  }).filter(group => group.items.length || (group.planned && showPlanned));
}

export function activeTask(groups, page, params = new URLSearchParams()) {
  for (const group of groups) {
    const task = group.tasks.find(task => task.items.some(item => item.id === page));
    if (task) {
      const candidates = task.items.filter(item => item.id === page);
      const match = candidates.slice().sort((a,b)=>new URLSearchParams(b.hash.split("?")[1]).size-new URLSearchParams(a.hash.split("?")[1]).size).find(item => {
        const query = item.hash.split('?')[1];
        return query && [...new URLSearchParams(query)].every(([key,value]) => params.get(key) === value);
      });
      return {group, task, item:match || candidates[0]};
    }
  }
  return null;
}
