import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdCustom, Input, View } from '@tarojs/components';
import Taro from '@tarojs/taro';
import BackButton from '@/components/ui/BackButton';
import FilteredImage from '@/components/ui/FilteredImage';
import GlobalSvgFilters from '@/components/ui/GlobalSvgFilters';
import { ORIGIN_BASE } from '@/types/data';
import './geyser.scss';

type Icon = { file: string; tintHex: string | null };
type Geyser = {
  key: string; name: string; category: string; temperatureC: number; maxPressure: number; icon: Icon;
  element: { name: string; shc: number; icon: Icon };
  minRatePerCycle: number; maxRatePerCycle: number; minIterationLength: number; maxIterationLength: number;
  minIterationPercent: number; maxIterationPercent: number; minYearLength: number; maxYearLength: number;
  minYearPercent: number; maxYearPercent: number;
};
type Building = { name: string; icon: Icon; capacityKg: number };
type Data = { schemaVersion: number; geysers: Geyser[]; constants: {
  secondsPerCycle: number; liquidReservoir: Building; gasReservoir: Building;
  steamTurbine: { name: string; maxSteamKgPerSecond: number; idealTemperatureC: number; outputTemperatureC: number; steamShc: number };
} };
type Fields = { rate: string; eruption: string; period: string; active: string; year: string; target: string };
const assetBase = process.env.TARO_ENV === 'h5' && process.env.NODE_ENV === 'development' ? '' : ORIGIN_BASE;
const validData = (data: Data) => !!data && data.schemaVersion === 4 && Array.isArray(data.geysers) && !!data.constants;
const format = (n: number) => Number(n.toFixed(2)).toLocaleString();
const mid = (a: number, b: number) => (a + b) / 2;
const inputValue = (n: number) => String(Number(n.toFixed(2)));

export default function GeyserCalculator() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [category, setCategory] = useState('全部');
  const [selected, setSelected] = useState<string>('');
  const [listOpen, setListOpen] = useState(true);
  const [fields, setFields] = useState<Fields>({ rate: '', eruption: '', period: '', active: '', year: '', target: '125' });
  const load = useCallback(async () => {
    setLoading(true); setError(false);
    try {
      const response = await Taro.request<Data>({ url: `${assetBase}/upload/oni/v4/calculator/geyser.json`, method: 'GET', header: { Accept: 'application/json' } });
      if (response.statusCode !== 200 || !validData(response.data)) throw new Error('数据格式不兼容');
      setData(response.data);
      try { Taro.setStorageSync('geyser_v4_dataset', JSON.stringify(response.data)); } catch { /* 缓存不可用 */ }
    } catch {
      try {
        const cached = Taro.getStorageSync('geyser_v4_dataset');
        const parsed = typeof cached === 'string' ? JSON.parse(cached) : cached;
        if (!validData(parsed)) throw new Error('无有效缓存');
        setData(parsed);
      } catch { setError(true); }
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const geyser = data?.geysers.find((item) => item.key === selected);
  const list = data?.geysers.filter((item) => category === '全部' || item.category === ({ 液体: 'Liquid', 气体: 'Gas', 火山: 'Molten' } as Record<string, string>)[category]) ?? [];
  const filters = useMemo(() => data?.geysers.map((item) => item.element.icon.tintHex ? `colorMultiply-${item.element.icon.tintHex}` : '').filter(Boolean) ?? [], [data]);
  const select = (item: Geyser) => {
    if (!data) return;
    const duration = mid(item.minIterationLength, item.maxIterationLength);
    const fraction = mid(item.minIterationPercent, item.maxIterationPercent);
    const year = mid(item.minYearLength, item.maxYearLength) / data.constants.secondsPerCycle;
    setSelected(item.key);
    setListOpen(false);
    setFields({ rate: inputValue(mid(item.minRatePerCycle, item.maxRatePerCycle) / data.constants.secondsPerCycle / fraction * 1000), eruption: inputValue(duration * fraction), period: inputValue(duration), active: inputValue(year * mid(item.minYearPercent, item.maxYearPercent)), year: inputValue(year), target: '125' });
  };
  const values = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value.trim() === '' ? NaN : Number(value)])) as Record<keyof Fields, number>;
  const valid = Object.values(values).every(Number.isFinite) && values.rate >= 0 && values.eruption > 0 && values.period >= values.eruption && values.active > 0 && values.year >= values.active;
  const activeRate = values.rate / 1000 * values.eruption / values.period;
  const average = activeRate * values.active / values.year;
  const dormant = values.year - values.active;
  const dormantBuffer = average * dormant * (data?.constants.secondsPerCycle ?? 600);
  const eruptionBuffer = average * (values.period - values.eruption);
  const heat = geyser ? average * geyser.element.shc * Math.max(0, geyser.temperatureC - values.target) : 0;
  const turbine = data?.constants.steamTurbine;
  const turbineCapacity = turbine ? turbine.maxSteamKgPerSecond * turbine.steamShc * (turbine.idealTemperatureC - turbine.outputTemperatureC) : 0;
  const count = Math.ceil(heat / turbineCapacity);
  const icon = (item: Icon, className: string) => <FilteredImage className={className} src={`${assetBase}/upload/oni/v4/images/${item.file}`} iconFilter={item.tintHex ? `url(#colorMultiply-${item.tintHex})` : undefined} mode='aspectFit' />;
  const field = (key: keyof Fields, label: string) => <View className='geyser-field' key={key}><View>{label}</View><Input type='digit' value={fields[key]} onInput={(event) => setFields((previous) => ({ ...previous, [key]: event.detail.value }))} /></View>;
  return <View className='page geyser-page'>
    {process.env.TARO_ENV === 'h5' && <BackButton />}
    <GlobalSvgFilters extraFilterIds={filters} />
    {loading ? <View className='geyser-message'>加载中…</View> : error ? <View className='geyser-message' onClick={load}>加载失败，点击重试</View> : <>
      <View className='geyser-card'><View className='geyser-heading geyser-toggle' onClick={() => setListOpen(!listOpen)}><View>选择泉眼类型{geyser ? `：${geyser.name}` : ''}</View><View>{listOpen ? '收起 ▴' : '展开 ▾'}</View></View>
      {listOpen && <><View className='geyser-tabs'>{['全部', '液体', '气体', '火山'].map((item) => <View key={item} className={category === item ? 'active' : ''} onClick={() => setCategory(item)}>{item}</View>)}</View>
      <View className='geyser-list'>{list.map((item) => <View key={item.key} className={`geyser-choice ${selected === item.key ? 'active' : ''}`} onClick={() => select(item)}>
        {icon(item.icon, 'geyser-icon')}<View className='geyser-choice-info'><View>{item.name}</View><View className='geyser-muted'>{item.temperatureC.toFixed(0)}°C · 超压 {format(item.maxPressure)} kg/格</View></View>{icon(item.element.icon, 'geyser-element')}
      </View>)}</View></>}</View>
      {geyser && data && <>
        <View className='geyser-card'><View className='geyser-heading'>游戏面板数值</View><View className='geyser-muted'>已填入范围中位数示例，请替换为实测面板数值。</View>
          {field('rate', '喷发期产率（g/s）')}{field('eruption', '喷发时长（秒）')}{field('period', '喷发总周期（秒）')}{field('active', '活跃时长（周期）')}{field('year', '活跃总周期（周期）')}{geyser.temperatureC > 125 && field('target', '目标冷却温度（°C）')}
        </View>
        {!valid ? <View className='geyser-message'>请输入有效数值：时长须大于 0，且不能超过总周期。</View> : <View className='geyser-card'>
          <View className='geyser-heading'>计算结果</View>
          <View>总平均产率：{format(average * 1000)} g/s · {format(average * data.constants.secondsPerCycle)} kg/周期</View>
          <View>活跃期平均产率：{format(activeRate * 1000)} g/s · {format(activeRate * data.constants.secondsPerCycle)} kg/周期</View>
          <View>单次喷发总量：{format(values.rate / 1000 * values.eruption)} kg</View>
          <View>活跃期总产量：约 {format(activeRate * values.active * data.constants.secondsPerCycle)} kg</View>
          <View>休眠时长：{format(dormant)} 周期</View>
          <View className='geyser-subheading'>不断供缓冲</View>
          <View>休眠期：{format(dormantBuffer)} kg</View><View>单次喷发间歇：{format(eruptionBuffer)} kg</View>
          <View className='geyser-muted'>按总平均产率稳定消耗估算；实际还受喷发与休眠相位影响，建议预留余量。</View>
          {geyser.category !== 'Molten' && <><View>{geyser.category === 'Liquid' ? data.constants.liquidReservoir.name : data.constants.gasReservoir.name}：休眠期 {Math.ceil(dormantBuffer / (geyser.category === 'Liquid' ? data.constants.liquidReservoir.capacityKg : data.constants.gasReservoir.capacityKg))} 个，间歇 {Math.ceil(eruptionBuffer / (geyser.category === 'Liquid' ? data.constants.liquidReservoir.capacityKg : data.constants.gasReservoir.capacityKg))} 个</View>
            {geyser.category === 'Liquid' ? <View>蓄水池（1000 kg/格）：休眠期 {Math.ceil(dormantBuffer / 1000)} 格，间歇 {Math.ceil(eruptionBuffer / 1000)} 格</View> : <><View>常规气压（2 kg/格）：休眠期 {Math.ceil(dormantBuffer / 2)} 格，间歇 {Math.ceil(eruptionBuffer / 2)} 格</View><View>高压（20 kg/格）：休眠期 {Math.ceil(dormantBuffer / 20)} 格，间歇 {Math.ceil(eruptionBuffer / 20)} 格</View></>}</>}
          {geyser.temperatureC > values.target && <><View className='geyser-subheading'>散热估算</View><View>{format(heat)} kDTU/s · {turbine?.name} {count} 台，平均负载率 {format(count ? heat / (count * turbineCapacity) * 100 : 0)}%</View><View className='geyser-muted'>按 200°C 蒸汽、全进气口满载估算（单台 {format(turbineCapacity)} kDTU/s），不计相变热、设备漏热及涡轮自身热量；需要足够温差将热量传给蒸汽。</View></>}
        </View>}
      </>}
      {process.env.TARO_ENV === 'weapp' && <AdCustom unitId='adunit-3ea00a0b550cb48c' adIntervals={30} />}
    </>}
  </View>;
}
