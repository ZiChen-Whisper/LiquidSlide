import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { localService, type MacState } from "./service";
import { localizedReleaseNotes } from "./releaseNotes";
import packageInfo from "../../package.json";
import "./toolsDialog.css";

const { version } = packageInfo;
const repo = "https://github.com/ZiChen-Whisper/LiquidSlide";
function close(id = "") { Office.context.ui.messageParent(id); }

function ToolsDialog({ state }: { state: MacState }) {
  const page = new URL(location.href).searchParams.get("page");
  const en = state.language === "en";
  const t = (zh: string, english: string) => en ? english : zh;
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState("");
  useEffect(() => {
    document.documentElement.lang = en ? "en" : "zh-CN";
    const media = matchMedia("(prefers-color-scheme: dark)");
    const update = () => { document.documentElement.style.colorScheme = state.theme === "auto" ? media.matches ? "dark" : "light" : state.theme; };
    update(); media.addEventListener("change", update);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", key);
    return () => { media.removeEventListener("change", update); window.removeEventListener("keydown", key); };
  }, [en, state.theme]);
  async function check() {
    setChecking(true); setStatus(t("正在检查最新版本…","Checking the latest version…"));
    try {
      const latest = (await localService<{version:string | null}>("update")).version;
      if (!latest) { setStatus(t("暂无公开发布的 Mac 版本。", "No public Mac release is available yet.")); return; }
      const parts = version.split(".").map(Number);
      const diff = latest.split(".").map(Number);
      const comparison = [0,1,2,3].map(i => (diff[i] || 0) - (parts[i] || 0)).find(n => n !== 0) || 0;
      setStatus(comparison > 0 ? t("发现新版本 " + latest + "，可从 GitHub 下载。","Version " + latest + " is available on GitHub.") :
        t("当前已是最新版本（" + version + "）。","You have the latest version (" + version + ")."));
    } catch (error) { setStatus(t("检查失败，可从 GitHub 查看发行版。","Could not check for updates. Visit GitHub Releases.") + " " + String(error)); }
    finally { setChecking(false); }
  }
  const links = [[t("官方网站","Official website"),"https://liquidslide.zichenzou.chatgpt.site/"],
    [t("官方文档","Documentation"),"https://my.feishu.cn/wiki/TcfsweHDViQZCIkNJ9qcKEtWnpf?from=from_copylink"],
    [t("GitHub 项目仓库","GitHub repository"),repo],[t("作者主页","Author"),"https://github.com/ZiChen-Whisper"],
    [t("问题反馈与联系","Feedback and contact"),repo + "/issues"]];
  return <div className="tools-dialog"><main>
    {page === "about" ? <><h1>LiquidSlide</h1><p>{t("为 PowerPoint 图形生成液态玻璃材质。","Liquid glass materials for PowerPoint shapes.")}</p>
      <section><h2>{t("版本与运行环境","Version and runtime")}</h2><p>LiquidSlide {version} · Microsoft PowerPoint · macOS {state.architecture}</p></section>
      <section><h2>{t("作者与许可证","Author and license")}</h2><p>ZiChen-Whisper · MIT</p></section>
      <section><h2>{t("资源与支持","Resources and support")}</h2><nav>{links.map(([name,url]) => <a key={url} href={url} target="_blank" rel="noreferrer">{name}</a>)}</nav></section>
      <section><h2>{t("版本更新内容","Release notes")}</h2>
        {localizedReleaseNotes(en ? "en" : "zh").map(note => <article className="release-entry" key={note.version ?? "earlier"}>
          <h3>{note.version && <span>{note.version}</span>}{note.title}</h3>
          <ul>{note.changes.map(change => <li key={change}>{change}</li>)}</ul>
        </article>)}
      </section>
      <section><h2>{t("依赖与开源致谢","Dependencies and credits")}</h2><p>React · React DOM · WebKit · Office.js</p><p>Liquid DOM · Andrew Prifer · MIT</p><p>{t("辅助开发","Development assistance")} · GPT-6 Astra</p><p>{t("完整许可证随安装包分发。","Full licenses are included with the installer.")}</p></section></> :
      page === "pins" ? <><h1>{t("我的快捷预设","My preset shortcuts")}</h1>
        {state.pins.length ? state.pins.map(p => <button className="preset-choice" key={p.id} onClick={() => close(p.id)}>{p.name}{p.description && <small>{p.description}</small>}</button>) :
          <p>{t("在「我的预设」中打开预设详情，勾选「固定到顶部菜单」。","Open a preset in My presets and choose Pin to ribbon.")}</p>}</> :
        <><h1>LiquidSlide</h1><p>{decodeURIComponent(location.hash.slice(1))}</p></>}
    </main><footer><span role="status">{status}</span>{page === "about" && <button disabled={checking} onClick={() => void check()}>{t("检查更新","Check updates")}</button>}
    <button onClick={() => close()}>{t("关闭","Close")}</button></footer></div>;
}
export async function renderDialog() {
  const state = await localService<MacState>("state");
  createRoot(document.getElementById("root")!).render(<ToolsDialog state={state}/>);
}
