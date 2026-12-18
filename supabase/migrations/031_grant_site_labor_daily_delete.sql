-- Migration 031: Grant DELETE privilege on public.site_labor_daily to authenticated
-- Migration 016 revoked ALL and granted only SELECT, INSERT, UPDATE on site_labor_daily,
-- omitting DELETE even though site_labor_daily uses hard deletes (no deleted_at column)
-- and has RLS DELETE + settled-attendance trigger protection (Migration 030).

GRANT DELETE ON TABLE public.site_labor_daily TO authenticated;
