using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using UnityEngine;
using CODEX = STRINGS.CODEX;

internal sealed partial class WikiExport
{
    private object Icon(Sprite sprite, Color color) =>
        sprite == null ? null : Item("sprite/" + sprite.name, () => sprites.Icon(sprite, color));

    private object Icon(Tuple<Sprite, Color> pair) => pair == null ? null : Icon(pair.first, pair.second);

    private object Entry(CodexEntry entry)
    {
        var categoryEntry = entry as CategoryEntry;
        var subEntries = entry.subEntries.Where(sub => !sub.disabled)
            .Select(sub => Item("subentry/" + sub.id, () => Sub(sub))).Where(sub => sub != null).ToArray();
        var containers = Containers(entry.id, entry.contentContainers);
        subEntryCount += subEntries.Length;
        return new
        {
            entry.id, entry.parentId, entry.category, entry.title, entry.name, entry.subtitle,
            isCategory = categoryEntry != null, largeFormat = categoryEntry?.largeFormat ?? false,
            sort = categoryEntry?.sort ?? false, entry.sortString, entry.searchOnly,
            lockID = entry.iconLockID, entry.iconLockID, entry.iconPrefabID, entry.iconAssetName,
            entry.requiredDlcIds, entry.requiredAtLeastOneDlcIds, entry.forbiddenDlcIds,
            icon = Icon(entry.icon, entry.iconColor),
            entriesInCategory = categoryEntry?.entriesInCategory?.Where(child => !child.disabled).Select(child => child.id).ToArray(),
            subEntries, contentContainers = containers
        };
    }

    private object Sub(SubEntry entry) => new
    {
        entry.id, parentId = entry.parentEntryID, entry.parentEntryID, entry.title, entry.name, entry.subtitle,
        entry.sortString, entry.layoutPriority, entry.lockID,
        entry.requiredDlcIds, entry.requiredAtLeastOneDlcIds, entry.forbiddenDlcIds,
        icon = Icon(entry.icon, entry.iconColor),
        contentContainers = Containers(entry.id, entry.contentContainers),
        lockedContentContainer = Container(entry.id + "/locked", entry.lockedContentContainer)
    };

    private object[] Containers(string id, IEnumerable<ContentContainer> containers) =>
        containers?.Select((container, index) => Item(id + "/container/" + index,
            () => Container(id + "/container/" + index, container))).Where(container => container != null).ToArray();

    private object Container(string key, ContentContainer container) => container == null ? null : new
    {
        container.anchorID, container.contentLayout, container.lockID, container.showBeforeGeneratedContent,
        container.requiredDlcIds, container.forbiddenDlcIds,
        widgets = container.content?.Select((widget, index) => Item(key + "/widget/" + index + "/" + widget?.GetType().Name,
            () => Widget(key + "/widget/" + index, widget))).Where(widget => widget != null).ToArray()
    };

    private object Widget(string key, ICodexWidget widget)
    {
        if (widget == null) return null;
        var restrictions = (IHasDlcRestrictions)widget;
        var type = widget.GetType();
        return new
        {
            type = type.Name,
            preferredWidth = type.GetProperty("preferredWidth")?.GetValue(widget),
            preferredHeight = type.GetProperty("preferredHeight")?.GetValue(widget),
            requiredDlcIds = restrictions.GetRequiredDlcIds(),
            requiredAtLeastOneDlcIds = restrictions.GetAnyRequiredDlcIds(),
            forbiddenDlcIds = restrictions.GetForbiddenDlcIds(),
            data = WidgetData(key, widget)
        };
    }

    private object WidgetData(string key, ICodexWidget widget)
    {
        switch (widget)
        {
            case CodexText text:
                return new { text.text, text.style, text.messageID, text.stringKey, linkID = Link(text.text) };
            case CodexTextWithTooltip text:
                return new { text.text, text.tooltip, text.style, text.stringKey, linkID = Link(text.text) };
            case CodexImage image:
                return ImageData(image);
            case CodexLabelWithIcon label:
                return new
                {
                    label = Widget(key + "/label", label.label), icon = ImageData(label.icon),
                    label.stringKey, label.batchedAnimPrefabSourceID, label.spriteName,
                    linkID = (label as CodexLabelWithLargeIcon)?.linkID ?? Link(label.label?.text)
                };
            case CodexIndentedLabelWithIcon label:
                return new
                {
                    label = Widget(key + "/label", label.label), icon = ImageData(label.icon),
                    label.stringKey, label.batchedAnimPrefabSourceID, label.spriteName,
                    linkID = Link(label.label?.text)
                };
            case CodexVideo video:
                return new { video.name, video.videoName, video.overlayName, video.overlayTexts };
            case CodexPreTitleLinks links:
                return new { links = links.links?.Select(link => new
                {
                    text = STRINGS.UI.FormatAsLink(link.Item1, link.Item2), linkID = link.Item2,
                    iconId = link.Item3, icon = NamedIcon(link.Item3, Color.white)
                }).ToArray() };
            case CodexCollapsibleHeader header:
                var list = header as CodexElementCategoryList;
                return new
                {
                    label = Field<string>(header, "label"),
                    contents = Container(key + "/contents", Field<ContentContainer>(header, "contents")),
                    categoryTag = list?.categoryTag.Name,
                    items = list == null ? null : Assets.GetPrefabsWithTag(list.categoryTag)
                        .Select(prefab => Material(prefab.PrefabID(), name: prefab.GetProperName())).ToArray()
                };
            case CodexConversionPanel panel:
                return Conversion(panel);
            case CodexRecipePanel panel:
                return RecipePanel(panel);
            case CodexTemperatureTransitionPanel panel:
                return Transition(Field<Element>(panel, "sourceElement"),
                    Field<CodexTemperatureTransitionPanel.TransitionType>(panel, "transitionType"));
            case CodexConfigurableConsumerRecipePanel panel:
                return ConsumerOption(Field<IConfigurableConsumerOption>(panel, "data"));
            case CodexSpacer _:
            case CodexLargeSpacer _:
            case CodexDividerLine _:
            case CodexContentLockedIndicator _:
            case CodexCritterLifecycleWidget _:
                // These widgets have no additional model data.
                return null;
            default:
                errors.Add(new { item = key, error = "Unknown widget: " + widget.GetType().FullName });
                return null;
        }
    }

    private object ImageData(CodexImage image) => image == null ? null : new
    {
        image.spriteName, image.batchedAnimPrefabSourceID, image.elementIcon,
        icon = Icon(image.sprite, image.color)
    };

    private static readonly Regex LinkMarkup = new Regex("<link=[\"']?([^\"'>]+)[\"']?>");

    private static string Link(string text)
    {
        var match = LinkMarkup.Match(text ?? "");
        return match.Success ? match.Groups[1].Value : null;
    }

    private object NamedIcon(string name, Color color) =>
        string.IsNullOrEmpty(name) ? null : Icon(Assets.GetSprite(name), color);

    private object Material(Tag tag, float? amount = null, string formattedValue = null, string name = null) =>
        tag == Tag.Invalid ? null : Item("material/" + tag.Name, () =>
        {
            string text = name ?? tag.ProperName();
            var prefab = Assets.TryGetPrefab(tag);
            var edible = prefab == null ? null : prefab.GetComponent<Edible>();
            var element = ElementLoader.GetElement(tag);
            string tooltip = edible == null ? text : text + "\n    • " + string.Format(
                STRINGS.UI.GAMEOBJECTEFFECTS.FOOD_QUALITY, GameUtil.GetFormattedFoodQuality(edible.GetQuality()));
            return new
            {
                id = tag.Name, text, linkID = Link(text), tooltip, amount,
                formattedValue = formattedValue ?? (amount.HasValue ? GameUtil.GetFormattedByTag(tag, amount.Value) : null),
                icon = element != null ? Icon(Def.GetUISprite(element)) : prefab != null ? Icon(Def.GetUISprite(prefab))
                    : NamedIcon(tag.Name, Color.white) ?? Icon(Def.GetUISprite(tag))
            };
        });

    private object Usage(ElementUsage usage) => Item("usage/" + usage.tag.Name, () =>
    {
        if (usage.tag == Tag.Invalid) return null;
        var interval = usage.continuous ? GameUtil.TimeSlice.PerCycle : GameUtil.TimeSlice.None;
        var formatted = usage.customFormating == null
            ? GameUtil.GetFormattedByTag(usage.tag, usage.amount, interval)
            : usage.customFormating(usage.tag, usage.amount, usage.continuous);
        return (object)new { usage.continuous, item = Material(usage.tag, usage.amount, formatted) };
    });

    private object Conversion(CodexConversionPanel panel)
    {
        var converter = Field<GameObject>(panel, "Converter");
        return new
        {
            title = Field<string>(panel, "title"),
            from = Field<ElementUsage[]>(panel, "ins")?.Select(Usage).Where(value => value != null).ToArray(),
            to = Field<ElementUsage[]>(panel, "outs")?.Select(Usage).Where(value => value != null).ToArray(),
            fabricator = converter == null ? null : Material(converter.PrefabID(), name: converter.GetProperName()),
            aidIcon = panel.aidIcon == null ? null : new
            {
                panel.aidIcon.spriteName, panel.aidIcon.tooltip, linkID = Link(panel.aidIcon.tooltip),
                icon = Icon(Def.GetUISprite(panel.aidIcon.spriteName))
            }
        };
    }

    private object RecipePanel(CodexRecipePanel panel)
    {
        var complex = Field<ComplexRecipe>(panel, "complexRecipe");
        bool useFabricatorForTitle = Field<bool>(panel, "useFabricatorForTitle");
        if (complex != null)
        {
            var first = complex.fabricators.FirstOrDefault();
            var title = useFabricatorForTitle ? first : complex.results.FirstOrDefault().material;
            return new
            {
                panel.linkID, useFabricatorForTitle, title = title == Tag.Invalid ? null : title.ProperName(),
                complexRecipe = Complex(complex),
                fabricator = Material(first, complex.time, GameUtil.GetFormattedTime(complex.time))
            };
        }
        var recipe = Field<Recipe>(panel, "recipe");
        return recipe == null ? null : new
        {
            panel.linkID, title = recipe.Result.ProperName(),
            recipe = new
            {
                recipe.Name, recipe.recipeDescription, recipe.FabricationTime, recipe.TechUnlock,
                recipe.fabricators, recipe.ResultElementOverride, recipe.Type,
                ingredients = recipe.Ingredients?.Select(x => Material(x.tag, x.amount)).ToArray(),
                results = new[] { Material(recipe.Result, recipe.OutputUnits) },
                icon = Icon(recipe.Icon, recipe.IconColor)
            }
        };
    }

    private object ConsumerOption(IConfigurableConsumerOption option) => option == null ? null : new
    {
        title = option.GetName().ToString(), description = option.GetDescription().ToString(),
        icon = Icon(option.GetIcon(), Color.white),
        ingredients = option.GetIngredients()?.Select(ingredient => new
        {
            amount = ingredient.GetAmount(),
            alternatives = ingredient.GetIDSets()?.Select(tag => Material(tag, ingredient.GetAmount())).ToArray()
        }).ToArray()
    };

    private object Transition(Element source, CodexTemperatureTransitionPanel.TransitionType type)
    {
        if (source == null) return null;
        bool cool = type == CodexTemperatureTransitionPanel.TransitionType.COOL;
        bool heat = type == CodexTemperatureTransitionPanel.TransitionType.HEAT;
        bool sublimate = type == CodexTemperatureTransitionPanel.TransitionType.SUBLIMATE;
        float? temperature = cool ? source.lowTemp : heat ? source.highTemp : (float?)null;
        float amount = temperature.HasValue ? 1f : source.sublimateEfficiency;
        float rate = cool ? source.lowTempTransitionOreMassConversion : heat ? source.highTempTransitionOreMassConversion
            : sublimate ? source.sublimateRate : source.offGasPercentage;
        var primary = cool ? source.lowTempTransition : heat ? source.highTempTransition
            : ElementLoader.FindElementByHash(source.sublimateId);
        if (primary == null && sublimate)
        {
            var prefab = Assets.TryGetPrefab(source.tag);
            var component = prefab == null ? null : prefab.GetComponent<Sublimates>();
            if (component != null)
            {
                primary = ElementLoader.FindElementByHash(component.info.sublimatedElement);
                amount = component.info.massPower;
                rate = component.info.sublimationRate;
            }
        }
        var secondary = !temperature.HasValue ? null : ElementLoader.FindElementByHash(
            cool ? source.lowTempTransitionOreID : source.highTempTransitionOreID);
        string text = temperature.HasValue ? GameUtil.GetFormattedTemperature(temperature.Value)
            : sublimate ? CODEX.FORMAT_STRINGS.SUBLIMATION_NAME : CODEX.FORMAT_STRINGS.OFFGASS_NAME;
        string tooltip = temperature.HasValue
            ? GameUtil.SafeStringFormat(cool ? CODEX.FORMAT_STRINGS.TEMPERATURE_UNDER : CODEX.FORMAT_STRINGS.TEMPERATURE_OVER, text)
            : GameUtil.SafeStringFormat(sublimate ? CODEX.FORMAT_STRINGS.SUBLIMATION_TRESHOLD :
                CODEX.FORMAT_STRINGS.OFFGASS_TRESHOLD, GameUtil.GetFormattedMass(1.8f));
        return new
        {
            transitionType = type, temperature, rate, text, tooltip,
            title = primary == null ? null : secondary == null
                ? string.Format(CODEX.FORMAT_STRINGS.TRANSITION_LABEL_TO_ONE_ELEMENT, source.name, primary.name)
                : string.Format(CODEX.FORMAT_STRINGS.TRANSITION_LABEL_TO_TWO_ELEMENTS, source.name, primary.name, secondary.name),
            icon = NamedIcon(cool ? "crew_state_temp_down" : heat ? "crew_state_temp_up" :
                sublimate ? "codex_sublimation" : "codex_offgas", cool ? Color.blue : heat ? Color.red :
                sublimate ? new Color(0.23137255f, 0.56078434f, 2f / 3f) : new Color(0, 0.2901961f, 0.38431373f)),
            from = new[] { Material(source.tag, 1, GameUtil.GetFormattedMass(1f), source.name) },
            to = new[]
            {
                primary == null ? null : Material(primary.tag, amount - (secondary == null ? 0f : rate),
                    GameUtil.GetFormattedMass(amount - (secondary == null ? 0f : rate)), primary.name),
                secondary == null ? null : Material(secondary.tag, rate * amount,
                    GameUtil.GetFormattedMass(rate * amount) + " " + secondary.name, secondary.name)
            }.Where(value => value != null).ToArray()
        };
    }

    private object ExportElement(Element element)
    {
        var sublimate = ElementLoader.FindElementByHash(element.sublimateId);
        if (sublimate == null)
        {
            var component = Assets.TryGetPrefab(element.tag)?.GetComponent<Sublimates>();
            if (component != null) sublimate = ElementLoader.FindElementByHash(component.info.sublimatedElement);
        }
        return new
        {
            element.id, localizedName = element.name, element.description, element.state, element.dlcId, element.disabled,
            element.specificHeatCapacity, element.thermalConductivity, element.lowTemp, element.highTemp,
            element.lowTempTransitionTarget, element.highTempTransitionTarget,
            lowTempTransitionOreID = ElementLoader.FindElementByHash(element.lowTempTransitionOreID)?.id,
            element.lowTempTransitionOreMassConversion,
            highTempTransitionOreID = ElementLoader.FindElementByHash(element.highTempTransitionOreID)?.id,
            element.highTempTransitionOreMassConversion,
            sublimateTarget = sublimate?.id,
            element.offGasPercentage,
            element.molarMass,
            uiColourHex = ColorUtility.ToHtmlStringRGBA(element.substance.uiColour),
            icon = Icon(Def.GetUISprite(element))
        };
    }
}
