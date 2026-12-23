// The on-device ingestion pipeline:
//   raw email → MIME parse (+unwrap forwards) → forwarding-verification capture
//   → OTP firewall (destroy) → dedup → sender profile (track / ignore / forced category)
//   → schema.org JSON-LD → PDF attachments (unlock; ask the user if we can't) → investments
//   → generic extractor → drafts (with missing fields flagged for the user)

import type { IdentityProfile, PendingItem, SenderProfile, SourceRef, SectionId, EntityType } from '../types';
import { parseMime, htmlToText, type ParsedMail } from './mime';
import { parseFlightBooking, bookingToTrip } from './flights';
import { parseTrainTicket } from './trains';
import { otpFirewall, isForwardingVerification, extractVerification, redactCodes } from './firewall';
import { extractJsonLd, ldToTrip, ldToInvoice } from './jsonld';
import { ldToOrder, STATUS_LABEL } from './orders';
import { knownSender } from './knownSenders';
import { extractGeneric, senderDomain, senderName, classify, normalizeGlyphs, isPersonalMailDomain, institutionOf, planCycle, addCycle } from './extract';
import { extractPdfText, type PdfCell } from './pdf';
import { readLayout } from './layout';
import { readPasswordRule, ruleCandidates } from './pwrule';
import { parseInvestmentStatement, parseInvestmentEmail, type ParsedHolding } from './invest';
import { parseIcs, birthdayName } from './ics';
import { parseCalendar, type ParsedCalendar } from '../calendar';
import { learnFrom, TRANSACTIONAL, type Learned } from '../knowledge';
import { type EngineReader, type EngineResult, EngineBusy, NOISE, NOISE_LABEL, checkResult, requiredFor, reasonText } from '../engine';
import { fmtMoney, senderCurrency } from '../money';
import { parseVcf } from './vcf';
import { readXlsx, readCsv, holdingsFromSheets, asOfFromSheets } from './sheet';
import { randomId, sha256Hex } from '../crypto';
import { codesFromTicketPdfs } from './ticketdoc';
import { INSURANCE, readInsuranceMail } from './insurance';
import { routeDocument, isImageFile, type FileReader, type RouteCtx } from './router';

export interface IngestContext {
  mailboxId?: string;
  channel: SourceRef['channel'];
  identity: IdentityProfile;
  senders: SenderProfile[];
  seen: Set<string>;
  sample?: boolean;
  /** Persist a locked PDF (encrypted) so the user can unlock it later. Returns a blob id. */
  saveBlob?: (bytes: Uint8Array) => Promise<string>;
  /** Navras's reading engine (through the relay). Without it, the built-in readers work alone. */
  read?: EngineReader;
  /** Reads a mail with what is known about its sender (no AI), when Navras is sure. */
  knowledge?: (mail: { from?: string; subject?: string; text: string }) => Promise<EngineResult | undefined>;
  /** A company's format, learned from what the engine just read (labels only). */
  learn?: (l: Learned) => void;
  /** Reads the text in a photo (on the phone). */
  ocr?: (image: Blob) => Promise<string>;
  /** Navras's engine reviewing a shared or uploaded document (what it is, its details). */
  readFile?: FileReader;
  /** Progress of a long job (several attachments), for the bar on screen. */
  progress?: (label: string, done: number, total: number) => void;
  /** The check before saving a document's reading (ingest/review.ts). */
  hooks?: import('./review').ReviewHooks;
}

export interface IngestResult {
  text?: string;                  // a shared picture's text (read on the phone), when it wasn't a ticket
  items: PendingItem[];           // drafts waiting for review
  autoCommit: PendingItem[];      // sender already marked "track"
  blocked: { subject: string; reason: string }[];
  ignored: number;
  ignoredItems?: PendingItem[];
  mails?: { from?: string; subject: string }[];
  duplicates: number;
  verification?: { code?: string; link?: string };
  learnedPassword?: { sender: string; pattern?: string; password?: string };
  lockedPdf?: { sender: string; filename: string }[];
  /** Meeting invites and Google Calendar syncs, applied straight away (no Review). */
  calendars?: { cal: ParsedCalendar; source: SourceRef }[];
  log: string[];
}

const empty = (): IngestResult => ({ items: [], autoCommit: [], blocked: [], ignored: 0, duplicates: 0, log: [] });

type Push = (section: SectionId, summary: string, confidence: number, type: EntityType, data: any, extra?: Partial<PendingItem>) => void;

export async function ingestRawEmail(raw: Uint8Array | string, ctx: IngestContext): Promise<IngestResult> {
  const res = empty();
  const mails = await parseMime(raw);
  for (const m of mails) await ingestParsed(m, ctx, res);
  return res;
}

async function dedupKey(m: ParsedMail): Promise<string> {
  if (m.messageId) return m.messageId.toLowerCase();
  const att = m.attachments[0] ? await sha256Hex(new Uint8Array(m.attachments[0].content)) : '';
  return sha256Hex(`${senderDomain(m.from)}|${m.subject.toLowerCase().replace(/^(re|fwd?|fw):\s*/i, '')}|${m.date?.slice(0, 10)}|${att}`);
}

export function holdingDraft(h: ParsedHolding, platform: string, asOf?: string, isTxn = false) {
  return {
    assetClass: h.assetClass, name: h.name, isin: h.isin, folio: h.folio, platform,
    units: h.units, invested: h.invested ?? 0, costUnknown: h.invested == null,
    price: h.nav ?? (h.value && h.units ? h.value / h.units : undefined), pricedAt: asOf,
    asOf, transactions: h.transactions, txn: isTxn
  };
}

async function ingestParsed(m: ParsedMail, ctx: IngestContext, res: IngestResult) {
  if (isForwardingVerification(m)) {
    res.verification = extractVerification(m);
    res.log.push(`Forwarding confirmation captured from ${m.from}`);
    return;
  }
  const fw = otpFirewall(m);
  if (fw.blocked) {
    res.blocked.push({ subject: '(hidden)', reason: fw.reason ?? 'auth' });
    res.log.push('Authentication email destroyed by firewall');
    return;
  }
  if (fw.redact) {
    m.subject = redactCodes(m.subject) ?? '';
    m.text = redactCodes(m.text) ?? '';
    m.html = redactCodes(m.html);
    res.log.push('Delivery code removed from an order email');
  }
  m.subject = normalizeGlyphs(m.subject ?? '');
  m.text = normalizeGlyphs(m.text ?? '');
  if (m.html) m.html = normalizeGlyphs(m.html);
  (res.mails ??= []).push({ from: m.from, subject: m.subject });
  const key = await dedupKey(m);
  if (ctx.seen.has(key)) { res.duplicates++; return; }
  ctx.seen.add(key);

  const domain = senderDomain(m.from);
  // Mail from a personal mailbox (you forwarding a ticket from your own Gmail, a friend sending a
  // PDF) never follows a "this sender" rule — each one is judged on its own content.
  const personal = isPersonalMailDomain(domain.split('@').pop() ?? '');
  // Your own choice first; otherwise what Navras already knows about this company.
  const profile: SenderProfile | undefined = personal ? undefined : ctx.senders.find(s => s.sender === domain || s.sender === m.from) ?? knownSender(domain);
  // Mail from an ignored sender is still read, but parked in "Ignored" (not shown for review),
  // so it can be restored if ignoring was a mistake.
  const muted = profile?.decision === 'ignore';
  if (muted) ctx = { ...ctx, saveBlob: undefined };

  const source: SourceRef = { mailboxId: ctx.mailboxId, channel: ctx.channel, sender: m.from, subject: m.subject, messageId: key, receivedAt: m.date ?? new Date().toISOString(), sample: ctx.sample || undefined };
  const drafts: PendingItem[] = [];
  const push: Push = (section, summary, confidence, type, data, extra) =>
    drafts.push({ id: randomId(), source, section, summary, confidence, entity: { type, data }, ...extra });
  const forced = profile?.section;

  // 0. Calendar: a meeting invite (or its update/cancellation) or Navras Connect's Google Calendar
  //    sync is a calendar item and nothing else. Other mail that merely attaches an .ics (a flight,
  //    a webinar) is read as usual; its event is kept only if nothing else came out of the mail.
  let laterCal: ParsedCalendar[] | undefined;
  {
    const parts = m.attachments.filter(a => /text\/calendar|application\/ics/i.test(a.mimeType) || /\.ics$/i.test(a.filename));
    const cals = parts.map(a => parseCalendar(new TextDecoder().decode(a.content))).filter(c => c.events.length || c.sync);
    if (cals.length) {
      if (cals.some(c => c.sync || ['REQUEST', 'CANCEL', 'REPLY', 'COUNTER', 'DECLINECOUNTER', 'ADD'].includes(c.method ?? ''))) {
        (res.calendars ??= []).push(...cals.map(cal => ({ cal, source: { ...source, channel: 'calendar' as const } })));
        return;
      }
      laterCal = cals;
    }
  }

  // 1. schema.org JSON-LD
  for (const e of extractJsonLd(m.html)) {
    const trip = ldToTrip(e);
    if (trip?.start && trip.mode === 'event') { push('travel', `${trip.title} · ${String(trip.start).slice(0, 16).replace('T', ' ')}`, 0.95, 'ticket', nonNull({ kind: 'other', title: trip.title, start: String(trip.start).slice(0, 16), ref: trip.pnr })); continue; }
    if (trip?.start) { push('travel', `${trip.title}${trip.pnr ? ` · ${trip.mode === 'hotel' ? 'Confirmation' : 'PNR'} ${trip.pnr}` : ''}`, 0.95, 'trip', trip); continue; }
    const ord = ldToOrder(e, m.date ?? new Date().toISOString());
    if (ord) { push('orders', `${ord.merchant}: ${ord.items} · ${STATUS_LABEL[ord.status]}`, 0.95, 'order', ord); continue; }
    const inv = ldToInvoice(e);
    if (inv) push(forced ?? 'bills', inv.payee, 0.9, 'bill', { ...inv, category: 'other' }, { missing: inv.dueDate ? [] : ['dueDate'] });
  }

  // 2. PDF attachments — try the password rule printed in the email first, then the sender's
  //    remembered password, then the usual Indian statement patterns.
  const pdfNotes: string[] = [];
  const pdfTexts: string[] = [];
  const pdfNamed: { name: string; text: string; cells?: import('./pdf').PdfCell[] }[] = [];
  let engineRule: ReturnType<typeof readPasswordRule> | null | undefined;   // asked of the engine once, when a PDF stays locked
  const rule = readPasswordRule(`${m.text}\n${m.html ? m.html.replace(/<[^>]+>/g, ' ') : ''}`);
  for (const a of m.attachments) {
    if (!/pdf/i.test(a.mimeType) && !/\.pdf$/i.test(a.filename)) continue;
    try {
      const extra = [...ruleCandidates(rule, ctx.identity), ...(profile?.pdfPassword ? [profile.pdfPassword] : [])];
      let pdf = await extractPdfText(a.content, ctx.identity, profile?.pdfPasswordPattern ? [profile.pdfPasswordPattern] : undefined, extra);
      // Still locked: ask the engine how this bank makes the password (from the email's own words).
      if (pdf.locked && ctx.read && engineRule === undefined) {
        const r = await ctx.read({ from: m.from, subject: m.subject, date: m.date, text: (m.text.length > 200 || !m.html ? m.text : htmlToText(m.html)).slice(0, 6000) }).catch(() => undefined);
        engineRule = r?.password_rule ? readPasswordRule(`password: ${r.password_rule}`) ?? null : null;
      }
      if (pdf.locked && engineRule) {
        const more = ruleCandidates(engineRule, ctx.identity).filter(x => !extra.includes(x));
        if (more.length) pdf = await extractPdfText(a.content, ctx.identity, undefined, more);
      }
      const usedRule = engineRule ?? rule;
      if (pdf.locked) {
        (res.lockedPdf ??= []).push({ sender: domain, filename: a.filename });
        const blobId = ctx.saveBlob ? await ctx.saveBlob(a.content) : '';
        const section = forced ?? classify(m.subject, m.text).section;
        push(section, `Locked PDF from ${senderName(m.from)}: ${a.filename}`, 0.5, 'locked', { filename: a.filename }, { locked: { blobId, filename: a.filename, sender: domain, rule: usedRule?.describe, ruleJson: usedRule ? JSON.stringify(usedRule) : undefined, tried: extra.length } });
        continue;
      }
      if (pdf.passwordPattern || pdf.usedPassword) res.learnedPassword = { sender: domain, pattern: pdf.passwordPattern };
      pdf.text = normalizeGlyphs(pdf.text);
      pdfTexts.push(pdf.text);
      pdfNamed.push({ name: a.filename || 'document.pdf', text: pdf.text, cells: pdf.cells });
      const before = drafts.length;
      ingestDocumentText(pdf.text, m.from, m.subject, push, m.date, forced, pdf.cells);
      for (const d of drafts.slice(before)) {
        if (['card', 'bill', 'subscription'].includes(d.entity.type)) d.docText = pdf.text.slice(0, 8000);
        if (d.missing?.length) d.note = `Opened ${a.filename}${pdf.usedPassword ? ' (password worked)' : ''}, but couldn’t find ${d.missing.map(x => ({ outstanding: 'the amount due', dueDate: 'the due date', amount: 'the amount', validTill: 'the end date' } as Record<string, string>)[x] ?? x).join(' or ')} in it.`;
      }
      if (drafts.length === before) pdfNotes.push(`Opened ${a.filename} but found nothing to track in it.`);
    } catch (e: any) {
      res.log.push(`PDF ${a.filename} unreadable: ${e?.message ?? e}`);
      pdfNotes.push(`Couldn’t read ${a.filename}: ${e?.message ?? e}`);
    }
  }

  // 2a. A receipt's email body is its own summary ("Amount paid AED 74.00", "Dec 10, 2026–Jan 10, 2027").
  //     When a PDF was read as a subscription, the body's figures win and the PDF only fills gaps —
  //     invoice PDFs list pre-tax line amounts and lay periods out in columns.
  //     And when the body is plainly a complete subscription receipt, a PDF read as a bill is the same
  //     payment: the subscription is what this mail is about.
  const pdfDrafts = drafts.filter(d => !d.locked);
  const bodyText = pdfDrafts.length ? (m.text.length > 200 || !m.html ? m.text : htmlToText(m.html)) : '';
  const bodySub = bodyText ? extractGeneric(m.from, m.subject, bodyText, m.date, forced) : undefined;
  // Receipt mails often carry two PDFs (invoice + receipt) that read as a bill and a subscription:
  // they are all this one payment, so they become one subscription, with the body's figures.
  if (bodySub?.entity.type === 'subscription' && !bodySub.missing?.length && pdfDrafts.length === drafts.length && drafts.every(d => d.entity.type === 'bill' || d.entity.type === 'subscription')) {
    const docText = drafts.find(d => d.entity.type === 'subscription')?.docText ?? drafts[0].docText;
    const fromPdf = drafts.find(d => d.entity.type === 'subscription')?.entity.data ?? {};
    drafts.length = 0;
    push('subscriptions', bodySub.summary, bodySub.confidence, 'subscription', { ...Object.fromEntries(Object.entries(fromPdf).filter(([, v]) => v != null)), ...Object.fromEntries(Object.entries(bodySub.entity.data).filter(([, v]) => v != null)) }, { missing: [], docText });
  }
  if (drafts.some(d => d.entity.type === 'subscription')) {
    const g = bodyText ? extractGeneric(m.from, m.subject, bodyText, m.date, 'subscriptions') : undefined;
    if (g?.entity.type === 'subscription') {
      const bd = g.entity.data;
      for (const d of drafts) {
        if (d.entity.type !== 'subscription') continue;
        const x = d.entity.data;
        if (bd.amount != null) { x.amount = bd.amount; x.currency = bd.currency; }
        if (bd.validTill && (!bd.validEstimated || !x.validTill)) { x.validTill = bd.validTill; x.renewsOn = bd.renewsOn; x.validEstimated = bd.validEstimated; }
        if (bd.cycle && bd.cycle !== 'unknown') x.cycle = bd.cycle;
        for (const k of ['plan', 'lastCharged'] as const) if (bd[k] && !x[k]) x[k] = bd[k];
        // A plan's stated length (PDF: "Custom 12-month plan") beats the email's loose "monthly plan".
        const sold = planCycle([x.plan, bodyText, ...pdfTexts].filter(Boolean).join('\n'));
        if (sold && sold !== x.cycle) {
          x.cycle = sold;
          if (x.validEstimated && x.lastCharged) { x.validTill = addCycle(x.lastCharged, sold); x.renewsOn = x.validTill; }
        }
        d.missing = (['amount', 'validTill'] as const).filter(k => x[k] == null);
        if (!d.missing.length) { d.note = undefined; d.confidence = Math.max(d.confidence, 0.85); }
      }
    }
  }

  // 2b. Spreadsheet attachments (broker holdings exports)
  for (const a of m.attachments) {
    if (!/\.(xlsx|csv)$/i.test(a.filename)) continue;
    try {
      const sheets = /\.csv$/i.test(a.filename) ? readCsv(new TextDecoder().decode(a.content)) : readXlsx(a.content);
      const asOf = asOfFromSheets(sheets);
      for (const h of holdingsFromSheets(sheets)) push('investments', `${h.name} · ${h.units} units`, 0.9, 'holding', holdingDraft(h, senderName(m.from), asOf));
    } catch { res.log.push(`Spreadsheet ${a.filename} unreadable`); }
  }

  // 2c. Flight bookings: the body and every itinerary/e-ticket/receipt PDF are read together
  //     into ONE trip (legs, PNR, e-tickets, passengers, baggage, fare). A real itinerary always
  //     wins over a sender's usual category.
  {
    const body = m.text.length > 200 || !m.html ? m.text : htmlToText(m.html);
    // Train tickets (IRCTC e-ticket PDF or booking email) first: they also say "PNR".
    const train = [...pdfTexts, body].map(x => parseTrainTicket(x)).find(Boolean);
    if (train) {
      if (ctx.saveBlob) {
        const files: NonNullable<typeof train.files> = [];
        for (const a of m.attachments) if (/pdf/i.test(a.mimeType) || /\.pdf$/i.test(a.filename)) files.push({ blobId: await ctx.saveBlob(a.content), name: a.filename || 'ticket.pdf', mime: 'application/pdf' });
        if (files.length) train.files = files;
      }
      drafts.length = 0;
      pdfNotes.length = 0;
      push('travel', trainSummary(train), 0.95, 'trip', train);
    }
    const flight = train ? null : flightTrip([body, ...pdfTexts], m.subject, personal ? '' : senderName(m.from));
    if (flight) {
      const ld = drafts.find(d => d.entity.type === 'trip')?.entity.data;
      if (ld?.checkInUrl) flight.checkInUrl = ld.checkInUrl;
      // Keep every ticket / itinerary / invoice attached to the mail with the trip (encrypted).
      if (ctx.saveBlob) {
        const files: NonNullable<typeof flight.files> = [];
        for (const a of m.attachments) {
          if (!/pdf|image\//i.test(a.mimeType) && !/\.(pdf|jpe?g|png)$/i.test(a.filename)) continue;
          if (a.content.length > 15e6) continue;
          files.push({ blobId: await ctx.saveBlob(a.content), name: a.filename || 'ticket.pdf', mime: /pdf/i.test(a.mimeType) || /\.pdf$/i.test(a.filename) ? 'application/pdf' : a.mimeType });
        }
        if (files.length) flight.files = files;
      }
      flight.sourceText = [body, ...pdfTexts].join('\n\f\n').slice(0, 80000);
      drafts.length = 0;
      pdfNotes.length = 0;
      push('travel', flightSummary(flight), 0.95, 'trip', flight);
    }
  }

  // 2c. Documents you or your family sent (from a personal address, files attached: a forward to
  //     yourself, a family member's scans): each file is read like a document shared with Navras — the
  //     same readers, the same check before saving, the same learning — and filed on its own card.
  //     Pictures are read too. No engine read of the mail itself is needed.
  {
    const docFiles = m.attachments.filter(a => (/pdf/i.test(a.mimeType) || /\.pdf$/i.test(a.filename) || (isImageFile(a.filename, a.mimeType) && !a.contentId)) && a.content.length <= 15e6);
    const strongDraft = drafts.some(d => (d.entity.type === 'trip' && d.entity.data.legs?.length) || d.entity.type === 'holding');
    if (docFiles.length && !strongDraft && isPersonalMailDomain(domain.split('@').pop() ?? domain)) {
      const locked = drafts.filter(d => d.locked);
      drafts.length = 0; pdfNotes.length = 0;
      drafts.push(...locked);
      const rctx: RouteCtx = { identity: ctx.identity, saveBlob: ctx.saveBlob, ocr: ctx.ocr, readFile: ctx.readFile, builtIn: documentDrafts, hooks: ctx.hooks };
      const leftovers: typeof docFiles = [];
      for (const [i, a] of docFiles.entries()) {
        if (locked.some(d => d.locked?.filename === a.filename)) continue;
        ctx.progress?.(`Reading ${a.filename || 'attachment'}`, i, docFiles.length);
        const pre = pdfNamed.find(p => p.name === (a.filename || 'document.pdf'));
        const type = /pdf/i.test(a.mimeType) || /\.pdf$/i.test(a.filename) ? 'application/pdf' : a.mimeType || 'image/jpeg';
        const r = await routeDocument({ name: a.filename || (type === 'application/pdf' ? 'document.pdf' : 'photo.jpg'), type, bytes: a.content }, rctx, source, pre ? { text: pre.text, cells: pre.cells } : undefined).catch(() => undefined);
        if (!r || r.read.locked) { if (!r) leftovers.push(a); continue; }
        if (r.auto) res.autoCommit.push(r.auto);
        else if (r.review && r.read.chosen) res.items.push(r.review);
        else leftovers.push(a);
      }
      ctx.progress?.('', docFiles.length, docFiles.length);
      // Files that are none of the above (a letter, a photo of something else): kept as a note with them.
      if (leftovers.length) {
        const files: { blobId: string; name: string; mime: string }[] = [];
        if (ctx.saveBlob) for (const a of leftovers) files.push({ blobId: await ctx.saveBlob(a.content), name: a.filename || 'document', mime: a.mimeType || 'application/octet-stream' });
        res.autoCommit.push({ id: randomId(), source, section: 'notes', summary: m.subject || 'Documents', confidence: 0.9, entity: { type: 'note', data: { title: m.subject || 'Documents', body: [m.text.replace(/-{5,}\s*Forwarded message\s*-{5,}[\s\S]*$/i, '').trim().slice(0, 500), `From ${senderName(m.from)} · ${files.length} file${files.length > 1 ? 's' : ''}`].filter(Boolean).join('\n'), files: files.length ? files : undefined } } });
      }
      for (const d of drafts) res.items.push(d);
      return;
    }
  }

  // 2d. Navras's engine reads the whole mail (body + unlocked PDFs) and says what it is. Its answer is
  //     checked against the text (engine.ts) before it is used. Readers that are exact for their
  //     formats (flight/train tickets, fund statements, calendar) keep the final word.
  let engineAuto: boolean | undefined;
  let engineKind: string | undefined;
  // Navras's own readers are exact for these: no AI needed (a booked flight/train with its legs, a fund
  // statement or confirmation, an order update with its order number).
  const strong = drafts.some(d => (d.entity.type === 'trip' && d.entity.data.legs?.length) || d.entity.type === 'holding' || (d.entity.type === 'order' && d.entity.data.orderId && !(d.missing?.length)));
  if (ctx.read && !strong && !drafts.some(d => d.locked) && !laterCal) {
    const body = (m.text.length > 200 || !m.html ? m.text : htmlToText(m.html)) + linksOf(m.html);
    const files = m.attachments.filter(a => !/\.(ics|vcs)$/i.test(a.filename) && !/calendar/i.test(a.mimeType));
    // What Navras already knows about this company reads it with no AI; otherwise the engine does, and
    // the format it found is learned for next time.
    const allText = [m.subject, body, ...pdfTexts].join('\n');
    const known = ctx.knowledge ? await ctx.knowledge({ from: m.from, subject: m.subject, text: allText }).catch(() => undefined) : undefined;
    // Not worth the engine: no sign of a bill, statement, receipt, booking, order or fund transaction
    // anywhere in it, no PDF, and nothing the readers recognised. Filed away (restorable), no AI used.
    const docs = m.attachments.some(a => /pdf/i.test(a.mimeType) || /\.pdf$/i.test(a.filename) || (/^image\//i.test(a.mimeType) && !a.contentId));   // documents, ID photos (not inline logos)
    const worth = known || drafts.length || pdfTexts.length || docs || TRANSACTIONAL.test(`${m.subject}\n${allText.slice(0, 4000)}`);
    if (!worth) {
      res.ignored++;
      (res.ignoredItems ??= []).push({ id: randomId(), source, section: 'notes', summary: `Nothing to track: ${m.subject || '(no subject)'}`, confidence: 0.8, entity: { type: 'note', data: { title: m.subject || 'Email', body: '' } }, note: 'Filed away automatically' });
      return;
    }
    const er = known ?? await ctx.read({
      from: m.from, subject: m.subject, date: m.date, text: body,
      attachments: files.map(a => ({ name: a.filename || a.mimeType, text: pdfNamed.find(p => p.name === a.filename)?.text ?? '' })),
      hint: profile?.section ? `the person files mail from this sender under ${profile.section}` : undefined
    }).catch(e => { if (e instanceof EngineBusy) throw e; return undefined; });
    // Learned only from a reading that is accepted (filed) or is clear noise: a rejected reading
    // ("not a ticket", incomplete) never becomes a shared format.
    const lesson = er && !known && ctx.learn ? learnFrom({ ...er, ...checkResult(er, allText).result }, allText, m.from) : undefined;
    if (er) {
      engineKind = er.kind;
      const decided = await useEngine(er, { m, body, files, drafts, push, source, ctx, res, profile, muted, pdfTexts, pdfNamed });
      if (lesson && (decided === 'auto' || (decided === 'done' && NOISE.includes(er.kind)))) ctx.learn!(lesson);
      if (decided === 'done') return;
      if (decided === 'auto' || decided === 'review') engineAuto = decided === 'auto';
    }
  }

  if (laterCal && drafts.length === 0) { (res.calendars ??= []).push(...laterCal.map(cal => ({ cal, source: { ...source, channel: 'calendar' as const } }))); return; }

  // 3. Body text
  if (drafts.length === 0 && engineAuto === undefined) {
    const section = forced ?? classify(m.subject, m.text).section;
    if (section === 'investments') {
      const h = parseInvestmentEmail(m.subject, m.text);
      if (h) push('investments', `${h.name} · ${h.units > 0 ? '+' : ''}${h.units.toFixed(3)} units`, 0.8, 'holding', holdingDraft(h, senderName(m.from), m.date?.slice(0, 10), true));
      else res.log.push(`Investment email from ${senderName(m.from)} had no holding details (a CAS PDF is needed)`);
    } else {
      const g = extractGeneric(m.from, m.subject, m.text, m.date, forced);
      if (g) push(g.section, g.summary, g.confidence, g.entity.type, g.entity.data, { missing: g.missing, note: pdfNotes.join(' ') || (g.missing?.length && !m.attachments.some(a => /pdf/i.test(a.mimeType) || /\.pdf$/i.test(a.filename)) && /statement/i.test(m.subject) ? 'No PDF statement was attached to this email, so only the email text was read.' : undefined) });
    }
  }

  // A travel card with no route, flight, reference or ticket is useless: filed away instead.
  const empty = (d: PendingItem) => d.entity.type === 'trip' && !d.entity.data.legs?.length && !(d.entity.data.from && d.entity.data.to) && !d.entity.data.pnr && !d.entity.data.number && !d.entity.data.bookingNo && !d.entity.data.files?.length;
  if (drafts.length && drafts.every(empty)) {
    res.ignored++;
    (res.ignoredItems ??= []).push(...drafts.map(d => ({ ...d, summary: `Travel email with nothing to track: ${m.subject || '(no subject)'}`, note: 'Filed away automatically' })));
    return;
  }

  // Never drop a mail silently: if nothing could be read from it, it still goes to Review.
  if (drafts.length === 0) {
    const body = (m.text || '').replace(/\s+/g, ' ').trim().slice(0, 600);
    push(forced ?? 'notes', `Couldn’t tell what this is: ${m.subject || '(no subject)'}`, 0.2, 'note', { title: m.subject || 'Email', body });
  }
  // A confirmed booking is never silently parked, even from a sender you once ignored
  // (ignoring a travel site's offers must not hide your actual ticket).
  const booking = drafts.some(d => d.entity.type === 'trip' && d.entity.data.legs?.length);
  if (muted && !booking) { res.ignored++; (res.ignoredItems ??= []).push(...drafts.filter(d => !d.locked)); return; }
  // Mail read by Navras's engine is never left for you to sort: what matters is filed straight into
  // its section (an item missing a detail shows as such there), the rest is filed away (Review →
  // Ignored, 90 days). Review holds only documents that need their password.
  if (ctx.read) {
    res.items.push(...drafts.filter(d => d.locked));
    const open = drafts.filter(d => !d.locked);
    const unknown = (d: PendingItem) => d.entity.type === 'note' && /^Couldn’t tell what this is/.test(d.summary);
    // The engine's own reading is filed. Where it left the mail to the exact readers, only what those
    // are sure of is kept (a booked flight or train, a fund holding, a premium/EMI due, a ticket or trip the engine also saw).
    const sure = (d: PendingItem) => confirmedBooking(d) || d.entity.type === 'holding' || (d.entity.type === 'trip' && !!d.entity.data.legs?.length)
      || ((engineKind === 'insurance' || engineKind === 'loan') && d.entity.type === 'bill' && d.confidence >= 0.6)   // premium / EMI due
      || (engineKind === 'event_ticket' && d.entity.type === 'ticket') || (engineKind === 'travel' && d.entity.type === 'trip' && !!(d.entity.data.from && d.entity.data.to));
    // Complete readings are filed; a reading the engine couldn't complete waits in Review with what was
    // found and what is missing (its suggestions), for you to finish or ignore.
    const keep = open.filter(d => !unknown(d) && (engineAuto === true || sure(d) || (!engineKind && d.confidence >= 0.6)));
    const ask = engineAuto === false ? open.filter(d => !unknown(d) && !keep.includes(d)) : [];
    res.autoCommit.push(...keep);
    res.items.push(...ask);
    const away = open.filter(d => !keep.includes(d) && !ask.includes(d));
    if (away.length) { res.ignored++; (res.ignoredItems ??= []).push(...away.map(d => ({ ...d, summary: unknown(d) ? `Nothing to track: ${m.subject || '(no subject)'}` : d.summary, note: 'Filed away automatically' }))); }
    return;
  }
  if (drafts.length && drafts.every(confirmedBooking)) res.autoCommit.push(...drafts);
  else if (profile?.decision === 'track' && drafts.every(d => !d.locked && !(d.missing?.length))) res.autoCommit.push(...drafts);
  else res.items.push(...drafts);
}

const CYCLE: Record<string, 'weekly' | 'monthly' | 'quarterly' | 'yearly'> = { weekly: 'weekly', monthly: 'monthly', quarterly: 'quarterly', yearly: 'yearly', annual: 'yearly', annually: 'yearly' };
const BILL_CAT: Record<string, string> = { utility: 'utility', telecom: 'utility', internet: 'utility', rent: 'rent', education: 'education', tax: 'tax', insurance: 'insurance', loan: 'loan' };
const ORDER_ST = ['ordered', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'returned', 'refunded'];
/** Link targets in an HTML mail (booking references and dates often sit only in links). */
const linksOf = (html?: string) => {
  if (!html) return '';
  const hrefs = [...html.matchAll(/href\s*=\s*["']([^"']{12,600})["']/gi)].map(x => { try { return decodeURIComponent(x[1].replace(/&amp;/g, '&')); } catch { return x[1]; } }).filter(u => /[?&][a-z]/i.test(u));
  return hrefs.length ? `\nLinks: ${[...new Set(hrefs)].join('\n').slice(0, 2500)}` : '';
};
/** "AMOUNT PAID - AED 52.50" / "Total paid: ₹1,250": the figure printed on the paid line. */
const paidLine = (t: string): number | undefined => {
  const m = t.match(/(?:amount|total)\s+paid\s*[-:]?\s*(?:[A-Z]{3}|[₹$€£])?\s*([\d,]+(?:\.\d{1,2})?)/i);
  return m ? Number(m[1].replace(/,/g, '')) : undefined;
};
const nonNull = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== ''));

/** The engine's (checked) answer as a Navras item. */
export function engineEntity(kind: EngineResult['kind'], r: EngineResult, from: string | undefined, full: string, date?: string, subject = ''): { type: EntityType; section: SectionId; data: Record<string, unknown>; summary: string } | undefined {
  if (!['card_statement', 'bill', 'subscription', 'payment_receipt', 'order'].includes(kind)) return undefined;
  // A receipt is money already paid: never an open bill. A receipt for a plan that renews (a monthly
  // service, a membership) is a subscription.
  const head = `${subject}\n${full.slice(0, 4000)}`;
  const receipt = /\b(receipt|thank you for your (payment|purchase|order)|payment (received|successful|confirmed)|you('ve| have)? paid|amount paid|paid on)\b/i.test(head);
  const renews = !!CYCLE[(r.cycle ?? '').toLowerCase()] || !!planCycle(head) || /\b(subscription|your plan|membership|renew(s|al|ed)?|billing period|next (billing|payment|charge)|per month|\/\s?mo(nth)?|per year|\/\s?yr)\b/i.test(head);
  if ((kind === 'bill' || kind === 'payment_receipt') && !r.due_date && receipt && renews) kind = 'subscription';
  else if (kind === 'bill' && !r.due_date && receipt) kind = 'payment_receipt';
  const company = (kind === 'card_statement' ? institutionOf(from, full) : undefined) ?? r.company ?? senderName(from);
  const cur = r.currency ?? senderCurrency(from);
  const m = { date, subject };
  let type: EntityType, section: SectionId, data: Record<string, unknown>, summary: string;
  if (kind === 'card_statement') {
    type = 'card'; section = 'money';
    data = nonNull({ kind: 'credit_card', institution: company, last4: r.card_last4, currency: cur, outstanding: r.total_due, minDue: r.minimum_due, dueDate: r.due_date, statementDate: r.statement_date, limit: r.credit_limit });
    summary = `${company} card${r.card_last4 ? ` ••${r.card_last4}` : ''}${r.total_due != null ? ` · ${fmtMoney(r.total_due, cur ?? 'INR')} due${r.due_date ? ` by ${r.due_date}` : ''}` : ' statement'}`;
  } else if (kind === 'subscription') {
    type = 'subscription'; section = 'subscriptions';
    const cycle = planCycle([r.plan, full].filter(Boolean).join('\n')) ?? CYCLE[(r.cycle ?? '').toLowerCase()] ?? 'monthly';
    const paidOn = m.date?.slice(0, 10);
    const till = r.valid_till ?? (paidOn ? addCycle(paidOn, cycle) : undefined);
    data = nonNull({ merchant: company, plan: r.plan, amount: r.amount, currency: cur, cycle, lastCharged: paidOn, validTill: till, renewsOn: till, validEstimated: r.valid_till ? undefined : true, active: true });
    summary = `${company} subscription${r.amount != null ? ` · ${fmtMoney(r.amount, cur ?? 'INR')}` : ''}`;
  } else if (kind === 'order') {
    type = 'order'; section = 'orders';
    const st = ORDER_ST.includes(r.order_status ?? '') ? r.order_status : 'ordered';
    const at = m.date ?? new Date().toISOString();
    data = nonNull({ merchant: company, items: r.items ?? m.subject, status: st, statusAt: at, orderId: r.order_id, expected: r.expected_delivery, amount: r.amount, currency: cur, history: [{ status: st, at }] });
    summary = `${company}: ${r.items ?? m.subject}`;
  } else {
    type = 'bill'; section = 'bills';
    const paid = kind === 'payment_receipt' || !!r.paid;
    data = nonNull({ payee: company, category: BILL_CAT[(r.category ?? '').toLowerCase()] ?? 'other', amount: r.amount ?? r.total_due, currency: cur, dueDate: r.due_date, paid: paid || undefined, reference: r.reference, recurring: CYCLE[(r.cycle ?? '').toLowerCase()] ?? 'none' });
    summary = `${company}${(r.amount ?? r.total_due) != null ? ` · ${fmtMoney((r.amount ?? r.total_due)!, cur ?? 'INR')}${paid ? ' paid' : r.due_date ? ` due ${r.due_date}` : ''}` : ''}`;
  }
  return { type, section, data, summary };
}

/** Act on the engine's answer. 'done' = handled here (filed away or saved); 'auto' / 'review' = the
 *  mail's one draft is now in `drafts`, to be filed automatically or to wait in Review; undefined =
 *  the built-in readers carry on as before. */
async function useEngine(er: EngineResult, x: {
  m: ParsedMail; body: string; files: ParsedMail['attachments']; drafts: PendingItem[]; push: Push; source: SourceRef; ctx: IngestContext; res: IngestResult;
  profile?: SenderProfile; muted: boolean; pdfTexts: string[]; pdfNamed?: { name: string; text: string; cells?: import('./pdf').PdfCell[] }[];
}): Promise<'done' | 'auto' | 'review' | undefined> {
  const { m, drafts, source, ctx, res } = x;
  const hasDocs = x.files.some(a => /pdf|image\//i.test(a.mimeType) || /\.(pdf|jpe?g|png|heic)$/i.test(a.filename));
  const kind = er.kind === 'personal' && hasDocs ? 'personal_document' : er.kind;

  // Promotions, newsletters, chat, security mail: kept out of sight (Review → Ignored, 90 days).
  if (NOISE.includes(kind) && !drafts.some(d => d.entity.type === 'order' || (d.entity.type === 'trip' && d.entity.data.legs?.length) || d.entity.type === 'holding')) {
    res.ignored++;
    (res.ignoredItems ??= []).push({ id: randomId(), source, section: 'notes', summary: `${NOISE_LABEL[kind] ?? 'Filed away'}: ${m.subject || '(no subject)'}`, confidence: er.confidence, entity: { type: 'note', data: { title: m.subject || 'Email', body: er.summary ?? '' } }, note: 'Filed away automatically' });
    res.log.push(`${NOISE_LABEL[kind] ?? 'Filed away'} filed away`);
    return 'done';
  }

  // Insurance: its policies go to the Insurance tab (each schedule PDF read and attached); a payment
  // marks the policy paid; proposal / KYC mails add nothing. Never a pile of "paid bills" (insurance.ts).
  if (kind === 'insurance' || (['payment_receipt', 'bill', 'subscription', 'other'].includes(kind) && INSURANCE.test(`${m.subject}\n${x.body.slice(0, 3000)}`))) {
    const pdfs = (x.pdfNamed ?? []).map(p => ({ ...p, bytes: x.files.find(a => a.filename === p.name)?.content }));
    const out = await readInsuranceMail({ er, subject: m.subject, body: x.body, date: m.date, today: new Date().toISOString().slice(0, 10), pdfs, readFile: ctx.readFile, save: ctx.saveBlob, hooks: ctx.hooks });
    if (!out.dueNotice) {
      drafts.length = 0;
      if (!out.policies.length) {
        res.ignored++;
        (res.ignoredItems ??= []).push({ id: randomId(), source, section: 'notes', summary: `Insurance update: ${m.subject || '(no subject)'}`, confidence: er.confidence, entity: { type: 'note', data: { title: m.subject || 'Insurance email', body: er.summary ?? '' } }, note: 'Filed away automatically' });
        res.log.push('Insurance update filed away');
        return 'done';
      }
      for (const p of out.policies) x.push('notes', p.summary, p.complete && !p.mustWait ? 0.92 : 0.6, 'policy', p.data, { missing: p.complete ? [] : ['policyNo'], note: p.mustWait ? p.note : undefined, docText: p.docText });
      return out.policies.every(p => p.complete && !p.mustWait) ? 'auto' : 'review';
    }
  }

  // Documents someone sent themselves or the family: kept as a note with the files (encrypted).
  if (kind === 'personal_document') {
    // Only documents you or your family sent (from a personal address), with the files themselves.
    // Company mail (HR formalities, loyalty or account summaries) is never kept as a note.
    if (!isPersonalMailDomain(senderDomain(m.from).split('@').pop() ?? '') || !hasDocs) {
      res.ignored++;
      (res.ignoredItems ??= []).push({ id: randomId(), source, section: 'notes', summary: `Nothing to track: ${m.subject || '(no subject)'}`, confidence: er.confidence, entity: { type: 'note', data: { title: m.subject || 'Email', body: er.summary ?? '' } }, note: 'Filed away automatically' });
      return 'done';
    }
    const files: { blobId: string; name: string; mime: string }[] = [];
    if (ctx.saveBlob) for (const a of x.files) if (a.content.length <= 15e6 && (/pdf|image\//i.test(a.mimeType) || /\.(pdf|jpe?g|png|heic)$/i.test(a.filename)))
      files.push({ blobId: await ctx.saveBlob(a.content), name: a.filename || 'document', mime: a.mimeType || 'application/octet-stream' });
    const title = er.title || m.subject || 'Documents';
    res.autoCommit.push({ id: randomId(), source, section: 'notes', summary: title, confidence: 0.9, entity: { type: 'note', data: { title, body: [er.summary, `From ${senderName(m.from)}${files.length ? ` · ${files.length} file${files.length > 1 ? 's' : ''}` : ''}`].filter(Boolean).join('\n'), files: files.length ? files : undefined } } });
    return 'done';
  }

  // A fund transaction the built-in reader didn't recognise: scheme, units and NAV from the engine (checked).
  if (kind === 'investment' && !drafts.some(d => d.entity.type === 'holding')) {
    const full = [m.subject, x.body, ...x.pdfTexts].join('\n');
    const r = checkResult(er, full).result;
    if (r.fund_scheme && r.units) {
      const out = /redemption|switch_out/.test(r.txn_type ?? '');
      const units = out ? -r.units : r.units;
      const amt = r.amount ?? (r.nav ? +(r.units * r.nav).toFixed(2) : undefined);
      drafts.length = 0;
      x.push('investments', `${r.fund_scheme} · ${units > 0 ? '+' : ''}${units} units`, 0.85, 'holding', {
        assetClass: /\bETF\b/i.test(r.fund_scheme) ? 'etf' : 'mutual_fund', name: r.fund_scheme, folio: r.folio, units, invested: amt != null ? (out ? -amt : amt) : 0, costUnknown: amt == null,
        price: r.nav, pricedAt: r.txn_date, txn: true, transactions: r.txn_date && amt != null ? [{ date: r.txn_date, amount: out ? amt : -amt, units, kind: out ? 'Redemption' : 'Purchase' }] : []
      }, { missing: [] });
      return 'auto';
    }
  }

  // Tickets for a movie, concert, show or match: their own card under Travel → Tickets, with the entry
  // QR code and ticket PDFs from the mail. Never an "order".
  if (kind === 'event_ticket') {
    const full = [m.subject, x.body, ...x.pdfTexts].join('\n');
    const r = checkResult(er, full).result;
    const title = (r.event_name ?? r.title ?? '').trim();
    if (!title || (!r.event_start && !r.booking_ref)) return undefined;
    let qr: { blobId: string; name: string; mime: string } | undefined;
    const files: { blobId: string; name: string; mime: string }[] = [];
    // The entry code: an image named like a QR/barcode, or the inline image the email body shows as one
    // (VOX: <img src="cid:barcode" alt="QR Code">, no file name).
    const qrCids = new Set([...(m.html ?? '').matchAll(/<img\b[^>]*>/gi)].map(t => t[0])
      .filter(tag => /\b(?:alt|title|class|id)\s*=\s*["'][^"']*(?:qr|barcode|ticket|entry)/i.test(tag) || /src\s*=\s*["']cid:[^"']*(?:qr|barcode)/i.test(tag))
      .map(tag => tag.match(/src\s*=\s*["']cid:([^"']+)["']/i)?.[1]).filter(Boolean) as string[]);
    if (ctx.saveBlob) for (const a of x.files) {
      if (a.content.length > 15e6) continue;
      const name = a.filename && a.filename !== 'attachment' ? a.filename : '';
      const isQr = /^image\//i.test(a.mimeType) && (/qr|barcode|ticket|pass|entry/i.test(name) || (!!a.contentId && (qrCids.has(a.contentId) || /qr|barcode/i.test(a.contentId))));
      if (isQr) { if (!qr) qr = { blobId: await ctx.saveBlob(a.content), name: name || 'qr-code.png', mime: a.mimeType }; }
      else if (/pdf/i.test(a.mimeType) || /\.pdf$/i.test(name)) files.push({ blobId: await ctx.saveBlob(a.content), name: name || 'ticket.pdf', mime: 'application/pdf' });
    }
    // Ticket PDFs with no code shown in the email itself (Platinumlist "Your electronic ticket 1/2.pdf"):
    // each ticket's entry code is cut out of its page, so it opens big at the gate.
    let codes: Awaited<ReturnType<typeof codesFromTicketPdfs>> = [];
    if (!qr && ctx.saveBlob) {
      const pdfs = x.files.filter(a => (/pdf/i.test(a.mimeType) || /\.pdf$/i.test(a.filename)) && !/invoice|receipt|tax|bill/i.test(a.filename) && a.content.length <= 15e6);
      codes = await codesFromTicketPdfs(pdfs.map(a => ({ bytes: a.content })), ctx.saveBlob).catch(() => []);
      if (codes[0]) qr = { blobId: codes[0].blobId, name: codes[0].name, mime: codes[0].mime };
    }
    // A ticket is a ticket only with what a ticket carries: an entry QR, a ticket PDF, seats, a booking
    // reference or a paid amount. A webinar invite or an event promotion is not one: filed away.
    const ticketPdf = files.some(f => !/invoice|receipt|tax|bill/i.test(f.name));
    const paid = r.amount ?? r.total_due ?? paidLine(full);
    const online = /\b(webinar|zoom|google meet|teams meeting|online (session|event|class)|live session|masterclass|livestream|join (the|our) (session|call))\b/i.test(full) && !r.venue;
    if (online || !(qr || ticketPdf || r.seats || (r.booking_ref && /\d/.test(r.booking_ref)) || (paid != null && paid > 0))) {
      res.ignored++;
      (res.ignoredItems ??= []).push({ id: randomId(), source, section: 'notes', summary: `Not a ticket: ${m.subject || '(no subject)'}`, confidence: er.confidence, entity: { type: 'note', data: { title: m.subject || 'Email', body: er.summary ?? '' } }, note: 'Filed away automatically' });
      return 'done';
    }
    const kinds = ['movie', 'concert', 'show', 'sports', 'attraction', 'other'];
    const data = nonNull({
      kind: kinds.includes(r.event_kind ?? '') ? r.event_kind : /cinema|movie|film|screen\s*\d/i.test(full) ? 'movie' : 'other',
      title, provider: r.company ?? senderName(m.from), venue: r.venue, start: r.event_start, seats: r.seats, quantity: r.quantity, ref: r.booking_ref,
      // An attached ticket (not just an invoice) or a QR in the mail means the ticket is right here.
      ticketsAt: qr ? 'email' : files.some(f => !/invoice|receipt|tax|bill/i.test(f.name)) ? 'attachment' : r.tickets_where, ticketsApp: r.tickets_app,
      qr, codes: codes.length > 1 ? codes : undefined, files: files.length ? files : undefined, amount: r.amount ?? r.total_due ?? paidLine(full), currency: r.currency ?? senderCurrency(m.from)
    });
    drafts.length = 0;
    x.push('travel', `${title}${r.event_start ? ` · ${r.event_start.replace('T', ' ')}` : ''}${r.venue ? ` · ${r.venue.split(',')[0]}` : ''}`, 0.92, 'ticket', data, { missing: [] });
    return 'auto';
  }

  // Travel the built-in readers couldn't read in full (boarding passes, check-in, changes): the engine's
  // flight number, airports, date and reference, checked against the mail. Nothing useful in it → filed away.
  if (kind === 'travel' && !drafts.some(d => d.entity.type === 'trip' && d.entity.data.legs?.length)) {
    const full = [m.subject, x.body, ...x.pdfTexts].join('\n');
    const r = checkResult(er, full).result;
    const tt = r.travel_type ?? 'booking';
    const route = !!(r.from_airport && r.to_airport);
    if ((!route && !r.flight_number && !r.pnr) || tt === 'reminder') {
      res.ignored++;
      (res.ignoredItems ??= []).push({ id: randomId(), source, section: 'travel', summary: `Travel update with nothing new: ${m.subject || '(no subject)'}`, confidence: er.confidence, entity: { type: 'note', data: { title: m.subject || 'Travel email', body: er.summary ?? '' } }, note: 'Filed away automatically' });
      return 'done';
    }
    const files: { blobId: string; name: string; mime: string }[] = [];
    if (ctx.saveBlob) for (const a of x.files) if (a.content.length <= 15e6 && (/pdf/i.test(a.mimeType) || /\.pdf$/i.test(a.filename))) files.push({ blobId: await ctx.saveBlob(a.content), name: a.filename || 'ticket.pdf', mime: 'application/pdf' });
    const day = r.depart?.slice(0, 10);
    const carrier = r.company ?? senderName(m.from);
    const title = route ? `${r.from_airport} → ${r.to_airport}` : `${carrier} ${r.flight_number ?? r.pnr}`;
    const past = !!day && day < new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    const data = nonNull({
      mode: 'flight', title, carrier, provider: carrier, number: r.flight_number, pnr: r.pnr, from: r.from_airport, to: r.to_airport, start: r.depart ?? day ?? m.date?.slice(0, 10),
      legs: route && r.depart && r.depart.length > 10 ? [nonNull({ from: r.from_airport, to: r.to_airport, depart: r.depart, number: r.flight_number, carrier, pnr: r.pnr })] : undefined,
      files: files.length ? files : undefined, status: tt === 'cancellation' ? 'cancelled' : undefined,
      // A boarding pass or change for a flight already flown only completes the trip you have; on its own it is noise.
      onlyIfExisting: tt !== 'booking' && past ? true : undefined
    });
    drafts.length = 0;
    x.push('travel', `${title}${r.flight_number && route ? ` · ${r.flight_number}` : ''}${day ? ` · ${day}` : ''}${tt === 'boarding_pass' ? ' · boarding pass' : ''}`, 0.9, 'trip', data, { missing: [] });
    return 'auto';
  }

  if (!['card_statement', 'bill', 'subscription', 'payment_receipt', 'order'].includes(kind)) return undefined;
  const full = [m.subject, x.body, ...x.pdfTexts].join('\n');
  const c = checkResult(er, full);
  const { type, section, data, summary } = engineEntity(kind, c.result, m.from, full, m.date, m.subject)!;
  const company = (data.institution ?? data.payee ?? data.merchant) as string | undefined;
  const r = c.result;
  // The built-in reader's answer for the same mail: kept where it is complete (it is exact for the
  // formats it knows); the engine fills its gaps and corrects its category.
  const det = drafts.find(d => d.entity.type === type && !d.locked);
  if (det && type === 'order') return undefined;
  const detDone = det && !(det.missing?.length);
  const merged = detDone ? { ...data, ...nonNull(det!.entity.data) } : { ...(det ? nonNull(det.entity.data) : {}), ...data };
  // The currency the engine read, when the document itself prints it ("Debit in AED"), wins over a guess.
  if (r.currency && merged.currency !== r.currency && new RegExp(`\\b${r.currency}\\b`).test(full)) merged.currency = r.currency;
  const need = requiredFor(kind, { ...r, total_due: merged.outstanding as number ?? r.total_due, amount: (merged.amount as number) ?? r.amount, due_date: (merged.dueDate as string) ?? r.due_date, company });
  const missing = type === 'card' ? (['outstanding', 'dueDate'] as const).filter(k => merged[k] == null && !(k === 'dueDate' && merged.outstanding === 0))
    : type === 'bill' ? (['amount', 'dueDate'] as const).filter(k => merged[k] == null && !(k === 'dueDate' && merged.paid))
    : type === 'subscription' ? (['amount'] as const).filter(k => merged[k] == null) : [];
  // Figures that contradict each other: the doubtful one is left out rather than shown.
  if (typeof merged.minDue === 'number' && typeof merged.outstanding === 'number' && merged.minDue > merged.outstanding) delete merged.minDue;
  const ok = !missing.length && !c.problems.length && er.confidence >= 0.7;
  const docText = full.slice(0, 8000);
  drafts.length = 0;
  x.push(section, er.title && type !== 'order' ? `${summary}` : summary, ok ? 0.92 : 0.6, type, merged, { missing: [...missing], docText, note: ok ? undefined : reasonText(c, need) || undefined });
  return ok ? 'auto' : 'review';
}

/** A booking read in full (flights + an airline/booking reference): it goes straight to Travel —
 *  there is nothing for you to confirm, and later emails about it update the same trip. */
export const confirmedBooking = (d: PendingItem) =>
  d.entity.type === 'trip' && !!d.entity.data.legs?.length && !!(d.entity.data.pnr || d.entity.data.bookingNo) && !d.missing?.length && !d.locked;

const FLIGHT_HINT = /\b(?:flight|PNR|e-?ticket|itinerary|boarding|airlines?|airways|booking\s+reference)\b/i;

/** A flight booking in these texts, as a trip draft — or null if there's no real itinerary. */
function flightTrip(sources: string[], subject: string, provider: string) {
  if (!FLIGHT_HINT.test(subject + '\n' + sources.join('\n'))) return null;
  const b = parseFlightBooking(sources);
  if (!b || !(b.pnr || b.bookingNo || b.passengers.some(p => p.eticket) || b.legs.some(l => l.number))) return null;
  return bookingToTrip(b, bookedVia(sources.join('\n')) ?? provider);
}

/** The travel site / airline that issued the booking, read from the document itself — the file
 *  name ("DOC-20261006-WA0009") or the person who forwarded it says nothing about that. */
const SELLERS: [RegExp, string][] = [
  [/\btrip\.com\b/i, 'Trip.com'], [/\bmakemytrip\b/i, 'MakeMyTrip'], [/\bcleartrip\b/i, 'Cleartrip'], [/\bgoibibo\b/i, 'Goibibo'],
  [/\beasemytrip\b/i, 'EaseMyTrip'], [/\byatra(?:\.com)?\b/i, 'Yatra'], [/\bixigo\b/i, 'ixigo'], [/\bexpedia\b/i, 'Expedia'],
  [/\bbooking\.com\b/i, 'Booking.com'], [/\bagoda\b/i, 'Agoda'], [/\bskyscanner\b/i, 'Skyscanner'], [/\bkiwi\.com\b/i, 'Kiwi.com'],
  [/\bmytrip\b/i, 'Mytrip'], [/\bgotogate\b/i, 'Gotogate'], [/\bhappyfares\b/i, 'HappyFares'], [/\bakbar\s+travels\b/i, 'Akbar Travels'],
  [/\bpaytm\s+travel\b/i, 'Paytm Travel'], [/\bhopper\b/i, 'Hopper']
];
export function bookedVia(text: string): string | undefined {
  return SELLERS.find(([re]) => re.test(text))?.[1];
}

/** Phone file names that carry no meaning: WhatsApp "DOC-20261006-WA0009", camera/scan names. */
export function meaningfulName(fileName: string): string {
  const base = fileName.replace(/\.[a-z0-9]{2,4}$/i, '');
  if (/^(?:DOC|IMG|VID|PTT|AUD|STK)-\d{8}-WA\d+/i.test(base) || /^(?:scan|scanned|document|doc|file|download|attachment|image|img|pdf|untitled)[\s_-]*[\d_ ()-]*$/i.test(base) || /^[\d_ ()-]+$/.test(base) || /^[0-9a-f-]{20,}$/i.test(base)) return '';
  return base;
}
const trainSummary = (t: NonNullable<ReturnType<typeof parseTrainTicket>>) =>
  `${t.title} · ${[t.number, t.carrier].filter(Boolean).join(' ')} · PNR ${t.pnr}${t.passengers?.length ? ` · ${t.passengers.length} passenger${t.passengers.length > 1 ? 's' : ''}` : ''}`;
const flightSummary = (t: ReturnType<typeof bookingToTrip>) =>
  `${t.title} · ${t.legs!.map(l => l.number ?? `${l.from}→${l.to}`).join(', ')}${t.pnr ? ' · PNR ' + t.pnr : ''}${t.status === 'cancelled' ? ' · cancelled' : t.status === 'changed' ? ' · schedule change' : ''}`;

/** Text of a statement/invoice PDF (or any document) → drafts. */
/** Some banks (e.g. HDFC) print ₹ in a private font that comes out of the PDF as "C" or "`". */
export function fixRupeeGlyph(text: string): string {
  return text.replace(/(^|[\s(:|])[C`¢](\s?)(?=\d{1,3}(?:,\d{2,3})*\.\d{2}\b)/gm, '$1₹$2');
}

export function ingestDocumentText(rawText: string, from: string | undefined, subject: string, push: Push, receivedAt?: string, forced?: SectionId, cells?: PdfCell[]) {
  const text = fixRupeeGlyph(normalizeGlyphs(rawText));
  const inv = parseInvestmentStatement(text);
  if (inv.holdings.length && (!forced || forced === 'investments')) {
    const platform = senderName(from);
    for (const h of inv.holdings) {
      push('investments', `${h.name} · ${h.units.toLocaleString('en-IN', { maximumFractionDigits: 3 })} units`, 0.9, 'holding', holdingDraft(h, h.platform ?? platform, inv.asOf));
    }
    return;
  }
  {
    const train = parseTrainTicket(text);
    if (train) { push('travel', trainSummary(train), 0.92, 'trip', train); return; }
    const flight = flightTrip([text], subject, from && !/@/.test(from) ? '' : senderName(from));
    if (flight) { flight.sourceText = text.slice(0, 80000); push('travel', flightSummary(flight), 0.9, 'trip', flight); return; }
  }
  const g = extractGeneric(from, subject, `${subject}\n${text}`, receivedAt, forced === 'investments' ? undefined : forced, readLayout(cells));
  if (g) push(g.section, g.summary, Math.min(0.95, g.confidence + 0.05), g.entity.type, g.entity.data, { missing: g.missing });
}

/** Retry a locked PDF with a password the user typed. */
export async function unlockPdf(bytes: Uint8Array, password: string, identity: IdentityProfile, source: SourceRef, forced?: SectionId): Promise<{ ok: boolean; drafts: PendingItem[] }> {
  const pdf = await extractPdfText(bytes, identity, undefined, [password]);
  if (pdf.locked) return { ok: false, drafts: [] };
  const drafts: PendingItem[] = [];
  ingestDocumentText(pdf.text, source.sender, source.subject ?? '', (section, summary, confidence, type, data, extra) =>
    drafts.push({ id: randomId(), source, section, summary, confidence, entity: { type, data }, ...extra, docText: ['card', 'bill', 'subscription'].includes(type) ? pdf.text.slice(0, 8000) : undefined }), source.receivedAt, forced, pdf.cells);
  return { ok: true, drafts };
}

/** Share-sheet / file picker entry point. */
export async function ingestFile(file: { name: string; type: string; bytes: Uint8Array }, ctx: IngestContext): Promise<IngestResult> {
  // What the file really is, from its first bytes: apps (WhatsApp, file managers) often share files with
  // no extension or a generic type.
  const head = file.bytes.subarray(0, 12);
  const sniffed = head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46 ? 'application/pdf'
    : head[0] === 0xff && head[1] === 0xd8 ? 'image/jpeg' : head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 ? 'image/png'
    : head[0] === 0x52 && head[1] === 0x49 && head[8] === 0x57 && head[9] === 0x45 ? 'image/webp' : undefined;
  if (sniffed && file.type !== sniffed) file = { ...file, type: sniffed, name: /\.[a-z0-9]{2,4}$/i.test(file.name) && !/\.(bin|tmp|dat)$/i.test(file.name) ? file.name : `${file.name || 'shared'}.${sniffed.split('/')[1].replace('jpeg', 'jpg')}` };
  const name = file.name.toLowerCase();
  if (name.endsWith('.eml') || file.type === 'message/rfc822') return ingestRawEmail(file.bytes, ctx);
  const res = empty();
  const source: SourceRef = { channel: ctx.channel, sender: ctx.channel === 'share' ? 'Shared to Navras' : file.name, subject: file.name, receivedAt: new Date().toISOString(), sample: ctx.sample || undefined };
  const push: Push = (section, summary, confidence, type, data, extra) =>
    res.items.push({ id: randomId(), source, section, summary, confidence, entity: { type, data }, ...extra });

  if (/\.(xlsx|csv)$/.test(name) || /spreadsheetml|text\/csv/.test(file.type)) {
    try {
      const sheets = name.endsWith('.csv') || /csv/.test(file.type) ? readCsv(new TextDecoder().decode(file.bytes)) : readXlsx(file.bytes);
      const asOf = asOfFromSheets(sheets);
      const hs = holdingsFromSheets(sheets);
      for (const h of hs) push('investments', `${h.name} · ${h.units.toLocaleString('en-IN', { maximumFractionDigits: 3 })} units`, 0.9, 'holding', holdingDraft(h, file.name.replace(/\.(xlsx|csv)$/i, ''), asOf));
      if (!hs.length) res.log.push(`No holdings table found in ${file.name}`);
    } catch (e: any) {
      res.log.push(`Could not read ${file.name}: ${e?.message ?? e}`);
    }
    return res;
  }
  if (name.endsWith('.xls')) { res.log.push(`${file.name} is the old Excel format. Open it and “Save as” .xlsx or CSV, then import again.`); return res; }
  if (name.endsWith('.vcf') || /vcard/.test(file.type)) {
    for (const c of parseVcf(new TextDecoder().decode(file.bytes))) {
      if (c.birthday) push('people', `${c.name} · birthday`, 0.95, 'person', { name: c.name, birthday: c.birthday, phone: c.phone, relation: '' });
      if (c.anniversary) push('people', `${c.name} · anniversary`, 0.95, 'person', { name: c.name, anniversary: c.anniversary, phone: c.phone, relation: 'Anniversary' });
    }
    if (!res.items.length) res.log.push('No birthdays or anniversaries found in that contacts file');
    return res;
  }
  if (name.endsWith('.ics') || file.type === 'text/calendar') {
    const text = new TextDecoder().decode(file.bytes);
    // Birthday / anniversary exports go to People (for review); meetings and other events to the calendar.
    for (const ev of parseIcs(text)) {
      const who = birthdayName(ev.summary);
      const anniv = /anniversary/i.test(ev.summary);
      if (who || ev.yearly) push('people', ev.summary, 0.9, 'person', anniv ? { name: who ?? ev.summary, anniversary: ev.start, relation: 'Anniversary' } : { name: who ?? ev.summary, birthday: ev.start, relation: '' });
    }
    const cal = parseCalendar(text);
    cal.events = cal.events.filter(e => !birthdayName(e.title) && !/FREQ=YEARLY/i.test(e.rrule ?? ''));
    if (cal.events.length) (res.calendars ??= []).push({ cal: { ...cal, sync: undefined }, source: { ...source, channel: 'calendar' } });
    if (!res.items.length && !cal.events.length) res.log.push(`No events found in ${file.name}`);
    return res;
  }
  if (name.endsWith('.pdf') || /pdf/i.test(file.type)) {
    const pdf = await extractPdfText(file.bytes, ctx.identity);
    if (pdf.locked) {
      res.lockedPdf = [{ sender: file.name, filename: file.name }];
      const blobId = ctx.saveBlob ? await ctx.saveBlob(file.bytes) : '';
      push('investments', `Locked PDF: ${file.name}`, 0.5, 'locked', { filename: file.name }, { locked: { blobId, filename: file.name, sender: file.name } });
      return res;
    }
    if (pdf.passwordPattern) res.learnedPassword = { sender: file.name, pattern: pdf.passwordPattern };
    // A fund / demat statement lists many holdings: each one is its own item.
    const drafts = documentDrafts(pdf.text, file.name, pdf.cells);
    if (drafts.some(d => d.entity.type === 'holding')) {
      for (const d of drafts) res.items.push({ ...d, source });
      return res;
    }
    // Anything else is one document: read, reviewed and filed on its card (router.ts).
    const scanned = pdf.text.replace(/\s/g, '').length < 80;
    await route(file, ctx, source, res, scanned ? undefined : { text: pdf.text, cells: pdf.cells, password: pdf.usedPassword });
    return res;
  }
  // A photo or screenshot (a ticket, boarding pass, bill, receipt, policy, ID…): read on the phone.
  if (isImageFile(name, file.type)) {
    await route(file, ctx, source, res);
    return res;
  }
  res.log.push(`Unsupported file type: ${file.name}`);
  return res;
}

/** The built-in readers' drafts for a document's text (trips, statements, bills, funds…). */
export function documentDrafts(text: string, name: string, cells?: PdfCell[]): PendingItem[] {
  const out: PendingItem[] = [];
  const src: SourceRef = { channel: 'share', sender: name, subject: name };
  ingestDocumentText(text, name, meaningfulName(name) || name, (section, summary, confidence, type, data, extra) => out.push({ id: randomId(), source: src, section, summary, confidence, entity: { type, data }, ...extra }), undefined, undefined, cells);
  return out;
}

async function route(file: { name: string; type: string; bytes: Uint8Array }, ctx: IngestContext, source: SourceRef, res: IngestResult, pre?: { text: string; cells?: PdfCell[]; password?: string }) {
  const rctx: RouteCtx = { identity: ctx.identity, saveBlob: ctx.saveBlob, ocr: ctx.ocr, readFile: ctx.readFile, builtIn: documentDrafts, hooks: ctx.hooks };
  const r = await routeDocument(file, rctx, source, pre);
  if (r.read.locked) { res.lockedPdf = [{ sender: file.name, filename: file.name }]; return; }
  if (r.auto) res.autoCommit.push(r.auto);
  if (r.review) res.items.push(r.review);
}

