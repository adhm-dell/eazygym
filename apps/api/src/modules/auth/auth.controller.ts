import {
  Controller,
  Post,
  Get,
  Body,
  Req,
  Res,
  UseGuards,
  UnauthorizedException,
  ForbiddenException,
  HttpCode,
  HttpStatus,
} from "@nestjs/common";
import { Response, Request } from "express";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { AuthService } from "./auth.service";
import { Public } from "../../common/decorators/public.decorator";
import { NoGymContext } from "../../common/decorators/no-gym-context.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import {
  LoginRequestSchema,
  MemberLoginRequestSchema,
  type LoginRequest,
  type MemberLoginRequest,
} from "@gym/contracts";

type PortalType = "staff" | "coach" | "member";

function resolvePortal(req: Request): PortalType | null {
  const raw = String(req.headers["x-portal"] || "").trim().toLowerCase();
  if (raw === "staff" || raw === "coach" || raw === "member") {
    return raw;
  }
  return null;
}

function getRefreshCookieName(portal: PortalType | null): string {
  if (portal === "staff") return "staff_refresh_token";
  if (portal === "coach") return "coach_refresh_token";
  if (portal === "member") return "member_refresh_token";
  return "refresh_token";
}

function assertPortalRole(portal: PortalType | null, role: string) {
  if (!portal) return;
  if (portal === "coach" && role !== "COACH") {
    throw new ForbiddenException({
      statusCode: 403,
      code: "PORTAL_ACCESS_DENIED",
      message:
        "هذا الحساب غير مصرح له بالدخول إلى بوابة المدربين (مخصص لحسابات المدربين فقط).",
    });
  }
  if (
    portal === "staff" &&
    !["SUPER_ADMIN", "GYM_ADMIN", "RECEPTION"].includes(role)
  ) {
    throw new ForbiddenException({
      statusCode: 403,
      code: "PORTAL_ACCESS_DENIED",
      message:
        "هذا الحساب غير مصرح له بالدخول إلى لوحة الإدارة والاستقبال (يرجى استخدام البوابة المخصصة لدورك).",
    });
  }
  if (portal === "member" && role !== "MEMBER") {
    throw new ForbiddenException({
      statusCode: 403,
      code: "PORTAL_ACCESS_DENIED",
      message: "هذا الحساب غير مصرح له بالدخول إلى بوابة الأعضاء.",
    });
  }
}

@ApiTags("Auth")
@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post("switch")
  @ApiOperation({ summary: "Switch user in development/portal and return access token" })
  async switchUser(
    @Req() req: Request,
    @Body() body: { email?: string; staffId?: string; memberPhone?: string; memberId?: string; memberCode?: string },
    @Res({ passthrough: true }) res: Response
  ) {
    const portal = resolvePortal(req);
    const result = await this.authService.switchUser(
      body.email,
      body.staffId,
      body.memberPhone,
      body.memberId,
      body.memberCode
    );
    assertPortalRole(portal, result.user.role);
    const cookieName = getRefreshCookieName(portal);
    res.cookie(cookieName, result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 3600 * 1000,
    });
    return {
      accessToken: result.accessToken,
      user: result.user,
      gym: result.gym,
    };
  }

  @Public()
  @Post("login")
  @ApiOperation({ summary: "Staff login with email and password" })
  async loginStaff(
    @Req() req: Request,
    @Body(new ZodValidationPipe(LoginRequestSchema)) dto: LoginRequest,
    @Res({ passthrough: true }) res: Response
  ) {
    const portal = resolvePortal(req);
    const result = await this.authService.loginStaff(dto);

    // Strictly enforce portal role isolation BEFORE setting any session cookie
    assertPortalRole(portal, result.user.role);

    const cookieName = getRefreshCookieName(portal);
    res.cookie(cookieName, result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 3600 * 1000,
    });

    return {
      accessToken: result.accessToken,
      user: result.user,
      gym: result.gym,
    };
  }

  @Public()
  @Post("member/login")
  @ApiOperation({ summary: "Member login with phone and password" })
  async loginMember(
    @Req() req: Request,
    @Body(new ZodValidationPipe(MemberLoginRequestSchema)) dto: MemberLoginRequest,
    @Res({ passthrough: true }) res: Response
  ) {
    const portal = resolvePortal(req);
    const result = await this.authService.loginMember(dto);

    assertPortalRole(portal, "MEMBER");

    const cookieName = getRefreshCookieName(portal);
    res.cookie(cookieName, result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 3600 * 1000,
    });

    return {
      accessToken: result.accessToken,
      member: result.member,
      gym: result.gym,
    };
  }

  @Public()
  @Post("refresh")
  @ApiOperation({ summary: "Rotate refresh token and issue new access token" })
  async refresh(
    @Req() req: Request,
    @Body("refreshToken") bodyToken: string,
    @Res({ passthrough: true }) res: Response
  ) {
    const portal = resolvePortal(req);
    const cookieName = getRefreshCookieName(portal);
    const refreshToken = (req.cookies && req.cookies[cookieName]) || bodyToken;
    if (!refreshToken) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: "UNAUTHORIZED",
        message: "No refresh token provided",
      });
    }

    const result = await this.authService.refreshTokens(refreshToken);

    try {
      assertPortalRole(portal, result.role);
    } catch (err) {
      res.clearCookie(cookieName, { path: "/" });
      throw err;
    }

    res.cookie(cookieName, result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 3600 * 1000,
    });

    return { accessToken: result.accessToken, role: result.role };
  }

  @Public()
  @Post("logout")
  @ApiOperation({ summary: "Logout and revoke refresh token" })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const portal = resolvePortal(req);
    const cookieName = getRefreshCookieName(portal);
    res.clearCookie(cookieName, { path: "/" });
    // Also clean legacy shared cookie if present
    res.clearCookie("refresh_token", { path: "/" });
    return { success: true };
  }
}

@ApiTags("Auth")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@NoGymContext()
@Controller()
export class MeController {
  constructor(private readonly authService: AuthService) {}

  @Get("me")
  @ApiOperation({ summary: "Get current authenticated user profile and gym settings" })
  async getMe(@CurrentUser() user: any) {
    return this.authService.getMe(user.sub || user.id, user.role);
  }

  @Get("auth/me")
  @ApiOperation({ summary: "Get current authenticated user profile (alias)" })
  async getAuthMe(@CurrentUser() user: any) {
    return this.authService.getMe(user.sub || user.id, user.role);
  }
}
