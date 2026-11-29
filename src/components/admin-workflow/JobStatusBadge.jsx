function badgeClass(tone) {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200/90'
    case 'sky':
      return 'bg-sky-50 text-sky-900 ring-1 ring-sky-200/90'
    case 'red':
      return 'bg-rose-50 text-rose-800 ring-1 ring-rose-200/90'
    case 'amber':
      return 'bg-amber-50 text-amber-900 ring-1 ring-amber-200/90'
    case 'slate':
      return 'bg-slate-100 text-slate-700 ring-1 ring-slate-200/90'
    case 'violet':
      return 'bg-violet-50 text-violet-900 ring-1 ring-violet-200/90'
    case 'rose':
      return 'bg-rose-50 text-rose-800 ring-1 ring-rose-200/90'
    case 'orange':
      return 'bg-orange-50 text-orange-950 ring-1 ring-orange-200/90'
    default:
      return 'bg-amber-50 text-amber-900 ring-1 ring-amber-200/90'
  }
}

/** @param {{ label: string, tone?: string }} props */
export default function JobStatusBadge({ label, tone = 'amber' }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-bold leading-tight ${badgeClass(tone)}`}
    >
      {label}
    </span>
  )
}

export { badgeClass }
