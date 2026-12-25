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
const PUBLIC_PATHS = [
  "/login",
  "/api/auth/login",
  "/api/health",
  "/admin/login",
  "/api/admin/login",
];

// サービス時間外に 503 を返す顧客向けのパス（管理画面 /admin は常に利用可）
function isCustomerPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/login" ||
    pathname === "/dashboard" ||
    pathname.startsWith("/dashboard/") ||
    pathname.startsWith("/features/") ||
    pathname === "/api/auth/login" ||
    pathname === "/api/health"
  );
}

function getSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET ?? "fallback-secret";
  return new TextEncoder().encode(secret);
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

  // 顧客向けのパスは、ログインの有無にかかわらずサービス時間を判定
  if (isCustomerPath(pathname)) {
    const closed = await closedResponse(pathname);
    if (closed) return closed;
  }

  // 認証不要なパスはそのまま通す
  if (PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  // 認証チェック
  const token = request.cookies.get(COOKIE_NAME)?.value;
  let valid = false;
  if (token) {
    try {
      await jwtVerify(token, getSecret());
      valid = true;
    } catch {
      valid = false;
    }
  }
  if (valid) return NextResponse.next();

  // 未ログイン: API は 401、管理画面は管理画面のログインへ、それ以外は顧客ログインへ
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ message: "認証が必要です" }, { status: 401 });
  }
  const loginPath = pathname.startsWith("/admin") ? "/admin/login" : "/login";
  const loginUrl = new URL(loginPath, request.url);
  loginUrl.searchParams.set("redirect", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
