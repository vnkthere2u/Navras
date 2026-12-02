// The on-device ingestion pipeline:
//   raw email → MIME parse (+unwrap forwards) → forwarding-verification capture
//   → OTP firewall (destroy) → dedup → sender profile (track/ignore/new)
//   → schema.org JSON-LD → generic extractor → PDF attachments (unlock + parse) → entities

import type { IdentityProfile, PendingItem, SenderProfile, SourceRef, SectionId } from '../types';
import { parseMime, type ParsedMail } from './mime';
import { otpFirewall, isForwardingVerification, extractVerification } from './firewall';
import { extractJsonLd, ldToTrip, ldToInvoice } from './jsonld';
import { extractGeneric, senderDomain, senderName } from './extract';
import { extractPdfText, parseCas } from './pdf';
import { parseIcs, birthdayName } from './ics';
import { randomId, sha256Hex } from '../crypto';

export interface IngestContext {
  mailboxId?: string;
  channel: SourceRef['channel'];
  identity: IdentityProfile;
  senders: SenderProfile[];
  seen: Set<string>;
}

export interface IngestResult {
  items: PendingItem[];           // drafts; caller auto-commits for tracked senders
  autoCommit: PendingItem[];      // sender already marked "track"
  blocked: { subject: string; reason: string }[];
  ignored: number;
  duplicates: number;
  verification?: { code?: string; link?: string };
  learnedPassword?: { sender: string; pattern: string };
  lockedPdf?: { sender: string; filename: string }[];
  log: string[];
}

const empty = (): IngestResult => ({ items: [], autoCommit: [], blocked: [], ignored: 0, duplicates: 0, log: [] });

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

async function ingestParsed(m: ParsedMail, ctx: IngestContext, res: IngestResult) {
  // 1. Provider forwarding verification (needed during "+ Add mailbox").
  if (isForwardingVerification(m)) {
    res.verification = extractVerification(m);
    res.log.push(`Forwarding confirmation captured from ${m.from}`);
    return;
  }
  // 2. OTP / auth firewall — destroyed unread.
  const fw = otpFirewall(m);
  if (fw.blocked) {
    res.blocked.push({ subject: '(hidden)', reason: fw.reason ?? 'auth' });
    res.log.push('Authentication email destroyed by firewall');
    return;
  }
  // 3. Dedup across mailboxes.
  const key = await dedupKey(m);
  if (ctx.seen.has(key)) { res.duplicates++; return; }
  ctx.seen.add(key);

  // 4. Sender profile.
  const domain = senderDomain(m.from);
  const profile = ctx.senders.find(s => s.sender === domain || s.sender === m.from);
  if (profile?.decision === 'ignore') { res.ignored++; return; }

  const source: SourceRef = { mailboxId: ctx.mailboxId, channel: ctx.channel, sender: m.from, subject: m.subject, messageId: key, receivedAt: m.date ?? new Date().toISOString() };
  const drafts: PendingItem[] = [];
  const push = (section: SectionId, summary: string, confidence: number, type: PendingItem['entity']['type'], data: any) =>
    drafts.push({ id: randomId(), source, section, summary, confidence, entity: { type, data } });

  // 5. schema.org JSON-LD (highest precision, sender-agnostic).
  for (const e of extractJsonLd(m.html)) {
    const trip = ldToTrip(e);
    if (trip?.start) { push('travel', `${trip.title}${trip.pnr ? ' · PNR ' + trip.pnr : ''}`, 0.95, 'trip', trip); continue; }
    const inv = ldToInvoice(e);
    if (inv) push('bills', `${inv.payee}${inv.amount ? ' · ₹' + inv.amount.toLocaleString('en-IN') : ''}`, 0.9, 'bill', { ...inv, category: 'other' });
  }

  // 6. PDF attachments (statements, CAS, e-tickets, invoices).
  for (const a of m.attachments) {
    if (!/pdf/i.test(a.mimeType) && !/\.pdf$/i.test(a.filename)) continue;
    try {
      const pdf = await extractPdfText(a.content, ctx.identity, profile?.pdfPasswordPattern ? [profile.pdfPasswordPattern] : undefined);
      if (pdf.locked) { (res.lockedPdf ??= []).push({ sender: domain, filename: a.filename }); continue; }
      if (pdf.passwordPattern) res.learnedPassword = { sender: domain, pattern: pdf.passwordPattern };
      ingestDocumentText(pdf.text, m.from, m.subject, source, push);
    } catch (e: any) {
      res.log.push(`PDF ${a.filename} unreadable: ${e?.message ?? e}`);
    }
  }

  // 7. Generic extraction from body when nothing more precise matched.
  if (drafts.length === 0) {
    const g = extractGeneric(m.from, m.subject, m.text, m.date);
    push(g.section, g.summary, g.confidence, g.entity.type, g.entity.data);
  }

  if (profile?.decision === 'track') res.autoCommit.push(...drafts);
  else res.items.push(...drafts);
}

type Push = (section: SectionId, summary: string, confidence: number, type: PendingItem['entity']['type'], data: any) => void;

function ingestDocumentText(text: string, from: string | undefined, subject: string, _source: SourceRef, push: Push) {
  const cas = /consolidated\s+account\s+statement|\bCAS\b|statement\s+of\s+holdings/i.test(text.slice(0, 3000)) ? parseCas(text) : [];
  if (cas.length) {
    for (const h of cas) {
      push('investments', `${h.name} · ${h.units.toFixed(3)} units`, 0.85, 'holding', {
        assetClass: h.isin?.startsWith('INF') ? 'mutual_fund' : 'equity', name: h.name, isin: h.isin,
        platform: senderName(from), units: h.units, invested: h.invested ?? h.value ?? 0,
        price: h.nav ?? (h.value && h.units ? h.value / h.units : undefined)
      });
    }
    return;
  }
  const g = extractGeneric(from, subject, text);
  push(g.section, g.summary, Math.min(0.95, g.confidence + 0.1), g.entity.type, g.entity.data);
}

/** Share-sheet / file picker entry point. */
export async function ingestFile(file: { name: string; type: string; bytes: Uint8Array }, ctx: IngestContext): Promise<IngestResult> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.eml') || file.type === 'message/rfc822') return ingestRawEmail(file.bytes, ctx);
  const res = empty();
  const source: SourceRef = { channel: ctx.channel, sender: file.name, subject: file.name, receivedAt: new Date().toISOString() };
  const push: Push = (section, summary, confidence, type, data) =>
    res.items.push({ id: randomId(), source, section, summary, confidence, entity: { type, data } });

  if (name.endsWith('.ics') || file.type === 'text/calendar') {
    for (const ev of parseIcs(new TextDecoder().decode(file.bytes))) {
      const who = birthdayName(ev.summary);
      if (who || ev.yearly) push('people', ev.summary, 0.9, 'person', { name: who ?? ev.summary, birthday: ev.start, relation: '' });
      else push('notes', ev.summary, 0.7, 'note', { title: ev.summary, body: ev.description ?? '', remindAt: ev.start });
    }
    return res;
  }
  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    const pdf = await extractPdfText(file.bytes, ctx.identity);
    if (pdf.locked) { res.lockedPdf = [{ sender: file.name, filename: file.name }]; return res; }
    if (pdf.passwordPattern) res.learnedPassword = { sender: file.name, pattern: pdf.passwordPattern };
    ingestDocumentText(pdf.text, file.name, '', source, push);
    return res;
  }
  res.log.push(`Unsupported file type: ${file.name}`);
  return res;
}
