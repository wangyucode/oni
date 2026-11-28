import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Taro from '@tarojs/taro';
import type { CalcDatasetV4 } from '@/types/calculator';
import { CALC_V4_DATA_PATH } from '@/types/calculator';
import { ORIGIN_BASE } from '@/types/data';

interface CalculatorDataContextType {
  dataset: CalcDatasetV4 | null;
  loading: boolean;
  error: Error | null;
  refresh: () => void;
}

export const CalculatorDataContext = createContext<CalculatorDataContextType>({
  dataset: null,
  loading: true,
  error: null,
  refresh: () => {},
});

export function useCalculatorData() {
  return useContext(CalculatorDataContext);
}

const assetBase = process.env.TARO_ENV === 'h5' && process.env.NODE_ENV === 'development'
  ? ''
  : ORIGIN_BASE;

const CACHE_KEY_PREFIX = 'calc_v4_dataset_';

export function CalculatorDataProvider({ children }: { children: ReactNode }) {
  const [dataset, setDataset] = useState<CalcDatasetV4 | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const fetchedVersion = useRef<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await Taro.request({
        url: `${assetBase}${CALC_V4_DATA_PATH}`,
        method: 'GET',
        header: { Accept: 'application/json' },
      });

      const data = res.data as CalcDatasetV4;
      if (!data || data.schemaVersion !== 4) {
        throw new Error('数据格式不兼容，请刷新或清除缓存');
      }

      // Cache by buildVersion to avoid re-downloading on each mount
      const cacheKey = CACHE_KEY_PREFIX + data.buildVersion;
      if (fetchedVersion.current === data.buildVersion) {
        // Already have this version loaded
        setLoading(false);
        return;
      }

      try {
        Taro.setStorageSync(cacheKey, JSON.stringify(data));
        // Clean up old cache keys (best effort)
        const storageInfo = Taro.getStorageInfoSync();
        for (const key of storageInfo.keys) {
          if (key.startsWith(CACHE_KEY_PREFIX) && key !== cacheKey) {
            Taro.removeStorageSync(key);
          }
        }
      } catch {
        // Storage operations are best-effort
      }

      fetchedVersion.current = data.buildVersion;
      setDataset(data);
    } catch (e) {
      // Try loading from cache
      try {
        const storageInfo = Taro.getStorageInfoSync();
        const cacheKey = storageInfo.keys.find((k) => k.startsWith(CACHE_KEY_PREFIX));
        if (cacheKey) {
          const cached = Taro.getStorageSync(cacheKey);
          if (cached) {
            const parsed: CalcDatasetV4 = typeof cached === 'string' ? JSON.parse(cached) : cached;
            fetchedVersion.current = parsed.buildVersion;
            setDataset(parsed);
            setLoading(false);
            return;
          }
        }
      } catch {
        // No cache available
      }
      setError(e instanceof Error ? e : new Error(String(e)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const value = useMemo(
    () => ({ dataset, loading, error, refresh: fetchData }),
    [dataset, loading, error, fetchData]
  );

  return <CalculatorDataContext.Provider value={value}>{children}</CalculatorDataContext.Provider>;
}
