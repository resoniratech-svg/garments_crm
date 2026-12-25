import React from 'react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { TenantConfig } from '@/types/erp';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Resonira Technologies brand mark — belongs exclusively to the SaaS product shell,
 * login page, Platform Console, and product footer.
 */
export const ResoniraLogoMark: React.FC<{ className?: string; size?: number }> = ({
  className,
  size = 32,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 36 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect width="36" height="36" rx="9" fill="url(#resonira-grad)" />
    <path
      d="M11 25V11H19.5C22.2614 11 24.5 13.0147 24.5 15.5C24.5 17.6486 22.8427 19.4465 20.62 19.895L25 25H20.8L16.9 20.2H14.5V25H11ZM14.5 17.2H19.1C20.1493 17.2 21 16.4389 21 15.5C21 14.5611 20.1493 13.8 19.1 13.8H14.5V17.2Z"
      fill="white"
    />
    <circle cx="25.5" cy="11.5" r="2.2" fill="#A5B4FC" />
    <defs>
      <linearGradient id="resonira-grad" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
        <stop stopColor="#4F46E5" />
        <stop offset="1" stopColor="#7C3AED" />
      </linearGradient>
    </defs>
  </svg>
);

/**
 * Tenant-specific placeholder emblem — dynamically themed with tenant accent colour.
 */
export const TenantLogoMark: React.FC<{
  tenant: Pick<TenantConfig, 'logoVariant' | 'logoUrl' | 'theme' | 'name'>;
  size?: number;
  className?: string;
}> = ({ tenant, size = 34, className }) => {
  if (tenant.logoUrl) {
    return (
      <img
        src={tenant.logoUrl}
        alt={`${tenant.name} logo`}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className={cn(
          'rounded-[10px] object-cover border border-white/15 bg-white shrink-0',
          className
        )}
      />
    );
  }

  const { accent, accentHover } = tenant.theme;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label={`${tenant.name} logo`}
    >
      <rect width="36" height="36" rx="10" fill={accent} />
      <rect
        x="1"
        y="1"
        width="34"
        height="34"
        rx="9"
        stroke="white"
        strokeOpacity="0.18"
        strokeWidth="1.2"
      />
      {tenant.logoVariant === 'hex' && (
        <g>
          <path
            d="M18 7.5L26.5 12.4V22.2L18 27.1L9.5 22.2V12.4L18 7.5Z"
            stroke="white"
            strokeWidth="2.1"
            fill={accentHover}
            fillOpacity="0.4"
          />
          <circle cx="18" cy="17.3" r="3.2" fill="white" />
        </g>
      )}
      {tenant.logoVariant === 'prism' && (
        <g>
          <path
            d="M18 8L27 24.5H9L18 8Z"
            stroke="white"
            strokeWidth="2.1"
            strokeLinejoin="round"
            fill={accentHover}
            fillOpacity="0.45"
          />
          <path d="M18 14L22 22H14L18 14Z" fill="white" />
        </g>
      )}
      {tenant.logoVariant === 'orbit' && (
        <g>
          <circle cx="18" cy="18" r="7.5" stroke="white" strokeWidth="2.1" />
          <ellipse
            cx="18"
            cy="18"
            rx="11"
            ry="4.5"
            transform="rotate(-28 18 18)"
            stroke="white"
            strokeOpacity="0.85"
            strokeWidth="1.7"
          />
          <circle cx="18" cy="18" r="2.8" fill="white" />
        </g>
      )}
    </svg>
  );
};
