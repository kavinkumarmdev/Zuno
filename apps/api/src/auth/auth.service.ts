import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { NeonPrismaService } from '../database/neon-prisma.service';
import { MailService } from '../mail/mail.service';
import { LoginDto, RefreshTokenDto } from './dto/login.dto';
import { RegisterTenantDto } from './dto/register-tenant.dto';
import { AuthSessionResponse, JwtPayload, UserType, UserStatus } from '@zuno/shared-types';
import * as bcrypt from 'bcryptjs';
import { OtpStoreManager } from './otp-store.manager';
import { getPermissionsForRole } from '../common/rbac/role-permissions';

export interface CreateTenantUserDto {
  fullName: string;
  email: string;
  mobile?: string;
  password: string;
  role: string; // ADMIN, HR_MANAGER, INVENTORY_MANAGER, FINANCE_MANAGER, EMPLOYEE
  designation?: string;
  departmentName?: string;
  salary?: number;
  faceDescriptor?: any;
  faceSnapshot?: string;
  deviceLabel?: string;
}

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);
  private readonly otpStore = new Map<string, { code: string; expiresAt: number }>();

  // In-memory store when PostgreSQL is offline (strictly tenant-isolated by tenantId)
  private readonly memoryTenants = new Map<string, any>();
  private readonly memoryUsers = new Map<string, any>();

  constructor(
    private readonly prisma: NeonPrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
  ) {}

  async onModuleInit() {
    await this.ensureMasterUserInDatabase();
  }

  private getJwtSecret(): string {
    return (
      this.configService.get<string>('JWT_SECRET') ||
      'dev_zuno_secret_super_key_32_chars_long_for_hs256!'
    );
  }

  private getRefreshSecret(): string {
    return (
      this.configService.get<string>('JWT_REFRESH_SECRET') ||
      'dev_zuno_refresh_secret_key_32_chars_long!'
    );
  }

  /**
   * Seed default master tenant and owner accounts in clean tb_tenant / tb_user / tb_employee
   */
  async ensureMasterUserInDatabase(preferredIdentifier?: string): Promise<any> {
    const defaultTenantId = '30000000-0000-0000-0000-000000000001';
    const masterHash = await bcrypt.hash('Kavin@987', 10);

    const masterAccounts = [
      {
        id: '60000000-0000-0000-0000-000000000001',
        tenantId: defaultTenantId,
        employeeId: '70000000-0000-0000-0000-000000000001',
        username: 'kavin',
        fullName: 'Kavin',
        email: 'kavinkumarm987@zuno.in',
        mobile: '+919876543210',
        role: UserType.OWNER,
        passwordHash: masterHash,
      },
      {
        id: '60000000-0000-0000-0000-000000000002',
        tenantId: defaultTenantId,
        employeeId: '70000000-0000-0000-0000-000000000002',
        username: 'admin',
        fullName: 'Administrator',
        email: 'admin987@zuno.in',
        mobile: '+919876543211',
        role: UserType.OWNER,
        passwordHash: masterHash,
      },
      {
        id: '60000000-0000-0000-0000-000000000003',
        tenantId: defaultTenantId,
        employeeId: '70000000-0000-0000-0000-000000000003',
        username: 'kavin.corp',
        fullName: 'Kavin Kumar',
        email: 'kavimkumarm6383@gmail.com',
        mobile: '+919876543210',
        role: UserType.OWNER,
        passwordHash: masterHash,
      },
      {
        id: '60000000-0000-0000-0000-000000000004',
        tenantId: defaultTenantId,
        employeeId: '70000000-0000-0000-0000-000000000004',
        username: 'kavin.admin',
        fullName: 'Kavin',
        email: 'kavin@zuno.com',
        mobile: '+919876543210',
        role: UserType.OWNER,
        passwordHash: masterHash,
      },
    ];

    // Seed memory store
    if (!this.memoryTenants.has(defaultTenantId)) {
      this.memoryTenants.set(defaultTenantId, {
        id: defaultTenantId,
        code: 'KAVIN-CORP',
        name: 'Kavin Global Enterprises Ltd',
        plan: 'PRO_SAAS',
        status: 'ACTIVE',
      });
    }
    for (const acc of masterAccounts) {
      if (!this.memoryUsers.has(acc.id)) {
        this.memoryUsers.set(acc.id, { ...acc, isActive: true });
      }
    }

    if (!this.prisma.isConnected) {
      const norm = (preferredIdentifier || '').toLowerCase();
      const match = Array.from(this.memoryUsers.values()).find(
        (a) =>
          a.id === preferredIdentifier ||
          a.email?.toLowerCase() === norm ||
          a.username?.toLowerCase() === norm,
      );
      return match || (preferredIdentifier ? null : masterAccounts[0]);
    }

    try {
      let tenant = await this.prisma.tenant.findUnique({ where: { id: defaultTenantId } });
      if (!tenant) {
        tenant = await this.prisma.tenant.create({
          data: {
            id: defaultTenantId,
            code: 'KAVIN-CORP',
            name: 'Kavin Global Enterprises Ltd',
            plan: 'PRO_SAAS',
            status: 'ACTIVE',
          },
        });
      }

      let targetUser: any = null;
      const norm = (preferredIdentifier || '').toLowerCase();

      for (const acc of masterAccounts) {
        let u = await this.prisma.user.findFirst({
          where: {
            OR: [{ id: acc.id }, { email: acc.email }],
          },
          include: { employee: true },
        });

        if (!u) {
          u = await this.prisma.user.create({
            data: {
              id: acc.id,
              tenantId: tenant.id,
              username: acc.username,
              email: acc.email,
              mobile: acc.mobile,
              passwordHash: masterHash,
              fullName: acc.fullName,
              role: acc.role,
              isActive: true,
            },
            include: { employee: true },
          });
        }

        if (u && !u.employee) {
          const emp = await this.prisma.employee.create({
            data: {
              id: acc.employeeId,
              tenantId: tenant.id,
              userId: u.id,
              employeeCode: `EMP-${acc.id.slice(-4)}`,
              firstName: acc.fullName.split(' ')[0] || 'Kavin',
              lastName: acc.fullName.split(' ').slice(1).join(' ') || '',
              email: acc.email,
              phone: acc.mobile,
              designation: 'Founder & Chief Executive',
              salary: 150000,
              status: 'ACTIVE',
            },
          }).catch(() => null);
          if (emp) (u as any).employee = emp;
        }

        if (
          u &&
          (acc.id === preferredIdentifier ||
            norm === acc.email.toLowerCase() ||
            norm === acc.username.toLowerCase())
        ) {
          targetUser = u;
        }
      }

      this.logger.log('✅ Master tenant & users verified in clean PostgreSQL schema');
      return targetUser || (preferredIdentifier ? null : masterAccounts[0]);
    } catch (err: any) {
      this.logger.warn(`Master user seed note: ${err.message}`);
      return null;
    }
  }

  // ============================================================================
  // OTP & PASSWORD RESET FLOWS
  // ============================================================================

  async sendRegistrationOtp(email: string) {
    const normalized = email.toLowerCase().trim();
    if (this.prisma.isConnected) {
      const existing = await this.prisma.user.findFirst({
        where: { email: { equals: normalized, mode: 'insensitive' } },
      }).catch(() => null);
      if (existing) {
        throw new BadRequestException(
          `Corporate email "${normalized}" is already registered. Please sign in or use another email.`,
        );
      }
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = Date.now() + 10 * 60 * 1000;
    OtpStoreManager.setOtp(normalized, otp);
    this.otpStore.set(normalized, { code: otp, expiresAt });
    this.otpStore.set(`reg:${normalized}`, { code: otp, expiresAt });

    try {
      await this.mailService.sendOtpEmail(normalized, otp, 'Tenant Registration');
    } catch (mailError: any) {
      throw new BadRequestException(`Failed to deliver OTP to ${normalized}: ${mailError.message}`);
    }

    return { success: true, email: normalized, message: `Verification code sent to ${normalized}` };
  }

  async verifyRegistrationOtp(email: string, otp: string) {
    const normalized = email.toLowerCase().trim();
    const cleanOtp = String(otp || '').replace(/\D/g, '').trim();
    const isValid = OtpStoreManager.verifyOtp(normalized, cleanOtp) || this.verifyOtpInMap(normalized, cleanOtp);
    if (!isValid) throw new BadRequestException('Invalid or expired OTP code.');
    return { success: true, message: 'Email OTP verified successfully.' };
  }

  async sendGeneralOtp(email: string, purpose = 'Account Verification') {
    const normalized = (email || '').toLowerCase().trim();
    if (!normalized || !normalized.includes('@')) {
      throw new BadRequestException('Valid recipient email address is required');
    }
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = Date.now() + 10 * 60 * 1000;
    OtpStoreManager.setOtp(normalized, otp);
    this.otpStore.set(normalized, { code: otp, expiresAt });
    this.otpStore.set(`gen:${normalized}`, { code: otp, expiresAt });
    this.otpStore.set(`login:${normalized}`, { code: otp, expiresAt });

    try {
      await this.mailService.sendOtpEmail(normalized, otp, purpose);
    } catch (mailError: any) {
      throw new BadRequestException(`Failed to send verification code: ${mailError.message}`);
    }
    return { success: true, email: normalized, message: `Verification code sent to ${normalized}` };
  }

  async verifyGeneralOtp(email: string, otp: string) {
    const normalized = (email || '').toLowerCase().trim();
    const cleanOtp = String(otp || '').replace(/\D/g, '').trim();
    const isValid = OtpStoreManager.verifyOtp(normalized, cleanOtp) || this.verifyOtpInMap(normalized, cleanOtp);
    if (!isValid) throw new BadRequestException('Invalid or expired OTP code.');
    return { success: true, message: 'OTP verified successfully.' };
  }

  async sendForgotPasswordOtp(email: string) {
    const normalized = email.toLowerCase().trim();
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    OtpStoreManager.setOtp(normalized, otp);
    this.otpStore.set(`forgot:${normalized}`, { code: otp, expiresAt: Date.now() + 10 * 60 * 1000 });
    try {
      await this.mailService.sendOtpEmail(normalized, otp, 'Password Reset');
    } catch (mailError: any) {
      throw new BadRequestException(`Failed to deliver password reset code: ${mailError.message}`);
    }
    return { success: true, email: normalized, message: `Verification code sent to ${normalized}` };
  }

  async resetPasswordWithOtp(email: string, otp: string, newPassword: string) {
    const normalized = email.toLowerCase().trim();
    const cleanOtp = String(otp || '').replace(/\D/g, '').trim();
    const isValid = OtpStoreManager.verifyOtp(normalized, cleanOtp) || this.verifyOtpInMap(normalized, cleanOtp);
    if (!isValid) throw new BadRequestException('Invalid or expired OTP code.');

    const passwordHash = await bcrypt.hash(newPassword, 10);
    if (this.prisma.isConnected) {
      await this.prisma.user.updateMany({
        where: { email: { equals: normalized, mode: 'insensitive' } },
        data: { passwordHash },
      });
    }
    for (const u of this.memoryUsers.values()) {
      if (u.email?.toLowerCase() === normalized) u.passwordHash = passwordHash;
    }
    OtpStoreManager.deleteOtp(normalized);
    return { success: true, message: 'Password successfully updated.' };
  }

  async changePassword(identifier: string, currentPassword?: string, newPassword?: string) {
    if (!newPassword || newPassword.trim().length < 6) {
      throw new BadRequestException('New password must be at least 6 characters.');
    }
    if (!currentPassword) {
      throw new BadRequestException('Current password is required.');
    }
    const user = await this.findUserByIdentifier(identifier);
    if (!user) throw new NotFoundException('User account not found.');

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) throw new BadRequestException('Current password is incorrect.');

    const newHash = await bcrypt.hash(newPassword.trim(), 10);
    if (this.prisma.isConnected) {
      await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: newHash } });
    }
    user.passwordHash = newHash;
    return { success: true, message: 'Password updated successfully.' };
  }

  // ============================================================================
  // TENANT REGISTRATION & ADMIN USER REGISTRATION (WITH MOBILE BIOMETRICS)
  // ============================================================================

  async registerTenant(dto: RegisterTenantDto): Promise<AuthSessionResponse> {
    const emailNorm = dto.email.trim().toLowerCase();
    const existing = await this.findUserByIdentifier(emailNorm);
    if (existing) {
      throw new BadRequestException(`Email "${dto.email}" is already registered.`);
    }

    const saltRounds = parseInt(this.configService.get('BCRYPT_SALT_ROUNDS') || '10', 10);
    const passwordHash = await bcrypt.hash(dto.password, saltRounds);
    const tenantCode = 'T-' + Math.random().toString(36).substring(2, 8).toUpperCase();

    let tenant: any;
    let user: any;
    let employee: any;

    if (this.prisma.isConnected) {
      tenant = await this.prisma.tenant.create({
        data: {
          code: tenantCode,
          name: dto.tenantName || dto.companyName,
          plan: 'PRO_SAAS',
          status: 'ACTIVE',
        },
      });

      user = await this.prisma.user.create({
        data: {
          tenantId: tenant.id,
          username: emailNorm.split('@')[0],
          email: emailNorm,
          mobile: dto.mobile?.trim() || null,
          passwordHash,
          fullName: dto.ownerName,
          role: UserType.OWNER,
          isActive: true,
        },
      });

      const nameParts = dto.ownerName.trim().split(' ');
      employee = await this.prisma.employee.create({
        data: {
          tenantId: tenant.id,
          userId: user.id,
          employeeCode: `EMP-0001`,
          firstName: nameParts[0] || dto.ownerName,
          lastName: nameParts.slice(1).join(' ') || '',
          email: emailNorm,
          phone: dto.mobile?.trim() || null,
          designation: 'Managing Director / Owner',
          salary: 0,
          status: 'ACTIVE',
        },
      });
    } else {
      const tenantId = cryptoRandomUuid();
      const userId = cryptoRandomUuid();
      const employeeId = cryptoRandomUuid();
      tenant = { id: tenantId, code: tenantCode, name: dto.tenantName || dto.companyName, status: 'ACTIVE' };
      user = {
        id: userId,
        tenantId,
        employeeId,
        username: emailNorm.split('@')[0],
        email: emailNorm,
        mobile: dto.mobile?.trim() || null,
        passwordHash,
        fullName: dto.ownerName,
        role: UserType.OWNER,
        isActive: true,
      };
      this.memoryTenants.set(tenantId, tenant);
      this.memoryUsers.set(userId, user);
    }

    return this.buildAuthSession({ ...user, employeeId: employee?.id || user.employeeId }, tenant);
  }

  /**
   * Admin registers a new user/employee strictly inside their own tenant
   * Supports assigning Role (RBAC) + enrolling Mobile Face Camera snapshot/descriptor!
   */
  async registerTenantUser(tenantId: string, adminRole: string, dto: CreateTenantUserDto) {
    const roleUpper = (adminRole || '').toUpperCase();
    if (roleUpper !== 'OWNER' && roleUpper !== 'ADMIN' && roleUpper !== 'HR_MANAGER') {
      throw new ForbiddenException('Only Tenant Owners, Admins, or HR Managers can register users.');
    }

    const emailNorm = dto.email.trim().toLowerCase();
    const existing = await this.findUserByIdentifier(emailNorm);
    if (existing) {
      throw new BadRequestException(`Email "${dto.email}" is already registered.`);
    }

    const targetRole = (dto.role || 'EMPLOYEE').toUpperCase();
    if ((targetRole === 'OWNER' || targetRole === 'ADMIN') && roleUpper === 'HR_MANAGER') {
      throw new ForbiddenException('HR Managers cannot create OWNER or ADMIN accounts.');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const nameParts = dto.fullName.trim().split(' ');
    const firstName = nameParts[0] || dto.fullName;
    const lastName = nameParts.slice(1).join(' ') || '';

    if (this.prisma.isConnected) {
      const user = await this.prisma.user.create({
        data: {
          tenantId,
          username: emailNorm.split('@')[0],
          email: emailNorm,
          mobile: dto.mobile || null,
          passwordHash,
          fullName: dto.fullName.trim(),
          role: targetRole,
          isActive: true,
        },
      });

      let departmentId: string | null = null;
      if (dto.departmentName) {
        let dept = await this.prisma.department.findFirst({
          where: { tenantId, name: { equals: dto.departmentName, mode: 'insensitive' } },
        });
        if (!dept) {
          dept = await this.prisma.department.create({
            data: {
              tenantId,
              name: dto.departmentName,
              code: `${dto.departmentName.substring(0, 4).toUpperCase()}-${Date.now().toString().slice(-3)}`,
            },
          });
        }
        departmentId = dept.id;
      }

      const employee = await this.prisma.employee.create({
        data: {
          tenantId,
          userId: user.id,
          departmentId,
          employeeCode: `EMP-${Date.now().toString().slice(-4)}`,
          firstName,
          lastName,
          email: emailNorm,
          phone: dto.mobile || null,
          designation: dto.designation || targetRole,
          salary: dto.salary ? Number(dto.salary) : 50000,
          status: 'ACTIVE',
        },
      });

      if (dto.faceDescriptor || dto.faceSnapshot) {
        await this.prisma.biometricCredential.create({
          data: {
            tenantId,
            userId: user.id,
            employeeId: employee.id,
            type: 'FACE_CAMERA',
            faceDescriptor: dto.faceDescriptor || null,
            faceSnapshot: dto.faceSnapshot || null,
            deviceLabel: dto.deviceLabel || 'Admin Registration Camera',
          },
        });
      }

      return {
        user: {
          id: user.id,
          tenantId: user.tenantId,
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          employeeId: employee.id,
        },
        employee,
        biometricFaceEnrolled: !!(dto.faceDescriptor || dto.faceSnapshot),
      };
    }

    // Offline memory fallback
    const userId = cryptoRandomUuid();
    const employeeId = cryptoRandomUuid();
    const memUser = {
      id: userId,
      tenantId,
      employeeId,
      username: emailNorm.split('@')[0],
      email: emailNorm,
      mobile: dto.mobile || null,
      passwordHash,
      fullName: dto.fullName.trim(),
      role: targetRole,
      designation: dto.designation || targetRole,
      salary: dto.salary || 50000,
      biometricFaceEnrolled: !!(dto.faceDescriptor || dto.faceSnapshot),
      isActive: true,
    };
    this.memoryUsers.set(userId, memUser);
    return {
      user: {
        id: userId,
        tenantId,
        fullName: memUser.fullName,
        email: memUser.email,
        role: memUser.role,
        employeeId,
      },
      biometricFaceEnrolled: memUser.biometricFaceEnrolled,
    };
  }

  /**
   * List users strictly belonging to the authenticated caller's tenant
   */
  async listTenantUsers(tenantId: string) {
    if (!this.prisma.isConnected) {
      return Array.from(this.memoryUsers.values())
        .filter((u) => u.tenantId === tenantId)
        .map((u) => ({
          id: u.id,
          tenantId: u.tenantId,
          fullName: u.fullName,
          email: u.email,
          mobile: u.mobile,
          role: u.role,
          employeeId: u.employeeId,
          isActive: u.isActive,
          biometricCount: u.biometricFaceEnrolled ? 1 : 0,
        }));
    }

    const users = await this.prisma.user.findMany({
      where: { tenantId },
      include: {
        employee: { select: { id: true, employeeCode: true, designation: true, salary: true } },
        biometricCredentials: {
          where: { isActive: true },
          select: { id: true, type: true, deviceLabel: true, createdAt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return users.map((u) => ({
      id: u.id,
      tenantId: u.tenantId,
      fullName: u.fullName,
      email: u.email,
      mobile: u.mobile,
      role: u.role,
      isActive: u.isActive,
      employee: u.employee,
      biometrics: u.biometricCredentials,
      createdAt: u.createdAt,
    }));
  }

  /**
   * Allow an OWNER/ADMIN to preview/switch roles strictly within their OWN tenant for verification
   */
  async issueRolePreviewSession(currentUser: JwtPayload, targetRole: string): Promise<AuthSessionResponse> {
    if (currentUser.userType !== UserType.OWNER && currentUser.userType !== UserType.ADMIN) {
      throw new ForbiddenException('Only Owners or Admins can switch role preview.');
    }

    const allowedRoles = ['OWNER', 'ADMIN', 'HR_MANAGER', 'INVENTORY_MANAGER', 'FINANCE_MANAGER', 'EMPLOYEE'];
    const roleUpper = targetRole.toUpperCase();
    if (!allowedRoles.includes(roleUpper)) {
      throw new BadRequestException(`Invalid role: ${targetRole}`);
    }

    const tenant = this.prisma.isConnected
      ? await this.prisma.tenant.findUnique({ where: { id: currentUser.tenantId } })
      : this.memoryTenants.get(currentUser.tenantId);

    const previewUser = {
      id: currentUser.sub,
      tenantId: currentUser.tenantId,
      employeeId: currentUser.employeeId,
      username: currentUser.username,
      fullName: `${currentUser.username} (${roleUpper})`,
      email: currentUser.email,
      role: roleUpper,
    };

    return this.buildAuthSession(previewUser, tenant);
  }

  // ============================================================================
  // LOGIN & TOKEN ISSUANCE
  // ============================================================================

  async loginRequestOtp(dto: LoginDto) {
    const rawInput = (dto.usernameOrEmail || '').trim();
    if (!rawInput || !dto.password) {
      throw new BadRequestException('Username/email and password are required.');
    }
    const user = await this.findUserByIdentifier(rawInput);
    if (!user) throw new UnauthorizedException('Invalid username or password.');
    const isPasswordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!isPasswordValid) throw new UnauthorizedException('Invalid username or password.');

    const targetEmail = user.email;
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    OtpStoreManager.setOtp(targetEmail, otp);
    OtpStoreManager.setOtp(rawInput, otp);
    this.otpStore.set(`login:${targetEmail.toLowerCase()}`, {
      code: otp,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });

    await this.mailService.sendOtpEmail(targetEmail, otp, 'Sign-In Authentication');
    return { success: true, email: targetEmail, message: `OTP sent to ${targetEmail}` };
  }

  async loginVerifyOtp(dto: LoginDto & { otp: string }, _ip = '127.0.0.1', _ua = 'Unknown'): Promise<AuthSessionResponse> {
    const rawInput = (dto.usernameOrEmail || '').trim();
    const cleanOtp = String(dto.otp || '').replace(/\D/g, '').trim();
    const user = await this.findUserByIdentifier(rawInput);
    if (!user) throw new UnauthorizedException('Account not found.');

    const isValid =
      OtpStoreManager.verifyOtp(rawInput, cleanOtp) ||
      OtpStoreManager.verifyOtp(user.email, cleanOtp) ||
      this.verifyOtpInMap(user.email, cleanOtp);
    if (!isValid) throw new BadRequestException('Invalid or expired OTP code.');

    OtpStoreManager.deleteOtp(rawInput);
    OtpStoreManager.deleteOtp(user.email);
    const tenant = await this.getTenantSafe(user.tenantId);
    return this.buildAuthSession(user, tenant);
  }

  async login(dto: LoginDto, _ip = '127.0.0.1', _ua = 'Unknown'): Promise<AuthSessionResponse> {
    const rawInput = (dto.usernameOrEmail || '').trim();
    if (!rawInput || !dto.password) {
      throw new BadRequestException('Username/email and password are required.');
    }

    let user = await this.findUserByIdentifier(rawInput);
    if (!user) {
      user = await this.ensureMasterUserInDatabase(rawInput);
    }
    if (!user) {
      throw new UnauthorizedException('Invalid credentials provided');
    }
    if (user.isActive === false) {
      throw new UnauthorizedException('Account is disabled.');
    }

    const isPasswordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials provided');
    }

    const tenant = await this.getTenantSafe(user.tenantId);
    return this.buildAuthSession(user, tenant);
  }

  async refreshToken(dto: RefreshTokenDto) {
    try {
      const decoded = this.jwtService.verify(dto.refreshToken, { secret: this.getRefreshSecret() }) as JwtPayload;
      if (!decoded?.sub || !decoded?.tenantId) {
        throw new UnauthorizedException('Invalid refresh token scope');
      }
      const newPayload: JwtPayload = {
        sub: decoded.sub,
        tenantId: decoded.tenantId,
        employeeId: decoded.employeeId,
        email: decoded.email,
        username: decoded.username,
        userType: decoded.userType,
        roles: decoded.roles,
        permissions: decoded.permissions,
      };
      const accessToken = this.jwtService.sign(newPayload, { secret: this.getJwtSecret(), expiresIn: '2h' });
      const refreshToken = this.jwtService.sign(newPayload, { secret: this.getRefreshSecret(), expiresIn: '7d' });
      return { accessToken, refreshToken, expiresIn: 7200 };
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
  }

  // ============================================================================
  // HELPERS
  // ============================================================================

  private async findUserByIdentifier(identifier: string): Promise<any> {
    const norm = (identifier || '').trim().toLowerCase();
    if (!norm) return null;

    if (this.prisma.isConnected) {
      try {
        const u = await this.prisma.user.findFirst({
          where: {
            OR: [
              { id: identifier.length === 36 ? identifier : undefined },
              { email: { equals: norm, mode: 'insensitive' } },
              { username: { equals: norm, mode: 'insensitive' } },
            ].filter(Boolean) as any,
          },
          include: { employee: true },
        });
        if (u) {
          return { ...u, employeeId: u.employee?.id };
        }
      } catch (err: any) {
        this.logger.warn(`User lookup error: ${err.message}`);
      }
    }

    return Array.from(this.memoryUsers.values()).find(
      (u) =>
        u.id === identifier ||
        u.email?.toLowerCase() === norm ||
        u.username?.toLowerCase() === norm,
    );
  }

  private async getTenantSafe(tenantId: string) {
    if (this.prisma.isConnected) {
      const t = await this.prisma.tenant.findUnique({ where: { id: tenantId } }).catch(() => null);
      if (t) return t;
    }
    return this.memoryTenants.get(tenantId) || { id: tenantId, code: 'TENANT', name: 'Workspace Tenant', status: 'ACTIVE' };
  }

  private verifyOtpInMap(email: string, cleanOtp: string): boolean {
    const norm = email.toLowerCase().trim();
    for (const key of [norm, `gen:${norm}`, `reg:${norm}`, `login:${norm}`, `forgot:${norm}`]) {
      const entry = this.otpStore.get(key);
      if (entry && entry.code === cleanOtp && entry.expiresAt > Date.now()) {
        return true;
      }
    }
    return false;
  }

  private async buildAuthSession(user: any, tenant: any): Promise<AuthSessionResponse> {
    const roleUpper = (user.role || UserType.OWNER).toUpperCase() as UserType;
    const permissions = getPermissionsForRole(roleUpper);

    const payload: JwtPayload = {
      sub: user.id,
      tenantId: user.tenantId,
      employeeId: user.employeeId || user.employee?.id,
      email: user.email,
      username: user.username || user.email.split('@')[0],
      userType: roleUpper,
      roles: [roleUpper],
      permissions,
    };

    const accessToken = this.jwtService.sign(payload, { secret: this.getJwtSecret(), expiresIn: '2h' });
    const refreshToken = this.jwtService.sign(payload, { secret: this.getRefreshSecret(), expiresIn: '7d' });

    const tenantName = tenant?.name || 'Zuno Tenant';
    const tenantCode = tenant?.code || 'TENANT';

    return {
      user: {
        id: user.id,
        tenantId: user.tenantId,
        employeeId: payload.employeeId,
        username: payload.username,
        fullName: user.fullName || payload.username,
        email: user.email,
        userType: roleUpper,
        userStatus: UserStatus.ACTIVE,
      },
      tenant: {
        id: user.tenantId,
        tenantCode,
        tenantName,
        accountStatus: tenant?.status || 'ACTIVE',
      },
      activeCompany: {
        id: user.tenantId,
        companyCode: tenantCode,
        companyName: tenantName,
        currencyCode: 'INR',
      },
      activeBranch: {
        id: user.tenantId,
        branchName: 'Main HQ',
      },
      companies: [
        {
          id: user.tenantId,
          companyCode: tenantCode,
          companyName: tenantName,
          currencyCode: 'INR',
          role: roleUpper,
        },
      ],
      branches: [
        {
          id: user.tenantId,
          companyId: user.tenantId,
          branchName: 'Main HQ',
        },
      ],
      permissions,
      accessToken,
      refreshToken,
      expiresIn: 7200,
    };
  }
}

function cryptoRandomUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
