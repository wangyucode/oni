import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from '@/components/wiki/widgets/Image';
import Conversion from '@/components/wiki/widgets/Conversion';
import { View, Text, AdCustom, Button, ScrollView } from '@tarojs/components';
import { Divider, Loading } from '@nutui/nutui-react-taro';

import WikiBreadcrumb, { WikiBreadcrumbRef } from '@/components/wiki/WikiBreadcrumb';
import LargeLink from '@/components/wiki/widgets/LargeLink';
import Body from '@/components/wiki/widgets/Body';
import GlobalSvgFilters from '@/components/ui/GlobalSvgFilters';
import { WikiPageV4 } from '@/types/wiki';
import { wikiUnavailablePage } from '@/contexts/WikiContext';
import WikiElementMeta from '@/components/wiki/WikiElementMeta';
import WikiSearch from '@/components/wiki/WikiSearch';

import Video from '@/components/wiki/widgets/Video';
import Grid from '@/components/wiki/widgets/Grid';
import SmallLink from '@/components/wiki/widgets/SmallLink';
import './wiki.scss';

export default function Wiki() {
  const breadcrumbRef = useRef<WikiBreadcrumbRef>(null);
  const [currentPage, setCurrentPage] = useState<WikiPageV4 | null>(null);
  const [requestedLink, setRequestedLink] = useState('/entry/home');
  const [scrollRevision, setScrollRevision] = useState(0);
  const scrollTarget = `wiki-content-top-${scrollRevision}`;

  const onPush = useCallback((url: string) => {
    void breadcrumbRef.current?.onPush(url);
  }, []);

  useEffect(() => {
    onPush('/entry/home');
  }, [onPush]);

  const onPageChange = useCallback((page: WikiPageV4 | null, link: string) => {
    setCurrentPage(page);
    setRequestedLink(link);
    if (page) setScrollRevision(revision => revision + 1);
  }, []);

  const element = currentPage?.meta?.element;

  // Collect SVG filter IDs from the current wiki page for H5 rendering
  const pageFilterIds = useMemo(() => {
    if (!currentPage) return [];
    const ids: string[] = [];
    const extract = (style?: string) => {
      if (!style) return;
      const m = style.match(/url\(['"]?#([^'"]+)['"]?\)/);
      if (m?.[1]) ids.push(m[1]);
    };
    for (const section of currentPage.sections) {
      for (const widget of section.widgets ?? []) {
        const d = (widget as any).data;
        extract(d?.style);
        // conversion items
        for (const item of d?.from ?? []) extract(item?.style);
        for (const item of d?.to ?? []) extract(item?.style);
        extract(d?.fabricator?.style);
        // grid items
        for (const item of d?.items ?? []) extract(item?.style);
      }
    }
    return ids;
  }, [currentPage]);

  return (
    <View className='page wiki'>
      <WikiSearch onPush={onPush} />
      <WikiBreadcrumb ref={breadcrumbRef} onPageChange={onPageChange} />

      <ScrollView scrollY scrollIntoView={scrollTarget} className='wiki-content bg-white rounded-8'>
        <View id={scrollTarget} className='wiki-content-anchor' />
        <View className='body p-8 flex flex-col gap-8'>
          {currentPage === wikiUnavailablePage ? (
            <View className='wiki-page-status'>
              <Text>{currentPage.title}</Text>
              <Button size='mini' className='wiki-action-button' onClick={() => onPush(requestedLink)}>重试</Button>
            </View>
          ) : currentPage ? (
            <>
              {element && currentPage.sections.length === 0 && <WikiElementMeta element={element} onPush={onPush} />}
              {currentPage.sections.map((section, idx) => (
                <Fragment key={idx}>
                  <View className={`section layout-${section.layout}`}>
                    {section.widgets?.map((widget, wIdx) => {
                      switch (widget.type) {
                        case 'title':
                          return <Text key={wIdx} className='font-bold text-lg'>{widget.data.text}</Text>;
                        case 'subtitle':
                        case 'section-header':
                          return <Text key={wIdx} className='font-bold text-md'>{widget.data.text}</Text>;
                        case 'image':
                          return <Image key={wIdx} data={widget.data} />;
                        case 'video':
                          return <Video key={wIdx} />;
                        case 'divider':
                          return <Divider key={wIdx} />;
                        case 'large-link':
                          return <LargeLink key={wIdx} data={widget.data} onPush={onPush} />;
                        case 'small-link':
                          return <SmallLink key={wIdx} data={widget.data} onPush={onPush} />;
                        case 'conversion':
                          return <Conversion key={wIdx} data={widget.data} onPush={onPush} />;
                        case 'grid':
                          return <Grid key={wIdx} data={widget.data} onPush={onPush} />;
                        case 'body':
                          return <Body key={wIdx} data={widget.data} onPush={onPush} />;
                        default:
                          return <View key={wIdx}>[{(widget as any).type}]</View>;
                      }
                    })}
                  </View>
                  {idx === 0 && element && <WikiElementMeta element={element} onPush={onPush} />}
                </Fragment>
              ))}
            </>
          ) : (
            <View className='wiki-page-status'><Loading className='loading' /></View>
          )}

          {process.env.TARO_ENV === 'weapp' && <AdCustom unitId='adunit-ff208853f5f6f304' adIntervals={30} />}
        </View>
      </ScrollView>
      <GlobalSvgFilters extraFilterIds={pageFilterIds} />
    </View>
  );
}
