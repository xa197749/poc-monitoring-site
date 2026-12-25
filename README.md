# POC Monitoring Site

Grafana Cloud 外形監視 (Synthetic Monitoring) の検証用 Web サイトです。

## 機能

- ユーザーID / パスワード認証
- ログイン後の複数ページ遷移
- 顧客向けサイトと管理画面（`/admin`）の分離
- ユーザーID・パスワードの変更（管理画面）
- レスポンスタイムの動的変更
- HTTPエラーシミュレーション（エラー率・エラーコード設定）
- Grafana 用ヘルスチェック API (`/api/health`)
- サービス時間の登録（管理画面から曜日ごとに設定）。サービス時間外は顧客向けのページ（ログイン画面を含む）と `/api/health` が「サービス時間外です」（HTTP 503）を返す
- Playwright 自動化のための `data-testid` 属性

## セットアップ

### 1. 環境変数の設定

`.env.example` を `.env.local` にコピーして編集:

```bash
cp .env.example .env.local
```

```env
JWT_SECRET=<openssl rand -base64 32 で生成>
INITIAL_USERNAME=admin
INITIAL_PASSWORD=password123
```

### 2. ローカル起動

```bash
npm install
npm run dev
```

### 3. Vercel へのデプロイ

```bash
# Vercel CLI でデプロイ
npx vercel deploy --prod
```

または GitHub に push して Vercel ダッシュボードから連携。

### 4. Redis の設定（必須）

Redis（Vercel Marketplace の Upstash for Redis、または既存の Vercel KV）を設定すると、レスポンス遅延・エラー設定・サービス時間が全サーバーインスタンスで共有・永続化されます。

1. Vercel ダッシュボード → Storage → Create Database → Upstash for Redis（無料プラン）
2. プロジェクトと連携（Production / Preview）→ 環境変数が自動で設定される
3. 再デプロイ

`KV_REST_API_URL` / `KV_REST_API_TOKEN` と `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` のどちらの名前にも対応しています。

**Redis なしの場合:** 設定はインスタンスごとのメモリにしか保存されず、一部のリクエストにしか反映されません。サービス時間機能はミドルウェア（Edge）と API で別のメモリになるため、Redis なしでは動作しません。

---

## Grafana Cloud での監視設定例

### HTTP チェック（ヘルスチェック API）

| 項目 | 値 |
|------|-----|
| URL | `https://<your-site>/api/health` |
| メソッド | GET |
| 期待ステータス | 200 |
| コンテンツチェック | `"status":"ok"` |

### ブラウザチェック（ログインフロー）

Grafana Synthetic Monitoring の k6 Browser スクリプト例:

```javascript
import { browser } from 'k6/browser';
import { check } from 'k6';

export const options = {
  scenarios: {
    ui: {
      executor: 'shared-iterations',
      options: { browser: { type: 'chromium' } },
    },
  },
};

export default async function () {
  const page = await browser.newPage();
  try {
    // 1. ログイン
    await page.goto('https://<your-site>/login');
    await page.locator('[data-testid="username-input"]').fill('admin');
    await page.locator('[data-testid="password-input"]').fill('password123');
    await page.locator('[data-testid="login-button"]').click();

    // 2. ダッシュボード確認
    await page.waitForURL('**/dashboard');
    check(page, {
      'dashboard loaded': (p) => p.locator('[data-testid="dashboard-heading"]').isVisible(),
    });

    // 3. 機能Aに遷移
    await page.locator('[data-testid="feature-a-button"]').click();
    await page.waitForURL('**/features/page-a');
    check(page, {
      'feature-a loaded': (p) => p.locator('[data-testid="feature-heading"]').isVisible(),
    });
  } finally {
    await page.close();
  }
}
```

---

## 監視エンドポイント一覧

| エンドポイント | 説明 | 認証 |
|----------------|------|------|
| `/api/health` | HTTP チェック用。JSON でステータスを返す（サービス時間外は 503） | 不要 |
| `/login` | 顧客ログイン画面。ブラウザチェック起点（サービス時間外は 503） | 不要 |
| `/dashboard` | 顧客ポータル（サービス時間外は 503） | 要ログイン |
| `/features/page-a` | 機能A（コンテンツ検証: `CONTENT_MARKER_FEATURE_A_OK`） | 要ログイン |
| `/features/page-b` | 機能B（コンテンツ検証: `CONTENT_MARKER_FEATURE_B_OK`） | 要ログイン |
| `/features/page-c` | 機能C（コンテンツ検証: `CONTENT_MARKER_FEATURE_C_OK`） | 要ログイン |
| `/admin/login` | 管理画面のログイン（常に利用可、顧客と同じ ID・パスワード） | 不要 |
| `/admin` | 管理画面（サービス時間・シミュレーション・認証情報。常に利用可。監視対象にしない） | 要ログイン |

---

## エラーシミュレーションの使い方

1. 管理画面（`/admin/login`）にログインする
2. 管理画面の「監視シミュレーション設定」で設定:
   - **レスポンス遅延**: ミリ秒単位（例: 3000ms = 3秒）
   - **エラーシミュレーション**: 有効化 → 発生率(%) → HTTPエラーコード
3. 保存後、即座に顧客向けのページと API に適用される（管理画面には適用されない）

---

## サービス時間機能

管理画面（`/admin`）の「サービス時間設定」で、曜日ごとのサービス時間を登録できます（日本時間で判定）。

- サービス時間外は、顧客向けのページ（`/`、`/login`、`/dashboard`、`/features/*`）、顧客ログイン API、`/api/health` が HTTP 503 の「サービス時間外です」（お知らせ付き）を返します
- 管理画面（`/admin/login`、`/admin`）は常に利用できます
- 「今すぐサービス時間外にする」「今すぐサービス時間内にする」ボタンで、検証中にすぐ切り替えられます

Grafana Cloud の外形監視で「サービス時間外は通知しない」ことを検証する手順は [docs/service-hours-guide.md](docs/service-hours-guide.md) を参照してください。
