/**
 * Start/end datetime controls for GPS CSV/GeoJSON export.
 * @param {{
 *   startValue: string,
 *   endValue: string,
 *   onStartChange: (value: string) => void,
 *   onEndChange: (value: string) => void,
 *   onReset?: () => void,
 *   hint?: string,
 * }} props
 */
export default function GpsExportRangeControls({
  startValue,
  endValue,
  onStartChange,
  onEndChange,
  onReset,
  hint = '',
}) {
  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2.5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
          Export time range
        </p>
        {onReset ? (
          <button
            type="button"
            onClick={onReset}
            className="text-[11px] font-semibold text-brand-700 hover:underline"
          >
            Reset to default
          </button>
        ) : null}
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        <label className="min-w-[10rem] flex-1 text-[11px] font-semibold text-slate-600">
          From
          <input
            type="datetime-local"
            step={60}
            value={startValue}
            onChange={(e) => onStartChange(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[12px] font-medium text-slate-900"
          />
        </label>
        <label className="min-w-[10rem] flex-1 text-[11px] font-semibold text-slate-600">
          To
          <input
            type="datetime-local"
            step={60}
            value={endValue}
            onChange={(e) => onEndChange(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[12px] font-medium text-slate-900"
          />
        </label>
      </div>
      {hint ? <p className="mt-1.5 text-[10px] leading-snug text-slate-500">{hint}</p> : null}
    </div>
  )
}
