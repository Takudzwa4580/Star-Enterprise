import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ');
}
export function Button({
  children,
  variant = 'primary',
  className,
  onClick,
  type = 'button',
  disabled,
}: {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'lime';
  className?: string;
  onClick?: () => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
}) {
  const variants = {
    primary: 'bg-[#174A24] text-white hover:bg-[#103719]',
    secondary: 'bg-white text-[#174A24] border border-[#DCE4D9] hover:bg-[#F3F7F1]',
    ghost: 'text-[#667069] hover:bg-[#F2F6F0] hover:text-[#174A24]',
    danger: 'bg-[#fff2f1] text-[#b42318] hover:bg-[#ffe6e3]',
    lime: 'bg-[#A3E635] text-[#163e1f] hover:bg-[#b7ef55]',
  };
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-[12px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50',
        variants[variant],
        className,
      )}
    >
      {children}
    </button>
  );
}
export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'green' | 'orange' | 'red' | 'blue' | 'neutral' | 'purple';
}) {
  const tones = {
    green: 'bg-[#e9f6e7] text-[#237237]',
    orange: 'bg-[#fff4df] text-[#a45e0a]',
    red: 'bg-[#ffeded] text-[#b42318]',
    blue: 'bg-[#e9f1fb] text-[#315f8f]',
    neutral: 'bg-[#f0f3ef] text-[#667069]',
    purple: 'bg-[#f0eafa] text-[#68518a]',
  };
  return (
    <span
      className={cn('inline-flex items-center rounded-full px-2 py-1 text-[10px] font-semibold', tones[tone])}
    >
      {children}
    </span>
  );
}
export function Card({
  children,
  className = '',
  title,
  action,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
  action?: ReactNode;
}) {
  return (
    <section className={cn('rounded-xl border border-[#E3E9E0] bg-white', className)}>
      {title && (
        <div className="flex items-center justify-between border-b border-[#edf1eb] px-4 py-3">
          <h2 className="text-[13px] font-semibold text-[#172019]">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="mb-1.5 block text-[11px] font-semibold text-[#56625a]">{children}</span>;
}
export function SearchBox({
  value,
  onChange,
  placeholder = 'Search…',
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <label
      className={cn(
        'flex min-w-0 items-center gap-2 rounded-lg border border-[#E1E7DF] bg-white px-3 py-2 text-[#8a938c] focus-within:border-[#174A24] focus-within:ring-2 focus-within:ring-[#174A24]/10',
        className,
      )}
    >
      <Search size={15} />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent text-[12px] text-[#172019] outline-none placeholder:text-[#9ba49d]"
      />
    </label>
  );
}
export function PageHeader({
  meta,
  action,
  children,
}: {
  meta: { title: string; eyebrow: string; description: string };
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#849087]">
          {meta.eyebrow} <span className="mx-1 text-[#c2cac1]">/</span> Main Branch
        </div>
        <h1 className="text-[24px] font-semibold tracking-[-0.035em] text-[#172019]">{meta.title}</h1>
        <p className="mt-1 text-[12px] text-[#7b857c]">{meta.description}</p>
      </div>
      <div className="flex items-center gap-2">
        {children}
        {action}
      </div>
    </div>
  );
}
