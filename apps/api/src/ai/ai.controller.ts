import { Controller, Post, Get, Body } from '@nestjs/common';
import { AiService } from './ai.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtPayload } from '@zuno/shared-types';

export class ChatMessageDto {
  message!: string;
  conversationId?: string;
}

@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('chat')
  async handleChat(@Body() dto: ChatMessageDto, @CurrentUser() user: JwtPayload) {
    // STRICT SECURITY: tenantId, userId, employeeId, and role come ONLY from verified JWT!
    return this.aiService.processUserMessage(
      dto.message,
      dto.conversationId,
      user,
    );
  }

  @Get('actions')
  async getRecentActions(@CurrentUser() user: JwtPayload) {
    return this.aiService.getRecentActionLogs(user.tenantId, user.userType, user.sub);
  }

  @Get('config')
  async getConfig(@CurrentUser() user: JwtPayload) {
    return this.aiService.getConfig(user);
  }
}
