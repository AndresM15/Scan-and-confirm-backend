import { Transform } from 'class-transformer';

// `A@x.com ` y `a@x.com` son la misma cuenta
export const NormalizeEmail = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  );
