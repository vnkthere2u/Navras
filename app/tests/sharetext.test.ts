import { describe, it, expect } from 'vitest';
import { cleanSharedText, looksLikeInstructions, namesMissingFile } from '../src/lib/share';
import { senderDomain } from '../src/lib/ingest/extract';

describe('shared text', () => {
  const acrobat = 'Emailing DOC-20261006-WA0011.pdf\nEdit, Sign and Share PDF files on the go. Download the Acrobat Reader app: https://adobeacrobat.app.link/Abc123xyz';
  it('drops the sharing app caption and promos', () => {
    expect(cleanSharedText(acrobat)).toBe('');
    expect(namesMissingFile(acrobat)).toBe(true);
    expect(cleanSharedText('Pay maid 5000 on 1st\nSent from my iPhone')).toBe('Pay maid 5000 on 1st');
  });
  it('keeps real instructions; long text is read like an email', () => {
    expect(looksLikeInstructions('Pay rent 25000 on 5th every month\nCall mom tomorrow 6pm')).toBe(true);
    expect(looksLikeInstructions('Dear customer, your electricity bill for November is ready. '.repeat(10))).toBe(false);
  });
});

describe('relay and phone key senders the same way', () => {
  for (const f of ['Trip.com <en_flight@trip.com>', 'Asha K <asha.k@gmail.com>', 'alerts@hdfcbank.net', 'Me <Me.Myself@Outlook.com>'])
    it(f, async () => {
      const path = new URL('../../relay/src/sender.ts', import.meta.url).href;   // relay code: loaded at run time, type-checked by the relay build
      const { senderKey } = await import(/* @vite-ignore */ path);
      expect(senderKey(f)).toBe(senderDomain(f));
    });
});
