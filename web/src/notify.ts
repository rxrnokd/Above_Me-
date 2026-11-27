/**
 * 반경 진입 알림.
 * 직전 평가 때 반경 밖이던 비행기가 안으로 들어오면 브라우저 알림(권한 허용 시) + 화면 토스트.
 * 같은 비행기는 20분에 한 번, 여러 대가 동시에 들어오면 하나로 묶는다.
 */
import { escapeHtml } from './format';
import { toast } from './ui/toast';

const REPEAT_MS = 20 * 60 * 1000;

export interface EnteredFlight {
  id: string;
  callsign: string;
  detail: string;
}

export class NotifyManager {
  enabled = false;
  private inside = new Set<string>();
  private primed = false;
  private lastNotified = new Map<string, number>();

  get permission(): NotificationPermission | 'unsupported' {
    return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
  }

  /** 켜기 — 권한이 없으면 요청. 거부돼도 화면 알림은 동작 */
  async enable(): Promise<void> {
    this.enabled = true;
    this.reset();
    if (this.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        /* 일부 브라우저는 사용자 제스처가 필요 */
      }
    }
    if (this.permission === 'denied' || this.permission === 'unsupported') {
      toast('브라우저 알림 권한이 없어 <b>화면 안 알림</b>으로만 알려드려요.');
    } else {
      toast('비행기가 반경 안으로 들어오면 알려드릴게요. 🔔');
    }
  }

  disable(): void {
    this.enabled = false;
  }

  /** 관측 위치·반경이 바뀌면 기준을 다시 잡는다 (바뀐 순간 들어온 것으로 치지 않음) */
  reset(): void {
    this.primed = false;
    this.inside.clear();
  }

  evaluate(current: EnteredFlight[]): void {
    const ids = new Set(current.map((c) => c.id));
    if (!this.primed) {
      this.inside = ids;
      this.primed = true;
      return;
    }
    const now = Date.now();
    const entered = current.filter((c) => !this.inside.has(c.id) && now - (this.lastNotified.get(c.id) ?? 0) > REPEAT_MS);
    this.inside = ids;
    if (!this.enabled || entered.length === 0) return;
    for (const e of entered) this.lastNotified.set(e.id, now);
    if (this.lastNotified.size > 500) {
      for (const [k, t] of this.lastNotified) if (now - t > REPEAT_MS) this.lastNotified.delete(k);
    }

    const first = entered[0];
    const more = entered.length > 1 ? ` 외 ${entered.length - 1}대` : '';
    const title = `✈ ${first.callsign}${more} — 반경 진입`;
    toast(`<b>${escapeHtml(first.callsign)}</b>${more}가 반경 안으로 들어왔어요<br>${escapeHtml(first.detail)}`, 8000);

    if (this.permission === 'granted') {
      try {
        const n = new Notification(title, { body: first.detail, tag: `above-me-${first.id}`, icon: '/favicon.svg' });
        n.onclick = () => {
          window.focus();
          n.close();
        };
      } catch {
        /* 모바일 크롬 등은 ServiceWorker 알림만 허용 → 토스트로 대체됨 */
      }
    }
  }
}
