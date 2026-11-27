const HOUR_MS = 60 * 60 * 1000;

// Fecha de calendario (YYYY-MM-DD) que marca un instante en una zona horaria
function localDate(instant: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

// Primer instante de un día en la zona horaria. Se busca por bisección, así
// funciona también en los días con cambio de horario (incluso si no hay 00:00).
function startOfDay(date: string, timeZone: string): Date {
  const utcMidnight = Date.parse(`${date}T00:00:00Z`);
  // Ninguna zona se aleja de UTC más de 14 horas
  let before = utcMidnight - 36 * HOUR_MS;
  let from = utcMidnight + 36 * HOUR_MS;
  while (from - before > 1) {
    const middle = Math.floor((before + from) / 2);
    if (localDate(middle, timeZone) < date) {
      before = middle;
    } else {
      from = middle;
    }
  }
  return new Date(from);
}

// El día que contiene `now`: desde `start` (incluido) hasta `end` (excluido)
export function dayRange(now: Date, timeZone: string) {
  const date = localDate(now.getTime(), timeZone);
  const nextDate = new Date(Date.parse(`${date}T00:00:00Z`) + 24 * HOUR_MS)
    .toISOString()
    .slice(0, 10);
  return {
    date,
    start: startOfDay(date, timeZone),
    end: startOfDay(nextDate, timeZone),
  };
}
