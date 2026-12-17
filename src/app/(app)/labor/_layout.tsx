import React from 'react';
import { Stack } from 'expo-router';
import { Colors } from '@/constants/theme';

export const unstable_settings = {
  initialRouteName: 'index',
};

export default function LaborLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: Colors.light.background },
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Labour Attendance' }} />
      <Stack.Screen
        name="weekly"
        options={{
          title: 'Weekly Labour Salary',
          presentation: 'card',
        }}
      />
    </Stack>
  );
}
