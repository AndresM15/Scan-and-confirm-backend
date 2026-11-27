import { DoseStatus, PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

// IDs fijos para poder usarlos en Swagger / Postman y para que el seed sea idempotente
const DEMO_USER_ID = '00000000-0000-4000-8000-000000000001';
const SECOND_USER_ID = '00000000-0000-4000-8000-000000000002';

// Contraseña de prueba para ambos usuarios demo (solo entorno local)
const DEMO_PASSWORD = 'Demo1234!';

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000);

async function main() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  const users = [
    { id: DEMO_USER_ID, email: 'demo@scan-and-confirm.test', name: 'Usuario Demo', password: passwordHash },
    { id: SECOND_USER_ID, email: 'cuidador@scan-and-confirm.test', name: 'Usuario Cuidador', password: passwordHash },
  ];

  for (const user of users) {
    await prisma.user.upsert({
      where: { id: user.id },
      update: { email: user.email, name: user.name, password: user.password },
      create: user,
    });
  }

  // Historial de ejemplo: todo con más de 1 minuto de antigüedad, para no
  // interferir con la regla de doble escaneo (409) al probar el endpoint.
  const doses = [
    { id: '10000000-0000-4000-8000-000000000001', userId: DEMO_USER_ID, medicationName: 'Ibuprofeno', nfcTagId: 'nfc-tag-001', status: DoseStatus.TAKEN, timestamp: hoursAgo(26) },
    { id: '10000000-0000-4000-8000-000000000002', userId: DEMO_USER_ID, medicationName: 'Ibuprofeno', nfcTagId: 'nfc-tag-001', status: DoseStatus.TAKEN, timestamp: hoursAgo(2) },
    { id: '10000000-0000-4000-8000-000000000003', userId: DEMO_USER_ID, medicationName: 'Creatina', nfcTagId: 'nfc-tag-002', status: DoseStatus.TAKEN, timestamp: hoursAgo(5) },
    { id: '10000000-0000-4000-8000-000000000004', userId: DEMO_USER_ID, medicationName: 'Vitamina D', nfcTagId: 'nfc-tag-003', status: DoseStatus.MANUAL, timestamp: hoursAgo(30) },
    { id: '10000000-0000-4000-8000-000000000005', userId: SECOND_USER_ID, medicationName: 'Metformina', nfcTagId: 'nfc-tag-004', status: DoseStatus.TAKEN, timestamp: hoursAgo(3) },
  ];

  for (const dose of doses) {
    await prisma.doseLog.upsert({
      where: { id: dose.id },
      update: {},
      create: dose,
    });
  }

  console.log(`Seed listo: ${users.length} usuarios y ${doses.length} dosis de ejemplo.`);
  console.log(`userId de prueba: ${DEMO_USER_ID}`);
  console.log(`Login de prueba: demo@scan-and-confirm.test / ${DEMO_PASSWORD}`);
}

main()
  .catch((error) => {
    console.error('Error ejecutando el seed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
