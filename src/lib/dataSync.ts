import { SiteRow, NotificationRow } from '@/types/database';
import { MaterialItem } from '@/types/dashboard';
import type { ExpenseWithSite } from '@/types/dashboard';
import { invalidateRequestCache, clearAllRequestCaches } from '@/lib/requestCache';
import { offlineStorage } from '@/services/offlineStorage';

export type SyncEntity =
  | 'sites'
  | 'materials'
  | 'expenses'
  | 'site_labor'
  | 'site_budget'
  | 'site_cash'
  | 'dashboard'
  | 'notifications';

export type SyncAction = 'create' | 'update' | 'delete' | 'invalidate';

export interface EntityPayloadMap {
  sites: SiteRow;
  materials: MaterialItem;
  expenses: ExpenseWithSite;
  site_labor: any;
  site_budget: undefined;
  site_cash: any;
  dashboard: undefined;
  notifications: NotificationRow;
}

export type SyncEvent<E extends SyncEntity = SyncEntity> =
  | {
      entity: E;
      action: 'create';
      payload: EntityPayloadMap[E];
      suppressBanner?: boolean;
    }
  | {
      entity: E;
      action: 'update';
      payload: EntityPayloadMap[E];
    }
  | {
      entity: E;
      action: 'delete';
      payload: { id: string };
    }
  | {
      entity: E;
      action: 'invalidate';
      payload?: undefined;
    };

export type SyncListener<E extends SyncEntity = SyncEntity> = (event: SyncEvent<E>) => void;

const ENTITY_CACHE_PREFIXES: Record<SyncEntity, string[]> = {
  sites: ['sites_list', 'site_', 'site_accounts_', 'dashboard_', 'expenses_', 'materials_', 'report_'],
  materials: ['materials_', 'material_movements_', 'site_accounts_', 'dashboard_', 'report_'],
  expenses: ['expenses_', 'site_accounts_', 'weekly_settlements_ttl_', 'weekly_salary_view_', 'dashboard_', 'report_'],
  site_labor: ['labor_', 'site_labor_', 'site_accounts_', 'weekly_settlements_ttl_', 'salary_setting_', 'weekly_salary_view_', 'dashboard_', 'report_'],
  site_budget: ['site_budget_', 'site_accounts_'],
  site_cash: ['cash_tx_', 'cash_summary_', 'site_accounts_'],
  dashboard: ['dashboard_'],
  notifications: ['notifications_'],
};

class DataSyncEngine {
  private listeners: Map<SyncEntity, Set<SyncListener<any>>> = new Map();
  private staleEntities: Set<SyncEntity> = new Set();
  private localNotificationIds: Set<string> = new Set();

  public markLocalNotification(id: string): void {
    if (!id) return;
    if (this.localNotificationIds.size >= 200) {
      const first = this.localNotificationIds.values().next().value;
      if (first) this.localNotificationIds.delete(first);
    }
    this.localNotificationIds.add(id);
  }

  public isLocalNotification(id: string): boolean {
    return Boolean(id && this.localNotificationIds.has(id));
  }

  public clearLocalNotifications(): void {
    this.localNotificationIds.clear();
  }

  /**
   * Subscribe to live events for a given entity collection.
   * Returns an unsubscribe function.
   */
  public subscribe<E extends SyncEntity>(entity: E, listener: SyncListener<E>): () => void {
    if (!this.listeners.has(entity)) {
      this.listeners.set(entity, new Set());
    }
    const set = this.listeners.get(entity)!;
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  /**
   * Broadcast a mutation event to all active entity subscribers.
   * Also automatically invalidates dependent derived queries (e.g. dashboard).
   */
  public notify<E extends SyncEntity>(event: SyncEvent<E>): void {
    const prefixes = ENTITY_CACHE_PREFIXES[event.entity];
    if (prefixes) {
      prefixes.forEach((prefix) => invalidateRequestCache(prefix));
    }

    // Notify primary subscribers
    const set = this.listeners.get(event.entity);
    if (set) {
      set.forEach((listener) => {
        try {
          listener(event);
        } catch (err) {
          console.error(`[DataSync] Error in listener for ${event.entity}:`, err);
        }
      });
    }

    // Dependent derived data invalidation:
    // Any mutation to workers, sites, materials, expenses, or attendance invalidates dashboard
    if (event.entity !== 'dashboard' && event.action !== 'invalidate') {
      this.invalidate('dashboard');
    }

    // Soft-deleting a site must also invalidate active-site-scoped expenses
    if (event.entity === 'sites' && event.action === 'delete') {
      this.invalidate('expenses');
    }
  }

  /**
   * Mark an entity as stale and broadcast an invalidation event.
   */
  public invalidate(entity: SyncEntity): void {
    this.staleEntities.add(entity);
    const prefixes = ENTITY_CACHE_PREFIXES[entity];
    if (prefixes) {
      prefixes.forEach((prefix) => invalidateRequestCache(prefix));
    }
    const set = this.listeners.get(entity);
    if (set) {
      const event: SyncEvent<any> = { entity, action: 'invalidate' };
      set.forEach((listener) => {
        try {
          listener(event);
        } catch (err) {
          console.error(`[DataSync] Error in invalidation listener for ${entity}:`, err);
        }
      });
    }
  }

  /**
   * Check if an entity collection has been marked stale since last successful fetch.
   */
  public isStale(entity: SyncEntity): boolean {
    return this.staleEntities.has(entity);
  }

  /**
   * Mark an entity as fresh/up-to-date after completing a fetch.
   */
  public markClean(entity: SyncEntity): void {
    this.staleEntities.delete(entity);
  }

  /**
   * Clears all state and invalidates all entities. Used on logout.
   */
  public clearAll(): void {
    clearAllRequestCaches();
    offlineStorage.clearMemory();
    const allEntities: SyncEntity[] = [
      'sites', 'materials', 'expenses', 'site_labor', 'site_cash', 'dashboard', 'notifications'
    ];
    allEntities.forEach(e => {
      this.staleEntities.add(e);
      const set = this.listeners.get(e);
      if (set) {
        const event: SyncEvent<any> = { entity: e, action: 'invalidate' };
        set.forEach(listener => {
          try {
            listener(event);
          } catch (err) {
            console.error(`[DataSync] Error in invalidation listener for ${e}:`, err);
          }
        });
      }
    });
  }
}

export const dataSync = new DataSyncEngine();
