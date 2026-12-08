'use client';

import Link from 'next/link';
import type { Locale } from '@makan/shared';
import { getDict } from '@/lib/i18n';
import { Icon, Logo } from './icons';

/** Arabic-Indic digits and thousands separators → number (or null when empty/invalid). */
export function parseNum(s: string): number | null {
  const ascii = s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[,،\s]/g, '').replace('٫', '.');
  if (!ascii) return null;
  const n = Number(ascii);
  return Number.isFinite(n) ? n : null;
}

export function TopBar({ locale, title, back, right }: { locale: Locale; title?: string; back?: string; right?: React.ReactNode }) {
  const t = getDict(locale);
  return (
    <header className="sticky top-0 z-30 bg-[#f4f4f4]/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4">
        {back ? (
          <Link href={back} aria-label={t.back} className="grid h-10 w-10 place-items-center rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.06)] hover:bg-sand-50">
            <Icon name="chevron" className="ltr:rotate-180" />
          </Link>
        ) : (
          <Link href={`/${locale}`} className="flex items-center gap-1.5"><Logo size={30} /><span className="text-lg font-semibold tracking-tight">{t.brand}</span></Link>
        )}
        {title && <h1 className="truncate text-[16px] font-semibold">{title}</h1>}
        <div className="ms-auto flex items-center gap-2">{right}</div>
      </div>
    </header>
  );
}

/**
 * A labelled form field. Use `group` for chip groups and other multi-control fields: a <label>
 * would name only the first control inside it.
 */
export function Field({ label, hint, error, children, optional, group = false }: { label: string; hint?: React.ReactNode; error?: string | null; optional?: string; group?: boolean; children: React.ReactNode }) {
  const Tag = group ? 'div' : 'label';
  return (
    <Tag className="block" {...(group ? { role: 'group', 'aria-label': label } : {})}>
      <span className="mb-1.5 flex items-baseline gap-1.5 text-[13.5px] font-medium">
        {label}{optional && <span className="text-[12px] font-normal text-muted">({optional})</span>}
      </span>
      {children}
      {error ? <span className="mt-1 block text-[12.5px] text-red-600">{error}</span> : hint ? <span className="mt-1 block text-[12.5px] text-muted">{hint}</span> : null}
    </Tag>
  );
}

export const inputCls = 'h-12 w-full rounded-2xl border border-sand-200 bg-white px-3.5 text-[15px] outline-none transition focus:border-brand-600 focus:ring-2 focus:ring-brand-100 disabled:bg-sand-100';

export function NumberInput({ value, onChange, placeholder, suffix, grouping = false, ...rest }: {
  value: number | null | undefined; onChange: (v: number | null) => void; placeholder?: string; suffix?: string; grouping?: boolean;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const shown = value == null ? '' : grouping ? value.toLocaleString('en-US') : String(value);
  return (
    <div className="relative">
      <input inputMode="decimal" dir="ltr" value={shown} placeholder={placeholder}
        onChange={(e) => onChange(parseNum(e.target.value))}
        className={`${inputCls} text-start ${suffix ? 'pe-14' : ''}`} {...rest} />
      {suffix && <span className="pointer-events-none absolute inset-y-0 end-3.5 grid place-items-center text-sm text-muted">{suffix}</span>}
    </div>
  );
}

/** Single-choice chips. `allowNone` lets a second tap clear the value. */
export function Chips<T extends string | number>({ options, value, onChange, allowNone = false }: {
  options: Array<{ value: T; label: string }>; value: T | null | undefined; onChange: (v: T | null) => void; allowNone?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={String(o.value)} type="button" role="radio" aria-checked={on}
            onClick={() => onChange(on && allowNone ? null : o.value)}
            className={`h-10 min-w-11 rounded-full border px-4 text-[14px] transition ${on ? 'border-brand-700 bg-brand-700 text-white' : 'border-sand-200 bg-white hover:border-brand-500'}`}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function MultiChips({ options, value, onChange }: { options: Array<{ value: string; label: string }>; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button key={o.value} type="button" aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== o.value) : [...value, o.value])}
            className={`inline-flex h-9 items-center gap-1 rounded-full border px-3.5 text-[13.5px] transition ${on ? 'border-brand-700 bg-brand-50 text-brand-700' : 'border-sand-200 bg-white hover:border-brand-500'}`}>
            {on && <Icon name="check" size={14} />}{o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-6 w-11 rounded-full bg-sand-200 transition peer-checked:bg-brand-700 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-200" />
        <span className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all start-0.5 peer-checked:start-[22px]" />
      </span>
      <span><span className="block text-[14px] font-medium">{label}</span>{hint && <span className="block text-[12.5px] text-muted">{hint}</span>}</span>
    </label>
  );
}

export function Button({ children, variant = 'primary', loading, className = '', ...rest }: {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; loading?: boolean;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const v = {
    primary: 'bg-brand-700 text-white hover:bg-brand-600 disabled:bg-brand-200',
    secondary: 'border border-sand-300 bg-white hover:border-ink disabled:opacity-50',
    ghost: 'hover:bg-sand-100 disabled:opacity-50',
    danger: 'border border-red-200 bg-white text-red-600 hover:bg-red-50',
  }[variant];
  return (
    <button type="button" {...rest} disabled={rest.disabled || loading}
      className={`inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 text-[15px] font-semibold transition ${v} ${className}`}>
      {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}

export function Spinner() {
  return <div className="grid min-h-[50dvh] place-items-center"><span className="h-8 w-8 animate-spin rounded-full border-[3px] border-brand-700 border-t-transparent" /></div>;
}
