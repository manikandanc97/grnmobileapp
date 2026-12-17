import React from 'react';
import { View } from 'react-native';
import { SelectField } from '@/components/ui/SelectField';
import { ExpenseCategory } from '@/types/dashboard';

interface ExpenseFilterProps {
  categories: ('All' | ExpenseCategory)[];
  selectedCategory: 'All' | ExpenseCategory;
  onSelectCategory: (category: 'All' | ExpenseCategory) => void;
  periods: string[];
  selectedPeriod: string;
  onSelectPeriod: (period: string) => void;
}

export function ExpenseFilter({
  categories,
  selectedCategory,
  onSelectCategory,
  periods,
  selectedPeriod,
  onSelectPeriod,
}: ExpenseFilterProps) {
  return (
    <View className="flex-row gap-sm px-md mb-sm">
      <View className="flex-1">
        <SelectField
          value={selectedPeriod}
          options={periods.map((p) => ({ label: p, value: p }))}
          onChange={(val) => onSelectPeriod(val)}
          placeholder="Filter by Period"
        />
      </View>

      <View className="flex-1">
        <SelectField
          value={selectedCategory}
          options={categories.map((c) => ({
            label: c === 'All' ? 'All categories' : c,
            value: c,
          }))}
          onChange={(val) => onSelectCategory(val as any)}
          placeholder="Filter by Category"
        />
      </View>
    </View>
  );
}
