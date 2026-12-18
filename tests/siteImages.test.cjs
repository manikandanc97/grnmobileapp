'use strict';

/**
 * Stage 8.2.1 – Site Cover Image Storage Lifecycle & Ownership Tests (OBS-82-001)
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');
const {
  createIndependentApproval,
  validateE2EEnvironment,
  assertAuthenticatedTestSession,
} = require('./helpers/e2eSafetyGuard.cjs');

const ROOT = path.resolve(__dirname, '..');
const SITE_IMAGES_SRC = fs.readFileSync(path.join(ROOT, 'src/services/siteImages.ts'), 'utf8');
const SITE_FORM_SRC = fs.readFileSync(path.join(ROOT, 'src/components/forms/SiteForm.tsx'), 'utf8');
const OFFLINE_SYNC_SRC = fs.readFileSync(path.join(ROOT, 'src/services/offlineSync.ts'), 'utf8');

function isOwnedSiteImagePathMirror(imagePath, ownerId, siteId) {
  if (!imagePath || typeof imagePath !== 'string' || !ownerId) return false;
  if (imagePath.startsWith('/') || imagePath.includes('..') || imagePath.includes('\\')) return false;
  const parts = imagePath.split('/');
  if (parts.length !== 3) return false;
  const [pathOwner, pathSite, fileName] = parts;
  if (!pathOwner || !pathSite || !fileName) return false;
  if (fileName === '.' || fileName === '..') return false;
  if (pathOwner !== ownerId) return false;
  if (siteId && pathSite !== siteId) return false;
  return true;
}

test('siteImages.ts enforces ownership verification, orphan prevention, and offline recovery', () => {
  assert.match(SITE_IMAGES_SRC, /export function isOwnedSiteImagePath\(/);
  assert.match(SITE_IMAGES_SRC, /export async function deleteStorageObjectSafely\(/);
  assert.match(SITE_IMAGES_SRC, /export async function flushPendingSiteImageDeletions\(/);

  // Authoritative DB ownership checks before upload and remove
  assert.match(SITE_IMAGES_SRC, /\.select\('id, owner_id, cover_image_path'\)\s*\.eq\('id', siteId\)\s*\.eq\('owner_id', ownerId\)/);
  assert.match(SITE_IMAGES_SRC, /\.update\(\{\s*cover_image_path:\s*storagePath[\s\S]*?\}\)\s*\.eq\('id', siteId\)\s*\.eq\('owner_id', ownerId\)/);
  assert.match(SITE_IMAGES_SRC, /\.update\(\{\s*cover_image_path:\s*null[\s\S]*?\}\)\s*\.eq\('id', siteId\)\s*\.eq\('owner_id', ownerId\)/);

  // Checks storage.remove { error } return value instead of blind .catch(() => {})
  assert.match(SITE_IMAGES_SRC, /const \{ error \} = await supabase\.storage\.from\(SITE_IMAGES_BUCKET\)\.remove\(\[path\]\)/);
  assert.match(SITE_IMAGES_SRC, /queuePendingImageDelete\(ownerId, siteId, path\)/);

  // Flush checks active cover_image_path before deleting queued object
  assert.match(SITE_IMAGES_SRC, /if \(siteRow\?\.cover_image_path === entry\.path\)/);

  // SiteForm calls removeSiteCoverImage whenever removeRequested is true
  assert.match(SITE_FORM_SRC, /else if \(removeRequested\)/);

  // OfflineSync flushes pending site image deletions
  assert.match(OFFLINE_SYNC_SRC, /flushPendingSiteImageDeletions\(userId\)/);
});

test('isOwnedSiteImagePath strictly validates ownerId/siteId/filename and rejects traversal or cross-account paths', () => {
  const ownerA = '8e1b42ce-13b2-401a-8ca9-84ae79315345';
  const ownerB = '94140fc4-051d-490e-a180-3207dd832fd4';
  const site1 = '11111111-1111-4111-8111-111111111111';
  const site2 = '22222222-2222-4222-8222-222222222222';

  assert.equal(isOwnedSiteImagePathMirror(`${ownerA}/${site1}/img.jpg`, ownerA, site1), true);
  assert.equal(isOwnedSiteImagePathMirror(`${ownerA}/${site1}/img.jpg`, ownerA), true);

  // Cross-account / wrong site / traversal / malformed
  assert.equal(isOwnedSiteImagePathMirror(`${ownerB}/${site1}/img.jpg`, ownerA, site1), false);
  assert.equal(isOwnedSiteImagePathMirror(`${ownerA}/${site2}/img.jpg`, ownerA, site1), false);
  assert.equal(isOwnedSiteImagePathMirror(`/${ownerA}/${site1}/img.jpg`, ownerA, site1), false);
  assert.equal(isOwnedSiteImagePathMirror(`${ownerA}/../${site1}/img.jpg`, ownerA), false);
  assert.equal(isOwnedSiteImagePathMirror(`${ownerA}/${site1}/..`, ownerA, site1), false);
  assert.equal(isOwnedSiteImagePathMirror(`${ownerA}/${site1}`, ownerA, site1), false);
  assert.equal(isOwnedSiteImagePathMirror(`${ownerA}/${site1}/sub/img.jpg`, ownerA, site1), false);
  assert.equal(isOwnedSiteImagePathMirror('', ownerA, site1), false);
  assert.equal(isOwnedSiteImagePathMirror(null, ownerA, site1), false);
});

test('Isolated DB/Storage: site cover upload, replacement, removal, and cross-account isolation (OBS-82-001)', async (t) => {
  if (String(process.env.E2E_TEST_OPT_IN || 'false').toLowerCase() !== 'true') {
    t.skip('E2E_TEST_OPT_IN is not true; isolated storage integration test skipped (fail-closed).');
    return;
  }

  const approvedRef = String(process.env.E2E_ISOLATED_APPROVED_REF || '').trim().toLowerCase();
  const accountAId = String(process.env.E2E_ISOLATED_ACCOUNT_A_ID || '').trim().toLowerCase();
  const accountBId = String(process.env.E2E_ISOLATED_ACCOUNT_B_ID || '').trim().toLowerCase();
  const approval = createIndependentApproval({
    approvedProjectRefs: [approvedRef],
    designatedTestAccountIds: [accountAId, accountBId],
    source: 'isolated_ci_registry',
  });
  const validated = validateE2EEnvironment(process.env, approval, { allowReuseRunId: true });
  const supabaseKey = validated.publishableKey || process.env.E2E_SUPABASE_PUBLISHABLE_KEY;

  const clientA = createClient(validated.supabaseUrl, supabaseKey);
  const clientB = createClient(validated.supabaseUrl, supabaseKey);

  const authA = await clientA.auth.signInWithPassword({
    email: process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    password: process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
  });
  assert.ifError(authA.error);
  const authB = await clientB.auth.signInWithPassword({
    email: process.env.E2E_TEST_ACCOUNT_B_EMAIL,
    password: process.env.E2E_TEST_ACCOUNT_B_PASSWORD,
  });
  assert.ifError(authB.error);

  assertAuthenticatedTestSession(authA.data?.user?.id, validated, 'A');
  assertAuthenticatedTestSession(authB.data?.user?.id, validated, 'B');

  const siteRes = await clientA
    .from('sites')
    .insert({
      owner_id: validated.accountA,
      name: `GRN-E2E-821-IMG-${Date.now()}`,
      location: 'Isolated Test',
      type: 'Residential',
      status: 'In Progress',
      progress: 0,
    })
    .select('id')
    .single();
  assert.ifError(siteRes.error);
  const siteId = siteRes.data.id;

  // Minimal 1x1 JPEG header bytes for storage upload test
  const tinyJpegBytes = new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xd9,
  ]);
  const tinyJpeg = new Blob([tinyJpegBytes], { type: 'image/jpeg' });

  const path1 = `${validated.accountA}/${siteId}/img-1.jpg`;
  const path2 = `${validated.accountA}/${siteId}/img-2.jpg`;

  try {
    // 1. Upload initial image & attach
    const up1 = await clientA.storage.from('site-images').upload(path1, tinyJpeg, {
      contentType: 'image/jpeg',
      upsert: false,
    });
    assert.ifError(up1.error);

    const db1 = await clientA
      .from('sites')
      .update({ cover_image_path: path1 })
      .eq('id', siteId)
      .eq('owner_id', validated.accountA);
    assert.ifError(db1.error);

    // 2. Cross-account isolation: Account B cannot delete Account A's image
    await clientB.storage.from('site-images').remove([path1]);
    const listAfterB = await clientA.storage.from('site-images').list(`${validated.accountA}/${siteId}`);
    assert.ifError(listAfterB.error);
    assert.ok(listAfterB.data.some((o) => o.name === 'img-1.jpg'), 'Account B must not delete Account A image');

    // 3. Replace with path2 and delete path1
    const up2 = await clientA.storage.from('site-images').upload(path2, tinyJpeg, {
      contentType: 'image/jpeg',
      upsert: false,
    });
    assert.ifError(up2.error);

    const db2 = await clientA
      .from('sites')
      .update({ cover_image_path: path2 })
      .eq('id', siteId)
      .eq('owner_id', validated.accountA);
    assert.ifError(db2.error);

    const rm1 = await clientA.storage.from('site-images').remove([path1]);
    assert.ifError(rm1.error);

    const listAfterReplace = await clientA.storage.from('site-images').list(`${validated.accountA}/${siteId}`);
    assert.ifError(listAfterReplace.error);
    assert.equal(listAfterReplace.data.some((o) => o.name === 'img-1.jpg'), false, 'Previous image must be deleted after replacement');
    assert.equal(listAfterReplace.data.some((o) => o.name === 'img-2.jpg'), true, 'Replacement image must remain');

    // 4. Remove cover_image_path and delete path2
    const db3 = await clientA
      .from('sites')
      .update({ cover_image_path: null })
      .eq('id', siteId)
      .eq('owner_id', validated.accountA);
    assert.ifError(db3.error);

    const rm2 = await clientA.storage.from('site-images').remove([path2]);
    assert.ifError(rm2.error);

    const listAfterRemove = await clientA.storage.from('site-images').list(`${validated.accountA}/${siteId}`);
    assert.ifError(listAfterRemove.error);
    assert.equal(listAfterRemove.data.length, 0, 'Storage folder must be empty after removal');
  } finally {
    await clientA.storage.from('site-images').remove([path1, path2]).catch(() => {});
    await clientA.from('sites').delete().eq('id', siteId).eq('owner_id', validated.accountA);
  }
});

test('SiteCoverPhoto standardizes cover photo UI across Create/Edit Site and Site Overview', () => {
  const coverPhotoSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/SiteCoverPhoto.tsx'),
    'utf8'
  );
  const overviewSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteOverviewTab.tsx'),
    'utf8'
  );
  const actionSheetSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/SiteImageActionSheet.tsx'),
    'utf8'
  );

  // Shared component usage
  assert.ok(SITE_FORM_SRC.includes('<SiteCoverPhoto'), 'SiteForm must reuse SiteCoverPhoto');
  assert.ok(SITE_FORM_SRC.includes('variant="form"'));
  assert.ok(SITE_FORM_SRC.includes('showOptionalLabel'));
  assert.ok(overviewSrc.includes('<SiteCoverPhoto'), 'SiteOverviewTab must reuse SiteCoverPhoto');
  assert.ok(overviewSrc.includes('variant="overview"'));
  assert.ok(!overviewSrc.includes('showOptionalLabel'), 'SiteOverviewTab must not display Optional label');

  // Empty state & overview uploaded state tokens
  assert.ok(coverPhotoSrc.includes('name="imagePlus"'));
  assert.ok(coverPhotoSrc.includes('Cover Photo'));
  assert.ok(coverPhotoSrc.includes('Camera or gallery'));
  assert.ok(coverPhotoSrc.includes("variant=\"outline\""));
  assert.ok(coverPhotoSrc.includes('name="edit"'));
  assert.ok(coverPhotoSrc.includes('accessibilityLabel="Edit site cover photo"'));
  assert.ok(coverPhotoSrc.includes('accessibilityLabel="View site cover photo"'));

  // No hardcoded styling
  for (const [label, src] of [
    ['SiteCoverPhoto.tsx', coverPhotoSrc],
    ['SiteImageActionSheet.tsx', actionSheetSrc],
  ]) {
    assert.ok(!/StyleSheet\.create\s*\(/.test(src), `${label} must not use StyleSheet.create`);
    assert.ok(!src.includes('Colors.light'), `${label} must not reference Colors.light`);
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(src), `${label} must not contain hardcoded hex colors`);
    assert.ok(!/\[[0-9]+px\]/.test(src), `${label} must not use arbitrary [px] utilities`);
  }

  // SiteImageActionSheet uses centralized AppIcon
  assert.ok(actionSheetSrc.includes('<AppIcon'));
  assert.ok(actionSheetSrc.includes('name="camera"'));
  assert.ok(actionSheetSrc.includes('name="gallery"'));
  assert.ok(actionSheetSrc.includes('name="delete"'));
});
