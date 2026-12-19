/**
 * Dynamic Expo configuration extending app.json.
 * Separates standalone client APK settings (preview) from development and Play Store AAB (production).
 */
module.exports = ({ config }) => {
  const profile = process.env.EAS_BUILD_PROFILE;
  const isDevelopment =
    profile === 'development' || process.env.APP_VARIANT === 'development';
  const isPreview = profile === 'preview';
  const isProduction = profile === 'production';
  const isProductionApk = profile === 'production-apk';

  const androidBuildProps = {
    useLegacyPackaging: isPreview || isProductionApk,
    enableBundleCompression: true,
    gifEnabled: false,
    webpEnabled: false,
    webpAnimated: false,
  };

  if (isPreview || isProductionApk) {
    androidBuildProps.buildArchs = ['arm64-v8a', 'armeabi-v7a'];
    androidBuildProps.enableMinifyInReleaseBuilds = true;
    androidBuildProps.enableShrinkResourcesInReleaseBuilds = true;
  } else if (isProduction) {
    androidBuildProps.enableMinifyInReleaseBuilds = true;
    androidBuildProps.enableShrinkResourcesInReleaseBuilds = true;
  }

  const existingPlugins = Array.isArray(config.plugins) ? config.plugins : [];
  const filteredPlugins = existingPlugins.filter((plugin) => {
    const name = Array.isArray(plugin) ? plugin[0] : plugin;
    return (
      name !== 'expo-build-properties' &&
      name !== 'expo-secure-store' &&
      name !== './plugins/withAndroidBackupDisabled'
    );
  });

  const existingBlocked = Array.isArray(config.android?.blockedPermissions)
    ? config.android.blockedPermissions
    : [];
  const unusedBiometricPermissions = [
    'android.permission.USE_BIOMETRIC',
    'android.permission.USE_FINGERPRINT',
  ];
  const blockedPermissions =
    isPreview || isProduction || isProductionApk
      ? Array.from(
          new Set([
            ...existingBlocked,
            ...unusedBiometricPermissions,
            'android.permission.SYSTEM_ALERT_WINDOW',
          ]),
        )
      : Array.from(new Set([...existingBlocked, ...unusedBiometricPermissions]));

  const androidPackage = isDevelopment
    ? 'com.grnconstruction.app.dev'
    : config.android?.package;

  const existingPermissions = Array.isArray(config.android?.permissions)
    ? config.android.permissions
    : [];
  const androidPermissions = isProductionApk
    ? Array.from(
        new Set([...existingPermissions, 'android.permission.REQUEST_INSTALL_PACKAGES']),
      )
    : existingPermissions.filter(
        (perm) => perm !== 'android.permission.REQUEST_INSTALL_PACKAGES',
      );

  return {
    ...config,
    android: {
      ...(config.android || {}),
      ...(androidPackage ? { package: androidPackage } : {}),
      permissions: androidPermissions,
      blockedPermissions,
    },
    plugins: [
      ...filteredPlugins,
      ['expo-secure-store', { configureAndroidBackup: false }],
      [
        'expo-build-properties',
        {
          android: androidBuildProps,
        },
      ],
      './plugins/withAndroidBackupDisabled',
    ],
  };
};
