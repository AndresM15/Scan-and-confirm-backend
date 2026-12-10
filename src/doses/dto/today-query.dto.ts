import { IsOptional, IsTimeZone } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export const DEFAULT_TIME_ZONE = 'America/Bogota';

export class TodayQueryDto {
  @ApiPropertyOptional({
    description:
      'Zona horaria IANA del usuario; define cuándo empieza y termina "hoy".',
    default: DEFAULT_TIME_ZONE,
    example: DEFAULT_TIME_ZONE,
  })
  @IsOptional()
  @IsTimeZone({
    message: 'timeZone debe ser una zona horaria válida, p. ej. America/Bogota',
  })
  timeZone?: string;
}
