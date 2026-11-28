import { useContext } from 'react';
import { WikiContext } from '@/contexts/WikiContext';

import FilteredImage from "@/components/ui/FilteredImage";
import { ImageWidget } from "@/types/data";
import { getFilter } from "@/utils/utils";

interface Props {
    data: ImageWidget['data']
}

export default function Image({ data }: Props) {
    const { resolveImageUrl } = useContext(WikiContext);
    return (
        <FilteredImage
          src={resolveImageUrl(data.src)}
          iconFilter={getFilter(data.style)}
          style={{ width: 128, height: 128 }}
          mode='aspectFit'
        />
    );
}