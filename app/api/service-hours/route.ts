import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { getServiceHours, saveServiceHours, isKvAvailable } from "@/lib/store";
import {
  describeServiceHours,
  isWithinServiceHours,
  jstNow,
  normalizeServiceHours,
  type ServiceHours,
} from "@/lib/service-hours";

export const dynamic = "force-dynamic";

function payload(cfg: ServiceHours, kv_available: boolean) {
  return {
    ...cfg,
    open: isWithinServiceHours(cfg),
    description: describeServiceHours(cfg),
    now_jst: jstNow().label,
    kv_available,
  };
}

// GET: 現在のサービス時間設定と、今が時間内かどうか
export async function GET() {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ message: "認証が必要です" }, { status: 401 });
  }
  const cfg = await getServiceHours();
  return NextResponse.json(payload(cfg, await isKvAvailable()), {
    headers: { "Cache-Control": "no-store" },
  });
}

// PUT: サービス時間設定を保存
export async function PUT(request: Request) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ message: "認証が必要です" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "リクエストの形式が正しくありません" }, { status: 400 });
  }

  const cfg = normalizeServiceHours(body);
  if (!cfg) {
    return NextResponse.json(
      { message: "時刻は 00:00〜23:59 の形式で、7曜日分を指定してください" },
      { status: 400 }
    );
  }

  const saved = await saveServiceHours(cfg);
  return NextResponse.json(payload(saved, await isKvAvailable()));
}
