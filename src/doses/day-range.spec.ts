import { dayRange } from './day-range';

describe('dayRange', () => {
  const rango = (now: string, timeZone: string) => {
    const { date, start, end } = dayRange(new Date(now), timeZone);
    return [date, start.toISOString(), end.toISOString()];
  };

  it.each([
    [
      'de noche en Colombia sigue siendo el mismo día aunque en UTC ya cambió',
      '2026-11-28T01:00:00Z',
      'America/Bogota',
      ['2026-11-27', '2026-11-27T05:00:00.000Z', '2026-11-28T05:00:00.000Z'],
    ],
    [
      'el día empieza exactamente a la medianoche local',
      '2026-11-27T05:00:00.000Z',
      'America/Bogota',
      ['2026-11-27', '2026-11-27T05:00:00.000Z', '2026-11-28T05:00:00.000Z'],
    ],
    [
      'un milisegundo antes todavía es el día anterior',
      '2026-11-27T04:59:59.999Z',
      'America/Bogota',
      ['2026-11-26', '2026-11-26T05:00:00.000Z', '2026-11-27T05:00:00.000Z'],
    ],
    [
      'zona adelantada a UTC con media hora',
      '2026-12-31T20:00:00Z',
      'Asia/Kolkata',
      ['2027-01-01', '2026-12-31T18:30:00.000Z', '2027-01-01T18:30:00.000Z'],
    ],
    [
      'día de 23 horas por cambio de horario',
      '2026-03-08T12:00:00Z',
      'America/New_York',
      ['2026-03-08', '2026-03-08T05:00:00.000Z', '2026-03-09T04:00:00.000Z'],
    ],
    [
      'día sin medianoche por cambio de horario',
      '2026-09-06T12:00:00Z',
      'America/Santiago',
      ['2026-09-06', '2026-09-06T04:00:00.000Z', '2026-09-07T03:00:00.000Z'],
    ],
  ])('%s', (_caso, now, timeZone, esperado) => {
    expect(rango(now, timeZone)).toEqual(esperado);
  });
});
