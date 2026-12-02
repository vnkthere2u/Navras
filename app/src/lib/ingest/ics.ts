// Minimal iCalendar (.ics) reader for family calendars / birthday exports.

export interface IcsEvent { summary: string; start?: string; yearly: boolean; description?: string }

export function parseIcs(text: string): IcsEvent[] {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  const events: IcsEvent[] = [];
  for (const block of unfolded.split('BEGIN:VEVENT').slice(1)) {
    const body = block.split('END:VEVENT')[0];
    const get = (k: string) => body.match(new RegExp(`^${k}(?:;[^:]*)?:(.*)$`, 'm'))?.[1]?.trim();
    const dt = get('DTSTART');
    let start: string | undefined;
    if (dt) {
      const m = dt.match(/^(\d{4})(\d{2})(\d{2})/);
      if (m) start = `${m[1]}-${m[2]}-${m[3]}`;
    }
    events.push({
      summary: (get('SUMMARY') ?? 'Event').replace(/\\,/g, ',').replace(/\\n/g, ' '),
      start,
      yearly: /FREQ=YEARLY/i.test(get('RRULE') ?? ''),
      description: get('DESCRIPTION')
    });
  }
  return events;
}

export function birthdayName(summary: string): string | undefined {
  const m = summary.match(/^(.*?)(?:'s)?\s+(birthday|bday|b'day|anniversary)/i) ?? summary.match(/(?:birthday|bday)\s*(?:of|:|-)\s*(.+)$/i);
  return m?.[1]?.trim() || undefined;
}
