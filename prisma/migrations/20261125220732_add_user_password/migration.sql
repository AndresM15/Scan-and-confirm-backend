-- AlterTable: columna nullable primero para poder rellenar las filas existentes
ALTER TABLE "User" ADD COLUMN     "password" TEXT;

-- Backfill: '!' no es un hash bcrypt, así que ninguna contraseña lo valida. Los
-- usuarios creados antes de este cambio no pueden iniciar sesión hasta que se les
-- asigne una (en local, `npm run db:seed` la pone a los usuarios demo).
UPDATE "User" SET "password" = '!' WHERE "password" IS NULL;

-- Ahora que todas las filas tienen valor, se vuelve obligatoria
ALTER TABLE "User" ALTER COLUMN "password" SET NOT NULL;
