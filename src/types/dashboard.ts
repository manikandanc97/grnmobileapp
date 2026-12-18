import { ExpenseCategory, PaymentStatus } from '@/lib/constants/expenses';

import type { Database } from './database';
import type { CanonicalSiteStatus } from '@/lib/siteStatus';

export type SiteType = 'Residential' | 'Commercial' | 'Renovation';

export type SiteStatus = CanonicalSiteStatus;

export type SiteItem = {
  id: string;
  name: string;
  location: string;
  type: SiteType;
  progress: number; // 0 - 100
  status: SiteStatus;
  workers?: number;
  startDate?: string;
  expectedCompletion?: string;
  budget?: string;
  imageUrl?: string;
  coverImagePath?: string;
  expenses?: string;
  pendingTasks?: number;
};

export type ActivityItem = {
  id: string;
  title: string;
  siteName: string;
  timestamp: string;
  type: 'material' | 'labor' | 'delivery' | 'progress';
};


export type MaterialCategory = string;
export type MaterialUnit = string;
export type MaterialStatus = 'Available' | 'Low Stock' | 'Pending' | 'Out of Stock';

export type MaterialItem = {
  id: string;
  name: string;
  category: MaterialCategory;
  siteId: string;
  siteName: string;
  quantity: number;
  unit: MaterialUnit;
  status: MaterialStatus;
  lastUpdated: string;
  used: number;
  received: number;
  unitPrice: number;
  totalCost: number;
  supplier?: string;
  remarks?: string;
  purchaseDate?: string;
  createdAt?: string;
};



export type { ExpenseCategory, PaymentStatus };

export type ExpenseItem = {
  id: string;
  title: string;
  amount: number;
  category: ExpenseCategory;
  siteId: string;
  siteName: string;
  expenseDate: string; // ISO or formatted date string
  vendor: string;
  paymentStatus: PaymentStatus;
  reference?: string;
  notes?: string;
};

export type ExpenseRow = Database['public']['Tables']['expenses']['Row'];
export type ExpenseWithSite = ExpenseRow & {
  sites: { name: string } | null;
};


