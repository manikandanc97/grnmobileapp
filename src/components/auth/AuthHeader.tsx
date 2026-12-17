import { View } from 'react-native';
import { BrandMark } from '@/components/brand/BrandMark';
import { Text } from '@/components/primitives/text';
import { AuthTokens } from '@/constants/theme';

export function AuthHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <View className="items-start pt-xl pb-lg">
      <BrandMark size={AuthTokens.brandMarkSize} />
      <View className="w-auth-rule-w h-auth-rule-h bg-accent rounded-auth-rule mt-xl mb-auth-rule-mb" />
      <Text variant="h1">{title}</Text>
      <Text className="text-foreground-secondary mt-sm max-w-auth-subtitle">
        {subtitle}
      </Text>
    </View>
  );
}
