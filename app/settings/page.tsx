import { redirect } from "next/navigation";

// 旧URL。設定は管理画面に移動した
export default function SettingsRedirect() {
  redirect("/admin");
}
