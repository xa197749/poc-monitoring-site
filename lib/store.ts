/**
 * 設定ストア
 * Redis（Vercel KV または Vercel Marketplace の Upstash for Redis）が設定されていれば永続化、
 * なければメモリ内（インスタンスごと・コールドスタートでリセット）
 */
import {
  DEFAULT_SERVICE_HOURS,
  normalizeServiceHours,
  type ServiceHours,
} from "./service-hours";

// フォールバック用インメモリストア
const localStore = new Map<string, unknown>();

// Vercel KV（KV_REST_API_*）と Upstash（UPSTASH_REDIS_REST_*）のどちらの環境変数名にも対応
function redisEnv(): { url: string; token: string } | null {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

type KvClient = {
  get<T>(key: string): Promise<T | null>;
  mget<T extends unknown[]>(...keys: string[]): Promise<T>;
  set(key: string, value: unknown): Promise<unknown>;
};
let client: KvClient | null = null;

async function getClient(): Promise<KvClient | null> {
  const env = redisEnv();
  if (!env) return null;
  if (!client) {
    // @vercel/kv はランタイムで動的インポート（Edge / Node 両対応）
    const { createClient } = await import("@vercel/kv");
    client = createClient({ url: env.url, token: env.token });
  }
  return client;
}

async function kvGet<T>(key: string): Promise<T | null> {
  try {
    const c = await getClient();
    if (c) return await c.get<T>(key);
  } catch {
    // Redis に接続できない場合はメモリにフォールバック
  }
  return (localStore.get(key) as T) ?? null;
}

// 複数キーを1回のコマンドで取得（Redis の無料枠を節約するため）
async function kvMGet(keys: string[]): Promise<unknown[]> {
  try {
    const c = await getClient();
    if (c) return await c.mget<unknown[]>(...keys);
  } catch {
    // Redis に接続できない場合はメモリにフォールバック
  }
  return keys.map((k) => localStore.get(k) ?? null);
}

async function kvSet(key: string, value: unknown): Promise<void> {
  try {
    const c = await getClient();
    if (c) {
      await c.set(key, value);
      return;
    }
  } catch {
    // Redis に接続できない場合はメモリにフォールバック
  }
  localStore.set(key, value);
}

// デフォルト設定
const DEFAULTS = {
  delay_ms: 0,
  error_enabled: false,
  error_rate: 0,   // 0〜100 (%)
  error_code: 500,
  username: process.env.INITIAL_USERNAME ?? "admin",
  password_hash: "",  // 空の場合は初期パスワードで認証
};

export type Settings = {
  delay_ms: number;
  error_enabled: boolean;
  error_rate: number;
  error_code: number;
  username: string;
  password_hash: string;
};

export async function getSettings(): Promise<Settings> {
  const [delay_ms, error_enabled, error_rate, error_code, username, password_hash] =
    (await kvMGet([
      "settings:delay_ms",
      "settings:error_enabled",
      "settings:error_rate",
      "settings:error_code",
      "settings:username",
      "settings:password_hash",
    ])) as [number | null, boolean | null, number | null, number | null, string | null, string | null];

  return {
    delay_ms: delay_ms ?? DEFAULTS.delay_ms,
    error_enabled: error_enabled ?? DEFAULTS.error_enabled,
    error_rate: error_rate ?? DEFAULTS.error_rate,
    error_code: error_code ?? DEFAULTS.error_code,
    // ユーザー名は文字列として扱う（数字だけの名前が数値で返る場合に備える）
    username: username != null ? String(username) : DEFAULTS.username,
    password_hash: password_hash ?? DEFAULTS.password_hash,
  };
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const ops = Object.entries(patch).map(([key, value]) =>
    kvSet(`settings:${key}`, value)
  );
  await Promise.all(ops);
}

export async function applyDelay(): Promise<void> {
  const delayMs = (await kvGet<number>("settings:delay_ms")) ?? 0;
  if (delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

export async function shouldSimulateError(): Promise<{ simulate: boolean; code: number }> {
  const [enabledRaw, rateRaw, codeRaw] = (await kvMGet([
    "settings:error_enabled",
    "settings:error_rate",
    "settings:error_code",
  ])) as [boolean | null, number | null, number | null];
  const enabled = enabledRaw ?? false;
  if (!enabled) return { simulate: false, code: 0 };
  const rate = rateRaw ?? 0;
  const code = codeRaw ?? 500;
  const simulate = Math.random() * 100 < rate;
  return { simulate, code };
}

export async function isKvAvailable(): Promise<boolean> {
  return redisEnv() !== null;
}

// ---- サービス時間 ----

const SERVICE_HOURS_KEY = "settings:service_hours";

export async function getServiceHours(): Promise<ServiceHours> {
  const stored = await kvGet<unknown>(SERVICE_HOURS_KEY);
  const normalized = normalizeServiceHours(stored);
  if (!normalized) return DEFAULT_SERVICE_HOURS;
  const updated_at =
    stored && typeof (stored as ServiceHours).updated_at === "string"
      ? (stored as ServiceHours).updated_at
      : undefined;
  return { ...normalized, updated_at };
}

export async function saveServiceHours(cfg: ServiceHours): Promise<ServiceHours> {
  const value: ServiceHours = { ...cfg, updated_at: new Date().toISOString() };
  await kvSet(SERVICE_HOURS_KEY, value);
  return value;
}
