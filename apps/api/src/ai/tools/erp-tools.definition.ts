// ==============================================================================
// ZUNO ERP — ROLE-AWARE AI COPILOT TOOL DEFINITIONS
// Filtered dynamically per caller's RBAC Role & Permissions
// ==============================================================================

export const ERP_TOOL_DECLARATIONS = [
  {
    name: 'create_employee',
    description: 'Create a new employee in the HR database for the current organization.',
    parameters: {
      type: 'OBJECT',
      properties: {
        firstName: { type: 'STRING', description: 'First name of the employee' },
        lastName: { type: 'STRING', description: 'Last name of the employee' },
        email: { type: 'STRING', description: 'Employee email address' },
        phone: { type: 'STRING', description: 'Phone number' },
        designation: { type: 'STRING', description: 'Job title or role' },
        departmentName: { type: 'STRING', description: 'Department name' },
        salary: { type: 'NUMBER', description: 'Monthly base salary amount' },
      },
      required: ['firstName', 'designation'],
    },
  },
  {
    name: 'update_employee',
    description: 'Update an existing employee salary, designation, department, phone, or status.',
    parameters: {
      type: 'OBJECT',
      properties: {
        employeeIdentifier: { type: 'STRING', description: 'Employee name, email, or employee code' },
        salary: { type: 'NUMBER', description: 'Updated monthly salary' },
        designation: { type: 'STRING', description: 'Updated role or designation' },
        departmentName: { type: 'STRING', description: 'Updated department name' },
        status: { type: 'STRING', description: 'ACTIVE, ON_LEAVE, or TERMINATED' },
      },
      required: ['employeeIdentifier'],
    },
  },
  {
    name: 'delete_employee',
    description: 'Remove or delete an employee record from the HR directory.',
    parameters: {
      type: 'OBJECT',
      properties: {
        employeeIdentifier: { type: 'STRING', description: 'Employee name, email, or employee code' },
      },
      required: ['employeeIdentifier'],
    },
  },
  {
    name: 'list_employees',
    description: 'Retrieve employee directory and salaries for the current organization.',
    parameters: {
      type: 'OBJECT',
      properties: {
        departmentName: { type: 'STRING', description: 'Optional department filter' },
        search: { type: 'STRING', description: 'Optional search string' },
      },
    },
  },
  {
    name: 'list_departments',
    description: 'List all departments and employee counts for the current organization.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'calculate_payroll',
    description: 'Calculate monthly salaries, attendance pro-rata, PF, tax deductions, and bonuses for employees.',
    parameters: {
      type: 'OBJECT',
      properties: {
        month: { type: 'INTEGER', description: 'Month number 1-12 (defaults to current month)' },
        year: { type: 'INTEGER', description: 'Year e.g. 2026 (defaults to current year)' },
        workingDays: { type: 'INTEGER', description: 'Standard working days in month (defaults to 22)' },
        taxPercent: { type: 'NUMBER', description: 'Tax deduction percentage (default 5)' },
        pfPercent: { type: 'NUMBER', description: 'Provident fund deduction percentage (default 6)' },
      },
    },
  },
  {
    name: 'award_bonus',
    description: 'Award a bonus (fixed amount or percentage of salary) to an employee for a given month.',
    parameters: {
      type: 'OBJECT',
      properties: {
        employeeIdentifier: { type: 'STRING', description: 'Employee name, email, or employee code' },
        amount: { type: 'NUMBER', description: 'Fixed bonus amount' },
        percentage: { type: 'NUMBER', description: 'Percentage of base salary (used if amount not specified)' },
        type: { type: 'STRING', description: 'PERFORMANCE, FESTIVAL, RETENTION, REFERRAL, or OTHER' },
        title: { type: 'STRING', description: 'Bonus title' },
        reason: { type: 'STRING', description: 'Reason or remarks' },
      },
      required: ['employeeIdentifier'],
    },
  },
  {
    name: 'list_payroll',
    description: 'View calculated payroll records and net salaries for the organization.',
    parameters: {
      type: 'OBJECT',
      properties: {
        month: { type: 'INTEGER', description: 'Filter by month 1-12' },
        year: { type: 'INTEGER', description: 'Filter by year' },
      },
    },
  },
  {
    name: 'get_my_payslip',
    description: 'Retrieve the logged-in employee own salary, bonuses, and monthly payslips.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'get_my_attendance',
    description: 'Retrieve the logged-in employee own attendance status and recent check-in/out history.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'get_attendance_summary',
    description: 'Retrieve daily team attendance records across the organization (HR/Admin/Manager only).',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'create_product',
    description: 'Add a new product or inventory item to the inventory catalog.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'Product or item name' },
        sku: { type: 'STRING', description: 'Unique SKU code' },
        unitPrice: { type: 'NUMBER', description: 'Selling price per unit' },
        quantity: { type: 'INTEGER', description: 'Initial stock quantity' },
        categoryName: { type: 'STRING', description: 'Category name' },
        minStockAlert: { type: 'INTEGER', description: 'Low-stock warning threshold' },
        unit: { type: 'STRING', description: 'Unit: PCS, KG, BOX, SET, LTR' },
      },
      required: ['name', 'unitPrice'],
    },
  },
  {
    name: 'update_stock',
    description: 'Adjust stock quantity for an inventory product (IN, OUT, ADJUSTMENT, RETURN).',
    parameters: {
      type: 'OBJECT',
      properties: {
        productIdentifier: { type: 'STRING', description: 'Product name or SKU' },
        quantityChange: { type: 'INTEGER', description: 'Positive integer units to add or remove' },
        type: { type: 'STRING', description: 'IN, OUT, ADJUSTMENT, or RETURN' },
        notes: { type: 'STRING', description: 'Notes or reason' },
      },
      required: ['productIdentifier', 'quantityChange', 'type'],
    },
  },
  {
    name: 'list_inventory',
    description: 'List inventory items, stock levels, and low-stock warnings.',
    parameters: {
      type: 'OBJECT',
      properties: {
        lowStockOnly: { type: 'BOOLEAN', description: 'Return only low-stock items if true' },
      },
    },
  },
  {
    name: 'create_invoice',
    description: 'Generate a sales invoice for a customer.',
    parameters: {
      type: 'OBJECT',
      properties: {
        customerName: { type: 'STRING', description: 'Customer or company name' },
        items: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              description: { type: 'STRING' },
              quantity: { type: 'INTEGER' },
              unitPrice: { type: 'NUMBER' },
            },
            required: ['description', 'quantity', 'unitPrice'],
          },
        },
        notes: { type: 'STRING' },
      },
      required: ['customerName'],
    },
  },
  {
    name: 'mark_invoice_paid',
    description: 'Mark an existing invoice as PAID by invoice number or customer name.',
    parameters: {
      type: 'OBJECT',
      properties: {
        invoiceIdentifier: { type: 'STRING', description: 'Invoice number (e.g. INV-12345) or customer name' },
      },
      required: ['invoiceIdentifier'],
    },
  },
  {
    name: 'record_transaction',
    description: 'Record an accounting INCOME or EXPENSE transaction.',
    parameters: {
      type: 'OBJECT',
      properties: {
        type: { type: 'STRING', description: 'INCOME or EXPENSE' },
        amount: { type: 'NUMBER', description: 'Transaction amount' },
        category: { type: 'STRING', description: 'Category e.g. Office Rent, Utilities, Sales' },
        notes: { type: 'STRING', description: 'Description or notes' },
      },
      required: ['type', 'amount'],
    },
  },
  {
    name: 'list_invoices',
    description: 'List sales invoices and revenue summary for the organization.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'get_erp_metrics',
    description: 'Get high-level company metrics (scoped to current tenant and user permissions).',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
];
