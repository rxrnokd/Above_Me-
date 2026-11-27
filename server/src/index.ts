import { createApp } from './app';
import { loadConfig } from './config';
import { MockSource } from './mock/mock-source';
import { TokenManager } from './opensky/auth';
import { OpenSkyClient } from './opensky/client';
import { StatesService } from './states-service';

const config = loadConfig();

const tokenManager = config.opensky.credentials
  ? new TokenManager({
      tokenUrl: config.opensky.tokenUrl,
      clientId: config.opensky.credentials.clientId,
      clientSecret: config.opensky.credentials.clientSecret,
      timeoutMs: config.opensky.timeoutMs,
    })
  : null;

const client = new OpenSkyClient({
  apiBase: config.opensky.apiBase,
  tokenManager,
  extended: config.opensky.extended,
  timeoutMs: config.opensky.timeoutMs,
});

const states = new StatesService(config, client);
const mock = new MockSource({ scale: config.mockScale });
const app = createApp({ config, states, mock });

const server = app.listen(config.port, config.host, () => {
  const auth = tokenManager ? 'OAuth2 client credentials' : '익명 (하루 400 크레딧)';
  console.log(`\n  ✈  Above Me server  →  http://${config.host}:${config.port}`);
  console.log(`     데이터 소스 : ${config.dataSource}${config.dataSource === 'mock' ? ' (모의 데이터)' : ''}`);
  if (config.dataSource === 'opensky') {
    console.log(`     OpenSky 인증: ${auth}`);
    console.log(`     캐시 TTL    : 지역 ${states.ttlSec('bbox')}s / 전역 ${states.ttlSec('global')}s`);
  }
  console.log(`     Mock 비행기 : ${mock.size}대 준비됨 (?source=mock)\n`);
});

server.on('error', (err) => {
  console.error(`[server] 시작 실패: ${err.message}`);
  process.exit(1);
});

const shutdown = () => server.close(() => process.exit(0));
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
