import { createContext, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import Taro from '@tarojs/taro';
import { ORIGIN_BASE } from '@/types/data';
import {
  WikiManifestV4, WikiPageV4, WikiSearchItemV4,
  normalizeWikiLink, resolveWikiImageUrl, WIKI_V4_BASE_PATH,
} from '@/types/wiki';

const assetBase = process.env.TARO_ENV === 'h5' && process.env.NODE_ENV === 'development'
  ? ''
  : ORIGIN_BASE;
const wikiBase = `${assetBase}${WIKI_V4_BASE_PATH}/wiki`;

export const wikiUnavailablePage: WikiPageV4 = {
  title: '词条加载失败',
  link: '/entry/pagenotfound',
  sections: [],
};

async function requestWiki<T>(path: string) {
  return Taro.request<T>({
    url: `${wikiBase}/${path}`,
    header: { Accept: 'application/json' },
    timeout: 10000,
  });
}

let manifestRequest: Promise<WikiManifestV4 | null> | undefined;

function loadManifest() {
  manifestRequest ??= requestWiki<WikiManifestV4>('manifest.json')
    .then(({ data, statusCode }) =>
      statusCode === 200 && data?.schemaVersion === 4 && typeof data.buildVersion === 'string'
        && Array.isArray(data.tintedPngImages) ? data : null
    )
    .catch(() => null);
  return manifestRequest;
}

async function loadPage(slug: string): Promise<WikiPageV4 | null> {
  const { data, statusCode } = await requestWiki<WikiPageV4>(`pages/${encodeURIComponent(slug)}.json`);
  if (statusCode === 404) return null;
  if (statusCode !== 200 || typeof data?.title !== 'string' || typeof data.link !== 'string'
    || !Array.isArray(data.sections)) {
    throw new Error('Invalid Wiki page response');
  }
  return data;
}

const missingPage: WikiPageV4 = {
  title: '未发现数据',
  link: '/entry/pagenotfound',
  sections: [{ layout: 'col', widgets: [{ type: 'title', data: { text: '未发现数据' } }] }],
};

export interface WikiContextType {
  manifest: WikiManifestV4 | null;
  searchIndex: WikiSearchItemV4[];
  searchLoading: boolean;
  ensureSearchIndex: () => Promise<WikiSearchItemV4[]>;
  getPage: (link: string) => Promise<WikiPageV4>;
  resolveImageUrl: (rawIconPath: string) => string;
}

export const WikiContext = createContext<WikiContextType>({
  manifest: null,
  searchIndex: [],
  searchLoading: false,
  ensureSearchIndex: async () => [],
  getPage: async () => wikiUnavailablePage,
  resolveImageUrl: (path) => resolveWikiImageUrl(assetBase, path),
});

export function WikiProvider({ children }: { children: ReactNode }) {
  const [manifest, setManifest] = useState<WikiManifestV4 | null>(null);
  const [searchIndex, setSearchIndex] = useState<WikiSearchItemV4[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const searchRequest = useRef<Promise<WikiSearchItemV4[]> | null>(null);
  const pageCache = useRef(new Map<string, Promise<WikiPageV4 | null>>());

  useEffect(() => {
    let active = true;
    void loadManifest().then(data => {
      if (active) setManifest(data);
    });
    return () => { active = false; };
  }, []);

  const ensureSearchIndex = useCallback(() => {
    if (searchRequest.current) return searchRequest.current;

    setSearchLoading(true);
    const load = async () => {
      const version = (await loadManifest())?.buildVersion;
      const key = version ? `wiki-v4:search-index:${version}` : null;
      if (key) {
        try {
          const cached = Taro.getStorageSync(key);
          if (Array.isArray(cached)) return cached as WikiSearchItemV4[];
        } catch {
          // Storage can be disabled or cleared independently of the Wiki.
        }
      }

      const { data, statusCode } = await requestWiki<WikiSearchItemV4[]>('search-index.json');
      if (statusCode !== 200 || !Array.isArray(data)) {
        throw new Error('Invalid Wiki search index response');
      }
      if (key) {
        try {
          Taro.setStorageSync(key, data);
        } catch {
          // The in-memory index remains available if storage is full.
        }
      }
      return data;
    };

    searchRequest.current = load().then(data => {
      setSearchIndex(data);
      return data;
    }).catch(error => {
      searchRequest.current = null;
      throw error;
    }).finally(() => setSearchLoading(false));
    return searchRequest.current;
  }, []);

  const getPage = useCallback(async (link: string): Promise<WikiPageV4> => {
    const cachedPage = (slug: string) => {
      const cached = pageCache.current.get(slug);
      if (cached) return cached;
      const request = loadPage(slug).catch(error => {
        pageCache.current.delete(slug);
        throw error;
      });
      pageCache.current.set(slug, request);
      return request;
    };

    const slug = normalizeWikiLink(link);
    try {
      const validSlug = slug && slug !== '.' && slug !== '..' && !/[/\\?#]/.test(slug);
      const page = validSlug ? await cachedPage(slug) : null;
      if (page) return page;
      if (slug !== 'pagenotfound') return (await cachedPage('pagenotfound')) ?? missingPage;
      return missingPage;
    } catch {
      return wikiUnavailablePage;
    }
  }, []);

  const resolveImageUrl = useCallback(
    (path: string) => resolveWikiImageUrl(assetBase, path, manifest),
    [manifest],
  );

  return (
    <WikiContext.Provider value={{ manifest, searchIndex, searchLoading, ensureSearchIndex, getPage, resolveImageUrl }}>
      {children}
    </WikiContext.Provider>
  );
}
