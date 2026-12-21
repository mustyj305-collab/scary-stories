export const PERMISSIONS = [
  'view', 'create', 'edit', 'approve', 'archive', 'download', 'export', 'manage_users',
  'view_confidential_finance', 'manage_allocations', 'view_bank_transactions', 'manage_bank_transactions',
  'manage_documents', 'manage_workflow', 'view_audit_logs', 'manage_settings',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_LABELS: Record<Permission, string> = {
  view: 'View', create: 'Create', edit: 'Edit', approve: 'Approve', archive: 'Archive', download: 'Download',
  export: 'Export', manage_users: 'Manage Users', view_confidential_finance: 'View Confidential Finance',
  manage_allocations: 'Manage Financial Allocations', view_bank_transactions: 'View Bank Transactions',
  manage_bank_transactions: 'Post Bank Transactions', manage_documents: 'Manage Documents',
  manage_workflow: 'Manage Workflow', view_audit_logs: 'View Audit Logs', manage_settings: 'Manage Settings',
};

export const ALLOCATION_CATEGORIES = {
  client: 'Client entitlement',
  rard: 'RARD allocation',
  auditor: 'Auditor fees',
  external_facilitator: 'External facilitator fees',
  internal_facilitator: 'Internal facilitator fees (confidential)',
  operational: 'Operational expenses',
  other_deduction: 'Other authorised deductions',
  company_retained: 'Company revenue retained',
} as const;
export type AllocationCategory = keyof typeof ALLOCATION_CATEGORIES;

export const ALLOCATION_BASES = {
  available_credit: 'Available tax credit',
  applied_amount: 'Amount applied for',
  approved_amount: 'Approved refund',
  received_amount: 'Actual amount received',
  service_fee: 'Agreed service fee',
  fixed: 'Fixed amount',
  custom: 'Custom approved basis',
} as const;
export type AllocationBasis = keyof typeof ALLOCATION_BASES;

export const TXN_CATEGORIES = {
  refund_received: 'Refund received',
  client_payment: 'Client payment',
  facilitator_payment: 'Facilitator payment',
  auditor_payment: 'Auditor payment',
  statutory_payment: 'Authorised statutory payment',
  professional_fees: 'Professional fees',
  operational_expenses: 'Operational expenses',
  transportation: 'Transportation',
  documentation: 'Documentation',
  bank_charges: 'Bank charges',
  internal_transfer: 'Internal account transfer',
  reimbursement: 'Reimbursement',
  other_income: 'Other income',
  other_expenses: 'Other expenses',
  reversal: 'Reversal',
} as const;
export type TxnCategory = keyof typeof TXN_CATEGORIES;

export const PAYMENT_REQUEST_CATEGORIES = [
  'client_payment', 'facilitator_payment', 'auditor_payment', 'statutory_payment', 'professional_fees',
  'operational_expenses', 'transportation', 'documentation', 'reimbursement', 'other_expenses',
] as const;

export const PAYMENT_STATUSES = ['draft', 'submitted', 'awaiting_approval', 'approved', 'rejected', 'processing', 'paid', 'reconciled', 'reversed'] as const;

export const STAGE_STATUSES = {
  not_started: 'Not Started', in_progress: 'In Progress', awaiting_documents: 'Awaiting Documents',
  awaiting_response: 'Awaiting Response', under_review: 'Under Review', on_hold: 'On Hold', delayed: 'Delayed',
  completed: 'Completed', rejected: 'Rejected', returned_for_correction: 'Returned for Correction', skipped: 'Skipped',
} as const;
export type StageStatus = keyof typeof STAGE_STATUSES;

export const FACILITATOR_CATEGORIES = {
  external: 'External Facilitator', internal: 'Internal Facilitator (confidential)', introducing_agent: 'Introducing Agent',
  consultant: 'Consultant', other_provider: 'Other Authorised Service Provider',
} as const;

export const PROVIDER_TYPES = {
  auditor: 'Auditor', professional: 'Professional firm', government: 'Government department / public body',
  statutory: 'Statutory / regulatory body', other: 'Other',
} as const;

export const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export const TASK_STATUSES = { todo: 'To do', in_progress: 'In progress', blocked: 'Blocked', done: 'Done', cancelled: 'Cancelled' } as const;

export const ALLOWED_UPLOAD_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
  webm: 'audio/webm', ogg: 'audio/ogg', m4a: 'audio/mp4', mp3: 'audio/mpeg',
};
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export function label(map: Record<string, string>, key: string | null | undefined): string {
  if (!key) return '—';
  return map[key] ?? key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
