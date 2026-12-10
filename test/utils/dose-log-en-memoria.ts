// Tabla DoseLog en memoria para las pruebas e2e: se comporta como la base
// (guarda registros, filtra por usuario, tag, medicamento, estado y ventana de
// tiempo, y rechaza usuarios inexistentes con P2003) para no necesitar PostgreSQL.

export type DoseRecord = {
  id: string;
  userId: string;
  nfcTagId: string;
  medicationName: string;
  timestamp: Date;
  status: string;
};

type DoseWhere = {
  userId?: string;
  nfcTagId?: string;
  medicationName?: string;
  status?: { not?: string };
  timestamp?: { gte?: Date; lte?: Date };
};

export const USUARIO_EXISTENTE = '00000000-0000-4000-8000-000000000001';

export function crearDoseLogEnMemoria(usuarios: string[]) {
  const registros: DoseRecord[] = [];
  let secuencia = 0;

  const cumple = (r: DoseRecord, where: DoseWhere = {}) =>
    (where.userId === undefined || r.userId === where.userId) &&
    (where.nfcTagId === undefined || r.nfcTagId === where.nfcTagId) &&
    (where.medicationName === undefined ||
      r.medicationName === where.medicationName) &&
    (where.status?.not === undefined || r.status !== where.status.not) &&
    (where.timestamp?.gte === undefined ||
      r.timestamp >= where.timestamp.gte) &&
    (where.timestamp?.lte === undefined || r.timestamp <= where.timestamp.lte);

  return {
    registros,
    findFirst: jest.fn(async ({ where }: { where?: DoseWhere } = {}) => {
      return registros.find((r) => cumple(r, where)) ?? null;
    }),
    create: jest.fn(
      async ({ data }: { data: Partial<DoseRecord> & { userId: string } }) => {
        // Igual que PostgreSQL: la llave foránea a User falla con P2003
        if (!usuarios.includes(data.userId)) {
          throw Object.assign(new Error('Foreign key constraint failed'), {
            code: 'P2003',
          });
        }
        secuencia += 1;
        const registro: DoseRecord = {
          id: `dose-${secuencia}`,
          status: 'TAKEN',
          timestamp: new Date(),
          ...(data as Omit<DoseRecord, 'id' | 'status' | 'timestamp'>),
        };
        registros.push(registro);
        return registro;
      },
    ),
  };
}
