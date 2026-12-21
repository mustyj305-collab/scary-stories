/** Stage-specific detail fields captured in application_stages.details */
export interface StageField { key: string; label: string; type: 'text' | 'date' | 'money' | 'textarea' }

export const STAGE_FIELDS: Record<number, StageField[]> = {
  1: [{ key: 'documents_collected', label: 'Initial documents collected', type: 'textarea' }],
  2: [{ key: 'platform', label: 'Platform checked (TaxProMax / REV360)', type: 'text' }, { key: 'verified_amount', label: 'Verified tax credit (₦)', type: 'money' },
      { key: 'verification_date', label: 'Verification date', type: 'date' }, { key: 'evidence_note', label: 'Evidence / screenshot reference', type: 'text' }],
  3: [{ key: 'letter_reference', label: 'Letter reference', type: 'text' }, { key: 'letter_date', label: 'Letter date', type: 'date' }],
  4: [{ key: 'submission_date', label: 'Submission date', type: 'date' }, { key: 'acknowledgement', label: 'Acknowledgement', type: 'text' }, { key: 'submission_reference', label: 'EC reference number', type: 'text' }],
  5: [{ key: 'referral_date', label: 'Referral date', type: 'date' }, { key: 'receiving_office', label: 'Receiving office', type: 'text' }],
  6: [{ key: 'referral_date', label: 'Referral date', type: 'date' }, { key: 'current_status', label: 'Current status', type: 'text' }],
  7: [{ key: 'audit_office', label: 'Audit office / team assigned', type: 'text' }, { key: 'assignment_date', label: 'Assignment date', type: 'date' }],
  8: [{ key: 'queries', label: 'Queries raised', type: 'textarea' }, { key: 'documents_requested', label: 'Documents requested', type: 'textarea' }, { key: 'responses', label: 'Responses provided', type: 'textarea' }],
  9: [{ key: 'external_auditor', label: 'External auditor engaged', type: 'text' }, { key: 'scope', label: 'Scope of engagement', type: 'textarea' }],
  10: [{ key: 'findings', label: 'Audit findings', type: 'textarea' }, { key: 'accepted_amount', label: 'Accepted amount (₦)', type: 'money' },
       { key: 'adjustments', label: 'Adjustments', type: 'textarea' }, { key: 'outstanding_issues', label: 'Outstanding issues', type: 'textarea' }],
  11: [{ key: 'report_submitted_on', label: 'Report submitted on', type: 'date' }, { key: 'submission_details', label: 'Submission details', type: 'text' }],
  12: [{ key: 'referral_date', label: 'Referral date', type: 'date' }],
  13: [{ key: 'approved_amount', label: 'Approved refund amount (₦)', type: 'money' }, { key: 'approval_date', label: 'Approval date', type: 'date' }, { key: 'approval_reference', label: 'Approval reference', type: 'text' }],
  14: [{ key: 'expected_payment_date', label: 'Expected payment date', type: 'date' }, { key: 'follow_up', label: 'Follow-up activities', type: 'textarea' }],
  15: [],
  16: [{ key: 'distribution_notes', label: 'Distribution notes', type: 'textarea' }],
  17: [{ key: 'closure_notes', label: 'Closure notes', type: 'textarea' }],
};
