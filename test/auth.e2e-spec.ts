import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';

// Registro, login y protección de POST /doses/scan. Solo Prisma es simulado:
// bcrypt, la firma del JWT, el guard y los DTO corren de verdad.

type UserRecord = {
  id: string;
  email: string;
  password: string;
  name?: string;
};

describe('Autenticación (e2e)', () => {
  let app: INestApplication<App>;
  let users: UserRecord[];
  let createDose: jest.Mock;

  const cuenta = { email: 'ana@scan.test', password: 'Prueba1234!' };
  const escaneo = { nfcTagId: 'nfc-tag-789', medicationName: 'Ibuprofeno' };

  const post = (ruta: string, body: object) =>
    request(app.getHttpServer()).post(ruta).send(body);

  const registrar = async (email = cuenta.email) => {
    const res = await post('/auth/register', { ...cuenta, email }).expect(201);
    return res.body as { accessToken: string; user: { id: string } };
  };

  beforeEach(async () => {
    users = [];
    createDose = jest.fn(async ({ data }) => ({ id: 'dose-1', ...data }));

    const prismaMock = {
      $executeRaw: jest.fn(),
      $transaction: jest.fn((work: (tx: unknown) => unknown): unknown =>
        work(prismaMock),
      ),
      user: {
        findUnique: jest.fn(
          async ({ where }: { where: { id?: string; email?: string } }) =>
            users.find((u) =>
              where.id ? u.id === where.id : u.email === where.email,
            ) ?? null,
        ),
        create: jest.fn(async ({ data }: { data: Omit<UserRecord, 'id'> }) => {
          const user = { id: `user-${users.length + 1}`, ...data };
          users.push(user);
          return user;
        }),
      },
      doseLog: {
        findFirst: jest.fn(async () => null),
        create: createDose,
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
  });

  afterEach(async () => {
    await app.close();
  });

  describe('registro', () => {
    it('guarda la contraseña hasheada y no la devuelve', async () => {
      const body = await registrar();

      expect(body.accessToken).toEqual(expect.any(String));
      expect(body.user).not.toHaveProperty('password');
      expect(users[0].password).not.toBe(cuenta.password);
    });

    it('trata el mismo email con mayúsculas o espacios como duplicado', async () => {
      await registrar();

      const res = await post('/auth/register', {
        ...cuenta,
        email: '  ANA@Scan.test ',
      }).expect(409);

      expect(res.body.status).toBe('EMAIL_ALREADY_REGISTERED');
      expect(users).toHaveLength(1);
    });

    it('responde 409 si otro registro gana la carrera (P2002)', async () => {
      const prisma = app.get(PrismaService);
      jest.spyOn(prisma.user, 'create').mockRejectedValue({ code: 'P2002' });

      await post('/auth/register', cuenta).expect(409);
    });

    it('rechaza con 400 una contraseña de menos de 8 caracteres', async () => {
      await post('/auth/register', { ...cuenta, password: 'corta' }).expect(
        400,
      );
    });
  });

  describe('login', () => {
    it('devuelve un token aunque el email llegue en mayúsculas', async () => {
      await registrar();

      const res = await post('/auth/login', {
        ...cuenta,
        email: 'Ana@SCAN.test',
      }).expect(200);

      expect(res.body.accessToken).toEqual(expect.any(String));
    });

    it('responde igual con contraseña errónea y con email inexistente', async () => {
      await registrar();

      const mala = await post('/auth/login', {
        ...cuenta,
        password: 'Otra12345!',
      }).expect(401);
      const inexistente = await post('/auth/login', {
        ...cuenta,
        email: 'nadie@scan.test',
      }).expect(401);

      expect(mala.body).toEqual(inexistente.body);
    });

    it('no deja entrar a una cuenta sin contraseña válida (migración)', async () => {
      users.push({ id: 'antiguo', email: cuenta.email, password: '!' });

      await post('/auth/login', { ...cuenta, password: '!' }).expect(401);
    });
  });

  describe('POST /doses/scan protegido', () => {
    const escanear = (token?: string, body: object = escaneo) => {
      const req = post('/doses/scan', body);
      return token ? req.auth(token, { type: 'bearer' }) : req;
    };

    it('registra la dosis a nombre del usuario del token', async () => {
      const ana = await registrar();

      await escanear(ana.accessToken).expect(201);

      expect(createDose).toHaveBeenCalledWith({
        data: { userId: ana.user.id, ...escaneo },
      });
    });

    it('ignora un userId ajeno enviado en el body', async () => {
      const ana = await registrar();
      const beto = await registrar('beto@scan.test');

      const res = await escanear(ana.accessToken, {
        ...escaneo,
        userId: beto.user.id,
      }).expect(201);

      expect(res.body.userId).toBe(ana.user.id);
    });

    it.each([
      ['sin token', undefined],
      ['con un token que no es un JWT', 'no-es-un-jwt'],
      [
        'con un token firmado con otro secreto',
        new JwtService({ secret: 'otro-secreto' }).sign({ sub: 'user-1' }),
      ],
    ])('responde 401 %s', async (_caso, token) => {
      await registrar();

      await escanear(token).expect(401);

      expect(createDose).not.toHaveBeenCalled();
    });

    it('responde 401 con un token vencido', async () => {
      const ana = await registrar();
      const vencido = app
        .get(JwtService, { strict: false })
        .sign({ sub: ana.user.id }, { expiresIn: -10 });

      await escanear(vencido).expect(401);
    });

    it('responde 401 si el usuario del token ya no existe', async () => {
      const ana = await registrar();
      users.length = 0;

      await escanear(ana.accessToken).expect(401);

      expect(createDose).not.toHaveBeenCalled();
    });
  });
});
