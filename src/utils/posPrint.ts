import { PosSaleRecord, TenantConfig } from '@/types/erp';

export function printPosReceiptHtml({
  sale,
  tenant,
  formatMoney,
  documentTitle = 'Store Tax Receipt',
}: {
  sale: PosSaleRecord;
  tenant: TenantConfig;
  formatMoney: (amount: number) => string;
  documentTitle?: string;
}) {
  const win = window.open('', '_blank', 'width=940,height=800');
  if (!win) return;

  const rowsHtml = sale.lines
    .map(
      (l, idx) => `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;text-align:center;">${idx + 1}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-family:'SFMono-Regular',Consolas,monospace;font-weight:600;color:#0f172a;">${l.sku}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f172a;">${l.productName}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:right;">${l.quantity}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:right;">${formatMoney(l.unitPrice)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;color:#0f172a;">${formatMoney(l.quantity * l.unitPrice)}</td>
      </tr>
    `
    )
    .join('');

  win.document.write(`
    <!doctype html>
    <html>
      <head>
        <title>${documentTitle} — ${sale.billNumber}</title>
        <style>
          @page { size: A4; margin: 16mm; }
          * { box-sizing: border-box; }
          body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0f172a; margin: 0; padding: 28px; background: #fff; }
          .sheet { max-width: 820px; margin: 0 auto; }
          .top-bar { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 18px; border-bottom: 2px solid #1e293b; margin-bottom: 20px; }
          .company-name { font-size: 18px; font-weight: 800; color: #0f172a; margin: 0; }
          .company-meta { font-size: 11px; color: #64748b; margin: 4px 0 0; }
          .doc-box { text-align: right; }
          .doc-title { font-size: 11px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #4f46e5; margin: 0; }
          .doc-num { font-size: 18px; font-weight: 800; font-family: 'SFMono-Regular', Consolas, monospace; margin: 4px 0; color: #0f172a; }
          .status-pill { display: inline-block; padding: 3px 10px; border-radius: 999px; background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; font-size: 11px; font-weight: 700; }
          .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 18px; }
          .panel { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; background: #f8fafc; }
          .panel-title { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; margin: 0 0 8px; }
          .kv-row { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px; gap: 12px; }
          .kv-row:last-child { margin-bottom: 0; }
          .kv-label { color: #64748b; }
          .kv-val { font-weight: 600; color: #0f172a; text-align: right; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; margin-bottom: 18px; }
          th { background: #f1f5f9; color: #334155; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; padding: 10px 12px; text-align: left; border-bottom: 1px solid #cbd5e1; }
          .summary-wrap { display: flex; justify-content: flex-end; margin-bottom: 24px; }
          .summary-box { width: 300px; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; background: #f8fafc; font-size: 12px; }
          .sum-row { display: flex; justify-content: space-between; margin-bottom: 5px; color: #475569; }
          .sum-total { display: flex; justify-content: space-between; margin-top: 8px; padding-top: 8px; border-top: 2px solid #cbd5e1; font-size: 14px; font-weight: 800; color: #0f172a; }
          .footer-note { margin-top: 28px; padding-top: 10px; border-top: 1px dashed #cbd5e1; font-size: 10px; color: #94a3b8; display: flex; justify-content: space-between; }
          @media print { body { padding: 0; } }
        </style>
      </head>
      <body>
        <div class="sheet">
          <div class="top-bar">
            <div>
              <p class="company-name">${tenant.name}</p>
              <p class="company-meta">${sale.storeName} &bull; ${tenant.code}</p>
            </div>
            <div class="doc-box">
              <p class="doc-title">${documentTitle}</p>
              <p class="doc-num">${sale.billNumber}</p>
              <span class="status-pill">${sale.status}</span>
            </div>
          </div>

          <div class="two-col">
            <div class="panel">
              <p class="panel-title">Customer &amp; Store</p>
              <div class="kv-row"><span class="kv-label">Customer</span><span class="kv-val">${sale.customerName}</span></div>
              ${sale.customerPhone ? `<div class="kv-row"><span class="kv-label">Mobile</span><span class="kv-val" style="font-family:monospace;">${sale.customerPhone}</span></div>` : ''}
              <div class="kv-row"><span class="kv-label">Store Counter</span><span class="kv-val">${sale.storeName}</span></div>
              <div class="kv-row"><span class="kv-label">Date &amp; Time</span><span class="kv-val">${sale.timestamp}</span></div>
            </div>
            <div class="panel">
              <p class="panel-title">Billing &amp; Payment</p>
              <div class="kv-row"><span class="kv-label">Cashier</span><span class="kv-val">${sale.cashierName}</span></div>
              <div class="kv-row"><span class="kv-label">Payment Method</span><span class="kv-val">${sale.paymentMethod}</span></div>
              <div class="kv-row"><span class="kv-label">Bill Reference</span><span class="kv-val" style="font-family:monospace;">${sale.billNumber}</span></div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="width:40px;text-align:center;">#</th>
                <th style="width:140px;">SKU</th>
                <th>Product</th>
                <th style="width:70px;text-align:right;">Qty</th>
                <th style="width:95px;text-align:right;">Rate</th>
                <th style="width:110px;text-align:right;">Amount</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>

          <div class="summary-wrap">
            <div class="summary-box">
              <div class="sum-row"><span>Subtotal</span><span>${formatMoney(sale.subtotal)}</span></div>
              <div class="sum-row"><span>Discount</span><span>-${formatMoney(sale.discountTotal)}</span></div>
              <div class="sum-row"><span>Tax</span><span>${formatMoney(sale.taxTotal)}</span></div>
              ${sale.storeCreditApplied > 0 ? `<div class="sum-row" style="color:#047857;"><span>Store Credit Applied</span><span>-${formatMoney(sale.storeCreditApplied)}</span></div>` : ''}
              <div class="sum-total"><span>NET PAID</span><span>${formatMoney(sale.grandTotal)}</span></div>
            </div>
          </div>

          <div class="footer-note">
            <span>Thank you for shopping at ${tenant.name}!</span>
            <span>Receipt: ${sale.billNumber}</span>
          </div>
        </div>
      </body>
    </html>
  `);
  win.document.close();
  win.focus();
  win.print();
}
