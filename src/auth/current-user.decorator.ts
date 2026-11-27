import { createParamDecorator, ExecutionContext } from '@nestjs/common';

// Usuario que JwtStrategy.validate deja en `request.user`
export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string | null;
}

// Uso: scanDose(@CurrentUser() user: AuthenticatedUser)
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest();
  return request.user;
});
