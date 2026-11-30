import { Controller, Post, Get, Body, Query } from '@nestjs/common';
import { BiometricsService } from './biometrics.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtPayload } from '@zuno/shared-types';

@Controller('biometrics')
export class BiometricsController {
  constructor(private readonly biometricsService: BiometricsService) {}

  @Get('status')
  async getStatus(@CurrentUser() user: JwtPayload, @Query('userId') userId?: string) {
    return this.biometricsService.getStatus(user, userId);
  }

  @Post('webauthn/register-options')
  async registerOptions(@CurrentUser() user: JwtPayload, @Body('targetUserId') targetUserId?: string) {
    return this.biometricsService.createWebAuthnRegistrationOptions(user, targetUserId);
  }

  @Post('webauthn/register-verify')
  async registerVerify(@CurrentUser() user: JwtPayload, @Body() body: any) {
    return this.biometricsService.verifyWebAuthnRegistration(user, body);
  }

  @Post('webauthn/auth-options')
  async authOptions(@CurrentUser() user: JwtPayload) {
    return this.biometricsService.createWebAuthnAuthOptions(user);
  }

  @Post('face/enroll')
  async enrollFace(@CurrentUser() user: JwtPayload, @Body() body: any) {
    return this.biometricsService.enrollFaceData(user, body);
  }

  @Post('face/verify')
  async verifyFace(@CurrentUser() user: JwtPayload, @Body('faceDescriptor') faceDescriptor: number[]) {
    return this.biometricsService.verifyFaceDescriptor(user, faceDescriptor);
  }
}
