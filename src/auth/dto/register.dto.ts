import { IsEmail, IsNotEmpty, IsOptional, IsString, MinLength } from 'class-validator';
import { NormalizeEmail } from './normalize-email.decorator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class RegisterDto {
  @ApiProperty({ example: 'demo@scan-and-confirm.test' })
  @NormalizeEmail()
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'Demo1234!', minLength: 8 })
  @IsString()
  @MinLength(8)
  password: string;

  @ApiPropertyOptional({ example: 'Usuario Demo' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;
}
