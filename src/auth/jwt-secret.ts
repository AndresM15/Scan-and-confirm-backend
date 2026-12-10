// Falla rápido y con un mensaje claro si falta configurar el secreto del JWT,
// en vez de dejar que `secretOrKey: undefined` produzca tokens inválidos en runtime.
export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error(
      'JWT_SECRET no está definido. Copia .env.example a .env y define un valor.',
    );
  }
  return secret;
}
