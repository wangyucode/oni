using System;
using System.Collections.Generic;
using System.Linq;
using Klei.AI;

using UnityEngine;

internal sealed partial class WikiExport
{
    private sealed class CalculatorData
    {
        public object[] buildings;
        public object[] complexRecipes;
        public object[] foods;
        public object[] plants;
        public object[] critters;
        public object[] geysers;
        public object duplicant;
        public object difficulty;
        public object plantBuffs;
        public object critterMechanics;
        public object[] compostables;
        public object rockets;
    }

    private object[] Records<T>(string group, IEnumerable<T> items, Func<T, string> id, Func<T, object> export) =>
        items.Select(item => Item(group + "/" + id(item), () => export(item))).Where(item => item != null).ToArray();

    private CalculatorData Calculator()
    {
        var plants = Assets.GetPrefabsWithComponent<Harvestable>()
            .Concat(Assets.GetPrefabsWithComponent<WiltCondition>())
            .Concat(Assets.GetPrefabsWithComponent<Crop>()).Distinct();
        var critters = Assets.GetPrefabsWithComponent<CreatureBrain>()
            .Concat(Assets.GetPrefabsWithTag(GameTags.Egg)).Distinct();
        return new CalculatorData
        {
            buildings = Records("building", Assets.BuildingDefs.Where(def => !def.Deprecated && !def.DebugOnly),
                def => def.PrefabID, Building),
            complexRecipes = Records("recipe", ComplexRecipeManager.Get().recipes, recipe => recipe.id, Complex),
            foods = Records("food", EdiblesManager.GetAllFoodTypes(), food => food.Id, food => new
            {
                id = food.Id, name = food.Name, caloriesPerUnit = food.CaloriesPerUnit / 1000f,
                quality = food.Quality, canRot = food.CanRot, spoilTime = food.SpoilTime,
                canEatDirectly = food.CaloriesPerUnit > 0 && Assets.TryGetPrefab(food.Id)?.GetComponent<Edible>() != null
            }),
            plants = Records("plant", plants, prefab => prefab.name, Plant),
            critters = Records("critter", critters, prefab => prefab.name, Critter),
            geysers = Records("geyser", Assets.GetPrefabsWithComponent<GeyserConfigurator>(), prefab => prefab.name, Geyser),
            duplicant = Item("duplicant", Duplicant),
            difficulty = Item("difficulty", Difficulty),
            plantBuffs = Item("plantBuffs", PlantBuffs),
            critterMechanics = Item("critterMechanics", CritterMechanics),
            rockets = Item("rockets", Rockets),
            compostables = Records("compostable", Assets.GetPrefabsWithTag(new Tag("Compostable")), prefab => prefab.name, prefab => new
            {
                id = prefab.PrefabID().Name, item = Material(prefab.PrefabID(), name: prefab.GetProperName()),
                mass = (prefab.PrefabID().Name.StartsWith("Compost")
                    ? Assets.TryGetPrefab(prefab.PrefabID().Name.Substring("Compost".Length)) : prefab)
                    ?.GetComponent<PrimaryElement>()?.Mass ?? 0f
            })
        };
    }

    private object Rockets()
    {
        object Module(string id, IBuildingConfig config)
        {
            var def = Assets.GetBuildingDef(id) ?? config.CreateBuildingDef();
            var prefab = def.BuildingComplete;
            var engine = prefab?.GetComponent<RocketEngine>();
            var tank = prefab?.GetComponent<FuelTank>();
            var oxidizerTank = prefab?.GetComponent<OxidizerTank>();
            var booster = prefab?.GetComponent<SolidBooster>();
            var isSteam = id == SteamEngineConfig.ID;
            var isKerosene = id == KeroseneEngineConfig.ID;
            var isHydrogen = id == HydrogenEngineConfig.ID;
            var isBooster = id == SolidBoosterConfig.ID;
            float? efficiency = engine?.efficiency ?? (isSteam ? TUNING.ROCKETRY.ENGINE_EFFICIENCY.WEAK
                : isKerosene ? TUNING.ROCKETRY.ENGINE_EFFICIENCY.MEDIUM
                : isHydrogen ? TUNING.ROCKETRY.ENGINE_EFFICIENCY.STRONG
                : isBooster ? TUNING.ROCKETRY.ENGINE_EFFICIENCY.BOOSTER : (float?)null);
            var fuel = isSteam ? SimHashes.Steam : isKerosene ? SimHashes.Petroleum
                : isHydrogen ? SimHashes.LiquidHydrogen : SimHashes.Iron;
            float? capacity = tank != null ? tank.physicalFuelCapacity : oxidizerTank?.maxFillMass;
            if (capacity == null)
            {
                if (isSteam || id == LiquidFuelTankConfig.ID) capacity = LiquidFuelTankConfig.FuelCapacity;
                else if (id == OxidizerTankConfig.ID) capacity = OxidizerTankConfig.FuelCapacity;
                else if (id == OxidizerTankLiquidConfig.ID) capacity = OxidizerTankLiquidConfig.FuelCapacity;
            }
            object icon = null;
            try { icon = Icon(Def.GetUISprite(id)); }
            catch (Exception) { /* The base-game prefab may be unavailable in a DLC save. */ }
            return new
            {
                prefabId = id, name = def.Name, icon,
                mass = def.Mass.Sum(), efficiency,
                fuelTag = engine != null ? engine.fuelTag.Name : efficiency.HasValue ? fuel.CreateTag().Name : null,
                requireOxidizer = engine != null ? (bool?)engine.requireOxidizer
                    : isSteam ? false : isKerosene || isHydrogen || isBooster ? true : (bool?)null,
                exhaustElement = engine != null ? engine.exhaustElement.ToString()
                    : isSteam || isHydrogen ? SimHashes.Steam.ToString()
                    : isKerosene || isBooster ? SimHashes.CarbonDioxide.ToString() : null,
                capacity,
                boosterCapacity = booster != null ? (float?)booster.fuelStorage.capacityKg
                    : isBooster ? SolidBoosterConfig.capacity * 2f : (float?)null,
                fuelMassPerBooster = isBooster ? (float?)SolidBoosterConfig.capacity : null,
                oxidizerTag = isBooster ? GameTags.OxyRock.Name : null
            };
        }

        return new
        {
            engines = new[] { Module(SteamEngineConfig.ID, new SteamEngineConfig()), Module(KeroseneEngineConfig.ID, new KeroseneEngineConfig()), Module(HydrogenEngineConfig.ID, new HydrogenEngineConfig()) },
            tanks = new[] { Module(LiquidFuelTankConfig.ID, new LiquidFuelTankConfig()), Module(OxidizerTankConfig.ID, new OxidizerTankConfig()), Module(OxidizerTankLiquidConfig.ID, new OxidizerTankLiquidConfig()) },
            booster = Module(SolidBoosterConfig.ID, new SolidBoosterConfig()),
            modules = new[] { Module(CommandModuleConfig.ID, new CommandModuleConfig()), Module(ResearchModuleConfig.ID, new ResearchModuleConfig()), Module(SolidCargoBayConfig.ID, new SolidCargoBayConfig()),
                Module(LiquidCargoBayConfig.ID, new LiquidCargoBayConfig()), Module(GasCargoBayConfig.ID, new GasCargoBayConfig()), Module(SpecialCargoBayConfig.ID, new SpecialCargoBayConfig()), Module(TouristModuleConfig.ID, new TouristModuleConfig()) },
            oxidizers = RocketStats.oxidizerEfficiencies.Select(entry => new { tag = entry.Key.Name, name = entry.Key.ProperName(), efficiency = entry.Value }).ToArray(),
            constants = new { massPenaltyDivisor = TUNING.ROCKETRY.MASS_PENALTY_DIVISOR, massPenaltyExponent = TUNING.ROCKETRY.MASS_PENALTY_EXPONENT }
        };
    }

    private object Building(BuildingDef def)
    {
        var prefab = def.BuildingComplete;
        var converter = prefab.GetComponent<ElementConverter>();
        var generator = prefab.GetComponent<EnergyGenerator>();
        var consumer = prefab.GetComponent<ElementConsumer>();
        var toilet = prefab.GetComponent<Toilet>();
        var flushToilet = prefab.GetComponent<FlushToilet>();
        return new
        {
            id = def.PrefabID, name = prefab.GetProperName(), dlc = Dlc(def), icon = Icon(Def.GetUISprite(def.PrefabID)),
            powerConsumption = def.EnergyConsumptionWhenActive, powerGeneration = def.GeneratorWattageRating,
            def.GeneratorBaseCapacity, exhaustHeat = def.ExhaustKilowattsWhenActive,
            selfHeat = def.SelfHeatKilowattsWhenActive, overheatTemp = def.OverheatTemperature,
            def.RequiresPowerInput, def.RequiresPowerOutput, def.InputConduitType, def.OutputConduitType,
            toilet = toilet == null ? null : new
            {
                toilet.dirtUsedPerFlush, dirt = Material(SimHashes.Dirt.CreateTag()),
                toilet.solidWastePerUse, solidWaste = Material(toilet.solidWastePerUse.elementID.CreateTag()),
                toilet.solidWasteTemperature, toilet.gasWasteWhenFull, toilet.maxFlushes,
                toilet.diseaseId, toilet.diseasePerFlush, toilet.diseaseOnDupePerFlush
            },
            flushToilet = flushToilet == null ? null : new
            {
                flushToilet.massConsumedPerUse, water = Material(FlushToilet.WaterTag),
                flushToilet.massEmittedPerUse, outputElement = SimHashes.DirtyWater,
                output = Material(SimHashes.DirtyWater.CreateTag()), flushToilet.newPeeTemperature,
                flushToilet.diseaseId, flushToilet.diseasePerFlush, flushToilet.diseaseOnDupePerFlush,
                flushToilet.requireOutput
            },
            elementConverter = converter == null ? null : Converter(converter),
            elementConverters = prefab.GetComponents<ElementConverter>().Select(Converter).ToArray(),
            energyGenerator = generator == null ? null : new
            {
                meterTag = generator.formula.meterTag.Name,
                inputs = generator.formula.inputs?.Select(item => new
                {
                    tag = item.tag.Name, item.consumptionRate, item.maxStoredMass, material = Material(item.tag)
                }).ToArray(),
                outputs = generator.formula.outputs?.Select(item => new
                {
                    item.element, item.creationRate, item.store, item.minTemperature,
                    offset = new { item.emitOffset.x, item.emitOffset.y }, material = Material(item.element.CreateTag())
                }).ToArray()
            },
            elementConsumer = consumer == null ? null : new
            {
                consumer.elementToConsume, consumer.consumptionRate, consumer.consumptionRadius,
                consumer.minimumMass, consumer.capacityKG, consumer.configuration, consumer.storeOnConsume,
                item = Material(consumer.elementToConsume.CreateTag())
            }
        };
    }

    private object Converter(ElementConverter converter) => new
    {
        converter.inputIsCategory,
        consumedElements = converter.consumedElements?.Select(element => new
        {
            tag = element.Tag.Name, element.MassConsumptionRate, element.IsActive, item = Material(element.Tag)
        }).ToArray(),
        outputElements = converter.outputElements?.Select(element => new
        {
            element.elementHash, element.massGenerationRate, element.IsActive, element.minOutputTemperature,
            element.useEntityTemperature, element.storeOutput, element.diseaseWeight,
            element.addedDiseaseIdx, element.addedDiseaseCount,
            outputOffset = new { element.outputElementOffset.x, element.outputElementOffset.y },
            item = Material(element.elementHash.CreateTag())
        }).ToArray()
    };

    private object Complex(ComplexRecipe recipe) => new
    {
        recipe.id, recipe.recipeCategoryID, recipe.description, recipe.time, recipe.consumedHEP, recipe.producedHEP,
        recipe.requiredTech, recipe.nameDisplay, dlc = Dlc(recipe),
        fabricators = recipe.fabricators?.Select(tag => tag.Name).ToArray(),
        fabricatorItems = recipe.fabricators?.Select(tag => Material(tag, recipe.time,
            GameUtil.GetFormattedTime(recipe.time))).ToArray(),
        ingredients = recipe.ingredients?.Select(RecipeElement).ToArray(),
        results = recipe.results?.Select(RecipeElement).ToArray()
    };

    private object RecipeElement(ComplexRecipe.RecipeElement element) => new
    {
        material = element.material.Name, element.amount, element.temperatureOperation,
        element.storeElement, element.inheritElement, element.facadeID, element.doNotConsume,
        possibleMaterials = element.possibleMaterials?.Select(tag => tag.Name).ToArray(),
        element.possibleMaterialAmounts, item = Material(element.material, element.amount),
        alternatives = element.possibleMaterials?.Select(tag => Material(tag)).ToArray()
    };

    private object Plant(GameObject prefab)
    {
        var id = prefab.GetComponent<KPrefabID>();
        if (HiddenPrefab(id)) return null;
        var crop = prefab.GetComponent<Crop>();
        var growing = prefab.GetComponent<Growing>();
        var seed = prefab.GetComponent<SeedProducer>();
        var irrigation = prefab.GetDef<IrrigationMonitor.Def>();
        var fertilization = prefab.GetDef<FertilizationMonitor.Def>();
        var consumer = prefab.GetComponent<ElementConsumer>();
        var trap = prefab.GetComponent<CritterTrapPlant>();
        var oxyCoral = prefab.GetDef<OxyCoral.Def>();
        var oxyfern = prefab.GetComponent<Oxyfern>();
        var sapTree = prefab.GetDef<SapTree.Def>();
        var spaceTree = prefab.GetDef<SpaceTreePlant.Def>();
        var branchGrower = prefab.GetDef<PlantBranchGrower.Def>();
        var vineMother = prefab.GetDef<VineMother.Def>();
        var seaTreeRoot = prefab.GetDef<SeaTreeRoot.Def>();

        string branchPrefabName = branchGrower?.BRANCH_PREFAB_NAME
            ?? vineMother?.BRANCH_PREFAB_NAME
            ?? seaTreeRoot?.BRANCH_PREFAB_NAME
            ?? (spaceTree != null ? SpaceTreeBranchConfig.ID : null);
        int maxBranchCount = branchGrower != null ? branchGrower.MAX_BRANCH_COUNT
            : vineMother != null ? VineMotherConfig.MAX_BRANCH_NETWORK_COUNT * 2
            : seaTreeRoot != null ? seaTreeRoot.MAX_BRANCH_COUNT
            : spaceTree != null ? SpaceTreeConfig.MAX_BRANCH_NUMBER : 0;
        var branchPrefab = string.IsNullOrEmpty(branchPrefabName) ? null : Assets.TryGetPrefab(branchPrefabName);
        var branchCrop = branchPrefab?.GetComponent<Crop>();

        float? domesticGasRate = consumer == null ? (float?)null
            : id.PrefabTag.Name == BlueGrassConfig.ID ? BlueGrassConfig.CO2_RATE
            : id.PrefabTag.Name == DinofernConfig.ID ? DinofernConfig.CHLORINE_CONSUMPTION_RATE
            : id.PrefabTag.Name == OxyfernConfig.ID ? OxyfernConfig.CO2_RATE
            : id.PrefabTag.Name == SaltPlantConfig.ID ? SaltPlantConfig.CHLORINE_CONSUMPTION_RATE
            : consumer.consumptionRate;
        bool wildGasScales = id.PrefabTag.Name == BlueGrassConfig.ID
            || id.PrefabTag.Name == DinofernConfig.ID
            || id.PrefabTag.Name == OxyfernConfig.ID;

        return new
        {
            id = id.PrefabTag.Name, name = prefab.GetProperName(), dlc = Dlc(id), icon = Icon(Def.GetUISprite(prefab)),
            canTinker = prefab.GetComponent<Tinkerable>() != null,
            requiresPollination = prefab.GetDef<PollinationMonitor.Def>() != null,
            isAquatic = id.HasTag(GameTags.PlantIsAquatic),
            crop = crop == null ? null : new
            {
                crop.cropVal.cropDuration, crop.cropVal.renewable,
                products = crop.cropVal.products?.Select(product => new
                {
                    product.cropId, product.quantity, item = Material(product.cropId.ToTag(), product.quantity)
                }).ToArray()
            },
            growing = growing == null ? null : new { growing.GROWTH_RATE, growing.WILD_GROWTH_RATE },
            seedProducer = seed == null ? null : new
            {
                seed.seedInfo.seedId, seed.seedInfo.productionType, seed.seedInfo.newSeedsProduced,
                item = string.IsNullOrEmpty(seed.seedInfo.seedId) ? null : Material(seed.seedInfo.seedId.ToTag())
            },
            irrigation = irrigation == null ? null : new
            {
                wrongIrrigationTestTag = irrigation.wrongIrrigationTestTag.Name,
                consumedElements = PlantInputs(irrigation.consumedElements)
            },
            fertilization = fertilization == null ? null : PlantInputs(fertilization.consumedElements),
            elementConsumer = consumer == null ? null : new
            {
                consumer.elementToConsume,
                consumptionRate = domesticGasRate.Value,
                wildConsumptionRate = wildGasScales ? domesticGasRate.Value * 0.25f : domesticGasRate.Value,
                item = Material(consumer.elementToConsume.CreateTag())
            },
            critterTrap = trap == null ? null : new
            {
                trap.outputElement,
                trap.gasOutputRate,
                item = Material(trap.outputElement.CreateTag())
            },
            oxyCoral = oxyCoral == null ? null : new
            {
                oxygenProductionRate = oxyCoral.OxygenProductionRate,
                minLuxRequired = oxyCoral.MinLuxRequired,
                wildMultiplier = 0.25f,
                outputElement = SimHashes.Oxygen,
                item = Material(SimHashes.Oxygen.CreateTag())
            },
            oxyfern = oxyfern == null ? null : new
            {
                co2Rate = OxyfernConfig.CO2_RATE,
                oxygenRate = OxyfernConfig.OXYGEN_RATE,
                wildMultiplier = 0.25f,
                outputElement = SimHashes.Oxygen,
                item = Material(SimHashes.Oxygen.CreateTag())
            },
            sapTree = sapTree == null ? null : new
            {
                sapTree.massEatRate,
                sapTree.kcalorieToKGConversionRatio,
                sapTree.oozeRate,
                outputElement = SimHashes.Resin,
                item = Material(SimHashes.Resin.CreateTag())
            },
            spaceTree = spaceTree == null ? null : new
            {
                optimalAmountOfBranches = spaceTree.OptimalAmountOfBranches,
                optimalProductionDuration = spaceTree.OptimalProductionDuration,
                wildSpeedModifier = SpaceTreePlant.WILD_PLANTED_SUGAR_WATER_PRODUCTION_SPEED_MODIFIER,
                optimalLux = SpaceTreeConfig.OPTIMAL_LUX,
                sugarWaterCapacity = SpaceTreeConfig.SUGAR_WATER_CAPACITY,
                productElement = spaceTree.productElement.id,
                productItem = Material(spaceTree.productElement.tag),
                branchWoodAmount = SpaceTreeBranchConfig.WOOD_AMOUNT,
                branchGrowthDuration = SpaceTreeBranchConfig.GROWTH_DURATION,
                woodItem = Material(SimHashes.WoodLog.CreateTag())
            },
            branch = branchPrefab == null ? null : new
            {
                prefabId = branchPrefabName,
                maxBranchCount,
                canTinker = branchPrefab.GetComponent<Tinkerable>() != null,
                crop = branchCrop == null ? null : new
                {
                    branchCrop.cropVal.cropDuration,
                    branchCrop.cropVal.renewable,
                    products = branchCrop.cropVal.products?.Select(product => new
                    {
                        product.cropId, product.quantity, item = Material(product.cropId.ToTag(), product.quantity)
                    }).ToArray()
                }
            }
        };
    }

    private object PlantInputs(PlantElementAbsorber.ConsumeInfo[] elements) => elements?.Select(element => new
    {
        tag = element.tag.Name, element.massConsumptionRate, item = Material(element.tag)
    }).ToArray();

    private object Critter(GameObject prefab)
    {
        var id = prefab.GetComponent<KPrefabID>();
        if (HiddenPrefab(id) || id.HasTag(GameTags.Robot)) return null;
        var calories = prefab.GetDef<CreatureCalorieMonitor.Def>();
        var diet = DietManager.Instance?.GetPrefabDiet(prefab) ?? calories?.diet;
        var producer = prefab.GetComponent<CaloriesConsumedElementProducer>();
        var butcher = prefab.GetComponent<Butcherable>();
        var fertility = prefab.GetDef<FertilityMonitor.Def>();
        var incubation = prefab.GetDef<IncubationMonitor.Def>();
        var dropper = prefab.GetDef<ElementDropperMonitor.Def>();
        var molt = prefab.GetDef<MoltDropperMonitor.Def>();
        var scale = prefab.GetDef<ScaleGrowthMonitor.Def>();
        var milk = prefab.GetDef<MilkProductionMonitor.Def>();
        var beckoning = prefab.GetDef<BeckoningMonitor.Def>();
        var baby = prefab.GetDef<BabyMonitor.Def>();
        var wfs = prefab.GetDef<WellFedShearable.Def>();
        var fs = prefab.GetDef<FertilityShearable.Def>();
        var modifiers = prefab.GetComponent<Modifiers>()?.initialTraits
            ?.Select(traitId => Db.Get().traits.TryGet(traitId))
            .Where(trait => trait != null).SelectMany(trait => trait.SelfModifiers).ToArray();
        var lifespan = modifiers?.FirstOrDefault(mod => mod.AttributeId == Db.Get().Amounts.Age.maxAttribute.Id);
        var mucus = modifiers?.FirstOrDefault(mod => mod.AttributeId == Db.Get().Amounts.Mucus.deltaAttribute.Id);
        return new
        {
            id = id.PrefabTag.Name, name = prefab.GetProperName(), dlc = Dlc(id), icon = Icon(Def.GetUISprite(prefab)),
            lifespan = lifespan?.Value,
            canBeTamed = prefab.GetDef<WildnessMonitor.Def>() != null,
            babyMonitor = baby == null ? null : new
            {
                adultPrefab = baby.adultPrefab.Name, baby.adultThreshold, baby.onGrowDropID, baby.onGrowDropUnits,
                item = string.IsNullOrEmpty(baby.onGrowDropID) ? null : Material(baby.onGrowDropID.ToTag(), baby.onGrowDropUnits)
            },
            mucus = mucus == null ? null : new
            {
                perSecond = mucus.Value, perCycle = mucus.Value * 600f,
                dryLandBonusPerCycle = SnailTuning.MUCUS_PER_CYCLE_DRY_LAND_BONUS,
                element = SimHashes.Mucus, item = Material(SimHashes.Mucus.CreateTag())
            },
            diet = diet?.infos?.Select(food => new
            {
                consumedTags = food.consumedTags?.Select(tag => tag.Name).ToArray(),
                food.caloriesPerKg, food.producedConversionRate, producedElement = food.producedElement.Name,
                food.diseaseIdx, food.diseasePerKgProduced, food.emmitDiseaseOnCell, food.produceSolidTile, food.foodType,
                inputs = food.consumedTags?.Select(tag => Material(tag)).ToArray(), output = Material(food.producedElement)
            }).ToArray(),
            creatureCalorieMonitor = calories == null ? null : new
            {
                calories.hungryRatio, calories.minConsumedCaloriesBeforePooping, calories.maxPoopSizeKG,
                calories.minimumTimeBeforePooping, calories.deathTimer
            },
            caloriesConsumedElementProducer = producer == null ? null : new
            {
                producer.producedElement, producer.kgProducedPerKcalConsumed, item = Material(producer.producedElement.CreateTag())
            },
            butcherable = butcher?.drops?.Select(drop => new
            {
                id = drop.Key, amount = drop.Value, item = Material(drop.Key.ToTag(), drop.Value)
            }).ToArray(),
            fertility = fertility == null ? null : new
            {
                eggPrefab = fertility.eggPrefab.Name, fertility.baseFertileCycles, egg = Material(fertility.eggPrefab),
                breedingWeights = fertility.initialBreedingWeights?.Select(weight => new
                {
                    egg = weight.egg.Name, weight.weight, item = Material(weight.egg)
                }).ToArray()
            },
            incubation = incubation == null ? null : new
            {
                incubation.preventEggDrops, incubation.eggShellRatio, incubation.baseIncubationRate,
                eggMass = prefab.GetComponent<PrimaryElement>()?.Mass ?? 0f,
                spawnedCreature = incubation.spawnedCreature.Name, item = Material(incubation.spawnedCreature)
            },
            elementDropper = dropper == null ? null : new
            {
                dropper.dirtyEmitElement, dropper.dirtyProbabilityPercent, dropper.dirtyCellToTargetMass,
                dropper.dirtyMassPerDirty, dropper.dirtyMassReleaseOnDeath, dropper.emitDiseaseIdx, dropper.emitDiseasePerKg,
                item = Material(dropper.dirtyEmitElement.CreateTag())
            },
            molt = molt == null ? null : new
            {
                molt.synchWithBehaviour, molt.onGrowDropID, molt.massToDrop, molt.amountName,
                item = string.IsNullOrEmpty(molt.onGrowDropID) ? null : Material(molt.onGrowDropID.ToTag(), molt.massToDrop)
            },
            scaleGrowth = scale == null ? null : new
            {
                scale.levelCount, scale.defaultGrowthRate, scale.targetAtmosphere, scale.dropMass,
                itemDroppedOnShear = scale.itemDroppedOnShear.Name, item = Material(scale.itemDroppedOnShear, scale.dropMass)
            },
            wellFedShearable = wfs == null ? null : new
            {
                wfs.effectId, wfs.caloriesPerCycle, wfs.growthDurationCycles, wfs.dropMass,
                itemDroppedOnShear = wfs.itemDroppedOnShear.Name,
                requiredDiet = wfs.requiredDiet.IsValid ? wfs.requiredDiet.Name : null,
                item = Material(wfs.itemDroppedOnShear, wfs.dropMass)
            },
            fertilityShearable = fs == null ? null : new
            {
                fs.milkElement, fs.dropMass, fs.minimumFertility, fs.percentFertilityConsumedPerMilking,
                fs.requiresHappy, fs.suppressedByElderly, item = Material(fs.milkElement.CreateTag(), fs.dropMass)
            },
            milkProduction = milk == null ? null : new
            {
                milk.element, milk.effectId, milk.Capacity, milk.CaloriesPerCycle, milk.HappinessRequired,
                baseDelta = Db.Get().Amounts.MilkProduction.deltaAttribute.BaseValue,
                calorieDelta = modifiers?.Where(mod => mod.AttributeId == Db.Get().Amounts.Calories.deltaAttribute.Id).Sum(mod => mod.Value),
                effectCaloriesPerCycle = milk.effectId == null ? beckoning?.caloriesPerCycle : milk.CaloriesPerCycle,
                effect = ExportEffect(milk.effectId ?? beckoning?.effectId),
                item = Material(milk.element.CreateTag())
            }
        };
    }

    private static bool HiddenPrefab(KPrefabID id) =>
        id == null || id.HasTag(GameTags.DeprecatedContent) || id.HasTag(GameTags.HideFromCodex);

    private object Geyser(GameObject prefab)
    {
        var config = prefab.GetComponent<GeyserConfigurator>();
        var type = GeyserConfigurator.FindType(config.presetType);
        if (type == null || type.id == GeyserConfigurator.GeyserType.BLANK_ID) return null;
        return new
        {
            type.id, prefabId = prefab.PrefabID().Name, name = prefab.GetProperName(),
            type.element, type.temperature, type.geyserTemperature, type.maxPressure, type.shape,
            type.minRatePerCycle, type.maxRatePerCycle, type.minIterationLength, type.maxIterationLength,
            type.minIterationPercent, type.maxIterationPercent, type.minYearLength, type.maxYearLength,
            type.minYearPercent, type.maxYearPercent,
            dlc = Dlc(prefab.GetComponent<KPrefabID>()), type.requiredDlcIds, type.forbiddenDlcIds,
            icon = Icon(Def.GetUISprite(prefab)), output = Material(type.element.CreateTag())
        };
    }

    private static object Duplicant()
    {
        var stats = TUNING.DUPLICANTSTATS.STANDARD;
        var baseline = stats.BaseStats;
        var contaminatedLungs = Db.Get().effects.TryGet("ContaminatedLungs")
            ?.SelfModifiers?.FirstOrDefault(m => m.AttributeId == "AirConsumptionRate");
        return new
        {
            oxygenUsedPerSecond = baseline.OXYGEN_USED_PER_SECOND,
            contaminatedLungsAirDelta = contaminatedLungs?.Value ?? 0f,
            contaminatedLungsIsMultiplier = contaminatedLungs?.IsMultiplier ?? false,
            oxygenToCo2Conversion = baseline.OXYGEN_TO_CO2_CONVERSION,
            minCo2ToEmit = baseline.MIN_CO2_TO_EMIT,
            caloriesBurnedPerCycle = baseline.CALORIES_BURNED_PER_CYCLE,
            caloriesBurnedPerSecond = baseline.CALORIES_BURNED_PER_SECOND,
            maxCalories = baseline.MAX_CALORIES,
            bladderIncreasePerSecond = baseline.BLADDER_INCREASE_PER_SECOND,
            peePerFloorPee = stats.Secretions.PEE_PER_FLOOR_PEE,
            floorPeeElement = SimHashes.DirtyWater,
            peePerToiletPee = stats.Secretions.PEE_PER_TOILET_PEE,
            heatKilowatts = baseline.DUPLICANT_BASE_GENERATION_KILOWATTS,
            bionicBaseWatts = BionicBatteryMonitor.DEFAULT_WATTS
        };
    }

    private static object Difficulty()
    {
        var wattageMap = typeof(BionicBatteryMonitor)
            .GetField("difficultyWattages", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static)
            ?.GetValue(null) as System.Collections.Generic.Dictionary<string, BionicBatteryMonitor.WattageModifier>;
        var calorieBurn = Klei.CustomSettings.CustomGameSettingConfigs.CalorieBurn as Klei.CustomSettings.ListSettingConfig;
        var bionicWattage = Klei.CustomSettings.CustomGameSettingConfigs.BionicWattage as Klei.CustomSettings.ListSettingConfig;
        return new
        {
            calorieBurn = calorieBurn?.levels?.Select(level => new
            {
                level.id, level.label, level.tooltip,
                multiplier = level.id switch
                {
                    "VeryHard" => 2.0f,
                    "Hard" => 1.5f,
                    "Easy" => 0.5f,
                    "Disabled" => 0.0f,
                    _ => 1.0f
                }
            }).ToArray(),
            bionicWattage = bionicWattage?.levels?.Select(level => new
            {
                level.id, level.label, level.tooltip,
                deltaWatts = wattageMap != null && wattageMap.TryGetValue(level.id, out var mod) ? mod.value : 0f
            }).ToArray()
        };
    }

    private static object EffectModifiers(Effect effect) => effect?.SelfModifiers?.Select(m => new
    {
        m.AttributeId, m.Value, m.IsMultiplier
    }).ToArray();

    private static object CritterMechanics()
    {
        var def = new HappinessMonitor.Def();
        var wildness = Assets.TryGetPrefab("Hatch")?.GetDef<WildnessMonitor.Def>();
        var happiness = new HappinessMonitor();
        happiness.CreateStates(happiness);
        happiness.BindStates();
        happiness.InitializeStates(out _);
        var baby = new BabyMonitor();
        baby.CreateStates(baby);
        baby.BindStates();
        baby.InitializeStates(out _);
        Effect HappinessEffect(string name) => (Effect)typeof(HappinessMonitor)
            .GetField(name, System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).GetValue(happiness);
        return new
        {
            reproductionHappinessMultiplier = typeof(HappinessMonitor).GetField("REPRODUCTION_HAPPINESS_MULTIPLIER",
                System.Reflection.BindingFlags.Static | System.Reflection.BindingFlags.NonPublic).GetRawConstantValue(),
            def.happyThreshold, def.glumThreshold, def.miserableThreshold,
            ranchedEffect = ExportEffect("Ranched"),
            wildEffect = EffectModifiers(wildness?.wildEffect),
            tameEffect = EffectModifiers(wildness?.tameEffect),
            glumTameEffect = EffectModifiers(HappinessEffect("glumTameEffect")),
            glumWildEffect = EffectModifiers(HappinessEffect("glumWildEffect")),
            miserableTameEffect = EffectModifiers(HappinessEffect("miserableTameEffect")),
            miserableWildEffect = EffectModifiers(HappinessEffect("miserableWildEffect")),
            babyEffect = EffectModifiers(baby.babyEffect)
        };
    }

    private static object ExportEffect(string id)
    {
        var effect = Db.Get().effects.TryGet(id);
        if (effect == null) return null;
        return new
        {
            effect.Id,
            effect.Name,
            effect.duration,
            modifiers = effect.SelfModifiers?.Select(m => new
            {
                m.AttributeId,
                m.Value,
                m.IsMultiplier
            }).ToArray()
        };
    }

    private object PlantBuffs()
    {
        return new
        {
            farmTinker = new
            {
                effect = ExportEffect("FarmTinker"),
                materialTag = FarmStationConfig.MATERIAL_FOR_TINKER.Name,
                material = Material(FarmStationConfig.MATERIAL_FOR_TINKER),
                massPerTinker = FarmStationConfig.MASS_PER_TINKER,
                durationPerBotanistLevel = 0.1f
            },
            pollination = new[]
            {
                ExportEffect("DivergentCropTended"),
                ExportEffect("ButterflyPollinated"),
                ExportEffect("DivergentCropTendedWorm")
            }.Where(e => e != null).ToArray()
        };
    }
}
