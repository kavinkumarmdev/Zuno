-- ==============================================================================
-- ZUNO AI-DRIVEN ERP & HR & INVENTORY SAAS — CLEAN INITIAL MIGRATION (V2)
-- Includes: Multi-Tenant Isolation, Payroll/Bonus, Mobile Biometrics, Resumes
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Tenants & Users
CREATE TABLE IF NOT EXISTS tb_tenant (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  code VARCHAR(50) UNIQUE NOT NULL,
  name VARCHAR(200) NOT NULL,
  plan VARCHAR(50) DEFAULT 'PRO_SAAS',
  status VARCHAR(30) DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ(6) DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tb_user (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  username VARCHAR(100),
  email VARCHAR(150) UNIQUE NOT NULL,
  mobile VARCHAR(30),
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  role VARCHAR(50) DEFAULT 'OWNER',
  avatar_url TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ(6) DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_tenant ON tb_user(tenant_id);

-- 2. HR Management, Resumes, Biometrics, Attendance, Payroll & Bonuses
CREATE TABLE IF NOT EXISTS tb_department (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  code VARCHAR(20) NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ(6) DEFAULT NOW(),
  CONSTRAINT uq_dept_tenant_code UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_dept_tenant ON tb_department(tenant_id);

CREATE TABLE IF NOT EXISTS tb_employee (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  user_id UUID UNIQUE REFERENCES tb_user(id) ON DELETE SET NULL,
  department_id UUID REFERENCES tb_department(id) ON DELETE SET NULL,
  employee_code VARCHAR(30) NOT NULL,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL,
  phone VARCHAR(30),
  designation VARCHAR(100) NOT NULL,
  employment_type VARCHAR(50) DEFAULT 'FULL_TIME',
  salary DECIMAL(12, 2) DEFAULT 0.0,
  joining_date DATE DEFAULT CURRENT_DATE,
  status VARCHAR(30) DEFAULT 'ACTIVE',
  address TEXT,
  experience_years DOUBLE PRECISION,
  skills JSONB,
  education JSONB,
  work_history JSONB,
  certifications JSONB,
  linkedin_url VARCHAR(255),
  resume_summary TEXT,
  resume_raw_text TEXT,
  created_at TIMESTAMPTZ(6) DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) DEFAULT NOW(),
  CONSTRAINT uq_emp_tenant_code UNIQUE (tenant_id, employee_code)
);
CREATE INDEX IF NOT EXISTS idx_emp_tenant ON tb_employee(tenant_id);
CREATE INDEX IF NOT EXISTS idx_emp_dept ON tb_employee(department_id);

CREATE TABLE IF NOT EXISTS tb_biometric_credential (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES tb_user(id) ON DELETE CASCADE,
  employee_id UUID REFERENCES tb_employee(id) ON DELETE SET NULL,
  type VARCHAR(40) NOT NULL,
  credential_id VARCHAR(255) UNIQUE,
  public_key TEXT,
  counter INTEGER DEFAULT 0,
  face_descriptor JSONB,
  face_snapshot TEXT,
  device_label VARCHAR(150),
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ(6) DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bio_tenant ON tb_biometric_credential(tenant_id);
CREATE INDEX IF NOT EXISTS idx_bio_user ON tb_biometric_credential(user_id);
CREATE INDEX IF NOT EXISTS idx_bio_emp ON tb_biometric_credential(employee_id);

CREATE TABLE IF NOT EXISTS tb_attendance (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES tb_employee(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  check_in_time TIMESTAMPTZ(6),
  check_out_time TIMESTAMPTZ(6),
  work_hours DECIMAL(5, 2),
  status VARCHAR(30) DEFAULT 'PRESENT',
  verification_method VARCHAR(40) DEFAULT 'MANUAL',
  device_info VARCHAR(200),
  location_lat DOUBLE PRECISION,
  location_lng DOUBLE PRECISION,
  remarks TEXT,
  created_at TIMESTAMPTZ(6) DEFAULT NOW(),
  CONSTRAINT uq_att_emp_date UNIQUE (tenant_id, employee_id, date)
);
CREATE INDEX IF NOT EXISTS idx_att_tenant ON tb_attendance(tenant_id);
CREATE INDEX IF NOT EXISTS idx_att_emp ON tb_attendance(employee_id);

CREATE TABLE IF NOT EXISTS tb_leave_request (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES tb_employee(id) ON DELETE CASCADE,
  leave_type VARCHAR(50) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason TEXT,
  status VARCHAR(30) DEFAULT 'PENDING',
  created_at TIMESTAMPTZ(6) DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_leave_tenant ON tb_leave_request(tenant_id);
CREATE INDEX IF NOT EXISTS idx_leave_emp ON tb_leave_request(employee_id);

CREATE TABLE IF NOT EXISTS tb_payroll_record (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES tb_employee(id) ON DELETE CASCADE,
  month INTEGER NOT NULL,
  year INTEGER NOT NULL,
  base_salary DECIMAL(12, 2) NOT NULL,
  working_days INTEGER DEFAULT 22,
  present_days DOUBLE PRECISION DEFAULT 22,
  leave_days DOUBLE PRECISION DEFAULT 0,
  overtime_hours DOUBLE PRECISION DEFAULT 0,
  overtime_pay DECIMAL(12, 2) DEFAULT 0.0,
  bonus_amount DECIMAL(12, 2) DEFAULT 0.0,
  deductions DECIMAL(12, 2) DEFAULT 0.0,
  tax_amount DECIMAL(12, 2) DEFAULT 0.0,
  net_salary DECIMAL(12, 2) NOT NULL,
  notes TEXT,
  status VARCHAR(30) DEFAULT 'DRAFT',
  paid_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) DEFAULT NOW(),
  CONSTRAINT uq_payroll_emp_period UNIQUE (tenant_id, employee_id, month, year)
);
CREATE INDEX IF NOT EXISTS idx_payroll_tenant ON tb_payroll_record(tenant_id);
CREATE INDEX IF NOT EXISTS idx_payroll_emp ON tb_payroll_record(employee_id);

CREATE TABLE IF NOT EXISTS tb_bonus_record (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES tb_employee(id) ON DELETE CASCADE,
  title VARCHAR(150) NOT NULL,
  type VARCHAR(40) DEFAULT 'PERFORMANCE',
  amount DECIMAL(12, 2) NOT NULL,
  percentage DOUBLE PRECISION,
  month INTEGER NOT NULL,
  year INTEGER NOT NULL,
  reason TEXT,
  status VARCHAR(30) DEFAULT 'APPROVED',
  created_at TIMESTAMPTZ(6) DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bonus_tenant ON tb_bonus_record(tenant_id);
CREATE INDEX IF NOT EXISTS idx_bonus_emp ON tb_bonus_record(employee_id);

-- 3. Inventory Management
CREATE TABLE IF NOT EXISTS tb_category (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ(6) DEFAULT NOW(),
  CONSTRAINT uq_cat_tenant_name UNIQUE (tenant_id, name)
);
CREATE INDEX IF NOT EXISTS idx_cat_tenant ON tb_category(tenant_id);

CREATE TABLE IF NOT EXISTS tb_product (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  category_id UUID REFERENCES tb_category(id) ON DELETE SET NULL,
  sku VARCHAR(50) NOT NULL,
  name VARCHAR(200) NOT NULL,
  description TEXT,
  unit_price DECIMAL(12, 2) NOT NULL,
  cost_price DECIMAL(12, 2) DEFAULT 0.0,
  quantity INTEGER DEFAULT 0,
  min_stock_alert INTEGER DEFAULT 5,
  unit VARCHAR(30) DEFAULT 'PCS',
  status VARCHAR(30) DEFAULT 'IN_STOCK',
  created_at TIMESTAMPTZ(6) DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) DEFAULT NOW(),
  CONSTRAINT uq_prod_tenant_sku UNIQUE (tenant_id, sku)
);
CREATE INDEX IF NOT EXISTS idx_prod_tenant ON tb_product(tenant_id);
CREATE INDEX IF NOT EXISTS idx_prod_cat ON tb_product(category_id);

CREATE TABLE IF NOT EXISTS tb_stock_movement (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES tb_product(id) ON DELETE CASCADE,
  type VARCHAR(30) NOT NULL,
  quantity INTEGER NOT NULL,
  reference VARCHAR(100),
  notes TEXT,
  performed_by VARCHAR(100),
  created_at TIMESTAMPTZ(6) DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sm_tenant ON tb_stock_movement(tenant_id);
CREATE INDEX IF NOT EXISTS idx_sm_prod ON tb_stock_movement(product_id);

CREATE TABLE IF NOT EXISTS tb_supplier (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  name VARCHAR(200) NOT NULL,
  contact_person VARCHAR(150),
  email VARCHAR(150),
  phone VARCHAR(30),
  address TEXT,
  tax_number VARCHAR(50),
  created_at TIMESTAMPTZ(6) DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sup_tenant ON tb_supplier(tenant_id);

-- 4. ERP & Finance
CREATE TABLE IF NOT EXISTS tb_customer (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  company VARCHAR(200),
  email VARCHAR(150),
  phone VARCHAR(30),
  address TEXT,
  tax_number VARCHAR(50),
  created_at TIMESTAMPTZ(6) DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cust_tenant ON tb_customer(tenant_id);

CREATE TABLE IF NOT EXISTS tb_invoice (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES tb_customer(id) ON DELETE SET NULL,
  invoice_number VARCHAR(50) NOT NULL,
  issue_date DATE DEFAULT CURRENT_DATE,
  due_date DATE,
  subtotal DECIMAL(12, 2) DEFAULT 0.0,
  tax_total DECIMAL(12, 2) DEFAULT 0.0,
  discount DECIMAL(12, 2) DEFAULT 0.0,
  total_amount DECIMAL(12, 2) DEFAULT 0.0,
  status VARCHAR(30) DEFAULT 'DRAFT',
  notes TEXT,
  created_at TIMESTAMPTZ(6) DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) DEFAULT NOW(),
  CONSTRAINT uq_inv_tenant_num UNIQUE (tenant_id, invoice_number)
);
CREATE INDEX IF NOT EXISTS idx_inv_tenant ON tb_invoice(tenant_id);
CREATE INDEX IF NOT EXISTS idx_inv_cust ON tb_invoice(customer_id);

CREATE TABLE IF NOT EXISTS tb_invoice_item (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  invoice_id UUID NOT NULL REFERENCES tb_invoice(id) ON DELETE CASCADE,
  product_id UUID REFERENCES tb_product(id) ON DELETE SET NULL,
  description VARCHAR(255) NOT NULL,
  quantity INTEGER DEFAULT 1,
  unit_price DECIMAL(12, 2) NOT NULL,
  amount DECIMAL(12, 2) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_item_inv ON tb_invoice_item(invoice_id);
CREATE INDEX IF NOT EXISTS idx_item_prod ON tb_invoice_item(product_id);

CREATE TABLE IF NOT EXISTS tb_transaction (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  invoice_id UUID REFERENCES tb_invoice(id) ON DELETE SET NULL,
  type VARCHAR(30) NOT NULL,
  category VARCHAR(100) DEFAULT 'GENERAL',
  amount DECIMAL(12, 2) NOT NULL,
  payment_method VARCHAR(50) DEFAULT 'BANK_TRANSFER',
  reference VARCHAR(100),
  transaction_date DATE DEFAULT CURRENT_DATE,
  notes TEXT,
  created_at TIMESTAMPTZ(6) DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tx_tenant ON tb_transaction(tenant_id);
CREATE INDEX IF NOT EXISTS idx_tx_inv ON tb_transaction(invoice_id);

-- 5. Native AI Copilot & Action Logs
CREATE TABLE IF NOT EXISTS tb_ai_conversation (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  user_id UUID REFERENCES tb_user(id) ON DELETE SET NULL,
  title VARCHAR(200) DEFAULT 'New AI Chat',
  created_at TIMESTAMPTZ(6) DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_aic_tenant ON tb_ai_conversation(tenant_id);

CREATE TABLE IF NOT EXISTS tb_ai_message (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  conversation_id UUID NOT NULL REFERENCES tb_ai_conversation(id) ON DELETE CASCADE,
  role VARCHAR(30) NOT NULL,
  content TEXT NOT NULL,
  metadata JSONB,
  created_at TIMESTAMPTZ(6) DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_aim_conv ON tb_ai_message(conversation_id);

CREATE TABLE IF NOT EXISTS tb_ai_action_log (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  user_id UUID REFERENCES tb_user(id) ON DELETE SET NULL,
  user_role VARCHAR(50),
  action_type VARCHAR(100) NOT NULL,
  entity VARCHAR(50) NOT NULL,
  entity_id VARCHAR(100),
  input_prompt TEXT NOT NULL,
  executed_changes JSONB NOT NULL,
  status VARCHAR(30) DEFAULT 'SUCCESS',
  created_at TIMESTAMPTZ(6) DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_aal_tenant ON tb_ai_action_log(tenant_id);

CREATE TABLE IF NOT EXISTS tb_ai_training_example (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tb_tenant(id) ON DELETE CASCADE,
  created_by_user_id UUID,
  user_prompt TEXT NOT NULL,
  intent VARCHAR(100) NOT NULL,
  default_args JSONB,
  custom_reply TEXT,
  keywords JSONB,
  hit_count INTEGER DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ(6) DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ait_tenant ON tb_ai_training_example(tenant_id);
CREATE INDEX IF NOT EXISTS idx_ait_intent ON tb_ai_training_example(intent);
