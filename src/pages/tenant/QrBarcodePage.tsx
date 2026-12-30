import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  History,
  Lock,
  Package,
  Printer,
  QrCode,
  RefreshCw,
  ScanLine,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { computeAvailableStock } from '@/data/inventoryData';
import {
  LabelHistoryRecord,
  ProductRecord,
  ProductVariant,
  StockBalanceRecord,
} from '@/types/erp';
import {
  type BackendLabelLogPayload,
  type BackendProductPayload,
  type BackendProductVariantPayload,
  type BackendStockBalancePayload,
  backendBalanceToFrontend,
  backendLabelLogToFrontend,
  backendProductToFrontend,
} from '@/services/catalogInventoryMapper';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Drawer,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

type LabelTemplate = 'standard' | 'compact' | 'price';
type CodeType = 'qr' | 'barcode' | 'both';

interface LabelBatchItem {
  product: ProductRecord;
  variant: ProductVariant;
  copies: number;
}

function buildQrPayloadUrl(qrCodeValue: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://erp.resonira.com';
  return `${origin}/product-catalogue?tab=qr&code=${encodeURIComponent(qrCodeValue)}`;
}

function extractScanCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const url = new URL(trimmed);
      const fromCode = url.searchParams.get('code');
      const fromSku = url.searchParams.get('sku');
      if (fromCode) return fromCode.trim();
      if (fromSku) return fromSku.trim();
    } catch {
      // Fall through to raw string
    }
  }
  return trimmed;
}

function getIsoQrMatrix(text: string): { size: number; data: Uint8Array } {
  const qr = QRCode.create(text || 'RESONIRA', { errorCorrectionLevel: 'M' });
  return { size: qr.modules.size, data: qr.modules.data };
}

/**
 * Real ISO/IEC 18004 scannable QR code SVG rendered via `qrcode`.
 */
const RealQrSvg = React.forwardRef<
  SVGSVGElement,
  { value: string; size?: number }
>(({ value, size = 104 }, ref) => {
  const { size: cells, data } = useMemo(() => getIsoQrMatrix(value), [value]);

  const rects: React.ReactNode[] = [];
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      if (data[r * cells + c]) {
        rects.push(<rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0F172A" />);
      }
    }
  }

  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox={`-2 -2 ${cells + 4} ${cells + 4}`}
      className="bg-white p-1 rounded-lg border border-slate-200 shrink-0"
      aria-label={`QR code for ${value}`}
    >
      <rect x={-2} y={-2} width={cells + 4} height={cells + 4} fill="#FFFFFF" />
      {rects}
    </svg>
  );
});
RealQrSvg.displayName = 'RealQrSvg';

const DeterministicBarcodeSvg: React.FC<{ value: string; compact?: boolean }> = ({
  value,
  compact = false,
}) => {
  const bars = value.split('').flatMap((ch, idx) => {
    const code = ch.charCodeAt(0);
    return [
      { w: (code % 2) + 1, x: idx * 6 },
      { w: ((code + idx) % 2) + 1, x: idx * 6 + 3 },
    ];
  });
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={compact ? 136 : 172}
      height={compact ? 28 : 34}
      viewBox="0 0 168 34"
      aria-label={`Barcode ${value}`}
    >
      {bars.map((b, i) => (
        <rect
          key={i}
          x={(b.x * 2) % 164}
          y={2}
          width={b.w}
          height={26}
          fill="#0F172A"
        />
      ))}
    </svg>
  );
};

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildQrGroupSvg(payloadUrl: string, x: number, y: number, size: number): string {
  const { size: cells, data } = getIsoQrMatrix(payloadUrl);
  const cellSize = size / cells;

  const rects: string[] = [
    `<rect x="${x - 6}" y="${y - 6}" width="${size + 12}" height="${size + 12}" rx="6" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1"/>`,
  ];
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      if (data[r * cells + c]) {
        rects.push(
          `<rect x="${(x + c * cellSize).toFixed(2)}" y="${(y + r * cellSize).toFixed(2)}" width="${cellSize.toFixed(2)}" height="${cellSize.toFixed(2)}" fill="#0F172A"/>`
        );
      }
    }
  }
  return rects.join('');
}

function buildBarcodeGroupSvg(value: string, centerX: number, y: number): string {
  const barWidth = 172;
  const startX = centerX - barWidth / 2;
  const bars = value.split('').flatMap((ch, idx) => {
    const code = ch.charCodeAt(0);
    return [
      { w: (code % 2) + 1, x: idx * 6 },
      { w: ((code + idx) % 2) + 1, x: idx * 6 + 3 },
    ];
  });
  const barRects = bars
    .map(
      (b) =>
        `<rect x="${startX + ((b.x * 2) % 164)}" y="${y}" width="${b.w}" height="28" fill="#0F172A"/>`
    )
    .join('');
  return `${barRects}<text x="${centerX}" y="${y + 40}" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10" letter-spacing="2" fill="#64748B">${escapeXml(value)}</text>`;
}

interface LabelRenderParams {
  tenantName: string;
  productCode: string;
  productName: string;
  sku: string;
  colour: string;
  size: string;
  priceText: string;
  qrPayloadUrl: string;
  barcodeValue: string;
  codeType: CodeType;
  labelTemplate: LabelTemplate;
  includeProductName: boolean;
  includeSku: boolean;
  includeColourSize: boolean;
  includePrice: boolean;
}

function buildCompleteLabelSvg(p: LabelRenderParams): { svg: string; width: number; height: number } {
  const width = p.labelTemplate === 'compact' ? 320 : 400;
  const hasBarcode = p.codeType !== 'qr';
  const hasQr = p.codeType !== 'barcode';
  const qrSize = p.labelTemplate === 'compact' ? 76 : 92;
  const topBlockHeight = 128;
  const height = hasBarcode ? topBlockHeight + 76 : topBlockHeight + 16;

  const pad = 16;
  const cardW = width - pad * 2;
  const cardH = height - pad * 2;
  const textX = pad + 14;
  let currY = pad + 24;

  const lines: string[] = [];
  lines.push(
    `<text x="${textX}" y="${currY}" font-family="Inter,system-ui,sans-serif" font-size="10.5" font-weight="700" fill="#94A3B8" letter-spacing="0.8">${escapeXml(p.tenantName.toUpperCase())} • ${escapeXml(p.productCode)}</text>`
  );
  currY += 18;

  if (p.includeProductName) {
    const prodFont = p.labelTemplate === 'compact' ? 12.5 : 14.5;
    lines.push(
      `<text x="${textX}" y="${currY}" font-family="Inter,system-ui,sans-serif" font-size="${prodFont}" font-weight="700" fill="#0F172A">${escapeXml(p.productName)}</text>`
    );
    currY += 17;
  }

  if (p.includeSku) {
    lines.push(
      `<text x="${textX}" y="${currY}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11.5" font-weight="600" fill="#4338CA">SKU: ${escapeXml(p.sku)}</text>`
    );
    currY += 16;
  }

  if (p.includeColourSize) {
    lines.push(
      `<text x="${textX}" y="${currY}" font-family="Inter,system-ui,sans-serif" font-size="12" fill="#475569">${escapeXml(p.colour)} • Size ${escapeXml(p.size)}</text>`
    );
    currY += 20;
  }

  if (p.includePrice) {
    const priceFont = p.labelTemplate === 'price' ? 19 : 15;
    lines.push(
      `<text x="${textX}" y="${currY + 2}" font-family="Inter,system-ui,sans-serif" font-size="${priceFont}" font-weight="700" fill="#0F172A">${escapeXml(p.priceText)}</text>`
    );
  }

  const qrSvg = hasQr
    ? buildQrGroupSvg(p.qrPayloadUrl, width - pad - 14 - qrSize, pad + 14, qrSize)
    : '';

  const barcodeSvg = hasBarcode
    ? `<line x1="${pad + 14}" y1="${pad + topBlockHeight - 8}" x2="${width - pad - 14}" y2="${pad + topBlockHeight - 8}" stroke="#E2E8F0" stroke-width="1"/>${buildBarcodeGroupSvg(p.barcodeValue, width / 2, pad + topBlockHeight + 2)}`
    : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect x="0" y="0" width="${width}" height="${height}" fill="#FFFFFF"/>
  <rect x="${pad}" y="${pad}" width="${cardW}" height="${cardH}" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.2"/>
  ${lines.join('\n  ')}
  ${qrSvg}
  ${barcodeSvg}
</svg>`;

  return { svg, width, height };
}

export const QrBarcodePage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const addToast = useAppStore((s) => s.addToast);
  const { tenant, can, canSeeSensitive } = usePermissions();
  const canViewQr = can('qr_barcode', 'view');

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [balances, setBalances] = useState<StockBalanceRecord[]>([]);
  const [labelHistory, setLabelHistory] = useState<LabelHistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadQrData = useCallback(async () => {
    if (!canViewQr) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [prodRes, balRes, histRes] = await Promise.all([
        apiRequest<{ items: BackendProductPayload[] }>('/catalog/products?pageSize=100'),
        apiRequest<{ items: BackendStockBalancePayload[] }>('/inventory/balances?pageSize=100').catch(
          () => ({ items: [] })
        ),
        apiRequest<{ items: BackendLabelLogPayload[] }>('/catalog/labels/history?pageSize=100').catch(
          () => ({ items: [] })
        ),
      ]);
      setProducts((prodRes.items ?? []).map((p) => backendProductToFrontend(p)));
      setBalances((balRes.items ?? []).map(backendBalanceToFrontend));
      setLabelHistory((histRes.items ?? []).map(backendLabelLogToFrontend));
    } catch (err) {
      addToast({
        title: 'Failed to load QR & barcode data',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [canViewQr, addToast]);

  useEffect(() => {
    loadQrData();
  }, [loadQrData, activeTenantId]);

  const recordLabelLog = useCallback(
    async (
      items: Array<{
        productVariantId: string;
        action: 'Generated' | 'PNG' | 'SVG' | 'PDF Sheet' | 'Print' | 'Regenerated';
        template: string;
        copies: number;
      }>
    ) => {
      try {
        await apiRequest('/catalog/labels/history', {
          method: 'POST',
          body: { items },
        });
        const histRes = await apiRequest<{ items: BackendLabelLogPayload[] }>(
          '/catalog/labels/history?pageSize=100'
        );
        setLabelHistory((histRes.items ?? []).map(backendLabelLogToFrontend));
      } catch {
        // Non-blocking audit logging
      }
    },
    []
  );

  const flatVariants = useMemo(
    () =>
      products.flatMap((p) =>
        p.variants.map((v) => ({ product: p, variant: v }))
      ),
    [products]
  );

  const urlSku = searchParams.get('sku');
  const urlCode = searchParams.get('code');
  const urlCopies = searchParams.get('copies');

  const initialSelected =
    flatVariants.find(
      (x) =>
        (urlSku && x.variant.sku.toLowerCase() === urlSku.toLowerCase()) ||
        (urlCode && x.variant.qrCodeValue.toLowerCase() === urlCode.toLowerCase())
    ) ?? flatVariants[0];

  // Generate Labels state
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string>(
    initialSelected?.product.id ?? products[0]?.id ?? ''
  );
  const [selectedSku, setSelectedSku] = useState<string>(initialSelected?.variant.sku ?? '');
  const [codeType, setCodeType] = useState<CodeType>('both');
  const [labelTemplate, setLabelTemplate] = useState<LabelTemplate>('standard');
  const [labelCopies, setLabelCopies] = useState<number>(() => {
    const parsed = Number(urlCopies);
    return Number.isFinite(parsed) && parsed > 0 ? Math.min(500, parsed) : 10;
  });

  const [includeProductName, setIncludeProductName] = useState(true);
  const [includeSku, setIncludeSku] = useState(true);
  const [includeColourSize, setIncludeColourSize] = useState(true);
  const [includeSellingPrice, setIncludeSellingPrice] = useState(true);

  // Multi-variant label batch & modals
  const [labelBatch, setLabelBatch] = useState<LabelBatchItem[]>([]);
  const [isLabelGenerated, setIsLabelGenerated] = useState(false);
  const [sheetPreviewOpen, setSheetPreviewOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySkuFilter, setHistorySkuFilter] = useState<'all' | 'current'>('all');
  const [regenConfirmOpen, setRegenConfirmOpen] = useState(false);

  useEffect(() => {
    setIsLabelGenerated(false);
  }, [
    selectedProductId,
    selectedSku,
    codeType,
    labelTemplate,
    labelCopies,
    includeProductName,
    includeSku,
    includeColourSize,
    includeSellingPrice,
  ]);

  const qrSvgRef = useRef<SVGSVGElement | null>(null);

  // Scan / Lookup state
  const [autoSyncLookup, setAutoSyncLookup] = useState(true);
  const [showScanSuggestions, setShowScanSuggestions] = useState(false);
  const [scanInput, setScanInput] = useState(
    urlCode || initialSelected?.variant.qrCodeValue || ''
  );

  const [scanResult, setScanResult] = useState<
    | { kind: 'idle' }
    | { kind: 'valid'; product: ProductRecord; variant: ProductVariant }
    | { kind: 'foreign'; code: string }
    | { kind: 'invalid'; code: string }
  >({ kind: 'idle' });

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.categoryName.toLowerCase().includes(q)
    );
  }, [products, productSearch]);

  const runScan = async (rawCode: string) => {
    const code = extractScanCode(rawCode);
    setScanInput(code);
    if (!code) {
      setScanResult({ kind: 'invalid', code: '(empty)' });
      return;
    }

    const matched = flatVariants.find(
      (x) =>
        x.variant.qrCodeValue.toLowerCase() === code.toLowerCase() ||
        x.variant.sku.toLowerCase() === code.toLowerCase() ||
        x.variant.barcodeValue === code
    );
    if (matched) {
      setScanResult({ kind: 'valid', product: matched.product, variant: matched.variant });
    }

    try {
      const res = await apiRequest<{
        product: { id: string; code: string; name: string; brand: string | null; status: string; categoryName: string };
        variant: BackendProductVariantPayload;
      }>(`/catalog/qr/lookup?code=${encodeURIComponent(code)}`);

      const localProd =
        products.find((p) => p.id === res.product.id) ??
        ({
          id: res.product.id,
          code: res.product.code,
          name: res.product.name,
          description: '',
          categoryId: '',
          categoryName: res.product.categoryName,
          brand: res.product.brand ?? '',
          supplier: '',
          unit: 'Pcs',
          taxPercent: 5,
          status: 'Active',
          variants: [],
        } as ProductRecord);

      const localVar: ProductVariant = {
        id: res.variant.id,
        sku: res.variant.sku,
        barcodeValue: res.variant.barcode ?? res.variant.sku,
        qrCodeValue: res.variant.qrToken ?? res.variant.sku,
        colour: res.variant.colour ?? undefined,
        size: res.variant.size ?? undefined,
        mrp: res.variant.mrp ?? undefined,
        attributes: {},
        sellingPrice: res.variant.sellingPrice,
        costPrice: res.variant.costPrice ?? res.variant.purchasePrice ?? 0,
        stockOnHand: res.variant.onHandStock ?? res.variant.availableStock ?? 0,
        status: res.variant.status === 'ACTIVE' ? 'Active' : 'Inactive',
      };
      setScanResult({ kind: 'valid', product: localProd, variant: localVar });
    } catch {
      if (!matched) {
        setScanResult({ kind: 'invalid', code });
      }
    }
  };

  // Auto-run lookup when arriving via ?sku= or ?code= (Variants modal or mobile QR scan)
  useEffect(() => {
    const targetParam = urlCode || urlSku;
    if (!targetParam) return;
    const matched = flatVariants.find(
      (x) =>
        x.variant.sku.toLowerCase() === targetParam.toLowerCase() ||
        x.variant.qrCodeValue.toLowerCase() === targetParam.toLowerCase()
    );
    if (matched) {
      setSelectedProductId(matched.product.id);
      setSelectedSku(matched.variant.sku);
      if (urlCopies) {
        const parsed = Number(urlCopies);
        if (Number.isFinite(parsed) && parsed > 0) {
          setLabelCopies(Math.min(500, parsed));
        }
      }
      runScan(urlCode || matched.variant.qrCodeValue);
    } else {
      runScan(targetParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlSku, urlCode, urlCopies, activeTenantId]);

  // Auto-sync right panel lookup when left Product / Variant selection changes
  useEffect(() => {
    if (!autoSyncLookup || urlCode) return;
    const prod =
      products.find((p) => p.id === selectedProductId) ??
      filteredProducts[0] ??
      products[0];
    if (!prod) return;
    const variant = prod.variants.find((v) => v.sku === selectedSku) ?? prod.variants[0];
    if (!variant) return;
    setScanInput(variant.sku);
    setScanResult({ kind: 'valid', product: prod, variant });
    setShowScanSuggestions(false);
  }, [autoSyncLookup, urlCode, selectedProductId, selectedSku, products, filteredProducts]);

  const scanSuggestions = useMemo(() => {
    const q = scanInput.trim().toLowerCase();
    if (!q) return flatVariants.slice(0, 8);
    return flatVariants
      .filter(
        ({ product, variant }) =>
          product.name.toLowerCase().includes(q) ||
          product.code.toLowerCase().includes(q) ||
          variant.sku.toLowerCase().includes(q) ||
          variant.barcodeValue.toLowerCase().includes(q) ||
          (variant.colour ?? '').toLowerCase().includes(q) ||
          (variant.size ?? '').toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [flatVariants, scanInput]);

  if (!tenant) return null;

  if (!canViewQr) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: 'Products & Inventory' }, { label: 'QR / Barcode' }]}
          title="QR & Barcode"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="QR & Barcode Restricted"
              description="Your role does not permit viewing QR/barcode labels or scanning."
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
  const canShowSellingPriceOption = can('product_catalogue', 'view') || canSeeSensitive('revenue');
  const canRegenerateCode = can('qr_barcode', 'edit') || can('product_catalogue', 'edit');

  const activeProduct =
    products.find((p) => p.id === selectedProductId) ??
    filteredProducts[0] ??
    products[0];
  const productVariants = activeProduct?.variants ?? [];
  const activeVariant =
    productVariants.find((v) => v.sku === selectedSku) ?? productVariants[0];

  const activeColour =
    activeVariant?.colour ?? activeVariant?.attributes.Colour ?? 'Standard';
  const activeSize =
    activeVariant?.size ?? activeVariant?.attributes.Size ?? 'Free Size';

  const activeQrPayloadUrl = activeVariant
    ? buildQrPayloadUrl(activeVariant.qrCodeValue)
    : '';

  const effectivePriceVisible = canShowSellingPriceOption && includeSellingPrice;
  const totalBatchLabels = labelBatch.reduce((sum, item) => sum + item.copies, 0);

  const effectivePrintItems: LabelBatchItem[] =
    labelBatch.length > 0
      ? labelBatch
      : activeProduct && activeVariant
      ? [{ product: activeProduct, variant: activeVariant, copies: Math.max(1, labelCopies) }]
      : [];

  const handleGenerateLabel = () => {
    if (!activeProduct || !activeVariant) return;
    const copies = Math.max(1, Math.min(500, Number(labelCopies) || 1));
    void recordLabelLog([
      {
        productVariantId: activeVariant.id,
        action: 'Generated',
        template: labelTemplate,
        copies,
      },
    ]);
    setIsLabelGenerated(true);
    addToast({
      title: `Generated label for ${activeVariant.sku}`,
      description: 'You can now download PNG/SVG/PDF or print labels.',
      tone: 'success',
    });
  };

  const buildActiveLabelSvg = () => {
    if (!activeProduct || !activeVariant) return null;
    return buildCompleteLabelSvg({
      tenantName: tenant.name,
      productCode: activeProduct.code,
      productName: activeProduct.name,
      sku: activeVariant.sku,
      colour: activeColour,
      size: activeSize,
      priceText: fmt(activeVariant.sellingPrice),
      qrPayloadUrl: buildQrPayloadUrl(activeVariant.qrCodeValue),
      barcodeValue: activeVariant.barcodeValue,
      codeType,
      labelTemplate,
      includeProductName,
      includeSku,
      includeColourSize,
      includePrice: effectivePriceVisible,
    });
  };

  const handleDownloadSvg = () => {
    if (!activeProduct || !activeVariant) return;
    const built = buildActiveLabelSvg();
    if (!built) return;
    const blob = new Blob([built.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeVariant.sku}-label.svg`;
    a.click();
    URL.revokeObjectURL(url);
    void recordLabelLog([
      {
        productVariantId: activeVariant.id,
        action: 'SVG',
        template: labelTemplate,
        copies: 1,
      },
    ]);
    addToast({
      title: `Downloaded Label SVG (${activeVariant.sku})`,
      description: `Saved ${activeVariant.sku}-label.svg`,
      tone: 'success',
    });
  };

  const handleDownloadPng = () => {
    if (!activeProduct || !activeVariant) return;
    const built = buildActiveLabelSvg();
    if (!built) return;
    const svgBlob = new Blob([built.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = built.width * scale;
      canvas.height = built.height * scale;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, built.width, built.height);
        canvas.toBlob((pngBlob) => {
          if (!pngBlob) return;
          const pngUrl = URL.createObjectURL(pngBlob);
          const a = document.createElement('a');
          a.href = pngUrl;
          a.download = `${activeVariant.sku}-label.png`;
          a.click();
          URL.revokeObjectURL(pngUrl);
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
    void recordLabelLog([
      {
        productVariantId: activeVariant.id,
        action: 'PNG',
        template: labelTemplate,
        copies: 1,
      },
    ]);
    addToast({
      title: `Downloaded Label PNG (${activeVariant.sku})`,
      description: `Saved ${activeVariant.sku}-label.png`,
      tone: 'success',
    });
  };

  const executePrintSheet = () => {
    if (effectivePrintItems.length === 0) return;
    const cardsHtml = effectivePrintItems
      .flatMap((item) => {
        const built = buildCompleteLabelSvg({
          tenantName: tenant.name,
          productCode: item.product.code,
          productName: item.product.name,
          sku: item.variant.sku,
          colour: item.variant.colour ?? item.variant.attributes.Colour ?? 'Standard',
          size: item.variant.size ?? item.variant.attributes.Size ?? 'Free Size',
          priceText: fmt(item.variant.sellingPrice),
          qrPayloadUrl: buildQrPayloadUrl(item.variant.qrCodeValue),
          barcodeValue: item.variant.barcodeValue,
          codeType,
          labelTemplate,
          includeProductName,
          includeSku,
          includeColourSize,
          includePrice: effectivePriceVisible,
        });
        return Array.from({ length: item.copies }).map(
          () => `<div class="label-cell">${built.svg}</div>`
        );
      })
      .join('');

    void recordLabelLog(
      effectivePrintItems.map((item) => ({
        productVariantId: item.variant.id,
        action: 'Print',
        template: labelTemplate,
        copies: item.copies,
      }))
    );

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      document.body.removeChild(iframe);
      return;
    }

    doc.open();
    doc.write(`<!DOCTYPE html>
<html>
<head>
  <title>Resonira ERP — Garment Labels</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; font-family: Inter, system-ui, sans-serif; background: #fff; }
    .sheet {
      display: grid;
      grid-template-columns: repeat(${labelTemplate === 'compact' ? 3 : 2}, 1fr);
      gap: 4mm;
    }
    .label-cell {
      break-inside: avoid;
      page-break-inside: avoid;
      display: flex;
      justify-content: center;
    }
    .label-cell svg {
      width: 100%;
      height: auto;
      display: block;
    }
  </style>
</head>
<body>
  <div class="sheet">${cardsHtml}</div>
</body>
</html>`);
    doc.close();

    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1500);
    }, 100);
  };

  const handlePrintOrPdf = (mode: 'print' | 'pdf') => {
    if (effectivePrintItems.length === 0) return;
    setSheetPreviewOpen(true);
    addToast({
      title:
        mode === 'pdf'
          ? `Prepared A4 PDF label sheet (${effectivePrintItems.reduce((s, i) => s + i.copies, 0)} labels)`
          : `Print preview ready (${effectivePrintItems.reduce((s, i) => s + i.copies, 0)} labels)`,
      description: 'Use Print / Save as PDF in the sheet preview to export.',
      tone: 'info',
    });
  };

  const handleRegenerateCode = async () => {
    if (!activeProduct || !activeVariant) return;
    try {
      const regenerated = await apiRequest<{ qrToken: string }>(
        `/catalog/variants/${activeVariant.id}/qr/regenerate`,
        { method: 'POST' }
      );
      await recordLabelLog([
        {
          productVariantId: activeVariant.id,
          action: 'Regenerated',
          template: labelTemplate,
          copies: 1,
        },
      ]);
      setProducts((prev) =>
        prev.map((p) =>
          p.id !== activeProduct.id
            ? p
            : {
                ...p,
                variants: p.variants.map((v) =>
                  v.id === activeVariant.id ? { ...v, qrCodeValue: regenerated.qrToken } : v
                ),
              }
        )
      );
      setRegenConfirmOpen(false);
      addToast({
        title: `Regenerated QR reference for ${activeVariant.sku}`,
        description: 'Previously printed labels for this SKU are now superseded.',
        tone: 'info',
      });
    } catch (err) {
      addToast({
        title: 'Failed to regenerate QR code',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  };

  const scannedLocations =
    scanResult.kind === 'valid'
      ? balances.filter((b) => b.variantId === scanResult.variant.id)
      : [];
  const scannedTotals = scannedLocations.reduce(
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

  const stockAvailabilityStatus =
    scannedLocations.length === 0 || scannedTotals.available <= 0
      ? { label: 'Out of Stock', tone: 'danger' as const }
      : scannedTotals.available <= scannedTotals.reorder
      ? { label: 'Low Stock', tone: 'warning' as const }
      : { label: 'In Stock', tone: 'success' as const };

  const scannedDesignAttrs =
    scanResult.kind === 'valid'
      ? Object.entries({
          ...(scanResult.product.attributes ?? {}),
          ...Object.fromEntries(
            Object.entries(scanResult.variant.attributes ?? {}).filter(
              ([k]) => k !== 'Colour' && k !== 'Size'
            )
          ),
        }).filter(([, v]) => Boolean(v))
      : [];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Products & Inventory' },
          { label: 'Product Catalogue' },
          { label: 'QR / Barcode' },
        ]}
        title="QR & Barcode Labels & Scan Lookup"
        description={`Generate scannable garment SKU labels and look up live variant stock across locations in ${tenant.name}.`}
        onNavigate={(to) => navigate(to)}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT PANEL: Generate Product Labels + Label Preview */}
        <Card className="lg:col-span-6">
          <CardHeader>
            <div>
              <CardTitle>Generate Product Labels</CardTitle>
              <CardDescription>
                Select product variants, configure label fields, and build a printable batch.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setHistoryOpen(true)}
              >
                <History className="w-3.5 h-3.5" /> History ({labelHistory.length})
              </Button>
              <QrCode className="w-4 h-4 text-accent" />
            </div>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {loading ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Loading products & variant labels...
              </div>
            ) : !activeProduct || !activeVariant ? (
              <EmptyState
                icon={<QrCode className="w-6 h-6" />}
                title="No variants available"
                description="Add products and variants in the Product Catalogue first."
              />
            ) : (
              <>
                {/* 1. Product (searchable) & 2. Variant / SKU */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block font-semibold text-slate-700">Product</label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={productSearch}
                        onChange={(e) => setProductSearch(e.target.value)}
                        placeholder="Search product or model..."
                        className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                    </div>
                    <select
                      aria-label="Select product"
                      value={activeProduct.id}
                      onChange={(e) => {
                        const nextProdId = e.target.value;
                        setSelectedProductId(nextProdId);
                        const nextProd = products.find((p) => p.id === nextProdId);
                        if (nextProd?.variants[0]) {
                          setSelectedSku(nextProd.variants[0].sku);
                        }
                      }}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                    >
                      {filteredProducts.length === 0 && (
                        <option value={activeProduct.id}>No matching products</option>
                      )}
                      {filteredProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-semibold text-slate-700">
                      Variant / SKU
                    </label>
                    <div className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
                      <span>
                        {activeColour} • {activeSize}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {productVariants.length} SKU{productVariants.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <select
                      aria-label="Select variant SKU"
                      value={activeVariant.sku}
                      onChange={(e) => setSelectedSku(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white font-mono text-xs"
                    >
                      {productVariants.map((v) => {
                        const col = v.colour ?? v.attributes.Colour ?? 'Standard';
                        const sz = v.size ?? v.attributes.Size ?? 'Std';
                        return (
                          <option key={v.id} value={v.sku}>
                            {v.sku} — {col} / {sz}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>

                {/* Per-SKU QR Generation Status */}
                {(() => {
                  const skuHist = labelHistory.filter((h) => h.sku === activeVariant.sku);
                  const totalCopies = skuHist.reduce((sum, h) => sum + h.copies, 0);
                  const lastEntry = skuHist[0];
                  return (
                    <div className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/80 flex items-center justify-between gap-2 flex-wrap text-xs">
                      <div className="flex items-center gap-2 flex-wrap">
                        <StatusPill tone={skuHist.length > 0 ? 'success' : 'neutral'} hideIcon>
                          {skuHist.length > 0 ? 'QR Generated' : 'Not Generated Yet'}
                        </StatusPill>
                        {skuHist.length > 0 ? (
                          <span className="text-slate-600">
                            {skuHist.length} record{skuHist.length === 1 ? '' : 's'} •{' '}
                            <strong className="text-slate-800">{totalCopies}</strong> label
                            {totalCopies === 1 ? '' : 's'} • Last: {lastEntry.action} ({lastEntry.timestamp})
                          </span>
                        ) : (
                          <span className="text-slate-500">
                            Not generated for <span className="font-mono">{activeVariant.sku}</span> yet.
                          </span>
                        )}
                      </div>
                      {skuHist.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setHistorySkuFilter('current');
                            setHistoryOpen(true);
                          }}
                          className="font-semibold text-accent-fg hover:underline shrink-0"
                        >
                          View SKU History
                        </button>
                      )}
                    </div>
                  );
                })()}

                {/* 3. Code Type, 4. Label Template, 5. Number of Labels */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Code Type
                    </label>
                    <select
                      aria-label="Code Type"
                      value={codeType}
                      onChange={(e) => setCodeType(e.target.value as CodeType)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium"
                    >
                      <option value="both">Both (QR + Barcode)</option>
                      <option value="qr">QR Code</option>
                      <option value="barcode">Barcode</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Label Template
                    </label>
                    <select
                      aria-label="Label Template"
                      value={labelTemplate}
                      onChange={(e) => setLabelTemplate(e.target.value as LabelTemplate)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium"
                    >
                      <option value="standard">Standard Tag</option>
                      <option value="compact">Compact Tag</option>
                      <option value="price">Price Label</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Number of Labels
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={labelCopies}
                      onChange={(e) =>
                        setLabelCopies(Math.max(1, Math.min(500, Number(e.target.value) || 1)))
                      }
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums"
                    />
                  </div>
                </div>

                {/* 6-9. Label Content Toggles + Add to Batch */}
                <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-50/80 border border-slate-200">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-700">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeProductName}
                        onChange={(e) => setIncludeProductName(e.target.checked)}
                        className="rounded border-slate-300 text-accent"
                      />
                      Product Name
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeSku}
                        onChange={(e) => setIncludeSku(e.target.checked)}
                        className="rounded border-slate-300 text-accent"
                      />
                      SKU
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeColourSize}
                        onChange={(e) => setIncludeColourSize(e.target.checked)}
                        className="rounded border-slate-300 text-accent"
                      />
                      Colour & Size
                    </label>
                    {canShowSellingPriceOption && (
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeSellingPrice}
                          onChange={(e) => setIncludeSellingPrice(e.target.checked)}
                          className="rounded border-slate-300 text-accent"
                        />
                        Selling Price
                      </label>
                    )}
                  </div>
                </div>

                {/* Multi-Variant Label Batch */}
                {labelBatch.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">
                        Label Batch ({labelBatch.length} variant{labelBatch.length === 1 ? '' : 's'} • {totalBatchLabels} labels)
                      </span>
                      <button
                        type="button"
                        onClick={() => setLabelBatch([])}
                        className="text-slate-500 hover:text-rose-600 font-medium"
                      >
                        Clear Batch
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100 max-h-[150px] overflow-y-auto">
                      {labelBatch.map((item) => (
                        <div
                          key={item.variant.id}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800 truncate">
                              {item.product.name}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {item.variant.sku} • {item.variant.colour ?? 'Std'} /{' '}
                              {item.variant.size ?? 'Std'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <input
                              type="number"
                              min={1}
                              max={500}
                              aria-label={`Copies for ${item.variant.sku}`}
                              value={item.copies}
                              onChange={(e) => {
                                const val = Math.max(1, Math.min(500, Number(e.target.value) || 1));
                                setLabelBatch((prev) =>
                                  prev.map((x) =>
                                    x.variant.id === item.variant.id ? { ...x, copies: val } : x
                                  )
                                );
                              }}
                              className="w-16 h-7 px-2 rounded border border-slate-200 text-right tabular-nums"
                            />
                            <button
                              type="button"
                              aria-label={`Remove ${item.variant.sku} from batch`}
                              onClick={() =>
                                setLabelBatch((prev) =>
                                  prev.filter((x) => x.variant.id !== item.variant.id)
                                )
                              }
                              className="p-1 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Label Preview */}
                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold uppercase tracking-wider text-slate-500">
                      Label Preview ({labelTemplate})
                    </span>
                    <span className="text-slate-500">
                      Copies: <strong className="text-slate-800">{labelCopies}</strong>
                    </span>
                  </div>

                  <div className="p-4 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 flex justify-center">
                    <div
                      className={`bg-white border border-slate-300 rounded-xl shadow-sm w-full space-y-2.5 ${
                        labelTemplate === 'compact' ? 'max-w-[260px] p-3' : 'max-w-sm p-4'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 truncate">
                            {tenant.name} • {activeProduct.code}
                          </p>
                          {includeProductName && (
                            <p
                              className={`font-bold text-slate-900 mt-0.5 truncate ${
                                labelTemplate === 'compact' ? 'text-xs' : 'text-sm'
                              }`}
                            >
                              {activeProduct.name}
                            </p>
                          )}
                          {includeSku && (
                            <p className="text-xs font-mono font-semibold text-accent-fg mt-0.5">
                              SKU: {activeVariant.sku}
                            </p>
                          )}
                          {includeColourSize && (
                            <p className="text-xs text-slate-600 mt-0.5">
                              {activeColour} • Size {activeSize}
                            </p>
                          )}
                          {effectivePriceVisible && (
                            <p
                              className={`font-bold text-slate-900 tabular-nums mt-1.5 ${
                                labelTemplate === 'price' ? 'text-lg' : 'text-sm'
                              }`}
                            >
                              {fmt(activeVariant.sellingPrice)}
                            </p>
                          )}
                        </div>
                        {codeType !== 'barcode' && (
                          <RealQrSvg
                            ref={qrSvgRef}
                            value={activeQrPayloadUrl}
                            size={labelTemplate === 'compact' ? 76 : 96}
                          />
                        )}
                      </div>

                      {codeType !== 'qr' && (
                        <div className="pt-2 border-t border-slate-200 flex flex-col items-center">
                          <DeterministicBarcodeSvg
                            value={activeVariant.barcodeValue}
                            compact={labelTemplate === 'compact'}
                          />
                          <span className="text-[10px] font-mono text-slate-500 tracking-widest">
                            {activeVariant.barcodeValue}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Generate & Export / Print Actions */}
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5">
                    <div className="flex items-center gap-2 text-xs min-w-0 flex-1">
                      {isLabelGenerated ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          Generated and ready to download or print
                        </span>
                      ) : (
                        <span className="text-slate-600">
                          Review the preview above, then click <strong className="text-slate-800">Generate</strong> to enable download and print.
                        </span>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleGenerateLabel}
                      disabled={isLabelGenerated}
                      className="shrink-0 whitespace-nowrap"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      {isLabelGenerated ? 'Generated' : 'Generate'}
                    </Button>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 flex-wrap sm:flex-nowrap">
                    <div className="flex items-center gap-1 flex-wrap sm:flex-nowrap">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleDownloadPng}
                        disabled={!isLabelGenerated}
                        title={isLabelGenerated ? 'Download PNG' : 'Click Generate first'}
                        className="px-2.5 text-xs whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" /> PNG
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleDownloadSvg}
                        disabled={!isLabelGenerated}
                        title={isLabelGenerated ? 'Download SVG' : 'Click Generate first'}
                        className="px-2.5 text-xs whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" /> SVG
                      </Button>
                      {canRegenerateCode && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setRegenConfirmOpen(true)}
                          className="text-slate-600 px-2 text-xs whitespace-nowrap"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Regenerate Code
                        </Button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handlePrintOrPdf('pdf')}
                        disabled={!isLabelGenerated}
                        title={isLabelGenerated ? 'Export PDF Sheet' : 'Click Generate first'}
                        className="px-2.5 text-xs whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5" /> PDF Sheet
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handlePrintOrPdf('print')}
                        disabled={!isLabelGenerated}
                        title={isLabelGenerated ? 'Print Labels' : 'Click Generate first'}
                        className="px-2.5 text-xs whitespace-nowrap"
                      >
                        <Printer className="w-3.5 h-3.5" /> Print Labels
                      </Button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* RIGHT PANEL: Scan / Lookup Variant + Variant Stock Details */}
        <Card className="lg:col-span-6">
          <CardHeader>
            <div>
              <CardTitle>Scan / Lookup Variant</CardTitle>
              <CardDescription>
                Scan with mobile/device camera or enter a QR code, barcode, or SKU to inspect live stock.
              </CardDescription>
            </div>
            <ScanLine className="w-4 h-4 text-accent" />
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {/* Scan Controls */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative flex-1 min-w-[200px]">
                  <input
                    type="text"
                    value={scanInput}
                    onFocus={() => setShowScanSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowScanSuggestions(false), 150)}
                    onChange={(e) => {
                      setScanInput(e.target.value);
                      setShowScanSuggestions(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        setShowScanSuggestions(false);
                        runScan(scanInput);
                      }
                    }}
                    placeholder="Search product, SKU, barcode, or scan QR..."
                    className="w-full h-9 pl-3 pr-8 rounded-lg border border-slate-200 font-mono text-xs"
                  />
                  {scanInput && (
                    <button
                      type="button"
                      aria-label="Clear scan input"
                      onClick={() => {
                        setScanInput('');
                        setScanResult({ kind: 'idle' });
                        setShowScanSuggestions(true);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {showScanSuggestions && scanSuggestions.length > 0 && (
                    <div className="absolute z-20 left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg divide-y divide-slate-100">
                      {scanSuggestions.map(({ product, variant }) => (
                        <button
                          key={variant.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setShowScanSuggestions(false);
                            runScan(variant.sku);
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-800 truncate">
                              {product.name}{' '}
                              <span className="font-normal text-slate-500">
                                ({variant.colour ?? 'Std'} / {variant.size ?? 'Std'})
                              </span>
                            </p>
                            <p className="text-[11px] font-mono text-slate-500 truncate">
                              SKU: {variant.sku} • Barcode: {variant.barcodeValue}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setShowScanSuggestions(false);
                    runScan(scanInput);
                  }}
                >
                  <ScanLine className="w-3.5 h-3.5" /> Lookup
                </Button>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoSyncLookup}
                    onChange={(e) => setAutoSyncLookup(e.target.checked)}
                    className="rounded border-slate-300 text-accent"
                  />
                  Auto-sync with selected product & variant on the left
                </label>
              </div>
            </div>

            {scanResult.kind === 'idle' && (
              <EmptyState
                icon={<ScanLine className="w-6 h-6" />}
                title="Ready for SKU lookup"
                description="Scan a QR label with your camera or enter a QR payload, barcode, or SKU above to inspect product and stock details."
              />
            )}

            {scanResult.kind === 'valid' && (
              <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800">
                    <CheckCircle2 className="w-4 h-4" /> Verified Garment Variant
                  </span>
                  <div className="flex items-center gap-1.5">
                    <StatusPill tone={stockAvailabilityStatus.tone} hideIcon>
                      {stockAvailabilityStatus.label}
                    </StatusPill>
                    <StatusPill tone="info" hideIcon>
                      {scanResult.variant.sku}
                    </StatusPill>
                  </div>
                </div>

                {/* Product, Model & Design Information */}
                <div className="flex items-start gap-3.5">
                  {scanResult.product.imageUrl ? (
                    <img
                      src={scanResult.product.imageUrl}
                      alt={scanResult.product.name}
                      className="w-16 h-16 rounded-xl object-cover border border-emerald-200 bg-white shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-xl bg-white border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0">
                      <Package className="w-6 h-6" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-base font-bold text-slate-900 truncate">
                      {scanResult.product.name}
                    </p>
                    <p className="text-xs text-slate-600">
                      Category: <strong className="text-slate-800">{scanResult.product.categoryName}</strong> • Model / Design:{' '}
                      <span className="font-mono font-semibold text-slate-800">
                        {scanResult.product.code}
                      </span>
                    </p>
                    <p className="text-xs text-slate-600">
                      Variant SKU:{' '}
                      <span className="font-mono font-semibold text-slate-900">
                        {scanResult.variant.sku}
                      </span>{' '}
                      • Barcode:{' '}
                      <span className="font-mono font-semibold text-slate-900">
                        {scanResult.variant.barcodeValue}
                      </span>
                    </p>
                    <p className="text-xs font-medium text-slate-700">
                      Colour: {scanResult.variant.colour ?? scanResult.variant.attributes.Colour ?? '—'} • Size:{' '}
                      {scanResult.variant.size ?? scanResult.variant.attributes.Size ?? '—'}
                    </p>
                    {scannedDesignAttrs.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {scannedDesignAttrs.map(([k, v]) => (
                          <span
                            key={k}
                            className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-[11px] text-slate-700"
                          >
                            {k}: <strong>{v}</strong>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Stock Information Summary */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3 border-t border-emerald-200/70">
                  <div className="p-2 rounded-lg bg-white border border-emerald-100">
                    <p className="text-[11px] text-slate-500">Total On-Hand</p>
                    <p className="text-sm font-bold text-slate-900 tabular-nums">
                      {scannedTotals.onHand}
                    </p>
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-emerald-100">
                    <p className="text-[11px] text-slate-500">Reserved</p>
                    <p className="text-sm font-bold text-amber-700 tabular-nums">
                      {scannedTotals.reserved}
                    </p>
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-emerald-100">
                    <p className="text-[11px] text-slate-500">Available</p>
                    <p className="text-sm font-bold text-emerald-700 tabular-nums">
                      {scannedTotals.available}
                    </p>
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-emerald-100">
                    <p className="text-[11px] text-slate-500">Damaged</p>
                    <p className="text-sm font-bold text-rose-600 tabular-nums">
                      {scannedTotals.damaged}
                    </p>
                  </div>
                </div>

                {/* Pricing strip */}
                <div className="flex items-center gap-4 text-xs text-slate-700">
                  <span>
                    Selling Price: <strong className="text-slate-900">{fmt(scanResult.variant.sellingPrice)}</strong>
                  </span>
                  {showCostPrice && (
                    <span>
                      Cost Price: <strong className="text-slate-900">{fmt(scanResult.variant.costPrice)}</strong>
                    </span>
                  )}
                </div>

                {/* Warehouse / Store-wise Stock */}
                <div className="pt-2 border-t border-emerald-200/70 space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-emerald-900">
                    Warehouse / Store Stock
                  </p>
                  {scannedLocations.length === 0 ? (
                    <p className="text-xs text-slate-600">
                      No stock balances recorded at any warehouse or store yet.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {scannedLocations.map((loc) => (
                        <div
                          key={loc.id}
                          className="flex items-center justify-between gap-2 text-xs px-2.5 py-2 rounded-lg bg-white border border-emerald-100"
                        >
                          <span className="font-semibold text-slate-800">{loc.warehouseName}</span>
                          <div className="flex items-center gap-3 tabular-nums text-slate-600">
                            <span>On-hand: {loc.onHand}</span>
                            <span>Res: {loc.reserved}</span>
                            <span className="font-bold text-emerald-700">
                              Avail: {computeAvailableStock(loc)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {scanResult.kind === 'invalid' && (
              <div className="p-4 rounded-xl border border-rose-200 bg-rose-50 space-y-1.5 text-rose-900">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  Unknown / Invalid QR or Barcode
                </p>
                <p className="text-xs">
                  Code <span className="font-mono font-semibold">{scanResult.code}</span> did not match any product variant in {tenant.name}.
                </p>
              </div>
            )}

            {scanResult.kind === 'foreign' && (
              <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 space-y-1.5 text-amber-950">
                <p className="font-bold flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-amber-600" />
                  Foreign-Company Code Blocked
                </p>
                <p className="text-xs">
                  Code <span className="font-mono font-semibold">{scanResult.code}</span> belongs to another company workspace. Cross-company product details, pricing, and stock cannot be accessed inside {tenant.name}.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Printable A4 / Compact Label Sheet Modal */}
      <Drawer
        open={sheetPreviewOpen}
        onClose={() => setSheetPreviewOpen(false)}
        title={`Printable Label Sheet (${effectivePrintItems.reduce((s, i) => s + i.copies, 0)} labels)`}
        subtitle={`Template: ${labelTemplate} • Code: ${codeType.toUpperCase()} • A4 Sheet Preview`}
        size="lg"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[420px] overflow-y-auto p-3 rounded-xl bg-slate-100 border border-slate-200">
            {effectivePrintItems.flatMap((item) =>
              Array.from({ length: Math.min(item.copies, 24) }).map((_, idx) => (
                <div
                  key={`${item.variant.id}-${idx}`}
                  className="bg-white border border-slate-300 rounded-lg p-2.5 text-xs space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[9.5px] font-bold uppercase text-slate-400 truncate">
                        {tenant.name}
                      </p>
                      {includeProductName && (
                        <p className="font-semibold text-slate-900 truncate text-[11.5px]">
                          {item.product.name}
                        </p>
                      )}
                      {includeSku && (
                        <p className="font-mono text-[10.5px] text-accent-fg">
                          {item.variant.sku}
                        </p>
                      )}
                      {includeColourSize && (
                        <p className="text-[10.5px] text-slate-600">
                          {item.variant.colour ?? 'Std'} / {item.variant.size ?? 'Std'}
                        </p>
                      )}
                      {effectivePriceVisible && (
                        <p className="font-bold text-slate-900 tabular-nums mt-0.5">
                          {fmt(item.variant.sellingPrice)}
                        </p>
                      )}
                    </div>
                    {codeType !== 'barcode' && (
                      <RealQrSvg
                        value={buildQrPayloadUrl(item.variant.qrCodeValue)}
                        size={52}
                      />
                    )}
                  </div>
                  {codeType !== 'qr' && (
                    <div className="pt-1 border-t border-slate-100 flex justify-center">
                      <DeterministicBarcodeSvg value={item.variant.barcodeValue} compact />
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
          {effectivePrintItems.some((i) => i.copies > 24) && (
            <p className="text-xs text-slate-500">
              Showing first 24 copies per variant in preview; full requested copy count is included on print/PDF export.
            </p>
          )}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setSheetPreviewOpen(false)}>
              Close
            </Button>
            <Button
              type="button"
              onClick={() => {
                executePrintSheet();
                setSheetPreviewOpen(false);
              }}
            >
              <Printer className="w-3.5 h-3.5" /> Print / Save as PDF
            </Button>
          </div>
        </div>
      </Drawer>

      {/* Label Print & Generation History Modal */}
      <Drawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title={`Label Print & Generation History (${
          historySkuFilter === 'current' && activeVariant
            ? labelHistory.filter((h) => h.sku === activeVariant.sku).length
            : labelHistory.length
        })`}
        subtitle={`Recent PNG, SVG, PDF/Print exports and code regenerations in ${tenant.name}`}
        size="lg"
      >
        <div className="space-y-3">
          {activeVariant && (
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setHistorySkuFilter('all')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                    historySkuFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All SKUs ({labelHistory.length})
                </button>
                <button
                  type="button"
                  onClick={() => setHistorySkuFilter('current')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors font-mono ${
                    historySkuFilter === 'current'
                      ? 'bg-white text-accent-fg shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {activeVariant.sku} ({labelHistory.filter((h) => h.sku === activeVariant.sku).length})
                </button>
              </div>
            </div>
          )}

          {(() => {
            const visibleHistory =
              historySkuFilter === 'current' && activeVariant
                ? labelHistory.filter((h) => h.sku === activeVariant.sku)
                : labelHistory;
            if (visibleHistory.length === 0) {
              return (
                <EmptyState
                  icon={<History className="w-6 h-6" />}
                  title={
                    historySkuFilter === 'current' && activeVariant
                      ? `No label history for ${activeVariant.sku}`
                      : 'No label history yet'
                  }
                  description="Download PNG/SVG labels or print a label sheet to record activity here."
                />
              );
            }
            return (
              <div className="border border-slate-200 rounded-xl overflow-hidden max-h-[360px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                    <tr>
                      <th className="py-2.5 px-3">Time</th>
                      <th className="py-2.5 px-3">SKU & Product</th>
                      <th className="py-2.5 px-3">Action</th>
                      <th className="py-2.5 px-3">Copies</th>
                      <th className="py-2.5 px-3">By</th>
                      <th className="py-2.5 px-3 text-right">Quick Load</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleHistory.map((h) => (
                      <tr key={h.id} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 text-slate-500 whitespace-nowrap">{h.timestamp}</td>
                        <td className="py-2 px-3">
                          <div className="font-mono font-semibold text-slate-900">{h.sku}</div>
                          <div className="text-slate-500 truncate max-w-[180px]">{h.productName}</div>
                        </td>
                        <td className="py-2 px-3">
                          <StatusPill
                            tone={
                              h.action === 'Regenerated'
                                ? 'warning'
                                : h.action === 'Generated'
                                ? 'success'
                                : 'info'
                            }
                            hideIcon
                          >
                            {h.action} ({h.template})
                          </StatusPill>
                        </td>
                        <td className="py-2 px-3 tabular-nums font-semibold text-slate-800">{h.copies}</td>
                        <td className="py-2 px-3 text-slate-600">{h.userName}</td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              const found = flatVariants.find((x) => x.variant.sku === h.sku);
                              if (found) {
                                setSelectedProductId(found.product.id);
                                setSelectedSku(found.variant.sku);
                                setLabelCopies(h.copies);
                              }
                              setHistoryOpen(false);
                            }}
                            className="text-accent-fg font-semibold hover:underline"
                          >
                            Load
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </div>
        <div className="flex justify-end pt-3 mt-3 border-t border-slate-100">
          <Button type="button" variant="outline" onClick={() => setHistoryOpen(false)}>
            Close
          </Button>
        </div>
      </Drawer>

      {/* Controlled Code Regeneration Confirmation */}
      <Drawer
        open={regenConfirmOpen}
        onClose={() => setRegenConfirmOpen(false)}
        title="Regenerate Variant Code"
        size="sm"
      >
        <div className="space-y-4 text-sm">
          <p className="text-slate-700">
            Regenerate the QR lookup reference for{' '}
            <strong className="font-mono text-slate-900">{activeVariant?.sku}</strong>?
          </p>
          <div className="p-2.5 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-800">
            Any tags already printed with the previous QR code will no longer match this variant.
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setRegenConfirmOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={handleRegenerateCode}>
              Confirm Regenerate
            </Button>
          </div>
        </div>
      </Drawer>
    </div>
  );
};
