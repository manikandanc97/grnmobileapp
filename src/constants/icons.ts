import type { LucideIcon } from 'lucide-react-native';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowDownToLine,
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  ArrowUpFromLine,
  BadgeIndianRupee,
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  BrickWall,
  Building2,
  Calculator,
  Calendar,
  CalendarCheck,
  CalendarClock,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  CloudOff,
  Download,
  Droplets,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  Flame,
  FolderOpen,
  Grid2x2,
  Hammer,
  HandCoins,
  HardHat,
  Hash,
  Home,
  Image,
  ImagePlus,
  IndianRupee,
  Info,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Minus,
  MoreVertical,
  Package,
  Paintbrush,
  Pencil,
  Plus,
  ReceiptIndianRupee,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  SearchX,
  Settings,
  Share2,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Store,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Truck,
  User,
  Users,
  Wallet,
  WifiOff,
  Wrench,
  X,
  Zap,
} from 'lucide-react-native';

/**
 * Centralized semantic icon mapping for GRN Construction.
 *
 * All UI icons must come from `lucide-react-native` via these semantic keys
 * or helpers so the same action, feature, or financial concept always uses
 * the exact same icon across the entire application.
 */
export const AppIcons = {
  // Primary Navigation & Chrome
  home: Home,
  sites: Building2,
  reports: BarChart3,
  profile: User,
  back: ArrowLeft,
  close: X,
  menu: MoreVertical,
  notifications: Bell,
  settings: Settings,
  guide: BookOpen,
  signOut: LogOut,
  lock: Lock,
  security: ShieldCheck,

  // Site Tabs & Segmented Controls
  tabOverview: LayoutDashboard,
  tabAccounts: Wallet,
  tabLabour: HardHat,
  segmentAllEntries: BookOpen,
  segmentWeeklySalary: CalendarCheck,

  // Standard Actions
  add: Plus,
  create: Plus,
  save: Check,
  confirm: Check,
  check: Check,
  edit: Pencil,
  delete: Trash2,
  viewDetails: Eye,
  viewAll: ChevronRight,
  navigateForward: ArrowRight,
  search: Search,
  searchEmpty: SearchX,
  filter: SlidersHorizontal,
  exportPdf: FileDown,
  exportCsv: FileSpreadsheet,
  exportExcel: FileSpreadsheet,
  download: Download,
  share: Share2,
  refresh: RefreshCw,
  sync: RefreshCw,
  reset: RotateCcw,
  reverse: RotateCcw,
  reopen: RotateCcw,
  expand: ChevronDown,
  collapse: ChevronUp,
  prev: ChevronLeft,
  next: ChevronRight,
  increment: Plus,
  decrement: Minus,

  // Dates, Locations & Form Inputs
  calendar: Calendar,
  dateTime: CalendarClock,
  location: MapPin,
  site: Building2,
  party: User,
  supplier: Store,
  category: Tag,
  folder: FolderOpen,
  quantity: Hash,
  unit: Scale,
  notes: FileText,
  camera: Camera,
  gallery: Image,
  imagePlus: ImagePlus,

  // Financial (INR-aligned)
  currency: IndianRupee,
  calculator: Calculator,
  budget: Wallet,
  received: TrendingUp,
  receipt: ReceiptIndianRupee,
  expense: ReceiptText,
  expenseOutflow: TrendingDown,
  balance: Wallet,
  cashIn: TrendingUp,
  cashOut: TrendingDown,
  salary: BadgeIndianRupee,
  advance: HandCoins,

  // Domain & Inventory
  materials: Package,
  inventory: Boxes,
  materialOrder: ShoppingCart,
  stockIn: ArrowDownToLine,
  stockOut: ArrowUpFromLine,
  stockTransfer: ArrowDownUp,
  labour: Users,
  hardHat: HardHat,
  machinery: Truck,
  activity: Activity,

  // Work Groups
  masonry: BrickWall,
  painting: Paintbrush,
  centering: Layers,
  plumbing: Droplets,
  electrical: Zap,
  carpentry: Hammer,
  welding: Flame,
  tiling: Grid2x2,
  customWorkFallback: Wrench,

  // Feedback & Connectivity
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
  info: Info,
  pending: Clock,
  offline: WifiOff,
  cloudOffline: CloudOff,
} as const satisfies Record<string, LucideIcon>;

export type AppIconName = keyof typeof AppIcons;

export type FeatureIconKey =
  | 'masonry'
  | 'painting'
  | 'centering'
  | 'plumbing'
  | 'electrical'
  | 'carpentry'
  | 'materials'
  | 'suppliers'
  | 'labour_advance'
  | 'weekly_salary'
  | 'owner_receipt'
  | 'general_expense'
  | 'custom';

/**
 * Resolves a consistent, visually distinct Lucide icon for any work group,
 * trade, custom category, or financial feature key/label.
 */
export function getWorkGroupIcon(keyOrLabel?: string | null): LucideIcon {
  const raw = (keyOrLabel ?? '').trim().toLowerCase();
  const normalized = raw.replace(/^custom:/, '').trim();

  if (!normalized) return AppIcons.customWorkFallback;

  if (normalized.includes('mason') || normalized.includes('brick')) {
    return AppIcons.masonry;
  }
  if (normalized.includes('paint')) {
    return AppIcons.painting;
  }
  if (normalized.includes('center') || normalized.includes('shutter') || normalized.includes('formwork')) {
    return AppIcons.centering;
  }
  if (normalized.includes('plumb') || normalized.includes('pipe') || normalized.includes('water')) {
    return AppIcons.plumbing;
  }
  if (normalized.includes('electr') || normalized.includes('wire')) {
    return AppIcons.electrical;
  }
  if (normalized.includes('carpent') || normalized.includes('wood')) {
    return AppIcons.carpentry;
  }
  if (normalized.includes('weld') || normalized.includes('bar_bend') || normalized.includes('bar bender') || normalized.includes('steel')) {
    return AppIcons.welding;
  }
  if (normalized.includes('tile') || normalized.includes('floor')) {
    return AppIcons.tiling;
  }
  if (normalized.includes('material')) {
    return AppIcons.materials;
  }
  if (normalized.includes('supplier') || normalized.includes('shop') || normalized.includes('vendor')) {
    return AppIcons.supplier;
  }
  if (normalized.includes('advance')) {
    return AppIcons.advance;
  }
  if (normalized.includes('salary') || normalized.includes('settlement') || normalized.includes('wage')) {
    return AppIcons.salary;
  }
  if (normalized.includes('receipt') || normalized.includes('payment_in')) {
    return AppIcons.receipt;
  }
  if (normalized.includes('machin') || normalized.includes('transport') || normalized.includes('vehicle')) {
    return AppIcons.machinery;
  }
  if (normalized.includes('general') || normalized.includes('expense')) {
    return AppIcons.expense;
  }

  return AppIcons.customWorkFallback;
}
