import type { AppIconName } from '@/constants/icons';

export type HelpContentType =
  | 'information'
  | 'calculation'
  | 'workflow'
  | 'impact'
  | 'status';

export type HelpId =
  | 'home.financial_overview'
  | 'site.overview_budget'
  | 'site.accounts_summary'
  | 'site.accounts_entries_vs_salary'
  | 'expense.add_entry'
  | 'site.labour_attendance'
  | 'salary.weekly_overview'
  | 'reports.filters_and_export'
  | 'sync.offline_and_queue';

export interface HelpCalculationRow {
  label: string;
  value: string;
  operator?: '+' | '−' | '×' | '=';
  tone?: 'default' | 'positive' | 'negative' | 'warning' | 'highlight';
  isResult?: boolean;
}

export interface HelpCalculationData {
  heading: string;
  formula: string;
  rows: HelpCalculationRow[];
  note?: string;
}

export interface HelpWorkflowStep {
  label: string;
  detail: string;
  icon?: AppIconName;
}

export interface HelpStatusItem {
  label: string;
  description: string;
  tone?: 'brand' | 'success' | 'warning' | 'error' | 'neutral';
}

export interface HelpContentEntry {
  id: HelpId;
  title: string;
  icon: AppIconName;
  primaryType: HelpContentType;
  types: readonly HelpContentType[];
  /** Concise summary shown inside the floating tooltip */
  tooltipSummary: string;
  /** Optional short formula or key takeaway shown in the floating tooltip */
  tooltipFormula?: string;
  /** Detailed explanation paragraphs for the full HelpSheetModal and App Guide */
  details: readonly string[];
  /** Static fallback calculation explanation when live values are unavailable */
  staticCalculation?: HelpCalculationData;
  /** Connected workflow steps */
  workflowTitle?: string;
  workflowSteps?: readonly HelpWorkflowStep[];
  /** What changes when saved, edited, or deleted */
  impactNotes?: readonly string[];
  /** Important application state meanings */
  statuses?: readonly HelpStatusItem[];
}

export type AppGuideCategory =
  | 'Overview'
  | 'Sites & Accounts'
  | 'Labour & Salary'
  | 'Reports & Sync';

export interface AppGuideTopic {
  id: string;
  title: string;
  category: AppGuideCategory;
  icon: AppIconName;
  summary: string;
  /** Optional linked HelpId to avoid duplicating explanations */
  helpId?: HelpId;
  steps?: readonly string[];
  details?: readonly string[];
  workflowTitle?: string;
  workflowSteps?: readonly HelpWorkflowStep[];
  impactNotes?: readonly string[];
  statuses?: readonly HelpStatusItem[];
  keywords: readonly string[];
}
