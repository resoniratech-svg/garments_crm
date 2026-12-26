import { TenantConfig } from '@/types/erp';

export function formatINR(amount: number, symbol = '₹'): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  try {
    return `${sign}${symbol}${abs.toLocaleString('en-IN')}`;
  } catch {
    return `${sign}${symbol}${abs.toString()}`;
  }
}

export function formatTenantCurrency(
  tenant: Pick<TenantConfig, 'currency' | 'currencySymbol'> | null | undefined,
  amount: number
): string {
  const symbol = tenant?.currencySymbol ?? '₹';
  if (!tenant || tenant.currency === 'INR') {
    return formatINR(amount, symbol);
  }
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const locale = tenant.currency === 'EUR' ? 'de-DE' : 'en-US';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: tenant.currency,
      maximumFractionDigits: 0,
    }).format(safe);
  } catch {
    const sign = safe < 0 ? '-' : '';
    const abs = Math.abs(safe);
    return tenant.currency === 'EUR'
      ? `${sign}${abs.toLocaleString('de-DE')}\u00a0${symbol}`
      : `${sign}${symbol}${abs.toLocaleString('en-US')}`;
  }
}
