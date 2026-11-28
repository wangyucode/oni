import { useContext } from 'react';
import { WikiContext } from '@/contexts/WikiContext';
import { View, Text } from '@tarojs/components';
import { LargeLinkWidget } from '@/types/data';
import FilteredImage from '@/components/ui/FilteredImage';
import { getFilter } from '@/utils/utils';

interface LargeLinkProps {
  data: LargeLinkWidget['data'];
  onPush: (url: string) => void;
}

const SmallLink = ({ data, onPush }: LargeLinkProps) => {
  const { resolveImageUrl } = useContext(WikiContext);
  return (
    <View
      className='small-link bg-white px-8 flex items-center border border-gray rounded-4 gap-4 w-fit'
      onClick={() => data.link && onPush(data.link)}
    >
      {data.icon && (
        <FilteredImage
          src={resolveImageUrl(data.icon)}
          iconFilter={getFilter(data.style)}
          style={{ width: 32, height: 32 }}
          mode='aspectFit'
        />
      )}
      <Text className='text-md'>{data.text}</Text>
    </View>
  );
};

export default SmallLink;
