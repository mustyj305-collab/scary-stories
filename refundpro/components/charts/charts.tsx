'use client';
import { useState, type ReactNode } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, LineChart, Line,
} from 'recharts';
import { Table2, BarChart3 } from 'lucide-react';
import { formatNaira, formatNairaCompact } from '@/lib/money';

export const SERIES = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)', 'var(--s8)'];

type Row = Record<string, string | number | null>;
interface SeriesDef { key: string; label: string; money?: boolean }

function fmt(v: unknown, money?: boolean) {
  if (typeof v !== 'number') return String(v ?? '—');
  return money ? formatNaira(v) : v.toLocaleString('en-NG');
}

/** Chart card with a chart/table toggle (table view = accessible alternative). */
export function ChartCard({ title, rows, xKey, series, children, height = 260 }: {
  title: string; rows: Row[]; xKey: string; series: SeriesDef[]; children: ReactNode; height?: number;
}) {
  const [table, setTable] = useState(false);
  return (
    <section className="card">
      <header className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 dark:border-navy-700">
        <h3 className="text-sm font-semibold text-navy dark:text-white">{title}</h3>
        <button className="btn-ghost btn-sm" onClick={() => setTable((t) => !t)} aria-label={table ? 'Show chart' : 'Show table'}>
          {table ? <BarChart3 className="h-4 w-4" /> : <Table2 className="h-4 w-4" />}
        </button>
      </header>
      <div className="p-3">
        {rows.length === 0 ? <p className="py-10 text-center text-sm text-slate-500">No data for the selected filters.</p>
          : table ? (
            <div className="overflow-auto" style={{ maxHeight: height }}>
              <table className="table text-xs">
                <thead><tr><th>{xKey}</th>{series.map((s) => <th key={s.key} className="num">{s.label}</th>)}</tr></thead>
                <tbody>{rows.map((r, i) => <tr key={i}><td>{String(r[xKey])}</td>{series.map((s) => <td key={s.key} className="num money">{fmt(r[s.key], s.money)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          ) : <div className="money" style={{ height }}>{children}</div>}
      </div>
    </section>
  );
}

const axis = { stroke: 'var(--chart-text)', fontSize: 11, tickLine: false, axisLine: false } as const;
const tooltipStyle = { contentStyle: { background: 'var(--chart-surface)', border: '1px solid var(--chart-grid)', borderRadius: 8, fontSize: 12 }, cursor: { fill: 'rgba(100,116,139,0.08)' } };

export function MoneyBars({ title, rows, xKey, series, stacked, horizontal, height }: {
  title: string; rows: Row[]; xKey: string; series: SeriesDef[]; stacked?: boolean; horizontal?: boolean; height?: number;
}) {
  return (
    <ChartCard title={title} rows={rows} xKey={xKey} series={series} height={height}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout={horizontal ? 'vertical' : 'horizontal'} barGap={2} margin={{ left: horizontal ? 8 : 0, right: 8, top: 4 }}>
          <CartesianGrid stroke="var(--chart-grid)" vertical={!!horizontal} horizontal={!horizontal} />
          {horizontal ? (<>
            <XAxis type="number" {...axis} tickFormatter={(v) => formatNairaCompact(v)} />
            <YAxis type="category" dataKey={xKey} {...axis} width={120} />
          </>) : (<>
            <XAxis dataKey={xKey} {...axis} />
            <YAxis {...axis} tickFormatter={(v) => series[0]?.money ? formatNairaCompact(v) : String(v)} width={64} />
          </>)}
          <Tooltip {...tooltipStyle} formatter={(v: number, name: string) => [fmt(v, series.find((s) => s.label === name)?.money), name]} />
          {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
          {series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} fill={SERIES[i]} stackId={stacked ? 'a' : undefined}
              radius={stacked ? (i === series.length - 1 ? [4, 4, 0, 0] : 0) : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
              stroke="var(--chart-surface)" strokeWidth={stacked ? 1 : 0} maxBarSize={36} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function MoneyLines({ title, rows, xKey, series, height }: { title: string; rows: Row[]; xKey: string; series: SeriesDef[]; height?: number }) {
  return (
    <ChartCard title={title} rows={rows} xKey={xKey} series={series} height={height}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ right: 8, top: 4 }}>
          <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey={xKey} {...axis} />
          <YAxis {...axis} tickFormatter={(v) => formatNairaCompact(v)} width={64} />
          <Tooltip {...tooltipStyle} cursor={{ stroke: 'var(--chart-text)', strokeDasharray: '3 3' }}
            formatter={(v: number, name: string) => [formatNaira(v), name]} />
          {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
          {series.map((s, i) => <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={SERIES[i]} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />)}
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

/** Part-to-whole as a single segmented bar with a legend table (avoids pies). */
export function Breakdown({ title, items }: { title: string; items: { name: string; value: number }[] }) {
  const data = items.filter((i) => i.value > 0);
  const total = data.reduce((s, i) => s + i.value, 0);
  return (
    <section className="card">
      <header className="border-b border-slate-100 px-4 py-2.5 dark:border-navy-700"><h3 className="text-sm font-semibold text-navy dark:text-white">{title}</h3></header>
      <div className="p-4">
        {total === 0 ? <p className="py-8 text-center text-sm text-slate-500">No allocations yet.</p> : (<>
          <div className="flex h-4 w-full overflow-hidden rounded-full" role="img" aria-label={title}>
            {data.map((d, i) => <div key={d.name} title={`${d.name}: ${formatNaira(d.value)}`} style={{ width: `${(d.value / total) * 100}%`, background: SERIES[i % 8] }} className="border-r-2 border-white last:border-r-0 dark:border-navy-800" />)}
          </div>
          <table className="mt-4 w-full text-sm">
            <tbody>
              {data.map((d, i) => (
                <tr key={d.name} className="border-b border-slate-50 dark:border-navy-700">
                  <td className="py-1.5"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: SERIES[i % 8] }} />{d.name}</td>
                  <td className="num money py-1.5">{formatNaira(d.value)}</td>
                  <td className="num w-16 py-1.5 text-slate-500">{((d.value / total) * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>)}
      </div>
    </section>
  );
}

export function CountBars({ title, rows, xKey, yKey, label, height }: { title: string; rows: Row[]; xKey: string; yKey: string; label: string; height?: number }) {
  return (
    <ChartCard title={title} rows={rows} xKey={xKey} series={[{ key: yKey, label }]} height={height}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ right: 8, top: 4 }}>
          <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey={xKey} {...axis} interval={0} />
          <YAxis {...axis} allowDecimals={false} width={32} />
          <Tooltip {...tooltipStyle} />
          <Bar dataKey={yKey} name={label} fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
