/**
 * Dynamic Expo configuration extending app.json.
 * Separates standalone client APK settings (preview) from development and Play Store AAB (production).
 */
module.exports = ({ config }) => {
  const profile = process.env.EAS_BUILD_PROFILE;
  const isPreview = profile === 'preview';
  const isProduction = profile === 'production';

  const androidBuildProps = {
    useLegacyPackaging: false,
  };

  if (isPreview) {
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
    return name !== 'expo-build-properties';
  });

  return {
    ...config,
    plugins: [
      ...filteredPlugins,
      [
        'expo-build-properties',
        {
          android: androidBuildProps,
        },
      ],
    ],
  };
};
