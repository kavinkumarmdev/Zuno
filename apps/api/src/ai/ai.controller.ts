import {
  Controller,
  Post,
  Get,
  Delete,
  Body,
  Param,
  ForbiddenException,
} from '@nestjs/common';
import { IsString, IsNotEmpty, IsOptional, IsObject, IsArray } from 'class-validator';
import { AiService } from './ai.service';
import { AiTrainerService } from './ai-trainer.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtPayload } from '@zuno/shared-types';

export class ChatMessageDto {
  @IsString()
  @IsNotEmpty({ message: 'Please enter a message or question for Zuno AI.' })
  message!: string;

  @IsOptional()
  @IsString()
  conversationId?: string;
}

export class CreateTrainingExampleDto {
  @IsString()
  @IsNotEmpty({ message: 'Please provide an example user phrase or question.' })
  userPrompt!: string;

  @IsString()
  @IsNotEmpty({ message: 'Please select a target ERP intent or custom_qa.' })
  intent!: string;

  @IsOptional()
  @IsObject()
  defaultArgs?: Record<string, any>;

  @IsOptional()
  @IsString()
  customReply?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  keywords?: string[];
}

export class TestModelDto {
  @IsOptional()
  @IsString()
  prompt?: string;
}

@Controller('ai')
export class AiController {
  constructor(
    private readonly aiService: AiService,
    private readonly trainerService: AiTrainerService,
  ) {}

  private assertTrainerPrivilege(user: JwtPayload) {
    if (user.userType === 'EMPLOYEE') {
      throw new ForbiddenException(
        'Only workspace Admins, Owners, or Department Managers can view or train the AI model.',
      );
    }
  }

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

  @Get('training/intents')
  getTrainableIntents() {
    return this.trainerService.getSupportedIntents();
  }

  @Get('training')
  async listTrainingExamples(@CurrentUser() user: JwtPayload) {
    this.assertTrainerPrivilege(user);
    const [examples, stats] = await Promise.all([
      this.trainerService.listExamples(user.tenantId),
      this.trainerService.getModelStats(user.tenantId),
    ]);
    return { examples, stats };
  }

  @Post('training')
  async addTrainingExample(
    @Body() dto: CreateTrainingExampleDto,
    @CurrentUser() user: JwtPayload,
  ) {
    this.assertTrainerPrivilege(user);
    return this.trainerService.addExample(user, dto);
  }

  @Post('training/retrain')
  async retrainModel(@CurrentUser() user: JwtPayload) {
    this.assertTrainerPrivilege(user);
    return this.trainerService.trainTenantModel(user.tenantId);
  }

  @Post('training/test')
  async testTrainedModel(@Body() dto: TestModelDto, @CurrentUser() user: JwtPayload) {
    this.assertTrainerPrivilege(user);
    return this.trainerService.testModel(user.tenantId, dto.prompt);
  }

  @Get('training/export-jsonl')
  async exportTrainingJsonl(@CurrentUser() user: JwtPayload) {
    this.assertTrainerPrivilege(user);
    return this.trainerService.exportJsonl(user.tenantId);
  }

  @Delete('training/:id')
  async deleteTrainingExample(@Param('id') id: string, @CurrentUser() user: JwtPayload) {
    this.assertTrainerPrivilege(user);
    return this.trainerService.deleteExample(user.tenantId, id);
  }
}
