import { createClient } from '@/lib/supabase/server';
import { getSession } from '@/lib/auth';
import { Card, Badge, Money, Field, DL, Alert } from '@/components/ui';
import { ActionForm, Modal, ActionButton, SubmitButton } from '@/components/client-ui';
import { ALLOCATION_BASES, ALLOCATION_CATEGORIES, label } from '@/lib/constants';
import { koboToDecimalString } from '@/lib/money';
import { facilitatorOptions } from '@/lib/lookups';
import {
  addAllocation, updateAllocation, overrideAllocation, setAllocationStatus, applyTemplate,
  addFacilitatorShare, updateFacilitatorShare, distributeEqually,
} from '../actions';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function LineFields({ l }: { l?: Row }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Label"><input name="label" defaultValue={l?.label ?? ''} required className="input" /></Field>
      <Field label="Method"><select name="method" defaultValue={l?.method ?? 'percentage'} className="input"><option value="percentage">Percentage</option><option value="fixed">Fixed amount</option></select></Field>
      <Field label="Percentage (%)" hint="Used when method is percentage"><input name="percentage" inputMode="decimal" defaultValue={l?.percentage ?? ''} className="input" /></Field>
      <Field label="Fixed amount (₦)" hint="Used when method is fixed"><input name="fixed_amount" inputMode="decimal" defaultValue={l?.fixed_kobo != null ? koboToDecimalString(l.fixed_kobo) : ''} className="input" /></Field>
      <Field label="Calculation basis" className="sm:col-span-2"><select name="basis" defaultValue={l?.basis ?? 'received_amount'} className="input">
        {Object.entries(ALLOCATION_BASES).filter(([k]) => k !== 'fixed').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Custom basis amount (₦)"><input name="custom_basis" defaultValue={l?.custom_basis_kobo != null ? koboToDecimalString(l.custom_basis_kobo) : ''} className="input" /></Field>
      <Field label="Custom basis note"><input name="custom_basis_note" defaultValue={l?.custom_basis_note ?? ''} className="input" /></Field>
      <Field label="Agreement reference" className="sm:col-span-2"><input name="agreement_reference" defaultValue={l?.agreement_reference ?? ''} placeholder="Signed agreement / letter reference" className="input" /></Field>
      <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="disclose_to_client" defaultChecked={l?.disclose_to_client} /> Disclose this line on client statements</label>
    </div>
  );
}

export async function FinanceTab({ appId, app, fin }: { appId: string; companyId: string; app: Row; fin: Row }) {
  const s = (await getSession())!;
  const supabase = await createClient();
  const [{ data: lines }, { data: templates }, { data: shares }, { data: engagements }] = await Promise.all([
    supabase.from('v_allocations').select('*').eq('application_id', appId).neq('status', 'cancelled').order('sort'),
    supabase.from('allocation_templates').select('id, name, is_default').order('name'),
    supabase.from('v_facilitator_statement').select('*').eq('application_id', appId),
    supabase.from('v_engagement_statement').select('*').eq('application_id', appId),
  ]);
  const facilitators = await facilitatorOptions();
  const canManage = s.can('manage_allocations');
  const canOverride = canManage && s.can('approve');
  const total = (lines ?? []).reduce((a, l) => a + l.effective_kobo, 0);
  const pools = (lines ?? []).filter((l) => ['external_facilitator', 'internal_facilitator'].includes(l.category));

  return (
    <div className="space-y-4">
      <Card title="Calculation engine" actions={canManage && (
        <div className="flex flex-wrap gap-2">
          <Modal trigger="Apply template" triggerClassName="btn-outline btn-sm" title="Apply allocation template">
            <ActionForm action={applyTemplate} className="space-y-3" confirm="Replace all proposed (unauthorised) lines with the template?">
              <input type="hidden" name="application_id" value={appId} />
              <select name="template_id" className="input">{templates?.map((t) => <option key={t.id} value={t.id}>{t.name}{t.is_default ? ' (default)' : ''}</option>)}</select>
              <Alert tone="warning">Templates are proposals. Confirm every line against the company’s signed agreement and lawful authorisation before authorising.</Alert>
              <SubmitButton>Apply</SubmitButton>
            </ActionForm>
          </Modal>
          <Modal trigger="Add allocation line" triggerClassName="btn-primary btn-sm" title="Add allocation line" wide>
            <ActionForm action={addAllocation} className="space-y-3">
              <input type="hidden" name="application_id" value={appId} />
              <Field label="Category"><select name="category" className="input">{Object.entries(ALLOCATION_CATEGORIES).filter(([k]) => k !== 'internal_facilitator' || s.can('view_confidential_finance')).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <LineFields />
              <SubmitButton>Add line</SubmitButton>
            </ActionForm>
          </Modal>
        </div>)}>
        <DL cols={4} items={[
          ['Fund base (received, else approved)', <Money key="a" kobo={fin.fund_base_kobo} />], ['Total allocated', <Money key="b" kobo={fin.total_allocated_kobo} />],
          ['Unallocated', <Money key="c" kobo={fin.unallocated_kobo} />], ['Total paid against allocations', <Money key="d" kobo={fin.total_paid_kobo} />],
        ]} />
        {fin.unallocated_kobo > 0 && fin.received_kobo > 0 && <div className="mt-3"><Alert tone="warning">Unallocated funds are held as a liability and are never treated as profit until authorised.</Alert></div>}
        {fin.unallocated_kobo < 0 && <div className="mt-3"><Alert tone="danger">Allocations exceed available funds.</Alert></div>}
        {app.received_kobo === 0 && <p className="mt-3 text-xs text-slate-500">Lines on the “Actual amount received” basis stay at ₦0.00 until a refund receipt is posted in Bank &amp; Cashbook.</p>}
      </Card>

      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-navy-600">
        <table className="table">
          <thead><tr><th>Allocation</th><th>Calculation</th><th>Basis</th><th className="num">Basis amount</th><th className="num">Calculated</th><th className="num">Override</th><th className="num">Effective</th><th className="num">Paid</th><th className="num">Outstanding</th><th>Status</th><th /></tr></thead>
          <tbody>
            {lines?.map((l) => (
              <tr key={l.id}>
                <td><div className="font-medium">{l.label}</div><div className="text-xs text-slate-500">{label(ALLOCATION_CATEGORIES, l.category)}</div>
                  {l.is_confidential && <Badge tone="purple">confidential</Badge>} {l.disclose_to_client && <Badge tone="green">disclosed</Badge>}
                  {l.requires_lawful_basis && <Badge tone={l.lawful_basis_verified ? 'green' : 'red'}>{l.lawful_basis_verified ? 'lawful basis verified' : 'lawful basis required'}</Badge>}</td>
                <td className="whitespace-nowrap">{l.method === 'percentage' ? `${Number(l.percentage)}%` : 'Fixed'}</td>
                <td className="text-xs">{label(ALLOCATION_BASES, l.basis)}{l.basis === 'custom' && <div className="text-slate-500">{l.custom_basis_note}</div>}</td>
                <td className="num">{l.basis_kobo === null ? '—' : <Money kobo={l.basis_kobo} />}</td>
                <td className="num"><Money kobo={l.computed_kobo} /></td>
                <td className="num">{l.override_kobo !== null ? <span title={l.override_reason}><Money kobo={l.override_kobo} /><div className="max-w-[12rem] truncate text-xs text-amber-600">{l.override_reason}</div></span> : '—'}</td>
                <td className="num font-semibold"><Money kobo={l.effective_kobo} /></td>
                <td className="num"><Money kobo={l.paid_kobo} /></td>
                <td className="num"><Money kobo={l.outstanding_kobo} /></td>
                <td><Badge status={l.status} /></td>
                <td className="whitespace-nowrap">{canManage && (
                  <div className="flex flex-wrap gap-1">
                    <Modal trigger="Edit" triggerClassName="btn-outline btn-sm" title={`Edit: ${l.label}`} wide>
                      <ActionForm action={updateAllocation} className="space-y-3">
                        <input type="hidden" name="id" value={l.id} /><input type="hidden" name="application_id" value={appId} />
                        <LineFields l={l} />
                        {l.requires_lawful_basis && (
                          <fieldset className="grid gap-3 rounded-lg border border-amber-300 p-3 sm:grid-cols-2">
                            <legend className="px-1 text-xs font-semibold text-amber-700">Lawful basis (required before authorisation)</legend>
                            <Field label="Legal basis / statutory reference" className="sm:col-span-2"><input name="lawful_basis_note" defaultValue={l.lawful_basis_note ?? ''} className="input" /></Field>
                            <Field label="Official invoice / assessment ref."><input name="official_invoice_ref" defaultValue={l.official_invoice_ref ?? ''} className="input" /></Field>
                            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="lawful_basis_verified" defaultChecked={l.lawful_basis_verified} /> Verified against official documents</label>
                          </fieldset>)}
                        <Field label="Reason for change" required><input name="reason" required minLength={3} className="input" /></Field>
                        <SubmitButton>Save &amp; recalculate</SubmitButton>
                      </ActionForm>
                    </Modal>
                    {canOverride && (
                      <Modal trigger="Override" triggerClassName="btn-outline btn-sm" title={`Override amount: ${l.label}`}>
                        <ActionForm action={overrideAllocation} className="space-y-3">
                          <input type="hidden" name="id" value={l.id} /><input type="hidden" name="application_id" value={appId} />
                          <p className="text-sm">Calculated amount: <Money kobo={l.computed_kobo} /></p>
                          <Field label="Authorised amount (₦)" required><input name="override_amount" required className="input" defaultValue={l.override_kobo != null ? koboToDecimalString(l.override_kobo) : ''} /></Field>
                          <Field label="Mandatory reason" required><textarea name="reason" required minLength={5} rows={2} className="input" /></Field>
                          <Field label="Supporting document" required hint="Stored in 14. Agreements and Contracts"><input type="file" name="document" className="input" /></Field>
                          <div className="flex gap-2"><SubmitButton>Apply override</SubmitButton>
                            {l.override_kobo !== null && <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="clear" /> Remove override instead</label>}</div>
                        </ActionForm>
                      </Modal>)}
                    {l.status === 'proposed' && <ActionButton action={setAllocationStatus} fields={{ id: l.id, application_id: appId, status: 'authorised' }} confirm={`Authorise ${l.label}?`} className="btn-success btn-sm">Authorise</ActionButton>}
                    <ActionButton action={setAllocationStatus} fields={{ id: l.id, application_id: appId, status: 'cancelled' }} reasonPrompt="Reason for cancelling this line:" className="btn-ghost btn-sm">Cancel</ActionButton>
                  </div>)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="font-semibold"><td className="px-3 py-2" colSpan={6}>Total</td><td className="num px-3 py-2"><Money kobo={total} /></td><td className="num px-3 py-2"><Money kobo={fin.total_paid_kobo} /></td><td className="num px-3 py-2"><Money kobo={fin.outstanding_kobo} /></td><td colSpan={2} /></tr></tfoot>
        </table>
      </div>

      {pools.map((pool) => {
        const ps = (shares ?? []).filter((x) => x.allocation_id === pool.id);
        const remaining = pool.effective_kobo - pool.distributed_kobo;
        return (
          <Card key={pool.id} title={`Facilitator pool · ${pool.label}`} actions={canManage && ps.length > 0 && <ActionButton action={distributeEqually} fields={{ allocation_id: pool.id, application_id: appId }} confirm="Split the pool equally among these facilitators?">Split equally</ActionButton>}>
            <DL cols={3} items={[['Approved pool', <Money key="p" kobo={pool.effective_kobo} />], ['Total distributed', <Money key="d" kobo={pool.distributed_kobo} />],
              ['Remaining balance', <Money key="r" kobo={remaining} className={remaining < 0 ? 'text-danger' : remaining === 0 ? 'text-emerald' : ''} />]]} />
            <table className="table mt-3"><thead><tr><th>Facilitator</th><th>Method</th><th className="num">Share</th><th className="num">Earned</th><th className="num">Paid</th><th className="num">Outstanding</th><th /></tr></thead>
              <tbody>{ps.map((x) => (
                <tr key={x.assignment_id}><td>{x.full_name}</td><td>{x.distribution_method}</td><td className="num">{x.share_percentage ? `${Number(x.share_percentage)}%` : '—'}</td>
                  <td className="num"><Money kobo={x.earned_kobo} /></td><td className="num"><Money kobo={x.paid_kobo} /></td><td className="num"><Money kobo={x.outstanding_kobo} /></td>
                  <td>{canManage && <Modal trigger="Edit" triggerClassName="btn-outline btn-sm" title={`Edit share: ${x.full_name}`}>
                    <ActionForm action={updateFacilitatorShare} className="space-y-3">
                      <input type="hidden" name="id" value={x.assignment_id} /><input type="hidden" name="application_id" value={appId} />
                      <Field label="Method"><select name="distribution_method" defaultValue={x.distribution_method} className="input"><option value="fixed">Fixed amount</option><option value="percentage">Percentage of pool</option><option value="custom">Custom</option></select></Field>
                      <Field label="Amount (₦)"><input name="amount" defaultValue={koboToDecimalString(x.earned_kobo)} className="input" /></Field>
                      <Field label="Share of pool (%)"><input name="share_percentage" defaultValue={x.share_percentage ?? ''} className="input" /></Field>
                      <Field label="Reason"><input name="reason" required className="input" /></Field>
                      <SubmitButton>Save</SubmitButton>
                    </ActionForm></Modal>}</td></tr>))}
                {!ps.length && <tr><td colSpan={7} className="text-slate-500">No facilitators assigned to this pool.</td></tr>}
              </tbody></table>
            {canManage && (
              <ActionForm action={addFacilitatorShare} resetOnSuccess className="mt-3 grid items-end gap-2 sm:grid-cols-5">
                <input type="hidden" name="allocation_id" value={pool.id} /><input type="hidden" name="application_id" value={appId} />
                <Field label="Facilitator" className="sm:col-span-2"><select name="facilitator_id" required className="input"><option value="">Select…</option>{facilitators.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></Field>
                <Field label="Method"><select name="distribution_method" className="input"><option value="fixed">Fixed amount</option><option value="percentage">Percentage</option><option value="equal">Equal sharing</option><option value="custom">Custom</option></select></Field>
                <Field label="Amount (₦) or %"><input name="amount" className="input" placeholder="4,000,000.00" /><input name="share_percentage" type="hidden" /></Field>
                <SubmitButton variant="outline">Assign</SubmitButton>
              </ActionForm>)}
            <p className="mt-2 text-xs text-slate-500">The database refuses any distribution that exceeds the approved pool. For percentage shares, enter the percentage in the amount field and choose “Percentage”.</p>
          </Card>
        );
      })}

      {!!engagements?.length && (
        <Card title="Auditors & professional engagements">
          <table className="table"><thead><tr><th>Provider</th><th>Service</th><th className="num">Agreed fee</th><th className="num">Paid</th><th>Approval</th><th>Compliance</th></tr></thead>
            <tbody>{engagements.map((e) => <tr key={e.id}><td>{e.provider_name}</td><td>{e.service_description}</td><td className="num"><Money kobo={e.agreed_fee_kobo} /></td><td className="num"><Money kobo={e.paid_kobo} /></td>
              <td><Badge status={e.approval_status} /></td><td><Badge status={e.compliance_status} /></td></tr>)}</tbody></table>
        </Card>)}
    </div>
  );
}
