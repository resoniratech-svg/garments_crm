import React from 'react';
import { DispatchMode, TransportDetails } from '@/types/erp';

const DISPATCH_MODES: DispatchMode[] = [
  'Own Fleet',
  'Courier / Parcel',
  'Transport / Lorry',
  'Other',
];

interface TransportDetailsFieldsProps {
  value: TransportDetails;
  onChange: (next: TransportDetails) => void;
}

export const DEFAULT_TRANSPORT_DETAILS: TransportDetails = {
  dispatchMode: 'Courier / Parcel',
  customDispatchMode: '',
  carrierName: '',
  trackingOrVehicleRef: '',
  driverName: '',
  driverPhone: '',
  driverContact: '',
  dispatchNotes: '',
};

export function isValidIndianMobile(phone?: string): boolean {
  if (!phone || !phone.trim()) return true;
  return /^\+91[0-9]{10}$/.test(phone.trim());
}

export const TransportDetailsFields: React.FC<TransportDetailsFieldsProps> = ({
  value,
  onChange,
}) => {
  const phoneVal = value.driverPhone ?? '';
  const phoneInvalid = phoneVal.trim().length > 0 && !isValidIndianMobile(phoneVal);

  const syncDriverContact = (name?: string, phone?: string) =>
    [name?.trim(), phone?.trim()].filter(Boolean).join(' • ');

  const handlePhoneChange = (raw: string) => {
    const cleaned = raw.replace(/[^\d+]/g, '');
    let nextPhone = cleaned;
    if (cleaned.length > 0) {
      if (cleaned.startsWith('+91')) {
        nextPhone = '+91' + cleaned.slice(3).replace(/\D/g, '').slice(0, 10);
      } else if (cleaned.startsWith('91') && cleaned.length > 2) {
        nextPhone = '+91' + cleaned.slice(2).replace(/\D/g, '').slice(0, 10);
      } else if (!cleaned.startsWith('+')) {
        nextPhone = '+91' + cleaned.replace(/\D/g, '').slice(0, 10);
      }
    }
    onChange({
      ...value,
      driverPhone: nextPhone,
      driverContact: syncDriverContact(value.driverName, nextPhone),
    });
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
      <p className="text-xs font-semibold text-slate-800">Transport & Logistics Details</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Dispatch Mode
          </label>
          <select
            value={value.dispatchMode ?? 'Courier / Parcel'}
            onChange={(e) =>
              onChange({
                ...value,
                dispatchMode: e.target.value as DispatchMode,
                customDispatchMode:
                  e.target.value === 'Other' ? value.customDispatchMode ?? '' : '',
              })
            }
            className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
          >
            {DISPATCH_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        {value.dispatchMode === 'Other' && (
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Specify Dispatch Mode
            </label>
            <input
              type="text"
              required
              value={value.customDispatchMode ?? ''}
              onChange={(e) => onChange({ ...value, customDispatchMode: e.target.value })}
              placeholder="e.g. Air Cargo / Rail Parcel"
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Carrier / Transport Name
          </label>
          <input
            type="text"
            value={value.carrierName ?? ''}
            onChange={(e) => onChange({ ...value, carrierName: e.target.value })}
            placeholder="e.g. BlueDart / VRL Logistics / Company Van"
            className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Tracking / LR / Vehicle #
          </label>
          <input
            type="text"
            value={value.trackingOrVehicleRef ?? ''}
            onChange={(e) => onChange({ ...value, trackingOrVehicleRef: e.target.value })}
            placeholder="e.g. AWB-892104 / KA-01-TR-4421"
            className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Driver Name (Optional)
          </label>
          <input
            type="text"
            value={value.driverName ?? ''}
            onChange={(e) =>
              onChange({
                ...value,
                driverName: e.target.value,
                driverContact: syncDriverContact(e.target.value, value.driverPhone),
              })
            }
            placeholder="e.g. Ramesh"
            className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Driver Phone (Optional)
          </label>
          <input
            type="tel"
            value={phoneVal}
            onChange={(e) => handlePhoneChange(e.target.value)}
            pattern="^\+91[0-9]{10}$"
            title="Phone number must start with +91 followed by 10 digits"
            placeholder="+919876543210"
            className={`w-full h-9 px-3 rounded-lg border bg-white text-xs font-mono ${
              phoneInvalid ? 'border-rose-400 focus:ring-rose-200' : 'border-slate-200'
            }`}
          />
          {phoneInvalid && (
            <p className="text-[11px] text-rose-600 mt-1">
              Must start with +91 followed by 10 digits (e.g. +919876543210).
            </p>
          )}
        </div>
      </div>
      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1">
          Dispatch Notes / Gate Pass Remarks (Optional)
        </label>
        <input
          type="text"
          value={value.dispatchNotes ?? ''}
          onChange={(e) => onChange({ ...value, dispatchNotes: e.target.value })}
          placeholder="e.g. 4 sealed cartons, handle with care..."
          className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs"
        />
      </div>
    </div>
  );
};
