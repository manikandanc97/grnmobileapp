import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SearchBar } from '@/components/ui/SearchBar';
import { Card } from '@/components/primitives/card';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { EmptyState } from '@/components/ui/EmptyState';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { APP_GUIDE_TOPICS, getHelpEntry } from '@/lib/helpContent';
import { safeGoBack } from '@/lib/navigationHistory';
import { IconSizes } from '@/constants/theme';
import type { AppGuideCategory, AppGuideTopic } from '@/types/help';
import { cn } from '@/lib/utils';

type CategoryFilter = 'All' | AppGuideCategory;

const CATEGORIES: readonly CategoryFilter[] = [
  'All',
  'Overview',
  'Sites & Accounts',
  'Labour & Salary',
  'Reports & Sync',
];

export default function AppGuideScreen() {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>('All');
  const [selectedTopic, setSelectedTopic] = useState<AppGuideTopic | null>(null);

  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return APP_GUIDE_TOPICS.filter((topic) => {
      if (selectedCategory !== 'All' && topic.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      const linked = topic.helpId ? getHelpEntry(topic.helpId) : null;
      const haystack = [
        topic.title,
        topic.summary,
        topic.category,
        ...topic.keywords,
        ...(topic.details ?? []),
        ...(topic.steps ?? []),
        ...(linked?.details ?? []),
        ...(linked?.impactNotes ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [searchQuery, selectedCategory]);

  const resolvedTopicData = useMemo(() => {
    if (!selectedTopic) return null;
    const linked = selectedTopic.helpId ? getHelpEntry(selectedTopic.helpId) : null;
    return {
      topic: selectedTopic,
      details: selectedTopic.details ?? linked?.details ?? [],
      calculation: linked?.staticCalculation ?? null,
      workflowTitle: selectedTopic.workflowTitle ?? linked?.workflowTitle,
      workflowSteps: selectedTopic.workflowSteps ?? linked?.workflowSteps ?? [],
      impactNotes: selectedTopic.impactNotes ?? linked?.impactNotes ?? [],
      statuses: linked?.statuses ?? [],
    };
  }, [selectedTopic]);

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="App Guide"
        showBack
        onBack={() => safeGoBack(router, '/(app)/(tabs)/profile')}
      />

      <View className="flex-1 bg-background">
        {/* Search & Category Filters */}
        <View className="px-screen-x pt-smd pb-sm gap-sm bg-background border-b border-border-subtle">
          <SearchBar
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search budgets, salary, advances, export..."
            className="bg-surface"
          />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="gap-xs py-xs"
          >
            {CATEGORIES.map((category) => {
              const isActive = selectedCategory === category;
              return (
                <Pressable
                  key={category}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isActive }}
                  onPress={() => setSelectedCategory(category)}
                  className={cn(
                    'px-smd py-xs rounded-full border active:opacity-pressed',
                    isActive
                      ? 'bg-primary border-primary'
                      : 'bg-surface border-border',
                  )}
                >
                  <Text
                    className={cn(
                      'text-caption font-semibold',
                      isActive ? 'text-on-primary' : 'text-foreground-secondary',
                    )}
                  >
                    {category}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* Topics List */}
        <ScrollView
          className="flex-1"
          contentContainerClassName="p-screen-x pb-xl gap-sm"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {filteredTopics.length === 0 ? (
            <Card className="p-md">
              <EmptyState
                icon={<AppIcon name="searchEmpty" size={IconSizes.xl} tone="muted" />}
                title="No guide topics found"
                description="Try another keyword like salary, advance, budget, or export."
              />
            </Card>
          ) : (
            filteredTopics.map((topic) => (
              <Pressable
                key={topic.id}
                accessibilityRole="button"
                accessibilityLabel={`Open guide: ${topic.title}`}
                onPress={() => setSelectedTopic(topic)}
                className="active:opacity-pressed"
              >
                <Card className="p-card flex-row items-center gap-smd">
                  <View className="w-10 h-10 rounded-md bg-brand-bg items-center justify-center shrink-0">
                    <AppIcon name={topic.icon} size={IconSizes.md} tone="brand" />
                  </View>
                  <View className="flex-1 min-w-0">
                    <View className="flex-row items-center gap-xs">
                      <Text className="text-card-title text-heading flex-1" numberOfLines={1}>
                        {topic.title}
                      </Text>
                    </View>
                    <Text
                      className="text-caption text-foreground-secondary mt-0.5"
                      numberOfLines={2}
                    >
                      {topic.summary}
                    </Text>
                  </View>
                  <AppIcon name="viewAll" size={IconSizes.sm} tone="muted" />
                </Card>
              </Pressable>
            ))
          )}
        </ScrollView>
      </View>

      {/* Topic Detail Bottom Sheet */}
      {resolvedTopicData ? (
        <BottomSheetModal
          visible={Boolean(resolvedTopicData)}
          title={resolvedTopicData.topic.title}
          subtitle={resolvedTopicData.topic.category}
          titleIcon={
            <View className="w-7 h-7 rounded-sm bg-brand-bg items-center justify-center">
              <AppIcon name={resolvedTopicData.topic.icon} size={IconSizes.sm} tone="brand" />
            </View>
          }
          scrollable
          onClose={() => setSelectedTopic(null)}
          closeAccessibilityLabel="Close guide topic"
        >
          <View className="gap-md pb-md">
            <Text className="text-body font-medium text-foreground-secondary">
              {resolvedTopicData.topic.summary}
            </Text>

            {resolvedTopicData.topic.steps && resolvedTopicData.topic.steps.length > 0 ? (
              <View className="bg-surface-muted rounded-card p-card gap-sm border border-border-subtle">
                <Text className="text-card-title text-heading">Step-by-Step</Text>
                {resolvedTopicData.topic.steps.map((step, idx) => (
                  <View key={idx} className="flex-row items-start gap-sm">
                    <View className="w-5 h-5 rounded-full bg-brand-bg items-center justify-center mt-0.5 shrink-0">
                      <Text className="text-label font-bold text-brand">{idx + 1}</Text>
                    </View>
                    <Text className="flex-1 text-body text-foreground leading-5">{step}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {resolvedTopicData.details.length > 0 ? (
              <View className="bg-surface-muted rounded-card p-card gap-sm border border-border-subtle">
                <Text className="text-card-title text-heading">Key Details</Text>
                {resolvedTopicData.details.map((line, idx) => (
                  <View key={idx} className="flex-row items-start gap-sm">
                    <View className="w-1.5 h-1.5 rounded-full bg-brand mt-2 shrink-0" />
                    <Text className="flex-1 text-body text-foreground leading-5">{line}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {resolvedTopicData.calculation ? (
              <View className="bg-surface rounded-card border border-border p-card gap-sm">
                <Text className="text-card-title text-heading">
                  {resolvedTopicData.calculation.heading}
                </Text>
                <View className="bg-brand-bg rounded-md px-smd py-sm border border-border-subtle">
                  <Text className="text-caption font-semibold text-brand">
                    {resolvedTopicData.calculation.formula}
                  </Text>
                </View>
                {resolvedTopicData.calculation.rows.map((row, idx) => (
                  <View
                    key={idx}
                    className={cn(
                      'flex-row items-center justify-between gap-sm py-xs',
                      row.isResult && 'border-t border-border pt-sm',
                    )}
                  >
                    <Text
                      className={cn(
                        'text-body flex-1',
                        row.isResult ? 'font-bold text-heading' : 'text-foreground-secondary',
                      )}
                    >
                      {row.operator ? `${row.operator} ` : ''}
                      {row.label}
                    </Text>
                    <Text
                      className={cn(
                        'text-body font-semibold',
                        row.isResult ? 'text-brand font-bold' : 'text-heading',
                      )}
                    >
                      {row.value}
                    </Text>
                  </View>
                ))}
                {resolvedTopicData.calculation.note ? (
                  <Text className="text-caption text-foreground-secondary pt-xs border-t border-border-subtle">
                    {resolvedTopicData.calculation.note}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {resolvedTopicData.workflowSteps.length > 0 ? (
              <View className="bg-surface rounded-card border border-border p-card gap-sm">
                <Text className="text-card-title text-heading">
                  {resolvedTopicData.workflowTitle || 'Connected Workflow'}
                </Text>
                {resolvedTopicData.workflowSteps.map((step, idx) => (
                  <View key={idx} className="gap-xs">
                    <View className="flex-row items-start gap-smd bg-surface-muted rounded-md p-sm border border-border-subtle">
                      <View className="w-7 h-7 rounded-sm bg-brand-bg items-center justify-center shrink-0 mt-0.5">
                        <AppIcon
                          name={step.icon ?? 'navigateForward'}
                          size={IconSizes.sm}
                          tone="brand"
                        />
                      </View>
                      <View className="flex-1 min-w-0">
                        <Text className="text-secondary font-bold text-heading">
                          {idx + 1}. {step.label}
                        </Text>
                        <Text className="text-caption text-foreground-secondary mt-0.5">
                          {step.detail}
                        </Text>
                      </View>
                    </View>
                    {idx < resolvedTopicData.workflowSteps.length - 1 ? (
                      <View className="items-center py-0.5">
                        <AppIcon name="expand" size={14} tone="muted" />
                      </View>
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}

            {resolvedTopicData.impactNotes.length > 0 ? (
              <View className="bg-warning-bg rounded-card border border-border-subtle p-card gap-xs">
                <View className="flex-row items-center gap-xs">
                  <AppIcon name="warning" size={IconSizes.sm} tone="warning" />
                  <Text className="text-card-title text-warning">Important Impact</Text>
                </View>
                {resolvedTopicData.impactNotes.map((note, idx) => (
                  <Text key={idx} className="text-caption text-foreground leading-5">
                    {note}
                  </Text>
                ))}
              </View>
            ) : null}

            {resolvedTopicData.statuses.length > 0 ? (
              <View className="bg-surface rounded-card border border-border p-card gap-sm">
                <Text className="text-card-title text-heading">Status Meanings</Text>
                {resolvedTopicData.statuses.map((st, idx) => (
                  <View key={idx} className="gap-1">
                    <View className="flex-row items-center">
                      <StatusBadge
                        status={st.label}
                        type={
                          st.tone === 'success'
                            ? 'success'
                            : st.tone === 'warning'
                              ? 'warning'
                              : st.tone === 'error'
                                ? 'error'
                                : st.tone === 'brand'
                                  ? 'info'
                                  : 'neutral'
                        }
                        compact
                      />
                    </View>
                    <Text className="text-caption text-foreground-secondary">
                      {st.description}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        </BottomSheetModal>
      ) : null}
    </ScreenWrapper>
  );
}
