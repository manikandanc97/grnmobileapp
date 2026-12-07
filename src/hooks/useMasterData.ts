import { useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_MATERIAL_CATEGORIES, DEFAULT_MATERIAL_UNITS } from '@/constants/masterData';
import { getMaterials } from '@/services/materials';

const CATEGORY_STORAGE_KEY = '@grn_material_categories';
const UNIT_STORAGE_KEY = '@grn_material_units';

export function normalizeCategoryName(raw: string): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function mergeUniqueCategories(...lists: readonly (readonly (string | null | undefined)[])[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const list of lists) {
    for (const raw of list) {
      const normalized = normalizeCategoryName(raw ?? '');
      if (!normalized) continue;
      const key = normalized.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(normalized);
      }
    }
  }
  return result;
}

export function validateCategoryName(
  raw: string,
  existingCategories: readonly string[],
): { valid: boolean; normalized: string; error?: string } {
  const normalized = normalizeCategoryName(raw);
  if (!normalized) {
    return { valid: false, normalized: '', error: 'Category name is required.' };
  }
  if (normalized.length < 2) {
    return { valid: false, normalized, error: 'Category name must be at least 2 characters.' };
  }
  if (normalized.length > 40) {
    return { valid: false, normalized, error: 'Category name must be 40 characters or less.' };
  }
  const duplicate = existingCategories.some(
    (c) => normalizeCategoryName(c).toLowerCase() === normalized.toLowerCase(),
  );
  if (duplicate) {
    return { valid: false, normalized, error: 'This category already exists.' };
  }
  return { valid: true, normalized };
}

export function useMasterData() {
  const [categories, setCategories] = useState<string[]>(DEFAULT_MATERIAL_CATEGORIES);
  const [units, setUnits] = useState<string[]>(DEFAULT_MATERIAL_UNITS);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    try {
      const storedCategories = await AsyncStorage.getItem(CATEGORY_STORAGE_KEY);
      const storedUnits = await AsyncStorage.getItem(UNIT_STORAGE_KEY);

      if (storedCategories) {
        const parsed = JSON.parse(storedCategories);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const deduped = mergeUniqueCategories(parsed);
          setCategories(deduped.length > 0 ? deduped : DEFAULT_MATERIAL_CATEGORIES);
        } else {
          setCategories(DEFAULT_MATERIAL_CATEGORIES);
        }
      } else {
        setCategories(DEFAULT_MATERIAL_CATEGORIES);
      }

      if (storedUnits) {
        const parsed = JSON.parse(storedUnits);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setUnits(parsed);
        } else {
          setUnits(DEFAULT_MATERIAL_UNITS);
        }
      } else {
        setUnits(DEFAULT_MATERIAL_UNITS);
      }
    } catch (e) {
      console.error('Failed to load master data', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    Promise.resolve().then(() => loadData());
  }, []);

  const addCategory = async (
    newCategory: string,
  ): Promise<{ success: boolean; category?: string; message?: string }> => {
    const check = validateCategoryName(newCategory, categories);
    if (!check.valid) {
      return { success: false, message: check.error };
    }
    const updated = [...categories, check.normalized];
    setCategories(updated);
    await AsyncStorage.setItem(CATEGORY_STORAGE_KEY, JSON.stringify(updated));
    return { success: true, category: check.normalized };
  };

  const deleteCategory = async (categoryToDelete: string): Promise<{ success: boolean; message?: string }> => {
    try {
      const materials = await getMaterials();
      const inUse = materials.some((m) => m.category === categoryToDelete);

      if (inUse) {
        return {
          success: false,
          message: 'This category is currently used by existing materials and cannot be deleted.',
        };
      }

      const updated = categories.filter((c) => c !== categoryToDelete);
      setCategories(updated);
      await AsyncStorage.setItem(CATEGORY_STORAGE_KEY, JSON.stringify(updated));
      return { success: true };
    } catch (e) {
      console.error('Failed to delete category', e);
      return { success: false, message: 'Failed to check category usage.' };
    }
  };

  const addUnit = async (newUnit: string) => {
    const normalized = normalizeCategoryName(newUnit);
    if (!normalized || units.some((u) => u.toLowerCase() === normalized.toLowerCase())) return;
    const updated = [...units, normalized];
    setUnits(updated);
    await AsyncStorage.setItem(UNIT_STORAGE_KEY, JSON.stringify(updated));
  };

  return {
    categories,
    units,
    loading,
    addCategory,
    deleteCategory,
    addUnit,
  };
}
