import { ApiProperty } from '@nestjs/swagger';
import { DoseStatus } from '@prisma/client';

// Formato acordado con la app móvil para POST /doses/scan (SCRUM-25)

export class ScanSuccessResponseDto {
  @ApiProperty({ example: '10000000-0000-4000-8000-000000000001' })
  id: string;

  @ApiProperty({ enum: DoseStatus, example: DoseStatus.TAKEN })
  status: DoseStatus;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Hora de la toma (ISO 8601, UTC).',
    example: '2026-11-27T13:00:00.000Z',
  })
  timestamp: Date;

  @ApiProperty({ example: 'Ibuprofeno' })
  medicationName: string;

  @ApiProperty({ example: 'nfc-tag-001' })
  nfcTagId: string;

  @ApiProperty({ example: '00000000-0000-4000-8000-000000000001' })
  userId: string;
}

export class ScanDuplicateResponseDto {
  @ApiProperty({ enum: ['DUPLICATE_WARNING'] })
  status: 'DUPLICATE_WARNING';

  @ApiProperty({
    example: 'Advertencia: Escaneo duplicado detectado en menos de 1 minuto',
  })
  message: string;

  @ApiProperty({
    enum: ['RED'],
    description: 'La app debe mostrar la advertencia visual roja.',
  })
  alertLevel: 'RED';

  @ApiProperty({
    type: String,
    format: 'date-time',
    description:
      'Hora de la última toma válida que provocó el conflicto (ISO 8601, UTC). Nunca es la de un intento duplicado.',
    example: '2026-11-27T13:00:00.000Z',
  })
  lastDoseTimestamp: Date;

  @ApiProperty({ example: 'Ibuprofeno' })
  medicationName: string;
}
