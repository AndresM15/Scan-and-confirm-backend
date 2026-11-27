import {
  BadRequestException,
  Injectable,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DoseLog, DoseStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { dayRange } from './day-range';
import { LastDoseResponseDto } from './dto/last-dose-response.dto';
import { CreateScanDto } from './dto/create-scan.dto';
import {
  ScanDuplicateResponseDto,
  ScanSuccessResponseDto,
} from './dto/scan-response.dto';
import { DEFAULT_TIME_ZONE } from './dto/today-query.dto';
import { TodayMedicationDto, TodayResponseDto } from './dto/today-response.dto';

// Ventana en la que un segundo escaneo se considera duplicado (RN-01)
const DUPLICATE_WINDOW_MS = 60000;
// Tolerancia por diferencia de reloj entre el celular y el servidor
const CLOCK_SKEW_MS = 5000;

interface ScanData {
  userId: string;
  nfcTagId: string;
  medicationName: string;
  clientEventId?: string;
  eventTime?: Date;
}

// Lo que decidió la transacción sobre un escaneo
type ScanOutcome =
  | { kind: 'saved'; dose: DoseLog }
  | { kind: 'duplicate'; validDose: DoseLog; alreadyRecorded: boolean };

@Injectable()
export class DosesService {
  private readonly logger = new Logger(DosesService.name);

  constructor(private readonly prisma: PrismaService) {}

  async scanDose(
    userId: string,
    createScanDto: CreateScanDto,
  ): Promise<ScanSuccessResponseDto> {
    const { nfcTagId, medicationName, clientTimestamp, clientEventId } =
      createScanDto;

    // Escaneo hecho sin conexión: se conserva la hora real del dispositivo (RN-03)
    const eventTime = clientTimestamp ? new Date(clientTimestamp) : undefined;

    if (eventTime && eventTime.getTime() > Date.now() + CLOCK_SKEW_MS) {
      throw new BadRequestException({
        status: 'INVALID_CLIENT_TIMESTAMP',
        message: 'clientTimestamp no puede ser una fecha futura.',
      });
    }

    const scan: ScanData = {
      userId,
      nfcTagId,
      medicationName,
      clientEventId,
      eventTime,
    };

    try {
      const outcome = await this.prisma.$transaction(async (tx) => {
        // Los escaneos de un mismo usuario se procesan de uno en uno: sin este
        // bloqueo, dos envíos simultáneos podrían guardarse ambos como toma
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;
        return this.resolveScan(tx, scan);
      });

      if (outcome.kind === 'duplicate') {
        // Se registra fuera de la transacción: si fallara dentro, la anularía
        if (!outcome.alreadyRecorded) {
          await this.registerDuplicateAttempt(scan);
        }
        const conflict: ScanDuplicateResponseDto = {
          status: 'DUPLICATE_WARNING',
          message:
            'Advertencia: Escaneo duplicado detectado en menos de 1 minuto',
          alertLevel: 'RED',
          lastDoseTimestamp: outcome.validDose.timestamp,
          medicationName: outcome.validDose.medicationName,
        };
        throw new HttpException(conflict, HttpStatus.CONFLICT);
      }

      // Campos explícitos: un cambio en la tabla no altera la respuesta
      const { dose } = outcome;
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

  // La toma más reciente según la hora en que se hizo, no la de llegada al
  // servidor: un escaneo offline puede sincronizarse tarde
  async getLast(userId: string): Promise<LastDoseResponseDto> {
    const dose = await this.prisma.doseLog.findFirst({
      where: {
        userId,
        // Los intentos rechazados no son tomas
        status: { not: DoseStatus.DUPLICATE_WARNING },
      },
      orderBy: { timestamp: 'desc' },
      select: { medicationName: true, timestamp: true, status: true },
    });

    if (!dose) {
      throw new NotFoundException({
        status: 'NO_DOSES',
        message: 'Todavía no hay dosis registradas.',
      });
    }

    return dose;
  }

  // Estado del día: cuántas veces se tomó hoy cada medicamento y a qué horas
  async getToday(
    userId: string,
    timeZone: string = DEFAULT_TIME_ZONE,
  ): Promise<TodayResponseDto> {
    const { date, start, end } = dayRange(new Date(Date.now()), timeZone);

    const doses = await this.prisma.doseLog.findMany({
      where: {
        userId,
        // Los intentos rechazados no son tomas
        status: { not: DoseStatus.DUPLICATE_WARNING },
        timestamp: { gte: start, lt: end },
      },
      orderBy: { timestamp: 'asc' },
      select: { medicationName: true, timestamp: true, status: true },
    });

    // Los medicamentos quedan en el orden de su primera toma del día
    const medications = new Map<string, TodayMedicationDto>();
    for (const { medicationName, timestamp, status } of doses) {
      const medication = medications.get(medicationName) ?? {
        medicationName,
        count: 0,
        doses: [],
      };
      medication.doses.push({ timestamp, status });
      medication.count = medication.doses.length;
      medications.set(medicationName, medication);
    }

    return { date, timeZone, medications: [...medications.values()] };
  }

  private async resolveScan(
    tx: Prisma.TransactionClient,
    scan: ScanData,
  ): Promise<ScanOutcome> {
    const { userId, nfcTagId, medicationName, clientEventId, eventTime } = scan;

    // 1. Reenvío de un escaneo ya recibido: se repite el resultado original
    if (clientEventId) {
      const previous = await tx.doseLog.findUnique({
        where: { userId_clientEventId: { userId, clientEventId } },
      });
      if (previous) {
        return this.replayScan(tx, scan, previous);
      }
    }

    // 2. ¿Hay una toma dentro de la ventana de 60 segundos? Sin clientTimestamp es
    //    "el último minuto"; con él, 60 s alrededor de la hora del escaneo.
    const validDose = await this.findValidDose(
      tx,
      scan,
      eventTime
        ? this.windowAround(eventTime)
        : { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
    );
    if (validDose) {
      return { kind: 'duplicate', validDose, alreadyRecorded: false };
    }

    // 3. No hay duplicados: se crea el registro
    const dose = await tx.doseLog.create({
      data: {
        userId,
        nfcTagId,
        medicationName,
        ...(clientEventId && { clientEventId }),
        ...(eventTime && { timestamp: eventTime }),
      },
    });
    return { kind: 'saved', dose };
  }

  private async replayScan(
    tx: Prisma.TransactionClient,
    scan: ScanData,
    previous: DoseLog,
  ): Promise<ScanOutcome> {
    const isSameScan =
      previous.nfcTagId === scan.nfcTagId &&
      previous.medicationName === scan.medicationName &&
      (!scan.eventTime ||
        previous.timestamp.getTime() === scan.eventTime.getTime());

    if (!isSameScan) {
      throw new UnprocessableEntityException({
        status: 'CLIENT_EVENT_ID_REUSED',
        message: 'clientEventId ya se usó en un escaneo con otros datos.',
      });
    }

    if (previous.status !== DoseStatus.DUPLICATE_WARNING) {
      return { kind: 'saved', dose: previous };
    }

    // Fue un duplicado: se busca la toma que lo provocó
    const validDose = await this.findValidDose(
      tx,
      scan,
      this.windowAround(previous.timestamp),
    );
    return {
      kind: 'duplicate',
      validDose: validDose ?? previous,
      alreadyRecorded: true,
    };
  }

  private windowAround(time: Date) {
    return {
      gte: new Date(time.getTime() - DUPLICATE_WINDOW_MS),
      lte: new Date(time.getTime() + DUPLICATE_WINDOW_MS),
    };
  }

  // La toma más reciente de la ventana. Se ignoran los registros
  // DUPLICATE_WARNING: son intentos rechazados, no tomas, y si contaran
  // prolongarían la ventana de forma indefinida.
  private findValidDose(
    tx: Prisma.TransactionClient,
    { userId, nfcTagId, medicationName }: ScanData,
    timestamp: { gte: Date; lte?: Date },
  ) {
    return tx.doseLog.findFirst({
      where: {
        userId,
        nfcTagId,
        medicationName,
        status: { not: DoseStatus.DUPLICATE_WARNING },
        timestamp,
      },
      // La más reciente: su hora es la que se informa en el 409
      orderBy: { timestamp: 'desc' },
    });
  }

  // Guarda el intento duplicado con estado DUPLICATE_WARNING para poder medir
  // cuánto se intenta sobremedicar. Si falla, no debe ocultar el 409 al usuario.
  private async registerDuplicateAttempt(scan: ScanData) {
    const { userId, nfcTagId, medicationName, clientEventId, eventTime } = scan;
    try {
      await this.prisma.doseLog.create({
        data: {
          userId,
          nfcTagId,
          medicationName,
          status: DoseStatus.DUPLICATE_WARNING,
          ...(clientEventId && { clientEventId }),
          ...(eventTime && { timestamp: eventTime }),
        },
      });
    } catch (error) {
      this.logger.error('No se pudo registrar el intento duplicado:', error);
    }
  }
}
