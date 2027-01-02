import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (relPath) => fs.readFileSync(path.join(__dirname, relPath), 'utf8');

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const erpTypes = read('src/types/erp.ts');
const logos = read('src/components/branding/Logos.tsx');
const appHeader = read('src/components/layout/AppHeader.tsx');
const loginScreen = read('src/screens/auth/LoginScreen.tsx');
const moreMenu = read('src/screens/shared/more/MoreMenuScreen.tsx');
const profileScreen = read('src/screens/shared/profile/ProfileScreen.tsx');
const quotationDetails = read('src/screens/sales-executive/sales/QuotationDetailsScreen.tsx');

test('1. ResoniraLogoMark exists and uses react-native-svg', () => {
  assert.match(logos, /export const ResoniraLogoMark/);
  assert.match(logos, /from 'react-native-svg'/);
  assert.match(logos, /resonira-grad/);
});

test('2. TenantLogoMark exists and supports hex, prism, orbit variants', () => {
  assert.match(logos, /export const TenantLogoMark/);
  assert.match(logos, /variant === 'prism'/);
  assert.match(logos, /variant === 'orbit'/);
  assert.match(logos, /tenant\?\.theme\?\.accent/);
});

test('3. TenantConfig supports optional logoUrl and logoVariant', () => {
  const match = erpTypes.match(/export interface TenantConfig \{[\s\S]*?\}/);
  assert.ok(match, 'TenantConfig interface not found');
  assert.match(match[0], /logoVariant:\s*'hex' \| 'prism' \| 'orbit';/);
  assert.match(match[0], /logoUrl\?:\s*string;/);
});

test('4. TenantLogoMark supports logoUrl image and safe onError fallback', () => {
  assert.match(logos, /tenant\?\.logoUrl\?\.trim\(\)/);
  assert.match(logos, /const \[imageFailed, setImageFailed\] = useState\(false\)/);
  assert.match(logos, /onError=\{\(\) => setImageFailed\(true\)\}/);
  assert.match(logos, /useEffect\(\(\) => \{\s*setImageFailed\(false\);/s);
  assert.doesNotMatch(logos, /Company Alpha/);
});

test('5. AppHeader uses TenantLogoMark instead of hardcoded R box', () => {
  assert.match(appHeader, /import \{ TenantLogoMark \} from '@\/components\/branding\/Logos';/);
  assert.match(appHeader, /<TenantLogoMark tenant=\{tenant\} size=\{34\} \/>/);
  assert.doesNotMatch(appHeader, /<Text style=\{styles\.logoText\}>R<\/Text>/);
});

test('6. Hardcoded Company Alpha fallback is removed from AppHeader', () => {
  assert.doesNotMatch(appHeader, /Company Alpha/);
  assert.match(appHeader, /\|\| 'Workspace'/);
});

test('7. LoginScreen uses ResoniraLogoMark instead of hardcoded R box', () => {
  assert.match(loginScreen, /import \{ ResoniraLogoMark \} from '@\/components\/branding\/Logos';/);
  assert.match(loginScreen, /<ResoniraLogoMark size=\{40\} \/>/);
  assert.doesNotMatch(loginScreen, /<Text style=\{styles\.logoText\}>R<\/Text>/);
});

test('8. LoginScreen bottom attribution exists', () => {
  assert.match(loginScreen, /Resonira ERP • Developed by Resonira Technologies/);
});

test('9. MoreMenuScreen no longer renders duplicate product attribution block', () => {
  assert.doesNotMatch(moreMenu, /import \{ ResoniraLogoMark \} from '@\/components\/branding\/Logos';/);
  assert.doesNotMatch(moreMenu, /<ResoniraLogoMark/);
  assert.doesNotMatch(moreMenu, /Powered by Resonira ERP/);
  assert.doesNotMatch(moreMenu, /Resonira Technologies/);
  assert.doesNotMatch(moreMenu, /styles\.attribution/);
});

test('10. ProfileScreen workspace row displays TenantLogoMark', () => {
  assert.match(profileScreen, /import \{ TenantLogoMark \} from '@\/components\/branding\/Logos';/);
  assert.match(profileScreen, /<TenantLogoMark tenant=\{tenant\} size=\{22\} \/>/);
  assert.match(profileScreen, /tenant \? `\$\{tenant\.name\} \(\$\{tenant\.code\}\)` : '—'/);
});

test('11. QuotationDetailsScreen document header displays TenantLogoMark', () => {
  assert.match(quotationDetails, /import \{ TenantLogoMark \} from '@\/components\/branding\/Logos';/);
  assert.match(quotationDetails, /<TenantLogoMark tenant=\{tenant\} size=\{34\} \/>/);
});

test('12. AppHeader preserves notification bell duplicate-navigation guard', () => {
  assert.match(appHeader, /usePathname/);
  assert.match(appHeader, /isOnNotifications/);
  assert.match(appHeader, /disabled=\{isOnNotifications\}/);
  assert.match(appHeader, /if \(isOnNotifications\) return;/);
});

test('13. Out-of-scope dashboards and visit screens do not import branding Logos', () => {
  const untouched = [
    'src/screens/sales-executive/dashboard/SalesExecutiveDashboard.tsx',
    'src/screens/sales-manager/dashboard/SalesManagerDashboard.tsx',
    'src/screens/sales-executive/activities/VisitsScreen.tsx',
    'src/screens/sales-manager/visits/TeamVisitsScreen.tsx',
  ];
  for (const file of untouched) {
    const src = read(file);
    assert.doesNotMatch(src, /@\/components\/branding\/Logos/, `${file} should not import branding Logos`);
  }
});

const appLayout = read('src/app/(app)/_layout.tsx');
const authLayout = fs.existsSync(path.join(__dirname, 'src/app/(auth)/_layout.tsx'))
  ? read('src/app/(auth)/_layout.tsx')
  : '';
const brandingFooter = read('src/components/layout/AppBrandingFooter.tsx');

test('14. AppBrandingFooter renders Resonira ERP, Resonira Technologies, and dynamic tenant info', () => {
  assert.match(brandingFooter, /export const AppBrandingFooter/);
  assert.match(brandingFooter, /ResoniraLogoMark/);
  assert.match(brandingFooter, /Resonira ERP/);
  assert.match(brandingFooter, /Developed by Resonira Technologies/);
  assert.match(brandingFooter, /usePermissions\(\)/);
  assert.match(brandingFooter, /Tenant Workspace:/);
  assert.match(brandingFooter, /formatTenantTimezoneLabel/);
  assert.match(brandingFooter, /useSafeAreaInsets/);
});

test('15. AppBrandingFooter contains zero hardcoded client names, codes, or timezones', () => {
  assert.doesNotMatch(brandingFooter, /Company Alpha/);
  assert.doesNotMatch(brandingFooter, /ALPHA-ENT/);
  assert.doesNotMatch(brandingFooter, /Asia\/Kolkata/);
  assert.doesNotMatch(brandingFooter, /IST/);
});

test('16. AppBrandingFooter is mounted inside MoreMenuScreen ScrollView only, not in layouts', () => {
  assert.match(moreMenu, /import \{ AppBrandingFooter \} from '@\/components\/layout\/AppBrandingFooter';/);
  assert.match(moreMenu, /<AppBrandingFooter \/>/);
  assert.doesNotMatch(appLayout, /AppBrandingFooter/);
  assert.doesNotMatch(authLayout, /AppBrandingFooter/);
});

let passed = 0;
for (const t of tests) {
  try {
    t.fn();
    passed++;
    console.log(`PASS: ${t.name}`);
  } catch (err) {
    console.error(`FAIL: ${t.name}\n  ${err.message}`);
    process.exitCode = 1;
  }
}

console.log(`\nBRANDING_VERIFICATION: ${passed}/${tests.length} passed`);
