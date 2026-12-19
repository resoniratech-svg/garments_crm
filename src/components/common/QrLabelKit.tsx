import React, { useMemo } from 'react';
import QRCode from 'qrcode';

export type LabelTemplate = 'standard' | 'compact' | 'price';
export type CodeType = 'qr' | 'barcode' | 'both';

export function buildQrPayloadUrl(qrCodeValue: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://erp.resonira.com';
  return `${origin}/product-catalogue?tab=qr&code=${encodeURIComponent(qrCodeValue)}`;
}

export function extractScanCode(raw: string): string {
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

export function getIsoQrMatrix(text: string): { size: number; data: Uint8Array } {
  const qr = QRCode.create(text || 'RESONIRA', { errorCorrectionLevel: 'M' });
  return { size: qr.modules.size, data: qr.modules.data };
}

/**
 * Real ISO/IEC 18004 scannable QR code SVG rendered via `qrcode`.
 */
export const RealQrSvg = React.forwardRef<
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

export const DeterministicBarcodeSvg: React.FC<{ value: string; compact?: boolean }> = ({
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

export interface LabelRenderParams {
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

export function buildCompleteLabelSvg(p: LabelRenderParams): {
  svg: string;
  width: number;
  height: number;
} {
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

export function triggerSvgLabelDownload(svg: string, sku: string) {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sku}-label.svg`;
  a.click();
  URL.revokeObjectURL(url);
}

export function triggerPngLabelDownload(
  svg: string,
  width: number,
  height: number,
  sku: string
) {
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((pngBlob) => {
        if (!pngBlob) return;
        const pngUrl = URL.createObjectURL(pngBlob);
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `${sku}-label.png`;
        a.click();
        URL.revokeObjectURL(pngUrl);
      }, 'image/png');
    }
    URL.revokeObjectURL(url);
  };
  img.src = url;
}

export function printLabelSvgsViaIframe(svgs: string[], columns = 2) {
  const cardsHtml = svgs.map((s) => `<div class="label-cell">${s}</div>`).join('');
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
      grid-template-columns: repeat(${columns}, 1fr);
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
}
