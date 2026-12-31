import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  ImagePlus,
  Lock,
  Package,
  Plus,
  Printer,
  QrCode,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  apiRequest,
  ApiError,
  fetchAuthorizedAssetBlobUrl,
} from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { computeAvailableStock } from '@/data/inventoryData';
import {
  LabelHistoryRecord,
  OrgStore,
  OrgWarehouse,
  ProductAttributeDef,
  ProductCategory,
  ProductRecord,
  ProductVariant,
  StockBalanceRecord,
} from '@/types/erp';
import {
  type BackendAttributePayload,
  type BackendCategoryPayload,
  type BackendLabelLogPayload,
  type BackendProductPayload,
  type BackendStockBalancePayload,
  backendAttributeToFrontend,
  backendBalanceToFrontend,
  backendCategoryToFrontend,
  backendLabelLogToFrontend,
  backendProductToFrontend,
  resolveLocationIds,
} from '@/services/catalogInventoryMapper';
import {
  type BackendStorePayload,
  type BackendWarehousePayload,
  backendStoreToOrgStore,
  backendWarehouseToOrgWarehouse,
} from '@/services/rbacMapper';
import {
  DeterministicBarcodeSvg,
  RealQrSvg,
  buildCompleteLabelSvg,
  buildQrPayloadUrl,
  printLabelSvgsViaIframe,
  triggerPngLabelDownload,
  triggerSvgLabelDownload,
} from '@/components/common/QrLabelKit';
import {
  Button,
  Card,
  CardContent,
  Drawer,
  EmptyState,
  PageHeader,
  SearchableSelect,
  StatusPill,
} from '@/components/ui/primitives';

const PRESET_COLOURS = [
  'Navy Blue',
  'White',
  'Black',
  'Indigo',
  'Charcoal',
  'Olive',
  'Teal',
  'Maroon',
  'Ivory',
  'Khaki',
];

const COLOUR_SWATCHES: Record<string, string> = {
  'Navy Blue': '#1E3A8A',
  White: '#FFFFFF',
  Black: '#111827',
  Indigo: '#3730A3',
  Charcoal: '#374151',
  Olive: '#4D7C0F',
  Teal: '#0F766E',
  Maroon: '#881337',
  Ivory: '#FEF9C3',
  Khaki: '#C2B280',
};

const STANDARD_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const NUMERIC_SIZES = ['28', '30', '32', '34', '36', '38'];

function shortToken(value: string, maxLen = 3): string {
  const cleaned = value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return (cleaned.slice(0, maxLen) || 'STD').padEnd(2, 'X');
}

export const ProductCataloguePage: React.FC = () => {
  const navigate = useNavigate();
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const addToast = useAppStore((s) => s.addToast);
  const { user, tenant, can, canSeeSensitive } = usePermissions();
  const canViewCatalogue = can('product_catalogue', 'view');

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [allAttributes, setAllAttributes] = useState<ProductAttributeDef[]>([]);
  const [stockBalances, setStockBalances] = useState<StockBalanceRecord[]>([]);
  const [warehouses, setWarehouses] = useState<OrgWarehouse[]>([]);
  const [stores, setStores] = useState<OrgStore[]>([]);
  const [labelHistory, setLabelHistory] = useState<LabelHistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pendingImage, setPendingImage] = useState<{
    fileName: string;
    mimeType: string;
    dataBase64: string;
  } | null>(null);

  const loadCatalogueData = useCallback(async () => {
    if (!canViewCatalogue) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [prodRes, catRes, attrRes, balRes, whRes, stRes, lblRes] = await Promise.all([
        apiRequest<{ items: BackendProductPayload[] }>('/catalog/products?pageSize=100'),
        apiRequest<BackendCategoryPayload[]>('/catalog/categories?status=ALL'),
        apiRequest<BackendAttributePayload[]>('/catalog/attributes?status=ALL'),
        apiRequest<{ items: BackendStockBalancePayload[] }>('/inventory/balances?pageSize=100').catch(
          () => ({ items: [] })
        ),
        apiRequest<BackendWarehousePayload[]>('/warehouses').catch(() => []),
        apiRequest<BackendStorePayload[]>('/stores').catch(() => []),
        apiRequest<{ items: BackendLabelLogPayload[] }>('/catalog/labels/history?pageSize=100').catch(
          () => ({ items: [] })
        ),
      ]);

      const rawProds = prodRes.items ?? [];
      setProducts(rawProds.map((p) => backendProductToFrontend(p)));
      setCategories((catRes ?? []).map(backendCategoryToFrontend));
      setAllAttributes((attrRes ?? []).map(backendAttributeToFrontend));
      setStockBalances((balRes.items ?? []).map(backendBalanceToFrontend));
      setWarehouses((whRes ?? []).map(backendWarehouseToOrgWarehouse));
      setStores((stRes ?? []).map(backendStoreToOrgStore));
      setLabelHistory((lblRes.items ?? []).map(backendLabelLogToFrontend));

      const withImg = rawProds.filter((p) => p.primaryImageId);
      if (withImg.length > 0) {
        const resolved = await Promise.all(
          withImg.map(async (p) => {
            const url = await fetchAuthorizedAssetBlobUrl(
              `/catalog/products/${p.id}/images/${p.primaryImageId}`
            ).catch(() => null);
            return { id: p.id, url };
          })
        );
        const urlMap = new Map(resolved.filter((r) => r.url).map((r) => [r.id, r.url!]));
        if (urlMap.size > 0) {
          setProducts((prev) =>
            prev.map((p) => (urlMap.has(p.id) ? { ...p, imageUrl: urlMap.get(p.id) } : p))
          );
        }
      }
    } catch (err) {
      addToast({
        title: 'Failed to load product catalogue',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [canViewCatalogue, addToast]);

  useEffect(() => {
    loadCatalogueData();
  }, [loadCatalogueData, activeTenantId]);

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [detailProductId, setDetailProductId] = useState<string | null>(null);
  const [deleteConfirmProduct, setDeleteConfirmProduct] = useState<ProductRecord | null>(null);
  const [labelModalCtx, setLabelModalCtx] = useState<{
    product: ProductRecord;
    variant: ProductVariant;
  } | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [isNew, setIsNew] = useState(true);
  const [draft, setDraft] = useState<ProductRecord | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Colour & Size Variant Generator controls
  const [selectedColours, setSelectedColours] = useState<string[]>([]);
  const [selectedSizes, setSelectedSizes] = useState<string[]>([]);
  const [colourSizeMatrix, setColourSizeMatrix] = useState<Record<string, string[]>>({});
  const [quickColour, setQuickColour] = useState<string>(PRESET_COLOURS[0]);
  const [quickSize, setQuickSize] = useState<string>(STANDARD_SIZES[2] ?? STANDARD_SIZES[0]);
  const [sizeScale, setSizeScale] = useState<'standard' | 'numeric'>('standard');
  const [customColourInput, setCustomColourInput] = useState('');
  const [customSizeInput, setCustomSizeInput] = useState('');
  const [showManualCategory, setShowManualCategory] = useState(false);
  const [manualCategoryName, setManualCategoryName] = useState('');
  const [manualAttrKey, setManualAttrKey] = useState<string | null>(null);
  const [manualAttrVal, setManualAttrVal] = useState('');
  const [openingWarehouseId, setOpeningWarehouseId] = useState('');
  const [openingStockByVariant, setOpeningStockByVariant] = useState<Record<string, number>>({});
  const [openingReorderByVariant, setOpeningReorderByVariant] = useState<Record<string, number>>({});
  const [bulkOpeningStock, setBulkOpeningStock] = useState<number | ''>('');
  const [bulkReorderLevel, setBulkReorderLevel] = useState<number | ''>('');

  const activeWarehouses = useMemo(
    () => warehouses.filter((w) => w.status === 'active'),
    [warehouses]
  );
  const activeStores = useMemo(
    () => stores.filter((s) => s.status === 'active'),
    [stores]
  );
  const openingLocations = useMemo(
    () => [
      ...activeWarehouses.map((w) => ({
        id: w.id,
        name: w.name,
        code: w.code,
        kind: 'Warehouse' as const,
      })),
      ...activeStores.map((s) => ({
        id: s.id,
        name: s.name,
        code: s.code,
        kind: 'Store' as const,
      })),
    ],
    [activeWarehouses, activeStores]
  );

  const existingSavedVariantIds = useMemo(() => {
    if (isNew || !draft) return new Set<string>();
    const saved = products.find((p) => p.id === draft.id);
    return new Set((saved?.variants ?? []).map((v) => v.id));
  }, [isNew, draft, products]);
  const [defaultMrp, setDefaultMrp] = useState<number | ''>('');
  const [defaultSellingPrice, setDefaultSellingPrice] = useState<number | ''>('');
  const [defaultCostPrice, setDefaultCostPrice] = useState<number | ''>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (catFilter !== 'all' && p.categoryId !== catFilter) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (q) {
        const skuMatch = p.variants.some(
          (v) =>
            v.sku.toLowerCase().includes(q) ||
            (v.colour ?? '').toLowerCase().includes(q) ||
            (v.size ?? '').toLowerCase().includes(q)
        );
        const hay = `${p.name} ${p.code} ${p.brand} ${p.categoryName}`.toLowerCase();
        if (!hay.includes(q) && !skuMatch) return false;
      }
      return true;
    });
  }, [products, catFilter, statusFilter, search]);

  const detailProduct = useMemo(
    () => products.find((p) => p.id === detailProductId) ?? null,
    [products, detailProductId]
  );

  const activeCategories = useMemo(
    () => categories.filter((c) => c.status === 'Active'),
    [categories]
  );

  const selectableCategories = useMemo(() => {
    if (isNew || !draft?.categoryId) return activeCategories;
    const currentCat = categories.find((c) => c.id === draft.categoryId);
    if (currentCat && currentCat.status !== 'Active') {
      return [...activeCategories, currentCat];
    }
    return activeCategories;
  }, [activeCategories, categories, isNew, draft?.categoryId]);

  const draftCategoryAttributes = useMemo(() => {
    if (!draft?.categoryId) return [];
    const excluded = new Set(['occasion', 'rise', 'design']);
    const designOptions = allAttributes
      .filter((a) => a.active && a.name.trim().toLowerCase() === 'design')
      .flatMap((a) => a.options);

    const mergeDesignIntoPattern = (attr: ProductAttributeDef): ProductAttributeDef => {
      if (attr.name.trim().toLowerCase() !== 'pattern' || designOptions.length === 0) {
        return attr;
      }
      const seenOpts = new Set(attr.options.map((o) => o.trim().toLowerCase()));
      const merged = [...attr.options];
      for (const opt of designOptions) {
        const key = opt.trim().toLowerCase();
        if (key && !seenOpts.has(key)) {
          seenOpts.add(key);
          merged.push(opt);
        }
      }
      return { ...attr, options: merged };
    };

    const own = allAttributes
      .filter(
        (a) =>
          a.categoryId === draft.categoryId &&
          a.active &&
          !excluded.has(a.name.trim().toLowerCase())
      )
      .map(mergeDesignIntoPattern);
    const seen = new Set(own.map((a) => a.name.toLowerCase()));
    const shared: ProductAttributeDef[] = [];
    for (const a of allAttributes) {
      if (!a.active) continue;
      const key = a.name.trim().toLowerCase();
      if (excluded.has(key)) continue;
      if (!seen.has(key)) {
        seen.add(key);
        shared.push(mergeDesignIntoPattern(a));
      }
    }
    return [...own, ...shared];
  }, [allAttributes, draft?.categoryId]);

  if (!tenant) return null;

  if (!canViewCatalogue) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Product Catalogue' }]}
          title="Product Catalogue"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Catalogue Restricted"
              description="Your role does not permit viewing products."
              action={
                <Button size="sm" onClick={() => navigate('/dashboard')}>
                  Back to Dashboard
                </Button>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const fmt = (n: number) => formatTenantCurrency(tenant, n);
  const showCostPrice = canSeeSensitive('costPrice');
  const canEditCostPrice =
    user?.roleCategory === 'company_super_admin' ||
    user?.roleCategory === 'inventory_manager';
  const showMargins = canSeeSensitive('margins');
  const canCreate = can('product_catalogue', 'create');
  const canEdit = can('product_catalogue', 'edit');
  const canDelete = can('product_catalogue', 'delete');

  const makeBarcode = (seedIdx: number) =>
    `890${String(Math.floor(1000000000 + ((Date.now() + seedIdx * 97) % 8999999999))).slice(0, 10)}`;

  const makeVariantRow = (
    modelCode: string,
    colour: string,
    size: string,
    idx: number
  ): ProductVariant => {
    const cleanModel = (modelCode || 'PRD').replace(/[^a-zA-Z0-9-]/g, '').toUpperCase();
    const skuParts = [
      cleanModel,
      colour ? shortToken(colour, 3) : '',
      size ? size.replace(/\s+/g, '').toUpperCase() : '',
    ].filter(Boolean);
    const sku = skuParts.join('-');
    return {
      id: `${activeTenantId}-var-${Date.now().toString(36)}-${idx}-${Math.floor(Math.random() * 999)}`,
      sku,
      barcodeValue: makeBarcode(idx),
      qrCodeValue: `QR-${tenant.id.toUpperCase()}-${sku}`,
      colour: colour || undefined,
      size: size || undefined,
      mrp: defaultMrp === '' ? 0 : Number(defaultMrp),
      attributes: {
        ...(colour ? { Colour: colour } : {}),
        ...(size ? { Size: size } : {}),
      },
      sellingPrice: defaultSellingPrice === '' ? 0 : Number(defaultSellingPrice),
      costPrice: defaultCostPrice === '' ? 0 : Number(defaultCostPrice),
      stockOnHand: 0,
      status: 'Active',
    };
  };

  const handleCreateOrSelectCategory = async (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const existing = categories.find(
      (c) => c.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (existing) {
      if (draft) {
        setDraft({
          ...draft,
          categoryId: existing.id,
          attributes: {},
        });
      }
      setManualCategoryName('');
      setShowManualCategory(false);
      return;
    }
    const prefix =
      trimmed.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 3) || 'CAT';
    try {
      const created = await apiRequest<BackendCategoryPayload>('/catalog/categories', {
        method: 'POST',
        body: {
          name: trimmed,
          code: `CAT-${prefix}-${Date.now().toString(36).slice(-3).toUpperCase()}`,
          status: 'ACTIVE',
        },
      });
      const mapped = backendCategoryToFrontend(created);
      setCategories((prev) => [mapped, ...prev]);
      if (draft) {
        setDraft({
          ...draft,
          categoryId: mapped.id,
          categoryName: mapped.name,
          attributes: {},
        });
      }
      setManualCategoryName('');
      setShowManualCategory(false);
    } catch (err) {
      addToast({
        title: 'Could not add category',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  };

  const refreshStockLocations = () => {
    Promise.all([
      apiRequest<BackendWarehousePayload[]>('/warehouses').catch(() => null),
      apiRequest<BackendStorePayload[]>('/stores').catch(() => null),
    ]).then(([whRes, stRes]) => {
      if (whRes) setWarehouses(whRes.map(backendWarehouseToOrgWarehouse));
      if (stRes) setStores(stRes.map(backendStoreToOrgStore));
    });
  };

  const openCreate = () => {
    setShowManualCategory(false);
    setManualCategoryName('');
    setPendingImage(null);
    const cat = activeCategories[0];
    const nextModel = `SH-${1000 + products.length + 1}`;
    setIsNew(true);
    setFormError(null);
    setSelectedColours([]);
    setSelectedSizes([]);
    setColourSizeMatrix({});
    setQuickColour(PRESET_COLOURS[0]);
    setQuickSize('');
    setSizeScale('standard');
    setCustomColourInput('');
    setCustomSizeInput('');
    setDefaultMrp('');
    setDefaultSellingPrice('');
    setDefaultCostPrice('');
    setOpeningWarehouseId('');
    setOpeningStockByVariant({});
    setOpeningReorderByVariant({});
    setBulkOpeningStock('');
    setBulkReorderLevel('');
    refreshStockLocations();
    setDraft({
      id: `${activeTenantId}-prd-${Date.now().toString(36)}`,
      code: nextModel,
      name: '',
      imageUrl: undefined,
      description: '',
      categoryId: cat?.id ?? '',
      categoryName: cat?.name ?? 'Apparel',
      brand: '',
      supplier: '',
      unit: 'Piece',
      taxPercent: tenant.currency === 'INR' ? 5 : 8.875,
      status: 'Active',
      attributes: {},
      variants: [],
    });
    setEditorOpen(true);
  };

  const openEdit = (p: ProductRecord) => {
    setIsNew(false);
    setFormError(null);
    setPendingImage(null);
    const cols = Array.from(
      new Set(
        p.variants
          .map((v) => v.colour ?? v.attributes.Colour ?? '')
          .filter(Boolean)
      )
    );
    const szs = Array.from(
      new Set(
        p.variants
          .map((v) => v.size ?? v.attributes.Size ?? '')
          .filter(Boolean)
      )
    );
    const firstVar = p.variants[0];
    const usesNumeric = szs.some((s) => NUMERIC_SIZES.includes(s));
    const initialMatrix: Record<string, string[]> = {};
    cols.forEach((col) => {
      initialMatrix[col] = Array.from(
        new Set(
          p.variants
            .filter((v) => (v.colour ?? v.attributes.Colour ?? '') === col)
            .map((v) => v.size ?? v.attributes.Size ?? '')
            .filter(Boolean)
        )
      );
    });
    setSelectedColours(cols);
    setSelectedSizes(szs);
    setColourSizeMatrix(initialMatrix);
    setQuickColour(cols[0] ?? PRESET_COLOURS[0]);
    setQuickSize(szs[0] ?? '');
    setSizeScale(usesNumeric ? 'numeric' : 'standard');
    setCustomColourInput('');
    setCustomSizeInput('');
    setDefaultMrp(firstVar?.mrp ?? firstVar?.sellingPrice ?? '');
    setDefaultSellingPrice(firstVar?.sellingPrice ?? '');
    setDefaultCostPrice(firstVar?.costPrice ?? '');
    setOpeningWarehouseId('');
    setOpeningStockByVariant({});
    setOpeningReorderByVariant({});
    setBulkOpeningStock('');
    setBulkReorderLevel('');
    refreshStockLocations();
    const cloned = JSON.parse(JSON.stringify(p)) as ProductRecord;
    if (!cloned.attributes && firstVar?.attributes) {
      const inherited: Record<string, string> = {};
      Object.entries(firstVar.attributes).forEach(([k, v]) => {
        if (k !== 'Colour' && k !== 'Size' && v) inherited[k] = v;
      });
      cloned.attributes = inherited;
    }
    setDraft(cloned);
    setEditorOpen(true);
  };

  const handleApplyBasePrices = () => {
    if (!draft || draft.variants.length === 0) return;
    setDraft({
      ...draft,
      variants: draft.variants.map((v) => ({
        ...v,
        mrp: defaultMrp === '' ? v.mrp : Number(defaultMrp),
        sellingPrice: defaultSellingPrice === '' ? v.sellingPrice : Number(defaultSellingPrice),
        costPrice:
          showCostPrice && defaultCostPrice !== '' ? Number(defaultCostPrice) : v.costPrice,
      })),
    });
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !draft) return;
    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setFormError('Product image must be JPG, PNG, or WebP format.');
      return;
    }
    setFormError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result;
        setPendingImage({
          fileName: file.name,
          mimeType: file.type,
          dataBase64: dataUrl,
        });
        setDraft((curr) => (curr ? { ...curr, imageUrl: dataUrl } : curr));
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const toggleColour = (col: string) => {
    if (selectedColours.includes(col)) {
      setSelectedColours(selectedColours.filter((item) => item !== col));
      setColourSizeMatrix((prev) => {
        const next = { ...prev };
        delete next[col];
        return next;
      });
    } else {
      setSelectedColours([...selectedColours, col]);
      setColourSizeMatrix((prev) => ({
        ...prev,
        [col]: [...selectedSizes],
      }));
    }
  };

  const toggleSize = (sz: string) => {
    if (selectedSizes.includes(sz)) {
      setSelectedSizes(selectedSizes.filter((item) => item !== sz));
      setColourSizeMatrix((prev) => {
        const next: Record<string, string[]> = {};
        Object.entries(prev).forEach(([col, sizes]) => {
          next[col] = sizes.filter((s) => s !== sz);
        });
        return next;
      });
    } else {
      setSelectedSizes([...selectedSizes, sz]);
      setColourSizeMatrix((prev) => {
        const next: Record<string, string[]> = { ...prev };
        selectedColours.forEach((col) => {
          const existing = next[col] ?? [];
          next[col] = existing.includes(sz) ? existing : [...existing, sz];
        });
        return next;
      });
    }
  };

  const toggleMatrixCell = (col: string, sz: string) => {
    setColourSizeMatrix((prev) => {
      const current = prev[col] ?? [];
      const nextSizes = current.includes(sz)
        ? current.filter((s) => s !== sz)
        : [...current, sz];
      return { ...prev, [col]: nextSizes };
    });
  };

  const toggleMatrixRowAll = (col: string) => {
    setColourSizeMatrix((prev) => {
      const current = prev[col] ?? [];
      const allSelected = selectedSizes.every((s) => current.includes(s));
      return { ...prev, [col]: allSelected ? [] : [...selectedSizes] };
    });
  };

  const matrixCombinationCount = useMemo(() => {
    if (selectedColours.length > 0 && selectedSizes.length > 0) {
      return selectedColours.reduce(
        (sum, col) =>
          sum + (colourSizeMatrix[col]?.filter((s) => selectedSizes.includes(s)).length ?? 0),
        0
      );
    }
    if (selectedColours.length > 0) return selectedColours.length;
    if (selectedSizes.length > 0) return selectedSizes.length;
    return 0;
  }, [selectedColours, selectedSizes, colourSizeMatrix]);

  const addCustomColour = () => {
    const val = customColourInput.trim();
    if (!val) return;
    if (!selectedColours.some((c) => c.toLowerCase() === val.toLowerCase())) {
      setSelectedColours([...selectedColours, val]);
      setColourSizeMatrix((prev) => ({ ...prev, [val]: [...selectedSizes] }));
    }
    setCustomColourInput('');
  };

  const addCustomSize = () => {
    const val = customSizeInput.trim().toUpperCase();
    if (!val) return;
    if (!selectedSizes.some((s) => s.toLowerCase() === val.toLowerCase())) {
      setSelectedSizes([...selectedSizes, val]);
      setColourSizeMatrix((prev) => {
        const next = { ...prev };
        selectedColours.forEach((col) => {
          const existing = next[col] ?? [];
          next[col] = existing.includes(val) ? existing : [...existing, val];
        });
        return next;
      });
    }
    setCustomSizeInput('');
  };

  const appendUniqueVariant = (
    existingVariants: ProductVariant[],
    productCode: string,
    colour: string,
    size: string
  ): ProductVariant | null => {
    const alreadyExists = existingVariants.some(
      (v) =>
        (v.colour ?? v.attributes.Colour ?? '').toLowerCase() === colour.toLowerCase() &&
        (v.size ?? v.attributes.Size ?? '').toLowerCase() === size.toLowerCase()
    );
    if (alreadyExists) return null;

    const usedSkus = new Set(existingVariants.map((v) => v.sku.toUpperCase()));
    const row = makeVariantRow(productCode, colour, size, existingVariants.length + 1);
    let uniqueSku = row.sku;
    let suffix = 2;
    while (usedSkus.has(uniqueSku.toUpperCase())) {
      uniqueSku = `${row.sku}-${suffix}`;
      suffix += 1;
    }
    return {
      ...row,
      sku: uniqueSku,
      qrCodeValue: `QR-${tenant.id.toUpperCase()}-${uniqueSku}`,
    };
  };

  const handleGenerateCombinations = () => {
    if (!draft) return;
    if (selectedColours.length === 0 && selectedSizes.length === 0) {
      setFormError('Select at least one colour (sizes are optional) to generate variants.');
      return;
    }
    if (selectedColours.length > 0 && selectedSizes.length > 0 && matrixCombinationCount === 0) {
      setFormError('Select at least one size in the availability matrix to generate variants.');
      return;
    }
    setFormError(null);

    const nextList = [...draft.variants];
    let addedCount = 0;

    if (selectedColours.length > 0 && selectedSizes.length === 0) {
      selectedColours.forEach((colour) => {
        const created = appendUniqueVariant(nextList, draft.code, colour, '');
        if (created) {
          nextList.push(created);
          addedCount += 1;
        }
      });
    } else if (selectedColours.length === 0 && selectedSizes.length > 0) {
      selectedSizes.forEach((size) => {
        const created = appendUniqueVariant(nextList, draft.code, '', size);
        if (created) {
          nextList.push(created);
          addedCount += 1;
        }
      });
    } else {
      selectedColours.forEach((colour) => {
        const allowedSizes = selectedSizes.filter((s) =>
          (colourSizeMatrix[colour] ?? []).includes(s)
        );
        allowedSizes.forEach((size) => {
          const created = appendUniqueVariant(nextList, draft.code, colour, size);
          if (created) {
            nextList.push(created);
            addedCount += 1;
          }
        });
      });
    }

    if (addedCount === 0) {
      setFormError('All selected variant combinations already exist in the variants table.');
      return;
    }

    setDraft({ ...draft, variants: nextList });
  };

  const handleAddSingleVariant = () => {
    if (!draft) return;
    const col = quickColour.trim();
    const sz = quickSize.trim();
    if (!col && !sz) {
      setFormError('Choose at least a colour or a size to add a single variant.');
      return;
    }
    const created = appendUniqueVariant(draft.variants, draft.code, col, sz);
    if (!created) {
      setFormError(`${[col, sz].filter(Boolean).join(' / ') || 'Variant'} already exists in the variants table.`);
      return;
    }
    setFormError(null);
    setDraft({ ...draft, variants: [...draft.variants, created] });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;

    const trimmedName = draft.name.trim();
    const trimmedCode = draft.code.trim().toUpperCase();
    if (!trimmedName) {
      setFormError('Product Name is required.');
      return;
    }
    if (!trimmedCode) {
      setFormError('Product Code / Model / Design Code is required.');
      return;
    }
    const duplicateCode = products.some(
      (p) => p.id !== draft.id && p.code.trim().toUpperCase() === trimmedCode
    );
    if (duplicateCode) {
      setFormError(`Model / Design Code "${trimmedCode}" already exists in ${tenant.name}.`);
      return;
    }
    if (!draft.categoryId) {
      setFormError('Category is required.');
      return;
    }
    const chosenCat = categories.find((c) => c.id === draft.categoryId);
    if (isNew && chosenCat && chosenCat.status !== 'Active') {
      setFormError(`Category "${chosenCat.name}" is inactive and cannot be selected for new products.`);
      return;
    }
    for (const attr of draftCategoryAttributes) {
      if (attr.required && !(draft.attributes?.[attr.name] ?? '').trim()) {
        setFormError(`${attr.name} is required for ${chosenCat?.name ?? 'this category'}.`);
        return;
      }
    }
    if (draft.variants.length === 0) {
      setFormError('Generate or add at least one Colour & Size variant.');
      return;
    }

    const seenSkus = new Set<string>();
    const otherTenantSkus = new Set(
      products
        .filter((p) => p.id !== draft.id)
        .flatMap((p) => p.variants.map((v) => v.sku.trim().toUpperCase()))
    );

    for (const v of draft.variants) {
      const sku = v.sku.trim().toUpperCase();
      if (!sku) {
        setFormError('Every variant row must have a unique SKU.');
        return;
      }
      if (seenSkus.has(sku) || otherTenantSkus.has(sku)) {
        setFormError(`Duplicate SKU "${sku}" detected. Each variant must have a unique SKU.`);
        return;
      }
      seenSkus.add(sku);
    }

    const fallbackBulkQty =
      bulkOpeningStock !== '' ? Math.max(0, Math.floor(Number(bulkOpeningStock))) : 0;
    const fallbackBulkReorder =
      bulkReorderLevel !== '' ? Math.max(0, Math.floor(Number(bulkReorderLevel))) : 20;

    const hasOpeningEntries = draft.variants.some((v) => {
      if (!isNew && existingSavedVariantIds.has(v.id)) return false;
      const effectiveQty =
        openingStockByVariant[v.id] !== undefined
          ? Number(openingStockByVariant[v.id])
          : fallbackBulkQty;
      return effectiveQty > 0;
    });
    if (hasOpeningEntries && !openingWarehouseId) {
      setFormError('Select a Stock Location (Warehouse or Store) for the entered opening stock.');
      return;
    }

    setFormError(null);
    setSaving(true);

    const statusMap: Record<ProductRecord['status'], string> = {
      Active: 'ACTIVE',
      Inactive: 'INACTIVE',
      Draft: 'DRAFT',
      Discontinued: 'DISCONTINUED',
    };

    const variantsPayload = draft.variants.map((v) => {
      const sku = v.sku.trim().toUpperCase();
      const colour = (v.colour ?? v.attributes.Colour ?? '').trim() || null;
      const size = (v.size ?? v.attributes.Size ?? '').trim() || null;
      const isSavedVariant = !isNew && existingSavedVariantIds.has(v.id);
      const openingQty = !isSavedVariant
        ? Math.max(
            0,
            Math.floor(
              openingStockByVariant[v.id] !== undefined
                ? Number(openingStockByVariant[v.id])
                : fallbackBulkQty
            )
          )
        : undefined;
      const reorderLevel = !isSavedVariant
        ? Math.max(
            0,
            Math.floor(
              openingReorderByVariant[v.id] !== undefined
                ? Number(openingReorderByVariant[v.id])
                : fallbackBulkReorder
            )
          )
        : undefined;

      return {
        ...(isSavedVariant ? { id: v.id } : {}),
        sku,
        barcode: v.barcodeValue.trim() || null,
        colour,
        size,
        attributes: v.attributes,
        mrp: v.mrp ?? v.sellingPrice,
        sellingPrice: Number(v.sellingPrice),
        ...(canEditCostPrice ? { purchasePrice: Number(v.costPrice || 0) } : {}),
        ...(reorderLevel !== undefined ? { reorderLevel } : {}),
        ...(openingQty !== undefined ? { openingStock: openingQty } : {}),
        status: v.status === 'Active' ? 'ACTIVE' : 'INACTIVE',
      };
    });

    const openingLocation = openingWarehouseId
      ? resolveLocationIds(openingWarehouseId, warehouses, stores)
      : null;

    try {
      if (isNew) {
        await apiRequest('/catalog/products', {
          method: 'POST',
          body: {
            name: trimmedName,
            code: trimmedCode,
            categoryId: draft.categoryId,
            brand: draft.brand.trim() || null,
            description: draft.description.trim() || null,
            baseUnit: draft.unit.trim() || 'Pcs',
            attributes: draft.attributes ?? {},
            status: statusMap[draft.status] ?? 'ACTIVE',
            openingLocation,
            ...(pendingImage ? { image: pendingImage } : {}),
            variants: variantsPayload,
          },
        });
        addToast({ title: `Product "${trimmedName}" created`, tone: 'success' });
      } else {
        await apiRequest(`/catalog/products/${draft.id}`, {
          method: 'PATCH',
          body: {
            name: trimmedName,
            code: trimmedCode,
            categoryId: draft.categoryId,
            brand: draft.brand.trim() || null,
            description: draft.description.trim() || null,
            baseUnit: draft.unit.trim() || 'Pcs',
            attributes: draft.attributes ?? {},
            status: statusMap[draft.status] ?? 'ACTIVE',
            openingLocation,
            variants: variantsPayload,
          },
        });
        if (pendingImage) {
          await apiRequest(`/catalog/products/${draft.id}/images`, {
            method: 'POST',
            body: { ...pendingImage, isPrimary: true },
          });
        }
        addToast({ title: `Product "${trimmedName}" updated`, tone: 'success' });
      }

      setPendingImage(null);
      setEditorOpen(false);
      await loadCatalogueData();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: tenant.name, to: '/dashboard' },
          { label: 'Products & Inventory' },
          { label: 'Product Catalogue' },
        ]}
        title="Product Catalogue & Variants"
        description={`Garment styles, model codes, colour-size variants, and pricing for ${tenant.name}.`}
        onNavigate={(to) => navigate(to)}
        actions={
          canCreate ? (
            <Button size="sm" onClick={openCreate}>
              <Plus className="w-3.5 h-3.5" />
              Add Product
            </Button>
          ) : undefined
        }
      />

      {/* Filter Bar */}
      <Card>
        <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product name, model code, colour, size, or SKU..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <SearchableSelect
              value={catFilter}
              onChange={setCatFilter}
              options={categories.map((c) => ({
                value: c.id,
                label: c.name,
                sublabel: c.code,
              }))}
              allLabel="All Categories"
              searchPlaceholder="Search categories..."
              ariaLabel="Filter by Category"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Products Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <CardContent className="p-8 text-center text-sm text-slate-500">
            Loading product catalogue...
          </CardContent>
        ) : filtered.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState
              icon={<Package className="w-6 h-6" />}
              title="No products match filters"
              description="Try another search query or add a new garment product."
            />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Code</th>
                  <th className="py-3 px-3">Product</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">Brand</th>
                  <th className="py-3 px-3">Variants</th>
                  <th className="py-3 px-3 text-right">Selling Price</th>
                  {showCostPrice && <th className="py-3 px-3 text-right">Cost Price</th>}
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((p) => {
                  const firstVar = p.variants[0];

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDetailProductId(p.id)}
                          className="flex items-center gap-2.5 text-left group"
                        >
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt={p.name}
                              className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0 bg-white"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 shrink-0">
                              <Package className="w-4 h-4" />
                            </div>
                          )}
                          <span className="font-mono text-[13px] font-semibold text-slate-800 group-hover:text-accent">
                            {p.code}
                          </span>
                        </button>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDetailProductId(p.id)}
                          className="font-semibold text-slate-900 hover:text-accent text-left"
                        >
                          {p.name}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-[13px] text-slate-700 whitespace-nowrap">
                        {p.categoryName}
                      </td>
                      <td className="py-3 px-3 text-[13px] text-slate-600 whitespace-nowrap">
                        {p.brand || 'House Label'}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDetailProductId(p.id)}
                          className="hover:opacity-85 transition-opacity"
                        >
                          <StatusPill tone="info" hideIcon>
                            {p.variants.length} Variant(s)
                          </StatusPill>
                        </button>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {firstVar ? fmt(firstVar.sellingPrice) : '—'}
                      </td>
                      {showCostPrice && (
                        <td className="py-3 px-3 text-right tabular-nums font-medium text-slate-700 whitespace-nowrap">
                          {firstVar ? fmt(firstVar.costPrice) : '—'}
                        </td>
                      )}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusPill tone={p.status === 'Active' ? 'success' : 'danger'}>
                          {p.status}
                        </StatusPill>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailProductId(p.id)}
                            title="View product & variants"
                            aria-label={`View ${p.name}`}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEdit(p)}
                              title={`Edit ${p.name}`}
                              aria-label={`Edit ${p.name}`}
                              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmProduct(p)}
                              title={`Delete ${p.name}`}
                              aria-label={`Delete ${p.name}`}
                              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-rose-600 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Product & Variants Detail Modal */}
      <Drawer
        open={Boolean(detailProduct)}
        onClose={() => setDetailProductId(null)}
        title={detailProduct?.name ?? ''}
        subtitle={
          detailProduct
            ? `${detailProduct.code} • ${detailProduct.categoryName}${detailProduct.brand ? ` • ${detailProduct.brand}` : ''}`
            : undefined
        }
        widthClass="max-w-3xl"
      >
        {detailProduct && (
          <div className="space-y-5 text-sm">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-4">
              {detailProduct.imageUrl ? (
                <img
                  src={detailProduct.imageUrl}
                  alt={detailProduct.name}
                  className="w-16 h-16 rounded-xl object-cover border border-slate-200 bg-white shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                  <Package className="w-6 h-6" />
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1">
                <div>
                  <p className="text-slate-500">Model Code</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5">
                    {detailProduct.code}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Category</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {detailProduct.categoryName}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Brand</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {detailProduct.brand || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Status</p>
                  <div className="mt-0.5">
                    <StatusPill tone={detailProduct.status === 'Active' ? 'success' : 'danger'}>
                      {detailProduct.status}
                    </StatusPill>
                  </div>
                </div>
              </div>
            </div>

            {detailProduct.description && (
              <p className="text-slate-600">{detailProduct.description}</p>
            )}

            <div className="space-y-2.5">
              <h4 className="font-bold text-slate-900">
                SKU Variants ({detailProduct.variants.length})
              </h4>
              <div className="border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                      <th className="py-2.5 px-3">Colour</th>
                      <th className="py-2.5 px-3">Size</th>
                      <th className="py-2.5 px-3">SKU</th>
                      <th className="py-2.5 px-3 text-right">MRP</th>
                      <th className="py-2.5 px-3 text-right">Selling</th>
                      {showCostPrice && <th className="py-2.5 px-3 text-right">Cost</th>}
                      {showCostPrice && showMargins && (
                        <th className="py-2.5 px-3 text-right">Margin</th>
                      )}
                      <th className="py-2.5 px-3 text-right">Avail. Stock</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Label</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detailProduct.variants.map((v) => {
                      const marginPct =
                        v.sellingPrice > 0
                          ? Math.round(((v.sellingPrice - v.costPrice) / v.sellingPrice) * 100)
                          : 0;
                      const availStock = stockBalances
                        .filter((b) => b.variantId === v.id)
                        .reduce((sum, b) => sum + computeAvailableStock(b), 0);
                      return (
                        <tr key={v.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-medium text-slate-900">
                            {v.colour ?? v.attributes.Colour ?? '—'}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-800">
                            {v.size ?? v.attributes.Size ?? '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                            {v.sku}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-slate-500">
                            {v.mrp ? fmt(v.mrp) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-slate-900">
                            {fmt(v.sellingPrice)}
                          </td>
                          {showCostPrice && (
                            <td className="py-2.5 px-3 text-right tabular-nums text-slate-700">
                              {fmt(v.costPrice)}
                            </td>
                          )}
                          {showCostPrice && showMargins && (
                            <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-emerald-700">
                              {marginPct}%
                            </td>
                          )}
                          <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-slate-900">
                            {availStock}
                          </td>
                          <td className="py-2.5 px-3">
                            <StatusPill
                              tone={v.status === 'Active' ? 'success' : 'neutral'}
                              hideIcon
                            >
                              {v.status}
                            </StatusPill>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {(() => {
                              const isLabelGenerated = labelHistory.some((h) => h.sku === v.sku);
                              if (!isLabelGenerated) {
                                return (
                                  <span
                                    title="Barcode is not generated"
                                    className="relative inline-flex group cursor-not-allowed"
                                  >
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      disabled
                                      aria-label="Barcode is not generated"
                                      className="pointer-events-none opacity-50"
                                    >
                                      <QrCode className="w-3.5 h-3.5" />
                                    </Button>
                                    <span
                                      role="tooltip"
                                      className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute right-0 bottom-full mb-1.5 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[11px] font-medium text-white shadow-sm z-20"
                                    >
                                      Barcode is not generated
                                    </span>
                                  </span>
                                );
                              }
                              return (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  title="View Scannable QR Label & Stock"
                                  onClick={() => {
                                    setLabelModalCtx({ product: detailProduct, variant: v });
                                  }}
                                >
                                  <QrCode className="w-3.5 h-3.5" />
                                </Button>
                              );
                            })()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* Garment Product + Colour & Size Variant Builder Modal */}
      <Drawer
        open={editorOpen && Boolean(draft)}
        onClose={() => setEditorOpen(false)}
        title={isNew ? 'Add Garment Product' : `Edit ${draft?.name || 'Product'}`}
        subtitle="Configure core garment details, product image, and Colour × Size SKU variants"
        widthClass="max-w-4xl"
        footer={(requestClose) => (
          <>
            <Button type="button" variant="outline" onClick={requestClose}>
              Cancel
            </Button>
            <Button type="submit" form="garment-product-form" disabled={saving}>
              <Check className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : isNew ? 'Create Product' : 'Save Product'}
            </Button>
          </>
        )}
      >
        {draft && (
          <form
            id="garment-product-form"
            onSubmit={handleSave}
            noValidate
            className="space-y-6 text-sm"
          >
            {formError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium"
              >
                {formError}
              </div>
            )}

            {/* 1. Basic Information */}
            <div className="space-y-3.5">
              <h3 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500">
                Basic Information
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                {/* Product Image Upload + Preview */}
                <div className="md:col-span-4 space-y-2">
                  <label className="block font-semibold text-slate-700">
                    Product Image
                  </label>
                  <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col items-center gap-2.5 text-center">
                    {draft.imageUrl ? (
                      <img
                        src={draft.imageUrl}
                        alt="Product preview"
                        className="w-28 h-28 rounded-xl object-cover border border-slate-200 bg-white"
                      />
                    ) : (
                      <div className="w-28 h-28 rounded-xl border-2 border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-slate-400">
                        <ImagePlus className="w-6 h-6 mb-1" />
                        <span className="text-[11px]">JPG, PNG, WebP</span>
                      </div>
                    )}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {draft.imageUrl ? 'Replace' : 'Upload Image'}
                      </Button>
                      {draft.imageUrl && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                          setPendingImage(null);
                          setDraft({ ...draft, imageUrl: undefined });
                        }}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Core Garment Fields */}
                <div className="md:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Product Name <span className="text-rose-600">*</span>
                    </label>
                    <input
                      required
                      type="text"
                      placeholder="e.g. Men's Casual Shirt"
                      value={draft.name}
                      onChange={(e) => {
                        setDraft({ ...draft, name: e.target.value });
                        if (formError) setFormError(null);
                      }}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Product Code / Model / Design Code <span className="text-rose-600">*</span>
                    </label>
                    <input
                      required
                      type="text"
                      placeholder="e.g. SH-1001"
                      value={draft.code}
                      onChange={(e) => {
                        setDraft({ ...draft, code: e.target.value.toUpperCase() });
                        if (formError) setFormError(null);
                      }}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono uppercase"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block font-semibold text-slate-700">
                        Category <span className="text-rose-600">*</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setShowManualCategory((v) => !v);
                          setManualCategoryName('');
                        }}
                        className="text-xs font-semibold text-accent hover:underline"
                      >
                        {showManualCategory ? 'Cancel' : '+ Add New'}
                      </button>
                    </div>
                    <SearchableSelect
                      value={draft.categoryId}
                      onChange={(val) =>
                        setDraft({
                          ...draft,
                          categoryId: val,
                          attributes: {},
                        })
                      }
                      options={selectableCategories.map((c) => ({
                        value: c.id,
                        label: c.name,
                        sublabel: c.status !== 'Active' ? `${c.code} • Inactive` : c.code,
                      }))}
                      allLabel="Select Category"
                      searchPlaceholder="Search or type new category..."
                      ariaLabel="Select or Add Category"
                      fullWidth
                      includeAllOption={false}
                      createLabelPrefix="Add category"
                      onCreateOption={handleCreateOrSelectCategory}
                    />
                    {showManualCategory && (
                      <div className="mt-2 flex items-center gap-2">
                        <input
                          type="text"
                          value={manualCategoryName}
                          onChange={(e) => setManualCategoryName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleCreateOrSelectCategory(manualCategoryName);
                            }
                          }}
                          placeholder="Enter new category name..."
                          className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white focus:outline-none focus:border-accent"
                        />
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleCreateOrSelectCategory(manualCategoryName)}
                          disabled={!manualCategoryName.trim()}
                        >
                          Add
                        </Button>
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Brand (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. UrbanWeave"
                      value={draft.brand}
                      onChange={(e) => setDraft({ ...draft, brand: e.target.value })}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Status</label>
                    <select
                      value={draft.status === 'Active' ? 'Active' : 'Inactive'}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          status: e.target.value as 'Active' | 'Inactive',
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                    >
                      <option value="Active">Active</option>
                      <option value="Inactive">Inactive</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Description (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="Fabric, fit, or garment notes..."
                      value={draft.description}
                      onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Category-Specific Optional Attributes */}
            {draftCategoryAttributes.length > 0 && (
              <div className="space-y-2.5 pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500">
                    Category Attributes
                  </h3>
                  <span className="text-xs text-slate-500">
                    Configured for {categories.find((c) => c.id === draft.categoryId)?.name ?? 'selected category'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {draftCategoryAttributes.map((attr) => {
                    const currentVal = draft.attributes?.[attr.name] ?? '';
                    const setAttrVal = (val: string) => {
                      setDraft({
                        ...draft,
                        attributes: {
                          ...(draft.attributes ?? {}),
                          [attr.name]: val,
                        },
                      });
                      if (formError) setFormError(null);
                    };
                    const dropdownOptions =
                      attr.type === 'dropdown' && currentVal && !attr.options.includes(currentVal)
                        ? [...attr.options, currentVal]
                        : attr.options;

                        const handleAddAttrOption = async (rawVal: string) => {
                          const trimmed = rawVal.trim();
                          if (!trimmed || !draft) return;
                          const targetAttr = allAttributes.find(
                            (a) =>
                              a.categoryId === draft.categoryId &&
                              a.name.toLowerCase() === attr.name.toLowerCase()
                          );
                          try {
                            if (targetAttr) {
                              if (
                                !targetAttr.options.some(
                                  (o) => o.toLowerCase() === trimmed.toLowerCase()
                                )
                              ) {
                                await apiRequest(`/catalog/attributes/${targetAttr.id}/values`, {
                                  method: 'POST',
                                  body: { value: trimmed },
                                });
                                setAllAttributes((prev) =>
                                  prev.map((a) =>
                                    a.id === targetAttr.id
                                      ? { ...a, options: [...a.options, trimmed] }
                                      : a
                                  )
                                );
                              }
                            } else {
                              const created = await apiRequest<BackendAttributePayload>(
                                '/catalog/attributes',
                                {
                                  method: 'POST',
                                  body: {
                                    name: attr.name,
                                    categoryId: draft.categoryId,
                                    attributeType: attr.type === 'number' ? 'NUMBER' : attr.type === 'text' ? 'TEXT' : 'SELECT',
                                    values: Array.from(new Set([...attr.options, trimmed])),
                                  },
                                }
                              );
                              setAllAttributes((prev) => [
                                backendAttributeToFrontend(created),
                                ...prev,
                              ]);
                            }
                            setAttrVal(trimmed);
                            setManualAttrKey(null);
                            setManualAttrVal('');
                          } catch (err) {
                            addToast({
                              title: 'Could not add attribute value',
                              description:
                                err instanceof ApiError ? err.message : 'Unexpected server error',
                              tone: 'error',
                            });
                          }
                        };

                        return (
                          <div key={attr.id}>
                            <div className="flex items-center justify-between mb-1">
                              <label className="block font-semibold text-slate-700">
                                {attr.name}
                                {attr.required && <span className="text-rose-600"> *</span>}
                              </label>
                              {attr.type === 'dropdown' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setManualAttrKey(
                                      manualAttrKey === attr.name ? null : attr.name
                                    );
                                    setManualAttrVal('');
                                  }}
                                  className="text-xs font-semibold text-accent hover:underline"
                                >
                                  {manualAttrKey === attr.name ? 'Cancel' : '+ Add New'}
                                </button>
                              )}
                            </div>
                            {attr.type === 'dropdown' ? (
                              <>
                                <SearchableSelect
                                  value={currentVal}
                                  onChange={setAttrVal}
                                  options={dropdownOptions.map((opt) => ({
                                    value: opt,
                                    label: opt,
                                  }))}
                                  allLabel={`Select ${attr.name}...`}
                                  searchPlaceholder={`Search or add ${attr.name.toLowerCase()}...`}
                                  ariaLabel={`Select ${attr.name}`}
                                  fullWidth
                                  includeAllOption={false}
                                  createLabelPrefix="Add"
                                  onCreateOption={handleAddAttrOption}
                                />
                                {manualAttrKey === attr.name && (
                                  <div className="mt-1.5 flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      value={manualAttrVal}
                                      onChange={(e) => setManualAttrVal(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          handleAddAttrOption(manualAttrVal);
                                        }
                                      }}
                                      placeholder={`Enter ${attr.name.toLowerCase()}...`}
                                      className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white focus:outline-none focus:border-accent"
                                    />
                                    <Button
                                      type="button"
                                      size="sm"
                                      onClick={() => handleAddAttrOption(manualAttrVal)}
                                      disabled={!manualAttrVal.trim()}
                                    >
                                      Add
                                    </Button>
                                  </div>
                                )}
                              </>
                            ) : (
                              <input
                                type={attr.type === 'number' ? 'number' : 'text'}
                                value={currentVal}
                                onChange={(e) => setAttrVal(e.target.value)}
                                placeholder={`Enter ${attr.name.toLowerCase()}...`}
                                className="w-full h-9 px-3 rounded-lg border border-slate-200"
                              />
                            )}
                          </div>
                        );
                  })}
                </div>
              </div>
            )}

            {/* Base Product Pricing (optional bulk fill for generated variants) */}
            <div className="space-y-2.5 pt-3 border-t border-slate-100">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500">
                  Base Pricing
                </h3>
                <span className="text-xs text-slate-500">
                  Applied to generated variants; editable per SKU below.
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    MRP ({tenant.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    placeholder={tenant.currency === 'INR' ? 'e.g. 1499' : 'e.g. 55'}
                    value={defaultMrp}
                    onChange={(e) =>
                      setDefaultMrp(e.target.value === '' ? '' : Number(e.target.value))
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Selling Price ({tenant.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    placeholder={tenant.currency === 'INR' ? 'e.g. 1199' : 'e.g. 42'}
                    value={defaultSellingPrice}
                    onChange={(e) =>
                      setDefaultSellingPrice(
                        e.target.value === '' ? '' : Number(e.target.value)
                      )
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm tabular-nums"
                  />
                </div>
                {showCostPrice && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Cost Price ({tenant.currency})
                    </label>
                    <input
                      type="number"
                      min={0}
                      placeholder={tenant.currency === 'INR' ? 'e.g. 650' : 'e.g. 21'}
                      value={defaultCostPrice}
                      onChange={(e) =>
                        setDefaultCostPrice(
                          e.target.value === '' ? '' : Number(e.target.value)
                        )
                      }
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm tabular-nums"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* 2. Compact 2-Column Colour & Size Variant Builder */}
            <div className="space-y-4 pt-3 border-t border-slate-200">
              <div>
                <h3 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500">
                  Colour & Size Variants
                </h3>
                <p className="text-[13px] text-slate-600 mt-0.5">
                  Pick applicable colours and sizes, generate SKU combinations, and optionally enter opening stock (recorded automatically in Inventory).
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/50 overflow-hidden">
                <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                  {/* Left Column: Colours */}
                  <div className="p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 text-[13.5px]">
                        Colours
                      </span>
                      <span className="text-xs font-medium text-slate-500">
                        {selectedColours.length} selected
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {Array.from(new Set([...PRESET_COLOURS, ...selectedColours])).map((col) => {
                        const active = selectedColours.includes(col);
                        const swatch = COLOUR_SWATCHES[col] ?? '#94A3B8';
                        return (
                          <button
                            key={col}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleColour(col)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                              active
                                ? 'bg-accent text-white border-accent shadow-2xs'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-black/15 shrink-0"
                              style={{ backgroundColor: swatch }}
                            />
                            {col}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={customColourInput}
                        onChange={(e) => setCustomColourInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addCustomColour();
                          }
                        }}
                        placeholder="Custom colour (e.g. Mustard)..."
                        className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={addCustomColour}
                        className="shrink-0 whitespace-nowrap"
                      >
                        <Plus className="w-3 h-3" /> Add
                      </Button>
                    </div>
                  </div>

                  {/* Right Column: Sizes with Scale Toggle */}
                  <div className="p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 text-[13.5px]">
                        Sizes <span className="text-[11px] font-normal text-slate-500">(Optional)</span>
                      </span>
                      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11.5px]">
                        <button
                          type="button"
                          onClick={() => setSizeScale('standard')}
                          className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
                            sizeScale === 'standard'
                              ? 'bg-accent text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Standard
                        </button>
                        <button
                          type="button"
                          onClick={() => setSizeScale('numeric')}
                          className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
                            sizeScale === 'numeric'
                              ? 'bg-accent text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Numeric
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {Array.from(
                        new Set([
                          ...(sizeScale === 'standard' ? STANDARD_SIZES : NUMERIC_SIZES),
                          ...selectedSizes,
                        ])
                      ).map((sz) => {
                        const active = selectedSizes.includes(sz);
                        return (
                          <button
                            key={sz}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleSize(sz)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                              active
                                ? 'bg-accent text-white border-accent shadow-2xs'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {active && <Check className="w-3 h-3" />}
                            {sz}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={customSizeInput}
                        onChange={(e) => setCustomSizeInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addCustomSize();
                          }
                        }}
                        placeholder="Custom size (e.g. 40, Free)..."
                        className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={addCustomSize}
                        className="shrink-0 whitespace-nowrap"
                      >
                        <Plus className="w-3 h-3" /> Add
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Size Availability Matrix per Colour (supports uneven size runs) */}
                {selectedColours.length > 0 && selectedSizes.length > 0 && (
                  <div className="px-4 py-3 border-t border-slate-200 bg-white/80 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800">
                        Size Availability by Colour
                      </span>
                      <span className="text-[11.5px] text-slate-500">
                        Uncheck sizes not offered in a specific colour
                      </span>
                    </div>
                    <div className="space-y-1.5 max-h-[140px] overflow-y-auto pr-1">
                      {selectedColours.map((col) => {
                        const checkedSizes = colourSizeMatrix[col] ?? [];
                        const allChecked = selectedSizes.every((s) => checkedSizes.includes(s));
                        const swatch = COLOUR_SWATCHES[col] ?? '#94A3B8';
                        return (
                          <div
                            key={col}
                            className="flex flex-wrap items-center gap-2 py-1 px-2.5 rounded-lg bg-slate-50/80 border border-slate-200/80"
                          >
                            <div className="flex items-center gap-1.5 min-w-[110px]">
                              <span
                                className="w-2.5 h-2.5 rounded-full border border-black/15 shrink-0"
                                style={{ backgroundColor: swatch }}
                              />
                              <span className="text-xs font-semibold text-slate-800 truncate">
                                {col}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 flex-1">
                              {selectedSizes.map((sz) => {
                                const checked = checkedSizes.includes(sz);
                                return (
                                  <button
                                    key={`${col}-${sz}`}
                                    type="button"
                                    aria-pressed={checked}
                                    onClick={() => toggleMatrixCell(col, sz)}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-medium border transition-colors ${
                                      checked
                                        ? 'bg-accent/10 text-accent-fg border-accent/40'
                                        : 'bg-white text-slate-400 border-slate-200 line-through hover:text-slate-600'
                                    }`}
                                  >
                                    {checked && <Check className="w-2.5 h-2.5" />}
                                    {sz}
                                  </button>
                                );
                              })}
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleMatrixRowAll(col)}
                              className="text-[11px] font-semibold text-slate-500 hover:text-accent-fg shrink-0"
                            >
                              {allChecked ? 'Clear' : 'All'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Builder Footer Action Bar */}
                <div className="px-4 py-2.5 border-t border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <span className="text-[13px] text-slate-600">
                    <strong className="text-slate-900">
                      {selectedColours.length} colour{selectedColours.length === 1 ? '' : 's'} ·{' '}
                      {selectedSizes.length} size{selectedSizes.length === 1 ? '' : 's'}{' '}
                      <span className="font-normal text-slate-500">(optional)</span>
                    </strong>{' '}
                    →{' '}
                    <strong className="text-accent-fg">
                      {matrixCombinationCount} variant
                      {matrixCombinationCount === 1 ? '' : 's'}
                    </strong>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleGenerateCombinations}
                    className="shrink-0 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Generate Variants
                  </Button>
                </div>
              </div>

              {/* Generated Variants Table + Quick Add Single Variant */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[13px] font-semibold text-slate-800">
                    Generated Variants ({draft.variants.length})
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                      <select
                        aria-label="Quick add colour"
                        value={quickColour}
                        onChange={(e) => setQuickColour(e.target.value)}
                        className="h-6 bg-transparent text-xs font-medium text-slate-700 focus:outline-none"
                      >
                        <option value="">No Colour</option>
                        {Array.from(
                          new Set([
                            ...PRESET_COLOURS,
                            ...selectedColours,
                            ...draft.variants.map((v) => v.colour ?? '').filter(Boolean),
                          ])
                        ).map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <span className="text-slate-300 text-xs">/</span>
                      <select
                        aria-label="Quick add size"
                        value={quickSize}
                        onChange={(e) => setQuickSize(e.target.value)}
                        className="h-6 bg-transparent text-xs font-medium text-slate-700 focus:outline-none"
                      >
                        <option value="">No Size</option>
                        {Array.from(
                          new Set([
                            ...STANDARD_SIZES,
                            ...NUMERIC_SIZES,
                            ...selectedSizes,
                            ...draft.variants.map((v) => v.size ?? '').filter(Boolean),
                          ])
                        ).map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleAddSingleVariant}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11.5px] font-semibold text-slate-700 hover:border-accent hover:text-accent-fg transition-colors"
                      >
                        <Plus className="w-3 h-3" /> Add Single
                      </button>
                    </div>
                    {draft.variants.length > 0 &&
                      (defaultMrp !== '' ||
                        defaultSellingPrice !== '' ||
                        (showCostPrice && defaultCostPrice !== '')) && (
                        <button
                          type="button"
                          onClick={handleApplyBasePrices}
                          className="text-xs font-semibold text-accent-fg hover:underline"
                        >
                          Apply Base Prices to All
                        </button>
                      )}
                  </div>
                </div>

                {draft.variants.length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-slate-300 text-center text-slate-500 text-xs">
                    Select colours (sizes are optional) above, then click <strong>Generate Variants</strong> to create sellable SKUs.
                  </div>
                ) : (
                  <>
                    {(isNew || draft.variants.some((v) => !existingSavedVariantIds.has(v.id))) && (
                        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-slate-700">
                              Stock Location (Warehouse / Store):
                            </span>
                            <select
                              aria-label="Opening Stock Location"
                              value={openingWarehouseId}
                              onChange={(e) => setOpeningWarehouseId(e.target.value)}
                              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-800 font-medium"
                            >
                              <option value="">Select Warehouse or Store...</option>
                              {activeWarehouses.length > 0 && (
                                <optgroup label="Warehouses">
                                  {activeWarehouses.map((w) => (
                                    <option key={w.id} value={w.id}>
                                      {w.name} ({w.code})
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              {activeStores.length > 0 && (
                                <optgroup label="Stores">
                                  {activeStores.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.name} ({s.code})
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </select>
                            {openingLocations.length === 0 && (
                              <span className="text-[11px] text-amber-700">
                                No active warehouses or stores found in Locations.
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-slate-600 font-medium">Default Qty:</span>
                            <input
                              type="number"
                              min={0}
                              placeholder="0"
                              value={bulkOpeningStock}
                              onChange={(e) =>
                                setBulkOpeningStock(
                                  e.target.value === '' ? '' : Math.max(0, Number(e.target.value))
                                )
                              }
                              className="w-16 h-8 px-2 rounded-lg border border-slate-200 bg-white tabular-nums"
                            />
                            <span className="text-slate-600 font-medium">Min Level:</span>
                            <input
                              type="number"
                              min={0}
                              placeholder="20"
                              value={bulkReorderLevel}
                              onChange={(e) =>
                                setBulkReorderLevel(
                                  e.target.value === '' ? '' : Math.max(0, Number(e.target.value))
                                )
                              }
                              className="w-16 h-8 px-2 rounded-lg border border-slate-200 bg-white tabular-nums"
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={bulkOpeningStock === '' && bulkReorderLevel === ''}
                              onClick={() => {
                                const nextQty = { ...openingStockByVariant };
                                const nextReorder = { ...openingReorderByVariant };
                                draft.variants.forEach((v) => {
                                  if (isNew || !existingSavedVariantIds.has(v.id)) {
                                    if (bulkOpeningStock !== '') {
                                      nextQty[v.id] = Math.max(0, Math.floor(Number(bulkOpeningStock)));
                                    }
                                    if (bulkReorderLevel !== '') {
                                      nextReorder[v.id] = Math.max(0, Math.floor(Number(bulkReorderLevel)));
                                    }
                                  }
                                });
                                setOpeningStockByVariant(nextQty);
                                setOpeningReorderByVariant(nextReorder);
                              }}
                            >
                              Apply to All
                            </Button>
                          </div>
                        </div>
                      )}
                    <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-[260px] overflow-y-auto bg-white">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                          <tr>
                            <th className="py-2.5 px-3">Colour</th>
                            <th className="py-2.5 px-3">Size</th>
                            <th className="py-2.5 px-3 min-w-[160px]">Variant SKU *</th>
                            <th className="py-2.5 px-3 w-28">MRP</th>
                            <th className="py-2.5 px-3 w-28">Selling Price</th>
                            {showCostPrice && <th className="py-2.5 px-3 w-28">Cost Price</th>}
                            {(isNew || draft.variants.some((v) => !existingSavedVariantIds.has(v.id))) && (
                              <>
                                <th className="py-2.5 px-3 w-28">Opening Stock</th>
                                <th className="py-2.5 px-3 w-28">Min / Reorder</th>
                              </>
                            )}
                            <th className="py-2.5 px-3 text-right w-20">Action</th>
                          </tr>
                        </thead>
                      <tbody className="divide-y divide-slate-100">
                        {draft.variants.map((v, vIdx) => {
                          const colName = v.colour ?? v.attributes.Colour ?? '—';
                          const swatch = COLOUR_SWATCHES[colName] ?? '#94A3B8';
                          return (
                            <tr key={v.id} className="hover:bg-slate-50/60">
                              <td className="py-2 px-3 font-medium text-slate-900 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full border border-black/15 shrink-0"
                                    style={{ backgroundColor: swatch }}
                                  />
                                  {colName}
                                </span>
                              </td>
                              <td className="py-2 px-3 font-semibold text-slate-800 whitespace-nowrap">
                                {v.size ?? v.attributes.Size ?? '—'}
                              </td>
                              <td className="py-2 px-3">
                                <input
                                  type="text"
                                  required
                                  value={v.sku}
                                  onChange={(e) => {
                                    const sku = e.target.value.toUpperCase();
                                    const next = [...draft.variants];
                                    next[vIdx] = {
                                      ...v,
                                      sku,
                                      qrCodeValue: `QR-${tenant.id.toUpperCase()}-${sku}`,
                                    };
                                    setDraft({ ...draft, variants: next });
                                  }}
                                  className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white font-mono uppercase"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <input
                                  type="number"
                                  min={0}
                                  value={v.mrp ?? v.sellingPrice}
                                  onChange={(e) => {
                                    const next = [...draft.variants];
                                    next[vIdx] = { ...v, mrp: Number(e.target.value) };
                                    setDraft({ ...draft, variants: next });
                                  }}
                                  className="w-24 h-8 px-2.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <input
                                  type="number"
                                  min={0}
                                  value={v.sellingPrice}
                                  onChange={(e) => {
                                    const next = [...draft.variants];
                                    next[vIdx] = { ...v, sellingPrice: Number(e.target.value) };
                                    setDraft({ ...draft, variants: next });
                                  }}
                                  className="w-24 h-8 px-2.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                                />
                              </td>
                              {showCostPrice && (
                                <td className="py-2 px-3">
                                  <input
                                    type="number"
                                    min={0}
                                    disabled={!canEditCostPrice}
                                    value={v.costPrice}
                                    onChange={(e) => {
                                      const next = [...draft.variants];
                                      next[vIdx] = { ...v, costPrice: Number(e.target.value) };
                                      setDraft({ ...draft, variants: next });
                                    }}
                                    className="w-24 h-8 px-2.5 rounded-lg border border-slate-200 bg-white tabular-nums disabled:bg-slate-50 disabled:text-slate-500"
                                  />
                                </td>
                              )}
                              {(isNew || draft.variants.some((v) => !existingSavedVariantIds.has(v.id))) && (
                                <>
                                  <td className="py-2 px-3">
                                    {isNew || !existingSavedVariantIds.has(v.id) ? (
                                      <input
                                        type="number"
                                        min={0}
                                        aria-label={`Opening stock for ${v.sku}`}
                                        value={
                                          openingStockByVariant[v.id] ??
                                          (bulkOpeningStock !== '' ? bulkOpeningStock : 0)
                                        }
                                        onChange={(e) =>
                                          setOpeningStockByVariant({
                                            ...openingStockByVariant,
                                            [v.id]: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                          })
                                        }
                                        className="w-24 h-8 px-2.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                                      />
                                    ) : (
                                      <span className="text-[11px] text-slate-400">Managed in Inventory</span>
                                    )}
                                  </td>
                                  <td className="py-2 px-3">
                                    {isNew || !existingSavedVariantIds.has(v.id) ? (
                                      <input
                                        type="number"
                                        min={0}
                                        aria-label={`Reorder level for ${v.sku}`}
                                        value={
                                          openingReorderByVariant[v.id] ??
                                          (bulkReorderLevel !== '' ? bulkReorderLevel : 20)
                                        }
                                        onChange={(e) =>
                                          setOpeningReorderByVariant({
                                            ...openingReorderByVariant,
                                            [v.id]: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                          })
                                        }
                                        className="w-24 h-8 px-2.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                                      />
                                    ) : (
                                      <span className="text-[11px] text-slate-400">—</span>
                                    )}
                                  </td>
                                </>
                              )}
                              <td className="py-2 px-3 text-right">
                                <button
                                  type="button"
                                  aria-label={`Remove variant ${v.sku}`}
                                  onClick={() =>
                                    setDraft({
                                      ...draft,
                                      variants: draft.variants.filter((x) => x.id !== v.id),
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-rose-600 hover:bg-rose-50 font-medium"
                                >
                                  <X className="w-3.5 h-3.5" /> Remove
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  </>
                )}
              </div>
            </div>
          </form>
        )}
      </Drawer>

      {/* Delete Product Confirmation Modal */}
      <Drawer
        open={!!deleteConfirmProduct}
        onClose={() => setDeleteConfirmProduct(null)}
        title="Delete Product"
        size="sm"
      >
        {deleteConfirmProduct && (
          <div className="space-y-4 text-sm">
            <p className="text-slate-700">
              Are you sure you want to delete{' '}
              <strong className="text-slate-900">{deleteConfirmProduct.name}</strong> (
              <span className="font-mono text-xs">{deleteConfirmProduct.code}</span>)?
            </p>
            {stockBalances.some(
              (b) => b.productId === deleteConfirmProduct.id && b.onHand > 0
            ) && (
              <div className="p-2.5 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-800 font-medium">
                Warning: This product currently has on-hand inventory recorded. Consider setting its status to Inactive instead if you want to preserve stock history.
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteConfirmProduct(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  try {
                    await apiRequest(`/catalog/products/${deleteConfirmProduct.id}`, {
                      method: 'DELETE',
                    });
                    addToast({
                      title: `Deleted ${deleteConfirmProduct.name}`,
                      tone: 'warning',
                    });
                    setDeleteConfirmProduct(null);
                    await loadCatalogueData();
                  } catch (err) {
                    addToast({
                      title: 'Cannot delete product',
                      description:
                        err instanceof ApiError ? err.message : 'Unexpected server error',
                      tone: 'error',
                    });
                  } finally {
                    setSaving(false);
                  }
                }}
                className="bg-rose-600 hover:bg-rose-700 text-white"
              >
                {saving ? 'Deleting...' : 'Delete Product'}
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      {/* In-Place Variant QR Label & Live Stock Modal (No Redirect) */}
      <Drawer
        open={!!labelModalCtx}
        onClose={() => setLabelModalCtx(null)}
        title={labelModalCtx ? `Variant QR Label — ${labelModalCtx.variant.sku}` : 'Variant QR Label'}
        subtitle={
          labelModalCtx
            ? `${labelModalCtx.product.name} (${labelModalCtx.product.code}) • ${
                labelModalCtx.variant.colour ?? 'Standard'
              } / ${labelModalCtx.variant.size ?? 'Std'}`
            : undefined
        }
        size="md"
      >
        {labelModalCtx && (() => {
          const { product, variant } = labelModalCtx;
          const col = variant.colour ?? variant.attributes.Colour ?? 'Standard';
          const sz = variant.size ?? variant.attributes.Size ?? 'Free Size';
          const qrPayloadUrl = buildQrPayloadUrl(variant.qrCodeValue);
          const skuHist = labelHistory.filter((h) => h.sku === variant.sku);
          const totalPrinted = skuHist.reduce((s, h) => s + h.copies, 0);

          const locs = stockBalances.filter((b) => b.variantId === variant.id);
          const totals = locs.reduce(
            (acc, b) => {
              acc.onHand += b.onHand;
              acc.reserved += b.reserved;
              acc.damaged += b.damaged;
              acc.available += computeAvailableStock(b);
              acc.reorder += b.reorderLevel;
              return acc;
            },
            { onHand: 0, reserved: 0, damaged: 0, available: 0, reorder: 0 }
          );
          const stockStatus =
            locs.length === 0 || totals.available <= 0
              ? { label: 'Out of Stock', tone: 'danger' as const }
              : totals.available <= totals.reorder
              ? { label: 'Low Stock', tone: 'warning' as const }
              : { label: 'In Stock', tone: 'success' as const };

          const makeSvg = () =>
            buildCompleteLabelSvg({
              tenantName: tenant.name,
              productCode: product.code,
              productName: product.name,
              sku: variant.sku,
              colour: col,
              size: sz,
              priceText: fmt(variant.sellingPrice),
              qrPayloadUrl,
              barcodeValue: variant.barcodeValue,
              codeType: 'both',
              labelTemplate: 'standard',
              includeProductName: true,
              includeSku: true,
              includeColourSize: true,
              includePrice: true,
            });

          return (
            <div className="space-y-4 text-sm">
              {/* Per-SKU QR Status */}
              <div className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs">
                <StatusPill tone={skuHist.length > 0 ? 'success' : 'neutral'} hideIcon>
                  {skuHist.length > 0 ? 'QR Generated' : 'Not Generated Yet'}
                </StatusPill>
                <span className="text-slate-600">
                  {skuHist.length > 0
                    ? `${skuHist.length} export(s) • ${totalPrinted} label(s) • Last: ${skuHist[0].action} (${skuHist[0].timestamp})`
                    : 'Download or print below to record label history.'}
                </span>
              </div>

              {/* Scannable Label Card */}
              <div className="p-4 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 flex justify-center">
                <div className="bg-white border border-slate-300 rounded-xl p-4 shadow-sm w-full max-w-sm space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 truncate">
                        {tenant.name} • {product.code}
                      </p>
                      <p className="text-sm font-bold text-slate-900 mt-0.5 truncate">
                        {product.name}
                      </p>
                      <p className="text-xs font-mono font-semibold text-accent-fg mt-0.5">
                        SKU: {variant.sku}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {col} • Size {sz}
                      </p>
                      <p className="text-sm font-bold text-slate-900 tabular-nums mt-1.5">
                        {fmt(variant.sellingPrice)}
                      </p>
                    </div>
                    <RealQrSvg value={qrPayloadUrl} size={96} />
                  </div>
                  <div className="pt-2 border-t border-slate-200 flex flex-col items-center">
                    <DeterministicBarcodeSvg value={variant.barcodeValue} />
                    <span className="text-[10px] font-mono text-slate-500 tracking-widest">
                      {variant.barcodeValue}
                    </span>
                  </div>
                </div>
              </div>

              {/* Export / Print / Scan Actions */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const built = makeSvg();
                      triggerPngLabelDownload(built.svg, built.width, built.height, variant.sku);
                      void apiRequest('/catalog/labels/history', {
                        method: 'POST',
                        body: { productVariantId: variant.id, action: 'PNG', template: 'standard', copies: 1 },
                      }).then(() => loadCatalogueData()).catch(() => undefined);
                      addToast({ title: `Downloaded Label PNG (${variant.sku})`, tone: 'success' });
                    }}
                  >
                    <Download className="w-3.5 h-3.5" /> PNG
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const built = makeSvg();
                      triggerSvgLabelDownload(built.svg, variant.sku);
                      void apiRequest('/catalog/labels/history', {
                        method: 'POST',
                        body: { productVariantId: variant.id, action: 'SVG', template: 'standard', copies: 1 },
                      }).then(() => loadCatalogueData()).catch(() => undefined);
                      addToast({ title: `Downloaded Label SVG (${variant.sku})`, tone: 'success' });
                    }}
                  >
                    <Download className="w-3.5 h-3.5" /> SVG
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const built = makeSvg();
                      printLabelSvgsViaIframe([built.svg], 2);
                      void apiRequest('/catalog/labels/history', {
                        method: 'POST',
                        body: { productVariantId: variant.id, action: 'Print', template: 'standard', copies: 1 },
                      }).then(() => loadCatalogueData()).catch(() => undefined);
                    }}
                  >
                    <Printer className="w-3.5 h-3.5" /> Print
                  </Button>
                </div>
              </div>

              {/* Scanned Live Stock Result */}
              <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                      <CheckCircle2 className="w-4 h-4" /> Scanned Variant Live Stock
                    </span>
                    <StatusPill tone={stockStatus.tone} hideIcon>
                      {stockStatus.label}
                    </StatusPill>
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="p-2 rounded-lg bg-white border border-emerald-100">
                      <p className="text-[10.5px] text-slate-500">On-Hand</p>
                      <p className="text-sm font-bold text-slate-900 tabular-nums">{totals.onHand}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-white border border-emerald-100">
                      <p className="text-[10.5px] text-slate-500">Reserved</p>
                      <p className="text-sm font-bold text-amber-700 tabular-nums">{totals.reserved}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-white border border-emerald-100">
                      <p className="text-[10.5px] text-slate-500">Available</p>
                      <p className="text-sm font-bold text-emerald-700 tabular-nums">{totals.available}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-white border border-emerald-100">
                      <p className="text-[10.5px] text-slate-500">Damaged</p>
                      <p className="text-sm font-bold text-rose-600 tabular-nums">{totals.damaged}</p>
                    </div>
                  </div>
                  {locs.length === 0 ? (
                    <p className="text-xs text-slate-600">
                      No stock recorded at any warehouse or store yet.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {locs.map((loc) => (
                        <div
                          key={loc.id}
                          className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-white border border-emerald-100"
                        >
                          <span className="font-medium text-slate-800">{loc.warehouseName}</span>
                          <span className="font-semibold text-emerald-700 tabular-nums">
                            {computeAvailableStock(loc)} available
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-100">
                <Button type="button" variant="outline" onClick={() => setLabelModalCtx(null)}>
                  Close
                </Button>
              </div>
            </div>
          );
        })()}
      </Drawer>
    </div>
  );
};
