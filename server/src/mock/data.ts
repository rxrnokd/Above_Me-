/**
 * Mock 모드용 정적 데이터 — 주요 공항 좌표와 항공사/노선.
 * 실제 운항 스케줄이 아니라 "그럴듯한" 교통 밀도를 만들기 위한 근사값이다.
 */

/** [IATA, 위도, 경도, 국가코드] */
const AIRPORT_ROWS: [string, number, number, string][] = [
  // 대한민국
  ['ICN', 37.4602, 126.4407, 'KR'], ['GMP', 37.5583, 126.7906, 'KR'], ['CJU', 33.5113, 126.493, 'KR'],
  ['PUS', 35.1795, 128.9382, 'KR'], ['TAE', 35.8941, 128.6589, 'KR'], ['CJJ', 36.7166, 127.4991, 'KR'],
  ['KWJ', 35.1264, 126.8089, 'KR'], ['RSU', 34.8423, 127.6161, 'KR'], ['USN', 35.5935, 129.3518, 'KR'],
  ['YNY', 38.0613, 128.6692, 'KR'], ['MWX', 34.9914, 126.3828, 'KR'],
  // 일본
  ['NRT', 35.772, 140.3929, 'JP'], ['HND', 35.5494, 139.7798, 'JP'], ['KIX', 34.4347, 135.244, 'JP'],
  ['ITM', 34.7855, 135.4382, 'JP'], ['FUK', 33.5859, 130.4511, 'JP'], ['CTS', 42.7752, 141.6923, 'JP'],
  ['NGO', 34.8584, 136.805, 'JP'], ['OKA', 26.1958, 127.6459, 'JP'], ['KOJ', 31.8034, 130.7194, 'JP'],
  // 중화권
  ['PVG', 31.1443, 121.8083, 'CN'], ['SHA', 31.1979, 121.3363, 'CN'], ['PEK', 40.0799, 116.6031, 'CN'],
  ['PKX', 39.5098, 116.4105, 'CN'], ['CAN', 23.3924, 113.2988, 'CN'], ['SZX', 22.6393, 113.8107, 'CN'],
  ['TAO', 36.3661, 120.0955, 'CN'], ['DLC', 38.9657, 121.5386, 'CN'], ['SHE', 41.6398, 123.4834, 'CN'],
  ['CTU', 30.5785, 103.9471, 'CN'], ['XIY', 34.4471, 108.7516, 'CN'], ['YNJ', 42.8828, 129.4513, 'CN'],
  ['HKG', 22.308, 113.9185, 'HK'], ['TPE', 25.0797, 121.2342, 'TW'], ['TSA', 25.0694, 121.5525, 'TW'],
  ['KHH', 22.5771, 120.35, 'TW'],
  // 동남아·남아시아·중동
  ['MNL', 14.5086, 121.0198, 'PH'], ['CEB', 10.3075, 123.9794, 'PH'], ['SGN', 10.8188, 106.6519, 'VN'],
  ['HAN', 21.2212, 105.8072, 'VN'], ['DAD', 16.0439, 108.1994, 'VN'], ['BKK', 13.69, 100.7501, 'TH'],
  ['SIN', 1.3644, 103.9915, 'SG'], ['KUL', 2.7456, 101.7099, 'MY'], ['CGK', -6.1256, 106.6559, 'ID'],
  ['DPS', -8.7482, 115.1675, 'ID'], ['DEL', 28.5562, 77.1, 'IN'], ['BOM', 19.0896, 72.8656, 'IN'],
  ['DXB', 25.2532, 55.3657, 'AE'], ['DOH', 25.2731, 51.6081, 'QA'], ['IST', 41.2753, 28.7519, 'TR'],
  // 유럽
  ['LHR', 51.47, -0.4543, 'GB'], ['CDG', 49.0097, 2.5479, 'FR'], ['FRA', 50.0379, 8.5622, 'DE'],
  ['AMS', 52.3105, 4.7683, 'NL'], ['MUC', 48.3537, 11.775, 'DE'], ['MAD', 40.4983, -3.5676, 'ES'],
  ['BCN', 41.2974, 2.0833, 'ES'], ['FCO', 41.8003, 12.2389, 'IT'], ['ZRH', 47.4582, 8.5555, 'CH'],
  ['VIE', 48.1103, 16.5697, 'AT'], ['CPH', 55.618, 12.656, 'DK'], ['HEL', 60.3172, 24.9633, 'FI'],
  ['WAW', 52.1657, 20.9671, 'PL'], ['DUB', 53.4264, -6.2499, 'IE'], ['LIS', 38.7742, -9.1342, 'PT'],
  // 북미·중남미
  ['JFK', 40.6413, -73.7781, 'US'], ['EWR', 40.6895, -74.1745, 'US'], ['ORD', 41.9742, -87.9073, 'US'],
  ['ATL', 33.6407, -84.4277, 'US'], ['DFW', 32.8998, -97.0403, 'US'], ['DEN', 39.8561, -104.6737, 'US'],
  ['LAX', 33.9416, -118.4085, 'US'], ['SFO', 37.6213, -122.379, 'US'], ['SEA', 47.4502, -122.3088, 'US'],
  ['LAS', 36.084, -115.1537, 'US'], ['MIA', 25.7959, -80.287, 'US'], ['BOS', 42.3656, -71.0096, 'US'],
  ['IAD', 38.9531, -77.4565, 'US'], ['PHX', 33.4352, -112.0101, 'US'], ['IAH', 29.9902, -95.3368, 'US'],
  ['MSP', 44.8848, -93.2223, 'US'], ['HNL', 21.3187, -157.9225, 'US'], ['ANC', 61.1743, -149.9962, 'US'],
  ['GUM', 13.4834, 144.796, 'US'], ['YVR', 49.1967, -123.1815, 'CA'], ['YYZ', 43.6777, -79.6248, 'CA'],
  ['YUL', 45.4706, -73.7408, 'CA'], ['MEX', 19.4361, -99.0719, 'MX'], ['CUN', 21.0365, -86.8771, 'MX'],
  ['GRU', -23.4356, -46.4731, 'BR'], ['EZE', -34.8222, -58.5358, 'AR'], ['BOG', 4.7016, -74.1469, 'CO'],
  ['SCL', -33.393, -70.7858, 'CL'], ['LIM', -12.0219, -77.1143, 'PE'],
  // 오세아니아·아프리카·러시아
  ['SYD', -33.9399, 151.1753, 'AU'], ['MEL', -37.669, 144.841, 'AU'], ['BNE', -27.3842, 153.1175, 'AU'],
  ['PER', -31.9385, 115.9672, 'AU'], ['AKL', -37.0082, 174.785, 'NZ'], ['JNB', -26.1392, 28.246, 'ZA'],
  ['CAI', 30.1219, 31.4056, 'EG'], ['ADD', 8.9779, 38.7993, 'ET'], ['NBO', -1.3192, 36.9278, 'KE'],
  ['VVO', 43.399, 132.148, 'RU'], ['UBN', 47.6469, 106.8197, 'MN'],
];

export interface Airport {
  code: string;
  lat: number;
  lon: number;
  cc: string;
}

export const AIRPORTS: Record<string, Airport> = Object.fromEntries(
  AIRPORT_ROWS.map(([code, lat, lon, cc]) => [code, { code, lat, lon, cc }]),
);

/** OpenSky 가 ICAO 주소 블록으로 추정해 주는 국가명 형식과 비슷하게 */
export const COUNTRY_NAMES: Record<string, string> = {
  KR: 'Republic of Korea', JP: 'Japan', CN: 'China', HK: 'China', TW: 'Taiwan', PH: 'Philippines',
  VN: 'Viet Nam', TH: 'Thailand', SG: 'Singapore', MY: 'Malaysia', ID: 'Indonesia', IN: 'India',
  AE: 'United Arab Emirates', QA: 'Qatar', TR: 'Turkey', GB: 'United Kingdom', FR: 'France',
  DE: 'Germany', NL: 'Kingdom of the Netherlands', ES: 'Spain', IT: 'Italy', CH: 'Switzerland',
  AT: 'Austria', DK: 'Denmark', FI: 'Finland', PL: 'Poland', IE: 'Ireland', PT: 'Portugal',
  US: 'United States', CA: 'Canada', MX: 'Mexico', BR: 'Brazil', AR: 'Argentina', CO: 'Colombia',
  CL: 'Chile', PE: 'Peru', AU: 'Australia', NZ: 'New Zealand', ZA: 'South Africa', EG: 'Egypt',
  ET: 'Ethiopia', KE: 'Kenya', RU: 'Russian Federation', MN: 'Mongolia',
};

/** 국가별 ICAO 24-bit 주소 블록 (근사) [시작, 크기] */
export const ICAO_BLOCKS: Record<string, [number, number]> = {
  KR: [0x71be00, 0x4200], JP: [0x840000, 0x40000], CN: [0x780000, 0x40000], HK: [0x789000, 0x1000],
  TW: [0x899000, 0x400], PH: [0x758000, 0x8000], VN: [0x888000, 0x8000], TH: [0x880000, 0x8000],
  SG: [0x768000, 0x8000], MY: [0x750000, 0x8000], ID: [0x8a0000, 0x8000], IN: [0x800000, 0x40000],
  AE: [0x896000, 0x1000], QA: [0x06a000, 0x400], TR: [0x4b8000, 0x8000], GB: [0x400000, 0x40000],
  FR: [0x380000, 0x40000], DE: [0x3c0000, 0x40000], NL: [0x480000, 0x8000], ES: [0x340000, 0x8000],
  IT: [0x300000, 0x40000], CH: [0x4b0000, 0x8000], AT: [0x440000, 0x8000], DK: [0x458000, 0x8000],
  FI: [0x460000, 0x8000], PL: [0x488000, 0x8000], IE: [0x4ca000, 0x1000], PT: [0x490000, 0x8000],
  US: [0xa00000, 0xd0000], CA: [0xc00000, 0x40000], MX: [0x0d0000, 0x8000], BR: [0xe40000, 0x40000],
  AR: [0xe00000, 0x40000], CO: [0x0ac000, 0x1000], CL: [0xe80000, 0x1000], PE: [0xe84000, 0x1000],
  AU: [0x7c0000, 0x40000], NZ: [0xc80000, 0x8000], ZA: [0x008000, 0x8000], EG: [0x010000, 0x8000],
  ET: [0x040000, 0x1000], KE: [0x04c000, 0x1000], RU: [0x100000, 0x100000], MN: [0x682000, 0x400],
};

export interface Airline {
  /** ICAO 항공사 코드 (콜사인 접두어) */
  icao: string;
  cc: string;
  /** hub → 목적지 목록 */
  routes: Record<string, string[]>;
}

const r = (s: string) => s.split(' ');

export const AIRLINES: Airline[] = [
  { icao: 'KAL', cc: 'KR', routes: {
    ICN: r('NRT HND KIX FUK CTS NGO OKA PVG PEK CAN HKG TPE MNL SGN HAN DAD BKK SIN KUL CGK DPS DEL DXB IST LHR CDG FRA AMS MAD FCO ZRH VIE JFK ORD ATL DFW LAX SFO SEA LAS IAD BOS YVR YYZ SYD BNE AKL HNL GUM ANC VVO UBN TAO DLC SHE YNJ'),
    GMP: r('CJU PUS USN RSU KWJ HND KIX SHA TSA'),
    PUS: r('CJU NRT KIX FUK'),
  } },
  { icao: 'AAR', cc: 'KR', routes: {
    ICN: r('NRT HND KIX FUK PVG PEK CAN HKG TPE BKK SIN SGN HAN MNL CEB LAX SFO JFK SEA FRA LHR CDG IST SYD CTU XIY'),
    GMP: r('CJU KWJ RSU MWX HND KIX SHA'),
  } },
  { icao: 'JJA', cc: 'KR', routes: { ICN: r('NRT KIX FUK OKA BKK SGN DAD MNL CEB GUM'), GMP: r('CJU PUS'), PUS: r('CJU NRT KIX FUK'), CJU: r('TAE CJJ KWJ') } },
  { icao: 'JNA', cc: 'KR', routes: { ICN: r('NRT KIX FUK OKA DAD BKK GUM CEB'), GMP: r('CJU PUS'), PUS: r('CJU') } },
  { icao: 'TWB', cc: 'KR', routes: { ICN: r('NRT KIX FUK SGN DAD BKK TPE'), GMP: r('CJU'), TAE: r('CJU'), CJJ: r('CJU') } },
  { icao: 'ABL', cc: 'KR', routes: { PUS: r('CJU GMP NRT KIX FUK TPE'), GMP: r('CJU') } },
  { icao: 'ESR', cc: 'KR', routes: { GMP: r('CJU'), ICN: r('NRT KIX'), CJJ: r('CJU') } },
  { icao: 'JAL', cc: 'JP', routes: { HND: r('CTS FUK OKA ITM KOJ GMP PEK SIN'), NRT: r('ICN JFK LAX SFO ORD LHR CDG FRA BKK SIN HKG SYD MNL') } },
  { icao: 'ANA', cc: 'JP', routes: { HND: r('CTS FUK OKA ITM GMP LAX LHR FRA'), NRT: r('ICN JFK ORD SFO SEA IAD BKK SIN HKG PVG') } },
  { icao: 'CES', cc: 'CN', routes: { PVG: r('ICN PEK CAN SZX HKG NRT KIX TPE BKK SIN LAX JFK SYD'), SHA: r('PEK GMP CAN XIY'), TAO: r('ICN') } },
  { icao: 'CCA', cc: 'CN', routes: { PEK: r('ICN GMP PVG CAN SZX HKG CTU NRT KIX TPE FRA LHR CDG JFK LAX'), PKX: r('SHA CAN') } },
  { icao: 'CSN', cc: 'CN', routes: { CAN: r('ICN PEK PVG BKK SIN KUL CGK SYD LAX AMS'), SHE: r('ICN'), DLC: r('ICN') } },
  { icao: 'CPA', cc: 'HK', routes: { HKG: r('ICN NRT HND KIX TPE MNL BKK SIN SYD MEL LHR CDG FRA JFK LAX SFO YVR DXB DEL') } },
  { icao: 'EVA', cc: 'TW', routes: { TPE: r('ICN NRT KIX HKG BKK SIN LAX SFO SEA JFK YVR LHR') } },
  { icao: 'CAL', cc: 'TW', routes: { TPE: r('ICN NRT KIX HKG BKK SIN LAX SFO JFK AMS SYD'), TSA: r('GMP HND') } },
  { icao: 'SIA', cc: 'SG', routes: { SIN: r('ICN NRT HKG BKK KUL CGK DPS SYD MEL LHR FRA CDG JFK SFO LAX DEL BOM DXB') } },
  { icao: 'THA', cc: 'TH', routes: { BKK: r('ICN NRT KIX HKG SIN SGN HAN DEL SYD LHR FRA CDG') } },
  { icao: 'VJC', cc: 'VN', routes: { SGN: r('HAN DAD ICN BKK SIN'), HAN: r('ICN DAD PUS') } },
  { icao: 'HVN', cc: 'VN', routes: { SGN: r('HAN DAD ICN NRT'), HAN: r('ICN NRT') } },
  { icao: 'PAL', cc: 'PH', routes: { MNL: r('ICN NRT HKG SIN LAX SFO CEB') } },
  { icao: 'UAE', cc: 'AE', routes: { DXB: r('ICN LHR CDG FRA JFK LAX SYD SIN BKK HKG NRT DEL BOM JNB CAI GRU IST AMS MUC MAD FCO') } },
  { icao: 'QTR', cc: 'QA', routes: { DOH: r('ICN LHR CDG FRA JFK SIN BKK DEL BOM JNB NBO SYD') } },
  { icao: 'THY', cc: 'TR', routes: { IST: r('ICN LHR CDG FRA AMS JFK DXB DOH CAI MAD FCO NRT SIN') } },
  { icao: 'DLH', cc: 'DE', routes: { FRA: r('ICN LHR CDG AMS MAD FCO IST JFK ORD LAX SFO PEK PVG NRT SIN DEL DXB VIE CPH WAW'), MUC: r('ICN LHR CDG MAD FCO JFK BCN') } },
  { icao: 'BAW', cc: 'GB', routes: { LHR: r('CDG FRA AMS MAD FCO IST JFK BOS ORD LAX SFO MIA IAD DXB DOH DEL BOM SIN HKG NRT ICN JNB DUB LIS BCN') } },
  { icao: 'AFR', cc: 'FR', routes: { CDG: r('ICN LHR FRA AMS MAD FCO JFK LAX SFO MIA ATL NRT PVG SIN DXB JNB GRU BCN LIS') } },
  { icao: 'KLM', cc: 'NL', routes: { AMS: r('ICN LHR CDG FRA MAD FCO JFK SFO LAX ATL NRT SIN BKK CPH') } },
  { icao: 'UAL', cc: 'US', routes: { SFO: r('ICN NRT HND LAX SEA DEN ORD JFK EWR IAD HNL SYD'), EWR: r('LHR FRA CDG ORD SFO LAX MIA'), ORD: r('LAX SFO DEN JFK ATL'), IAH: r('DEN LAX MEX') } },
  { icao: 'DAL', cc: 'US', routes: { ATL: r('JFK LAX ORD DFW DEN SEA MIA BOS LAS ICN CDG AMS LHR MSP'), SEA: r('ICN HND LAX'), MSP: r('ORD DEN') } },
  { icao: 'AAL', cc: 'US', routes: { DFW: r('ATL ORD LAX JFK MIA DEN SEA LAS ICN NRT LHR PHX'), MIA: r('GRU EZE BOG LIM CUN') } },
  { icao: 'SWA', cc: 'US', routes: { LAS: r('LAX PHX DEN SFO SEA'), DEN: r('PHX LAX ORD') } },
  { icao: 'ACA', cc: 'CA', routes: { YVR: r('ICN NRT YYZ LAX SFO SEA'), YYZ: r('LHR FRA CDG ICN YUL') } },
  { icao: 'QFA', cc: 'AU', routes: { SYD: r('MEL BNE PER AKL LAX DFW SIN HKG NRT JNB'), MEL: r('BNE PER') } },
  { icao: 'LAN', cc: 'CL', routes: { SCL: r('LIM EZE GRU') } },
  { icao: 'ETH', cc: 'ET', routes: { ADD: r('ICN NBO JNB CAI DXB') } },
];

/**
 * 노선별 추가 비중 (양방향 키 "A-B"). 기본은 거리에 따라 1~3대.
 * 김포–제주처럼 세계 최고 수준의 혼잡 노선은 대수를 크게 늘린다.
 */
export const ROUTE_WEIGHT: Record<string, number> = {
  'GMP-CJU': 7, 'PUS-CJU': 3, 'GMP-PUS': 3, 'TAE-CJU': 2, 'CJJ-CJU': 2, 'KWJ-CJU': 2,
  'ICN-NRT': 3, 'ICN-KIX': 3, 'ICN-FUK': 3, 'ICN-PVG': 2, 'ICN-BKK': 2, 'ICN-DAD': 2,
  'HND-CTS': 4, 'HND-FUK': 4, 'HND-OKA': 3, 'HND-ITM': 3, 'PEK-PVG': 3, 'SHA-PEK': 3,
  'SYD-MEL': 4, 'LAX-SFO': 3, 'JFK-LAX': 2,
};

/** GA(소형기·헬기) 선회 비행 중심 후보 — 서울 주변에 조금 더 많이 */
export const GA_CENTERS: string[] = r(
  'GMP GMP GMP ICN ICN CJU PUS TAE CJJ YNY HND NRT KIX FUK PEK PVG HKG TPE SIN BKK SYD MEL LHR CDG FRA AMS JFK LAX SFO SEA ORD ATL DFW DEN MIA YVR YYZ GRU MEX',
);

/** GA 등록부호 접두어 */
export const GA_PREFIX: Record<string, string> = {
  KR: 'HL', JP: 'JA', CN: 'B', HK: 'BH', TW: 'B', SG: '9V', TH: 'HS', AU: 'VH', GB: 'G', FR: 'F',
  DE: 'D', NL: 'PH', US: 'N', CA: 'C', BR: 'PR', MX: 'XA',
};
