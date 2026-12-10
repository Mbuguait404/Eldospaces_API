import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).+$/;

export class RegisterDto {
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @Transform(trim) @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MinLength(10) @MaxLength(128) @Matches(PASSWORD_RULE, { message: 'password must contain letters and numbers' }) password!: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  /** Onboarding intent only. Does not grant owner/agent permissions. */
  @IsOptional() @IsIn(['seeker', 'owner', 'agent']) accountType?: string;
}
export class LoginDto {
  @Transform(trim) @IsEmail() email!: string;
  @IsString() @IsNotEmpty() @MaxLength(128) password!: string;
}
export class TokenDto { @IsString() @MinLength(20) @MaxLength(200) token!: string; }
export class EmailDto { @Transform(trim) @IsEmail() email!: string; }
export class ResetPasswordDto {
  @IsString() @MinLength(20) @MaxLength(200) token!: string;
  @IsString() @MinLength(10) @MaxLength(128) @Matches(PASSWORD_RULE, { message: 'password must contain letters and numbers' }) password!: string;
}
export class ChangePasswordDto {
  @IsOptional() @IsString() @MaxLength(128) currentPassword?: string;
  @IsString() @MinLength(10) @MaxLength(128) @Matches(PASSWORD_RULE, { message: 'password must contain letters and numbers' }) newPassword!: string;
}
export class GoogleDto { @IsString() @MinLength(20) @MaxLength(4096) idToken!: string; }
export class RefreshDto { @IsOptional() @IsString() @MaxLength(200) refreshToken?: string; }
