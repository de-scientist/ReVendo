import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class RegisterDto {
  @Transform(trimString)
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(255)
  email!: string;

  @IsString()
  @MinLength(10, { message: 'Password must be at least 10 characters' })
  @MaxLength(128, { message: 'Password must be at most 128 characters' })
  password!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(2, { message: 'Display name must be at least 2 characters' })
  @MaxLength(100, { message: 'Display name must be at most 100 characters' })
  displayName!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  phone?: string;
}

export class VerifyEmailDto {
  @Transform(trimString)
  @IsString()
  @MinLength(16, { message: 'Invalid verification token' })
  @MaxLength(256)
  token!: string;
}

export class LoginDto {
  @Transform(trimString)
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(255)
  email!: string;

  @IsString()
  @MinLength(1, { message: 'Password is required' })
  @MaxLength(128)
  password!: string;
}

export class PasswordResetRequestDto {
  @Transform(trimString)
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(255)
  email!: string;
}

export class PasswordResetCompleteDto {
  @Transform(trimString)
  @IsString()
  @MinLength(16, { message: 'Invalid password reset token' })
  @MaxLength(256)
  token!: string;

  @IsString()
  @MinLength(10, { message: 'Password must be at least 10 characters' })
  @MaxLength(128, { message: 'Password must be at most 128 characters' })
  password!: string;
}

export class VerificationEmailResendDto {
  @Transform(trimString)
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(255)
  email!: string;
}
