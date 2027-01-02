import {
  ProductAttributeDef,
  ProductCategory,
  ProductRecord,
  SalesTargetRecord,
  TenantConfig,
  TenantTargetSettings,
} from '@/types/erp';
import { getPeriodLabels } from '@/utils/date';

export const DEFAULT_TARGET_SETTINGS: TenantTargetSettings = {
  basis: 'confirmed_orders',
  includeQuotations: false, // Quotations excluded by default
};

export const INITIAL_TARGET_SETTINGS: Record<string, TenantTargetSettings> = {
  alpha: { basis: 'confirmed_orders', includeQuotations: false },
  beta: { basis: 'invoiced_value', includeQuotations: false },
  gamma: { basis: 'collected_payments', includeQuotations: false },
};

export const INITIAL_SALES_TARGETS: Record<string, SalesTargetRecord[]> = {
  alpha: [
    {
      id: 'alpha-tgt-1',
      entityType: 'employee',
      entityId: 'alpha-u-se',
      entityName: 'Siddharth Nair',
      periodType: 'Monthly',
      periodLabel: '2026-12',
      branchId: 'alpha-b1',
      targetAmount: 1200000,
      confirmedOrdersValue: 945000,
      invoicedValue: 860000,
      collectedPaymentsValue: 740000,
      quotationsValue: 410000,
      history: [
        { date: '10 Dec 2026', note: 'Confirmed SO-ALPHA-4821 (Vertex Logistics)', deltaAmount: 245000 },
        { date: '06 Dec 2026', note: 'Confirmed SO-ALPHA-4798 (Apex Eng)', deltaAmount: 380000 },
      ],
    },
    {
      id: 'alpha-tgt-2',
      entityType: 'direct_reports',
      entityId: 'alpha-u-sm',
      entityName: 'Vikram Deshmukh',
      periodType: 'Monthly',
      periodLabel: '2026-12',
      branchId: 'alpha-b1',
      targetAmount: 4500000,
      confirmedOrdersValue: 3890000,
      invoicedValue: 3540000,
      collectedPaymentsValue: 3120000,
      quotationsValue: 1250000,
      history: [
        { date: '09 Dec 2026', note: 'Direct reports milestone reached 86%', deltaAmount: 620000 },
      ],
    },
    {
      id: 'alpha-tgt-3',
      entityType: 'store',
      entityId: 'alpha-st1',
      entityName: 'Indiranagar Flagship Counter',
      periodType: 'Daily',
      periodLabel: '2026-12-10',
      branchId: 'alpha-b1',
      targetAmount: 250000,
      confirmedOrdersValue: 214500,
      invoicedValue: 214500,
      collectedPaymentsValue: 192000,
      quotationsValue: 35000,
      history: [
        { date: 'Today, 10:34', note: 'POS Counter Morning Batch', deltaAmount: 124600 },
      ],
    },
  ],
  beta: [
    {
      id: 'beta-tgt-1',
      entityType: 'employee',
      entityId: 'beta-u-se',
      entityName: 'Jordan Brooks',
      periodType: 'Monthly',
      periodLabel: '2026-12',
      branchId: 'beta-b1',
      targetAmount: 48000,
      confirmedOrdersValue: 43500,
      invoicedValue: 41200,
      collectedPaymentsValue: 37800,
      quotationsValue: 19400,
      history: [
        { date: '09 Dec 2026', note: 'Northstar Hospitality phased delivery', deltaAmount: 16500 },
      ],
    },
    {
      id: 'beta-tgt-2',
      entityType: 'direct_reports',
      entityId: 'beta-u-sm',
      entityName: 'Claire Sterling',
      periodType: 'Monthly',
      periodLabel: '2026-12',
      branchId: 'beta-b1',
      targetAmount: 195000,
      confirmedOrdersValue: 178000,
      invoicedValue: 171400,
      collectedPaymentsValue: 158200,
      quotationsValue: 64000,
      history: [],
    },
    {
      id: 'beta-tgt-3',
      entityType: 'store',
      entityId: 'beta-st1',
      entityName: 'SoHo Retail Counter',
      periodType: 'Daily',
      periodLabel: '2026-12-10',
      branchId: 'beta-b1',
      targetAmount: 16000,
      confirmedOrdersValue: 14820,
      invoicedValue: 14820,
      collectedPaymentsValue: 14820,
      quotationsValue: 2200,
      history: [],
    },
  ],
  gamma: [
    {
      id: 'gamma-tgt-1',
      entityType: 'employee',
      entityId: 'gamma-u-se',
      entityName: 'Tobias Becker',
      periodType: 'Monthly',
      periodLabel: '2026-12',
      branchId: 'gamma-b1',
      targetAmount: 35000,
      confirmedOrdersValue: 31200,
      invoicedValue: 29800,
      collectedPaymentsValue: 27900,
      quotationsValue: 14500,
      history: [
        { date: '10 Dec 2026', note: 'Alpine Tech GmbH settlement cleared', deltaAmount: 9400 },
      ],
    },
    {
      id: 'gamma-tgt-2',
      entityType: 'direct_reports',
      entityId: 'gamma-u-sm',
      entityName: 'Felix Bauer',
      periodType: 'Monthly',
      periodLabel: '2026-12',
      branchId: 'gamma-b1',
      targetAmount: 110000,
      confirmedOrdersValue: 102000,
      invoicedValue: 99400,
      collectedPaymentsValue: 96400,
      quotationsValue: 38000,
      history: [],
    },
  ],
};

const makeGarmentThumb = (bg: string, fg: string, code: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="16" fill="${bg}"/><path d="M31 24l10-6h14l10 6 11 10-8 11-7-5v34H35V40l-7 5-8-11 11-10z" fill="${fg}" opacity="0.9"/><text x="48" y="61" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="11" font-weight="700" fill="${bg}">${code}</text></svg>`
  )}`;

export const INITIAL_ATTRIBUTES: Record<string, ProductAttributeDef[]> = {
  alpha: [
    // Men's Shirts (alpha-cat-1)
    { id: 'alpha-attr-1', categoryId: 'alpha-cat-1', name: 'Fabric', type: 'dropdown', options: ['Cotton', 'Linen', 'Rayon', 'Polyester'], required: false, active: true },
    { id: 'alpha-attr-2', categoryId: 'alpha-cat-1', name: 'Fit', type: 'dropdown', options: ['Regular', 'Slim', 'Relaxed'], required: false, active: true },
    { id: 'alpha-attr-3', categoryId: 'alpha-cat-1', name: 'Pattern', type: 'dropdown', options: ['Solid', 'Checked', 'Printed', 'Striped'], required: false, active: true },
    { id: 'alpha-attr-4', categoryId: 'alpha-cat-1', name: 'Sleeve Type', type: 'dropdown', options: ['Full Sleeve', 'Half Sleeve', 'Sleeveless'], required: false, active: true },
    // Denim & Trousers (alpha-cat-2)
    { id: 'alpha-attr-5', categoryId: 'alpha-cat-2', name: 'Fabric', type: 'dropdown', options: ['Stretch Denim', 'Cotton Twill', 'Cotton Blend'], required: false, active: true },
    { id: 'alpha-attr-6', categoryId: 'alpha-cat-2', name: 'Fit', type: 'dropdown', options: ['Slim', 'Straight', 'Relaxed'], required: false, active: true },
    { id: 'alpha-attr-7', categoryId: 'alpha-cat-2', name: 'Rise', type: 'dropdown', options: ['Mid Rise', 'High Rise', 'Low Rise'], required: false, active: true },
    // Women's Ethnic & Kurtis (alpha-cat-3)
    { id: 'alpha-attr-8', categoryId: 'alpha-cat-3', name: 'Fabric', type: 'dropdown', options: ['Cotton', 'Rayon', 'Silk', 'Georgette', 'Chiffon'], required: false, active: true },
    { id: 'alpha-attr-9', categoryId: 'alpha-cat-3', name: 'Design', type: 'dropdown', options: ['Plain', 'Printed', 'Embroidered'], required: false, active: true },
    { id: 'alpha-attr-10', categoryId: 'alpha-cat-3', name: 'Occasion', type: 'dropdown', options: ['Casual', 'Festive', 'Wedding'], required: false, active: true },
  ],
  beta: [
    // Tees & Polos (beta-cat-1)
    { id: 'beta-attr-1', categoryId: 'beta-cat-1', name: 'Fabric', type: 'dropdown', options: ['Combed Cotton', 'Pique Cotton', 'Fleece'], required: false, active: true },
    { id: 'beta-attr-2', categoryId: 'beta-cat-1', name: 'Sleeve Type', type: 'dropdown', options: ['Half Sleeve', 'Full Sleeve', 'Sleeveless'], required: false, active: true },
    { id: 'beta-attr-3', categoryId: 'beta-cat-1', name: 'Neckline', type: 'dropdown', options: ['Crew Neck', 'Polo Collar', 'V-Neck'], required: false, active: true },
    // Chinos & Bottoms (beta-cat-2)
    { id: 'beta-attr-4', categoryId: 'beta-cat-2', name: 'Fabric', type: 'dropdown', options: ['Cotton Twill', 'Stretch Chino'], required: false, active: true },
    { id: 'beta-attr-5', categoryId: 'beta-cat-2', name: 'Fit', type: 'dropdown', options: ['Slim', 'Regular', 'Tapered'], required: false, active: true },
  ],
  gamma: [
    // Knitwear & Sweaters (gamma-cat-1)
    { id: 'gamma-attr-1', categoryId: 'gamma-cat-1', name: 'Material', type: 'dropdown', options: ['Merino Wool', 'Wool Blend', 'Organic Cotton'], required: false, active: true },
    { id: 'gamma-attr-2', categoryId: 'gamma-cat-1', name: 'Fit', type: 'dropdown', options: ['Tailored', 'Classic', 'Relaxed'], required: false, active: true },
    // Formal Trousers (gamma-cat-2)
    { id: 'gamma-attr-3', categoryId: 'gamma-cat-2', name: 'Material', type: 'dropdown', options: ['Wool Blend', 'Super 120s Wool', 'Poly-Viscose'], required: false, active: true },
    { id: 'gamma-attr-4', categoryId: 'gamma-cat-2', name: 'Pleat Style', type: 'dropdown', options: ['Flat Front', 'Single Pleat', 'Double Pleat'], required: false, active: true },
  ],
};

export const INITIAL_CATEGORIES: Record<string, ProductCategory[]> = {
  alpha: [
    { id: 'alpha-cat-1', code: 'CAT-MSH', name: "Men's Shirts", description: 'Casual, formal, and linen woven shirts', status: 'Active' },
    { id: 'alpha-cat-2', code: 'CAT-DNM', name: 'Denim & Trousers', description: 'Stretch denim jeans, chinos, and casual trousers', status: 'Active' },
    { id: 'alpha-cat-3', code: 'CAT-WET', name: "Women's Ethnic & Kurtis", description: 'Printed kurtis, tunics, and seasonal sets', status: 'Active' },
  ],
  beta: [
    { id: 'beta-cat-1', code: 'CAT-TEE', name: 'Tees & Polos', description: 'Crewneck tees, polo shirts, and knitwear tops', status: 'Active' },
    { id: 'beta-cat-2', code: 'CAT-BOT', name: 'Chinos & Bottoms', description: 'Tailored cotton twill trousers and shorts', status: 'Active' },
  ],
  gamma: [
    { id: 'gamma-cat-1', code: 'CAT-KNT', name: 'Knitwear & Sweaters', description: 'Merino pullovers, cardigans, and winter layers', status: 'Active' },
    { id: 'gamma-cat-2', code: 'CAT-FRM', name: 'Formal Trousers', description: 'Pleated and tailored wool-blend trousers', status: 'Active' },
  ],
};

export const INITIAL_PRODUCTS: Record<string, ProductRecord[]> = {
  alpha: [
    {
      id: 'alpha-p1',
      code: 'SH-1001',
      name: "Men's Casual Shirt",
      imageUrl: makeGarmentThumb('#EEF2FF', '#4338CA', 'SH'),
      description: 'Breathable 100% cotton everyday casual shirt with button-down collar.',
      categoryId: 'alpha-cat-1',
      categoryName: "Men's Shirts",
      brand: 'UrbanWeave',
      supplier: 'Tiruppur Looms Pvt Ltd',
      unit: 'Piece',
      taxPercent: 5,
      status: 'Active',
      variants: [
        {
          id: 'alpha-v1',
          sku: 'ALP-EL-204',
          barcodeValue: '8904100204011',
          qrCodeValue: 'QR-ALPHA-ALP-EL-204',
          colour: 'Navy Blue',
          size: 'M',
          mrp: 1699,
          attributes: { Colour: 'Navy Blue', Size: 'M', Fabric: '100% Cotton', Fit: 'Regular Fit' },
          sellingPrice: 1299,
          costPrice: 720,
          stockOnHand: 30,
          status: 'Active',
        },
        {
          id: 'alpha-v2',
          sku: 'ALP-EL-205',
          barcodeValue: '8904100205018',
          qrCodeValue: 'QR-ALPHA-ALP-EL-205',
          colour: 'White',
          size: 'L',
          mrp: 1699,
          attributes: { Colour: 'White', Size: 'L', Fabric: '100% Cotton', Fit: 'Regular Fit' },
          sellingPrice: 1299,
          costPrice: 720,
          stockOnHand: 110,
          status: 'Active',
        },
      ],
    },
    {
      id: 'alpha-p2',
      code: 'DN-2040',
      name: 'Classic Slim Denim Jeans',
      imageUrl: makeGarmentThumb('#ECFEFF', '#0E7490', 'DN'),
      description: '5-pocket stretch denim trouser with reinforced contrast stitching.',
      categoryId: 'alpha-cat-2',
      categoryName: 'Denim & Trousers',
      brand: 'DenimCraft',
      supplier: 'Aravind Textile Mills',
      unit: 'Piece',
      taxPercent: 12,
      status: 'Active',
      variants: [
        {
          id: 'alpha-v3',
          sku: 'ALP-SNS-089',
          barcodeValue: '8904100089012',
          qrCodeValue: 'QR-ALPHA-ALP-SNS-089',
          colour: 'Indigo',
          size: '32',
          mrp: 2499,
          attributes: { Colour: 'Indigo', Size: '32', Fabric: 'Stretch Denim', Fit: 'Slim Fit' },
          sellingPrice: 1899,
          costPrice: 1050,
          stockOnHand: 11,
          status: 'Active',
        },
      ],
    },
    {
      id: 'alpha-p3',
      code: 'KT-3012',
      name: 'Cotton Printed Kurti',
      imageUrl: makeGarmentThumb('#FFF1F2', '#BE123C', 'KT'),
      description: 'Soft breathable cotton straight-cut kurti for daily & festive wear.',
      categoryId: 'alpha-cat-3',
      categoryName: "Women's Ethnic & Kurtis",
      brand: 'Noor Studio',
      supplier: 'Jaipur Craft Apparels',
      unit: 'Piece',
      taxPercent: 5,
      status: 'Active',
      variants: [
        {
          id: 'alpha-v4',
          sku: 'ALP-PK-112',
          barcodeValue: '8904100112014',
          qrCodeValue: 'QR-ALPHA-ALP-PK-112',
          colour: 'Teal',
          size: 'M',
          mrp: 1499,
          attributes: { Colour: 'Teal', Size: 'M', Fabric: '100% Cotton', Pattern: 'Printed' },
          sellingPrice: 1149,
          costPrice: 640,
          stockOnHand: 54,
          status: 'Active',
        },
      ],
    },
  ],
  beta: [
    {
      id: 'beta-p1',
      code: 'TS-401',
      name: 'Essential Crewneck Tee',
      imageUrl: makeGarmentThumb('#F0FDF4', '#15803D', 'TS'),
      description: '220 GSM combed cotton jersey crewneck t-shirt.',
      categoryId: 'beta-cat-1',
      categoryName: 'Tees & Polos',
      brand: 'NorthLoft',
      supplier: 'Atlantic Apparel Co',
      unit: 'Piece',
      taxPercent: 8.875,
      status: 'Active',
      variants: [
        {
          id: 'beta-v1',
          sku: 'BET-DSK-401',
          barcodeValue: '041200401992',
          qrCodeValue: 'QR-BETA-BET-DSK-401',
          colour: 'Charcoal',
          size: 'M',
          mrp: 45,
          attributes: { Colour: 'Charcoal', Size: 'M', Fabric: 'Combed Cotton' },
          sellingPrice: 34,
          costPrice: 16,
          stockOnHand: 17,
          status: 'Active',
        },
        {
          id: 'beta-v2',
          sku: 'BET-DSK-402',
          barcodeValue: '041200402999',
          qrCodeValue: 'QR-BETA-BET-DSK-402',
          colour: 'Olive',
          size: 'L',
          mrp: 45,
          attributes: { Colour: 'Olive', Size: 'L', Fabric: 'Combed Cotton' },
          sellingPrice: 34,
          costPrice: 16,
          stockOnHand: 44,
          status: 'Active',
        },
      ],
    },
    {
      id: 'beta-p2',
      code: 'TR-502',
      name: 'Tailored Chino Trouser',
      imageUrl: makeGarmentThumb('#FEF3C7', '#B45309', 'TR'),
      description: 'Stretch cotton twill chino trouser with side welt pockets.',
      categoryId: 'beta-cat-2',
      categoryName: 'Chinos & Bottoms',
      brand: 'NorthLoft',
      supplier: 'EastCoast Garments Inc',
      unit: 'Piece',
      taxPercent: 8.875,
      status: 'Active',
      variants: [
        {
          id: 'beta-v3',
          sku: 'BET-LGT-118',
          barcodeValue: '041200118994',
          qrCodeValue: 'QR-BETA-BET-LGT-118',
          colour: 'Khaki',
          size: '32',
          mrp: 78,
          attributes: { Colour: 'Khaki', Size: '32', Fabric: 'Cotton Twill' },
          sellingPrice: 64,
          costPrice: 29,
          stockOnHand: 36,
          status: 'Active',
        },
      ],
    },
  ],
  gamma: [
    {
      id: 'gamma-p1',
      code: 'KN-110',
      name: 'Merino Knit Pullover',
      imageUrl: makeGarmentThumb('#F5F3FF', '#6D28D9', 'KN'),
      description: 'Fine-gauge merino wool crewneck pullover.',
      categoryId: 'gamma-cat-1',
      categoryName: 'Knitwear & Sweaters',
      brand: 'BavariaModa',
      supplier: 'Süddeutsche Textil GmbH',
      unit: 'Piece',
      taxPercent: 19,
      status: 'Active',
      variants: [
        {
          id: 'gamma-v1',
          sku: 'GAM-VAL-019',
          barcodeValue: '4006381330192',
          qrCodeValue: 'QR-GAMMA-GAM-VAL-019',
          colour: 'Slate Grey',
          size: 'L',
          mrp: 110,
          attributes: { Colour: 'Slate Grey', Size: 'L', Material: 'Merino Wool', Fit: 'Classic' },
          sellingPrice: 89,
          costPrice: 44,
          stockOnHand: 9,
          status: 'Active',
        },
      ],
    },
    {
      id: 'gamma-p2',
      code: 'PT-220',
      name: 'Pleated Wool Trouser',
      imageUrl: makeGarmentThumb('#F1F5F9', '#334155', 'PT'),
      description: 'Tailored wool-blend formal trouser.',
      categoryId: 'gamma-cat-2',
      categoryName: 'Formal Trousers',
      brand: 'BavariaModa',
      supplier: 'Rhein Apparel AG',
      unit: 'Piece',
      taxPercent: 19,
      status: 'Active',
      variants: [
        {
          id: 'gamma-v2',
          sku: 'GAM-GSK-205',
          barcodeValue: '4006381332059',
          qrCodeValue: 'QR-GAMMA-GAM-GSK-205',
          colour: 'Midnight Black',
          size: '34',
          mrp: 135,
          attributes: { Colour: 'Midnight Black', Size: '34', Material: 'Wool Blend', Fit: 'Tailored' },
          sellingPrice: 115,
          costPrice: 58,
          stockOnHand: 18,
          status: 'Active',
        },
      ],
    },
  ],
};

export function createDefaultCatalogueTargetsForTenant(tenant: TenantConfig) {
  return {
    targetSettings: { ...DEFAULT_TARGET_SETTINGS },
    targets: [
      {
        id: `${tenant.id}-tgt-1`,
        entityType: 'direct_reports' as const,
        entityId: `${tenant.id}-u-csa`,
        entityName: 'Commercial Team',
        periodType: 'Monthly' as const,
        periodLabel: '2026-12',
        branchId: tenant.branches[0]?.id ?? `${tenant.id}-b1`,
        targetAmount: 250000,
        confirmedOrdersValue: 0,
        invoicedValue: 0,
        collectedPaymentsValue: 0,
        quotationsValue: 0,
        history: [],
      },
    ] as SalesTargetRecord[],
    attributes: [
      { id: `${tenant.id}-attr-1`, name: 'Fabric', options: ['100% Cotton', 'Linen', 'Poly-Blend'], required: false, active: true },
      { id: `${tenant.id}-attr-2`, name: 'Fit', options: ['Regular Fit', 'Slim Fit'], required: false, active: true },
    ] as ProductAttributeDef[],
    categories: [
      { id: `${tenant.id}-cat-1`, code: 'CAT-APP', name: 'Apparel Essentials', description: 'Primary garment lines and seasonal basics', status: 'Active' as const },
    ] as ProductCategory[],
    products: [] as ProductRecord[],
  };
}

export function computeTargetAchieved(
  target: SalesTargetRecord,
  settings: TenantTargetSettings
): number {
  let base = 0;
  if (settings.basis === 'confirmed_orders') base = target.confirmedOrdersValue;
  else if (settings.basis === 'invoiced_value') base = target.invoicedValue;
  else base = target.collectedPaymentsValue;

  return Math.max(0, settings.includeQuotations ? base + target.quotationsValue : base);
}

export function isTargetCurrentlyEffective(
  target: SalesTargetRecord,
  tenantToday: string
): boolean {
  if (target.status && target.status !== 'Approved') return false;
  if (target.effectiveTo && target.effectiveTo < tenantToday) return false;
  if (target.effectiveFrom && target.effectiveFrom > tenantToday) return false;
  return true;
}

export function filterScopedSalesTargets(params: {
  targets: SalesTargetRecord[];
  user: { id: string; roleCategory: string; branchId?: string } | null;
  scope: string | null | undefined;
  directReportIds: string[];
  userStoreId?: string;
  userStoreIds?: string[];
  managedStoreIds?: string[];
}): SalesTargetRecord[] {
  const {
    targets,
    user,
    scope,
    directReportIds,
    userStoreId,
    userStoreIds = [],
    managedStoreIds = [],
  } = params;
  if (!user || !scope) return [];
  if (user.roleCategory === 'company_super_admin' || scope === 'company') {
    return targets;
  }
  const effectiveStoreIds = Array.from(
    new Set([...userStoreIds, ...(userStoreId ? [userStoreId] : [])].filter(Boolean))
  );
  if (scope === 'branch' && user.branchId) {
    if (user.roleCategory === 'sales_manager') {
      return targets.filter(
        (t) =>
          t.entityId === user.id ||
          directReportIds.includes(t.entityId) ||
          (t.entityType === 'store' && managedStoreIds.includes(t.storeId ?? t.entityId))
      );
    }
    return targets.filter((t) => t.branchId === user.branchId);
  }
  if (scope === 'direct_reports') {
    return targets.filter(
      (t) =>
        t.entityId === user.id ||
        directReportIds.includes(t.entityId) ||
        (t.entityType === 'store' && managedStoreIds.includes(t.storeId ?? t.entityId))
    );
  }
  if (scope === 'store') {
    return targets.filter((t) => {
      if (t.entityId === user.id) return true;
      if (effectiveStoreIds.length > 0) {
        return effectiveStoreIds.includes(t.storeId ?? t.entityId);
      }
      return t.entityType === 'store' && (!user.branchId || t.branchId === user.branchId);
    });
  }
  if (user.roleCategory === 'store_sales_executive' && effectiveStoreIds.length > 0) {
    return targets.filter(
      (t) =>
        t.entityId === user.id ||
        (t.entityType === 'store' && effectiveStoreIds.includes(t.storeId ?? t.entityId))
    );
  }
  return targets.filter((t) => t.entityId === user.id);
}

/**
 * Computes non-overlapping target totals for a single periodType ('Monthly' | 'Daily'),
 * preventing Employee + Direct Reports + Store or Daily + Monthly double-counting.
 */
export function computeNonOverlappingTargetSummary(
  targets: SalesTargetRecord[],
  settings: TenantTargetSettings,
  periodType: 'Monthly' | 'Daily' | 'Yearly' = 'Monthly',
  reportingMap: Record<string, string | undefined> = {},
  storeMap: Record<string, string | undefined> = {},
  tenantToday?: string
): {
  totalTarget: number;
  totalAchieved: number;
  employeeTotalTarget: number;
  directReportsTotalTarget: number;
  storeTotalTarget: number;
} {
  const approvedPeriodTargets = targets.filter(
    (t) =>
      t.periodType === periodType &&
      (tenantToday
        ? isTargetCurrentlyEffective(t, tenantToday)
        : !t.status || t.status === 'Approved')
  );
  const directReportManagerIds = new Set(
    approvedPeriodTargets
      .filter((t) => t.entityType === 'direct_reports')
      .map((t) => t.entityId)
  );
  const activeStoreIds = new Set(
    approvedPeriodTargets
      .filter((t) => t.entityType === 'store')
      .map((t) => t.storeId ?? t.entityId)
  );

  // Leaf targets: store targets + direct_reports targets + employee targets NOT already covered by a direct_reports or store target
  const nonOverlapping = approvedPeriodTargets.filter((t) => {
    if (t.entityType !== 'employee') return true;
    const mgrId = t.reportingManagerId ?? reportingMap[t.entityId];
    const empStoreId = t.storeId ?? storeMap[t.entityId];
    const coveredByManager = Boolean(mgrId && directReportManagerIds.has(mgrId));
    const coveredByStore = Boolean(empStoreId && activeStoreIds.has(empStoreId));
    return !coveredByManager && !coveredByStore;
  });

  const sumTarget = (arr: SalesTargetRecord[]) =>
    arr.reduce((acc, t) => acc + t.targetAmount, 0);
  const sumAchieved = (arr: SalesTargetRecord[]) =>
    arr.reduce((acc, t) => acc + computeTargetAchieved(t, settings), 0);

  return {
    totalTarget: sumTarget(nonOverlapping),
    totalAchieved: sumAchieved(nonOverlapping),
    employeeTotalTarget: sumTarget(
      approvedPeriodTargets.filter((t) => t.entityType === 'employee')
    ),
    directReportsTotalTarget: sumTarget(
      approvedPeriodTargets.filter((t) => t.entityType === 'direct_reports')
    ),
    storeTotalTarget: sumTarget(
      approvedPeriodTargets.filter((t) => t.entityType === 'store')
    ),
  };
}

/**
 * Applies an idempotent, period-aware, snapshot-attributed delta to approved targets.
 * Guarantees:
 * - Only Approved (or legacy unstatused) targets are updated.
 * - Daily targets match YYYY-MM-DD; Monthly targets match YYYY-MM independently.
 * - Direct Reports targets only credit when reportingManagerId matches t.entityId.
 * - Repeated calls with the same eventKey are ignored (duplicate credit/deduction protection).
 */
export function applyTargetTransactionDelta(params: {
  targets: SalesTargetRecord[];
  eventKey: string;
  ownerId?: string;
  reportingManagerId?: string;
  storeId?: string;
  milestoneDate: string;
  confirmedOrdersDelta?: number;
  invoicedDelta?: number;
  collectedPaymentsDelta?: number;
  note: string;
}): SalesTargetRecord[] {
  const { daily, monthly } = getPeriodLabels(params.milestoneDate);
  const cDelta = params.confirmedOrdersDelta ?? 0;
  const iDelta = params.invoicedDelta ?? 0;
  const pDelta = params.collectedPaymentsDelta ?? 0;
  const primaryDelta = cDelta || iDelta || pDelta;

  return params.targets.map((t) => {
    if (t.status && t.status !== 'Approved') return t;

    const expectedLabel = t.periodType === 'Daily' ? daily : monthly;
    if (t.periodLabel !== expectedLabel) return t;

    const matchesEmployee =
      t.entityType === 'employee' && Boolean(params.ownerId) && t.entityId === params.ownerId;
    const matchesManager =
      t.entityType === 'direct_reports' &&
      Boolean(params.reportingManagerId) &&
      t.entityId === params.reportingManagerId;
    const matchesStore =
      t.entityType === 'store' && Boolean(params.storeId) && t.entityId === params.storeId;

    if (!matchesEmployee && !matchesManager && !matchesStore) return t;

    const applied = t.appliedEventKeys ?? [];
    if (applied.includes(params.eventKey)) return t;

    return {
      ...t,
      confirmedOrdersValue: Math.max(0, t.confirmedOrdersValue + cDelta),
      invoicedValue: Math.max(0, t.invoicedValue + iDelta),
      collectedPaymentsValue: Math.max(0, t.collectedPaymentsValue + pDelta),
      appliedEventKeys: [...applied, params.eventKey],
      history: [
        { date: params.milestoneDate, note: params.note, deltaAmount: primaryDelta },
        ...t.history,
      ],
    };
  });
}

const SHORT_TARGET_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** Formats a target period label for display (e.g., 2027-01 -> Jan 2027). */
export function formatTargetPeriodLabel(
  periodType: 'Daily' | 'Monthly' | 'Yearly',
  periodLabel: string
): string {
  if (periodType === 'Yearly' && /^\d{4}$/.test(periodLabel)) {
    return periodLabel;
  }
  if (periodType === 'Monthly' && /^\d{4}-\d{2}$/.test(periodLabel)) {
    const [y, m] = periodLabel.split('-').map(Number);
    const mon = SHORT_TARGET_MONTHS[m - 1];
    if (mon) return `${mon} ${y}`;
  }
  if (periodType === 'Daily' && /^\d{4}-\d{2}-\d{2}$/.test(periodLabel)) {
    const [y, m, d] = periodLabel.split('-').map(Number);
    const mon = SHORT_TARGET_MONTHS[m - 1];
    if (mon) return `${String(d).padStart(2, '0')} ${mon} ${y}`;
  }
  return periodLabel;
}
