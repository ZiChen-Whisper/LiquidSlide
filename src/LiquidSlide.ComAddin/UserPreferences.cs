using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;
using Microsoft.Win32;
namespace LiquidSlide.ComAddin
{
    // 用户首选项和快捷预设独立于浏览器缓存，原子替换防止中断时写坏文件。
    internal static class UserPreferences
    {
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        private static readonly string PathName = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LiquidSlide", "preferences.json");
        internal static string Language { get; private set; } = "zh";
        internal static string Theme { get; private set; } = "auto";
        internal static List<Dictionary<string, object>> Presets { get; private set; } = new List<Dictionary<string, object>>();
        internal static event Action Changed;
        static UserPreferences()
        {
            try {
                if (!File.Exists(PathName)) return;
                var data = Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(PathName));
                Language = Convert.ToString(data["language"]) == "en" ? "en" : "zh";
                var theme = Convert.ToString(data["theme"]); Theme = theme == "dark" || theme == "light" ? theme : "auto";
                if (data.TryGetValue("presets", out var presets)) Presets = Json.Deserialize<List<Dictionary<string, object>>>(Json.Serialize(presets)) ?? Presets;
            } catch (Exception error) { StartupDiagnostics.Write("Could not read preferences", error); }
        }
        internal static object Snapshot() => new { language = Language, theme = Theme };
        internal static string Text(string zh, string en) => Language == "en" ? en : zh;
        internal static bool Dark {
            get { if (Theme != "auto") return Theme == "dark"; try { using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")) return Convert.ToInt32(key?.GetValue("AppsUseLightTheme", 1)) == 0; } catch { return false; } }
        }
        internal static void Set(IDictionary<string, object> payload)
        {
            var language = Convert.ToString(payload["language"]); var theme = Convert.ToString(payload["theme"]);
            if ((language != "zh" && language != "en") || (theme != "auto" && theme != "dark" && theme != "light")) throw new ArgumentException("Invalid preferences");
            Save(language, theme, Presets); Language = language; Theme = theme; Changed?.Invoke();
        }
        internal static void Sync(IDictionary<string, object> payload)
        {
            var presets = Json.Deserialize<List<Dictionary<string, object>>>(Json.Serialize(payload["presets"])) ?? new List<Dictionary<string, object>>();
            presets = presets.Where(p => p.ContainsKey("id") && p.ContainsKey("name") && p.ContainsKey("settings") && p.TryGetValue("pinned", out var pinned) && Convert.ToBoolean(pinned)).ToList();
            Save(Language, Theme, presets); Presets = presets; Changed?.Invoke();
        }
        private static void Save(string language, string theme, object presets)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(PathName)); var temporary = PathName + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try { File.WriteAllText(temporary, Json.Serialize(new { language, theme, presets })); if (File.Exists(PathName)) File.Replace(temporary, PathName, null); else File.Move(temporary, PathName); }
            finally { if (File.Exists(temporary)) File.Delete(temporary); }
        }
    }
}
