import { NextResponse } from "next/server";
import { validateCredentials, signToken, COOKIE_NAME } from "@/lib/auth";
import { logger } from "@/lib/logger";

/**
 * 管理画面のログイン
 * 顧客と同じ ID・パスワードを使う。サービス時間・遅延・エラーシミュレーションの影響を受けない。
 */
export async function POST(request: Request) {
  try {
    const { username, password } = await request.json();

    if (!username || !password) {
      return NextResponse.json(
        { message: "ユーザーIDとパスワードを入力してください" },
        { status: 400 }
      );
    }

    const valid = await validateCredentials(username, password);
    if (!valid) {
      await logger.warn("Admin login failed", { username });
      return NextResponse.json(
        { message: "ユーザーIDまたはパスワードが正しくありません" },
        { status: 401 }
      );
    }

    const token = await signToken(username);
    await logger.info("Admin login success", { username });

    const response = NextResponse.json({ success: true });
    response.cookies.set(COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24,
      path: "/",
    });
    return response;
  } catch {
    return NextResponse.json({ message: "サーバーエラーが発生しました" }, { status: 500 });
  }
}
