import {
  Controller,
  Post,
  Body,
  UploadedFile,
  UseInterceptors,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ImportsService } from './imports.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtPayload } from '@zuno/shared-types';

@Controller('imports')
export class ImportsController {
  constructor(private readonly importsService: ImportsService) {}

  @Post('excel')
  @UseInterceptors(FileInterceptor('file'))
  async uploadExcel(
    @CurrentUser() user: JwtPayload,
    @UploadedFile() file: Express.Multer.File,
    @Body('targetType') targetType: 'employees' | 'inventory' | 'payroll_bonus' = 'employees',
    @Body('previewOnly') previewOnly?: string,
  ) {
    if (!file || !file.buffer) {
      throw new BadRequestException('Please upload a valid .xlsx, .xls, or .csv file.');
    }
    return this.importsService.importExcel(
      user,
      file.buffer,
      file.originalname,
      targetType,
      previewOnly === 'true',
    );
  }

  @Post('resume')
  @UseInterceptors(FileInterceptor('file'))
  async uploadResume(
    @CurrentUser() user: JwtPayload,
    @UploadedFile() file: Express.Multer.File,
    @Body('rawText') rawText?: string,
    @Body('autoSave') autoSave?: string,
    @Body('salaryOverride') salaryOverride?: string,
    @Body('departmentOverride') departmentOverride?: string,
  ) {
    return this.importsService.parseAndOnboardResume(user, {
      fileBuffer: file?.buffer,
      fileName: file?.originalname,
      mimeType: file?.mimetype,
      rawText,
      autoSave: autoSave === 'true',
      salaryOverride: salaryOverride ? Number(salaryOverride) : undefined,
      departmentOverride,
    });
  }
}
