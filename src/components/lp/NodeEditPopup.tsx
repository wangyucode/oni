import { ScrollView, Text, View } from '@tarojs/components';
import { Button, InputNumber, Popup } from '@nutui/nutui-react-taro';
import type { CalcNodeDef, LPNodeInstance } from '@/types/calculator';
import { CalculatorIcon } from './NodePickerPopup';

interface Props {
  definition: CalcNodeDef;
  node: LPNodeInstance;
  onChange: (patch: Partial<Pick<LPNodeInstance, 'mode' | 'count' | 'variantSelections'>>) => void;
  kind?: 'add' | 'edit';
  onAdd?: () => void;
  onRemove?: () => void;
  onClose: () => void;
}

export default function NodeEditPopup({ definition, node, onChange, onRemove, onAdd, onClose, kind = 'edit' }: Props) {
  const unit = {
    duplicant: '人',
    critter: '只',
    plant: '株',
    phase: 'kg/s',
  }[definition.category] ?? '台';
  return (
    <Popup visible position='bottom' round closeable onClose={onClose}>
      <View className={process.env.TARO_ENV === 'h5' ? 'lp-editor lp-popup-h5' : 'lp-editor'}>
        <View className='lp-row'>
          <CalculatorIcon icon={definition.icon} />
          <Text className='lp-heading'>{definition.name}</Text>
        </View>
        <ScrollView className='lp-editor-content' scrollY>
          <View className='lp-editor-options'>
          <View className='lp-wrap lp-option-row'>
            <Text className='lp-label'>约束类型：</Text>
            <Button size='small' fill='outline' type={node.mode === 'fixed' ? 'primary' : 'default'}
              onClick={() => onChange({ mode: 'fixed' })}
            >固定值</Button>
            <Button size='small' fill='outline' type={node.mode === 'solve' ? 'primary' : 'default'}
              onClick={() => onChange({ mode: 'solve' })}
            >待求解</Button>
          </View>
          {node.mode === 'fixed' ? (
            <View className='lp-row'>
              <Text className='lp-label'>数量：</Text>
              <InputNumber className='lp-count-input' type='number' min={1} max={Number.MAX_SAFE_INTEGER} step={1} digits={0} value={node.count}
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
          ) : null}
          {definition.variants?.map((group) => (
            <View className='lp-wrap lp-option-row' key={group.key}>
              <Text className='lp-label'>{group.label}：</Text>
              {group.options.map((option) => (
                <Button key={option.key} size='small' fill='outline'
                  type={(node.variantSelections[group.key] ?? group.options[0]?.key) === option.key ? 'primary' : 'default'}
                  onClick={() => onChange({ variantSelections: { [group.key]: option.key } })}
                >{option.label}</Button>
              ))}
            </View>
          ))}
          </View>
        </ScrollView>
        {kind === 'add'
          ? <Button block type='primary' onClick={onAdd}>添加节点</Button>
          : <Button block type='danger' fill='outline' onClick={onRemove}>移除节点</Button>}
      </View>
    </Popup>
  );
}
