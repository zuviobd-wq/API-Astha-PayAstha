export interface PageAccessDefinition {
  id: string;
  label: string;
  route: string;
  group: 'Core' | 'Financial Operations' | 'Platform Setup' | 'Governance & Staff';
  description: string;
  permissionKeys: string[];
}

export const PAGE_ACCESS_DEFINITIONS: PageAccessDefinition[] = [
  {
    id: 'admin_dashboard',
    label: 'Admin Dashboard & Website CMS',
    route: '/dashboard/admin',
    group: 'Core',
    description:
      'Access the main Admin Overview dashboard and manage public website pages (About CMS).',
    permissionKeys: ['dashboard.view'],
  },
  {
    id: 'agent_management',
    label: 'Agent Management & Security Deposits',
    route: '/dashboard/admin/agents',
    group: 'Core',
    description:
      'View agent profiles, update agent status/rates, verify security deposits, and review deposit returns.',
    permissionKeys: ['users.view', 'users.update'],
  },
  {
    id: 'cash_operations',
    label: 'Agent Cash-in / Cash-out & MFS',
    route: '/dashboard/admin/cash-operations',
    group: 'Financial Operations',
    description:
      'Full access to Agent Cash-in/Cash-out, New Cash Operation, MFS Transaction Review, Channels, and Reports.',
    permissionKeys: [
      'mfs_transactions.view',
      'mfs_transactions.create',
      'mfs_transactions.cash_in.create',
      'mfs_transactions.manage',
      'mfs_transactions.verify',
    ],
  },
  {
    id: 'commissions',
    label: 'Commission Management',
    route: '/dashboard/admin/commissions',
    group: 'Financial Operations',
    description:
      'View commission ledgers, generate daily Category A commissions, and manage commission records.',
    permissionKeys: ['commissions.view', 'commissions.manage'],
  },
  {
    id: 'withdrawals',
    label: 'Commission Withdrawals',
    route: '/dashboard/admin/withdrawals',
    group: 'Financial Operations',
    description:
      'View agent withdrawal requests and approve or reject commission payouts.',
    permissionKeys: [
      'withdrawals.view',
      'withdrawals.create',
      'withdrawals.approve',
    ],
  },
  {
    id: 'transactions_ledger',
    label: 'Transaction Management',
    route: '/dashboard/admin/transactions',
    group: 'Financial Operations',
    description:
      'Inspect and manage general financial transaction ledger records.',
    permissionKeys: [
      'transactions.view',
      'transactions.create',
      'transactions.manage',
    ],
  },
  {
    id: 'investments',
    label: 'Investments',
    route: '/dashboard/admin/investments',
    group: 'Financial Operations',
    description: 'Review and approve investment entries.',
    permissionKeys: [
      'investments.view',
      'investments.create',
      'investments.approve',
    ],
  },
  {
    id: 'service_categories',
    label: 'Service Categories (Plans)',
    route: '/dashboard/admin/plans',
    group: 'Platform Setup',
    description:
      'Create, edit, publish, and delete Category A and Category B service plans and rates.',
    permissionKeys: [
      'categories.view',
      'categories.create',
      'categories.update',
      'categories.delete',
    ],
  },
  {
    id: 'payment_methods',
    label: 'Company Payment Methods',
    route: '/dashboard/admin/payment-methods',
    group: 'Platform Setup',
    description:
      'Add, update, activate, or remove company bKash, Nagad, Rocket, and Bank receiving accounts.',
    permissionKeys: [
      'payment_methods.view',
      'payment_methods.create',
      'payment_methods.update',
      'payment_methods.delete',
    ],
  },
  {
    id: 'audit_and_notifications',
    label: 'Audit Trail & Activity Notifications',
    route: '/dashboard/admin/audit-logs',
    group: 'Governance & Staff',
    description:
      'View system audit logs, IP/user-agent trails, and real-time agent activity notifications.',
    permissionKeys: ['audit_logs.view'],
  },
  {
    id: 'employee_management',
    label: 'Employee Management & Permissions',
    route: '/dashboard/users',
    group: 'Governance & Staff',
    description:
      'View staff accounts, create new employees, update employee status, and assign page permissions.',
    permissionKeys: [
      'employees.view',
      'employees.create',
      'employees.update',
      'employees.delete',
      'employees.permissions.assign',
      'permissions.view',
      'roles.manage',
    ],
  },
];
