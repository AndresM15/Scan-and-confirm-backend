import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
  Get,
  Query,
} from '@nestjs/common';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../auth/current-user.decorator';
import {
  ApiBearerAuth,
  ApiTags,
  ApiOperation,
  ApiResponse,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DosesService } from './doses.service';
import { CreateScanDto } from './dto/create-scan.dto';
import {
  ScanDuplicateResponseDto,
  ScanSuccessResponseDto,
} from './dto/scan-response.dto';
import { LastDoseResponseDto } from './dto/last-dose-response.dto';
import { TodayQueryDto } from './dto/today-query.dto';
import { TodayResponseDto } from './dto/today-response.dto';

@ApiTags('doses')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('doses')
export class DosesController {
  constructor(private readonly dosesService: DosesService) {}

  @Post('scan')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registra el escaneo NFC de un medicamento' })
  @ApiResponse({
    status: 201,
    description: 'Dosis registrada exitosamente.',
    type: ScanSuccessResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'No autenticado: falta o es inválido el JWT.',
  })
  @ApiResponse({
    status: 400,
    description:
      'Payload inválido o incompleto (p. ej. falta nfcTagId) o clientTimestamp futuro.',
  })
  @ApiResponse({
    status: 404,
    description: 'USER_NOT_FOUND: El usuario no existe.',
  })
  @ApiResponse({
    status: 422,
    description:
      'CLIENT_EVENT_ID_REUSED: el clientEventId ya se usó en un escaneo con otros datos.',
  })
  @ApiResponse({
    status: 409,
    type: ScanDuplicateResponseDto,
    description:
      'DUPLICATE_WARNING: Dosis doble detectada en < 1 minuto. El intento se registra con estado DUPLICATE_WARNING y la toma original no se modifica.',
  })
  async scanDose(
    @CurrentUser() user: AuthenticatedUser,
    @Body() createScanDto: CreateScanDto,
  ) {
    // El dueño de la dosis sale siempre del token, nunca del body
    return this.dosesService.scanDose(user.id, createScanDto);
  }

  @Get('last')
  @ApiOperation({ summary: 'Última toma registrada del usuario' })
  @ApiResponse({
    status: 200,
    description:
      'Medicamento y hora de la toma más reciente. No considera intentos DUPLICATE_WARNING.',
    type: LastDoseResponseDto,
  })
  @ApiResponse({ status: 401, description: 'No autenticado: falta o es inválido el JWT.' })
  @ApiResponse({ status: 404, description: 'NO_DOSES: el usuario no tiene tomas.' })
  async getLast(@CurrentUser() user: AuthenticatedUser) {
    return this.dosesService.getLast(user.id);
  }

  @Get('today')
  @ApiOperation({ summary: 'Estado del día: tomas de hoy por medicamento' })
  @ApiResponse({
    status: 200,
    description:
      'Veces que se tomó hoy cada medicamento y sus horas. No incluye intentos DUPLICATE_WARNING.',
    type: TodayResponseDto,
  })
  @ApiResponse({ status: 400, description: 'timeZone no es una zona válida.' })
  @ApiResponse({ status: 401, description: 'No autenticado: falta o es inválido el JWT.' })
  async getToday(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: TodayQueryDto,
  ) {
    return this.dosesService.getToday(user.id, query.timeZone);
  }
}
