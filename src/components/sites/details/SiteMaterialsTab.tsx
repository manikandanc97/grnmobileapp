import React from 'react';
import { MaterialItem } from '@/types/dashboard';
import { MaterialMovementRow } from '@/types/database';
import { MaterialStockSummary } from '@/services/materials';
import {
  MaterialsModuleContent,
  MaterialTab,
} from '@/components/materials/MaterialsModuleContent';

export type { MaterialTab };

interface SiteMaterialsTabProps {
  siteName: string;
  isSiteReadOnly?: boolean;
  materialsLoading: boolean;
  movementsLoading?: boolean;
  materialSubTab: MaterialTab;
  onChangeSubTab: (tab: MaterialTab) => void;
  siteStockList: MaterialStockSummary[];
  filteredMaterials: MaterialItem[];
  movements: MaterialMovementRow[];
  materialSearchQuery: string;
  onChangeSearchQuery: (query: string) => void;
  categories: string[];
  activeCategory: string;
  onChangeCategory: (category: string) => void;
  onOpenEditMaterial: (mat: MaterialItem) => void;
  onRequestDeleteMaterial: (mat: MaterialItem) => void;
  onMovementSaved: () => void | Promise<void>;
  hasMoreMaterials?: boolean;
  loadingMoreMaterials?: boolean;
  loadMoreMaterialsError?: string | null;
  onLoadMoreMaterials?: () => void;
  hasMoreMovements?: boolean;
  loadingMoreMovements?: boolean;
  loadMoreMovementsError?: string | null;
  onLoadMoreMovements?: () => void;
}

/**
 * Site Details -> Materials tab adapter that renders the shared MaterialsModuleContent.
 */
export function SiteMaterialsTab({
  siteName,
  isSiteReadOnly = false,
  materialsLoading,
  movementsLoading = false,
  materialSubTab,
  onChangeSubTab,
  siteStockList,
  filteredMaterials,
  movements,
  materialSearchQuery,
  onChangeSearchQuery,
  categories,
  activeCategory,
  onChangeCategory,
  onOpenEditMaterial,
  onRequestDeleteMaterial,
  onMovementSaved,
  hasMoreMaterials,
  loadingMoreMaterials,
  loadMoreMaterialsError,
  onLoadMoreMaterials,
  hasMoreMovements,
  loadingMoreMovements,
  loadMoreMovementsError,
  onLoadMoreMovements,
}: SiteMaterialsTabProps) {
  return (
    <MaterialsModuleContent
      siteName={siteName}
      isSiteReadOnly={isSiteReadOnly}
      embedded
      activeTab={materialSubTab}
      onChangeTab={onChangeSubTab}
      searchQuery={materialSearchQuery}
      onChangeSearchQuery={onChangeSearchQuery}
      categories={categories}
      activeCategory={activeCategory}
      onChangeCategory={onChangeCategory}
      stockList={siteStockList}
      filteredPurchases={filteredMaterials}
      movements={movements}
      loading={materialsLoading}
      movementsLoading={movementsLoading}
      hasMorePurchases={hasMoreMaterials}
      loadingMorePurchases={loadingMoreMaterials}
      loadMorePurchasesError={loadMoreMaterialsError}
      onLoadMorePurchases={onLoadMoreMaterials}
      hasMoreMovements={hasMoreMovements}
      loadingMoreMovements={loadingMoreMovements}
      loadMoreMovementsError={loadMoreMovementsError}
      onLoadMoreMovements={onLoadMoreMovements}
      onEditPurchase={onOpenEditMaterial}
      onDeletePurchase={onRequestDeleteMaterial}
      onMovementSaved={onMovementSaved}
    />
  );
}
