import React from 'react';
import { Stack } from 'expo-router';
import { Colors } from '@/constants/theme';

export const unstable_settings = {
  initialRouteName: 'index',
};

export default function SitesLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: Colors.light.background },
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Sites' }} />
      <Stack.Screen
        name="[id]"
        options={{
          presentation: 'card',
        }}
      />
      <Stack.Screen
        name="add"
        options={{
          presentation: 'modal',
        }}
      />
      <Stack.Screen
        name="edit"
        options={{
          presentation: 'modal',
        }}
      />
      <Stack.Screen
        name="quick-expense"
        options={{
          presentation: 'modal',
        }}
      />
      <Stack.Screen
        name="site-payment"
        options={{
          presentation: 'modal',
        }}
      />
    </Stack>
  );
}
