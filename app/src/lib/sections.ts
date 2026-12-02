import { Sun, CreditCard, TrendingUp, ReceiptText, Repeat, Plane, HeartPulse, Users, NotebookPen, Package, type LucideIcon } from 'lucide-react';
import type { SectionId } from './types';

export interface SectionMeta {
  id: SectionId;
  label: string;
  blurb: string;
  icon: LucideIcon;
  color: string;   // solid accent
  soft: string;    // tint background
  grad: string;    // css gradient for icons
}

export const SECTIONS: SectionMeta[] = [
  { id: 'today', label: 'Today', blurb: 'Your daily brief', icon: Sun, color: '#F59E0B', soft: '#FEF3C7', grad: 'linear-gradient(135deg,#FBBF24,#F97316)' },
  { id: 'money', label: 'Money', blurb: 'Cards & dues', icon: CreditCard, color: '#4F46E5', soft: '#E0E7FF', grad: 'linear-gradient(135deg,#6366F1,#4338CA)' },
  { id: 'investments', label: 'Investments', blurb: 'Funds, stocks, gold', icon: TrendingUp, color: '#059669', soft: '#D1FAE5', grad: 'linear-gradient(135deg,#34D399,#059669)' },
  { id: 'bills', label: 'Bills', blurb: 'Utilities, EMIs, insurance', icon: ReceiptText, color: '#EA580C', soft: '#FFEDD5', grad: 'linear-gradient(135deg,#FB923C,#EA580C)' },
  { id: 'subscriptions', label: 'Subscriptions', blurb: 'Renewals & spend', icon: Repeat, color: '#7C3AED', soft: '#EDE9FE', grad: 'linear-gradient(135deg,#A78BFA,#7C3AED)' },
  { id: 'orders', label: 'Orders', blurb: 'Deliveries & shipments', icon: Package, color: '#0D9488', soft: '#CCFBF1', grad: 'linear-gradient(135deg,#2DD4BF,#0D9488)' },
  { id: 'travel', label: 'Travel', blurb: 'Flights, trains, stays', icon: Plane, color: '#0284C7', soft: '#E0F2FE', grad: 'linear-gradient(135deg,#38BDF8,#0284C7)' },
  { id: 'health', label: 'Health', blurb: 'Medicines & check-ups', icon: HeartPulse, color: '#E11D48', soft: '#FFE4E6', grad: 'linear-gradient(135deg,#FB7185,#E11D48)' },
  { id: 'people', label: 'People', blurb: 'Birthdays & occasions', icon: Users, color: '#DB2777', soft: '#FCE7F3', grad: 'linear-gradient(135deg,#F472B6,#DB2777)' },
  { id: 'notes', label: 'Notes', blurb: 'Notes, reminders, documents', icon: NotebookPen, color: '#475569', soft: '#E2E8F0', grad: 'linear-gradient(135deg,#94A3B8,#475569)' }
];

export const section = (id: SectionId) => SECTIONS.find(s => s.id === id)!;
