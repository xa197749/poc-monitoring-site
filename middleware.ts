import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { getServiceHours } from "@/lib/store";
import {
  describeServiceHours,
  isWithinServiceHours,
  renderClosedHtml,
} from "@/lib/service-hours";

const COOKIE_NAME = "auth_token";

// 認証不要なパス
const PUBLIC_PATHS = ["/login", "/api/auth/login", "/api/health"];

// サービス時間外に 503 を返すパス（ログイン・ポータル・設定は常に利用可）
const SERVICE_HOURS_PATHS = ["/features/", "/api/health"];

function getSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET ?? "fallback-secret";
  return new TextEncoder().encode(secret);
}

function isServiceHoursTarget(pathname: string): boolean {
  return SERVICE_HOURS_PATHS.some((p) => pathname.startsWith(p));
}

/** サービス時間外なら 503 レスポンスを返す。時間内なら null */
async function closedResponse(pathname: string): Promise<NextResponse | null> {
  const cfg = await getServiceHours();
  if (isWithinServiceHours(cfg)) return null;

  const headers = {
    "Cache-Control": "no-store",
    "X-Service-Status": "closed",
  };

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      {
        status: "closed",
        message: "サービス時間外です",
        service_hours: describeServiceHours(cfg),
        timestamp: new Date().toISOString(),
      },
      { status: 503, headers }
    );
  }

  return new NextResponse(renderClosedHtml(cfg), {
    status: 503,
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
  });
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 静的ファイルはスキップ
  if (pathname.startsWith("/_next") || pathname === "/favicon.ico") {
    return NextResponse.next();
  }

  // 認証不要なパスはそのまま通す（ヘルスチェックはサービス時間を判定）
  const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p));
  if (isPublic) {
    if (isServiceHoursTarget(pathname)) {
      const closed = await closedResponse(pathname);
      if (closed) return closed;
    }
    return NextResponse.next();
  }

  // 認証チェック
  const token = request.cookies.get(COOKIE_NAME)?.value;
  if (!token) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  try {
    await jwtVerify(token, getSecret());
  } catch {
    const loginUrl = new URL("/login", request.url);
    return NextResponse.redirect(loginUrl);
  }

  // ログイン済み: 機能ページはサービス時間を判定
  if (isServiceHoursTarget(pathname)) {
    const closed = await closedResponse(pathname);
    if (closed) return closed;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
