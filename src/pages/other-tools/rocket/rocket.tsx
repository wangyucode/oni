import { useCallback, useEffect, useMemo, useState } from 'react';
import { Picker, View, Text, AdCustom } from '@tarojs/components';
import { InputNumber, Radio, RadioGroup } from '@nutui/nutui-react-taro';
import Taro from '@tarojs/taro';
import BackButton from '@/components/ui/BackButton';
import FilteredImage from '@/components/ui/FilteredImage';
import GlobalSvgFilters from '@/components/ui/GlobalSvgFilters';
import { ORIGIN_BASE } from '@/types/data';
import './rocket.scss';

type Icon = { file: string; tintHex: string | null };
type Part = { prefabId: string; name: string; icon: Icon; mass: number; efficiency: number; capacity: number; fuelTag: string; requireOxidizer: boolean; boosterCapacity: number; fuelMassPerBooster: number };
type Element = { tag: string; name: string; icon: Icon; efficiency: number };
type RocketData = { schemaVersion: number; buildVersion: string; engines: Part[]; tanks: Part[]; booster: Part; modules: Part[]; oxidizers: Element[]; constants: { massPenaltyDivisor: number; massPenaltyExponent: number }; fuels: Element[] };
type Solution = { fuel: number; boosters: number; fuelTanks: number; oxidizerTanks: number };
const assetBase = process.env.TARO_ENV === 'h5' && process.env.NODE_ENV === 'development' ? '' : ORIGIN_BASE;
const cacheKey = 'rocket_v4_dataset';
const distances = Array.from({ length: 20 }, (_, i) => (i + 1) * 10000);
const validData = (data: RocketData) => !!data && data.schemaVersion === 4 && Array.isArray(data.engines) && data.engines.length > 0 && Array.isArray(data.tanks) && Array.isArray(data.modules) && Array.isArray(data.oxidizers) && Array.isArray(data.fuels) && !!data.booster && !!data.constants;

function calculate(data: RocketData, engine: Part, oxidizer: Element, distance: number, counts: Record<string, number>): Solution | null {
  const fuelTank = data.tanks.find((item) => item.prefabId === 'LiquidFuelTank')!;
  const oxidizerTank = data.tanks.find((item) => item.prefabId === (oxidizer.tag === 'LiquidOxygen' ? 'OxidizerTankLiquid' : 'OxidizerTank'))!;
  const baseMass = engine.mass + data.modules.reduce((sum, item) => sum + item.mass * (item.prefabId === 'CommandModule' ? 1 : (counts[item.prefabId] || 0)), 0);
  const flight = (fuel: number, fuelTanks: number, oxidizerTanks: number, boosters: number) => {
    const mass = baseMass + (engine.requireOxidizer ? fuel * 2 + fuelTanks * fuelTank.mass + oxidizerTanks * oxidizerTank.mass : fuel + boosters * (data.booster.mass + data.booster.boosterCapacity));
    const penalty = Math.max(mass, Math.pow(mass / data.constants.massPenaltyDivisor, data.constants.massPenaltyExponent));
    return engine.efficiency * fuel * (engine.requireOxidizer ? oxidizer.efficiency : 1) - penalty + boosters * data.booster.efficiency * data.booster.fuelMassPerBooster;
  };
  const findFuel = (max: number, fuelTanks: number, oxidizerTanks: number, boosters: number) => {
    // Flight distance is concave in fuel mass; find its peak before searching the rising side.
    let low = 0; let high = Math.floor(max);
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (flight(mid, fuelTanks, oxidizerTanks, boosters) < flight(mid + 1, fuelTanks, oxidizerTanks, boosters)) low = mid + 1;
      else high = mid;
    }
    if (flight(low, fuelTanks, oxidizerTanks, boosters) < distance) return null;
    high = low; low = 0;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (flight(mid, fuelTanks, oxidizerTanks, boosters) >= distance) high = mid;
      else low = mid + 1;
    }
    return low;
  };
  if (!engine.requireOxidizer) {
    for (let boosters = 0; boosters <= 10; boosters++) {
      const fuel = findFuel(engine.capacity, 0, 0, boosters);
      if (fuel !== null) return { fuel, boosters, fuelTanks: 0, oxidizerTanks: 0 };
    }
  } else {
    for (let oxidizerTanks = 1; oxidizerTanks <= 6; oxidizerTanks++) {
      for (let fuelTanks = 1; fuelTanks <= oxidizerTanks * 3 && fuelTanks + oxidizerTanks <= 20; fuelTanks++) {
        const fuel = findFuel(Math.min(fuelTanks * fuelTank.capacity, oxidizerTanks * oxidizerTank.capacity), fuelTanks, oxidizerTanks, 0);
        if (fuel !== null) return { fuel, boosters: 0, fuelTanks, oxidizerTanks };
      }
    }
  }
  return null;
}

export default function Rocket() {
  const [data, setData] = useState<RocketData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [engineId, setEngineId] = useState('SteamEngine');
  const [oxidizerId, setOxidizerId] = useState('OxyRock');
  const [distance, setDistance] = useState(10000);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const load = useCallback(async () => {
    setLoading(true); setError(false);
    try {
      const response = await Taro.request<RocketData>({ url: `${assetBase}/upload/oni/v4/calculator/rocket.json`, method: 'GET', header: { Accept: 'application/json' } });
      if (response.statusCode !== 200 || !validData(response.data)) throw new Error('数据格式不兼容');
      setData(response.data);
      try { Taro.setStorageSync(cacheKey, JSON.stringify(response.data)); } catch { /* 缓存不可用时仍可使用网络数据 */ }
    } catch {
      try {
        const cached = Taro.getStorageSync(cacheKey);
        const parsed = typeof cached === 'string' ? JSON.parse(cached) : cached;
        if (!validData(parsed)) throw new Error('无有效缓存');
        setData(parsed);
      } catch { setError(true); }
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const engine = data?.engines.find((item) => item.prefabId === engineId);
  const oxidizer = data?.oxidizers.find((item) => item.tag === oxidizerId);
  const result = useMemo(() => data && engine && oxidizer ? calculate(data, engine, oxidizer, distance, counts) : null, [data, engine, oxidizer, distance, counts]);
  const filterIds = useMemo(() => data ? [...data.fuels, ...data.oxidizers].map((item) => item.icon.tintHex ? `colorMultiply-${item.icon.tintHex}` : "").filter(Boolean) : [], [data]);
  const icon = (item?: { icon: Icon }) => item && <FilteredImage src={`${assetBase}/upload/oni/v4/images/${item.icon.file}`} iconFilter={item.icon.tintHex ? `url(#colorMultiply-${item.icon.tintHex})` : undefined} style={{ width: 20, height: 20 }} mode='aspectFit' />;
  if (loading || error || !data || !engine || !oxidizer) return <View className='page rocket p-8'>{process.env.TARO_ENV === 'h5' && <BackButton />}<View className='tool-card p-12' onClick={error ? load : undefined}>{loading ? '火箭数据加载中…' : '火箭数据加载失败，点击重试'}</View></View>;
  const fuel = data.fuels.find((item) => item.tag === engine.fuelTag);
  const fuelTank = data.tanks.find((item) => item.prefabId === 'LiquidFuelTank');
  const oxidizerTank = data.tanks.find((item) => item.prefabId === (oxidizer.tag === 'LiquidOxygen' ? 'OxidizerTankLiquid' : 'OxidizerTank'));
  const row = (item: { name: string; icon: Icon } | undefined, label: string, value: string) => <View className='result-item'><View className='flex items-center gap-4'>{icon(item)}<Text className='text-sm'>{label}</Text></View><Text className='text-sm font-semibold'>{value}</Text></View>;
  return <View className='page rocket p-8'>
    {process.env.TARO_ENV === 'h5' && <BackButton />}
    <View className='tool-card p-12 flex flex-col gap-8'><Text className='text-md font-semibold'>火箭引擎</Text><RadioGroup value={engineId} onChange={(value) => setEngineId(String(value))}><View className='flex flex-wrap gap-4'>{data.engines.map((item) => <Radio key={item.prefabId} value={item.prefabId}><View className='flex items-center gap-4'>{icon(item)}<Text>{item.name}</Text></View></Radio>)}</View></RadioGroup></View>
    {engine.requireOxidizer && <View className='tool-card p-12 flex flex-col gap-8'><Text className='text-md font-semibold'>氧化剂</Text><RadioGroup value={oxidizerId} onChange={(value) => setOxidizerId(String(value))}><View className='flex gap-6'>{data.oxidizers.map((item) => <Radio key={item.tag} value={item.tag}><View className='flex items-center gap-4'>{icon(item)}<Text>{item.name}</Text></View></Radio>)}</View></RadioGroup></View>}
    <View className='tool-card p-12 flex items-center gap-8'><Text className='text-md font-semibold'>目标距离</Text><View style={{ flex: 1 }} /><Picker mode='selector' range={distances.map((item) => `${item} 千米`)} value={distances.indexOf(distance)} onChange={(event) => setDistance(distances[Number(event.detail.value)] || distance)}><View className='picker-chip'>{distance / 1000} 千米</View></Picker></View>
    <View className='tool-card p-12 flex flex-col gap-10'><Text className='text-md font-semibold'>舱体配置</Text>
      {data.modules.map((item) => <View className='module-row' key={item.prefabId}><View className='flex items-center gap-4'>{icon(item)}<Text className='text-sm'>{item.name}</Text></View>{item.prefabId === 'CommandModule' ? <Text className='text-sm font-semibold'>1</Text> : <InputNumber value={counts[item.prefabId] || 0} min={0} step={1} onChange={(value) => setCounts((prev) => ({ ...prev, [item.prefabId]: Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : 0 }))} />}</View>)}
      {(engine.requireOxidizer ? [fuelTank, oxidizerTank] : [data.booster]).map((item, index) => item && <View className='module-row' key={item.prefabId}><View className='flex items-center gap-4'>{icon(item)}<Text className='text-sm'>{item.name}（自动）</Text></View><Text className='text-sm font-semibold'>{engine.requireOxidizer ? (index === 0 ? result?.fuelTanks : result?.oxidizerTanks) || 0 : result?.boosters || 0}</Text></View>)}
    </View>
    {process.env.TARO_ENV === 'weapp' && <AdCustom unitId='adunit-3ea00a0b550cb48c' adIntervals={30} />}
    <View className='tool-card p-12 flex flex-col gap-8'><Text className='text-md font-semibold'>计算结果</Text>{!result ? <><Text className='text-sm text-danger'>当前配置无法到达目标距离</Text><Text className='text-xs text-gray-600'>请减少舱体负载或降低目标距离</Text></> : <View className='result-grid'>{row(fuel, `${fuel?.name || ''}燃料`, `${result.fuel} kg`)}{engine.requireOxidizer ? <>{row(oxidizer, `${oxidizer.name}氧化剂`, `${result.fuel} kg`)}{row(fuelTank, fuelTank?.name || '', `${result.fuelTanks} 个`)}{row(oxidizerTank, oxidizerTank?.name || '', `${result.oxidizerTanks} 个`)}</> : result.boosters > 0 && row(data.booster, data.booster.name, `${result.boosters} 个`)}</View>}</View>
    <GlobalSvgFilters extraFilterIds={filterIds} />
  </View>;
}
