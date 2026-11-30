import { View, Text, AdCustom } from '@tarojs/components';
import Taro from '@tarojs/taro';
import FilteredImage from '@/components/ui/FilteredImage';
import { ORIGIN_BASE } from '@/types/data';
import './other-tools.scss';

const TOOLS = [
  { name: '流体分层速查', icon: `${ORIGIN_BASE}/upload/oni/v4/images/ui_elements-liquids.webp`, url: '/pages/other-tools/layering/layering' },
  { name: '间歇泉计算', icon: `${ORIGIN_BASE}/upload/oni/v4/images/geyser_gas_steam_0_ui_False.webp`, url: '/pages/other-tools/geyser/geyser' },
  { name: '热量计算', icon: `${ORIGIN_BASE}/upload/oni/v4/images/liquidconditioner_0_ui_False.webp`, url: '/pages/other-tools/thermal/thermal' },
  { name: '火箭需求计算', icon: `${ORIGIN_BASE}/upload/oni/v4/images/rocket_cluster_steam_engine_0_ui_False.webp`, url: '/pages/other-tools/rocket/rocket' },
];

export default function OtherTools() {
  const handleItemClick = (url: string) => {
    Taro.navigateTo({ url });
  };

  return (
    <View className='page other-tools p-8'>
      <View className='large-link-grid'>
        {TOOLS.map((tool) => (
          <View
            key={tool.name}
            className='large-link bg-white p-8 flex flex-col items-center border border-gray rounded-4 gap-8'
            onClick={() => handleItemClick(tool.url)}
          >
            <FilteredImage src={tool.icon} className='h-64 w-64' mode='aspectFit' />
            <Text className='text-md'>{tool.name}</Text>
          </View>
        ))}
      </View>
      {process.env.TARO_ENV === 'weapp' && <AdCustom unitId='adunit-3ea00a0b550cb48c' adIntervals={30} />}
    </View>
  );
}
