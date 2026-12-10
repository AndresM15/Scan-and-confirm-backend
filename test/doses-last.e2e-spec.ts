import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';

// SCRUM-21: GET /doses/last. Prisma es una tabla en memoria que filtra por
// usuario y estado, ordena por hora y devuelve solo los campos pedidos.

type Dose = {
  id: string;
  userId: string;
  medicationName: string;
  timestamp: Date;
  status: string;
};

type Query = {
  where: { userId: string; status: { not: string } };
  orderBy: { timestamp: 'desc' };
  select: Partial<Record<keyof Dose, boolean>>;
};

describe('GET /doses/last (e2e) - SCRUM-21', () => {
  let app: INestApplication<App>;
  let registros: Dose[];
  let token: string;

  const toma = (
    timestamp: string,
    medicationName = 'Ibuprofeno',
    status = 'TAKEN',
    userId = 'ana',
  ): Dose => ({
    id: `dose-${registros.length + 1}`,
    userId,
    medicationName,
    timestamp: new Date(timestamp),
    status,
  });

  const agregar = (...datos: Parameters<typeof toma>) =>
    registros.push(toma(...datos));

  const consultar = () =>
    request(app.getHttpServer())
      .get('/doses/last')
      .auth(token, { type: 'bearer' });

  beforeEach(async () => {
    registros = [];
    const prismaMock = {
      user: { findUnique: jest.fn(async () => ({ id: 'ana' })) },
      doseLog: {
        findFirst: jest.fn(async ({ where, orderBy, select }: Query) => {
          const [ultima] = registros
            .filter(
              (r) => r.userId === where.userId && r.status !== where.status.not,
            )
            .sort((a, b) =>
              orderBy.timestamp === 'desc'
                ? b.timestamp.getTime() - a.timestamp.getTime()
                : 0,
            );
          if (!ultima) return null;
          return Object.fromEntries(
            Object.entries(ultima).filter(([k]) => select[k as keyof Dose]),
          );
        }),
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
    token = app.get(JwtService, { strict: false }).sign({ sub: 'ana' });
  });

  afterEach(async () => {
    await app.close();
  });

  it('devuelve el medicamento y la hora exacta de la última toma', async () => {
    agregar('2026-11-27T13:00:00.123Z', 'Creatina');
    // Llegó después (sincronización offline), pero se tomó antes
    agregar('2026-11-26T08:00:00Z', 'Ibuprofeno');

    const res = await consultar().expect(200);

    expect(res.body).toEqual({
      medicationName: 'Creatina',
      timestamp: '2026-11-27T13:00:00.123Z',
      status: 'TAKEN',
    });
  });

  it('cuenta los registros manuales', async () => {
    agregar('2026-11-27T08:00:00Z');
    agregar('2026-11-27T09:00:00Z', 'Vitamina D', 'MANUAL');

    const res = await consultar().expect(200);

    expect(res.body.medicationName).toBe('Vitamina D');
  });

  it('ignora intentos duplicados y dosis de otro usuario', async () => {
    agregar('2026-11-27T13:00:00Z');
    agregar('2026-11-27T13:00:20Z', 'Ibuprofeno', 'DUPLICATE_WARNING');
    agregar('2026-11-27T14:00:00Z', 'Metformina', 'TAKEN', 'beto');

    const res = await consultar().expect(200);

    expect(res.body).toEqual({
      medicationName: 'Ibuprofeno',
      timestamp: '2026-11-27T13:00:00.000Z',
      status: 'TAKEN',
    });
  });

  it('responde 404 NO_DOSES si el usuario no tiene tomas', async () => {
    agregar('2026-11-27T14:00:00Z', 'Metformina', 'TAKEN', 'beto');

    const res = await consultar().expect(404);

    expect(res.body.status).toBe('NO_DOSES');
  });

  it('responde 401 sin token', async () => {
    await request(app.getHttpServer()).get('/doses/last').expect(401);
  });
});
