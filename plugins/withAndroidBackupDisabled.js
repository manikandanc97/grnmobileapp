const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const BACKUP_RULES_XML = `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
  <exclude domain="sharedpref" path="." />
  <exclude domain="database" path="." />
  <exclude domain="file" path="." />
  <exclude domain="root" path="." />
  <exclude domain="external" path="." />
</full-backup-content>
`;

const DATA_EXTRACTION_RULES_XML = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
    <exclude domain="sharedpref" path="." />
    <exclude domain="database" path="." />
    <exclude domain="file" path="." />
    <exclude domain="root" path="." />
    <exclude domain="external" path="." />
  </cloud-backup>
  <device-transfer>
    <exclude domain="sharedpref" path="." />
    <exclude domain="database" path="." />
    <exclude domain="file" path="." />
    <exclude domain="root" path="." />
    <exclude domain="external" path="." />
  </device-transfer>
</data-extraction-rules>
`;

/**
 * Persistent Expo config plugin that disables Android cloud backup and device-to-device
 * transfer for authentication, financial caches, and offline queue storage.
 */
function withAndroidBackupDisabled(config) {
  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults;
    manifest.manifest.$ = manifest.manifest.$ || {};
    if (!manifest.manifest.$['xmlns:tools']) {
      manifest.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    }

    const application = manifest.manifest.application?.[0];
    if (application) {
      application.$ = application.$ || {};
      application.$['android:allowBackup'] = 'false';
      application.$['android:fullBackupContent'] = '@xml/grn_backup_rules';
      application.$['android:dataExtractionRules'] = '@xml/grn_data_extraction_rules';

      const existingReplace = (application.$['tools:replace'] || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const requiredReplace = [
        'android:allowBackup',
        'android:fullBackupContent',
        'android:dataExtractionRules',
      ];
      application.$['tools:replace'] = Array.from(
        new Set([...existingReplace, ...requiredReplace])
      ).join(',');
    }
    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const xmlDir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(path.join(xmlDir, 'grn_backup_rules.xml'), BACKUP_RULES_XML, 'utf8');
      fs.writeFileSync(path.join(xmlDir, 'grn_data_extraction_rules.xml'), DATA_EXTRACTION_RULES_XML, 'utf8');
      return cfg;
    },
  ]);

  return config;
}

module.exports = withAndroidBackupDisabled;
