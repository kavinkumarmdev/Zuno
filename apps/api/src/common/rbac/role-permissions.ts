// ==============================================================================
// ZUNO ERP — CENTRALIZED ROLE-BASED ACCESS CONTROL (RBAC) MATRIX
// Enforced strictly on REST APIs AND inside AI Copilot Tool Dispatching
// ==============================================================================

export enum ErpRole {
  OWNER = 'OWNER',
  ADMIN = 'ADMIN',
  MANAGER = 'MANAGER',
  HR_MANAGER = 'HR_MANAGER',
  INVENTORY_MANAGER = 'INVENTORY_MANAGER',
  FINANCE_MANAGER = 'FINANCE_MANAGER',
  EMPLOYEE = 'EMPLOYEE',
}

export const ROLE_PERMISSIONS: Record<string, string[]> = {
  OWNER: ['*'],
  ADMIN: ['*'],
  MANAGER: [
    'hr:read',
    'hr:write',
    'payroll:read',
    'payroll:write',
    'inventory:read',
    'inventory:write',
    'finance:read',
    'finance:write',
    'attendance:read',
    'attendance:write',
    'imports:execute',
    'ai:use',
  ],
  HR_MANAGER: [
    'hr:read',
    'hr:write',
    'payroll:read',
    'payroll:write',
    'attendance:read',
    'attendance:write',
    'biometrics:manage',
    'imports:hr',
    'ai:use',
  ],
  INVENTORY_MANAGER: [
    'inventory:read',
    'inventory:write',
    'imports:inventory',
    'ai:use',
  ],
  FINANCE_MANAGER: [
    'finance:read',
    'finance:write',
    'payroll:read',
    'payroll:write',
    'ai:use',
  ],
  EMPLOYEE: [
    'attendance:self',
    'payroll:self',
    'biometrics:self',
    'ai:self',
  ],
};

// Map each AI Tool name to the required permission(s)
export const AI_TOOL_PERMISSIONS: Record<string, string[]> = {
  create_employee: ['hr:write'],
  update_employee: ['hr:write'],
  delete_employee: ['hr:write'],
  list_employees: ['hr:read'],
  list_departments: ['hr:read'],
  parse_resume_employee: ['hr:write'],
  calculate_payroll: ['payroll:write'],
  award_bonus: ['payroll:write'],
  list_payroll: ['payroll:read'],
  get_my_payslip: ['payroll:self', 'payroll:read'],
  get_my_attendance: ['attendance:self', 'attendance:read'],
  mark_my_attendance: ['attendance:self', 'attendance:write'],
  get_attendance_summary: ['attendance:read'],
  create_product: ['inventory:write'],
  update_stock: ['inventory:write'],
  list_inventory: ['inventory:read'],
  create_invoice: ['finance:write'],
  mark_invoice_paid: ['finance:write'],
  record_transaction: ['finance:write'],
  list_invoices: ['finance:read'],
  get_erp_metrics: ['hr:read', 'inventory:read', 'finance:read'],
};

export function getPermissionsForRole(role?: string): string[] {
  const key = (role || 'EMPLOYEE').toUpperCase();
  return ROLE_PERMISSIONS[key] || ROLE_PERMISSIONS.EMPLOYEE;
}

export function hasRolePermission(userRole: string | undefined, userPermissions: string[] | undefined, requiredAny: string[]): boolean {
  const roleUpper = (userRole || 'EMPLOYEE').toUpperCase();
  if (roleUpper === 'OWNER' || roleUpper === 'ADMIN') return true;
  const effectivePerms = new Set(
    userPermissions && userPermissions.length > 0 ? userPermissions : getPermissionsForRole(roleUpper),
  );
  if (effectivePerms.has('*')) return true;
  return requiredAny.some((perm) => effectivePerms.has(perm));
}
