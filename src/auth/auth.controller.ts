import { Body, Controller, Get, HttpCode, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Inject } from '@nestjs/common';
import { AuthService } from './auth.service';
import { SessionsService, IssuedTokens } from './sessions.service';
import { UsersService } from '../users/users.service';
import { AllowInactive, AuthUser, CurrentUser, Public } from '../common/decorators';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { ChangePasswordDto, EmailDto, GoogleDto, LoginDto, RefreshDto, RegisterDto, ResetPasswordDto, TokenDto } from './dto/auth.dto';

const STRICT = { default: { limit: 5, ttl: 60_000 } };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private auth: AuthService,
    private sessions: SessionsService,
    private users: UsersService,
    @Inject(APP_CONFIG) private cfg: AppConfig,
  ) {}

  private setCookies(res: any, t: IssuedTokens) {
    const base = { httpOnly: true, secure: this.cfg.isProd, sameSite: this.cfg.cookieSameSite, domain: this.cfg.cookieDomain };
    res.cookie('es_at', t.accessToken, { ...base, path: '/', expires: t.accessExpiresAt });
    res.cookie('es_rt', t.refreshToken, { ...base, path: `/${this.cfg.apiPrefix}/auth`, expires: t.refreshExpiresAt });
  }
  private clearCookies(res: any) {
    const base = { httpOnly: true, secure: this.cfg.isProd, sameSite: this.cfg.cookieSameSite, domain: this.cfg.cookieDomain };
    res.clearCookie('es_at', { ...base, path: '/' });
    res.clearCookie('es_rt', { ...base, path: `/${this.cfg.apiPrefix}/auth` });
  }

  @Public() @Throttle(STRICT) @Post('register')
  register(@Body() dto: RegisterDto) { return this.auth.register(dto); }

  @Public() @Throttle(STRICT) @HttpCode(200) @Post('verify-email')
  verifyEmail(@Body() dto: TokenDto) { return this.auth.verifyEmail(dto.token); }

  @Public() @Throttle(STRICT) @HttpCode(200) @Post('resend-verification')
  resend(@Body() dto: EmailDto) { return this.auth.resendVerification(dto.email); }

  @Public() @Throttle(STRICT) @HttpCode(200) @Post('login')
  async login(@Body() dto: LoginDto, @Req() req: any, @Res({ passthrough: true }) res: any) {
    const { user, tokens } = await this.auth.login(dto.email, dto.password, req.headers['user-agent']);
    this.setCookies(res, tokens);
    return { user, accessToken: tokens.accessToken, accessExpiresAt: tokens.accessExpiresAt };
  }

  @Public() @Throttle(STRICT) @HttpCode(200) @Post('google')
  async google(@Body() dto: GoogleDto, @Req() req: any, @Res({ passthrough: true }) res: any) {
    const { user, tokens } = await this.auth.googleSignIn(dto.idToken, req.headers['user-agent']);
    this.setCookies(res, tokens);
    return { user, accessToken: tokens.accessToken, accessExpiresAt: tokens.accessExpiresAt };
  }

  @Throttle(STRICT) @HttpCode(200) @Post('google/link')
  linkGoogle(@CurrentUser() u: AuthUser, @Body() dto: GoogleDto) { return this.auth.linkGoogle(u.id, dto.idToken); }

  @Public() @Throttle({ default: { limit: 30, ttl: 60_000 } }) @HttpCode(200) @Post('refresh')
  async refresh(@Body() dto: RefreshDto, @Req() req: any, @Res({ passthrough: true }) res: any) {
    const rt = req.cookies?.es_rt ?? dto.refreshToken;
    if (!rt) throw new UnauthorizedException('No refresh token');
    const { tokens } = await this.sessions.refresh(rt);
    this.setCookies(res, tokens);
    return { accessToken: tokens.accessToken, accessExpiresAt: tokens.accessExpiresAt };
  }

  @AllowInactive() @HttpCode(200) @Post('logout')
  async logout(@CurrentUser() u: AuthUser, @Req() req: any, @Res({ passthrough: true }) res: any) {
    await this.sessions.revoke(u.sessionId);
    if (req.cookies?.es_rt) await this.sessions.revokeByRefreshToken(req.cookies.es_rt);
    this.clearCookies(res);
    return { message: 'Signed out' };
  }

  @Public() @Throttle(STRICT) @HttpCode(200) @Post('forgot-password')
  forgot(@Body() dto: EmailDto) { return this.auth.forgotPassword(dto.email); }

  @Public() @Throttle(STRICT) @HttpCode(200) @Post('reset-password')
  reset(@Body() dto: ResetPasswordDto) { return this.auth.resetPassword(dto.token, dto.password); }

  @Throttle(STRICT) @HttpCode(200) @Post('change-password')
  change(@CurrentUser() u: AuthUser, @Body() dto: ChangePasswordDto) { return this.auth.changePassword(u.id, u.sessionId, dto.currentPassword, dto.newPassword); }

  @AllowInactive() @Get('me')
  me(@CurrentUser() u: AuthUser) { return this.users.getPublic(u.id); }
}
