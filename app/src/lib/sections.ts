import { Sun, CreditCard, TrendingUp, ReceiptText, Repeat, Plane, HeartPulse, Users, NotebookPen, Package, type LucideIcon } from 'lucide-react';
import type { SectionId } from './types';
import type { ArtName } from '../components/Art';

export interface SectionMeta {
  id: SectionId;
  label: string;
  blurb: string;
  icon: LucideIcon;
  art: ArtName;
  pastel: string;  // tile background
  deep: string;    // matching darker tone (tile buttons, progress)
  color: string;   // readable accent for text on paper
  soft: string;    // alias of pastel (older call sites)
  grad: string;    // alias kept for older call sites
}

const S = (id: SectionId, label: string, blurb: string, icon: LucideIcon, art: ArtName, pastel: string, deep: string, color: string): SectionMeta =>
  ({ id, label, blurb, icon, art, pastel, deep, color, soft: pastel, grad: pastel });

/** What's inside sections that hold more than their name says (shown under the name on tiles). */
export const SUBTEXT: Partial<Record<SectionId, string>> = {
  investments: 'Stocks, MF, Deposits & Loan tracker',
  travel: 'Flights, stays, movies, events',
  notes: 'Notes, IDs, Insurance'
};

export const SECTIONS: SectionMeta[] = [
  S('today', 'Today', 'Your daily brief', Sun, 'sun', '#F3D9A4', '#E2BE72', '#8A5A12'),
  S('money', 'Cards', 'Cards & dues', CreditCard, 'card', '#BEC5F4', '#9EA8EE', '#3B4290'),
  S('investments', 'Investments', 'Funds, stocks, gold', TrendingUp, 'plant', '#EAD67F', '#D4BC55', '#6B5A12'),
  S('bills', 'Bills', 'Utilities, EMIs, insurance', ReceiptText, 'bulb', '#F2DED5', '#E6C3B5', '#8A4A33'),
  S('subscriptions', 'Subscriptions', 'Renewals & validity', Repeat, 'loop', '#DCD6F7', '#C2B9F0', '#4F3F9A'),
  S('orders', 'Orders', 'Deliveries & shipments', Package, 'parcel', '#CBE4DD', '#A9D2C7', '#1F6B5C'),
  S('travel', 'Travel & Entertainment', 'Flights, stays, movies & events', Plane, 'plane', '#C9D9EE', '#A7C1E4', '#24527F'),
  S('health', 'Health', 'Medicines & check-ups', HeartPulse, 'pill', '#FFD9C8', '#F5BBA2', '#9A3F1E'),
  S('people', 'People', 'Birthdays & occasions', Users, 'gift', '#F8D7E3', '#EDB5C9', '#8E2E57'),
  S('notes', 'Notes', 'Notes, reminders, documents', NotebookPen, 'notebook', '#D9E0C8', '#BCC8A3', '#4A5A2A')
];

export const section = (id: SectionId) => SECTIONS.find(s => s.id === id)!;

/** The 9 sections a user can switch on or off (Today is always on). */
export const OPTIONAL_SECTIONS = SECTIONS.filter(s => s.id !== 'today');

type WithSettings = { settings: { hiddenSections?: SectionId[] } };
export const isShown = (v: WithSettings, id: SectionId) => id === 'today' || !(v.settings.hiddenSections ?? []).includes(id);
export const shownSections = (v: WithSettings) => SECTIONS.filter(s => isShown(v, s.id));
