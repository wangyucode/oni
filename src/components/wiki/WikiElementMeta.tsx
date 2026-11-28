import { Text, View } from '@tarojs/components';
import { normalizeWikiLink, WikiElementPropertiesV4 } from '@/types/wiki';

const stateLabels: Record<string, string> = {
  Solid: '固态',
  Liquid: '液态',
  Gas: '气态',
  Vacuum: '真空',
};

interface Props {
  element: WikiElementPropertiesV4;
  onPush: (link: string) => void;
}

export default function WikiElementMeta({ element, onPush }: Props) {
  const properties = [
    { label: '比热容', value: element.specificHeatCapacity, unit: 'DTU/g/°C' },
    { label: '热导率', value: element.thermalConductivity, unit: 'DTU/(m·s·°C)' },
    {
      label: '低温相变',
      value: element.lowTemp,
      unit: '°C',
      target: element.lowTempTransitionTarget,
      targetName: element.lowTempTransitionTargetName,
    },
    {
      label: '高温相变',
      value: element.highTemp,
      unit: '°C',
      target: element.highTempTransitionTarget,
      targetName: element.highTempTransitionTargetName,
    },
  ];

  return (
    <View className='wiki-element'>
      <View className='wiki-element-heading'>
        <Text className='font-bold'>元素属性</Text>
        <Text className='wiki-tag'>{stateLabels[element.state] ?? element.state}</Text>
      </View>
      <View className='wiki-element-properties'>
        {properties.map(({ label, value, unit, target, targetName }) => (value !== undefined || target) && (
          <View key={label} className='wiki-element-property'>
            <Text className='wiki-element-label'>{label}</Text>
            {value !== undefined && <Text>{value} {unit}</Text>}
            {target && (
              <Text className='wiki-action' onClick={() => onPush(`/entry/${encodeURIComponent(normalizeWikiLink(target))}`)}>
                → {targetName || target}
              </Text>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}
