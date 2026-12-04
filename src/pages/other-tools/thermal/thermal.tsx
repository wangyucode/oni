import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdCustom, Input, View } from '@tarojs/components';
import Taro from '@tarojs/taro';
import BackButton from '@/components/ui/BackButton';
import FilteredImage from '@/components/ui/FilteredImage';
import GlobalSvgFilters from '@/components/ui/GlobalSvgFilters';
import { ORIGIN_BASE } from '@/types/data';
import './thermal.scss';

type State = 'Solid' | 'Liquid' | 'Gas';
interface ElementData { id: string; name: string; state: State; shc: number; tc: number; lowTempC: number; highTempC: number; color: string; icon: string | null; tintHex: string | null }
interface ThermalData {
  schemaVersion: number; elements: ElementData[]; coolantIds: string[];
  buildings: Record<string, { name: string; powerConsumption: number; powerGeneration: number }>;
  constants: { coolingDeltaC: number; maxLiquidFlow: number; maxSteamFlow: number; minSteamTempC: number; outputWaterTempC: number; idealSteamTempC: number; steamShc: number; turbineSelfHeatFraction: number; turbineActiveHeat: number; secondsPerCycle: number };
}
const assetBase = process.env.TARO_ENV === 'h5' && process.env.NODE_ENV === 'development' ? '' : ORIGIN_BASE;
const cacheKey = 'thermal_v4_dataset';
const valid = (data: ThermalData): boolean => !!data && data.schemaVersion === 4 && Array.isArray(data.elements) && Array.isArray(data.coolantIds) && !!data.constants && !!data.buildings?.LiquidConditioner && !!data.buildings?.SteamTurbine2;
const format = (n: number): string => Number(n.toFixed(4)).toLocaleString();
const heat = (n: number): string => n >= 1000 ? `${format(n / 1000)} MDTU` : `${format(n)} kDTU`;
const stateLabel: Record<State, string> = { Solid: '固体', Liquid: '液体', Gas: '气体' };

function ElementPicker({ title, elements, selected, onSelect, liquidOnly = false, shortcuts = [] }: { title: string; elements: ElementData[]; selected: ElementData; onSelect: (id: string) => void; liquidOnly?: boolean; shortcuts?: string[] }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<State | 'All'>(liquidOnly ? 'Liquid' : 'All');
  const [query, setQuery] = useState('');
  const list = elements.filter((item) => (filter === 'All' || item.state === filter) && (!liquidOnly || item.state === 'Liquid') && `${item.name} ${item.id}`.toLowerCase().includes(query.trim().toLowerCase()));
  const icon = (item: ElementData) => item.icon && <FilteredImage className='thermal-icon' src={`${assetBase}/upload/oni/v4/images/${item.icon}`} iconFilter={item.tintHex ? `url(#colorMultiply-${item.tintHex})` : undefined} mode='aspectFit' />;
  return <View className='thermal-picker'>
    <View className='thermal-label'>{title}</View>
    <View className='thermal-selected' onClick={() => setOpen(!open)}>{icon(selected)}<View>{selected.name} · {stateLabel[selected.state]}　{open ? '收起' : '切换 ▾'}</View></View>
    {shortcuts.length > 0 && <View className='thermal-chips'>{shortcuts.map((id) => { const item = elements.find((e) => e.id === id); return item && <View key={id} className={id === selected.id ? 'active' : ''} onClick={() => onSelect(id)}>{item.name}</View>; })}</View>}
    {open && <View className='thermal-options'>
      {!liquidOnly && <View className='thermal-chips'>{(['All', 'Solid', 'Liquid', 'Gas'] as const).map((s) => <View key={s} className={filter === s ? 'active' : ''} onClick={() => setFilter(s)}>{s === 'All' ? '全部' : stateLabel[s]}</View>)}</View>}
      <Input className='thermal-search' placeholder='搜索名称或 ID' value={query} onInput={(e) => setQuery(e.detail.value)} />
      <View className='thermal-option-list'>{list.map((item) => <View className='thermal-option' key={item.id} onClick={() => { onSelect(item.id); setOpen(false); }}>{icon(item)}{item.name} <View className='thermal-muted'>{stateLabel[item.state]}</View></View>)}{list.length === 0 && <View className='thermal-muted'>没有符合条件的物质</View>}</View>
    </View>}
  </View>;
}
function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <View className='thermal-field'><View>{label}</View><Input type='text' value={value} onInput={(e) => onChange(e.detail.value)} /></View>;
}
function Result({ label, value }: { label: string; value: string }) { return <View className='thermal-result'><View>{label}</View><View>{value}</View></View>; }
function crosses(element: ElementData, a: number, b: number): boolean { return Math.min(a, b) <= element.lowTempC || Math.max(a, b) >= element.highTempC; }

export default function Thermal() {
  const [data, setData] = useState<ThermalData | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(false); const [tab, setTab] = useState(0);
  const [coolantId, setCoolantId] = useState('DirtyWater'); const [elementId, setElementId] = useState('Water'); const [aId, setAId] = useState('Water'); const [bId, setBId] = useState('Water');
  const [flow, setFlow] = useState('10'); const [count, setCount] = useState('1'); const [steamTemp, setSteamTemp] = useState('200');
  const [mass, setMass] = useState('1000'); const [start, setStart] = useState('20'); const [target, setTarget] = useState('80');
  const [massA, setMassA] = useState('1000'); const [tempA, setTempA] = useState('20'); const [massB, setMassB] = useState('1000'); const [tempB, setTempB] = useState('80');
  const load = useCallback(async () => {
    setLoading(true); setError(false);
    try {
      const response = await Taro.request<ThermalData>({ url: `${assetBase}/upload/oni/v4/calculator/thermal.json`, method: 'GET', header: { Accept: 'application/json' } });
      if (response.statusCode !== 200 || !valid(response.data)) throw new Error('数据格式不兼容');
      setData(response.data); try { Taro.setStorageSync(cacheKey, JSON.stringify(response.data)); } catch { /* 缓存不可用 */ }
    } catch {
      try { const cached = Taro.getStorageSync(cacheKey); const parsed = typeof cached === 'string' ? JSON.parse(cached) : cached; if (!valid(parsed)) throw new Error('无有效缓存'); setData(parsed); } catch { setError(true); }
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const filterIds = useMemo(() => (data?.elements ?? []).flatMap((item) => item.tintHex ? [`colorMultiply-${item.tintHex}`] : []), [data]);
  const get = (id: string) => data?.elements.find((item) => item.id === id);
  const coolant = get(coolantId); const element = get(elementId); const a = get(aId); const b = get(bId); const water = get('Water'); const superCoolant = get('SuperCoolant');
  const nums = (...values: string[]) => values.every((value) => value.trim() !== '' && Number.isFinite(Number(value)));
  const f = Number(flow), n = Number(count), t = Number(steamTemp);
  const m = Number(mass), s = Number(start), end = Number(target);
  const ma = Number(massA), mb = Number(massB), ta = Number(tempA), tb = Number(tempB);
  const c = data?.constants;
  const atValid = !!c && nums(flow, count, steamTemp) && f >= 0.1 && f <= c.maxLiquidFlow && Number.isInteger(n) && n >= 1 && t >= c.minSteamTempC && t <= 350;
  const changeValid = nums(mass, start, target) && m > 0;
  const mixValid = nums(massA, massB, tempA, tempB) && ma > 0 && mb > 0;
  const power = c && coolant ? f * n * c.coolingDeltaC * coolant.shc : 0;
  const turbineCapacity = c ? c.maxSteamFlow * c.steamShc * (t - c.outputWaterTempC) : 0;
  const ratio = power / turbineCapacity; const turbines = Math.ceil(ratio - 1e-10);
  const generation = c && data ? Math.min(turbines * data.buildings.SteamTurbine2.powerGeneration, power / (c.maxSteamFlow * c.steamShc * (c.idealSteamTempC - c.outputWaterTempC)) * data.buildings.SteamTurbine2.powerGeneration) : 0;
  const totalHeat = element ? m * element.shc * Math.abs(end - s) : 0;
  const equilibrium = a && b && ma * a.shc + mb * b.shc > 0 ? (ma * a.shc * ta + mb * b.shc * tb) / (ma * a.shc + mb * b.shc) : NaN;
  const duration = (shc: number) => { const seconds = totalHeat / (shc * (c?.maxLiquidFlow ?? 1) * (c?.coolingDeltaC ?? 1)); return `${format(seconds)} 秒 / ${format(seconds / (c?.secondsPerCycle ?? 600))} 周期`; };
  return <View className='page thermal-page'>
    {process.env.TARO_ENV === 'h5' && <BackButton />}<GlobalSvgFilters extraFilterIds={filterIds} />
    <View className='thermal-tabs'>{['液冷与蒸汽机（AT-ST）', '升温 / 降温估算', '两物混合终温'].map((label, i) => <View key={label} className={tab === i ? 'active' : ''} onClick={() => setTab(i)}>{label}</View>)}</View>
    {loading ? <View className='thermal-message'>加载中…</View> : error || !data || !c || !coolant || !element || !a || !b || !water || !superCoolant ? <View className='thermal-message' onClick={load}>加载失败，点击重试</View> : <>
      {tab === 0 && <View className='thermal-card'>
        <ElementPicker title='冷却液' elements={data.elements} selected={coolant} onSelect={setCoolantId} liquidOnly shortcuts={data.coolantIds} />
        <View className='thermal-note'>比热容 {format(coolant.shc)} DTU/(g·°C)　凝固点 {format(coolant.lowTempC)}°C　沸点 {format(coolant.highTempC)}°C</View>
        <Field label='单台管道流量（kg/s，0.1～10）' value={flow} onChange={setFlow} /><Field label='液冷机数量' value={count} onChange={setCount} /><Field label='蒸汽室温度（°C，125～350）' value={steamTemp} onChange={setSteamTemp} />
        {atValid ? <View className='thermal-results'><Result label='总移热功率' value={`${format(power)} kDTU/s`} /><Result label='蒸汽机配比（精确 / 向上取整）' value={`${format(ratio)} / ${turbines} 台`} /><Result label='理论发电回血' value={`${format(generation)} W`} /><Result label='系统净耗电' value={`${format(n * data.buildings.LiquidConditioner.powerConsumption - generation)} W`} /><Result label='蒸汽机自发热' value={`${format(power * c.turbineSelfHeatFraction + turbines * c.turbineActiveHeat)} kDTU/s`} /><View className='thermal-note'>假设进气口畅通、蒸汽充足且负载均分；自发热包含各台运行时的 4 kDTU/s。</View><View className='thermal-warning'>防冻爆管：液冷输入端建议不低于 {format(coolant.lowTempC + c.coolingDeltaC + 1)}°C（凝固点 + 14°C + 1°C 余量）。</View></View> : <View className='thermal-warning'>请输入有效流量、正整数台数及范围内的蒸汽温度。</View>}
      </View>}
      {tab === 1 && <View className='thermal-card'>
        <ElementPicker title='物质' elements={data.elements} selected={element} onSelect={setElementId} />
        <View className='thermal-note'>比热容 {format(element.shc)} DTU/(g·°C)　当前物态范围 {format(element.lowTempC)}～{format(element.highTempC)}°C</View>
        <Field label='质量（kg）' value={mass} onChange={setMass} /><Field label='起始温度（°C）' value={start} onChange={setStart} /><Field label='目标温度（°C）' value={target} onChange={setTarget} />
        {changeValid ? <View className='thermal-results'><Result label='所需热量' value={heat(totalHeat)} /><Result label='水液冷机满载时间' value={duration(water.shc)} /><Result label='超冷液冷机满载时间' value={duration(superCoolant.shc)} /><View className='thermal-note'>以液冷机满载移热速率换算热量，未计热损失。</View>{crosses(element, s, end) && <View className='thermal-warning'>温度触及或超出当前物态的相变点，计算未计相变及相变后比热变化。</View>}</View> : <View className='thermal-warning'>请输入正质量和有效温度。</View>}
      </View>}
      {tab === 2 && <View className='thermal-card'>
        <ElementPicker title='物质 A' elements={data.elements} selected={a} onSelect={setAId} /><Field label='A 质量（kg）' value={massA} onChange={setMassA} /><Field label='A 温度（°C）' value={tempA} onChange={setTempA} />
        <ElementPicker title='物质 B' elements={data.elements} selected={b} onSelect={setBId} /><Field label='B 质量（kg）' value={massB} onChange={setMassB} /><Field label='B 温度（°C）' value={tempB} onChange={setTempB} />
        {mixValid && Number.isFinite(equilibrium) ? <View className='thermal-results'><Result label='热平衡终温' value={`${format(equilibrium)}°C`} /><Result label='交换热量' value={heat(Math.abs(ma * a.shc * (equilibrium - ta)))} /><View className='thermal-note'>假设无热损失，物质比热容保持不变。</View>{(crosses(a, ta, equilibrium) || crosses(b, tb, equilibrium)) && <View className='thermal-warning'>温度触及或超出物质当前物态的相变点，结果未计相变及相变后比热变化。</View>}</View> : <View className='thermal-warning'>请输入正质量、有效温度和有热容的物质。</View>}
      </View>}
      {process.env.TARO_ENV === 'weapp' && <AdCustom unitId='adunit-3ea00a0b550cb48c' adIntervals={30} />}
    </>}
  </View>;
}
