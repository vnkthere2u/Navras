import { CalendarDays, MapPin, Video, UserRound, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { fmtTimeRange, localParts } from '../lib/calendar';
import { longDate } from '../lib/format';
import { Sheet } from './ui';

const RESPONSE: Record<string, string> = { accepted: 'Going', tentative: 'Maybe', 'needs-action': 'Not answered yet', declined: 'Declined' };

/** Details of a calendar event (read-only: answer invites in your mail or Google Calendar). */
export function EventSheet({ id, occurrence, onClose }: { id: string; occurrence?: string; onClose: () => void }) {
  const e = useStore(s => s.data.events?.find(x => x.id === id));
  const update = useStore(s => s.update);
  if (!e) return null;
  const start = occurrence ?? e.start;
  const day = localParts(start).date;
  const map = e.location && !/^https?:/i.test(e.location) ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.location)}` : undefined;
  const row = (Icon: typeof MapPin, label: string, value: React.ReactNode) => (
    <div className="flex items-start gap-3 border-t border-[#EAE2D7] py-3 first:border-0">
      <Icon size={18} className="mt-0.5 shrink-0 text-[#6E675D]" />
      <div className="min-w-0 flex-1"><div className="text-[11.5px] font-semibold text-[#6E675D]">{label}</div><div className="break-words text-[14.5px]">{value}</div></div>
    </div>
  );
  return (
    <Sheet open onClose={onClose} title={e.title}>
      <div className="space-y-3 pb-4">
        <div className="rounded-2xl bg-[#F3D9A4]/50 px-4">
          {row(CalendarDays, longDate(day), <>{fmtTimeRange(e, start)}{e.rrule ? ' · repeats' : ''}{e.status === 'tentative' ? ' · tentative' : ''}</>)}
          {e.location && row(MapPin, 'Where', map ? <a className="font-semibold text-[#24527F] underline" href={map} target="_blank" rel="noreferrer">{e.location}</a> : e.location)}
          {e.organizer && row(UserRound, 'Organiser', <>{e.organizer}{e.response ? <span className="text-[#6E675D]"> · you: {RESPONSE[e.response]}</span> : null}</>)}
        </div>
        {e.link && (
          <a href={e.link} target="_blank" rel="noreferrer" className="pressable flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#191714] text-[14.5px] font-bold text-white"><Video size={18} /> Join the call</a>
        )}
        {e.notes && (
          <details className="rounded-2xl bg-[#191714]/[.04] px-4 py-3">
            <summary className="cursor-pointer text-[13px] font-semibold">Details</summary>
            <p className="mt-2 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[#6E675D]">{e.notes}</p>
          </details>
        )}
        <div className="flex items-center justify-between pt-1 text-[11.5px] text-[#6E675D]">
          <span>{e.origin === 'google' ? 'From your Google Calendar' : 'From an invite email'}</span>
          {!(e.series || e.rrule) && <button onClick={() => update(d => { const x = d.events?.find(y => y.id === id); if (x) x.hidden = true; }).then(onClose)} className="inline-flex items-center gap-1 font-semibold text-[#B4441C]"><Trash2 size={13} /> Remove from Navras</button>}
        </div>
        {(e.series || e.rrule) && (
          // A repeating event: just this time, or every repeat (and they never come back with a sync).
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button onClick={() => update(d => { const x = d.events?.find(y => y.id === id); if (!x) return; x.hidden = true; if (x.series) d.calendarKeepSeries = [...new Set([...(d.calendarKeepSeries ?? []), x.series])]; }).then(onClose)}
              className="pressable rounded-2xl bg-[#191714]/[.05] py-2.5 text-[12.5px] font-semibold text-[#B4441C]">Remove this one</button>
            <button onClick={() => update(d => { const x = d.events?.find(y => y.id === id); if (!x) return; const sid = x.series ?? x.key; d.calendarHiddenSeries = [...new Set([...(d.calendarHiddenSeries ?? []), sid])]; d.calendarKeepSeries = (d.calendarKeepSeries ?? []).filter(k => k !== sid); for (const y of d.events ?? []) if ((x.series && y.series === x.series) || y.id === x.id) y.hidden = true; }).then(onClose)}
              className="pressable rounded-2xl bg-[#B4441C] py-2.5 text-[12.5px] font-semibold text-white">Remove all repeats</button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
