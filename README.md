# ✈ Above Me — 지금 내 머리 위 비행기

전 세계 또는 **내 주변 하늘의 비행기를 실시간으로** 보여주는 레이더 스타일 웹앱입니다.
어두운 지도 위에서 비행기 아이콘이 진행 방향대로 회전한 채 부드럽게 움직이고,
**"내 머리 위" 모드**에서는 브라우저 위치를 기준으로 반경 N km 안의 비행기를 가까운 순서로 보여줍니다.

![내 머리 위 모드](docs/screenshot-local.jpg)

| 하늘 시점 레이더 | 전 세계 모드 |
|---|---|
| ![하늘 시점](docs/screenshot-sky.jpg) | ![전 세계](docs/screenshot-world.jpg) |

<p align="center"><img src="docs/screenshot-mobile.jpg" alt="모바일 화면 (지도 / 하늘 시점)" width="560"></p>

> 스크린샷은 **Mock 데이터**와 **내장 오프라인 지도**(Natural Earth)로 찍었습니다.
> 실제 실행 시 기본 지도는 OpenFreeMap Dark(Dark Matter 스타일)이 표시됩니다.

---

## 기능

**MVP**
- 비행기 아이콘을 진행 방향(`true_track`)대로 회전, 고도에 따라 색상 그라데이션(호박 → 노랑 → 초록 → 시안 → 파랑 → 보라), 은은한 글로우
- 업데이트 사이에는 속도·방향으로 위치를 추정(**dead reckoning**)하고, 새 데이터가 오면 2.5초에 걸쳐 부드럽게 보정 → 끊김·순간이동 없음
- 비행기 클릭 시 콜사인, 출발 국가, 고도(m/ft), 속도(km/h·kt), 상승/하강 여부, 스쿽, 기체 분류 등 + **최근 지나온 경로** (OpenSky `/tracks` + 브라우저가 모은 항적)
- **내 머리 위 모드**: 위치 권한으로 내 위치를 받아 반경(5~200 km, 조절 가능) 안의 비행기만 표시, 가까운 순 목록
  - 위치 권한 거부·실패·HTTPS 아님 → **서울(시청)** 로 대체, "지도에서 지정"으로 직접 고를 수도 있음

**추가 기능**
- 각 비행기가 **내 위치에 가장 가까워지는 예상 시각**과 그때의 거리 (현재 속도·방향 유지 가정)
- 비행기가 반경 안으로 **들어오면 브라우저 알림** (권한이 없으면 화면 안 토스트)
- **하늘 시점 모드**: 누워서 하늘을 올려다본 것처럼 방위각/고도각으로 배치한 원형 레이더 (천정 = 중심, 지평선 = 테두리, 북쪽 위·동쪽 왼쪽 / "지도 방향" 전환 가능)
- **통계 패널**: 보이는 비행기 수, 가장 높이 나는 비행기, 가장 빠른 비행기 (클릭하면 선택)

**성능**
- 지도 위 **Canvas 2D 오버레이** + 색상 버킷별로 글로우까지 미리 그린 스프라이트 → 프레임마다 회전·`drawImage` 만
- 화면 밖 컬링, 자체 Web Mercator 투영(MapLibre `map.project()` 와 0px 오차로 검증), 라벨 겹침 회피
- 전 세계 모드는 **비행기가 0.3px 이상 움직일 때만 다시 그림** (줌 2에서 1만 대: 초당 60회 → 4회)

---

## 빠른 시작

요구 사항: **Node.js 22 이상** (npm 10+)

```bash
npm install
```

### 1) Mock 모드 — API 없이 바로 보기

```bash
npm run dev:mock
```

브라우저에서 <http://localhost:5173> 을 엽니다. 모의 교통량(동시 비행 약 2,600대)이 시간에 따라 연속적으로 움직입니다.

### 2) 실제 OpenSky 데이터

```bash
cp .env.example .env    # 필요하면 자격 증명 입력 (아래 참고)
npm run dev
```

자격 증명 없이도 **익명**으로 동작합니다(하루 400 크레딧). API 가 막히거나 크레딧이 떨어지면
화면 상단 배너의 **"Mock 데이터로 보기"** 버튼이나 오른쪽 패널의 **데이터: 모의(Mock)** 로 전환할 수 있습니다.

### 3) 프로덕션 실행

```bash
npm run build      # web/dist 생성
npm start          # 서버가 API + 빌드된 프론트를 함께 제공 → http://127.0.0.1:8787
```

- 외부 접속을 허용하려면 `.env` 에 `HOST=0.0.0.0`
- **위치 권한은 HTTPS(또는 localhost)에서만** 동작합니다. 서버 앞에 HTTPS 리버스 프록시(nginx, Caddy 등)를 두세요.
- OpenSky 는 **AWS 등 하이퍼스케일러 IP 를 차단할 수 있다**고 문서에 명시하고 있습니다. 클라우드에 배포했을 때 연결이 안 되면 이것이 원인일 수 있습니다.

### 그 밖의 스크립트

| 명령 | 설명 |
|---|---|
| `npm test` | 단위·통합 테스트 (`node:test`, 38개) |
| `npm run typecheck` | 서버·프론트 타입 검사 |
| `npm run start:mock` | 빌드 결과를 Mock 모드로 실행 |

URL 파라미터(테스트·공유용): `?source=mock|opensky`, `?mode=local|world`, `?view=sky`, `?lat=37.5&lon=127&radius=30`, `?offline` (내장 지도 강제)

---

## OpenSky 계정·인증 설정

> **2026년 3월 18일부터 아이디/비밀번호(Basic) 인증은 지원되지 않습니다.** OAuth2 *client credentials* 만 사용합니다.

1. <https://opensky-network.org> 에서 계정을 만들고 로그인합니다.
2. [Account 페이지](https://opensky-network.org/my-opensky/account)에서 **API client 를 새로 만들고** `client_id` / `client_secret` 을 확인합니다 (`credentials.json` 으로 내려받을 수도 있음).
3. 둘 중 한 가지 방법으로 서버에 알려줍니다.

```dotenv
# .env  (저장소 루트, git 에 올라가지 않음)
OPENSKY_CLIENT_ID=your-client-id
OPENSKY_CLIENT_SECRET=your-client-secret
# 또는 내려받은 파일 경로
# OPENSKY_CREDENTIALS_FILE=./credentials.json
```

`.env` 와 `credentials.json` 은 `.gitignore` 에 포함되어 있습니다. 비밀값은 **서버 프로세스 안에서만** 쓰이고,
프론트엔드에는 `/api/config` 로 "인증 여부(true/false)"만 전달됩니다.

서버는 토큰을 자동으로 관리합니다: 필요할 때 발급 → 만료(30분) 30초 전 갱신 → API 가 401 을 주면 한 번 재발급 후 재시도.

### 환경 변수

| 변수 | 기본값 | 설명 |
|---|---|---|
| `DATA_SOURCE` | `opensky` | `opensky` 또는 `mock` (`--mock` 플래그와 같음) |
| `ALLOW_SOURCE_OVERRIDE` | `true` | 프론트가 `?source=mock` 으로 소스를 바꾸는 것 허용 |
| `OPENSKY_CLIENT_ID` / `OPENSKY_CLIENT_SECRET` | – | OAuth2 자격 증명 (없으면 익명) |
| `OPENSKY_CREDENTIALS_FILE` | – | `credentials.json` 경로 (`{"clientId","clientSecret"}`) |
| `OPENSKY_DAILY_CREDITS` | 익명 400 / 인증 4000 | 계정 등급 (활동 피더면 8000). 캐시 TTL 자동 조절에 사용 |
| `OPENSKY_EXTENDED` | `true` | `extended=1` 로 기체 분류(category) 요청 |
| `CACHE_TTL_LOCAL_SECONDS` / `CACHE_TTL_GLOBAL_SECONDS` | 자동 | 캐시 TTL 직접 지정 |
| `MOCK_SCALE` | `2.5` | Mock 교통량 배율 (10 이면 약 1만 대 — 성능 테스트용) |
| `PORT` / `HOST` | `8787` / `127.0.0.1` | 서버 주소 |
| `CORS_ORIGINS` | – | 다른 출처에서 API 를 호출할 때만 콤마로 지정 |
| `VITE_CARTO_API_KEY` | – | 있으면 CARTO Dark Matter 베이스맵 사용 |

---

## OpenSky REST API 요약 (공식 문서 확인 결과)

출처: [OpenSky REST API 문서](https://openskynetwork.github.io/opensky-api/rest.html) (2026-11 기준)

**루트 URL** `https://opensky-network.org/api` · **상태 벡터** `GET /states/all`

### 익명 vs 로그인

| | 익명 (IP 단위) | 일반 사용자 | 활동 피더 (월 가동률 ≥30%) | 라이선스 사용자 |
|---|---|---|---|---|
| `/states/*` 크레딧 | 400 / 일 | 4,000 / 일 | 8,000 / 일 | 14,400 / 시간 |
| 시간 해상도 | 10초 | 5초 | 5초 | 5초 |
| 과거 조회 (`time`) | 불가 (무시됨) | 1시간 이내 | 1시간 이내 | 1시간 이내 |

- 크레딧은 `/states/*`, `/tracks/*`, `/flights/*` **세 버킷이 서로 독립**입니다.
- `/states/all` 비용 (bbox 면적 = 위도 범위 × 경도 범위): **≤25 sq° → 1**, 25–100 → 2, 100–400 → 3, **>400 또는 전역 → 4**
- 응답 헤더 `X-Rate-Limit-Remaining` = 남은 크레딧. 소진 시 **HTTP 429** + `X-Rate-Limit-Retry-After-Seconds`.
- 일일 리필이 정확히 몇 시에 일어나는지는 문서에 나와 있지 않습니다.

### 인증 (OAuth2 client credentials)

```bash
curl -X POST "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=client_credentials" -d "client_id=$CLIENT_ID" -d "client_secret=$CLIENT_SECRET"
# → {"access_token": "...", "expires_in": 1800}
curl -H "Authorization: Bearer $TOKEN" "https://opensky-network.org/api/states/all"
```

### bbox 조회

`lamin`, `lomin`, `lamax`, `lomax` **네 개를 모두** 지정합니다(WGS84 십진 도수). 예: 스위스
`/states/all?lamin=45.8389&lomin=5.9962&lamax=47.8229&lomax=10.5226` · 그 밖에 `icao24`(여러 번 가능), `time`, `extended=1`

### 응답 `states[i]` 배열 인덱스

| # | 필드 | 타입 | 설명 |
|---|---|---|---|
| 0 | `icao24` | string | ICAO 24-bit 트랜스폰더 주소 (hex) |
| 1 | `callsign` | string | 콜사인 8자 (null 가능, 뒤 공백 포함) |
| 2 | `origin_country` | string | ICAO 주소로 추정한 국가 |
| 3 | `time_position` | int | 마지막 위치 갱신 시각 (unix s, 15초 내 없으면 null) |
| 4 | `last_contact` | int | 마지막 메시지 수신 시각 |
| 5 | `longitude` | float | 경도 |
| 6 | `latitude` | float | 위도 |
| 7 | `baro_altitude` | float | 기압 고도 (m) |
| 8 | `on_ground` | bool | 지상(surface position report) 여부 |
| 9 | `velocity` | float | 대지 속도 (m/s) |
| 10 | `true_track` | float | 진행 방향 (북=0°, 시계방향) |
| 11 | `vertical_rate` | float | 수직 속도 (m/s, +상승) |
| 12 | `sensors` | int[] | 수신기 ID (센서 필터 없으면 null) |
| 13 | `geo_altitude` | float | 기하(GNSS) 고도 (m) |
| 14 | `squawk` | string | 스쿽 코드 |
| 15 | `spi` | bool | Special Purpose Indicator |
| 16 | `position_source` | int | 0 ADS-B · 1 ASTERIX · 2 MLAT · 3 FLARM |
| 17 | `category` | int | 기체 분류 (`extended=1` 일 때) — 2 경량 · 3 소형 · 4 대형 · 6 초대형 · 8 헬기 … |

경로: `GET /tracks/all?icao24=…&time=0` (**실험적**, 실시간 4크레딧·별도 버킷) → `path[i] = [time, lat, lon, baro_altitude, true_track, on_ground]`

---

## 크레딧을 지키는 방법 (백엔드 캐시)

프론트는 OpenSky 를 직접 부르지 않고 **백엔드 `/api/*` 만** 호출합니다. 서버는:

1. **bbox 를 0.5° 격자에 맞춰 바깥쪽으로 스냅** → 위치가 조금 바뀌어도 같은 캐시 키
2. **신선한 전역 캐시가 있으면** 어떤 bbox 요청이든 거기서 잘라서 응답 (추가 비용 0)
3. 스냅 후 면적이 **100 sq° 를 넘으면 처음부터 전역 조회** (비용 4로 모든 화면이 재사용)
4. 짧은 시간에 **서로 다른 bbox 가 4개째 필요해지면 전역으로 승격** (캐시 우회·크레딧 낭비 방지)
5. 같은 키 동시 요청은 **한 번의 업스트림 호출로 합치고**, 업스트림 호출 간 **최소 2초 간격**
6. TTL 은 인증 여부에 따라 정하고, **남은 크레딧이 25% 미만이면 ×2, 10% 미만이면 ×4**
7. **429 → Retry-After 동안 호출 중단**, 기타 오류 → 5·10·20…300초 지수 백오프. 그동안 **이전 데이터(stale)** 를 표시

프론트는 응답의 `nextRefreshSec` 에 맞춰 다음 요청을 예약하고, 그 사이에는 추측항법으로 움직임을 이어 갑니다.

| 기본 TTL | 지역(bbox, 보통 1크레딧) | 전역(4크레딧) |
|---|---|---|
| 익명 | 30초 | 120초 |
| 로그인 | 10초 | 60초 |

계속 켜 두었을 때 대략적인 지속 시간(서버 1대 기준, 모든 접속자가 캐시를 공유):
**익명** 약 5시간 · **로그인** 지역 약 16시간 / 전역 약 24시간. 그 이후에는 stale 데이터 + 배너로 안내합니다.

---

## 구조

```
.
├─ server/                 Node.js + Express 프록시
│  └─ src/
│     ├─ index.ts          진입점
│     ├─ app.ts            /api/states · /api/track · /api/config · 정적 파일 · CORS
│     ├─ config.ts         .env / credentials.json 로딩
│     ├─ states-service.ts 캐시·크레딧·백오프 정책
│     ├─ opensky/          auth.ts (OAuth2 토큰) · client.ts · parse.ts · errors.ts
│     └─ mock/             공항·항공사 데이터 + 시간 함수 기반 모의 교통
├─ web/                    Vite + TypeScript + MapLibre GL
│  └─ src/
│     ├─ app.ts            모드·폴링·렌더 루프·UI 오케스트레이션
│     ├─ flights.ts        상태 저장소 + 추측항법 + 부드러운 보정
│     ├─ render/           plane-layer.ts (지도 Canvas) · sky-view.ts (하늘 레이더) · sprites.ts
│     ├─ map/              basemap.ts (지도 선택/오프라인) · projector.ts (고속 투영)
│     ├─ ui/               panels.ts · toast.ts
│     └─ notify.ts         반경 진입 알림
└─ shared/                 서버·프론트 공용 타입과 지리 계산 (haversine, ENU, 방위/고도각, 최근접)
```

### 계산 메모
- **추측항법**: `위치(t) = 기준위치 + 속도벡터 × (t − time_position)` (최대 180초). 새 데이터가 오면 "화면에 보이던 위치 − 새 추정 위치"를 오프셋으로 두고 2.5초 동안 smoothstep 으로 0까지 줄입니다.
- **하늘 시점**: WGS84 ECEF → 관측자 ENU 좌표로 변환해 방위각·고도각을 구합니다(지구 곡률 반영). 화면 반지름은 `(90° − 고도각) / 90° × R`.
- **최근접 시각**: 관측자 중심 평면에서 `p(t) = p₀ + v·t` 일 때 `t* = −(p₀·v)/|v|²`.

---

## 데이터 출처 · 이용 조건

- **항공기 데이터: [The OpenSky Network](https://opensky-network.org)** — 연구·비상업 목적으로 제공됩니다. [이용 약관](https://opensky-network.org/about/terms-of-use)을 따라 주세요.
  공개 발표물에 사용할 때는 다음 논문을 인용하라고 안내하고 있습니다.
  > Matthias Schäfer, Martin Strohmeier, Vincent Lenders, Ivan Martinovic and Matthias Wilhelm.
  > "Bringing Up OpenSky: A Large-scale ADS-B Sensor Network for Research".
  > In Proceedings of the 13th IEEE/ACM International Symposium on Information Processing in Sensor Networks (IPSN), pages 83-94, April 2014.

  상업적 이용은 OpenSky 에 별도로 문의해야 합니다.
- **베이스맵**
  - 기본: [OpenFreeMap](https://openfreemap.org) `dark` 스타일(Dark Matter 포크) — 키·가입·호출 제한 없음. © OpenMapTiles, 데이터 © [OpenStreetMap](https://www.openstreetmap.org/copyright) 기여자. 출처는 MapLibre 가 지도 오른쪽 아래에 자동으로 표시합니다.
  - **CARTO 베이스맵은 2026년 현재 API 키가 필요합니다** ([CartoDB/basemap-styles](https://github.com/CartoDB/basemap-styles), [이용 약관](https://carto.com/legal/basemap-terms/)). 키가 있으면 `VITE_CARTO_API_KEY` 로 CARTO Dark Matter 를 쓸 수 있습니다 (비상업 월 500만 타일 요청까지 무료).
  - 오프라인 대체: [Natural Earth](https://www.naturalearthdata.com) (퍼블릭 도메인, `world-atlas` 패키지)
- Mock 모드의 공항 좌표·노선은 그럴듯한 교통량을 만들기 위한 근사값이며 실제 운항 정보가 아닙니다.

## 알려진 제한

- `/tracks` 는 OpenSky 가 실험적 기능이라고 명시한 엔드포인트라, 경로가 비어 있으면 브라우저가 앱을 연 뒤 모은 항적만 표시합니다.
- 모바일 크롬 등 일부 브라우저는 `new Notification()` 을 허용하지 않아(서비스 워커 필요) 화면 안 토스트로만 알립니다.
- OpenSky 에는 출발·도착 공항 같은 운항 정보가 없습니다(ADS-B 로 알 수 있는 정보만 제공).
