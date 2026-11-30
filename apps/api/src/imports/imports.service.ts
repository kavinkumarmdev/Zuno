import {
  Injectable,
  Logger,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as XLSX from 'xlsx';
import * as mammoth from 'mammoth';
import { HrService } from '../hr/hr.service';
import { InventoryService } from '../inventory/inventory.service';
import { PayrollService } from '../payroll/payroll.service';
import { hasRolePermission } from '../common/rbac/role-permissions';
import { JwtPayload } from '@zuno/shared-types';

// CommonJS require for pdf-parse
const pdfParse = require('pdf-parse');

@Injectable()
export class ImportsService {
  private readonly logger = new Logger(ImportsService.name);
  private readonly geminiApiKey: string | undefined;

  constructor(
    private readonly configService: ConfigService,
    private readonly hrService: HrService,
    private readonly inventoryService: InventoryService,
    private readonly payrollService: PayrollService,
  ) {
    this.geminiApiKey =
      this.configService.get<string>('GEMINI_API_KEY') ||
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY;
  }

  /**
   * Parse and import Excel (.xlsx, .xls, .csv) directly into the caller's tenant database
   */
  async importExcel(
    user: JwtPayload,
    fileBuffer: Buffer,
    fileName: string,
    targetType: 'employees' | 'inventory' | 'payroll_bonus',
    previewOnly = false,
  ) {
    // Role-Based Security Check
    if (targetType === 'employees' && !hasRolePermission(user.userType, user.permissions, ['hr:write', 'imports:hr', 'imports:execute'])) {
      throw new ForbiddenException(`Role ${user.userType} is not authorized to import HR Employees.`);
    }
    if (targetType === 'inventory' && !hasRolePermission(user.userType, user.permissions, ['inventory:write', 'imports:inventory', 'imports:execute'])) {
      throw new ForbiddenException(`Role ${user.userType} is not authorized to import Inventory.`);
    }
    if (targetType === 'payroll_bonus' && !hasRolePermission(user.userType, user.permissions, ['payroll:write', 'imports:execute'])) {
      throw new ForbiddenException(`Role ${user.userType} is not authorized to import Payroll/Bonuses.`);
    }

    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(fileBuffer, { type: 'buffer' });
    } catch (err: any) {
      throw new BadRequestException(`Unable to read Excel/CSV file "${fileName}": ${err.message}`);
    }

    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new BadRequestException('The uploaded workbook has no sheets.');
    }

    const sheet = workbook.Sheets[firstSheetName];
    const rawRows: Record<string, any>[] = XLSX.utils.sheet_to_json(sheet, { defval: '' });

    if (!rawRows || rawRows.length === 0) {
      throw new BadRequestException('No data rows found in the uploaded sheet.');
    }

    const normalizedRows = rawRows.map((row) => this.normalizeRowKeys(row));

    if (previewOnly) {
      return {
        fileName,
        sheetName: firstSheetName,
        targetType,
        totalRows: normalizedRows.length,
        preview: normalizedRows.slice(0, 15),
        columnsDetected: Object.keys(rawRows[0] || {}),
      };
    }

    const created: any[] = [];
    const errors: any[] = [];

    for (let i = 0; i < normalizedRows.length; i++) {
      const r = normalizedRows[i];
      try {
        if (targetType === 'employees') {
          const fullName = this.pickField(r, ['fullname', 'employeename', 'name', 'staffname']) || '';
          let firstName = this.pickField(r, ['firstname', 'fname']) || '';
          let lastName = this.pickField(r, ['lastname', 'lname', 'surname']) || '';
          if (!firstName && fullName) {
            const parts = String(fullName).trim().split(/\s+/);
            firstName = parts[0] || 'Employee';
            lastName = parts.slice(1).join(' ');
          }
          if (!firstName) {
            errors.push({ row: i + 2, error: 'Missing employee name' });
            continue;
          }
          const salaryRaw = this.pickField(r, ['salary', 'basesalary', 'ctc', 'monthlysalary', 'pay', 'amount']);
          const salary = salaryRaw ? Number(String(salaryRaw).replace(/[^0-9.]/g, '')) : 50000;

          const emp = await this.hrService.createEmployee(
            {
              employeeCode: this.pickField(r, ['employeecode', 'empcode', 'code', 'empid', 'id']),
              firstName,
              lastName,
              email: this.pickField(r, ['email', 'emailid', 'mail', 'workemail']),
              phone: String(this.pickField(r, ['phone', 'mobile', 'contact', 'phonenumber']) || ''),
              designation: this.pickField(r, ['designation', 'role', 'jobtitle', 'title', 'position']) || 'Specialist',
              departmentName: this.pickField(r, ['department', 'dept', 'departmentname', 'team']) || 'General',
              salary: isNaN(salary) ? 50000 : salary,
            },
            user.tenantId,
          );
          created.push(emp);
        } else if (targetType === 'inventory') {
          const name = this.pickField(r, ['productname', 'itemname', 'product', 'item', 'name', 'title']);
          if (!name) {
            errors.push({ row: i + 2, error: 'Missing product name' });
            continue;
          }
          const priceRaw = this.pickField(r, ['unitprice', 'price', 'sellingprice', 'rate', 'mrp']);
          const costRaw = this.pickField(r, ['costprice', 'cost', 'purchaseprice']);
          const qtyRaw = this.pickField(r, ['quantity', 'qty', 'stock', 'available', 'count']);
          const minRaw = this.pickField(r, ['minstockalert', 'minstock', 'reorderlevel', 'alert']);

          const prod = await this.inventoryService.createProduct(
            {
              name: String(name),
              sku: this.pickField(r, ['sku', 'code', 'itemcode', 'productcode']),
              categoryName: this.pickField(r, ['category', 'categoryname', 'group', 'type']) || 'General',
              unitPrice: priceRaw ? Number(String(priceRaw).replace(/[^0-9.]/g, '')) : 100,
              costPrice: costRaw ? Number(String(costRaw).replace(/[^0-9.]/g, '')) : undefined,
              quantity: qtyRaw ? parseInt(String(qtyRaw).replace(/[^0-9]/g, ''), 10) : 0,
              minStockAlert: minRaw ? parseInt(String(minRaw).replace(/[^0-9]/g, ''), 10) : 5,
              unit: String(this.pickField(r, ['unit', 'uom']) || 'PCS').toUpperCase(),
            },
            user.tenantId,
          );
          created.push(prod);
        } else if (targetType === 'payroll_bonus') {
          const empIdent = this.pickField(r, ['employee', 'employeename', 'name', 'email', 'employeecode', 'empcode']);
          const amtRaw = this.pickField(r, ['bonus', 'bonusamount', 'amount']);
          const pctRaw = this.pickField(r, ['percentage', 'bonuspercentage', 'percent']);
          if (!empIdent) {
            errors.push({ row: i + 2, error: 'Missing employee identifier' });
            continue;
          }
          const bonus = await this.payrollService.awardBonus(user.tenantId, {
            employeeIdentifier: String(empIdent),
            amount: amtRaw ? Number(String(amtRaw).replace(/[^0-9.]/g, '')) : undefined,
            percentage: pctRaw ? Number(String(pctRaw).replace(/[^0-9.]/g, '')) : undefined,
            title: String(this.pickField(r, ['title', 'bonustitle', 'type']) || 'Excel Imported Bonus'),
            reason: String(this.pickField(r, ['reason', 'notes', 'remarks']) || 'Bulk Excel Import'),
          });
          created.push(bonus);
        }
      } catch (rowErr: any) {
        errors.push({ row: i + 2, error: rowErr.message });
      }
    }

    return {
      success: true,
      fileName,
      sheetName: firstSheetName,
      targetType,
      totalRows: normalizedRows.length,
      importedCount: created.length,
      errorCount: errors.length,
      errors: errors.slice(0, 20),
      records: created.slice(0, 50),
    };
  }

  /**
   * Extract maximum candidate details from uploaded Resume (PDF, DOCX, TXT) or raw text
   * Optionally saves directly as a new Employee in user.tenantId
   */
  async parseAndOnboardResume(
    user: JwtPayload,
    params: {
      fileBuffer?: Buffer;
      fileName?: string;
      mimeType?: string;
      rawText?: string;
      autoSave?: boolean;
      salaryOverride?: number;
      departmentOverride?: string;
    },
  ) {
    if (!hasRolePermission(user.userType, user.permissions, ['hr:write', 'imports:hr'])) {
      throw new ForbiddenException(`Role ${user.userType} is not authorized to process employee resumes.`);
    }

    let extractedText = (params.rawText || '').trim();

    if (params.fileBuffer && params.fileBuffer.length > 0) {
      const lowerName = (params.fileName || '').toLowerCase();
      try {
        if (lowerName.endsWith('.pdf') || params.mimeType?.includes('pdf')) {
          const parsed = await pdfParse(params.fileBuffer);
          extractedText = (parsed?.text || '').trim();
        } else if (lowerName.endsWith('.docx') || params.mimeType?.includes('wordprocessingml')) {
          const result = await mammoth.extractRawText({ buffer: params.fileBuffer });
          extractedText = (result?.value || '').trim();
        } else {
          extractedText = params.fileBuffer.toString('utf-8').trim();
        }
      } catch (err: any) {
        throw new BadRequestException(`Failed to extract text from resume "${params.fileName}": ${err.message}`);
      }
    }

    if (!extractedText || extractedText.length < 15) {
      throw new BadRequestException('Could not extract readable text from the resume. Please upload a PDF/DOCX/TXT or paste resume text.');
    }

    let profile: any = null;

    if (this.geminiApiKey) {
      try {
        profile = await this.extractResumeWithGemini(extractedText);
      } catch (err: any) {
        this.logger.warn(`Gemini resume extraction fallback (${err.message})`);
      }
    }

    if (!profile) {
      profile = this.extractResumeHeuristic(extractedText);
    }

    if (params.salaryOverride) profile.suggestedSalary = Number(params.salaryOverride);
    if (params.departmentOverride) profile.departmentName = params.departmentOverride;
    profile.resumeRawText = extractedText.slice(0, 15000);

    let createdEmployee: any = null;
    if (params.autoSave) {
      createdEmployee = await this.hrService.createEmployee(
        {
          firstName: profile.firstName || 'Candidate',
          lastName: profile.lastName || '',
          email: profile.email || `${(profile.firstName || 'candidate').toLowerCase()}@company.com`,
          phone: profile.phone || null,
          designation: profile.designation || 'Specialist',
          departmentName: profile.departmentName || 'General',
          salary: profile.suggestedSalary || 55000,
          address: profile.address || null,
          experienceYears: profile.experienceYears || null,
          skills: profile.skills || [],
          education: profile.education || [],
          workHistory: profile.workHistory || [],
          certifications: profile.certifications || [],
          linkedinUrl: profile.linkedinUrl || null,
          resumeSummary: profile.resumeSummary || '',
          resumeRawText: profile.resumeRawText,
        },
        user.tenantId,
      );
    }

    return {
      success: true,
      fileName: params.fileName || 'Pasted Resume',
      extractedProfile: profile,
      savedEmployee: createdEmployee,
    };
  }

  private async extractResumeWithGemini(resumeText: string): Promise<any> {
    const model = 'gemini-2.0-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.geminiApiKey}`;

    const prompt = `Extract maximum structured candidate details from the following resume and return ONLY valid JSON (no markdown fences).
Schema:
{
  "firstName": "string",
  "lastName": "string",
  "fullName": "string",
  "email": "string or null",
  "phone": "string or null",
  "address": "string or null",
  "linkedinUrl": "string or null",
  "designation": "most recent or target job title",
  "departmentName": "inferred department e.g. Engineering, HR, Sales, Finance, Operations",
  "experienceYears": number,
  "skills": ["array of all technical, soft, and domain skills"],
  "education": [{"degree": "string", "institution": "string", "year": "string"}],
  "workHistory": [{"company": "string", "role": "string", "duration": "string", "highlights": "string"}],
  "certifications": ["array of certifications"],
  "languages": ["array of spoken languages"],
  "suggestedSalary": number (reasonable monthly INR or base estimate based on experience),
  "resumeSummary": "concise 3-sentence professional summary of candidate strengths"
}

Resume Text:
${resumeText.slice(0, 14000)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });

    if (!res.ok) throw new Error(`Gemini status ${res.status}`);
    const data: any = await res.json();
    const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawJson) throw new Error('Empty response from Gemini');
    const clean = rawJson.replace(/```json|```/g, '').trim();
    return JSON.parse(clean);
  }

  private extractResumeHeuristic(text: string) {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    // Email
    const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    const email = emailMatch ? emailMatch[0] : null;

    // Phone
    const phoneMatch = text.match(/(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{3}\)?[\s-]?)?\d{3,5}[\s-]?\d{4,5}/);
    const phone = phoneMatch ? phoneMatch[0].trim() : null;

    // LinkedIn
    const linkedinMatch = text.match(/https?:\/\/(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_-]+/i);
    const linkedinUrl = linkedinMatch ? linkedinMatch[0] : null;

    // Name (usually first non-contact line)
    let fullName = 'Candidate Profile';
    for (const line of lines.slice(0, 6)) {
      if (
        !line.includes('@') &&
        !/\d{6,}/.test(line) &&
        !/resume|curriculum vitae|cv/i.test(line) &&
        line.split(/\s+/).length <= 4 &&
        line.length >= 3 &&
        line.length <= 45
      ) {
        fullName = line.replace(/[^a-zA-Z\s.]/g, '').trim();
        if (fullName) break;
      }
    }
    const nameParts = fullName.split(/\s+/);
    const firstName = nameParts[0] || 'Candidate';
    const lastName = nameParts.slice(1).join(' ');

    // Experience years
    const expMatch = text.match(/(\d+(?:\.\d+)?)\+?\s*(?:years?|yrs?)\s*(?:of)?\s*(?:experience|exp)?/i);
    const experienceYears = expMatch ? parseFloat(expMatch[1]) : 2;

    // Comprehensive skills scanner
    const skillCatalog = [
      'JavaScript', 'TypeScript', 'React', 'Angular', 'Vue', 'Node.js', 'NestJS', 'Python', 'Django',
      'FastAPI', 'Java', 'Spring Boot', 'C#', '.NET', 'SQL', 'PostgreSQL', 'MySQL', 'MongoDB', 'Redis',
      'Prisma', 'Docker', 'Kubernetes', 'AWS', 'Azure', 'GCP', 'Git', 'CI/CD', 'HTML', 'CSS', 'Tailwind',
      'Excel', 'Power BI', 'Tableau', 'SAP', 'Tally', 'Accounting', 'GST', 'Payroll', 'HRMS', 'Recruitment',
      'Talent Acquisition', 'Inventory Management', 'Supply Chain', 'Procurement', 'Logistics', 'Sales',
      'CRM', 'Project Management', 'Agile', 'Scrum', 'Machine Learning', 'AI', 'Data Analysis', 'REST API',
    ];
    const skills = skillCatalog.filter((s) =>
      new RegExp(`\\b${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text),
    );

    // Designation & Department inference
    const roleMatch = text.match(
      /(Senior|Lead|Junior|Associate|Full[- ]?Stack|Frontend|Backend|Software|Cloud|DevOps|HR|Human Resources|Accountant|Finance|Inventory|Operations|Sales|Marketing|Project)\s+(Developer|Engineer|Architect|Manager|Executive|Analyst|Specialist|Lead|Coordinator|Administrator)/i,
    );
    const designation = roleMatch ? roleMatch[0] : skills.includes('Accounting') || skills.includes('GST') ? 'Finance Specialist' : skills.includes('HRMS') || skills.includes('Recruitment') ? 'HR Executive' : 'Software / Operations Specialist';

    let departmentName = 'Operations';
    if (/engineer|developer|software|react|node|python|cloud|devops/i.test(designation + ' ' + skills.join(' '))) {
      departmentName = 'Engineering';
    } else if (/hr|human resource|recruit|talent|payroll/i.test(designation + ' ' + skills.join(' '))) {
      departmentName = 'Human Resources';
    } else if (/account|finance|gst|tally|audit/i.test(designation + ' ' + skills.join(' '))) {
      departmentName = 'Finance';
    } else if (/inventory|supply|warehouse|logistics|procurement/i.test(designation + ' ' + skills.join(' '))) {
      departmentName = 'Inventory & Supply Chain';
    } else if (/sales|marketing|crm|business/i.test(designation)) {
      departmentName = 'Sales & Marketing';
    }

    // Education lines
    const educationLines = lines.filter((l) =>
      /\b(B\.?Tech|M\.?Tech|B\.?E|M\.?E|B\.?Sc|M\.?Sc|BCA|MCA|MBA|BBA|B\.?Com|M\.?Com|Bachelor|Master|Ph\.?D|University|Institute|College)\b/i.test(l),
    );
    const education = educationLines.slice(0, 4).map((l) => ({ degree: l, institution: '', year: '' }));

    // Certifications
    const certLines = lines.filter((l) => /\b(Certified|Certification|Certificate|AWS Certified|PMP|Scrum Master)\b/i.test(l));

    // Work history cues
    const workLines = lines.filter((l) =>
      /\b(20\d{2}\s*[-–to]+\s*(?:20\d{2}|Present|Current)|Pvt\.?\s*Ltd|Inc\.?|LLC|Technologies|Solutions|Systems|Corp)\b/i.test(l),
    );
    const workHistory = workLines.slice(0, 5).map((l) => ({ company: l, role: designation, duration: '', highlights: '' }));

    const suggestedSalary = Math.round(35000 + experienceYears * 12000);

    return {
      firstName,
      lastName,
      fullName,
      email,
      phone,
      address: null,
      linkedinUrl,
      designation,
      departmentName,
      experienceYears,
      skills,
      education,
      workHistory,
      certifications: certLines.slice(0, 5),
      suggestedSalary,
      resumeSummary: `${fullName} (${designation}) with ~${experienceYears} years of experience. Core skills: ${skills.slice(0, 8).join(', ') || 'General Operations'}.`,
    };
  }

  private normalizeRowKeys(row: Record<string, any>): Record<string, any> {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(row)) {
      const cleanKey = k.toLowerCase().replace(/[^a-z0-9]/g, '');
      out[cleanKey] = v;
    }
    return out;
  }

  private pickField(row: Record<string, any>, candidates: string[]): any {
    for (const c of candidates) {
      if (row[c] !== undefined && row[c] !== null && String(row[c]).trim() !== '') {
        return row[c];
      }
    }
    return undefined;
  }
}
