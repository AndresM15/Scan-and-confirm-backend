import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { JwtPayload } from './jwt-payload.interface';

const PASSWORD_SALT_ROUNDS = 10;
// Hash con el que se compara cuando el email no existe, para que el login tarde
// lo mismo y el tiempo de respuesta no revele qué cuentas están registradas
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(
  'usuario-inexistente',
  PASSWORD_SALT_ROUNDS,
);

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async register(registerDto: RegisterDto) {
    const { email, password, name } = registerDto;

    const existingUser = await this.prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      throw this.emailAlreadyRegistered(email);
    }

    const hashedPassword = await bcrypt.hash(password, PASSWORD_SALT_ROUNDS);
    const user = await this.prisma.user
      .create({ data: { email, name, password: hashedPassword } })
      .catch((error: { code?: string }) => {
        // P2002: otro registro con el mismo email se guardó entre la consulta y este create
        if (error?.code === 'P2002') {
          throw this.emailAlreadyRegistered(email);
        }
        throw error;
      });

    return this.buildAuthResponse(user.id, user.email, user.name);
  }

  async login(loginDto: LoginDto) {
    const { email, password } = loginDto;

    const user = await this.prisma.user.findUnique({ where: { email } });
    const passwordMatches = await bcrypt.compare(
      password,
      user?.password ?? DUMMY_PASSWORD_HASH,
    );

    // Mismo mensaje tanto si el email no existe como si la contraseña es incorrecta,
    // para no revelar qué emails están registrados.
    if (!user || !passwordMatches) {
      throw new UnauthorizedException({
        status: 'INVALID_CREDENTIALS',
        message: 'Email o contraseña incorrectos.',
      });
    }

    return this.buildAuthResponse(user.id, user.email, user.name);
  }

  private emailAlreadyRegistered(email: string) {
    return new ConflictException({
      status: 'EMAIL_ALREADY_REGISTERED',
      message: `El email "${email}" ya está registrado.`,
    });
  }

  private buildAuthResponse(userId: string, email: string, name: string | null) {
    const payload: JwtPayload = { sub: userId, email };
    return {
      accessToken: this.jwtService.sign(payload),
      user: { id: userId, email, name },
    };
  }
}
