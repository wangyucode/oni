import { useImperativeHandle, forwardRef, useState, useContext, useCallback, useEffect, useRef } from 'react';
import { View, Text, ScrollView } from '@tarojs/components';
import Taro, { InterstitialAd } from '@tarojs/taro';
import { WikiContext, wikiUnavailablePage } from '@/contexts/WikiContext';
import { normalizeWikiLink, WikiPageV4 } from '@/types/wiki';

import './WikiBreadcrumb.scss';

export interface WikiBreadcrumbRef {
  onPush: (link: string) => Promise<void>;
}

interface Props {
  onPageChange: (page: WikiPageV4 | null, link: string) => void;
}

const WikiBreadcrumb = forwardRef<WikiBreadcrumbRef, Props>(({ onPageChange }, ref) => {
  const [stack, setStack] = useState<{ slug: string; page: WikiPageV4 }[]>([]);
  const navigation = useRef(0);
  const { getPage } = useContext(WikiContext);
  const adRef = useRef<InterstitialAd | null>(null);
  const adLoadedRef = useRef(false);

  const loadAd = useCallback(() => {
    if (process.env.TARO_ENV !== 'weapp') return;
    const ad = adRef.current;
    if (!ad || adLoadedRef.current) return;
    ad.load().catch(() => {});
  }, []);

  const showAd = useCallback(() => {
    if (process.env.TARO_ENV !== 'weapp') return;
    const ad = adRef.current;
    if (!ad) return;
    if (!adLoadedRef.current) {
      loadAd();
      return;
    }
    ad.show().then(() => {
      adLoadedRef.current = false;
      loadAd();
    }).catch(() => {
      adLoadedRef.current = false;
      loadAd();
    });
  }, [loadAd]);

  useEffect(() => {
    if (process.env.TARO_ENV !== 'weapp') return;
    try {
      const ad = Taro.createInterstitialAd({adUnitId: 'adunit-3dac8eb71db869b2'});
      adRef.current = ad;
      ad.onLoad(() => {
        adLoadedRef.current = true;
      });
      ad.onError(() => {
        adLoadedRef.current = false;
      });
      ad.onClose(() => {
        adLoadedRef.current = false;
        loadAd();
      });
      loadAd();
    } catch (error) {
      console.log(error);
    }
  }, [loadAd]);

  const onPopTo = useCallback((index: number) => {
    navigation.current++;
    loadAd();
    const next = stack.slice(0, index + 1);
    setStack(next);
    onPageChange(stack[index].page, stack[index].slug);
  }, [loadAd, onPageChange, stack]);

  const onPush = useCallback(async (link: string) => {
    const slug = normalizeWikiLink(link);
    const existing = stack.findIndex(entry => entry.slug === slug);
    if (existing !== -1) {
      onPopTo(existing);
      return;
    }

    const request = ++navigation.current;
    onPageChange(null, link);
    const page = await getPage(link);
    if (request !== navigation.current) return;

    if (page !== wikiUnavailablePage) {
      loadAd();
      const next = [...stack, { slug, page }];
      setStack(next);
      if (next.length >= 3 && Math.random() > 0.5) showAd();
    }
    onPageChange(page, link);
  }, [getPage, loadAd, onPageChange, onPopTo, showAd, stack]);

  useImperativeHandle(ref, () => ({
    onPush
  }));

  if (stack.length === 0) return null;

  return (
    <ScrollView scrollX className='wiki-breadcrumb-container rounded-8'>
      <View className='wiki-breadcrumb'>
        {stack.map(({ slug, page }, index) => (
          <View key={slug} className='breadcrumb-item-wrapper'>
            <Text 
              className={`breadcrumb-item ${index === stack.length - 1 ? 'active' : ''}`}
              onClick={() => onPopTo(index)}
            >
              {page.title}
            </Text>
            {index < stack.length - 1 && <Text className='separator'>/</Text>}
          </View>
        ))}
      </View>
    </ScrollView>
  );
});

export default WikiBreadcrumb;
