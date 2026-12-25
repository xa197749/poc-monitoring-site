"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function AdminNavBar({ username }: { username: string }) {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  }

  return (
    <nav className="bg-slate-800 text-white px-6 py-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-4">
        <span className="font-bold text-sm">POC Monitor 管理画面</span>
        <a
          href="/dashboard"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="admin-open-customer-site"
          className="text-xs text-slate-300 hover:text-white underline"
        >
          顧客向けサイトを開く
        </a>
      </div>
      <div className="flex items-center gap-3">
        <span className="text-sm text-slate-300">{username}</span>
        <button
          onClick={handleLogout}
          disabled={loggingOut}
          data-testid="admin-logout-button"
          className="text-sm text-slate-300 hover:text-white transition-colors"
        >
          {loggingOut ? "..." : "ログアウト"}
        </button>
      </div>
    </nav>
  );
}
