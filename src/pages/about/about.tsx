import Taro, { useShareAppMessage } from "@tarojs/taro";
import { View, Text, AdCustom } from "@tarojs/components";
import { Avatar, Cell } from "@nutui/nutui-react-taro";
import { ArrowRight } from "@nutui/icons-react-taro";

import icon from '@/icon.png'
import { sharedMessage } from "@/types/data";
import packageInfo from '../../../package.json'

export default function About() {

    useShareAppMessage(() => sharedMessage);

    function handleLogClick() {
        Taro.navigateTo({
            url: '/pages/about/log/log',
        });
    }

    function handleSupportClick() {
        Taro.navigateTo({
            url: '/pages/about/support/support',
        });
    }

    return (
        <View className='page'>
            <View className='flex flex-col items-center bg-white border border-black gap-4 p-16 rounded-6'>
                <Avatar src={icon} size='large' />
                <Text className='text-md font-bold text-black'>ONI产物计算器 {packageInfo.version}</Text>
                <Text className='text-sm text-gray-500'>本小程序为《缺氧》玩家提供百科查询、产线平衡计算与实用工具，仅作交流学习使用。所使用的物品名称、图标等版权归科雷娱乐所有。</Text>
            </View>
            <Cell.Group>
                <Cell title='更新日志' extra={<ArrowRight size={16} />} onClick={handleLogClick} align='center' clickable />
                <Cell title='支持运营' extra={<ArrowRight size={16} />} onClick={handleSupportClick} align='center' clickable />
            </Cell.Group>

            {process.env.TARO_ENV === 'weapp' && <AdCustom unitId='adunit-737af672508ba1fa' adIntervals={30} />}
        </View>
    )
}
