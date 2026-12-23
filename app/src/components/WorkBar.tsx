import { useStore } from '../lib/store';

/** Shown on every screen while Navras is working — documents being read, mail being read, saved
 *  policies being checked — so it's clear something is happening and nothing was lost. */
export function WorkBar() {
  const work = useStore(s => s.work);
  const sync = useStore(s => s.syncProgress);
  const job = work ?? (sync && sync.total > 0 ? { label: `Reading your mail · ${Math.min(sync.done + 1, sync.total)} of ${sync.total}`, done: sync.done, total: sync.total, detail: undefined as string | undefined } : undefined);
  if (!job) return null;
  // Each item counts in full once done; the one being read shows as half-way.
  const pct = Math.min(99, Math.round(((job.done + 0.5) / Math.max(1, job.total)) * 100));
  return (
    <div className="pointer-events-none fixed inset-x-0 z-[60] mx-auto max-w-lg px-3" style={{ top: 'calc(6px + var(--safe-top))' }} role="status" aria-live="polite">
      <div className="glass overflow-hidden rounded-2xl px-3.5 py-2 shadow-[0_10px_30px_-18px_rgba(40,25,10,.55)] ring-1 ring-[#191714]/[.06]">
        <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#191714]">
          <span className="relative flex h-2 w-2 shrink-0"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#2F6B2A] opacity-50" /><span className="relative inline-flex h-2 w-2 rounded-full bg-[#2F6B2A]" /></span>
          <span className="min-w-0 flex-1 truncate">{job.label}{job.detail ? <span className="font-normal text-[#6E675D]"> · {job.detail}</span> : null}</span>
          <span className="num shrink-0 text-[#6E675D]">{pct}%</span>
        </div>
        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#191714]/[.07]"><div className="h-full rounded-full bg-[#2F6B2A] transition-[width] duration-500" style={{ width: `${pct}%` }} /></div>
      </div>
    </div>
  );
}
