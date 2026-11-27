import { ApiProperty } from '@nestjs/swagger';
import { DoseStatus } from '@prisma/client';

// Formato de GET /doses/today: el "Estado del día" (SCRUM-26)

export class TodayDoseDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Hora de la toma (ISO 8601, UTC).',
    example: '2026-11-27T13:00:00.000Z',
  })
  timestamp: Date;

  @ApiProperty({
    enum: [DoseStatus.TAKEN, DoseStatus.MANUAL],
    example: DoseStatus.TAKEN,
  })
  status: DoseStatus;
}

export class TodayMedicationDto {
  @ApiProperty({ example: 'Ibuprofeno' })
  medicationName: string;

  @ApiProperty({ description: 'Veces que se tomó hoy.', example: 1 })
  count: number;

  @ApiProperty({
    type: [TodayDoseDto],
    description: 'Detalle, de la más antigua a la más reciente.',
  })
  doses: TodayDoseDto[];
}

export class TodayResponseDto {
  @ApiProperty({
    description: 'Día consultado, en la zona horaria indicada.',
    example: '2026-11-27',
  })
  date: string;

  @ApiProperty({ example: 'America/Bogota' })
  timeZone: string;

  @ApiProperty({
    type: [TodayMedicationDto],
    description: 'Vacío si hoy no hay tomas.',
  })
  medications: TodayMedicationDto[];
}
