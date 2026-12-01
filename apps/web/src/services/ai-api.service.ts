import { apiClient } from './api';

export interface AiResponse {
  reply: string;
  conversationId: string;
  provider: string;
  securityContext?: {
    tenantId: string;
    role: string;
  };
  actionExecuted?: {
    actionType: string;
    entity: string;
    entityId?: string;
    summary: string;
    denied?: boolean;
    data?: any;
  };
}

const unwrap = <T = any>(res: any): T => {
  if (res && typeof res === 'object' && 'data' in res && 'success' in res) {
    return res.data as T;
  }
  return res as T;
};

export const aiApi = {
  async sendMessage(message: string, conversationId?: string): Promise<AiResponse> {
    const res = await apiClient.post('/ai/chat', { message, conversationId });
    return unwrap<AiResponse>(res);
  },

  async getRecentActions() {
    const res = await apiClient.get('/ai/actions');
    return unwrap<any[]>(res);
  },

  async getConfig() {
    const res = await apiClient.get('/ai/config');
    return unwrap<any>(res);
  },

  async getTrainableIntents() {
    const res = await apiClient.get('/ai/training/intents');
    return unwrap<any[]>(res);
  },

  async getTrainingExamples() {
    const res = await apiClient.get('/ai/training');
    return unwrap<{ examples: any[]; stats: any }>(res);
  },

  async addTrainingExample(payload: {
    userPrompt: string;
    intent: string;
    defaultArgs?: Record<string, any>;
    customReply?: string;
    keywords?: string[];
  }) {
    const res = await apiClient.post('/ai/training', payload);
    return unwrap<{ example: any; stats: any }>(res);
  },

  async retrainModel() {
    const res = await apiClient.post('/ai/training/retrain', {});
    return unwrap<any>(res);
  },

  async testModel(prompt: string) {
    const res = await apiClient.post('/ai/training/test', { prompt });
    return unwrap<{ stats: any; prediction: any; evaluations: any[] }>(res);
  },

  async deleteTrainingExample(id: string) {
    const res = await apiClient.delete(`/ai/training/${id}`);
    return unwrap<{ deletedId: string; stats: any }>(res);
  },

  async exportTrainingJsonl() {
    const res = await apiClient.get('/ai/training/export-jsonl');
    return unwrap<{ filename: string; count: number; jsonl: string }>(res);
  },
};

export const hrApi = {
  async getEmployees() {
    const res = await apiClient.get('/hr/employees');
    return unwrap<any[]>(res);
  },

  async addEmployee(data: any) {
    const res = await apiClient.post('/hr/employees', data);
    return unwrap<any>(res);
  },

  async getDepartments() {
    const res = await apiClient.get('/hr/departments');
    return unwrap<any[]>(res);
  },
};

export const payrollApi = {
  async getRecords(month?: number, year?: number) {
    const params = new URLSearchParams();
    if (month) params.set('month', String(month));
    if (year) params.set('year', String(year));
    const q = params.toString() ? `?${params.toString()}` : '';
    const res = await apiClient.get(`/payroll/records${q}`);
    return unwrap<any[]>(res);
  },

  async getMyPayslips() {
    const res = await apiClient.get('/payroll/my-payslips');
    return unwrap<any>(res);
  },

  async calculate(params: {
    month?: number;
    year?: number;
    workingDays?: number;
    taxPercent?: number;
    pfPercent?: number;
  }) {
    const res = await apiClient.post('/payroll/calculate', params);
    return unwrap<any>(res);
  },

  async getBonuses() {
    const res = await apiClient.get('/payroll/bonuses');
    return unwrap<any[]>(res);
  },

  async awardBonus(data: {
    employeeId?: string;
    employeeIdentifier?: string;
    title?: string;
    type?: string;
    amount?: number;
    percentage?: number;
    reason?: string;
  }) {
    const res = await apiClient.post('/payroll/bonus', data);
    return unwrap<any>(res);
  },

  async updateStatus(id: string, status: string) {
    const res = await apiClient.patch(`/payroll/records/${id}/status`, { status });
    return unwrap<any>(res);
  },
};

export const importsApi = {
  async uploadExcel(file: File, targetType: 'employees' | 'inventory' | 'payroll_bonus', previewOnly = false) {
    const form = new FormData();
    form.append('file', file);
    form.append('targetType', targetType);
    form.append('previewOnly', String(previewOnly));
    const res = await apiClient.post('/imports/excel', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return unwrap<any>(res);
  },

  async uploadResume(params: {
    file?: File;
    rawText?: string;
    autoSave?: boolean;
    salaryOverride?: number;
    departmentOverride?: string;
  }) {
    const form = new FormData();
    if (params.file) form.append('file', params.file);
    if (params.rawText) form.append('rawText', params.rawText);
    form.append('autoSave', String(!!params.autoSave));
    if (params.salaryOverride) form.append('salaryOverride', String(params.salaryOverride));
    if (params.departmentOverride) form.append('departmentOverride', params.departmentOverride);
    const res = await apiClient.post('/imports/resume', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return unwrap<any>(res);
  },
};

export const biometricsApi = {
  async getStatus(userId?: string) {
    const q = userId ? `?userId=${encodeURIComponent(userId)}` : '';
    const res = await apiClient.get(`/biometrics/status${q}`);
    return unwrap<any>(res);
  },

  async getWebAuthnRegisterOptions(targetUserId?: string) {
    const res = await apiClient.post('/biometrics/webauthn/register-options', { targetUserId });
    return unwrap<any>(res);
  },

  async verifyWebAuthnRegistration(body: {
    targetUserId?: string;
    credentialId: string;
    publicKey?: string;
    clientDataJSON?: string;
    deviceLabel?: string;
  }) {
    const res = await apiClient.post('/biometrics/webauthn/register-verify', body);
    return unwrap<any>(res);
  },

  async getWebAuthnAuthOptions() {
    const res = await apiClient.post('/biometrics/webauthn/auth-options', {});
    return unwrap<any>(res);
  },

  async enrollFace(body: {
    targetUserId?: string;
    faceDescriptor: number[];
    faceSnapshot?: string;
    deviceLabel?: string;
  }) {
    const res = await apiClient.post('/biometrics/face/enroll', body);
    return unwrap<any>(res);
  },
};

export const attendanceApi = {
  async getMyStatus() {
    const res = await apiClient.get('/hr/attendance/my-status');
    return unwrap<any>(res);
  },

  async mobilePunch(body: {
    action: 'CHECK_IN' | 'CHECK_OUT';
    verificationMethod: 'MOBILE_FINGERPRINT' | 'MOBILE_FACE';
    webauthnAssertion?: { credentialId: string; clientDataJSON?: string };
    faceDescriptor?: number[];
    deviceInfo?: string;
    locationLat?: number;
    locationLng?: number;
  }) {
    const res = await apiClient.post('/hr/attendance/mobile-punch', body);
    return unwrap<any>(res);
  },

  async getTeamAttendance() {
    const res = await apiClient.get('/hr/attendance/team');
    return unwrap<any[]>(res);
  },
};

export const usersApi = {
  async listUsers() {
    const res = await apiClient.get('/auth/users');
    return unwrap<any[]>(res);
  },

  async createUser(data: {
    fullName: string;
    email: string;
    mobile?: string;
    password: string;
    role: string;
    designation?: string;
    departmentName?: string;
    salary?: number;
    faceDescriptor?: number[];
    faceSnapshot?: string;
    deviceLabel?: string;
  }) {
    const res = await apiClient.post('/auth/users', data);
    return unwrap<any>(res);
  },
};

export const inventoryApi = {
  async getProducts() {
    const res = await apiClient.get('/inventory/products');
    return unwrap<any[]>(res);
  },

  async addProduct(data: any) {
    const res = await apiClient.post('/inventory/products', data);
    return unwrap<any>(res);
  },

  async adjustStock(id: string, quantity: number, type: 'IN' | 'OUT', notes?: string) {
    const res = await apiClient.post(`/inventory/products/${id}/adjust`, {
      quantity,
      type,
      notes,
    });
    return unwrap<any>(res);
  },
};

export const financeApi = {
  async getInvoices() {
    const res = await apiClient.get('/finance/invoices');
    return unwrap<any[]>(res);
  },

  async getMetrics() {
    const res = await apiClient.get('/finance/metrics');
    return unwrap<any>(res);
  },
};
