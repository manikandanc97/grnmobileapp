import type { AppGuideTopic, HelpContentEntry, HelpId } from '@/types/help';

export const HELP_CONTENT_REGISTRY: Record<HelpId, HelpContentEntry> = {
  'home.financial_overview': {
    id: 'home.financial_overview',
    title: 'Financial Overview',
    icon: 'budget',
    primaryType: 'calculation',
    types: ['information', 'calculation'],
    tooltipSummary:
      'Combines lifetime project budgets and expenses across all your accessible sites. Remaining Budget equals Total Project Budget minus Total Expense whenever a combined budget is set.',
    tooltipFormula: 'Remaining Budget = Total Project Budget − Total Expense',
    details: [
      'Total Project Budget adds up the planned budget of every site you can access.',
      'Total Expense sums lifetime recorded site expenses across all sites.',
      'Budget Utilization shows the percentage of combined budget used so far.',
      'Sites without a budget contribute ₹0 to Total Project Budget and are noted as unbudgeted while Remaining Budget still reflects Total Project Budget − Total Expense.',
    ],
    staticCalculation: {
      heading: 'Combined Budget & Utilization',
      formula: 'Remaining Budget = Total Project Budget − Total Expense',
      rows: [
        { label: 'Total Project Budget', value: 'Sum of all site budgets' },
        { label: 'Total Expense', value: 'Lifetime site expenses', operator: '−' },
        { label: 'Remaining Budget', value: 'Budget − Expense', operator: '=', isResult: true },
      ],
      note: 'Utilization % = (Total Expense ÷ Total Project Budget) × 100.',
    },
  },

  'site.overview_budget': {
    id: 'site.overview_budget',
    title: 'Project Budget & Spending',
    icon: 'budget',
    primaryType: 'calculation',
    types: ['information', 'calculation'],
    tooltipSummary:
      'Compares this site’s planned budget against total project costs (Materials + Daily Labour Wages + Other Expenses) and shows where money is spent.',
    tooltipFormula: 'Remaining Budget = Total Budget − (Materials + Labour + Expenses)',
    details: [
      'Project Budget tracks overall planned cost for this site using Materials, Daily Labour attendance wages, and Other Expenses.',
      'Spending Distribution breaks down Total Spent into Materials, Labour, and Expenses percentages.',
      'Use the Accounts tab for actual cash received, cash paid out, and cash balance.',
    ],
    staticCalculation: {
      heading: 'Site Budget & Cost Breakdown',
      formula: 'Remaining Budget = Total Budget − Total Spent',
      rows: [
        { label: 'Total Budget', value: 'Planned site budget' },
        { label: 'Materials + Labour + Expenses', value: 'Total Spent', operator: '−' },
        { label: 'Remaining Budget', value: 'Budget − Total Spent', operator: '=', isResult: true },
      ],
      note: 'Budget Status turns Near Limit at 80% used and Exceeded at 100% or above.',
    },
    statuses: [
      { label: 'Normal (< 80%)', description: 'Spending is comfortably within the planned site budget.', tone: 'success' },
      { label: 'Near Limit (80% – 99.9%)', description: 'Spending is approaching the planned budget limit.', tone: 'warning' },
      { label: 'Exceeded (≥ 100%)', description: 'Total site cost has reached or exceeded the planned budget.', tone: 'error' },
    ],
  },

  'site.accounts_summary': {
    id: 'site.accounts_summary',
    title: 'Site Financial Summary',
    icon: 'balance',
    primaryType: 'calculation',
    types: ['information', 'calculation', 'impact'],
    tooltipSummary:
      'Shows planned Total Budget alongside actual cash flow: Received Amount minus Total Expense equals Cash Balance.',
    tooltipFormula: 'Cash Balance = Received Amount − Total Expense',
    details: [
      'Total Budget is the planned project budget for this site. Budget Used compares recorded cash expenses against Total Budget.',
      'Received Amount is the total money received for this site (Receive Money entries).',
      'Total Expense is the total cash paid out across expenses, materials, labour advances, and recorded salary payments.',
      'Cash Balance (Received − Expenses) is Received Amount minus Total Expense. If expenses exceed money received, it shows a Balance shortfall.',
      'Planned Remaining Budget (Total Budget − Total Expense) differs from Cash Balance (cash actually in hand).',
    ],
    staticCalculation: {
      heading: 'Cash Balance & Budget Used',
      formula: 'Cash Balance = Received Amount − Total Expense',
      rows: [
        { label: 'Received Amount', value: 'Total money received' },
        { label: 'Total Expense', value: 'Total cash paid out', operator: '−' },
        { label: 'Cash Balance', value: 'Received − Expenses', operator: '=', isResult: true },
      ],
      note: 'Budget Used % = (Total Expense ÷ Total Budget) × 100.',
    },
    impactNotes: [
      'Saving, editing, or deleting a Receive Money or Expense entry immediately updates Received Amount, Total Expense, Cash Balance, and Budget Used.',
      'Daily Labour Attendance calculates wages owed, while actual cash outflow happens when you record a Labour Advance or Pay Salary.',
    ],
  },

  'site.accounts_entries_vs_salary': {
    id: 'site.accounts_entries_vs_salary',
    title: 'All Entries & Weekly Salary',
    icon: 'segmentAllEntries',
    primaryType: 'workflow',
    types: ['information', 'workflow', 'impact'],
    tooltipSummary:
      'All Entries is the full site ledger (receipts, expenses, advances, and paid salaries). Weekly Salary calculates wages from attendance and deducts advances.',
    details: [
      'All Entries lists every financial transaction and daily labour log for the site.',
      'Weekly Salary groups daily attendance by week and work group, automatically deducts available Labour Advances, and lets you record a Pay Salary settlement.',
      'Daily attendance records calculate wages owed but do NOT count as cash paid out.',
      'When you tap Pay Salary, a Salary Payment record is created and appears in All Entries, updating Total Expense and Cash Balance.',
      'Duplicate counting is prevented: advances already recorded in All Entries are deducted from wages rather than added again when paying salary, and linked entries are deduplicated.',
    ],
    workflowTitle: 'How Attendance, Advances & Salary Connect',
    workflowSteps: [
      { label: 'Daily Attendance', detail: 'Records workers, shifts & daily wages owed (no cash outflow yet).', icon: 'tabLabour' },
      { label: 'Labour Advance', detail: 'Recorded in All Entries; immediately reduces Cash Balance.', icon: 'advance' },
      { label: 'Weekly Salary', detail: 'Total Wages − Advance Deducted − Already Paid = Salary to Pay.', icon: 'segmentWeeklySalary' },
      { label: 'Pay Salary', detail: 'Creates a Salary Payment in All Entries and updates Financial Summary.', icon: 'salary' },
    ],
    impactNotes: [
      'Deleting a Salary Payment from All Entries removes only the app payment record—it restores unpaid Salary to Pay and recalculates totals, without reversing any real-world cash or bank transfer.',
    ],
  },

  'expense.add_entry': {
    id: 'expense.add_entry',
    title: 'Expense & Labour Advance',
    icon: 'expense',
    primaryType: 'information',
    types: ['information', 'calculation', 'workflow'],
    tooltipSummary:
      'Choose Direct Amount for a single total, or Quantity × Rate to auto-calculate. Labour Advance records cash paid early and deducts from Weekly Salary.',
    tooltipFormula: 'Quantity × Rate = Calculated Total',
    details: [
      'Direct Amount: Enter one final rupee amount directly (ideal for bills, transport, or fixed charges).',
      'Quantity × Rate: Enter quantity, unit, and unit rate so the app automatically calculates Total = Quantity × Rate.',
      'Labour Advance: Records money paid in advance to a selected work group. It immediately counts as a cash outflow in All Entries and is automatically deducted in Weekly Salary.',
    ],
    staticCalculation: {
      heading: 'Automatic Amount Calculation',
      formula: 'Calculated Total = Quantity × Rate',
      rows: [
        { label: 'Quantity', value: 'Number of units' },
        { label: 'Rate', value: 'Price per unit', operator: '×' },
        { label: 'Calculated Total', value: 'Auto-computed amount', operator: '=', isResult: true },
      ],
    },
    workflowTitle: 'Labour Advance Flow',
    workflowSteps: [
      { label: 'Add Labour Advance', detail: 'Select work group and enter advance amount.', icon: 'advance' },
      { label: 'All Entries', detail: 'Appears as cash outflow and reduces Cash Balance.', icon: 'segmentAllEntries' },
      { label: 'Weekly Salary', detail: 'Automatically deducted from that work group’s weekly wages.', icon: 'salary' },
    ],
  },

  'site.labour_attendance': {
    id: 'site.labour_attendance',
    title: 'Labour Attendance & Wages',
    icon: 'tabLabour',
    primaryType: 'calculation',
    types: ['information', 'calculation', 'workflow'],
    tooltipSummary:
      'Daily wages equal Shifts × Daily Rate per category (or Fixed Amount). Attendance calculates wages owed for Weekly Salary—it does not record a salary payment.',
    tooltipFormula: 'Category Wage = Shifts × Daily Rate',
    details: [
      'Each category multiplies its recorded worker shifts by the applicable daily rate (or uses a Fixed Amount where configured).',
      'Daily Total shows total worker headcount and total calculated wages for the selected date.',
      'Saving attendance feeds directly into Weekly Salary calculations, but does NOT deduct cash from Accounts until you record a Labour Advance or Pay Salary.',
    ],
    staticCalculation: {
      heading: 'Daily Wage Calculation',
      formula: 'Daily Total = Sum of (Shifts × Daily Rate) + Fixed Amount',
      rows: [
        { label: 'Worker Counts & Shifts', value: 'Full / Half / Custom shifts' },
        { label: 'Applicable Rate', value: '₹ per day / shift', operator: '×' },
        { label: 'Daily Total', value: 'Wages earned for the day', operator: '=', isResult: true },
      ],
    },
    workflowTitle: 'From Attendance to Payment',
    workflowSteps: [
      { label: 'Record Attendance', detail: 'Sets workers, shifts & daily rates for the date.', icon: 'tabLabour' },
      { label: 'Weekly Wages', detail: 'Daily wages for the week are summed per work group.', icon: 'segmentWeeklySalary' },
      { label: 'Pay Salary', detail: 'Only paying salary in Accounts creates a cash outflow.', icon: 'salary' },
    ],
  },

  'salary.weekly_overview': {
    id: 'salary.weekly_overview',
    title: 'Weekly Salary Calculation',
    icon: 'salary',
    primaryType: 'calculation',
    types: ['calculation', 'workflow', 'status'],
    tooltipSummary:
      'Salary to Pay = Total Wages − Advance Deducted − Salary Paid. Excess advances become Advance for Next Week and carry forward to future weeks.',
    tooltipFormula: 'Salary to Pay = Total Wages − Advance Deducted − Salary Paid',
    details: [
      'Select a month and week above. Use the Settings icon to configure your salary week period (Sunday–Saturday, Monday–Saturday, Date-based, or Custom).',
      'Total Wages sums daily attendance wages for each work group in the selected week.',
      'Advance Deducted applies available unallocated Labour Advances up to Total Wages. Any leftover advance is shown as Advance for Next Week and carries forward automatically.',
      'Tapping Pay Salary records a Salary Payment for the due amount, creates an entry in All Entries, and updates Total Expense and Cash Balance.',
    ],
    staticCalculation: {
      heading: 'Weekly Salary Formula',
      formula: 'Salary to Pay = max(0, Total Wages − Advance Deducted − Salary Paid)',
      rows: [
        { label: 'Total Wages', value: 'Weekly attendance wages' },
        { label: 'Advance Deducted', value: 'Applied from advances', operator: '−' },
        { label: 'Salary Paid', value: 'Already settled', operator: '−' },
        { label: 'Salary to Pay', value: 'Net remaining payable', operator: '=', isResult: true },
      ],
      note: 'Advance for Next Week = max(0, Available Advances − Total Wages) and carries forward.',
    },
    statuses: [
      { label: 'Pay Salary', description: 'Net salary is due and ready to be recorded as a payment.', tone: 'brand' },
      { label: 'Salary Paid', description: 'Recorded salary payments cover the due amount for this week.', tone: 'success' },
      { label: 'No Salary Due', description: 'No wages recorded or wages are fully covered by advances.', tone: 'neutral' },
    ],
    impactNotes: [
      'Deleting a recorded Salary Payment from All Entries reverses only the app record—restoring Salary to Pay and updating Accounts—without reversing a real-world cash or bank transfer.',
    ],
  },

  'reports.filters_and_export': {
    id: 'reports.filters_and_export',
    title: 'Reports, Filters & Export',
    icon: 'reports',
    primaryType: 'information',
    types: ['information', 'calculation', 'workflow'],
    tooltipSummary:
      'Search text, Site selector, and Date Period filter all matching records together. The Total bar and PDF/Excel exports include only the currently filtered records.',
    tooltipFormula: 'Filtered Total = Sum of all matching entries',
    details: [
      'Search matches descriptions, categories, suppliers, and site names.',
      'Site and Period filters narrow down expenses, materials, and daily labour logs together.',
      'The Total bar displays the exact count and sum of currently matching records.',
      'Tapping Export generates a PDF or Excel preview containing only the records matching your active filters.',
    ],
    workflowTitle: 'Report & Export Flow',
    workflowSteps: [
      { label: 'Search & Filters', detail: 'Choose site, date period, and search keywords.', icon: 'filter' },
      { label: 'Matching Records', detail: 'List and Filtered Total update automatically.', icon: 'search' },
      { label: 'Preview & Download', detail: 'Export PDF or Excel of the exact filtered scope.', icon: 'exportPdf' },
    ],
  },

  'sync.offline_and_queue': {
    id: 'sync.offline_and_queue',
    title: 'Offline Usage & Data Sync',
    icon: 'sync',
    primaryType: 'status',
    types: ['status', 'workflow'],
    tooltipSummary:
      'Changes saved while offline are queued safely on your device and sync automatically when internet returns.',
    details: [
      'You can view cached site data and record new entries even without internet access.',
      'Pending changes stay in your local sync queue until your device reconnects and syncs with the server.',
      'If a queued change fails due to a temporary network issue, tap Sync Now / Retry. Permanent errors can be inspected or discarded.',
    ],
    workflowTitle: 'Offline Sync Flow',
    workflowSteps: [
      { label: 'Local Save', detail: 'Saved safely on device when offline.', icon: 'cloudOffline' },
      { label: 'Pending Queue', detail: 'Marked as Pending Synchronization until online.', icon: 'pending' },
      { label: 'Server Sync', detail: 'Automatically uploaded when connection is restored.', icon: 'sync' },
    ],
    statuses: [
      { label: 'All Synced', description: 'Every local change is safely saved on the server.', tone: 'success' },
      { label: 'Pending', description: 'Changes are waiting for internet or active sync.', tone: 'warning' },
      { label: 'Failed', description: 'One or more changes could not sync and need retry or review.', tone: 'error' },
    ],
  },
};

export const APP_GUIDE_TOPICS: readonly AppGuideTopic[] = [
  {
    id: 'guide-getting-started',
    title: 'Getting Started',
    category: 'Overview',
    icon: 'home',
    summary: 'Navigate GRN Construction across Home, Sites, Reports, and Profile.',
    details: [
      'GRN Construction helps you manage construction sites, daily labour attendance, advances, weekly salaries, expenses, and financial reports.',
      'Use the bottom tabs to switch between Home, Sites, Reports, and Profile.',
      'Tap any Info (?) icon beside a section heading for quick formulas, workflows, and live calculation breakdowns.',
    ],
    steps: [
      'Open Sites to create or select a construction site.',
      'Use the Overview, Accounts, and Labour tabs inside a site to manage daily work and money.',
      'Open Reports anytime to filter across all sites and export PDF or Excel summaries.',
    ],
    keywords: ['start', 'overview', 'navigation', 'tabs', 'home', 'basics'],
  },
  {
    id: 'guide-home-financial-overview',
    title: 'Home and Financial Overview',
    category: 'Overview',
    icon: 'budget',
    summary: 'Understand combined project budgets, lifetime expenses, remaining budget, and project status counts.',
    helpId: 'home.financial_overview',
    keywords: ['home', 'dashboard', 'total budget', 'utilization', 'remaining budget', 'project overview'],
  },
  {
    id: 'guide-site-management',
    title: 'Site Management',
    category: 'Sites & Accounts',
    icon: 'sites',
    summary: 'Create sites, set budgets, update site status, and manage site cover photos.',
    details: [
      'Each site stores its name, location, start date, expected completion date, planned budget, and operational status (Active, On Hold, Completed).',
      'Completed sites become read-only for daily operations until reopened.',
    ],
    steps: [
      'Go to the Sites tab and tap + Add Site to create a project.',
      'Tap any site card to open its Overview, Accounts, and Labour tabs.',
      'Use the top-right action menu on a site to edit details, mark completed, or delete.',
    ],
    keywords: ['site', 'project', 'create', 'status', 'completed', 'on hold', 'active', 'budget'],
  },
  {
    id: 'guide-site-overview',
    title: 'Site Overview',
    category: 'Sites & Accounts',
    icon: 'tabOverview',
    summary: 'Track site details, Project Budget utilization, and Spending Distribution.',
    helpId: 'site.overview_budget',
    keywords: ['site overview', 'spending distribution', 'materials', 'labour', 'expenses', 'budget status'],
  },
  {
    id: 'guide-accounts-transactions',
    title: 'Accounts and Transactions',
    category: 'Sites & Accounts',
    icon: 'balance',
    summary: 'Understand Financial Summary, All Entries, cash balance vs planned budget, and duplicate prevention.',
    helpId: 'site.accounts_summary',
    workflowTitle: 'All Entries & Weekly Salary Connection',
    workflowSteps: HELP_CONTENT_REGISTRY['site.accounts_entries_vs_salary'].workflowSteps,
    keywords: ['accounts', 'financial summary', 'cash balance', 'received amount', 'total expense', 'all entries', 'duplicate'],
  },
  {
    id: 'guide-receive-money-expenses',
    title: 'Receive Money and Expenses',
    category: 'Sites & Accounts',
    icon: 'receipt',
    summary: 'Record client/owner receipts and site expenses using Direct Amount or Quantity × Rate.',
    helpId: 'expense.add_entry',
    workflowTitle: 'Receive Money & Expense Flows',
    workflowSteps: [
      { label: 'Receive Money', detail: 'Adds to All Entries, increases Received Amount and Cash Balance.', icon: 'received' },
      { label: 'Add Expense', detail: 'Adds to All Entries, increases Total Expense, updates Budget Used & Cash Balance.', icon: 'expense' },
    ],
    keywords: ['receive money', 'receipt', 'add expense', 'direct amount', 'quantity', 'rate', 'payment in'],
  },
  {
    id: 'guide-labour-attendance',
    title: 'Labour Attendance',
    category: 'Labour & Salary',
    icon: 'tabLabour',
    summary: 'Record daily worker counts, shifts, rates, and fixed amount entries.',
    helpId: 'site.labour_attendance',
    keywords: ['labour', 'attendance', 'workers', 'shifts', 'rate', 'daily wages', 'fixed amount'],
  },
  {
    id: 'guide-labour-advances',
    title: 'Labour Advances',
    category: 'Labour & Salary',
    icon: 'advance',
    summary: 'Record advance payments to work groups and track automatic weekly salary deductions.',
    details: [
      'Record a Labour Advance from Add Expense by selecting the Labour Advance entry type and choosing the work group.',
      'The advance is immediately recorded as a cash outflow in All Entries so your Cash Balance stays accurate.',
      'During Weekly Salary calculation, available advances are deducted from that work group’s wages without double-counting.',
      'If an advance is larger than the week’s wages, the leftover amount stays as Advance for Next Week and carries forward.',
    ],
    workflowTitle: 'Labour Advance Lifecycle',
    workflowSteps: HELP_CONTENT_REGISTRY['expense.add_entry'].workflowSteps,
    keywords: ['advance', 'labour advance', 'deduction', 'carry forward', 'advance for next week'],
  },
  {
    id: 'guide-weekly-salary',
    title: 'Weekly Salary and Salary Settings',
    category: 'Labour & Salary',
    icon: 'salary',
    summary: 'Configure salary weeks, review Total Wages, Advance Deducted, Salary to Pay, and pay salaries.',
    helpId: 'salary.weekly_overview',
    keywords: ['weekly salary', 'pay salary', 'salary paid', 'no salary due', 'week settings', 'settlement'],
  },
  {
    id: 'guide-reports-filters',
    title: 'Reports, Search and Filters',
    category: 'Reports & Sync',
    icon: 'reports',
    summary: 'Search across transactions, filter by site and date period, and inspect matching totals.',
    helpId: 'reports.filters_and_export',
    keywords: ['reports', 'search', 'filter', 'site filter', 'date range', 'total'],
  },
  {
    id: 'guide-pdf-excel-export',
    title: 'PDF and Excel Export',
    category: 'Reports & Sync',
    icon: 'exportPdf',
    summary: 'Preview and download formatted PDF or Excel (.xlsx) reports of your filtered records.',
    details: [
      'Tap Export on Reports, Site Accounts, or Weekly Salary to choose PDF or Excel format.',
      'The app opens a report preview first so you can verify the exact entries and totals before downloading or sharing.',
      'Exported reports respect your active search and filter scope (or Full vs Filtered scope in Site Accounts).',
    ],
    workflowTitle: 'Export Workflow',
    workflowSteps: HELP_CONTENT_REGISTRY['reports.filters_and_export'].workflowSteps,
    keywords: ['pdf', 'excel', 'xlsx', 'export', 'download', 'share', 'preview'],
  },
  {
    id: 'guide-editing-deleting',
    title: 'Editing and Deleting Records',
    category: 'Sites & Accounts',
    icon: 'delete',
    summary: 'Understand what happens when you edit or delete expenses, attendance, or salary payments.',
    details: [
      'Editing an entry updates its amount, date, or category and immediately recalculates affected site totals.',
      'Deleting an expense, receipt, or attendance record removes it from the ledger and recalculates totals.',
      'Deleting a Salary Payment record removes only the app payment entry—it restores the unpaid Salary to Pay obligation and recalculates Total Expense and Cash Balance.',
    ],
    impactNotes: [
      'Important: Deleting a Salary Payment in the app does NOT reverse a real-world cash or bank transfer. It only removes the recorded payment entry from the app.',
    ],
    keywords: ['edit', 'delete', 'reverse', 'salary payment deletion', 'impact', 'recalculate'],
  },
  {
    id: 'guide-offline-sync',
    title: 'Offline Usage and Data Synchronization',
    category: 'Reports & Sync',
    icon: 'sync',
    summary: 'Work offline safely and understand pending, failed, and synced states.',
    helpId: 'sync.offline_and_queue',
    keywords: ['offline', 'sync', 'synchronization', 'pending', 'failed', 'queue', 'internet'],
  },
  {
    id: 'guide-profile-account',
    title: 'Profile and Account Management',
    category: 'Overview',
    icon: 'profile',
    summary: 'Update your display name, check your sign-in method, and manage your session.',
    details: [
      'Use Edit Profile in the Profile tab to update your display name shown on the Home header.',
      'Sign-in Method displays whether you signed in with Email OTP or Google.',
      'Use Data Synchronization to inspect or retry pending offline changes, and Sign Out when ending your session.',
    ],
    keywords: ['profile', 'account', 'name', 'sign in', 'sign out', 'about'],
  },
];

export function getHelpEntry(id: HelpId): HelpContentEntry {
  return HELP_CONTENT_REGISTRY[id];
}
