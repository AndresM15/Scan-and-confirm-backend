import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';
import {
  USUARIO_EXISTENTE,
  crearDoseLogEnMemoria,
} from './utils/dose-log-en-memoria';

// SCRUM-39 (RF-04): lado servidor de la sincronización en Modo Avión.
//
// Sin conexión, la app guarda cada escaneo en su cola local con la hora del
// dispositivo y, al recuperar la red, los envía en orden con clientTimestamp.
// Estas pruebas simulan esa sincronización contra la API real y verifican que
// el servidor respete la hora del escaneo (RN-03) al aplicar la ventana de
// duplicados de 60 s (RN-01).

const SEGUNDO = 1000;
const MINUTO = 60 * SEGUNDO;

describe('Sincronización offline de POST /doses/scan (e2e) - SCRUM-39', () => {
  let app: INestApplication<App>;
  let doseLog: ReturnType<typeof crearDoseLogEnMemoria>;

  const escaneo = {
    userId: USUARIO_EXISTENTE,
    nfcTagId: 'nfc-tag-789',
    medicationName: 'Ibuprofeno',
  };

  // Hora del dispositivo "hace X ms", como la guarda la cola local
  const haceMs = (ms: number) => new Date(Date.now() - ms).toISOString();

  const sincronizar = (clientTimestamp: string, extra: object = {}) =>
    request(app.getHttpServer())
      .post('/doses/scan')
      .send({ ...escaneo, clientTimestamp, ...extra });

  const escanearEnLinea = () =>
    request(app.getHttpServer()).post('/doses/scan').send(escaneo);

  beforeEach(async () => {
    doseLog = crearDoseLogEnMemoria([USUARIO_EXISTENTE]);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({ doseLog })
      .compile();

    app = moduleFixture.createNestApplication();
    // Misma configuración que src/main.ts
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  describe('la toma conserva la hora real del escaneo', () => {
    it('guarda el timestamp del dispositivo, no la hora de sincronización', async () => {
      const horaEscaneo = haceMs(2 * 60 * MINUTO);

      const res = await sincronizar(horaEscaneo).expect(201);

      expect(res.body).toMatchObject({ ...escaneo, status: 'TAKEN' });
      expect(new Date(res.body.timestamp).toISOString()).toBe(horaEscaneo);
      expect(doseLog.registros[0].timestamp.toISOString()).toBe(horaEscaneo);
    });

    it('busca duplicados 60 s antes y después de la hora del escaneo', async () => {
      const horaEscaneo = haceMs(10 * MINUTO);

      await sincronizar(horaEscaneo).expect(201);

      const { where } = doseLog.findFirst.mock.calls[0][0]!;
      const centro = new Date(horaEscaneo).getTime();
      expect(where!.timestamp!.gte!.getTime()).toBe(centro - MINUTO);
      expect(where!.timestamp!.lte!.getTime()).toBe(centro + MINUTO);
    });
  });

  describe('cola con dos escaneos del mismo medicamento', () => {
    it('acepta el primero (201) y rechaza el segundo (409) si se hicieron con menos de 60 s', async () => {
      const primero = haceMs(5 * MINUTO);
      const segundo = haceMs(5 * MINUTO - 30 * SEGUNDO);

      await sincronizar(primero).expect(201);
      const res = await sincronizar(segundo).expect(409);

      expect(res.body).toMatchObject({ status: 'DUPLICATE_WARNING' });
      expect(doseLog.registros.map((r) => r.status)).toEqual([
        'TAKEN',
        'DUPLICATE_WARNING',
      ]);
      expect(doseLog.registros[1].timestamp.toISOString()).toBe(segundo);
    });

    it('acepta los dos si entre los escaneos pasó más de 1 minuto', async () => {
      await sincronizar(haceMs(10 * MINUTO)).expect(201);
      await sincronizar(haceMs(8 * MINUTO)).expect(201);

      expect(doseLog.registros.map((r) => r.status)).toEqual([
        'TAKEN',
        'TAKEN',
      ]);
    });

    it('detecta el duplicado aunque la cola llegue en desorden', async () => {
      await sincronizar(haceMs(5 * MINUTO - 30 * SEGUNDO)).expect(201);

      await sincronizar(haceMs(5 * MINUTO)).expect(409);
    });

    it('trata otro medicamento como una toma distinta', async () => {
      const hora = haceMs(5 * MINUTO);

      await sincronizar(hora).expect(201);
      await sincronizar(hora, { medicationName: 'Losartán' }).expect(201);
    });
  });

  describe('mezcla de escaneos offline y en línea', () => {
    it('rechaza un escaneo offline hecho 30 s antes de una toma en línea', async () => {
      await escanearEnLinea().expect(201);

      await sincronizar(haceMs(30 * SEGUNDO)).expect(409);
    });

    it('acepta un escaneo offline de hace horas aunque haya una toma en línea reciente', async () => {
      await escanearEnLinea().expect(201);

      await sincronizar(haceMs(3 * 60 * MINUTO)).expect(201);
    });

    it('rechaza una toma en línea si la cola ya subió una de hace 20 s', async () => {
      await sincronizar(haceMs(20 * SEGUNDO)).expect(201);

      await escanearEnLinea().expect(409);
    });
  });

  describe('reintentos y datos inválidos de la cola', () => {
    it('un reenvío del mismo evento no crea una segunda toma', async () => {
      const hora = haceMs(5 * MINUTO);

      await sincronizar(hora).expect(201);
      await sincronizar(hora).expect(409);

      expect(
        doseLog.registros.filter((r) => r.status === 'TAKEN'),
      ).toHaveLength(1);
    });

    it('rechaza un clientTimestamp en el futuro con 400 INVALID_CLIENT_TIMESTAMP', async () => {
      const futuro = new Date(Date.now() + 10 * MINUTO).toISOString();

      const res = await sincronizar(futuro).expect(400);

      expect(res.body).toMatchObject({ status: 'INVALID_CLIENT_TIMESTAMP' });
      expect(doseLog.registros).toHaveLength(0);
    });

    it('tolera hasta 5 s de diferencia de reloj del celular', async () => {
      const adelantado = new Date(Date.now() + 2 * SEGUNDO).toISOString();

      await sincronizar(adelantado).expect(201);
    });

    it('rechaza con 400 un clientTimestamp que no es fecha ISO 8601', async () => {
      const res = await sincronizar('ayer a las 3').expect(400);

      expect(JSON.stringify(res.body)).toContain('clientTimestamp');
      expect(doseLog.registros).toHaveLength(0);
    });
  });
});
