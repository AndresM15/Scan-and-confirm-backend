import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsISO8601,
  IsUUID,
  Matches,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Fecha y hora completas con zona horaria: sin ella no se sabe cuándo fue la toma
const ISO_DATE_TIME_WITH_ZONE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-](0\d|1[0-4]):[0-5]\d)$/;
const INVALID_TIMESTAMP_MESSAGE =
  'clientTimestamp debe ser una fecha ISO 8601 completa y con zona horaria, p. ej. 2026-11-09T13:00:00Z';

export class CreateScanDto {
  @ApiProperty({
    description: 'ID del tag NFC escaneado',
    example: 'nfc-tag-789',
  })
  @IsString()
  @IsNotEmpty()
  nfcTagId: string;

  @ApiProperty({ description: 'Nombre del medicamento', example: 'Ibuprofeno' })
  @IsString()
  @IsNotEmpty()
  medicationName: string;

  @ApiPropertyOptional({
    description:
      'Fecha y hora real del escaneo en el dispositivo (ISO 8601 con zona horaria). Úsese al sincronizar escaneos hechos sin conexión; si se omite, el servidor usa la hora actual. No puede ser futura.',
    example: '2026-11-09T13:00:00.000Z',
  })
  @IsOptional()
  // strict rechaza fechas que no existen, como 2026-02-30
  @IsISO8601(
    { strict: true, strictSeparator: true },
    { message: INVALID_TIMESTAMP_MESSAGE },
  )
  @Matches(ISO_DATE_TIME_WITH_ZONE, { message: INVALID_TIMESTAMP_MESSAGE })
  clientTimestamp?: string;

  @ApiPropertyOptional({
    description:
      'UUID que la app genera una sola vez por escaneo y repite en cada reintento. Reenviarlo devuelve el resultado original sin guardar otro registro.',
    example: '3f2b8c1e-9a4d-4e6b-8f21-7c5d0a9b1e34',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  clientEventId?: string;
}
