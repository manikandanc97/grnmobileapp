# Stage 8.4 (Step 2): Full Backup & Restore Verification Procedure

**Target Production Project:** `cagynfodmhcpjxyruuuh`  
**Verification Target:** Isolated / temporary PostgreSQL instance (never overwrite production)

---

## 1. Pre-Migration Backup Checklist

### A. Supabase Managed Physical Backup / PITR Checkpoint
1. Open the Supabase Dashboard for project `cagynfodmhcpjxyruuuh` -> **Database -> Backups**.
2. Confirm Point-in-Time Recovery (PITR) is healthy or trigger an on-demand backup before starting Step 3.
3. Record the exact UTC timestamp (`BACKUP_UTC_TIMESTAMP`) before any DDL runs.

### B. Full Logical Dump (Schema + Application Data + Auth Data + Storage Metadata)
Set `PROD_DB_URL` in your terminal session only (never commit or log credentials):

```powershell
# PowerShell (keep credentials out of files and logs)
$BackupDir = "backups\stage84_$(Get-Date -Format 'yyyyMMdd_HHmmss')"
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

# 1. Full schema + data for public, auth, and storage schemas (custom format for pg_restore)
pg_dump "$env:PROD_DB_URL" `
  --format=custom `
  --no-owner `
  --no-privileges `
  --schema=public `
  --schema=auth `
  --schema=storage `
  --file="$BackupDir\prod_public_auth_storage.dump"

# 2. Plain-SQL schema-only snapshot (for quick diffing / inspection)
pg_dump "$env:PROD_DB_URL" `
  --schema-only `
  --no-owner `
  --schema=public `
  --schema=storage `
  --file="$BackupDir\prod_schema_only.sql"

# 3. Roles & grants snapshot (if supported by role permissions)
pg_dumpall --globals-only --dbname="$env:PROD_DB_URL" --file="$BackupDir\prod_globals.sql"
```

> **Note:** If `pg_dump` is not installed locally, use `npx supabase db dump --db-url "$env:PROD_DB_URL" --schema public,auth,storage -f "$BackupDir\prod_dump.sql"` (plus `--data-only` if needed).

### C. Actual Storage Objects Backup (`site-images` Private Bucket)
`pg_dump` backs up `storage.buckets` and `storage.objects` metadata rows, **not** the binary image files in object storage. Back up the binary objects using the Supabase Storage API (`service_role` key kept in memory only):

```powershell
# PowerShell: List and download all objects in private bucket 'site-images'
# Requires $env:PROD_SUPABASE_URL and $env:PROD_SERVICE_ROLE_KEY in session memory only.
$Headers = @{
  "apikey"        = $env:PROD_SERVICE_ROLE_KEY
  "Authorization" = "Bearer $env:PROD_SERVICE_ROLE_KEY"
}
$StorageOut = "$BackupDir\storage_site_images"
New-Item -ItemType Directory -Force -Path $StorageOut | Out-Null

# Query storage.objects paths via REST or SQL, then download each object:
# GET $env:PROD_SUPABASE_URL/storage/v1/object/site-images/<object_path>
```

Verify the downloaded file count matches `SELECT count(*) FROM storage.objects WHERE bucket_id = 'site-images';`.

---

## 2. Restore Verification (Mandatory Before Production DDL)

Restore the dump into an isolated/temporary PostgreSQL database (`$env:RESTORE_VERIFY_DB_URL`, **never** production):

```powershell
pg_restore --dbname="$env:RESTORE_VERIFY_DB_URL" --no-owner --no-privileges "$BackupDir\prod_public_auth_storage.dump"
```

Run the following verification query on the restored database and confirm exact parity with production preflight:

```sql
SELECT
  (SELECT count(*) FROM auth.users) AS auth_users_count,
  (SELECT count(*) FROM storage.objects WHERE bucket_id = 'site-images') AS storage_objects_count,
  (SELECT COALESCE(SUM(budget), 0) FROM public.sites) AS site_budgets,              -- expect 18770000
  (SELECT COALESCE(SUM(total_cost), 0) FROM public.materials) AS material_costs,   -- expect 245920
  (SELECT count(*) FROM public.materials WHERE total_cost = 0) AS zero_cost_mats,  -- expect 1
  (SELECT COALESCE(SUM(amount), 0) FROM public.expenses) AS expenses_total,        -- expect 17250
  (SELECT COALESCE(SUM(amount), 0) FROM public.site_cash_transactions) AS cash_total; -- expect 15000
```

Only proceed to **Step 3 (Concurrent Indexes)** once backup integrity and restore verification pass.
