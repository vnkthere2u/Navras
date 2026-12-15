// Sample data for the "Explore with sample data" mode. All dates are relative to today.

import type { VaultData, Mailbox } from './types';
import { emptyVault } from './vault';
import { addDays, todayIso } from './format';

export function demoVault(): VaultData {
  const t = todayIso();
  const at = (n: number) => addDays(t, n);
  const now = new Date().toISOString();
  const v = emptyVault(true);
  const mb = (id: string, provider: Mailbox['provider'], address: string, label: string, mode: Mailbox['mode'], count: number, last: number, status: Mailbox['status'] = 'live'): Mailbox =>
    ({ id, provider, address, label, alias: `${id}x7k2@in.navras.app`, mode, status, createdAt: at(-60), lastItemAt: at(last), itemCount: count });
  v.mailboxes = [
    mb('m1', 'gmail', 'aarav.personal@gmail.com', 'Personal', 'auto', 142, 0),
    mb('m2', 'gmail', 'aarav.invest@gmail.com', 'Investments', 'auto', 38, -2),
    mb('m3', 'yahoo', 'aarav_old@yahoo.com', 'Old Yahoo', 'manual', 11, -6),
    mb('m4', 'outlook', 'aarav.k@outlook.com', 'Outlook', 'auto', 17, -13, 'silent')
  ];
  const src = (mailboxId: string, sender: string, subject: string, d = -3) => ({ mailboxId, channel: 'email' as const, sender, subject, receivedAt: at(d) });

  v.cards = [
    { id: 'c1', kind: 'credit_card', institution: 'HDFC Bank', last4: '4417', limit: 500000, outstanding: 48235, minDue: 2420, dueDate: at(3), statementDate: at(-17), createdAt: now, source: src('m1', 'HDFC Bank <emailstatements.cards@hdfcbank.net>', 'Your HDFC Bank Credit Card Statement') },
    { id: 'c2', kind: 'credit_card', institution: 'Axis Bank', last4: '9021', limit: 300000, outstanding: 12890, minDue: 650, dueDate: at(11), statementDate: at(-9), createdAt: now, source: src('m1', 'Axis Bank <cc.statements@axisbank.com>', 'Axis Bank Credit Card Statement') },
    { id: 'c5', kind: 'credit_card', institution: 'Mawarid Finance', last4: '7731', currency: 'AED', limit: 30000, outstanding: 10265.51, minDue: 513.28, dueDate: at(6), statementDate: at(-14), createdAt: now, source: src('m4', 'Mawarid Finance <estatement@mawarid.ae>', 'Your credit card statement') },
    { id: 'c3', kind: 'credit_card', institution: 'American Express', last4: '1008', limit: 400000, outstanding: 0, minDue: 0, dueDate: at(19), statementDate: at(-1), paid: true, createdAt: now, source: src('m4', 'American Express <AmericanExpress@welcome.aexp.com>', 'Your statement is ready') },
    { id: 'c4', kind: 'credit_card', institution: 'SBI Card', last4: '5532', limit: 150000, outstanding: 23110, minDue: 1160, dueDate: at(24), statementDate: at(-4), createdAt: now, source: src('m3', 'SBI Card <statements@sbicard.com>', 'SBI Card Monthly Statement') }
  ];
  v.bills = [
    { id: 'b1', payee: 'BESCOM Electricity', category: 'utility', amount: 3240, dueDate: at(2), recurring: 'monthly', reference: '1234567890', createdAt: now, source: src('m1', 'BESCOM <ebill@bescom.co.in>', 'Electricity bill for November') },
    { id: 'b2', payee: 'ACT Fibernet', category: 'utility', amount: 1179, dueDate: at(6), recurring: 'monthly', createdAt: now, source: src('m1', 'ACT <billing@actcorp.in>', 'Your ACT invoice') },
    { id: 'b3', payee: 'HDFC Life — Term Plan', category: 'insurance', amount: 18450, dueDate: at(16), recurring: 'yearly', reference: 'POL-88213', createdAt: now, source: src('m4', 'HDFC Life <service@hdfclife.com>', 'Premium due reminder') },
    { id: 'b4', payee: 'Home Loan EMI — ICICI', category: 'loan', amount: 42300, dueDate: at(4), recurring: 'monthly', createdAt: now, source: src('m1', 'ICICI Bank <loans@icicibank.com>', 'EMI due reminder') },
    { id: 'b6', payee: 'DEWA (Dubai flat)', category: 'utility', amount: 612.4, currency: 'AED', dueDate: at(12), recurring: 'monthly', createdAt: now, source: src('m4', 'DEWA <billing@dewa.gov.ae>', 'Your DEWA bill') },
    { id: 'b5', payee: 'Airtel Postpaid', category: 'utility', amount: 799, dueDate: at(-1), paid: true, recurring: 'monthly', createdAt: now, source: src('m3', 'Airtel <ebill@airtel.com>', 'Airtel bill paid') }
  ];
  v.subscriptions = [
    { id: 's1', merchant: 'Netflix', plan: 'Premium', amount: 649, cycle: 'monthly', lastCharged: at(-12), renewsOn: at(18), store: 'direct', active: true, createdAt: now, source: src('m1', 'Netflix <info@account.netflix.com>', 'Your Netflix receipt') },
    { id: 's2', merchant: 'YouTube Premium', plan: 'Family', amount: 299, cycle: 'monthly', lastCharged: at(-25), renewsOn: at(5), store: 'google_play', active: true, createdAt: now, source: src('m1', 'Google Play <googleplay-noreply@google.com>', 'Your Google Play Order Receipt') },
    { id: 's3', merchant: 'Spotify', plan: 'Individual', amount: 119, cycle: 'monthly', lastCharged: at(-3), renewsOn: at(27), store: 'google_play', active: true, createdAt: now, source: src('m1', 'Google Play <googleplay-noreply@google.com>', 'Your Google Play Order Receipt') },
    { id: 's4', merchant: 'iCloud+', plan: '200 GB', amount: 219, cycle: 'monthly', lastCharged: at(-8), renewsOn: at(22), store: 'app_store', active: true, createdAt: now, source: src('m4', 'Apple <no_reply@email.apple.com>', 'Your receipt from Apple') },
    { id: 's5', merchant: 'Amazon Prime', plan: 'Annual', amount: 1499, cycle: 'yearly', lastCharged: at(-340), renewsOn: at(25), store: 'direct', active: true, createdAt: now, source: src('m3', 'Amazon <auto-confirm@amazon.in>', 'Prime membership renewal') },
    { id: 's6', merchant: 'Notion', plan: 'Plus', amount: 10, currency: 'USD', cycle: 'monthly', lastCharged: at(-2), renewsOn: at(28), store: 'direct', active: true, createdAt: now, source: src('m1', 'Notion <team@makenotion.com>', 'Your Notion receipt') }
  ];
  const tx = (invested: number, monthsBack: number) =>
    Array.from({ length: monthsBack }, (_, i) => ({ date: addDays(t, -30 * (monthsBack - i)), amount: -invested / monthsBack }));
  v.holdings = [
    { id: 'h1', assetClass: 'mutual_fund', name: 'Parag Parikh Flexi Cap Fund — Direct Growth', isin: 'INF879O01027', platform: 'PPFAS (CAMS)', units: 1842.512, invested: 120000, price: 89.42, pricedAt: at(-1), transactions: tx(120000, 24), createdAt: now, source: src('m2', 'CAMS <donotreply@camsonline.com>', 'Consolidated Account Statement') },
    { id: 'h2', assetClass: 'mutual_fund', name: 'HDFC Mid-Cap Opportunities — Direct Growth', isin: 'INF179K01XQ0', platform: 'HDFC MF (CAMS)', units: 412.335, invested: 60000, price: 198.71, pricedAt: at(-1), transactions: tx(60000, 18), createdAt: now, source: src('m2', 'CAMS <donotreply@camsonline.com>', 'Consolidated Account Statement') },
    { id: 'h3', assetClass: 'mutual_fund', name: 'Axis ELSS Tax Saver — Direct Growth', isin: 'INF846K01EW2', platform: 'Axis MF (KFintech)', units: 980.12, invested: 75000, price: 96.15, pricedAt: at(-1), transactions: tx(75000, 30), createdAt: now, source: src('m2', 'KFintech <mfservices@kfintech.com>', 'Consolidated Account Statement') },
    { id: 'h4', assetClass: 'equity', name: 'Reliance Industries', symbol: 'RELIANCE', isin: 'INE002A01018', platform: 'Zerodha (CDSL)', units: 40, invested: 98000, price: 2864.4, pricedAt: at(-1), transactions: [{ date: at(-400), amount: -98000 }], createdAt: now, source: src('m2', 'CDSL <ecas@cdslstatement.com>', 'CDSL CAS') },
    { id: 'h5', assetClass: 'equity', name: 'Infosys', symbol: 'INFY', isin: 'INE009A01021', platform: 'Zerodha (CDSL)', units: 55, invested: 82500, price: 1792.3, pricedAt: at(-1), transactions: [{ date: at(-300), amount: -82500 }], createdAt: now, source: src('m2', 'CDSL <ecas@cdslstatement.com>', 'CDSL CAS') },
    { id: 'h6', assetClass: 'gold', name: 'Sovereign Gold Bond 2023-24 S-III', isin: 'IN0020230184', platform: 'RBI (NSDL)', units: 10, invested: 59260, price: 7712, pricedAt: at(-1), transactions: [{ date: at(-700), amount: -59260 }], createdAt: now, source: src('m2', 'NSDL <nsdl-cas@nsdl.co.in>', 'NSDL CAS') }
  ];
  // A small day's move so the Investments screen shows a day's change in sample mode.
  for (const h of v.holdings) if (h.price) { h.prevPrice = +(h.price * (1.004 - (h.units % 7) * 0.0016)).toFixed(2); h.pricedAt = at(-1); }
  v.prices = { day: at(-1), at: new Date().toISOString() };
  v.deposits = [
    { id: 'dp1', kind: 'fd', bank: 'HDFC Bank', accountNo: '50300012345678', principal: 300000, rate: 7.25, start: at(-300), maturity: at(65), payout: 'cumulative', currency: 'INR', createdAt: now, source: { channel: 'manual', sample: true } },
    { id: 'dp2', kind: 'rd', bank: 'SBI', accountNo: '39876543210', principal: 10000, rate: 6.8, start: at(-200), maturity: at(530), currency: 'INR', createdAt: now, source: { channel: 'manual', sample: true } }
  ];
  v.loans = [
    { id: 'ln1', kind: 'home', lender: 'ICICI Bank', accountNo: 'LBMUM00012345678', principal: 4500000, rate: 8.6, tenureMonths: 240, firstEmi: `${at(-700).slice(0, 8)}05`, currency: 'INR', createdAt: now, source: { channel: 'manual', sample: true } }
  ];
  v.policies = [
    { id: 'po1', kind: 'health', insurer: 'Star Health', policyNo: 'P/171111/01/2026/001234', insured: 'Aarav, Neha, Kabir', sumInsured: 1000000, premium: 24568, frequency: 'yearly', currency: 'INR', start: at(-340), renewal: at(25), nominee: 'Neha Kapoor (Spouse)', agent: '1800 425 2255', createdAt: now, source: { channel: 'manual', sample: true } }
  ];
  v.trips = [
    { id: 't1', mode: 'flight', title: 'Bengaluru → Delhi · return', carrier: 'IndiGo', number: '6E2131', pnr: 'QX7LMP', bookingNo: 'NF2612049981', provider: 'IndiGo', from: 'BLR', to: 'DEL', start: `${at(5)}T06:40`, end: `${at(8)}T23:00`, seat: '14C', checkInUrl: 'https://www.goindigo.in/web-check-in.html', status: 'changed',
      legs: [
        { from: 'BLR', to: 'DEL', fromName: 'Kempegowda International Airport', toName: 'Indira Gandhi International Airport', fromTerminal: '1', toTerminal: '1', depart: `${at(5)}T06:40`, arrive: `${at(5)}T09:25`, carrier: 'IndiGo', number: '6E2131', cabin: 'Economy', aircraft: 'Airbus A321neo', seat: '14C', minutes: 165 },
        { from: 'DEL', to: 'BLR', fromName: 'Indira Gandhi International Airport', toName: 'Kempegowda International Airport', fromTerminal: '3', toTerminal: '2', depart: `${at(8)}T20:10`, arrive: `${at(8)}T23:00`, carrier: 'Air India', number: 'AI503', cabin: 'Economy', aircraft: 'Airbus A320neo', seat: '21A', minutes: 170 }
      ],
      passengers: [{ name: 'Aarav Kapoor', eticket: '312-2219884730' }],
      baggage: { cabin: '1 piece · 7 kg each', checked: '15 kg', personal: 'Not included' },
      amount: 14862, currency: 'INR',
      updates: [{ at: `${at(-1)}T09:12:00Z`, note: 'AI503 departure 19:40 → 20:10' }],
      createdAt: now, source: src('m1', 'IndiGo <reservations@customer.goindigo.in>', 'Your IndiGo itinerary') },
    { id: 't2', mode: 'hotel', title: 'The Lodhi, New Delhi', pnr: 'LDH-55821', to: 'New Delhi', start: at(5), end: at(8), createdAt: now, source: src('m1', 'Booking.com <noreply@booking.com>', 'Booking confirmation') },
    { id: 't4', mode: 'train', title: 'SBC → MAS', carrier: 'IRCTC', number: '12028', pnr: '4521889031', from: 'SBC', to: 'MAS', start: `${at(34)}T06:00:00+05:30`, seat: 'C3 / 42', createdAt: now, source: src('m3', 'IRCTC <ticketadmin@irctc.co.in>', 'Booking Confirmation') }
  ];
  v.medicines = [
    { id: 'md1', name: 'Vitamin D3', times: [], slots: ['after_breakfast'], days: [0, 3], startDate: at(-40), withFood: 'after', stock: 3, taken: {}, createdAt: now, source: { channel: 'manual' } },
    { id: 'md2', name: 'Metformin', times: [], slots: ['after_breakfast', 'after_dinner'], startDate: at(-90), withFood: 'after', stock: 24, taken: { [t]: ['08:45'] }, createdAt: now, source: { channel: 'manual' } },
    { id: 'md3', name: 'Omega-3', times: [], slots: ['after_lunch'], days: [1, 3, 5], startDate: at(-20), withFood: 'after', stock: 40, taken: {}, createdAt: now, source: { channel: 'manual' } }
  ];
  const bd = (n: number, year: number) => `${year}-${at(n).slice(5)}`;
  v.people = [
    { id: 'p1', name: 'Maa', relation: 'Mother', birthday: bd(2, 1962), createdAt: now, source: { channel: 'manual' } },
    { id: 'p2', name: 'Riya', relation: 'Sister', birthday: bd(13, 1994), createdAt: now, source: { channel: 'calendar' } },
    { id: 'p3', name: 'Kabir', relation: 'Son', birthday: bd(41, 2019), createdAt: now, source: { channel: 'manual' } },
    { id: 'p4', name: 'Neha & Aarav', relation: 'Anniversary', anniversary: bd(9, 2016), createdAt: now, source: { channel: 'manual' } },
    { id: 'p5', name: 'Vikram', relation: 'Friend', birthday: bd(65, 1990), createdAt: now, source: { channel: 'calendar' } }
  ];
  v.notes = [
    { id: 'n1', title: 'Passport renewal', body: 'Passport expires soon — book Passport Seva appointment.', expiry: at(84), color: 'sky', pinned: true, createdAt: now, source: { channel: 'manual' } },
    { id: 'n2', title: 'Car insurance', body: 'Policy #MTR-221903 with ICICI Lombard. Compare renewal quotes 2 weeks before.', expiry: at(37), color: 'amber', createdAt: now, source: { channel: 'manual' } },
    { id: 'n3', title: 'Pick up dry cleaning', body: '', remindAt: at(1), color: 'plain', createdAt: now, source: { channel: 'manual' } },
    { id: 'n4', title: 'Annual health check-up', body: 'Apollo Clinic, fasting from 10 pm.', remindAt: at(12), color: 'rose', createdAt: now, source: src('m1', 'Apollo <care@apollo247.com>', 'Appointment confirmed') }
  ];
  v.pending = [
    { id: 'pd1', section: 'subscriptions', summary: 'Swiggy One · ₹299 / quarter', confidence: 0.82, source: src('m1', 'Swiggy <noreply@swiggy.in>', 'Your Swiggy One membership is renewed', -1), entity: { type: 'subscription', data: { merchant: 'Swiggy One', amount: 299, cycle: 'quarterly', renewsOn: at(89), lastCharged: at(-1), store: 'direct', active: true } } },
    { id: 'pd2', section: 'bills', summary: 'Mahanagar Gas · ₹612', confidence: 0.74, source: src('m3', 'MGL <ebill@mahanagargas.com>', 'Fwd: Your gas bill', -2), entity: { type: 'bill', data: { payee: 'Mahanagar Gas', amount: 612, dueDate: at(9), category: 'utility' } } },
    { id: 'pd3', section: 'travel', summary: 'BOM → GOI · PNR H8RT2Q', confidence: 0.95, source: src('m4', 'Akasa Air <noreply@akasaair.com>', 'Booking confirmed', -1), entity: { type: 'trip', data: { mode: 'flight', title: 'BOM → GOI', carrier: 'Akasa Air', number: 'QP 1407', pnr: 'H8RT2Q', from: 'BOM', to: 'GOI', start: `${at(52)}T11:15:00+05:30` } } }
  ];
  v.senders = [
    { sender: 'hdfcbank.net', decision: 'track', section: 'money', pdfPasswordPattern: 'name4+DDMM' },
    { sender: 'camsonline.com', decision: 'track', section: 'investments', pdfPasswordPattern: 'PAN' },
    { sender: 'promotions.myntra.com', decision: 'ignore' }
  ];
  v.identity = { fullName: 'Aarav Kapoor', dob: '1988-04-12', pan: 'ABCPK1234F', mobileLast4: '4410', cardLast4s: ['4417', '9021'] };
  v.log = [
    { at: now, text: '3 authentication emails destroyed unread by the OTP firewall this week', kind: 'blocked' },
    { at: now, text: 'Duplicate HDFC statement (received in 2 mailboxes) merged', kind: 'info' }
  ];
  // 180 days of portfolio snapshots (illustrative sample series).
  const finalValue = v.holdings.reduce((s, h) => s + h.units * (h.price ?? 0), 0);
  const finalInvested = v.holdings.reduce((s, h) => s + h.invested, 0);
  v.history = Array.from({ length: 26 }, (_, i) => {
    const k = i / 25;
    const invested = finalInvested * (0.82 + 0.18 * k);
    const drift = invested * (1 + 0.14 * k) + Math.sin(i * 1.3) * finalInvested * 0.018 + Math.cos(i * 0.7) * finalInvested * 0.012;
    return { date: at(-7 * (25 - i)), value: i === 25 ? finalValue : drift, invested: i === 25 ? finalInvested : invested };
  });
  const nowIso = new Date().toISOString();
  v.orders = [
    { id: 'o1', merchant: 'Amazon', orderId: '408-1234567-7654321', items: 'boAt Airdopes 141', status: 'out_for_delivery', statusAt: nowIso, expected: t, courier: 'Amazon Logistics', trackingNo: 'TBA328765412000', amount: 1299, currency: 'INR', kind: 'shopping', history: [{ status: 'ordered', at: `${at(-3)}T10:00:00Z` }, { status: 'shipped', at: `${at(-1)}T09:00:00Z` }, { status: 'out_for_delivery', at: nowIso }], createdAt: now, source: src('m1', 'Amazon.in <shipment-tracking@amazon.in>', 'Out for delivery: boAt Airdopes 141', 0) },
    { id: 'o2', merchant: 'Myntra', orderId: '1187263540921', items: 'Levi’s 511 Slim Jeans', status: 'shipped', statusAt: `${at(-1)}T12:00:00Z`, expected: at(2), courier: 'Ekart', trackingNo: 'FMPC2345678901', amount: 2499, currency: 'INR', kind: 'shopping', history: [{ status: 'ordered', at: `${at(-2)}T08:00:00Z` }, { status: 'shipped', at: `${at(-1)}T12:00:00Z` }], createdAt: now, source: src('m1', 'Myntra <updates@myntra.com>', 'Your order has been shipped', -1) },
    { id: 'o3', merchant: 'Swiggy', items: 'Dinner from Meghana Foods', status: 'delivered', statusAt: `${at(-1)}T15:30:00Z`, expected: at(-1), amount: 642, currency: 'INR', kind: 'food', history: [{ status: 'ordered', at: `${at(-1)}T14:50:00Z` }, { status: 'delivered', at: `${at(-1)}T15:30:00Z` }], createdAt: now, source: src('m1', 'Swiggy <noreply@swiggy.in>', 'Your Swiggy order was delivered', -1) },
    { id: 'o4', merchant: 'IKEA', orderId: 'IK99812', items: 'MALM bed frame', status: 'ordered', statusAt: `${at(-1)}T10:00:00Z`, expected: at(6), amount: 15990, currency: 'INR', kind: 'shopping', history: [{ status: 'ordered', at: `${at(-1)}T10:00:00Z` }], createdAt: now, source: src('m3', 'IKEA <noreply@ikea.in>', 'Order confirmation IK99812', -1) }
  ];
  // A few sample entries for Today's "Latest updates" and the Updates history.
  const ago = (min: number) => new Date(Date.now() - min * 60000).toISOString();
  v.updates = [
    { id: 'u1', at: ago(12), kind: 'status', route: 'orders', itemId: 'o1', title: 'Out for delivery: boAt Airdopes 141', detail: 'Amazon', from: 'Amazon.in' },
    { id: 'u2', at: ago(95), kind: 'changed', route: 'travel', itemId: 't1', title: 'Trip updated: Bengaluru → Delhi · return', detail: 'new departure time', from: 'IndiGo' },
    { id: 'u3', at: ago(60 * 20), kind: 'status', route: 'orders', itemId: 'o2', title: 'Shipped: Levi’s 511 Slim Jeans', detail: 'Myntra', from: 'Myntra' },
    { id: 'u4', at: ago(60 * 26), kind: 'new', route: 'bills', itemId: 'b1', title: 'New bill: BESCOM Electricity', detail: '₹3,240 · due in 2 days', from: 'BESCOM', seen: true },
    { id: 'u5', at: ago(60 * 50), kind: 'paid', route: 'bills', itemId: 'b2', title: 'ACT Fibernet bill paid', detail: '₹1,179', from: 'ACT', seen: true }
  ];
  // Calendar: a meeting later today, one tomorrow (times on this phone's clock).
  const atLocal = (days: number, h: number, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d.toISOString(); };
  const laterToday = Math.min(22, new Date().getHours() + 2);
  v.events = [
    { id: 'ev-s1', key: 'ev-s1', uid: 'ev-s1@sample', createdAt: now, source: { channel: 'calendar', sender: 'Google Calendar' }, title: 'Coffee with Priya (Example Bank)', start: atLocal(0, laterToday), end: atLocal(0, laterToday, 45), location: 'Palm Cafe, 1 Example Street', organizer: 'Priya Shah', response: 'accepted', status: 'confirmed', origin: 'google', alarmMins: 15 },
    { id: 'ev-s2', key: 'ev-s2', uid: 'ev-s2@sample', createdAt: now, source: { channel: 'calendar', sender: 'Google Calendar' }, title: 'Quarterly review', start: atLocal(1, 10), end: atLocal(1, 11), link: 'https://meet.google.com/aaa-bbbb-ccc', organizer: 'Rahul Mehta', response: 'needs-action', status: 'confirmed', origin: 'google', alarmMins: 10 }
  ];
  v.tickets = [
    { id: 'tk-s1', createdAt: now, source: { channel: 'email', sender: 'Star Cinemas <ticket@cinema.example>' }, kind: 'movie', title: 'The Long Monsoon', provider: 'Star Cinemas', venue: 'City Mall, Screen 5', start: `${at(0)}T21:15`, seats: 'F7, F8', quantity: 2, ref: 'SC7Q2K9', ticketsAt: 'email', amount: 70, currency: 'AED' },
    { id: 'tk-s2', createdAt: now, source: { channel: 'email', sender: 'Platinumlist <notifications@tickets.example>' }, kind: 'concert', title: 'Sitar by the Sea', provider: 'Platinumlist', venue: 'Coca-Cola Arena, Dubai', start: `${at(24)}T20:00`, quantity: 2, ref: '35199999', ticketsAt: 'app', ticketsApp: 'Platinumlist app', amount: 590, currency: 'AED' }
  ];
  v.identity.gender = 'male';
  // Every sample record carries a SAMPLE tag so it is never confused with real data.
  for (const s of v.subscriptions) { s.validTill = s.renewsOn; s.autoRenew = true; }
  for (const k of ['cards', 'bills', 'subscriptions', 'holdings', 'trips', 'medicines', 'people', 'notes', 'pending', 'orders', 'deposits', 'loans', 'policies', 'events', 'tickets'] as const) {
    for (const x of (v[k] ?? []) as { source: { sample?: boolean } }[]) x.source = { ...x.source, sample: true };
  }
  v.mailboxes.forEach(m => (m.sample = true));
  v.senders.forEach(s => ((s as any).sample = true));
  return v;
}

/** Raw sample emails for the in-app "Test the pipeline" feature. */
export function sampleEmails(): { label: string; raw: string }[] {
  const t = todayIso();
  const d = (n: number) => addDays(t, n);
  const hdr = (from: string, subject: string, id: string, html = false) =>
    `From: ${from}\r\nTo: q8m2ta@in.navras.app\r\nSubject: ${subject}\r\nMessage-ID: <${id}@sample.navras>\r\nDate: ${new Date().toUTCString()}\r\nMIME-Version: 1.0\r\nContent-Type: ${html ? 'text/html' : 'text/plain'}; charset=utf-8\r\n\r\n`;
  return [
    {
      label: 'Card statement (unknown bank)',
      raw: hdr('Kotak Mahindra Bank <cardstatements@kotak.com>', 'Your Kotak Credit Card Statement', 'kotak1') +
        `Dear Customer,\nYour credit card XXXX XXXX XXXX 7781 statement is ready.\nStatement Date: ${d(-5)}\nTotal Amount Due: Rs. 31,450.00\nMinimum Amount Due: Rs. 1,575.00\nPayment Due Date: ${d(15)}\nCredit Limit: Rs. 2,50,000\n`
    },
    {
      label: 'Flight e-ticket (schema.org)',
      raw: hdr('Vistara Airlines <noreply@airvistara.com>', 'Your e-ticket', 'vistara1', true) +
        `<html><head><script type="application/ld+json">{"@context":"http://schema.org","@type":"FlightReservation","reservationNumber":"VX92PL","reservationFor":{"@type":"Flight","flightNumber":"945","airline":{"@type":"Airline","name":"Air India","iataCode":"AI"},"departureAirport":{"@type":"Airport","iataCode":"DEL"},"arrivalAirport":{"@type":"Airport","iataCode":"BOM"},"departureTime":"${d(20)}T07:30:00+05:30","arrivalTime":"${d(20)}T09:40:00+05:30"}}</script></head><body>Your booking is confirmed.</body></html>`
    },
    {
      label: 'Subscription receipt (Google Play)',
      raw: hdr('Google Play <googleplay-noreply@google.com>', 'Your Google Play Order Receipt', 'gplay1') +
        `Thank you. You've subscribed to Headspace.\nHeadspace: Meditation & Sleep — Monthly subscription\nTotal: ₹399.00/month\nNext billing date: ${d(30)}\n`
    },
    {
      label: 'Yahoo manual forward (electricity)',
      raw: hdr('Aarav <aarav_old@yahoo.com>', 'Fwd: Electricity Bill', 'fwd1') +
        `---------- Forwarded message ---------\nFrom: Tata Power <billing@tatapower.com>\nDate: ${new Date().toDateString()}\nSubject: Your electricity bill\nTo: aarav_old@yahoo.com\n\nDear Consumer, Consumer No: 900012345\nBill Amount: Rs. 2,148.00\nDue Date: ${d(9)}\n`
    },
    {
      label: 'Amazon shipment (arriving tomorrow)',
      raw: hdr('Amazon.in <shipment-tracking@amazon.in>', 'Your Amazon.in order of "Prestige Induction Cooktop" has shipped', 'amz1') +
        `Hello Aarav,\nYour package has been shipped and is on the way.\nArriving tomorrow\nOrder #408-9988776-1234567\nCarrier: Delhivery  Tracking ID: 1490812345678\nOrder Total: ₹2,899.00\n`
    },
    {
      label: 'Same order: out for delivery',
      raw: hdr('Amazon.in <shipment-tracking@amazon.in>', 'Out for delivery: Prestige Induction Cooktop', 'amz2') +
        `Your package is out for delivery today.\nOrder #408-9988776-1234567\n`
    },
    {
      label: 'OTP email (must be destroyed)',
      raw: hdr('Some Bank <alerts@somebank.com>', 'Your OTP for login', 'otp1') + `482913 is your one time password. Do not share this with anyone.\n`
    },
    {
      label: 'Gmail forwarding confirmation',
      raw: hdr('Gmail Team <forwarding-noreply@google.com>', '(#518230947) Gmail Forwarding Confirmation - Receive Mail from aarav.personal@gmail.com', 'gfc1') +
        `aarav.personal@gmail.com has requested to automatically forward mail to your email address.\nConfirmation code: 518230947\nhttps://mail-settings.google.com/mail/vf-abc123\n`
    }
  ];
}
