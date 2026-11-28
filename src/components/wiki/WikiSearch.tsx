import { useContext, useMemo, useState } from 'react';
import { Button, Input, ScrollView, Text, View } from '@tarojs/components';
import FilteredImage from '@/components/ui/FilteredImage';
import { WikiContext } from '@/contexts/WikiContext';
import { WikiSearchItemV4 } from '@/types/wiki';
import { getFilter } from '@/utils/utils';

const categoryLabels: Record<string, string> = {
  elements: '元素',
  ELEMENTS: '元素',
  ELEMENTSSOLID: '固体元素',
  ELEMENTTYPES: '元素类型',
  BUILDINGS: '建筑',
  BUILDCATEGORYCATEGORY: '建筑分类',
  BUILDCATEGORYBASE: '基础建筑',
  BUILDCATEGORYOXYGEN: '氧气',
  BUILDCATEGORYPOWER: '电力',
  BUILDCATEGORYFOOD: '食物',
  BUILDCATEGORYPLUMBING: '管道',
  BUILDCATEGORYHVAC: '通风',
  BUILDCATEGORYREFINING: '精炼',
  BUILDCATEGORYMEDICAL: '医疗',
  BUILDCATEGORYFURNITURE: '家具',
  BUILDCATEGORYEQUIPMENT: '装备',
  BUILDCATEGORYUTILITIES: '实用设施',
  BUILDCATEGORYAUTOMATION: '自动化',
  BUILDCATEGORYCONVEYANCE: '运输',
  BUILDCATEGORYROCKETRY: '火箭',
  BUILDCATEGORYHEP: '辐射',
  BUILDCATEGORYFARM: '农业',
  BUILDINGMATERIALCLASSES: '建筑材料',
  CREATURES: '生物',
  'CREATURES::TYPES': '生物类型',
  PLANTS: '植物',
  'PLANTS::TYPES': '植物类型',
  FOOD: '食物',
  GEYSERS: '间歇泉',
  TECH: '科技',
  TECHCOMPONENTS: '科技组件',
  EQUIPMENT: '装备',
  BIOMES: '生态区',
  ROOMS: '房间',
  DISEASE: '疾病',
  ROLES: '职业',
  STORYTRAITS: '故事特质',
  MEDICINES: '药物',
  INDUSTRIALINGREDIENTS: '工业原料',
  EMAILS: '邮件',
  JOURNALS: '日志',
  RESEARCHNOTES: '研究笔记',
  INVESTIGATIONS: '调查',
  NOTICES: '通知',
  MYLOG: '个人日志',
  SYSTEMS: '系统',
  MISCELLANEOUSTIPS: '杂项提示',
  VIDEOTUTORIALS: '视频教程',
  DUPLICANTSCATEGORY: '复制人',
  ORNAMENTS: '装饰品',
  MEDIA: '媒体',
  ROOT: '根目录',
  Root: '根目录',
  other: '其他',
};

export default function WikiSearch({ onPush }: { onPush: (link: string) => void }) {
  const { searchIndex, searchLoading, ensureSearchIndex, resolveImageUrl } = useContext(WikiContext);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  function loadIndex() {
    setFailed(false);
    void ensureSearchIndex().catch(() => setFailed(true));
  }

  function clear() {
    setQuery('');
    setOpen(false);
  }

  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    const exact: WikiSearchItemV4[] = [];
    const prefix: WikiSearchItemV4[] = [];
    const partial: WikiSearchItemV4[] = [];
    for (const item of searchIndex) {
      const fields = [item.title, item.slug, ...item.keywords].map(field => field.toLowerCase());
      if (fields.includes(term)) exact.push(item);
      else if (fields.some(field => field.startsWith(term))) prefix.push(item);
      else if (fields.some(field => field.includes(term))) partial.push(item);
    }
    return [...exact, ...prefix, ...partial].slice(0, 20);
  }, [query, searchIndex]);

  return (
    <View className='wiki-search'>
      <View className='wiki-search-field'>
        <Input
          className='wiki-search-input'
          placeholder='搜索词条'
          value={query}
          onFocus={() => { setOpen(true); loadIndex(); }}
          onInput={event => { setQuery(event.detail.value); setOpen(true); loadIndex(); }}
          confirmType='search'
        />
        {query && <Button size='mini' className='wiki-action-button' onClick={clear}>清除</Button>}
      </View>
      {open && (
        searchLoading ? <View className='wiki-search-status'>正在加载搜索索引…</View>
          : failed ? (
            <View className='wiki-search-status'>
              <Text>搜索索引加载失败</Text>
              <Button size='mini' className='wiki-action-button' onClick={loadIndex}>重试</Button>
            </View>
          ) : query.trim() && (matches.length ? (
            <ScrollView scrollY className='wiki-search-results' style={{ height: Math.min(matches.length, 5) * 44 }}>
              {matches.map(item => (
                <View key={item.slug} className='wiki-search-result' onClick={() => { clear(); onPush(item.link); }}>
                  {item.icon && (
                    <FilteredImage
                      src={resolveImageUrl(item.icon)}
                      iconFilter={getFilter(item.style)}
                      style={{ width: 28, height: 28, flexShrink: 0 }}
                      mode='aspectFit'
                    />
                  )}
                  <Text className='wiki-search-title'>{item.title}</Text>
                  <Text className='wiki-tag'>{categoryLabels[item.category] ?? item.category}</Text>
                </View>
              ))}
            </ScrollView>
          ) : <View className='wiki-search-status'>没有匹配的词条</View>)
      )}
    </View>
  );
}
