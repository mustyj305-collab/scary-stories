import { describe, it, expect } from 'vitest';
import { computeAllocations, computeLine, splitEqually, DEFAULT_TEMPLATE, type ApplicationAmounts } from '@/lib/allocation';
import { parseNaira } from '@/lib/money';

const N = (s: string) => parseNaira(s)!;
const amounts = (o: Partial<ApplicationAmounts> = {}): ApplicationAmounts => ({
  available: N('120000000'), applied: N('110000000'), approved: N('100000000'), received: N('100000000'), serviceFee: 0, ...o,
});

describe('allocation engine', () => {
  it('applies the proposed 50/25/10/10/5 template exactly and leaves nothing unallocated', () => {
    const r = computeAllocations(amounts(), DEFAULT_TEMPLATE);
    expect(r.lines.map((l) => l.effectiveKobo)).toEqual([N('50000000'), N('25000000'), N('10000000'), N('10000000'), N('5000000')]);
    expect(r.total).toBe(N('100000000'));
    expect(r.unallocated).toBe(0);
    expect(r.client).toBe(N('50000000'));
    expect(r.revenue).toBe(N('50000000'));
    expect(r.alerts).toEqual([]);
  });

  it('uses the selected basis for each line', () => {
    const a = amounts({ received: 0 });
    expect(computeLine(a, { category: 'client', label: 'c', method: 'percentage', percentage: 10, basis: 'available_credit' }).effectiveKobo).toBe(N('12000000'));
    expect(computeLine(a, { category: 'client', label: 'c', method: 'percentage', percentage: 10, basis: 'applied_amount' }).effectiveKobo).toBe(N('11000000'));
    expect(computeLine(a, { category: 'client', label: 'c', method: 'percentage', percentage: 10, basis: 'custom', customBasisKobo: N('1000') }).effectiveKobo).toBe(N('100'));
    expect(computeLine(a, { category: 'other_deduction', label: 'f', method: 'fixed', fixedKobo: N('250000'), basis: 'received_amount' }).basisKobo).toBe(0);
  });

  it('never treats unallocated funds as profit', () => {
    const lines = DEFAULT_TEMPLATE.slice(0, 2); // only 75% allocated
    const r = computeAllocations(amounts(), lines);
    expect(r.unallocated).toBe(N('25000000'));
    expect(r.netProfit).toBe(0);
    expect(r.alerts.map((a) => a.code)).toContain('unallocated');
    expect(r.alerts.map((a) => a.code)).toContain('percent_total');
  });

  it('flags over-allocation', () => {
    const lines = [...DEFAULT_TEMPLATE, { category: 'other_deduction' as const, label: 'Extra', method: 'fixed' as const, fixedKobo: 1, basis: 'received_amount' as const }];
    const r = computeAllocations(amounts(), lines);
    expect(r.unallocated).toBe(-1);
    expect(r.alerts.find((a) => a.code === 'over_allocated')?.severity).toBe('danger');
  });

  it('flags received differing from approved, and manual overrides', () => {
    const lines = DEFAULT_TEMPLATE.map((l, i) => (i === 0 ? { ...l, overrideKobo: N('49000000') } : l));
    const r = computeAllocations(amounts({ received: N('99000000') }), lines);
    const codes = r.alerts.map((a) => a.code);
    expect(codes).toContain('received_differs');
    expect(codes).toContain('override');
    expect(r.lines[0].computedKobo).toBe(N('49500000'));
    expect(r.lines[0].effectiveKobo).toBe(N('49000000'));
  });

  it('counts revenue and profit only once money is received', () => {
    const r = computeAllocations(amounts({ received: 0 }), DEFAULT_TEMPLATE);
    expect(r.fundBase).toBe(N('100000000'));
    expect(r.revenue).toBe(0);
    expect(r.netProfit).toBe(0);
  });

  it('keeps retained company share as the only profit line', () => {
    const lines = [
      { category: 'client' as const, label: 'Client', method: 'percentage' as const, percentage: 60, basis: 'received_amount' as const },
      { category: 'company_retained' as const, label: 'Retained', method: 'percentage' as const, percentage: 40, basis: 'received_amount' as const },
    ];
    const r = computeAllocations(amounts(), lines);
    expect(r.netProfit).toBe(N('40000000'));
  });
});

describe('splitEqually', () => {
  it('splits exactly, remainder kobo to the first shares', () => {
    expect(splitEqually(10, 3)).toEqual([4, 3, 3]);
    expect(splitEqually(N('10000000'), 4)).toEqual(Array(4).fill(N('2500000')));
    expect(splitEqually(5, 0)).toEqual([]);
    const parts = splitEqually(1_000_000_01, 7);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1_000_000_01);
  });
});
