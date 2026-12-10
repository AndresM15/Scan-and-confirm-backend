// Datos que viajan firmados dentro del JWT (claims estándar: sub, iat, exp)
export interface JwtPayload {
  sub: string; // userId
  email: string;
}
