import { IsEmail, IsNotEmpty, IsString } from 'class-validator';
import { NormalizeEmail } from './normalize-email.decorator';
import { ApiProperty } from '@nestjs/swagger';

export class LoginDto {
  @ApiProperty({ example: 'demo@scan-and-confirm.test' })
  @NormalizeEmail()
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'Demo1234!' })
  @IsString()
  @IsNotEmpty()
  password: string;
}
