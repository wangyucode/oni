import { Text, View } from '@tarojs/components';
import { Button, InputNumber, Popup } from '@nutui/nutui-react-taro';
import type { CalcNodeDef, LPNodeInstance } from '@/types/calculator';
import { CalculatorIcon, formatSolvedCount } from './NodePickerPopup';

interface Props {
  definition: CalcNodeDef;
  node: LPNodeInstance;
  solvedValue?: number;
  onChange: (patch: Partial<Pick<LPNodeInstance, 'mode' | 'count' | 'variantSelections'>>) => void;
  onRemove: () => void;
  onClose: () => void;
}

export default function NodeEditPopup({ definition, node, solvedValue, onChange, onRemove, onClose }: Props) {
  const unit = definition.category === 'duplicant' ? '人' : '台';
  return (
    <Popup visible position='bottom' round closeable onClose={onClose}>
      <View className='lp-editor'>
        <View className='lp-row'>
          <CalculatorIcon icon={definition.icon} />
          <Text className='lp-heading'>{definition.name}</Text>
        </View>
        <View className='lp-wrap'>
          <Button size='small' type={node.mode === 'fixed' ? 'primary' : 'default'}
            onClick={() => onChange({ mode: 'fixed' })}
          >固定值</Button>
          <Button size='small' type={node.mode === 'solve' ? 'primary' : 'default'}
            onClick={() => onChange({ mode: 'solve' })}
          >待求解</Button>
        </View>
        {node.mode === 'fixed' ? (
          <View className='lp-row'>
            <Text>数量</Text>
            <InputNumber type='number' min={1} max={Number.MAX_SAFE_INTEGER} step={1} digits={0} value={node.count}
              beforeChange={async (value) => Number.isSafeInteger(Number(value)) && Number(value) >= 1}
              onChange={(value, event) => {
                // NutUI rounds typed values on blur before calling onChange.
                const target = event.target as { value?: string };
                const count = Number(target?.value ?? value);
                if (Number.isSafeInteger(count) && count >= 1) onChange({ count });
              }}
            />
            <Text>{unit}</Text>
          </View>
        ) : (
          <Text className='lp-solved-value'>
            {solvedValue === undefined ? '暂无法求解' : `${formatSolvedCount(solvedValue, 2)} ${unit}`}
          </Text>
        )}
        {definition.variants?.map((group) => (
          <View className='lp-wrap' key={group.key}>
            <Text>{group.label}</Text>
            {group.options.map((option) => (
              <Button key={option.key} size='small'
                type={(node.variantSelections[group.key] ?? group.options[0]?.key) === option.key ? 'primary' : 'default'}
                onClick={() => onChange({ variantSelections: { [group.key]: option.key } })}
              >{option.label}</Button>
            ))}
          </View>
        ))}
        <Button block type='danger' fill='outline' onClick={onRemove}>移除节点</Button>
      </View>
    </Popup>
  );
}
