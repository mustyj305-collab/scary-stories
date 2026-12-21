import Link from 'next/link';
import { Money, Badge, Field, Alert } from '@/components/ui';
import { ActionForm, ActionButton, Modal, SubmitButton } from '@/components/client-ui';
import type { SessionContext } from '@/lib/auth';
import { reviewCompliance, decideEngagement } from './actions';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function EngagementActions({ e, s }: { e: Row; s: SessionContext }) {
  const canApprove = s.can('approve');
  return (
    <div className="flex flex-wrap gap-1">
      {e.is_government && canApprove && (
        <Modal trigger="Compliance review" triggerClassName="btn-outline btn-sm" title={`Compliance review · ${e.reference}`} wide>
          <ActionForm action={reviewCompliance} className="space-y-3">
            <input type="hidden" name="id" value={e.id} />
            <Alert tone="warning">Payments to government departments, public officials or regulators are only permitted on a documented legal basis, against an official invoice or assessment, to a verified official beneficiary, through an official payment channel. Payments intended to influence audit findings, refund approvals or regulatory decisions must be flagged and must not be made.</Alert>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Legal payment basis" required className="sm:col-span-2"><input name="legal_basis" defaultValue={e.legal_basis ?? ''} placeholder="Statute / regulation / official directive" className="input" /></Field>
              <Field label="Official invoice / assessment reference" required><input name="official_invoice_ref" defaultValue={e.official_invoice_ref ?? ''} className="input" /></Field>
              <Field label="Official payment channel" required><input name="official_payment_channel" defaultValue={e.official_payment_channel ?? ''} placeholder="e.g. TSA / Remita RRR" className="input" /></Field>
              <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="beneficiary_verified" defaultChecked={e.beneficiary_verified} /> Beneficiary verified as the official government account</label>
              <Field label="Decision"><select name="compliance_status" defaultValue={e.compliance_status === 'not_required' ? 'pending_review' : e.compliance_status} className="input"><option value="pending_review">Pending review</option><option value="cleared">Cleared</option><option value="flagged">Flagged – do not pay</option></select></Field>
              <Field label="Reviewer notes"><input name="compliance_notes" defaultValue={e.compliance_notes ?? ''} className="input" /></Field>
            </div>
            <SubmitButton>Save review</SubmitButton>
          </ActionForm>
        </Modal>)}
      {canApprove && e.approval_status === 'pending' && <>
        <ActionButton action={decideEngagement} fields={{ id: e.id, decision: 'approved' }} confirm="Approve this engagement and fee?" className="btn-success btn-sm">Approve</ActionButton>
        <ActionButton action={decideEngagement} fields={{ id: e.id, decision: 'rejected' }} reasonPrompt="Reason for rejecting:" className="btn-ghost btn-sm">Reject</ActionButton></>}
      {e.approval_status === 'approved' && e.outstanding_kobo > 0 && s.can('create') && <Link className="btn-outline btn-sm" href={`/payments/new?category=${e.is_government ? 'statutory_payment' : e.provider_type === 'auditor' ? 'auditor_payment' : 'professional_fees'}&engagement_id=${e.id}&application_id=${e.application_id ?? ''}&company_id=${e.company_id}`}>Request payment</Link>}
    </div>
  );
}

export function EngagementCells({ e }: { e: Row }) {
  return <>
    <td className="num"><Money kobo={e.agreed_fee_kobo} /></td><td className="num"><Money kobo={e.paid_kobo} /></td><td className="num font-medium"><Money kobo={e.outstanding_kobo} /></td>
    <td><Badge status={e.approval_status} />{e.approved_at && <div className="text-xs text-slate-500">{new Date(e.approved_at).toLocaleDateString('en-GB')}</div>}</td>
    <td><Badge status={e.compliance_status} tone={e.compliance_status === 'flagged' ? 'red' : undefined} />{e.is_government && <div className="text-xs text-amber-700">government</div>}</td>
  </>;
}
