import {
  BadRequestException,
  Injectable,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DoseStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateScanDto } from './dto/create-scan.dto';
import {
  ScanDuplicateResponseDto,
  ScanSuccessResponseDto,
} from './dto/scan-response.dto';

// Ventana en la que un segundo escaneo se considera duplicado (RN-01)
const DUPLICATE_WINDOW_MS = 60000;
// Tolerancia por diferencia de reloj entre el celular y el servidor
const CLOCK_SKEW_MS = 5000;

@Injectable()
export class DosesService {
  private readonly logger = new Logger(DosesService.name);

  constructor(private readonly prisma: PrismaService) {}

  async scanDose(
    userId: string,
    createScanDto: CreateScanDto,
  ): Promise<ScanSuccessResponseDto> {
    const { nfcTagId, medicationName, clientTimestamp } = createScanDto;

    // Escaneo hecho sin conexión: se conserva la hora real del dispositivo (RN-03)
    const eventTime = clientTimestamp ? new Date(clientTimestamp) : undefined;

    if (eventTime && eventTime.getTime() > Date.now() + CLOCK_SKEW_MS) {
      throw new BadRequestException({
        status: 'INVALID_CLIENT_TIMESTAMP',
        message: 'clientTimestamp no puede ser una fecha futura.',
      });
    }

    try {
      // 1. Ventana de duplicado: 60 segundos. Sin clientTimestamp es "el último
      //    minuto"; con clientTimestamp es 60 s alrededor de la hora del escaneo.
      const timestampFilter = eventTime
        ? {
            gte: new Date(eventTime.getTime() - DUPLICATE_WINDOW_MS),
            lte: new Date(eventTime.getTime() + DUPLICATE_WINDOW_MS),
          }
        : { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) };

      // 2. Buscamos en la BD si existe una toma dentro de esa ventana. Se ignoran
      //    los registros DUPLICATE_WARNING: son intentos rechazados, no tomas, y
      //    si contaran prolongarían la ventana de forma indefinida.
      const recentDose = await this.prisma.doseLog.findFirst({
        where: {
          userId,
          nfcTagId,
          medicationName,
          status: { not: DoseStatus.DUPLICATE_WARNING },
          timestamp: timestampFilter,
        },
        // La más reciente: su hora es la que se informa en el 409
        orderBy: { timestamp: 'desc' },
      });

      // 3. Si encuentra una toma reciente: se deja constancia del intento
      //    (SCRUM-24) y se responde 409. La toma original no se modifica.
      if (recentDose) {
        await this.registerDuplicateAttempt({
          userId,
          nfcTagId,
          medicationName,
          eventTime,
        });
        const conflict: ScanDuplicateResponseDto = {
          status: 'DUPLICATE_WARNING',
          message:
            'Advertencia: Escaneo duplicado detectado en menos de 1 minuto',
          alertLevel: 'RED',
          lastDoseTimestamp: recentDose.timestamp,
          medicationName: recentDose.medicationName,
        };
        throw new HttpException(conflict, HttpStatus.CONFLICT);
      }

      // 4. Si pasa la validación (no hay duplicados), creamos el nuevo registro
      const dose = await this.prisma.doseLog.create({
        data: {
          userId,
          nfcTagId,
          medicationName,
          ...(eventTime && { timestamp: eventTime }),
        },
      });

      // Campos explícitos: un cambio en la tabla no altera la respuesta
      return {
        id: dose.id,
        status: dose.status,
        timestamp: dose.timestamp,
        medicationName: dose.medicationName,
        nfcTagId: dose.nfcTagId,
        userId: dose.userId,
      };
    } catch (error: any) {
      if (error instanceof HttpException) {
        throw error;
      }

      // Si el error es violación de clave foránea P2003 (el usuario no existe en la tabla User), se rechaza el registro
      if (error?.code === 'P2003') {
        throw new NotFoundException({
          status: 'USER_NOT_FOUND',
          message: `El usuario "${userId}" no existe.`,
        });
      }

      this.logger.error('Error al procesar el escaneo:', error);
      throw error;
    }
  }

  // Guarda el intento duplicado con estado DUPLICATE_WARNING para poder medir
  // cuánto se intenta sobremedicar. Si falla, no debe ocultar el 409 al usuario.
  private async registerDuplicateAttempt(attempt: {
    userId: string;
    nfcTagId: string;
    medicationName: string;
    eventTime?: Date;
  }) {
    const { userId, nfcTagId, medicationName, eventTime } = attempt;
    try {
      await this.prisma.doseLog.create({
        data: {
          userId,
          nfcTagId,
          medicationName,
          status: DoseStatus.DUPLICATE_WARNING,
          ...(eventTime && { timestamp: eventTime }),
        },
      });
    } catch (error) {
      this.logger.error('No se pudo registrar el intento duplicado:', error);
    }
  }
}
