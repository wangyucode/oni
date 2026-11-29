using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using HarmonyLib;
using Newtonsoft.Json;
using UnityEngine;

public sealed class ExporterMod : KMod.UserMod2
{
    internal static string OutputDir { get; private set; }
    private static bool autoExport;
    private static bool autoLoadTriggered;
    private static bool menuChecked;
    private static bool buildingMenuCache;
    private static int exportedCoverage = -1;
    private static readonly string[] ContentIds = { "VANILLA_ID", "EXPANSION1_ID", "DLC3_ID", "DLC4_ID", "DLC5_ID" };
    private static HashSet<string> menuDlc;

    public override void OnLoad(Harmony harmony)
    {
        try
        {
            var config = JsonConvert.DeserializeObject<Dictionary<string, string>>(
                File.ReadAllText(Path.Combine(path, "export_config.json")));
            OutputDir = config["outputDir"];
            if (!Path.IsPathRooted(OutputDir)) throw new InvalidDataException("outputDir must be absolute");
            var flagPath = Path.Combine(path, "auto_export.flag");
            if (Environment.GetEnvironmentVariable("ONI_AUTO_EXPORT") == "1" || File.Exists(flagPath))
            {
                autoExport = true;
                try { if (File.Exists(flagPath)) File.Delete(flagPath); } catch { }
            }
            base.OnLoad(harmony);
        }
        catch (Exception error)
        {
            Debug.LogWarning("[ONI Wiki Exporter] " + error);
        }
    }

    [HarmonyPatch(typeof(MainMenu), "OnSpawn")]
    private static class MenuPatch
    {
        private static void Postfix(MainMenu __instance) => __instance.StartCoroutine(CheckMenu());

        private static IEnumerator CheckMenu()
        {
            yield return null;
            if (menuChecked || exportedCoverage >= 0) yield break;
            menuChecked = true;
            if (Game.Instance == null || Game.Instance.unlocks == null || SaveLoader.Instance == null ||
                Tutorial.Instance == null)
            {
                Debug.Log("[ONI Wiki Exporter] Codex needs a live colony. Export will run when a save opens.");
                if (autoExport && !autoLoadTriggered)
                {
                    autoLoadTriggered = true;
                    var latest = SaveLoader.GetLatestSaveForCurrentDLC();
                    if (!string.IsNullOrEmpty(latest))
                    {
                        Debug.Log("[ONI Wiki Exporter] ONI_AUTO_EXPORT=1: auto-loading " + latest);
                        SaveLoader.SetActiveSaveFilePath(latest);
                        LoadingOverlay.Load(SaveLoader.LoadScene);
                    }
                    else
                    {
                        Debug.LogWarning("[ONI Wiki Exporter] ONI_AUTO_EXPORT=1: no save file found to auto-load.");
                    }
                }
                yield break;
            }

            try
            {
                menuDlc = new HashSet<string>(ContentIds.Where(id => id == "VANILLA_ID" || DlcManager.IsContentOwned(id)));
                buildingMenuCache = true;
                CodexCache.CodexCacheInit();
                TryExport("MainMenu");
            }
            catch (Exception error)
            {
                Debug.LogWarning("[ONI Wiki Exporter] Menu export deferred: " + error);
            }
            finally
            {
                buildingMenuCache = false;
                menuDlc = null;
            }
        }
    }

    [HarmonyPatch(typeof(CodexCache), nameof(CodexCache.CodexCacheInit))]
    private static class CachePatch
    {
        private static void Postfix()
        {
            if (!buildingMenuCache) TryExport("CodexCacheInit");
        }
    }

    private static bool Active(string id) =>
        string.IsNullOrEmpty(id) || menuDlc.Contains(id) ||
        (DlcManager.CONTENT_ONLY_DLC_IDS.Contains(id) && DlcManager.IsContentSubscribed(id));

    [HarmonyPatch(typeof(Game), nameof(Game.IsDlcActiveForCurrentSave))]
    private static class ActivePatch
    {
        private static bool Prefix(string __0, ref bool __result)
        {
            if (!buildingMenuCache) return true;
            __result = Active(__0);
            return false;
        }
    }

    [HarmonyPatch(typeof(Game), nameof(Game.IsCorrectDlcActiveForCurrentSave))]
    private static class RestrictionsPatch
    {
        private static bool Prefix(IHasDlcRestrictions __0, ref bool __result)
        {
            if (!buildingMenuCache) return true;
            var any = __0.GetAnyRequiredDlcIds();
            __result = (__0.GetRequiredDlcIds()?.All(Active) ?? true)
                && (any == null || any.Any(id => !string.IsNullOrEmpty(id) && Active(id)))
                && !(__0.GetForbiddenDlcIds()?.Any(id => !string.IsNullOrEmpty(id) && Active(id)) ?? false);
            return false;
        }
    }

    private static void TryExport(string source)
    {
        try
        {
            var coverage = CodexCache.entries.Values.Where(entry => !entry.disabled)
                .Sum(entry => 1 + entry.subEntries.Count(sub => !sub.disabled));
            if (coverage <= exportedCoverage) return;
            new WikiExport(OutputDir).Run(source);
            exportedCoverage = coverage;
            if (autoExport)
            {
                Debug.Log("[ONI Wiki Exporter] ONI_AUTO_EXPORT=1: export complete, quitting game.");
                App.Quit();
            }
        }
        catch (Exception error)
        {
            Debug.LogWarning("[ONI Wiki Exporter] Export failed: " + error);
            try { WikiExport.WriteJson(Path.Combine(OutputDir, "export-errors.json"), new[] { new { item = source, error = error.ToString() } }); }
            catch (Exception writeError) { Debug.LogWarning("[ONI Wiki Exporter] " + writeError.Message); }
        }
    }
}
