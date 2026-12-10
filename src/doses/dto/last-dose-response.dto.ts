import { ApiProperty } from '@nestjs/swagger';
import { DoseStatus } from '@prisma/client';

// Formato de GET /doses/last: pantalla "Dosis tomada" (SCRUM-21)
export class LastDoseResponseDto {
  @ApiProperty({ example: 'Ibuprofeno' })
  medicationName: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Hora exacta de la toma (ISO 8601, UTC).',
    example: '2026-11-27T13:00:00.000Z',
  })
  timestamp: Date;

  @ApiProperty({
    enum: [DoseStatus.TAKEN, DoseStatus.MANUAL],
    example: DoseStatus.TAKEN,
  })
  status: DoseStatus;
}
