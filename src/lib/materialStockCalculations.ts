import type { MaterialMovementRow } from '@/types/database';
import type { MaterialItem } from '@/types/dashboard';

export function normalizeMaterialCategory(raw: string): string {
  const normalized = String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized || normalized.length < 2) {
    throw new Error('Material category must be at least 2 characters.');
  }
  if (normalized.length > 40) {
    throw new Error('Material category must be 40 characters or less.');
  }
  return normalized;
}

export function doesMaterialUpdateRequireStockCheck(
  existing: MaterialItem,
  nextSiteId: string,
  nextName: string,
  nextUnit: string,
  nextQty: number,
  nextUsed: number,
  nextReceived: number,
): boolean {
  if (nextUsed > nextQty + nextReceived) {
    throw new Error(
      `Used quantity (${nextUsed} ${nextUnit}) cannot exceed total stock (${nextQty + nextReceived} ${nextUnit}).`,
    );
  }

  const sameGroup =
    nextSiteId === existing.siteId &&
    nextName.trim().toLowerCase() === existing.name.trim().toLowerCase() &&
    nextUnit.trim().toLowerCase() === existing.unit.trim().toLowerCase();

  const qtyReduced = nextQty < existing.quantity;
  const usedIncreased = nextUsed > existing.used;

  return qtyReduced || usedIncreased || !sameGroup;
}

export function assertMaterialStockUpdateValid(params: {
  id: string;
  existing: MaterialItem;
  nextSiteId: string;
  nextName: string;
  nextUnit: string;
  nextQty: number;
  nextUsed: number;
  siteMaterials: readonly MaterialItem[];
  siteMovements: readonly MaterialMovementRow[];
}): void {
  const { id, existing, nextSiteId, nextName, nextUnit, nextQty, nextUsed, siteMaterials, siteMovements } = params;
  const sameGroup =
    nextSiteId === existing.siteId &&
    nextName.trim().toLowerCase() === existing.name.trim().toLowerCase() &&
    nextUnit.trim().toLowerCase() === existing.unit.trim().toLowerCase();

  const normName = existing.name.trim().toLowerCase();
  const normUnit = existing.unit.trim().toLowerCase();

  let otherPurchased = 0;
  let otherLegacyUsed = 0;
  for (const m of siteMaterials) {
    if (m.id === id) continue;
    if (
      m.siteId === existing.siteId &&
      m.name.trim().toLowerCase() === normName &&
      m.unit.trim().toLowerCase() === normUnit
    ) {
      otherPurchased += Number.isFinite(Number(m.quantity)) ? Number(m.quantity) : 0;
      otherLegacyUsed += Number.isFinite(Number(m.used)) ? Number(m.used) : 0;
    }
  }

  let mvUsed = 0;
  let mvAdded = 0;
  for (const mv of siteMovements) {
    if (
      mv.site_id === existing.siteId &&
      mv.material_name.trim().toLowerCase() === normName &&
      mv.unit.trim().toLowerCase() === normUnit
    ) {
      const q = Number(mv.quantity);
      const safeQ = Number.isFinite(q) ? q : 0;
      if (mv.movement_type === 'USAGE') {
        mvUsed += safeQ;
      } else if (mv.movement_type === 'RETURN' || mv.movement_type === 'ADJUSTMENT') {
        mvAdded += safeQ;
      }
    }
  }

  if (sameGroup) {
    const netStock = otherPurchased + nextQty + mvAdded - (otherLegacyUsed + nextUsed + mvUsed);
    if (netStock < 0) {
      const totalUsed = otherLegacyUsed + nextUsed + mvUsed;
      const minQty = Math.max(0, totalUsed - (otherPurchased + mvAdded));
      throw new Error(
        `Cannot reduce quantity below ${minQty} ${existing.unit} because ${totalUsed} ${existing.unit} have already been used.`,
      );
    }
  } else {
    const remainingOldGroup = otherPurchased + mvAdded - (otherLegacyUsed + mvUsed);
    if (remainingOldGroup < 0) {
      throw new Error(
        `Cannot move or rename ${existing.name} because recorded usage exceeds the remaining stock at this site.`,
      );
    }
  }
}
