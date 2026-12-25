"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DAY_LABELS,
  DAY_ORDER,
  jstNow,
  type DaySchedule,
  type ServiceHours,
} from "@/lib/service-hours";

type Status = {
  open: boolean;
  enabled: boolean;
  description: string;
  now_jst: string;
  kv_available: boolean;
  updated_at?: string;
};

type ApiResponse = ServiceHours & Status;

function nowHHMM(): string {
  const { minutes } = jstNow();
  const h = String(Math.floor(minutes / 60)).padStart(2, "0");
  const m = String(minutes % 60).padStart(2, "0");
  return `${h}:${m}`;
}

export default function ServiceHoursCard() {
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [form, setForm] = useState<ServiceHours | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const applyResponse = useCallback((data: ApiResponse, updateForm: boolean) => {
    setStatus({
      open: data.open,
      enabled: data.enabled,
      description: data.description,
      now_jst: data.now_jst,
      kv_available: data.kv_available,
      updated_at: data.updated_at,
    });
    if (updateForm) setForm({ enabled: data.enabled, days: data.days });
  }, []);

  // 初回読み込み
  useEffect(() => {
    fetch("/api/service-hours", { cache: "no-store" })
      .then((r) => r.json())
      .then((data: ApiResponse) => applyResponse(data, true))
      .catch(() => setMessage({ type: "error", text: "サービス時間の読み込みに失敗しました" }));
  }, [applyResponse]);

  // 状態表示だけ30秒ごとに更新（編集中のフォームは上書きしない）
  useEffect(() => {
    const id = setInterval(() => {
      fetch("/api/service-hours", { cache: "no-store" })
        .then((r) => r.json())
        .then((data: ApiResponse) => applyResponse(data, false))
        .catch(() => {});
    }, 30000);
    return () => clearInterval(id);
  }, [applyResponse]);

  function showMessage(type: "success" | "error", text: string) {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 5000);
  }

  async function save(cfg: ServiceHours, successText: string) {
    setSaving(true);
    try {
      const res = await fetch("/api/service-hours", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg),
      });
      const data = await res.json();
      if (!res.ok) {
        showMessage("error", data.message ?? "保存に失敗しました");
        return;
      }
      applyResponse(data as ApiResponse, true);
      showMessage("success", successText);
      router.refresh();
    } catch {
      showMessage("error", "通信エラーが発生しました");
    } finally {
      setSaving(false);
    }
  }

  function updateDay(day: number, patch: Partial<DaySchedule>) {
    if (!form) return;
    const days = form.days.map((d, i) => (i === day ? { ...d, ...patch } : d));
    setForm({ ...form, days });
  }

  function copyMondayToWeekdays() {
    if (!form) return;
    const mon = form.days[1];
    const days = form.days.map((d, i) => (i >= 1 && i <= 5 ? { ...mon } : d));
    setForm({ ...form, days });
  }

  // 今すぐ時間外にする: 今日を休業にし、前日からの日またぎ分も今で終了させる
  function closeNow() {
    if (!form) return;
    const { day } = jstNow();
    const prev = (day + 6) % 7;
    const now = nowHHMM();
    const days = form.days.map((d, i) => {
      if (i === day) return { ...d, closed: true };
      if (i === prev && !d.closed && d.start > d.end && now < d.end) return { ...d, end: now };
      return d;
    });
    save({ enabled: true, days }, "今日をサービス時間外（休業）にしました");
  }

  // 今すぐ時間内にする: 今日の開始を今にする（終了は今より後ならそのまま、でなければ 23:59）
  function openNow() {
    if (!form) return;
    const { day } = jstNow();
    const now = nowHHMM();
    const days = form.days.map((d, i) => {
      if (i !== day) return d;
      const end = d.end > now ? d.end : "23:59";
      return { closed: false, start: now, end };
    });
    save({ enabled: true, days }, "今からサービス時間内にしました");
  }

  if (!form || !status) {
    return (
      <div className="bg-white border border-gray-200 rounded-lg p-5 mb-8 text-sm text-gray-500">
        サービス時間を読み込み中…
      </div>
    );
  }

  const badge = !status.enabled
    ? { text: "制限なし", cls: "bg-gray-100 text-gray-700" }
    : status.open
      ? { text: "サービス時間内", cls: "bg-green-100 text-green-800" }
      : { text: "サービス時間外", cls: "bg-amber-100 text-amber-800" };

  return (
    <section
      className="bg-white border border-gray-200 rounded-lg p-5 mb-8"
      data-testid="service-hours-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-sm font-semibold text-gray-700">サービス時間設定</h2>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-gray-500">現在 {status.now_jst}（日本時間）</span>
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${badge.cls}`}
            data-testid="service-status-badge"
          >
            {badge.text}
          </span>
        </div>
      </div>

      <p className="text-sm text-gray-600 mb-4">
        現在の設定：<span data-testid="service-hours-description">{status.description}</span>
      </p>

      {!status.kv_available && (
        <div className="mb-4 bg-yellow-50 border border-yellow-200 rounded-md px-3 py-2 text-xs text-yellow-800">
          Redis（Vercel KV / Upstash）が未設定のため、サービス時間の設定が一部のリクエストにしか反映されません。検証の前に Redis を連携してください。
        </div>
      )}

      {message && (
        <div
          className={`mb-4 rounded-md px-3 py-2 text-sm ${
            message.type === "success"
              ? "bg-green-50 text-green-800 border border-green-200"
              : "bg-red-50 text-red-800 border border-red-200"
          }`}
          data-testid="service-hours-message"
        >
          {message.text}
        </div>
      )}

      {/* すぐに切り替える */}
      <div className="flex flex-wrap gap-2 mb-5">
        <button
          type="button"
          onClick={closeNow}
          disabled={saving}
          data-testid="service-close-now"
          className="text-sm px-3 py-1.5 rounded-md border border-amber-300 text-amber-800 bg-amber-50 hover:bg-amber-100 disabled:opacity-50"
        >
          今すぐサービス時間外にする
        </button>
        <button
          type="button"
          onClick={openNow}
          disabled={saving}
          data-testid="service-open-now"
          className="text-sm px-3 py-1.5 rounded-md border border-green-300 text-green-800 bg-green-50 hover:bg-green-100 disabled:opacity-50"
        >
          今すぐサービス時間内にする
        </button>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(form, "サービス時間を保存しました");
        }}
      >
        <label className="flex items-center gap-2 text-sm text-gray-700 mb-3">
          <input
            id="service-hours-enabled"
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            data-testid="service-hours-enabled"
          />
          サービス時間を有効にする（オフの場合は24時間アクセスできます）
        </label>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-500 border-b border-gray-200">
                <th className="py-2 pr-3 font-medium">曜日</th>
                <th className="py-2 pr-3 font-medium">休業</th>
                <th className="py-2 pr-3 font-medium">開始</th>
                <th className="py-2 pr-3 font-medium">終了</th>
              </tr>
            </thead>
            <tbody>
              {DAY_ORDER.map((d) => {
                const day = form.days[d];
                return (
                  <tr key={d} className="border-b border-gray-100">
                    <td className={`py-2 pr-3 ${d === 0 ? "text-red-600" : d === 6 ? "text-blue-600" : ""}`}>
                      {DAY_LABELS[d]}
                    </td>
                    <td className="py-2 pr-3">
                      <input
                        id={`service-day-${d}-closed`}
                        type="checkbox"
                        checked={day.closed}
                        onChange={(e) => updateDay(d, { closed: e.target.checked })}
                        data-testid={`service-day-${d}-closed`}
                      />
                    </td>
                    <td className="py-2 pr-3">
                      <input
                        id={`service-day-${d}-start`}
                        type="time"
                        value={day.start}
                        disabled={day.closed}
                        onChange={(e) => updateDay(d, { start: e.target.value })}
                        data-testid={`service-day-${d}-start`}
                        className="border border-gray-300 rounded px-2 py-1 disabled:bg-gray-100 disabled:text-gray-400"
                      />
                    </td>
                    <td className="py-2 pr-3">
                      <input
                        id={`service-day-${d}-end`}
                        type="time"
                        value={day.end}
                        disabled={day.closed}
                        onChange={(e) => updateDay(d, { end: e.target.value })}
                        data-testid={`service-day-${d}-end`}
                        className="border border-gray-300 rounded px-2 py-1 disabled:bg-gray-100 disabled:text-gray-400"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-gray-500 mt-2">
          終了が開始より前の場合は日をまたぎます（例：22:00〜02:00 は翌2時まで）。開始と終了が同じ場合は24時間です。
        </p>

        <div className="flex flex-wrap items-center gap-3 mt-4">
          <button
            type="submit"
            disabled={saving}
            data-testid="service-hours-save"
            className="bg-blue-600 hover:bg-blue-700 text-white text-sm px-4 py-2 rounded-md disabled:opacity-50"
          >
            {saving ? "保存中…" : "保存"}
          </button>
          <button
            type="button"
            onClick={copyMondayToWeekdays}
            className="text-sm text-gray-600 hover:text-gray-900 underline"
          >
            月曜の設定を火〜金にコピー
          </button>
        </div>
      </form>

      <p className="text-xs text-gray-400 mt-4">
        サービス時間外は、顧客向けのページ（ログイン画面・ポータル・機能A〜C）と /api/health が「サービス時間外です」（HTTP 503）を返します。この管理画面は常に利用できます。
        Grafana Cloud 側の通知抑止（ミュートタイミング）は別途設定してください。
      </p>
    </section>
  );
}
