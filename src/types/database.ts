export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type ExpenseEntryKind =
  | 'expense'
  | 'material_purchase'
  | 'labour_advance'
  | 'labour_settlement'
  | 'supplier_payment'
  | 'payment_out'
  | 'payment_in';

export type ExpenseEntryMode = 'lump_sum' | 'quantity_rate';

export type SalaryWeekPreset = 'sunday_saturday' | 'monday_saturday' | 'date_based' | 'custom';

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string | null;
          email: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name?: string | null;
          email?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string | null;
          email?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      sites: {
        Row: {
          id: string;
          name: string;
          location: string;
          type: 'Residential' | 'Commercial' | 'Renovation' | 'Other';
          progress: number;
          status: 'On Track' | 'In Progress' | 'Finishing' | 'Delayed' | 'Completed' | 'On Hold';
          start_date: string | null;
          expected_completion: string | null;
          budget: number | null;
          image_url?: string | null;
          cover_image_path?: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
                  owner_id: string;
        };
        Insert: {
          id?: string;
          name: string;
          location: string;
          type: 'Residential' | 'Commercial' | 'Renovation' | 'Other';
          progress?: number;
          status?: 'On Track' | 'In Progress' | 'Finishing' | 'Delayed' | 'Completed' | 'On Hold';
          start_date?: string | null;
          expected_completion?: string | null;
          budget?: number | null;
          image_url?: string | null;
          cover_image_path?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
                  owner_id?: string;
        };
        Update: {
          id?: string;
          name?: string;
          location?: string;
          type?: 'Residential' | 'Commercial' | 'Renovation' | 'Other';
          progress?: number;
          status?: 'On Track' | 'In Progress' | 'Finishing' | 'Delayed' | 'Completed' | 'On Hold';
          start_date?: string | null;
          expected_completion?: string | null;
          budget?: number | null;
          image_url?: string | null;
          cover_image_path?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
                  owner_id?: string;
        };
        Relationships: [];
      };
      materials: {
        Row: {
          id: string;
          site_id: string;
          name: string;
          category: string;
          quantity: number;
          unit: string;
          status: 'Available' | 'Low Stock' | 'Pending' | 'Out of Stock';
          used: number;
          received: number;
          unit_price: number;
          total_cost: number;
          supplier?: string | null;
          remarks?: string | null;
          purchase_date?: string | null;
          last_updated: string;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
                  owner_id: string;
        };
        Insert: {
          id?: string;
          site_id: string;
          name: string;
          category: string;
          quantity?: number;
          unit: string;
          status?: 'Available' | 'Low Stock' | 'Pending' | 'Out of Stock';
          used?: number;
          received?: number;
          unit_price?: number;
          total_cost?: number;
          supplier?: string | null;
          remarks?: string | null;
          purchase_date?: string | null;
          last_updated?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
                  owner_id?: string;
        };
        Update: {
          id?: string;
          site_id?: string;
          name?: string;
          category?: string;
          quantity?: number;
          unit?: string;
          status?: 'Available' | 'Low Stock' | 'Pending' | 'Out of Stock';
          used?: number;
          received?: number;
          unit_price?: number;
          total_cost?: number;
          supplier?: string | null;
          remarks?: string | null;
          purchase_date?: string | null;
          last_updated?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
                  owner_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'materials_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'sites';
            referencedColumns: ['id'];
          }
        ];
      };
      expenses: {
        Row: {
          id: string;
          site_id: string;
          title: string;
          amount: number;
          category: string | null;
          expense_date: string;
          vendor: string | null;
          payment_method: string;
          payment_status: string;
          reference: string | null;
          notes: string | null;
          entry_kind: ExpenseEntryKind;
          entry_mode: ExpenseEntryMode;
          quantity: number | null;
          unit: string | null;
          rate: number | null;
          linked_material_id: string | null;
          linked_expense_id: string | null;
          linked_cash_transaction_id: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
          owner_id: string;
        };
        Insert: {
          id?: string;
          site_id: string;
          title: string;
          amount: number;
          category?: string | null;
          expense_date: string;
          vendor?: string | null;
          payment_method?: string;
          payment_status?: string;
          reference?: string | null;
          notes?: string | null;
          entry_kind?: ExpenseEntryKind;
          entry_mode?: ExpenseEntryMode;
          quantity?: number | null;
          unit?: string | null;
          rate?: number | null;
          linked_material_id?: string | null;
          linked_expense_id?: string | null;
          linked_cash_transaction_id?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          owner_id?: string;
        };
        Update: {
          id?: string;
          site_id?: string;
          title?: string;
          amount?: number;
          category?: string | null;
          expense_date?: string;
          vendor?: string | null;
          payment_method?: string;
          payment_status?: string;
          reference?: string | null;
          notes?: string | null;
          entry_kind?: ExpenseEntryKind;
          entry_mode?: ExpenseEntryMode;
          quantity?: number | null;
          unit?: string | null;
          rate?: number | null;
          linked_material_id?: string | null;
          linked_expense_id?: string | null;
          linked_cash_transaction_id?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          owner_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'expenses_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'sites';
            referencedColumns: ['id'];
          }
        ];
      };
      notifications: {
        Row: {
          id: string;
          user_id: string;
          site_id: string | null;
          title: string;
          message: string;
          type: 'material' | 'attendance' | 'expense' | 'system' | 'progress';
          read: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string | null;
          site_id?: string | null;
          title: string;
          message: string;
          type: 'material' | 'attendance' | 'expense' | 'system' | 'progress';
          read?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          site_id?: string | null;
          title?: string;
          message?: string;
          type?: 'material' | 'attendance' | 'expense' | 'system' | 'progress';
          read?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'notifications_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'sites';
            referencedColumns: ['id'];
          }
        ];
      };
      site_labor_daily: {
        Row: {
          id: string;
          owner_id: string;
          site_id: string;
          work_date: string;
          shift_counts?: Json;
          lump_sum_entries?: Json;
          mason_count: number;
          mason_rate: number;
          men_helper_count: number;
          men_helper_rate: number;
          women_helper_count: number;
          women_helper_rate: number;
          painter_count?: number;
          painter_rate?: number;
          carpenter_count?: number;
          carpenter_rate?: number;
          plumber_count?: number;
          plumber_rate?: number;
          electrician_count?: number;
          electrician_rate?: number;
          bar_bender_count?: number;
          bar_bender_rate?: number;
          welder_count?: number;
          welder_rate?: number;
          flooring_count?: number;
          flooring_rate?: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          owner_id?: string;
          site_id: string;
          work_date: string;
          shift_counts?: Json;
          lump_sum_entries?: Json;
          mason_count?: number;
          mason_rate?: number;
          men_helper_count?: number;
          men_helper_rate?: number;
          women_helper_count?: number;
          women_helper_rate?: number;
          painter_count?: number;
          painter_rate?: number;
          carpenter_count?: number;
          carpenter_rate?: number;
          plumber_count?: number;
          plumber_rate?: number;
          electrician_count?: number;
          electrician_rate?: number;
          bar_bender_count?: number;
          bar_bender_rate?: number;
          welder_count?: number;
          welder_rate?: number;
          flooring_count?: number;
          flooring_rate?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          owner_id?: string;
          site_id?: string;
          work_date?: string;
          shift_counts?: Json;
          lump_sum_entries?: Json;
          mason_count?: number;
          mason_rate?: number;
          men_helper_count?: number;
          men_helper_rate?: number;
          women_helper_count?: number;
          women_helper_rate?: number;
          painter_count?: number;
          painter_rate?: number;
          carpenter_count?: number;
          carpenter_rate?: number;
          plumber_count?: number;
          plumber_rate?: number;
          electrician_count?: number;
          electrician_rate?: number;
          bar_bender_count?: number;
          bar_bender_rate?: number;
          welder_count?: number;
          welder_rate?: number;
          flooring_count?: number;
          flooring_rate?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'site_labor_daily_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'sites';
            referencedColumns: ['id'];
          }
        ];
      };
      site_cash_transactions: {
        Row: {
          id: string;
          owner_id: string;
          site_id: string;
          transaction_type: 'INWARD' | 'OUTWARD';
          transaction_date: string;
          particulars: string;
          amount: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          owner_id?: string;
          site_id: string;
          transaction_type: 'INWARD' | 'OUTWARD';
          transaction_date: string;
          particulars: string;
          amount: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          owner_id?: string;
          site_id?: string;
          transaction_type?: 'INWARD' | 'OUTWARD';
          transaction_date?: string;
          particulars?: string;
          amount?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'site_cash_transactions_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'sites';
            referencedColumns: ['id'];
          }
        ];
      };
      material_movements: {
        Row: {
          id: string;
          owner_id: string;
          site_id: string;
          material_name: string;
          unit: string;
          movement_type: 'USAGE' | 'RETURN' | 'ADJUSTMENT';
          quantity: number;
          movement_date: string;
          remarks: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          owner_id?: string;
          site_id: string;
          material_name: string;
          unit: string;
          movement_type: 'USAGE' | 'RETURN' | 'ADJUSTMENT';
          quantity: number;
          movement_date?: string;
          remarks?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          owner_id?: string;
          site_id?: string;
          material_name?: string;
          unit?: string;
          movement_type?: 'USAGE' | 'RETURN' | 'ADJUSTMENT';
          quantity?: number;
          movement_date?: string;
          remarks?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'material_movements_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'sites';
            referencedColumns: ['id'];
          }
        ];
      };
      site_salary_settings: {
        Row: {
          site_id: string;
          owner_id: string;
          week_preset: SalaryWeekPreset;
          start_weekday: number;
          end_weekday: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          site_id: string;
          owner_id?: string;
          week_preset: SalaryWeekPreset;
          start_weekday: number;
          end_weekday: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          site_id?: string;
          owner_id?: string;
          week_preset?: SalaryWeekPreset;
          start_weekday?: number;
          end_weekday?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'site_salary_settings_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: true;
            referencedRelation: 'sites';
            referencedColumns: ['id'];
          }
        ];
      };
      weekly_labour_settlements: {
        Row: {
          id: string;
          owner_id: string;
          site_id: string;
          week_start: string;
          week_end: string;
          week_preset: SalaryWeekPreset;
          start_weekday: number;
          end_weekday: number;
          work_group: string;
          gross_wages: number;
          advances_deducted: number;
          net_paid: number;
          excess_advance: number;
          settlement_date: string;
          payment_method: string;
          notes: string | null;
          expense_id: string | null;
          advance_deductions: Json;
          work_breakdown: Json;
          daily_snapshot: Json;
          idempotency_key: string;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          owner_id?: string;
          site_id: string;
          week_start: string;
          week_end: string;
          week_preset: SalaryWeekPreset;
          start_weekday: number;
          end_weekday: number;
          work_group?: string;
          gross_wages: number;
          advances_deducted?: number;
          net_paid?: number;
          excess_advance?: number;
          settlement_date: string;
          payment_method?: string;
          notes?: string | null;
          expense_id?: string | null;
          advance_deductions?: Json;
          work_breakdown?: Json;
          daily_snapshot?: Json;
          idempotency_key: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          owner_id?: string;
          site_id?: string;
          week_start?: string;
          week_end?: string;
          week_preset?: SalaryWeekPreset;
          start_weekday?: number;
          end_weekday?: number;
          work_group?: string;
          gross_wages?: number;
          advances_deducted?: number;
          net_paid?: number;
          excess_advance?: number;
          settlement_date?: string;
          payment_method?: string;
          notes?: string | null;
          expense_id?: string | null;
          advance_deductions?: Json;
          work_breakdown?: Json;
          daily_snapshot?: Json;
          idempotency_key?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'weekly_labour_settlements_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'sites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'weekly_labour_settlements_expense_id_fkey';
            columns: ['expense_id'];
            isOneToOne: false;
            referencedRelation: 'expenses';
            referencedColumns: ['id'];
          }
        ];
      };
      app_releases: {
        Row: {
          id: string;
          platform: 'android';
          channel: string;
          package_name: string;
          version_name: string;
          version_code: number;
          runtime_version: string;
          release_notes: Json;
          apk_storage_path: string;
          sha256: string;
          file_size_bytes: number;
          is_mandatory: boolean;
          is_active: boolean;
          released_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          platform: 'android';
          channel: string;
          package_name: string;
          version_name: string;
          version_code: number;
          runtime_version: string;
          release_notes?: Json;
          apk_storage_path: string;
          sha256: string;
          file_size_bytes: number;
          is_mandatory?: boolean;
          is_active?: boolean;
          released_at?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          platform?: 'android';
          channel?: string;
          package_name?: string;
          version_name?: string;
          version_code?: number;
          runtime_version?: string;
          release_notes?: Json;
          apk_storage_path?: string;
          sha256?: string;
          file_size_bytes?: number;
          is_mandatory?: boolean;
          is_active?: boolean;
          released_at?: string;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      record_weekly_labour_settlement: {
        Args: {
          p_settlement_id: string;
          p_expense_id: string | null;
          p_site_id: string;
          p_week_start: string;
          p_week_end: string;
          p_week_preset: SalaryWeekPreset;
          p_start_weekday: number;
          p_end_weekday: number;
          p_work_group: string;
          p_gross_wages: number;
          p_advances_deducted: number;
          p_net_paid: number;
          p_excess_advance: number;
          p_settlement_date: string;
          p_payment_method: string;
          p_notes: string | null;
          p_advance_deductions: Json;
          p_work_breakdown: Json;
          p_daily_snapshot: Json;
          p_idempotency_key: string;
        };
        Returns: Database['public']['Tables']['weekly_labour_settlements']['Row'];
      };
    };
    Enums: Record<string, never>;
  };
};

export type Tables<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Row'];
export type Inserts<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Insert'];
export type Updates<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Update'];

export type ProfileRow = Tables<'profiles'>;
export type SiteRow = Tables<'sites'>;
export type MaterialRow = Tables<'materials'>;
export type ExpenseRow = Tables<'expenses'>;
export type NotificationRow = Tables<'notifications'>;
export type SiteLaborDailyRow = Tables<'site_labor_daily'>;
export type SiteCashTransactionRow = Tables<'site_cash_transactions'>;
export type MaterialMovementRow = Tables<'material_movements'>;
export type SiteSalarySettingRow = Tables<'site_salary_settings'>;
export type WeeklyLabourSettlementRow = Tables<'weekly_labour_settlements'>;
export type AppReleaseRow = Tables<'app_releases'>;
