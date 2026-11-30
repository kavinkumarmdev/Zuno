import {
  Injectable,
  Logger,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { NeonPrismaService } from '../database/neon-prisma.service';
import { JwtPayload } from '@zuno/shared-types';
import { hasRolePermission } from '../common/rbac/role-permissions';

@Injectable()
export class BiometricsService {
  private readonly logger = new Logger(BiometricsService.name);
  private readonly challenges = new Map<string, { challenge: string; expiresAt: number; targetUserId: string }>();
  private readonly memoryCredentials = new Map<string, any[]>(); // keyed by tenantId

  constructor(private readonly prisma: NeonPrismaService) {}

  private getMemCreds(tenantId: string) {
    if (!this.memoryCredentials.has(tenantId)) this.memoryCredentials.set(tenantId, []);
    return this.memoryCredentials.get(tenantId)!;
  }

  private resolveTargetUser(caller: JwtPayload, requestedUserId?: string): string {
    if (!requestedUserId || requestedUserId === caller.sub) {
      return caller.sub;
    }
    if (!hasRolePermission(caller.userType, caller.permissions, ['biometrics:manage', 'hr:write'])) {
      throw new ForbiddenException('You can only manage biometrics for your own user account.');
    }
    return requestedUserId;
  }

  private async findEmployeeForUser(tenantId: string, userId: string): Promise<string | null> {
    if (!this.prisma.isConnected) return null;
    const emp = await this.prisma.employee.findFirst({
      where: { tenantId, userId },
      select: { id: true },
    });
    return emp?.id || null;
  }

  // ============================================================================
  // 1. WEBAUTHN (MOBILE BUILT-IN FINGERPRINT / FACE ID)
  // ============================================================================

  async createWebAuthnRegistrationOptions(caller: JwtPayload, targetUserId?: string) {
    const resolvedUserId = this.resolveTargetUser(caller, targetUserId);
    let userInfo: any = { id: resolvedUserId, email: caller.email, fullName: caller.username };

    if (this.prisma.isConnected) {
      const targetUser = await this.prisma.user.findFirst({
        where: { id: resolvedUserId, tenantId: caller.tenantId },
      });
      if (!targetUser) {
        throw new NotFoundException('Target user not found inside your tenant.');
      }
      userInfo = targetUser;
    }

    const challenge = crypto.randomBytes(32).toString('base64url');
    this.challenges.set(`reg:${caller.tenantId}:${resolvedUserId}`, {
      challenge,
      expiresAt: Date.now() + 5 * 60 * 1000,
      targetUserId: resolvedUserId,
    });

    return {
      challenge,
      rp: { name: 'Zuno AI ERP SaaS' },
      user: {
        id: Buffer.from(resolvedUserId).toString('base64url'),
        name: userInfo.email,
        displayName: userInfo.fullName || userInfo.email,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform', // Forces built-in phone fingerprint/FaceID, NO external hardware
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60000,
      targetUserId: resolvedUserId,
    };
  }

  async verifyWebAuthnRegistration(
    caller: JwtPayload,
    body: {
      targetUserId?: string;
      credentialId: string;
      publicKey?: string;
      clientDataJSON?: string;
      deviceLabel?: string;
    },
  ) {
    const resolvedUserId = this.resolveTargetUser(caller, body.targetUserId);
    const challengeKey = `reg:${caller.tenantId}:${resolvedUserId}`;
    const stored = this.challenges.get(challengeKey);

    if (!stored || stored.expiresAt < Date.now()) {
      throw new BadRequestException('Biometric registration session expired. Please try again.');
    }

    if (body.clientDataJSON) {
      try {
        const decoded = JSON.parse(Buffer.from(body.clientDataJSON, 'base64url').toString('utf8'));
        if (decoded.challenge !== stored.challenge) {
          throw new BadRequestException('Cryptographic WebAuthn challenge mismatch.');
        }
      } catch (e: any) {
        if (e instanceof BadRequestException) throw e;
      }
    }
    this.challenges.delete(challengeKey);

    if (!body.credentialId) {
      throw new BadRequestException('Missing credentialId from device authenticator.');
    }

    const employeeId = await this.findEmployeeForUser(caller.tenantId, resolvedUserId);

    if (this.prisma.isConnected) {
      const cred = await this.prisma.biometricCredential.create({
        data: {
          tenantId: caller.tenantId,
          userId: resolvedUserId,
          employeeId,
          type: 'WEBAUTHN_FINGERPRINT',
          credentialId: body.credentialId,
          publicKey: body.publicKey || 'platform-authenticator-verified',
          deviceLabel: body.deviceLabel || 'Smartphone Platform Biometric',
          isActive: true,
        },
      });
      return { success: true, credential: { id: cred.id, type: cred.type, deviceLabel: cred.deviceLabel } };
    }

    const mem = this.getMemCreds(caller.tenantId);
    const cred = {
      id: `bio-${Date.now()}`,
      tenantId: caller.tenantId,
      userId: resolvedUserId,
      employeeId,
      type: 'WEBAUTHN_FINGERPRINT',
      credentialId: body.credentialId,
      deviceLabel: body.deviceLabel || 'Smartphone Platform Biometric',
      isActive: true,
      createdAt: new Date(),
    };
    mem.push(cred);
    return { success: true, credential: cred };
  }

  async createWebAuthnAuthOptions(caller: JwtPayload) {
    const challenge = crypto.randomBytes(32).toString('base64url');
    this.challenges.set(`auth:${caller.tenantId}:${caller.sub}`, {
      challenge,
      expiresAt: Date.now() + 5 * 60 * 1000,
      targetUserId: caller.sub,
    });

    let allowCredentials: Array<{ id: string; type: 'public-key' }> = [];
    if (this.prisma.isConnected) {
      const creds = await this.prisma.biometricCredential.findMany({
        where: {
          tenantId: caller.tenantId,
          userId: caller.sub,
          type: 'WEBAUTHN_FINGERPRINT',
          isActive: true,
        },
        select: { credentialId: true },
      });
      allowCredentials = creds
        .filter((c) => c.credentialId)
        .map((c) => ({ id: c.credentialId!, type: 'public-key' }));
    } else {
      allowCredentials = this.getMemCreds(caller.tenantId)
        .filter((c) => c.userId === caller.sub && c.type === 'WEBAUTHN_FINGERPRINT' && c.credentialId)
        .map((c) => ({ id: c.credentialId, type: 'public-key' }));
    }

    return {
      challenge,
      allowCredentials,
      userVerification: 'required',
      timeout: 60000,
    };
  }

  async verifyWebAuthnAssertion(
    caller: JwtPayload,
    assertion: { credentialId: string; clientDataJSON?: string },
  ): Promise<boolean> {
    if (!assertion?.credentialId) return false;

    const challengeKey = `auth:${caller.tenantId}:${caller.sub}`;
    const stored = this.challenges.get(challengeKey);
    if (!stored || stored.expiresAt < Date.now()) {
      throw new BadRequestException('Fingerprint challenge expired. Please retry.');
    }

    if (assertion.clientDataJSON) {
      try {
        const decoded = JSON.parse(Buffer.from(assertion.clientDataJSON, 'base64url').toString('utf8'));
        if (decoded.challenge !== stored.challenge) {
          throw new BadRequestException('Fingerprint verification challenge mismatch.');
        }
      } catch (e: any) {
        if (e instanceof BadRequestException) throw e;
      }
    }
    this.challenges.delete(challengeKey);

    if (this.prisma.isConnected) {
      const cred = await this.prisma.biometricCredential.findFirst({
        where: {
          tenantId: caller.tenantId,
          userId: caller.sub,
          credentialId: assertion.credentialId,
          isActive: true,
        },
      });
      if (!cred) return false;
      await this.prisma.biometricCredential.update({
        where: { id: cred.id },
        data: { counter: cred.counter + 1 },
      });
      return true;
    }

    return this.getMemCreds(caller.tenantId).some(
      (c) => c.userId === caller.sub && c.credentialId === assertion.credentialId,
    );
  }

  // ============================================================================
  // 2. MOBILE FRONT CAMERA FACE DATA ENROLLMENT & VERIFICATION
  // ============================================================================

  async enrollFaceData(
    caller: JwtPayload,
    body: {
      targetUserId?: string;
      faceDescriptor: number[];
      faceSnapshot?: string;
      deviceLabel?: string;
    },
  ) {
    const resolvedUserId = this.resolveTargetUser(caller, body.targetUserId);

    if (!Array.isArray(body.faceDescriptor) || body.faceDescriptor.length < 16) {
      throw new BadRequestException('Valid facial vector descriptor from camera is required.');
    }

    if (this.prisma.isConnected) {
      const targetUser = await this.prisma.user.findFirst({
        where: { id: resolvedUserId, tenantId: caller.tenantId },
      });
      if (!targetUser) throw new NotFoundException('User not found in your tenant.');
    }

    const employeeId = await this.findEmployeeForUser(caller.tenantId, resolvedUserId);

    if (this.prisma.isConnected) {
      // Deactivate previous face enrollments for clean single active face template
      await this.prisma.biometricCredential.updateMany({
        where: { tenantId: caller.tenantId, userId: resolvedUserId, type: 'FACE_CAMERA' },
        data: { isActive: false },
      });

      const cred = await this.prisma.biometricCredential.create({
        data: {
          tenantId: caller.tenantId,
          userId: resolvedUserId,
          employeeId,
          type: 'FACE_CAMERA',
          faceDescriptor: body.faceDescriptor,
          faceSnapshot: body.faceSnapshot ? body.faceSnapshot.slice(0, 120000) : null,
          deviceLabel: body.deviceLabel || 'Mobile Front Camera',
          isActive: true,
        },
      });
      return { success: true, credential: { id: cred.id, type: cred.type, deviceLabel: cred.deviceLabel } };
    }

    const mem = this.getMemCreds(caller.tenantId).filter(
      (c) => !(c.userId === resolvedUserId && c.type === 'FACE_CAMERA'),
    );
    const cred = {
      id: `face-${Date.now()}`,
      tenantId: caller.tenantId,
      userId: resolvedUserId,
      employeeId,
      type: 'FACE_CAMERA',
      faceDescriptor: body.faceDescriptor,
      faceSnapshot: body.faceSnapshot,
      deviceLabel: body.deviceLabel || 'Mobile Front Camera',
      isActive: true,
      createdAt: new Date(),
    };
    mem.push(cred);
    this.memoryCredentials.set(caller.tenantId, mem);
    return { success: true, credential: { id: cred.id, type: cred.type, deviceLabel: cred.deviceLabel } };
  }

  async verifyFaceDescriptor(
    caller: JwtPayload,
    liveDescriptor: number[],
  ): Promise<{ matched: boolean; score: number }> {
    if (!Array.isArray(liveDescriptor) || liveDescriptor.length < 16) {
      return { matched: false, score: 0 };
    }

    let enrolled: any = null;
    if (this.prisma.isConnected) {
      enrolled = await this.prisma.biometricCredential.findFirst({
        where: {
          tenantId: caller.tenantId,
          userId: caller.sub,
          type: 'FACE_CAMERA',
          isActive: true,
        },
        orderBy: { createdAt: 'desc' },
      });
    } else {
      enrolled = this.getMemCreds(caller.tenantId).find(
        (c) => c.userId === caller.sub && c.type === 'FACE_CAMERA' && c.isActive,
      );
    }

    if (!enrolled || !Array.isArray(enrolled.faceDescriptor)) {
      throw new BadRequestException('No Face Camera enrollment found for your account. Please enroll your face first.');
    }

    const score = this.cosineSimilarity(liveDescriptor, enrolled.faceDescriptor as number[]);
    this.logger.log(`Face verification score for user ${caller.sub}: ${score.toFixed(4)}`);
    return { matched: score >= 0.78, score: Math.round(score * 1000) / 1000 };
  }

  async getStatus(caller: JwtPayload, requestedUserId?: string) {
    const resolvedUserId = this.resolveTargetUser(caller, requestedUserId);

    let creds: any[] = [];
    if (this.prisma.isConnected) {
      creds = await this.prisma.biometricCredential.findMany({
        where: { tenantId: caller.tenantId, userId: resolvedUserId, isActive: true },
        select: { id: true, type: true, deviceLabel: true, createdAt: true, faceSnapshot: true },
      });
    } else {
      creds = this.getMemCreds(caller.tenantId).filter(
        (c) => c.userId === resolvedUserId && c.isActive,
      );
    }

    return {
      userId: resolvedUserId,
      fingerprintEnrolled: creds.some((c) => c.type === 'WEBAUTHN_FINGERPRINT'),
      faceEnrolled: creds.some((c) => c.type === 'FACE_CAMERA'),
      credentials: creds.map((c) => ({
        id: c.id,
        type: c.type,
        deviceLabel: c.deviceLabel,
        hasSnapshot: !!c.faceSnapshot,
        createdAt: c.createdAt,
      })),
    };
  }

  private cosineSimilarity(a: number[], b: number[]): number {
    const len = Math.min(a.length, b.length);
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < len; i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }
}
