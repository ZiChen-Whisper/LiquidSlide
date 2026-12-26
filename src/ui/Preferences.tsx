import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ComHostAdapter } from "../host/ComHostAdapter";
import { translate } from "./translations";

export interface Preferences { language: "zh" | "en"; theme: "light" | "dark" | "auto" }
const KEY = "liquidslide.preferences.v1";
const DEFAULT: Preferences = { language: "zh", theme: "auto" };
const Context = createContext<{ preferences: Preferences; update: (value: Preferences) => Promise<void>; t: (text: string) => string } | null>(null);
function normalize(value: Partial<Preferences>): Preferences {
  return { language: value.language === "en" ? "en" : "zh", theme: value.theme === "dark" || value.theme === "light" ? value.theme : "auto" };
}
export function PreferencesProvider({ children }: { children: ReactNode }) {
  const adapter = useMemo(() => new ComHostAdapter(), []);
  const [preferences, setPreferences] = useState<Preferences>(() => {
    try { return normalize(JSON.parse(localStorage.getItem(KEY) ?? "{}")); } catch { return DEFAULT; }
  });
  useEffect(() => {
    let active = true;
    const reload = () => { void adapter.getPreferences().then(value => { if (active) setPreferences(normalize(value)); }).catch(() => {}); };
    if (adapter.available) reload();
    adapter.onPreferencesChanged = reload;
    const storage = (event: StorageEvent) => { if (event.key === KEY) { try { setPreferences(normalize(JSON.parse(event.newValue ?? "{}"))); } catch { /* Keep current preferences. */ } } };
    window.addEventListener("storage", storage);
    return () => { active = false; adapter.onPreferencesChanged = undefined; window.removeEventListener("storage", storage); };
  }, [adapter]);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme = preferences.theme === "auto" ? media.matches ? "dark" : "light" : preferences.theme;
      document.documentElement.lang = preferences.language === "en" ? "en" : "zh-CN";
    };
    apply(); media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [preferences]);
  const update = useCallback(async (value: Preferences) => {
    const next = normalize(value);
    if (adapter.available) await adapter.setPreferences(next);
    else localStorage.setItem(KEY, JSON.stringify(next));
    setPreferences(next);
  }, [adapter]);
  const t = useCallback((text: string) => preferences.language === "en" ? translate(text) : text, [preferences.language]);
  return <Context.Provider value={{ preferences, update, t }}>{children}</Context.Provider>;
}
export function useI18n() {
  const context = useContext(Context);
  if (!context) throw new Error("PreferencesProvider is missing");
  return context;
}

export function PreferencesPage({ onClose }: { onClose: () => void }) {
  const { preferences, update, t } = useI18n();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const change = async (next: Preferences) => {
    setSaving(true); setError("");
    try { await update(next); } catch { setError(t("保存失败，请重试。")); } finally { setSaving(false); }
  };
  return <div className="page-overlay"><section className="workspace-page" aria-label={t("偏好设置")}>
    <header className="page-header"><h1>{t("偏好设置")}</h1><button autoFocus className="secondary" onClick={onClose}>{t("返回")}</button></header>
    <div className="page-body">
      <section className="settings-card"><h2>{t("语言")}</h2><p>{t("选择面板和顶部菜单的显示语言。")}</p>
        <select aria-label={t("语言")} disabled={saving} value={preferences.language} onChange={e => void change({ ...preferences, language: e.target.value as Preferences["language"] })}><option value="zh">中文</option><option value="en">English</option></select></section>
      <section className="settings-card"><h2>{t("外观")}</h2><p>{t("自动模式跟随系统外观。")}</p>
        <div className="segmented">{(["light", "dark", "auto"] as const).map((theme, i) => <button className={preferences.theme === theme ? "active" : ""} key={theme} aria-pressed={preferences.theme === theme} disabled={saving} onClick={() => void change({ ...preferences, theme })}>{t(["浅色", "深色", "自动"][i])}</button>)}</div></section>
      <p className="status" role="status">{error || t("更改会自动保存，下次打开仍然生效。")}</p>
    </div>
  </section></div>;
}
