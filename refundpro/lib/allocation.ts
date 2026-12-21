/**
 * Client-side mirror of the database allocation engine (private.compute_allocation
 * and private.application_figures). The database remains the source of truth;
 * this is used for what-if previews in the Allocation Calculator and is
 * covered by unit tests that assert identical results.
 */
import { pctOf } from './money';
import type { AllocationBasis, AllocationCategory } from './constants';

export interface ApplicationAmounts {
  available: number; applied: number; approved: number; received: number; serviceFee: number;
}

export interface AllocationLineInput {
  id?: string;
  category: AllocationCategory;
  label: string;
  method: 'percentage' | 'fixed';
  percentage?: string | number | null;
  fixedKobo?: number | null;
  basis: AllocationBasis;
  customBasisKobo?: number | null;
  overrideKobo?: number | null;
}

export interface AllocationLineResult extends AllocationLineInput {
  basisKobo: number;
  computedKobo: number;
  effectiveKobo: number;
}

export interface AllocationAlert { severity: 'danger' | 'warning' | 'info'; code: string; message: string }

export function basisAmount(a: ApplicationAmounts, basis: AllocationBasis, custom?: number | null): number {
  switch (basis) {
    case 'available_credit': return a.available;
    case 'applied_amount': return a.applied;
    case 'approved_amount': return a.approved;
    case 'received_amount': return a.received;
    case 'service_fee': return a.serviceFee;
    case 'custom': return custom ?? 0;
    default: return 0;
  }
}

export function computeLine(a: ApplicationAmounts, l: AllocationLineInput): AllocationLineResult {
  const basisKobo = l.method === 'fixed' ? 0 : basisAmount(a, l.basis, l.customBasisKobo);
  const computedKobo = l.method === 'fixed' ? (l.fixedKobo ?? 0) : Number(pctOf(basisKobo, l.percentage ?? 0));
  const effectiveKobo = l.overrideKobo ?? computedKobo;
  return { ...l, basisKobo, computedKobo, effectiveKobo };
}

export function computeAllocations(a: ApplicationAmounts, lines: AllocationLineInput[]) {
  const results = lines.map((l) => computeLine(a, l));
  const fundBase = a.received > 0 ? a.received : a.approved;
  const total = results.reduce((s, r) => s + r.effectiveKobo, 0);
  const byCat = (c: AllocationCategory) => results.filter((r) => r.category === c).reduce((s, r) => s + r.effectiveKobo, 0);
  const client = byCat('client');
  const revenue = a.received > 0 ? total - client : 0;
  const netProfit = a.received > 0 ? byCat('company_retained') : 0;
  const unallocated = fundBase - total;

  const alerts: AllocationAlert[] = [];
  if (fundBase > 0 && total > fundBase) alerts.push({ severity: 'danger', code: 'over_allocated', message: 'Allocations exceed available funds' });
  if (a.received > 0 && unallocated > 0) alerts.push({ severity: 'warning', code: 'unallocated', message: 'Funds remain unallocated (not treated as profit)' });
  if (a.received > 0 && a.approved > 0 && a.received !== a.approved) alerts.push({ severity: 'warning', code: 'received_differs', message: 'Amount received differs from approved refund' });
  const pctByBasis = new Map<string, bigint>();
  for (const l of lines) {
    if (l.method !== 'percentage') continue;
    const s = String(l.percentage ?? 0);
    const [i, f = ''] = s.split('.');
    pctByBasis.set(l.basis, (pctByBasis.get(l.basis) ?? 0n) + BigInt(i || '0') * 10000n + BigInt(f.padEnd(4, '0').slice(0, 4) || '0'));
  }
  for (const [basis, scaled] of pctByBasis) {
    if (scaled !== 1000000n) alerts.push({ severity: 'warning', code: 'percent_total', message: `Percentages on basis "${basis}" total ${Number(scaled) / 10000}%` });
  }
  for (const r of results) {
    if (r.overrideKobo !== null && r.overrideKobo !== undefined && r.overrideKobo !== r.computedKobo) {
      alerts.push({ severity: 'info', code: 'override', message: `${r.label}: manual amount differs from calculated amount` });
    }
  }
  return { lines: results, fundBase, total, client, revenue, netProfit, unallocated, alerts };
}

/** Split a pool equally in kobo; remainder kobo go to the first shares (matches SQL). */
export function splitEqually(poolKobo: number, n: number): number[] {
  if (n <= 0) return [];
  const each = Math.floor(poolKobo / n);
  const rem = poolKobo - each * n;
  return Array.from({ length: n }, (_, i) => each + (i < rem ? 1 : 0));
}

export const DEFAULT_TEMPLATE: AllocationLineInput[] = [
  { category: 'client', label: 'Client entitlement', method: 'percentage', percentage: 50, basis: 'received_amount' },
  { category: 'rard', label: 'RARD allocation', method: 'percentage', percentage: 25, basis: 'received_amount' },
  { category: 'auditor', label: 'Auditor fees', method: 'percentage', percentage: 10, basis: 'received_amount' },
  { category: 'external_facilitator', label: 'External facilitator fees', method: 'percentage', percentage: 10, basis: 'received_amount' },
  { category: 'internal_facilitator', label: 'Internal facilitator fees', method: 'percentage', percentage: 5, basis: 'received_amount' },
];
