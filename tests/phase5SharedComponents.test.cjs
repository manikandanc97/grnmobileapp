const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = process.cwd();

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function loadUtilsModule() {
  const source = readFile('src/lib/utils.ts');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', transpiled.outputText);
  fn(require, mod, mod.exports);
  return mod.exports;
}

test('cn() preserves GRN typography tokens alongside semantic text colors', () => {
  const { cn } = loadUtilsModule();

  assert.equal(cn('text-page-title text-foreground'), 'text-page-title text-foreground');
  assert.equal(cn('text-body text-foreground-secondary'), 'text-body text-foreground-secondary');
  assert.equal(cn('text-card-title text-heading'), 'text-card-title text-heading');
  assert.equal(cn('text-button text-on-primary'), 'text-button text-on-primary');
  assert.equal(cn('text-financial-large text-error'), 'text-financial-large text-error');
  assert.equal(cn('text-label text-brand'), 'text-label text-brand');

  // Conflicting font sizes should still merge to the latter
  assert.equal(cn('text-body', 'text-page-title'), 'text-page-title');
  // Conflicting text colors should still merge to the latter
  assert.equal(cn('text-foreground', 'text-error'), 'text-error');
});

test('cn() merges GRN border, radius, opacity, shadow, and container tokens cleanly', () => {
  const { cn } = loadUtilsModule();

  assert.equal(cn('border-hairline border-border'), 'border-hairline border-border');
  assert.equal(cn('border-medium border-primary'), 'border-medium border-primary');
  assert.equal(cn('border-hairline', 'border-strong'), 'border-strong');
  assert.equal(cn('border-b-tab border-border'), 'border-b-tab border-border');

  assert.equal(cn('rounded-card', 'rounded-full'), 'rounded-full');
  assert.equal(cn('rounded-input', 'rounded-button'), 'rounded-button');

  assert.equal(cn('opacity-disabled', 'opacity-50'), 'opacity-50');
  assert.equal(cn('opacity-pressed', 'opacity-disabled'), 'opacity-disabled');

  assert.equal(cn('shadow-sm', 'shadow-glow'), 'shadow-glow');
  assert.equal(cn('max-w-auth-subtitle', 'max-w-full'), 'max-w-full');
});

test('Standardized UI components reuse primitives without hardcoded colors or Colors.light', () => {
  const componentExpectations = [
    {
      file: 'src/components/ui/Button.tsx',
      primitive: '@/components/primitives/button',
    },
    {
      file: 'src/components/auth/PrimaryButton.tsx',
      primitive: '@/components/primitives/button',
    },
    {
      file: 'src/components/ui/Money.tsx',
      primitive: '@/components/primitives/text',
    },
    {
      file: 'src/components/ui/TextField.tsx',
      primitive: '@/components/primitives/input',
    },
    {
      file: 'src/components/ui/FormField.tsx',
      primitive: '@/components/primitives/label',
    },
    {
      file: 'src/components/ui/StatusBadge.tsx',
      primitive: '@/components/primitives/badge',
    },
    {
      file: 'src/components/ui/SearchBar.tsx',
      primitive: '@/components/primitives/input',
    },
    {
      file: 'src/components/ui/CategoryFilterBar.tsx',
      primitive: '@/components/primitives/text',
    },
    {
      file: 'src/components/ui/SectionHeader.tsx',
      primitive: '@/components/primitives/text',
    },
    {
      file: 'src/components/ui/EmptyState.tsx',
      primitive: '@/components/primitives/text',
    },
    {
      file: 'src/components/ui/ErrorState.tsx',
      primitive: '@/components/primitives/card',
    },
    {
      file: 'src/components/ui/ScreenHeader.tsx',
      primitive: '@/components/primitives/text',
    },
    {
      file: 'src/components/dashboard/ActiveSitesSection.tsx',
      primitive: '@/components/ui/SectionHeader',
    },
    {
      file: 'src/components/expenses/ExpenseSummaryCard.tsx',
      primitive: '@/components/primitives/card',
    },
  ];

  for (const { file, primitive } of componentExpectations) {
    const content = readFile(file);
    assert.ok(
      content.includes(primitive),
      `${file} should import ${primitive}`
    );
    assert.equal(
      /Colors\.light\b/.test(content),
      false,
      `${file} should not hardcode Colors.light`
    );
    assert.equal(
      /#[0-9a-fA-F]{3,8}\b/.test(content),
      false,
      `${file} should not contain hardcoded hex colors`
    );
  }
});

test('Button, TextField, FormField, and StatusBadge preserve accessibility and form contracts', () => {
  const buttonSrc = readFile('src/components/ui/Button.tsx');
  assert.match(buttonSrc, /accessibilityState=\{\{ disabled: isDisabled, busy: loading \}\}/);
  assert.match(buttonSrc, /export const Button = AppButton/);

  const textFieldSrc = readFile('src/components/ui/TextField.tsx');
  assert.match(textFieldSrc, /useFormContext/);
  assert.match(textFieldSrc, /nextFieldRef\?\.current/);
  assert.match(textFieldSrc, /forwardRef/);

  const formFieldSrc = readFile('src/components/ui/FormField.tsx');
  assert.match(formFieldSrc, /registerField/);
  assert.match(formFieldSrc, /unregisterField/);

  const badgeSrc = readFile('src/components/ui/StatusBadge.tsx');
  assert.match(badgeSrc, /resolveSemanticType/);
  assert.match(badgeSrc, /showDot/);
  assert.match(badgeSrc, /compact/);
});
