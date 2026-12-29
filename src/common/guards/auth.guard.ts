import { ConfigService } from '@nestjs/config';
import { EnvConfig } from '../../config/env.schema';
import { credentialTag } from '../../auth/credential-tag';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role, UserStatus } from '@prisma/client';
import { Request } from 'express';
import { ROLES_KEY } from '../../core/constants';
import { PrismaService } from '../../prisma/prisma.service';

export interface JwtPayload {
  id: string;
  email: string;
  role: Role;
  credential: string;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<EnvConfig, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();

    // 1. Authenticate (Verify JWT token)
    const payload = await this.authenticate(request);
    request['user'] = payload;

    // 2. Authorize (Check role-based permissions)
    const isAuthorized = this.authorize(context, payload.role);
    if (!isAuthorized) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }

    return true;
  }

  private async authenticate(request: Request): Promise<JwtPayload> {
    const authHeader = request.headers.authorization;

    if (!authHeader) {
      throw new UnauthorizedException('You are not authorized');
    }

    const [type, token] = authHeader.split(/\s+/);

    if (type.toLowerCase() !== 'bearer' || !token) {
      throw new UnauthorizedException('You are not authorized');
    }

    try {
      const payload = await this.jwtService.verifyAsync<JwtPayload>(token);
      if (
        !/^[a-f0-9]{24}$/i.test(payload.id ?? '') ||
        typeof payload.credential !== 'string'
      ) {
        throw new UnauthorizedException('Invalid token');
      }
      const user = await this.prisma.user.findUnique({
        where: { id: payload.id },
        select: {
          id: true,
          email: true,
          role: true,
          password: true,
          status: true,
        },
      });
      if (
        !user ||
        user.status === UserStatus.TERMINATED ||
        credentialTag(
          user.password,
          this.config.get('JWT_ACCESS_SECRET', { infer: true }),
        ) !== payload.credential
      ) {
        throw new UnauthorizedException('Session expired');
      }
      return {
        id: user.id,
        email: user.email,
        role: user.role,
        credential: payload.credential,
      };
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
  }

  private authorize(context: ExecutionContext, userRole: Role): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    return requiredRoles.includes(userRole);
  }
}
