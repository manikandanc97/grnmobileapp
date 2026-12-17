# GRN Styling Conventions

## 1. Single Source of Truth

- **Authoritative tokens**: `src/constants/tokens.ts`
- **StyleSheet & JS consumers**: Import from `@/constants/theme` (re-exports `tokens.ts` + platform `Fonts`).
- **Uniwind / Tailwind v4 utilities**: Generated deterministically into `src/styles/tokens.css` (imported by `src/global.css`).
- Never duplicate token values in CSS or component files. After updating `src/constants/tokens.ts`, run:

```bash
npm run tokens:generate
```

## 2. ClassName & Utility Standards

- Prefer standard Tailwind / Uniwind utilities over `StyleSheet` for new or refactored UI.
- Always use semantic tokens instead of raw values:
  - Colors: `bg-primary`, `bg-surface`, `bg-background`, `bg-accent`, `text-heading`, `text-foreground`, `text-foreground-secondary`, `text-muted`, `border-border`, `border-border-strong`
  - Typography: `text-display`, `text-page-title`, `text-section-title`, `text-card-title`, `text-body`, `text-secondary`, `text-caption`, `text-label`
  - Spacing: `p-card`, `px-screen-x`, `gap-card-gap`, `mt-sm`, `pt-xl`, `pb-lg`
  - Radii & borders: `rounded-card`, `rounded-input`, `rounded-button`, `rounded-sheet`, `rounded-dialog`, `border-hairline`, `border-medium`, `border-strong`
  - Shadows: `shadow-sm`, `shadow-md`, `shadow-lg`, `shadow-glow`
- **Avoid**:
  - Inline hex colors (`bg-[#...]`, `text-[#...]`)
  - Arbitrary pixel values (`text-[14px]`, `leading-[20px]`, `rounded-[2px]`, `mb-[18px]`)
  - Non-canonical Tailwind utilities (use `leading-10` or semantic `text-display` instead of `leading-[40px]`)
  - Magic numbers in JSX props (e.g. use `AuthTokens.brandMarkSize`, `IconSizes.md`)

## 3. When Inline Styles Are Allowed

Use local `style={...}` only when genuinely required for:
- Runtime calculations (e.g. dynamic dimensions, progress percentages)
- Animations (`react-native-reanimated` / `Animated` styles)
- Native APIs or third-party props that do not accept `className`

## 4. Compatibility & Imports

- Existing `StyleSheet` components using `@/constants/theme` and `@/constants/uiStyles` remain fully supported.
- Do not import `React` in JSX files (`jsx: "react-jsx"` is enabled in `tsconfig.json`).
- Keep imports sorted (`.vscode/settings.json` enables `source.organizeImports` and Tailwind v4 IntelliSense for all Uniwind `*ClassName` props).
