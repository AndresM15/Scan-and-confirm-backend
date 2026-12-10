import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';

// SCRUM-27: pruebas e2e de los flujos principales de POST /doses/scan
// (201 éxito, 400 payload inválido, 409 escaneo duplicado).
//
// La app completa (rutas, ValidationPipe, controlador y servicio) corre de
// verdad; solo se reemplaza Prisma por una tabla DoseLog en memoria que se
// comporta como la base: guarda los registros, filtra por usuario, tag,
// medicamento y ventana de tiempo, y rechaza usuarios inexistentes (P2003).
// Así `npm run test:e2e` no necesita PostgreSQL.

type DoseRecord = {
  id: string;
  userId: string;
  nfcTagId: string;
  medicationName: string;
  timestamp: Date;
  status: string;
  clientEventId?: string;
};

type DoseWhere = {
  userId?: string;
  nfcTagId?: string;
  medicationName?: string;
  status?: { not?: string };
  timestamp?: { gte?: Date; lte?: Date };
};

const USUARIO_EXISTENTE = '00000000-0000-4000-8000-000000000001';

function crearDoseLogEnMemoria(usuarios: string[]) {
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
    findUnique: jest.fn(
      async ({
        where,
      }: {
        where: {
          userId_clientEventId: { userId: string; clientEventId: string };
        };
      }) => {
        const { userId, clientEventId } = where.userId_clientEventId;
        return (
          registros.find(
            (r) => r.userId === userId && r.clientEventId === clientEventId,
          ) ?? null
        );
      },
    ),
    findFirst: jest.fn(
      async ({
        where,
        orderBy,
      }: { where?: DoseWhere; orderBy?: { timestamp?: 'desc' } } = {}) => {
        const hallados = registros.filter((r) => cumple(r, where));
        if (orderBy?.timestamp === 'desc') {
          hallados.sort(
            (a, b) => b.timestamp.getTime() - a.timestamp.getTime(),
          );
        }
        return hallados[0] ?? null;
      },
    ),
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

describe('POST /doses/scan (e2e) - SCRUM-27', () => {
  let app: INestApplication<App>;
  let doseLog: ReturnType<typeof crearDoseLogEnMemoria>;
  let token: string;

  const escaneoValido = {
    nfcTagId: 'nfc-tag-789',
    medicationName: 'Ibuprofeno',
  };

  const escanear = (payload: unknown) =>
    request(app.getHttpServer())
      .post('/doses/scan')
      .auth(token, { type: 'bearer' })
      .send(payload as object);

  beforeEach(async () => {
    doseLog = crearDoseLogEnMemoria([USUARIO_EXISTENTE]);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        doseLog,
        $executeRaw: jest.fn(),
        $transaction: (work: (tx: unknown) => unknown) =>
          work({ doseLog, $executeRaw: jest.fn() }),
        user: { findUnique: jest.fn(async () => ({ id: USUARIO_EXISTENTE })) },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    // Misma configuración que src/main.ts
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();

    token = app
      .get(JwtService, { strict: false })
      .sign({ sub: USUARIO_EXISTENTE });
  });

  afterEach(async () => {
    await app.close();
  });

  describe('201 - escaneo registrado', () => {
    it('registra la dosis y devuelve el registro creado', async () => {
      const res = await escanear(escaneoValido).expect(201);

      expect(res.body).toMatchObject({
        id: expect.any(String),
        userId: USUARIO_EXISTENTE,
        ...escaneoValido,
        status: 'TAKEN',
      });
      expect(new Date(res.body.timestamp).toString()).not.toBe('Invalid Date');
      expect(doseLog.registros).toHaveLength(1);
    });

    it('busca duplicados solo dentro del último minuto', async () => {
      const antes = Date.now();
      await escanear(escaneoValido).expect(201);

      const { where } = doseLog.findFirst.mock.calls[0][0]!;
      expect(where).toMatchObject({
        userId: USUARIO_EXISTENTE,
        ...escaneoValido,
      });
      const desde = where!.timestamp!.gte!.getTime();
      expect(desde).toBeGreaterThanOrEqual(antes - 60000 - 1000);
      expect(desde).toBeLessThanOrEqual(Date.now() - 60000 + 1000);
    });

    it('ignora campos que no están en el contrato', async () => {
      await escanear({
        ...escaneoValido,
        userId: 'otro-usuario',
        status: 'MANUAL',
        campoExtra: 'no debe guardarse',
      }).expect(201);

      expect(doseLog.create).toHaveBeenCalledWith({
        data: { userId: USUARIO_EXISTENTE, ...escaneoValido },
      });
    });

    it('permite el mismo tag con otro medicamento', async () => {
      await escanear(escaneoValido).expect(201);
      await escanear({
        ...escaneoValido,
        medicationName: 'Acetaminofén',
      }).expect(201);

      expect(doseLog.registros).toHaveLength(2);
    });

    it('permite el mismo medicamento con otro tag NFC', async () => {
      await escanear(escaneoValido).expect(201);
      await escanear({ ...escaneoValido, nfcTagId: 'nfc-tag-otro' }).expect(
        201,
      );

      expect(doseLog.registros).toHaveLength(2);
    });

    it('permite repetir la dosis cuando ya pasó más de 1 minuto', async () => {
      doseLog.registros.push({
        id: 'dose-anterior',
        userId: USUARIO_EXISTENTE,
        ...escaneoValido,
        status: 'TAKEN',
        timestamp: new Date(Date.now() - 61000),
      });

      await escanear(escaneoValido).expect(201);
      expect(doseLog.registros).toHaveLength(2);
    });
  });

  describe('400 - payload inválido', () => {
    const casosInvalidos: [string, unknown][] = [
      ['body vacío', {}],
      ['falta nfcTagId', { medicationName: 'Ibuprofeno' }],
      ['falta medicationName', { nfcTagId: 'nfc-tag-789' }],
      ['nfcTagId vacío', { ...escaneoValido, nfcTagId: '' }],
      ['medicationName vacío', { ...escaneoValido, medicationName: '' }],
      ['nfcTagId nulo', { ...escaneoValido, nfcTagId: null }],
      [
        'medicationName como objeto',
        { ...escaneoValido, medicationName: { nombre: 'x' } },
      ],
    ];

    it.each(casosInvalidos)(
      'responde 400 cuando hay %s y no toca la base',
      async (_caso, payload) => {
        const res = await escanear(payload).expect(400);

        expect(res.body).toMatchObject({
          statusCode: 400,
          error: 'Bad Request',
          message: expect.any(Array),
        });
        expect(doseLog.findFirst).not.toHaveBeenCalled();
        expect(doseLog.create).not.toHaveBeenCalled();
      },
    );

    it('indica qué campo falló en el mensaje', async () => {
      const res = await escanear({
        nfcTagId: 'nfc-tag-789',
      }).expect(400);

      expect(res.body.message.join(' ')).toContain('medicationName');
    });

    it('responde 400 cuando el body no es JSON válido', async () => {
      await request(app.getHttpServer())
        .post('/doses/scan')
        .auth(token, { type: 'bearer' })
        .set('Content-Type', 'application/json')
        .send('{"nfcTagId": ')
        .expect(400);

      expect(doseLog.create).not.toHaveBeenCalled();
    });
  });

  describe('formato de respuesta (SCRUM-25)', () => {
    it('201 devuelve exactamente los campos acordados', async () => {
      const res = await escanear(escaneoValido).expect(201);

      expect(res.body).toEqual({
        id: expect.any(String),
        status: 'TAKEN',
        timestamp: doseLog.registros[0].timestamp.toISOString(),
        userId: USUARIO_EXISTENTE,
        ...escaneoValido,
      });
    });

    it('409 informa la última toma válida y activa la alerta roja', async () => {
      const hace = (ms: number) => new Date(Date.now() - ms);
      const ultimaValida = hace(20000);
      const base = { userId: USUARIO_EXISTENTE, ...escaneoValido };
      doseLog.registros.push(
        { ...base, id: 'antigua', status: 'TAKEN', timestamp: hace(50000) },
        { ...base, id: 'ultima', status: 'MANUAL', timestamp: ultimaValida },
        {
          ...base,
          id: 'intento',
          status: 'DUPLICATE_WARNING',
          timestamp: hace(5000),
        },
      );

      const res = await escanear(escaneoValido).expect(409);

      expect(res.body).toEqual({
        status: 'DUPLICATE_WARNING',
        message:
          'Advertencia: Escaneo duplicado detectado en menos de 1 minuto',
        alertLevel: 'RED',
        lastDoseTimestamp: ultimaValida.toISOString(),
        medicationName: escaneoValido.medicationName,
      });
    });
  });

  describe('sincronización offline (SCRUM-10)', () => {
    const offline = {
      ...escaneoValido,
      clientTimestamp: '2026-11-09T13:00:00.000Z',
      clientEventId: '3f2b8c1e-9a4d-4e6b-8f21-7c5d0a9b1e34',
    };
    const otroEvento = '8a1d5e72-4c3b-4f90-b6a2-1e9d7c4f5a08';

    it('reenviar una toma devuelve la misma respuesta y no duplica', async () => {
      const primera = await escanear(offline).expect(201);
      const reenvio = await escanear(offline).expect(201);

      expect(reenvio.body).toEqual(primera.body);
      expect(doseLog.registros).toHaveLength(1);
    });

    it('reenviar sin clientTimestamp tampoco genera un falso duplicado', async () => {
      const sinHora = {
        ...escaneoValido,
        clientEventId: offline.clientEventId,
      };
      await escanear(sinHora).expect(201);
      await escanear(sinHora).expect(201);

      expect(doseLog.registros).toHaveLength(1);
    });

    it('reenviar un duplicado repite el 409 sin contar otro intento', async () => {
      await escanear(offline).expect(201);
      const segundo = { ...offline, clientEventId: otroEvento };

      const primero = await escanear(segundo).expect(409);
      const reenvio = await escanear(segundo).expect(409);

      expect(reenvio.body).toEqual(primero.body);
      expect(doseLog.registros.map((r) => r.status)).toEqual([
        'TAKEN',
        'DUPLICATE_WARNING',
      ]);
    });

    it('responde 422 si el clientEventId se reutiliza con otros datos', async () => {
      await escanear(offline).expect(201);

      const res = await escanear({ ...offline, nfcTagId: 'otro-tag' }).expect(
        422,
      );

      expect(res.body.status).toBe('CLIENT_EVENT_ID_REUSED');
      expect(doseLog.registros).toHaveLength(1);
    });

    it.each([
      '2026-11-09',
      '20261109',
      '2026-W10',
      '2026-02-30T10:00:00Z',
      '2026-11-09T25:00:00Z',
      '2026-11-09T13:00:00',
      '2026-11-09 13:00:00Z',
      'ayer',
    ])('responde 400 con clientTimestamp %s', async (clientTimestamp) => {
      await escanear({ ...escaneoValido, clientTimestamp }).expect(400);

      expect(doseLog.create).not.toHaveBeenCalled();
    });

    it.each(['2026-11-09T13:00Z', '2026-11-09T08:00:00-05:00'])(
      'acepta clientTimestamp %s',
      async (clientTimestamp) => {
        await escanear({ ...escaneoValido, clientTimestamp }).expect(201);
      },
    );

    it('responde 400 si clientEventId no es un UUID', async () => {
      await escanear({ ...escaneoValido, clientEventId: 'abc' }).expect(400);
    });
  });

  describe('409 - escaneo duplicado (SCRUM-24)', () => {
    it('rechaza el segundo escaneo idéntico dentro del mismo minuto', async () => {
      await escanear(escaneoValido).expect(201);

      const res = await escanear(escaneoValido).expect(409);

      expect(res.body).toMatchObject({
        status: 'DUPLICATE_WARNING',
        message: expect.stringContaining('1 minuto'),
      });
    });

    it('guarda el intento con estado DUPLICATE_WARNING sin modificar la toma original', async () => {
      await escanear(escaneoValido).expect(201);
      const original = { ...doseLog.registros[0] };

      await escanear(escaneoValido).expect(409);

      expect(doseLog.registros).toHaveLength(2);
      expect(doseLog.registros[0]).toEqual(original);
      expect(doseLog.registros[1]).toMatchObject({
        ...escaneoValido,
        status: 'DUPLICATE_WARNING',
      });
    });

    it('guarda el intento cuando ya hay una toma de hace segundos', async () => {
      doseLog.registros.push({
        id: 'dose-reciente',
        userId: USUARIO_EXISTENTE,
        ...escaneoValido,
        status: 'TAKEN',
        timestamp: new Date(Date.now() - 30000),
      });

      await escanear(escaneoValido).expect(409);

      expect(doseLog.create).toHaveBeenCalledTimes(1);
      expect(doseLog.registros).toHaveLength(2);
      expect(doseLog.registros[1].status).toBe('DUPLICATE_WARNING');
    });

    it('registra cada intento repetido mientras dure la ventana', async () => {
      await escanear(escaneoValido).expect(201);
      await escanear(escaneoValido).expect(409);
      await escanear(escaneoValido).expect(409);

      expect(doseLog.registros.map((r) => r.status)).toEqual([
        'TAKEN',
        'DUPLICATE_WARNING',
        'DUPLICATE_WARNING',
      ]);
    });

    it('los intentos duplicados no prolongan la ventana de 1 minuto', async () => {
      // Toma a los -80 s; intento duplicado guardado a los -30 s
      doseLog.registros.push(
        {
          id: 'toma',
          userId: USUARIO_EXISTENTE,
          ...escaneoValido,
          status: 'TAKEN',
          timestamp: new Date(Date.now() - 80000),
        },
        {
          id: 'intento',
          userId: USUARIO_EXISTENTE,
          ...escaneoValido,
          status: 'DUPLICATE_WARNING',
          timestamp: new Date(Date.now() - 30000),
        },
      );

      // La última toma real fue hace más de 1 minuto: debe aceptarse
      await escanear(escaneoValido).expect(201);
    });
  });
});
