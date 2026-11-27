import './styles.css';
import { App } from './app';

const app = new App();
// 개발 서버에서만 디버깅용으로 노출 (프로덕션 빌드에서는 제거됨)
if (import.meta.env.DEV) (window as unknown as { __aboveMe: App }).__aboveMe = app;
app.start().catch((err: unknown) => {
  console.error(err);
  const banner = document.getElementById('banner');
  if (banner) {
    banner.textContent = `앱을 시작하지 못했습니다: ${(err as Error).message}`;
    banner.hidden = false;
  }
});
