using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using HarmonyLib;
using Newtonsoft.Json;
using Newtonsoft.Json.Converters;
using UnityEngine;

internal sealed partial class WikiExport
{
    private readonly string output;
    private readonly List<object> errors = new List<object>();
    private readonly SpriteExport sprites;
    private int subEntryCount;

    internal WikiExport(string output)
    {
        this.output = output;
        sprites = new SpriteExport(Path.Combine(output, "images"));
    }

    private T Item<T>(string key, Func<T> export) where T : class
    {
        try { return export(); }
        catch (Exception error)
        {
            errors.Add(new { item = key, error = error.ToString() });
            return null;
        }
    }

    private static T Field<T>(object obj, string name) => Traverse.Create(obj).Field<T>(name).Value;

    private static object Dlc(IHasDlcRestrictions item) => new
    {
        requiredDlcIds = item.GetRequiredDlcIds(),
        requiredAtLeastOneDlcIds = item.GetAnyRequiredDlcIds(),
        forbiddenDlcIds = item.GetForbiddenDlcIds()
    };

    internal static void WriteJson(string path, object data)
    {
        var settings = new JsonSerializerSettings { FloatFormatHandling = FloatFormatHandling.DefaultValue };
        settings.Converters.Add(new StringEnumConverter());
        var temp = path + ".tmp";
        using (var writer = File.CreateText(temp))
        using (var json = new JsonTextWriter(writer) { Formatting = Formatting.Indented })
            JsonSerializer.Create(settings).Serialize(json, data);
        if (File.Exists(path)) File.Replace(temp, path, null);
        else File.Move(temp, path);
    }

    internal void Run(string source)
    {
        Directory.CreateDirectory(output);
        Directory.CreateDirectory(Path.Combine(output, "images"));
        var language = Localization.GetCurrentLanguageCode();
        var chinese = language == "zh" || language == "zh_klei" || language == "zh-CN";
        var entries = CodexCache.entries.OrderBy(pair => pair.Key, StringComparer.Ordinal)
            .Where(pair => !pair.Value.disabled)
            .Select(pair => Item("entry/" + pair.Key, () => Entry(pair.Value)))
            .Where(entry => entry != null).ToArray();
        var elements = ElementLoader.elements.Where(element => !element.disabled &&
                !(element.oreTags?.Contains(GameTags.HideFromCodex) ?? false))
            .Select(element => Item("element/" + element.id, () => ExportElement(element)))
            .Where(element => element != null).ToArray();
        var calculator = Calculator();
        WriteJson(Path.Combine(output, "codex-export.json"), new { entries, elements });
        WriteJson(Path.Combine(output, "calculator-data.json"), calculator);
        WriteJson(Path.Combine(output, "export-errors.json"), errors);
        WriteJson(Path.Combine(output, "export-manifest.json"), new
        {
            gameBuild = LaunchInitializer.BuildPrefix() + "-" + KleiVersion.ChangeList,
            changeList = KleiVersion.ChangeList,
            language,
            localizationNote = chinese ? null : "Export uses the current game language. Select Simplified Chinese (strings_preinstalled_zh_klei.po) in ONI and restart to export Chinese.",
            exportedFrom = source,
            exportedAt = System.DateTime.UtcNow.ToString("O"),
            counts = new
            {
                entries = entries.Length, subEntries = subEntryCount,
                elements = elements.Length, sprites = sprites.Count, tintedSprites = sprites.TintedCount,
                buildings = calculator.buildings.Length, recipes = calculator.complexRecipes.Length,
                plants = calculator.plants.Length, critters = calculator.critters.Length,
                geysers = calculator.geysers.Length, errors = errors.Count
            }
        });
        Debug.Log("[ONI Wiki Exporter] Exported " + entries.Length + " entries to " + output);
    }
}
