import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Crea una cuenta de usuario' })
  @ApiResponse({ status: 201, description: 'Cuenta creada. Devuelve el accessToken.' })
  @ApiResponse({ status: 400, description: 'Payload inválido (p. ej. contraseña muy corta).' })
  @ApiResponse({ status: 409, description: 'EMAIL_ALREADY_REGISTERED: el email ya existe.' })
  async register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Inicia sesión y devuelve un JWT' })
  @ApiResponse({ status: 200, description: 'Login exitoso. Devuelve el accessToken.' })
  @ApiResponse({ status: 401, description: 'INVALID_CREDENTIALS: email o contraseña incorrectos.' })
  async login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto);
  }
}
