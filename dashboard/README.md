# Decepticon Blue Cell Web Console

보안 개요에서 이벤트 추이와 센서 상태를 확인하고 사건명을 클릭해 담당 부서, 상태, 조사 메모를 저장한다. 사건 조사 메뉴에서 상태별로 필터링하고 사건 상세에서 저장된 이력을 TXT로 내보낼 수 있다. 자동 차단이나 AI 조사 기능은 없다.

- `GET /api/cases`: 브라우저 작업공간별 최근 500건. `POST /api/cases`: `X-Blue-Console: 1`, JSON `{incident, owner, status, note}`. 사건 키는 `demo:` 또는 `live:`와 고유 ID의 조합이며 재사용하지 않는다. 로컬 D1 `case_updates`에 저장한다. 30일 쿠키는 작업공간 구분용이며 계정 인증이 아니다. 쿠키 삭제나 만료 시 이전 기록에 접근할 수 없다. 기록 자체는 자동 삭제되지 않는다.
- `/api/metrics`의 선택 필드 `sensors`는 `{name, lastSeen, count}` 배열(마지막 수신 Unix ms, 이벤트 수), `traffic`은 기간별 균등 간격 `[전체 건수, 의심 건수]` 배열이다. 마지막 수신 시각이 스냅샷보다 2분 넘게 앞서면 확인 필요로 표시한다. AutoBot 원본 API가 아니라 이 형식으로 요약한 별도 수집기가 필요하다.
- 운영 전 인증, 조직별 권한, 보존 기간 및 삭제 정책을 먼저 마련한다. 미리보기에는 모의 자료만 입력한다.

[GitHub](https://github.com/kim-hyun1991/Decepticon/tree/main/dashboard) · 한국어 읽기 전용 운영 대시보드. 기존 런타임과 독립적이며 컨테이너를 실행하거나 제어하지 않는다. Hono + Vite + Cloudflare Pages용으로 빌드하며 운영 배포 및 공개 운영 URL은 아직 없다.

## 학교 보안 관제

대응 체크리스트에서 등급 카드를 눌러 경보를 필터링하고, 목록에서 사건을 선택해 대응 안내를 확인한다. 체크 결과는 새로고침하면 사라지므로 필요하면 인계 메모를 내려받아 학교 승인 저장소에만 보관한다. 자동 조치나 공격 실행, 자체 탐지 기능은 없다. 심각도는 수집기가 지정하며 목록은 심각도순, 동일 등급에서는 최신순이다.

기존 지표 JSON에 `incidents` 배열(최대 200개)을 추가한다. 생략하면 미연결, 빈 배열은 수신 경보 없음으로 표시한다. 학교 안전을 보증하는 표시는 아니다. 예시 항목:

```json
{"id":"evt-14","time":1798631800000,"zone":"lab","kind":"malware","severity":"critical"}
```

- id: 고유한 비식별 사건 코드(영숫자, 하이픈, 밑줄 1~40자). 학생·교직원 이름, 학번, 주소 등 개인정보를 사용하지 않는다. time: 발생 시각 Unix 밀리초.
- zone: admin, classroom, lab, staff, cloud. kind: malware, sharing, login, mail, backup. severity: critical, high, medium.

## 실행과 사용

Node.js 22, Linux 환경에서 저장소 루트 기준:

```sh
cd dashboard
npm ci
npm test
npx wrangler d1 migrations apply blue-cell-cases --local
npm run build
npx wrangler pages dev dist --ip 127.0.0.1 --port 3000
```

- `GET http://127.0.0.1:3000/`에서 기간을 선택하고 차트 범례로 항목을 전환한다. 컨테이너 상태별 조회, 이벤트 검색, 주의·오류 확인, 모델별 집계, 리소스 CSV 다운로드를 지원한다. 갱신 주기는 현재 탭에서만 적용한다.
- `GET /api/health`: 대시보드 API 상태. 시스템 검증 메뉴는 대시보드와 지표 응답만 확인하며 개별 서비스의 기능 검증이 아니다.
- `GET /api/metrics?hours=1`: 1(기본), 6, 24시간. `mode`가 `demo`면 합성 예시, `live`면 외부 수집기 응답이다. 지표 이력은 수집기가 제공하고 조사 메모만 D1에 저장한다.

## 실제 지표 연결

현재 로그인 기능은 없다. 실제 지표 연결 전에 사이트와 API 모두에 접근 제한을 적용하고 개인정보·비밀정보가 제거된 운영 요약만 사용한다. 공개 미리보기에는 실제 지표를 연결하지 않는다.

별도 HTTPS 수집기의 읽기 전용 GET 주소를 `METRICS_URL`로, 필요한 경우 Bearer 토큰을 `METRICS_TOKEN`으로 서버에 설정한다. 로컬은 `dashboard/.dev.vars`, 운영은 플랫폼 비밀 설정을 사용한다. 두 설정이 모두 없으면 데모 모드다. 주소에 `hours` 쿼리가 추가된다. 5초 제한, 응답 형식 오류 및 수집 시각 차이가 120초를 넘으면 502를 반환한다. 데모로 자동 전환하지 않는다.

응답 JSON 예시 (`at`은 실제 수집 시각의 Unix 밀리초로 대체):

```json
{
  "at": 1798632000000,
  "samples": [[30,55,42,100],[35,56,42,110]],
  "services": [["web","ok",10,20,"3일"]],
  "events": [[2,"info","상태 확인 완료","web"]],
  "models": [["Model A",1200,0.1,230]]
}
```

- samples: 요청 기간 시작부터 at까지 균등 간격, 과거순 2~361개. CPU·메모리·디스크 백분율, 네트워크 Mbps.
- services: 이름, ok/warn/down, CPU %, 메모리 %, 가동 시간. 1~100개.
- events: 경과 분, info/warn/error, 요약, 출처. 최신순 최대 200개.
- models: 모델명, 토큰 수, USD 비용, 응답 시간(ms). 선택 사항.

다음 단계: 조직의 지표 수집기에서 위 응답을 제공하고 비공개 환경에서 원본과 대조한다. 호스트 수집기 자체, 장기 보관, 외부 알림 발송, GitHub CI 연동은 미구현이다.
