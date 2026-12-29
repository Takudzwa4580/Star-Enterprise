import type { InputHTMLAttributes, ReactNode } from 'react';
import { Card, FieldLabel } from './controls';
export function Input({ label, className, ...rest }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={className ?? 'min-w-0'}>
      <FieldLabel>{label}</FieldLabel>
      <input className="field min-w-0" name={label} maxLength={120} {...rest} />
    </label>
  );
}
export function Select({ label, options }: { label: string; options: [string, string][] }) {
  return (
    <label className="min-w-0">
      <FieldLabel>{label}</FieldLabel>
      <select className="field" name={label}>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
export const accountOptions: [string, string][] = [
  ['USD_CASH', 'USD Cash'],
  ['USD_ONLINE', 'USD Online'],
];
export const currencyOptions: [string, string][] = [
  ['USD', 'USD'],
  ['ZiG', 'ZiG'],
];
export const Failure = ({ children }: { children: ReactNode }) =>
  children ? (
    <p role="alert" className="text-red-700">
      {children}
    </p>
  ) : null;
export function Stat({ label, value, detail, alert }: { label: string; value: string; detail: string; alert?: boolean }) {
  return (
    <Card className="min-w-0 p-4">
      <div className="text-[11px] text-[#758078]">{label}</div>
      <div className={'mt-2 text-lg font-semibold tabular-nums ' + (alert ? 'text-[#b42318]' : 'text-[#172019]')}>
        {value}
      </div>
      <div className="mt-1 text-[10px] text-[#7b857c]">{detail}</div>
    </Card>
  );
}
