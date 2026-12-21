/** Which inputs each report template takes (used by the Reports Centre forms). */
export type ParamKind = 'from' | 'to' | 'date' | 'month' | 'year' | 'company_id' | 'application_id' | 'facilitator_id' | 'provider_id'
  | 'bank_account_id' | 'beneficiary_id' | 'payment_request_id' | 'transaction_id' | 'category' | 'status' | 'view' | 'table' | 'actor_id';

export const TEMPLATE_PARAMS: Record<string, { params: ParamKind[]; required?: ParamKind[] }> = {
  executive_summary: { params: ['from', 'to', 'company_id'] },
  internal_financial: { params: ['company_id', 'year'] },
  client_statement: { params: ['application_id'], required: ['application_id'] },
  third_party_progress: { params: ['application_id'], required: ['application_id'] },
  company_breakdown: { params: ['application_id'], required: ['application_id'] },
  facilitator_statement: { params: ['facilitator_id'], required: ['facilitator_id'] },
  auditor_statement: { params: ['provider_id'], required: ['provider_id'] },
  bank_transactions: { params: ['bank_account_id', 'from', 'to', 'category', 'company_id'] },
  daily_cashbook: { params: ['date', 'bank_account_id'] },
  monthly_financial: { params: ['month'] },
  outstanding_payments: { params: ['company_id'] },
  application_status: { params: ['status', 'company_id', 'year'] },
  payment_voucher: { params: ['payment_request_id'], required: ['payment_request_id'] },
  payment_receipt: { params: ['transaction_id'], required: ['transaction_id'] },
  audit_trail: { params: ['from', 'to', 'table', 'actor_id'] },
  bank_reconciliation: { params: ['bank_account_id'], required: ['bank_account_id'] },
  beneficiary_statement: { params: ['beneficiary_id'], required: ['beneficiary_id'] },
  profit_and_loss: { params: ['from', 'to', 'company_id'] },
  process_timeline: { params: ['application_id'], required: ['application_id'] },
  consolidated_schedule: { params: ['view', 'year', 'company_id', 'status'] },
};
