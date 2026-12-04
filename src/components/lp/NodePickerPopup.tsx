import { useContext, useState } from 'react';
import { Input, ScrollView, Text, View } from '@tarojs/components';
import { Popup } from '@nutui/nutui-react-taro';
import FilteredImage from '@/components/ui/FilteredImage';
import { WikiContext } from '@/contexts/WikiContext';
import type { CalcDatasetV4, CalcIcon, CalcNodeDef } from '@/types/calculator';

export function CalculatorIcon({ icon }: { icon?: CalcIcon }) {
  const { resolveImageUrl } = useContext(WikiContext);
  if (!icon) return null;
  const filter = icon.tintHex ? `url(#colorMultiply-${icon.tintHex})` : undefined;
  // H5 assigns iconFilter directly to style.filter. Weapp extracts the SVG filter ID.
  const iconFilter = filter && process.env.TARO_ENV !== 'h5' ? `filter: ${filter}` : filter;
  return (
    <FilteredImage
      className='lp-icon'
      mode='aspectFit'
      src={resolveImageUrl('/images/' + icon.file)}
      iconFilter={iconFilter}
    />
  );
}

export { formatMass, formatNumber, formatPower, formatHeat, formatCalories, formatCount, formatSolvedCount } from '@/lib/lp-format';

interface Props {
  nodes: CalcNodeDef[];
  categoryIcons: CalcDatasetV4['categoryIcons'];
  onClose: () => void;
  onAdd: (node: CalcNodeDef) => void;
}

const categories: { id: CalcNodeDef['category']; label: string }[] = [
  { id: 'duplicant', label: '复制人' },
  { id: 'building', label: '建筑' },
  { id: 'plant', label: '植物' },
  { id: 'critter', label: '动物' },
  { id: 'phase', label: '相变' },
];

export default function NodePickerPopup({ nodes, categoryIcons, onClose, onAdd }: Props) {
  const [keyword, setKeyword] = useState('');
  const [category, setCategory] = useState<CalcNodeDef['category']>();
  const [subCategory, setSubCategory] = useState<string>();
  const query = keyword.trim().toLowerCase();
  const available = categories.filter(({ id }) => nodes.some((node) => node.category === id));
  const categoryNodes = nodes.filter((node) => node.category === category);
  const subCategories = [...new Set(categoryNodes.map((node) => node.subCategory))];
  const selectedCategory = categories.find(({ id }) => id === category);
  const matching = query
    ? nodes.filter((node) => `${node.name} ${node.id} ${node.subCategory} ${categories.find(({ id }) => id === node.category)?.label ?? ''} ${(node.variants ?? []).flatMap(({ options }) => options.map(({ label }) => label)).join(' ')}`.toLowerCase().includes(query))
    : categoryNodes.filter((node) => node.subCategory === subCategory);

  function selectCategory(id: CalcNodeDef['category']) {
    const subs = [...new Set(nodes.filter((node) => node.category === id).map((node) => node.subCategory))];
    setCategory(id);
    setSubCategory(subs.length === 1 ? subs[0] : undefined);
  }

  return (
    <Popup visible position='bottom' round closeable onClose={onClose}>
      <View className={process.env.TARO_ENV === 'h5' ? 'lp-picker lp-popup-h5' : 'lp-picker'}>
        <Text className='lp-heading'>添加转换节点</Text>
        <Input className='lp-search' value={keyword} placeholder='搜索转换节点' confirmType='search'
          onInput={({ detail }) => setKeyword(detail.value)}
        />
        {!query && category && (
          <View className='lp-breadcrumb'>
            <Text onClick={() => { setCategory(undefined); setSubCategory(undefined); }}>全部分类</Text>
            <Text> / </Text>
            <Text onClick={() => { if (subCategories.length > 1) setSubCategory(undefined); }}>{selectedCategory?.label}</Text>
            {subCategory && subCategories.length > 1 && <Text> / {subCategory}</Text>}
          </View>
        )}
        <ScrollView className='lp-picker-list' scrollY scrollTop={0} key={`${query}-${category}-${subCategory}`}>
          <View className='lp-grid'>
            {!query && !category && available.map(({ id, label }) => (
              <View className='lp-picker-cell' key={id} onClick={() => selectCategory(id)}>
                <CalculatorIcon icon={(id === 'plant' ? categoryIcons?.plant?.['植物'] : id === 'phase' ? categoryIcons?.phase?.['相变'] : undefined) ?? nodes.find((node) => node.category === id)?.icon} />
                <Text>{label}</Text>
              </View>
            ))}
            {!query && category && !subCategory && subCategories.map((name) => {
              const subNodes = categoryNodes.filter((node) => node.subCategory === name);
              return <View className='lp-picker-cell' key={name} onClick={() => subNodes.length === 1 ? onAdd(subNodes[0]) : setSubCategory(name)}>
                <CalculatorIcon icon={categoryIcons?.[category]?.[name]} />
                <Text>{name}</Text>
              </View>;
            })}
            {(query || subCategory) && matching.map((node) => (
              <View className='lp-picker-cell' key={node.id} onClick={() => onAdd(node)}>
                <CalculatorIcon icon={node.icon} />
                <Text>{node.name}</Text>
              </View>
            ))}
          </View>
          {query && !matching.length && <View className='lp-empty'>没有匹配的转换节点</View>}
        </ScrollView>
      </View>
    </Popup>
  );
}
