/**
 * EAS Build post-install hook.
 * Excludes expo-dev-client, expo-dev-launcher, and expo-dev-menu from native autolinking
 * on non-development EAS builds (preview APK and production AAB) while preserving them
 * for development builds and local development.
 */
const fs = require('fs');
const path = require('path');

const profile = process.env.EAS_BUILD_PROFILE;

if (!profile || profile === 'development') {
  console.log(`[eas-exclude-dev-client] Skipping exclusion (EAS_BUILD_PROFILE=${profile || 'unset'}).`);
  process.exit(0);
}

const pkgPath = path.resolve(__dirname, '..', 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

const excludeList = ['expo-dev-client', 'expo-dev-launcher', 'expo-dev-menu'];
pkg.expo = pkg.expo || {};
pkg.expo.autolinking = pkg.expo.autolinking || {};
const currentExclude = Array.isArray(pkg.expo.autolinking.exclude) ? pkg.expo.autolinking.exclude : [];
pkg.expo.autolinking.exclude = Array.from(new Set([...currentExclude, ...excludeList]));

fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
console.log(
  `[eas-exclude-dev-client] Excluded ${excludeList.join(', ')} for EAS_BUILD_PROFILE=${profile}.`
);
