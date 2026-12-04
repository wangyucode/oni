import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdCustom, Input, Text, View } from '@tarojs/components';
import Taro from '@tarojs/taro';
import BackButton from '@/components/ui/BackButton';
import { ORIGIN_BASE } from '@/types/data';
import './layering.scss';

interface Layer {
  id: string;
  name: string;
  state: 'Liquid' | 'Gas';
  molarMass: number;
  color: string;
  lowTempC: number;
  highTempC: number;
  dlcId: string;
  icon?: string;
}
interface LayeringData {
  schemaVersion: number;
  buildVersion: string;
  liquids: Layer[];
  gases: Layer[];
}

const assetBase = process.env.TARO_ENV === 'h5' && process.env.NODE_ENV === 'development' ? '' : ORIGIN_BASE;
const cacheKey = 'layering_v4_dataset';

function validData(data: LayeringData): boolean {
  return !!data && data.schemaVersion === 4 && Array.isArray(data.liquids) && Array.isArray(data.gases);
}

function textColor(color: string): string {
  const rgb = [1, 3, 5].map((start) => {
    const value = parseInt(color.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return luminance > 0.179 ? '#111111' : '#ffffff';
}

export default function Layering() {
  const [data, setData] = useState<LayeringData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [state, setState] = useState<'Liquid' | 'Gas'>('Liquid');
  const [common, setCommon] = useState(false);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const response = await Taro.request<LayeringData>({ url: `${assetBase}/upload/oni/v4/calculator/layering.json`, method: 'GET', header: { Accept: 'application/json' } });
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
  const list = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return (state === 'Liquid' ? data?.liquids : data?.gases)?.filter((item) =>
      (!common || (item.lowTempC <= 20 && item.highTempC > 20)) &&
      (!keyword || item.name.toLowerCase().includes(keyword) || item.id.toLowerCase().includes(keyword))
    ) ?? [];
  }, [data, state, common, query]);

  const layers = useMemo(() => {
    const groups = new Map<number, Layer[]>();
    list.forEach((item) => {
      const group = groups.get(item.molarMass) ?? [];
      group.push(item);
      groups.set(item.molarMass, group);
    });
    return [...groups.values()];
  }, [list]);

  return (
    <View className='page layering-page'>
      {process.env.TARO_ENV === 'h5' && <BackButton />}
      <View className='layering-card layering-controls'>
      <View className='layering-tabs'>
        <View className={state === 'Liquid' ? 'active' : ''} onClick={() => setState('Liquid')}>液体分层</View>
        <View className={state === 'Gas' ? 'active' : ''} onClick={() => setState('Gas')}>气体分层</View>
      </View>
      <View className='layering-description'>游戏内液体/气体按摩尔质量（g/mol）分层，数值越小越靠上</View>
      <View className='layering-filters'>
        <View className={!common ? 'active' : ''} onClick={() => setCommon(false)}>全部</View>
        <View className={common ? 'active' : ''} onClick={() => setCommon(true)}>常温（20°C）</View>
      </View>
      <Input className='layering-search' placeholder='搜索元素名称或 ID' value={query} onInput={(event) => setQuery(event.detail.value)} />
      </View>
      {process.env.TARO_ENV === 'weapp' && <AdCustom unitId='adunit-3ea00a0b550cb48c' adIntervals={30} />}
      <View className='layering-card'>
      {loading ? <View className='layering-message'>加载中…</View> : error ? (
        <View className='layering-message' onClick={load}>加载失败，点击重试</View>
      ) : list.length === 0 ? <View className='layering-message'>没有符合条件的元素</View> : (
        <View className='layering-list'>
          {layers.map((group) => (
            <View className='layering-row' key={group[0].molarMass}>
              {group.map((item) => (
                <View className={`layering-item ${group.length > 1 ? 'layering-item-shared' : ''}`} key={item.id} style={{ backgroundColor: item.color, color: textColor(item.color) }}>
                  <View className='layering-name'>{item.name}</View>
                  <View className='layering-values'>
                    <Text>{item.molarMass} g/mol</Text>
                    <Text>{state === 'Liquid' ? '液态' : '气态'} {item.lowTempC}°C ~ {item.highTempC}°C</Text>
                  </View>
                </View>
              ))}
            </View>
          ))}
        </View>
      )}
      </View>
    </View>
  );
}
