/**
 * サービス時間の判定・表示ロジック（Edge / Node どちらでも動く純粋関数のみ）
 *
 * - 時刻はすべて日本時間（JST, UTC+9。夏時間なし）で判定する
 * - days は 0=日曜 … 6=土曜
 * - 開始 < 終了 : その日の 開始〜終了
 * - 開始 > 終了 : 日をまたぐ（例 22:00〜02:00 は当日22時〜翌2時）
 * - 開始 = 終了 : 24時間営業
 */

export type DaySchedule = {
  closed: boolean; // true = 休業日
  start: string; // "HH:MM"
  end: string; // "HH:MM"
};

export type ServiceHours = {
  enabled: boolean; // false の場合は常にサービス時間内として扱う
  days: DaySchedule[]; // 長さ7、0=日曜
  updated_at?: string;
};

export const DAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"];

// 月曜始まりの表示順
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export const DEFAULT_SERVICE_HOURS: ServiceHours = {
  enabled: false,
  days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({
    closed: d === 0 || d === 6,
    start: "08:00",
    end: "22:00",
  })),
};

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidTime(t: unknown): t is string {
  return typeof t === "string" && TIME_RE.test(t);
}

function toMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

/** 入力値を検証して正規化する。不正なら null */
export function normalizeServiceHours(input: unknown): ServiceHours | null {
  if (!input || typeof input !== "object") return null;
  const obj = input as Record<string, unknown>;
  if (typeof obj.enabled !== "boolean") return null;
  if (!Array.isArray(obj.days) || obj.days.length !== 7) return null;
  const days: DaySchedule[] = [];
  for (const raw of obj.days) {
    if (!raw || typeof raw !== "object") return null;
    const d = raw as Record<string, unknown>;
    if (typeof d.closed !== "boolean") return null;
    if (!isValidTime(d.start) || !isValidTime(d.end)) return null;
    days.push({ closed: d.closed, start: d.start, end: d.end });
  }
  return { enabled: obj.enabled, days };
}

/** 現在の日本時間（曜日と、0時からの経過分） */
export function jstNow(now: Date = new Date()): { day: number; minutes: number; label: string } {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const day = jst.getUTCDay();
  const minutes = jst.getUTCHours() * 60 + jst.getUTCMinutes();
  const hh = String(jst.getUTCHours()).padStart(2, "0");
  const mm = String(jst.getUTCMinutes()).padStart(2, "0");
  return { day, minutes, label: `${DAY_LABELS[day]}曜 ${hh}:${mm}` };
}

/** 指定時刻がサービス時間内か */
export function isWithinServiceHours(cfg: ServiceHours, now: Date = new Date()): boolean {
  if (!cfg.enabled) return true;
  const { day, minutes } = jstNow(now);

  // 当日の設定
  const today = cfg.days[day];
  if (today && !today.closed) {
    const s = toMinutes(today.start);
    const e = toMinutes(today.end);
    if (s === e) return true; // 24時間
    if (s < e && minutes >= s && minutes < e) return true;
    if (s > e && minutes >= s) return true; // 日またぎの前半
  }

  // 前日から日をまたいでいる分
  const prev = cfg.days[(day + 6) % 7];
  if (prev && !prev.closed) {
    const s = toMinutes(prev.start);
    const e = toMinutes(prev.end);
    if (s > e && minutes < e) return true;
  }

  return false;
}

function dayText(d: DaySchedule): string {
  if (d.closed) return "休業";
  if (d.start === d.end) return "24時間";
  if (toMinutes(d.start) > toMinutes(d.end)) return `${d.start}〜翌${d.end}`;
  return `${d.start}〜${d.end}`;
}

/** 「月〜金 08:00〜22:00 ／ 土・日 休業」のような説明文 */
export function describeServiceHours(cfg: ServiceHours): string {
  if (!cfg.enabled) return "制限なし（24時間）";
  const groups: { days: number[]; text: string }[] = [];
  for (const d of DAY_ORDER) {
    const text = dayText(cfg.days[d]);
    const last = groups[groups.length - 1];
    if (last && last.text === text) last.days.push(d);
    else groups.push({ days: [d], text });
  }
  return groups
    .map((g) => {
      const names = g.days.map((d) => DAY_LABELS[d]);
      const label =
        names.length >= 3 ? `${names[0]}〜${names[names.length - 1]}` : names.join("・");
      return `${label} ${g.text}`;
    })
    .join(" ／ ");
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string
  );
}

/** サービス時間外ページ（HTML）。ミドルウェアから 503 で返す */
export function renderClosedHtml(cfg: ServiceHours, now: Date = new Date()): string {
  const hours = escapeHtml(describeServiceHours(cfg));
  const current = escapeHtml(jstNow(now).label);
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>サービス時間外です | POC Monitoring Site</title>
</head>
<body style="margin:0;font-family:system-ui,-apple-system,'Hiragino Sans','Noto Sans JP',sans-serif;background:#f9fafb;color:#1f2937;">
<main data-testid="service-closed-page" style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;">
  <div style="max-width:480px;width:100%;background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:32px;text-align:center;">
    <div style="font-size:14px;font-weight:700;color:#b45309;letter-spacing:.05em;margin-bottom:8px;">503 Service Unavailable</div>
    <h1 data-testid="service-closed-heading" style="font-size:24px;margin:0 0 16px;">サービス時間外です</h1>
    <p style="font-size:14px;color:#4b5563;margin:0 0 8px;">サービス時間：<span data-testid="service-hours-text">${hours}</span></p>
    <p style="font-size:13px;color:#6b7280;margin:0 0 24px;">現在時刻（日本時間）：${current}</p>
    <span data-testid="service-closed-marker" style="display:none">SERVICE_CLOSED</span>
    <a href="/dashboard" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;font-size:14px;padding:8px 16px;border-radius:6px;">ポータルへ戻る</a>
  </div>
</main>
</body>
</html>`;
}
