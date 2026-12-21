import type { Permission } from './constants';

export interface NavItem { href: string; label: string; icon: string; perm?: Permission[]; section: string }

export const NAV: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', icon: 'LayoutDashboard', perm: ['view'], section: 'Overview' },
  { href: '/companies', label: 'Companies', icon: 'Building2', perm: ['view'], section: 'Cases' },
  { href: '/applications', label: 'Refund Applications', icon: 'FileStack', perm: ['view'], section: 'Cases' },
  { href: '/process-tracker', label: 'Process Tracker', icon: 'KanbanSquare', perm: ['view'], section: 'Cases' },
  { href: '/financial-overview', label: 'Financial Overview', icon: 'Sheet', perm: ['view'], section: 'Finance' },
  { href: '/internal-finance', label: 'Internal Finance', icon: 'ShieldCheck', perm: ['view_confidential_finance'], section: 'Finance' },
  { href: '/calculator', label: 'Allocation Calculator', icon: 'Calculator', perm: ['manage_allocations'], section: 'Finance' },
  { href: '/facilitators', label: 'Facilitators', icon: 'Users', perm: ['view'], section: 'Finance' },
  { href: '/auditors', label: 'Auditors', icon: 'BadgeCheck', perm: ['view'], section: 'Finance' },
  { href: '/bank', label: 'Bank & Cashbook', icon: 'Landmark', perm: ['view_bank_transactions'], section: 'Finance' },
  { href: '/payments', label: 'Payment Requests', icon: 'Banknote', perm: ['view'], section: 'Finance' },
  { href: '/beneficiaries', label: 'Beneficiaries', icon: 'Contact', perm: ['view'], section: 'Finance' },
  { href: '/documents', label: 'Documents', icon: 'FolderOpen', perm: ['view'], section: 'Work' },
  { href: '/chat', label: 'Team Chat', icon: 'MessagesSquare', section: 'Work' },
  { href: '/house-updates', label: 'House Updates', icon: 'Megaphone', section: 'Work' },
  { href: '/tasks', label: 'Tasks & Reminders', icon: 'ListChecks', section: 'Work' },
  { href: '/calendar', label: 'Calendar', icon: 'CalendarDays', section: 'Work' },
  { href: '/reports', label: 'Reports', icon: 'FileBarChart', perm: ['export'], section: 'Admin' },
  { href: '/audit-logs', label: 'Audit Logs', icon: 'ScrollText', perm: ['view_audit_logs'], section: 'Admin' },
  { href: '/users', label: 'User Management', icon: 'UserCog', perm: ['manage_users'], section: 'Admin' },
  { href: '/settings', label: 'Settings', icon: 'Settings', perm: ['manage_settings'], section: 'Admin' },
];
