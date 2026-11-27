import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';

// SCRUM-26: GET /doses/today. Prisma es una tabla en memoria que filtra por
// usuario, estado y rango de horas, y ordena como la base.

type Dose = {
  userId: string;
  medicationName: string;
  timestamp: Date;
  status: string;
};

type Where = {
  userId: string;
  status: { not: string };
  timestamp: { gte: Date; lt: Date };
};

describe('GET /doses/today (e2e) - SCRUM-26', () => {
  let app: INestApplication<App>;
  let registros: Dose[];
  let token: string;

  // 27 de noviembre, 9:00 p. m. en Colombia (en UTC ya es 28)
  const AHORA = Date.parse('2026-11-28T02:00:00Z');

  const toma = (
    timestamp: string,
    medicationName = 'Ibuprofeno',
    status = 'TAKEN',
    userId = 'ana',
  ): Dose => ({
    userId,
    medicationName,
    timestamp: new Date(timestamp),
    status,
  });

  const consultar = (query = '') =>
    request(app.getHttpServer())
      .get(`/doses/today${query}`)
      .auth(token, { type: 'bearer' });

  beforeEach(async () => {
    registros = [];
    const prismaMock = {
      user: { findUnique: jest.fn(async () => ({ id: 'ana' })) },
      doseLog: {
        findMany: jest.fn(async ({ where }: { where: Where }) =>
          registros
            .filter(
              (r) =>
                r.userId === where.userId &&
                r.status !== where.status.not &&
                r.timestamp >= where.timestamp.gte &&
                r.timestamp < where.timestamp.lt,
            )
            .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())
            .map(({ medicationName, timestamp, status }) => ({
              medicationName,
              timestamp,
              status,
            })),
        ),
      },
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleFixture.createNestApplication();
    // Misma configuración que src/main.ts
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
    // Solo se fija Date.now: el token se firma y valida con el mismo reloj
    jest.spyOn(Date, 'now').mockReturnValue(AHORA);
    token = app.get(JwtService, { strict: false }).sign({ sub: 'ana' });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('agrupa por medicamento con el número de tomas y sus horas', async () => {
    registros.push(
      toma('2026-11-28T01:00:00Z', 'Ibuprofeno', 'MANUAL'),
      toma('2026-11-27T12:00:00Z', 'Creatina'),
      toma('2026-11-27T13:00:00Z'),
    );

    const res = await consultar().expect(200);

    expect(res.body).toEqual({
      date: '2026-11-27',
      timeZone: 'America/Bogota',
      medications: [
        {
          medicationName: 'Creatina',
          count: 1,
          doses: [{ timestamp: '2026-11-27T12:00:00.000Z', status: 'TAKEN' }],
        },
        {
          medicationName: 'Ibuprofeno',
          count: 2,
          doses: [
            { timestamp: '2026-11-27T13:00:00.000Z', status: 'TAKEN' },
            { timestamp: '2026-11-28T01:00:00.000Z', status: 'MANUAL' },
          ],
        },
      ],
    });
  });

  it('incluye solo las tomas del día local', async () => {
    registros.push(
      toma('2026-11-27T04:59:59.999Z', 'Ayer'),
      toma('2026-11-27T05:00:00.000Z', 'Inicio'),
      toma('2026-11-28T04:59:59.999Z', 'Fin'),
      toma('2026-11-28T05:00:00.000Z', 'Mañana'),
    );

    const res = await consultar().expect(200);

    expect(
      res.body.medications.map(
        (m: { medicationName: string }) => m.medicationName,
      ),
    ).toEqual(['Inicio', 'Fin']);
  });

  it('cambia el día según timeZone', async () => {
    registros.push(
      toma('2026-11-27T13:00:00Z'),
      toma('2026-11-28T01:00:00Z', 'Creatina'),
    );

    const res = await consultar('?timeZone=UTC').expect(200);

    expect(res.body.date).toBe('2026-11-28');
    expect(res.body.medications).toHaveLength(1);
    expect(res.body.medications[0].medicationName).toBe('Creatina');
  });

  it('no cuenta los intentos duplicados ni las dosis de otro usuario', async () => {
    registros.push(
      toma('2026-11-27T13:00:00Z'),
      toma('2026-11-27T13:00:20Z', 'Ibuprofeno', 'DUPLICATE_WARNING'),
      toma('2026-11-27T14:00:00Z', 'Metformina', 'TAKEN', 'beto'),
    );

    const res = await consultar().expect(200);

    expect(res.body.medications).toHaveLength(1);
    expect(res.body.medications[0].count).toBe(1);
  });

  it('devuelve una lista vacía si hoy no hay tomas', async () => {
    const res = await consultar().expect(200);

    expect(res.body.medications).toEqual([]);
  });

  it.each([
    '?timeZone=Marte/Base',
    '?timeZone=',
    '?timeZone=UTC&timeZone=America/Bogota',
  ])('responde 400 con %s', async (query) => {
    await consultar(query).expect(400);
  });

  it('responde 401 sin token', async () => {
    await request(app.getHttpServer()).get('/doses/today').expect(401);
  });
});
