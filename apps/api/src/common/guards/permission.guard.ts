import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../decorators/require-permission.decorator';
import { JwtPayload, UserType } from '@zuno/shared-types';
import { hasRolePermission } from '../rbac/role-permissions';

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    const { user } = context
      .switchToHttp()
      .getRequest<{ user: JwtPayload }>();
    if (!user) {
      throw new ForbiddenException('User authentication context missing');
    }

    if (
      user.userType === UserType.OWNER ||
      user.userType === UserType.ADMIN ||
      user.isPlatformAdmin
    ) {
      return true;
    }

    const allowed = hasRolePermission(
      user.userType,
      user.permissions,
      requiredPermissions,
    );

    if (!allowed) {
      throw new ForbiddenException(
        `Access denied for role ${user.userType}. Required permission(s): ${requiredPermissions.join(', ')}`,
      );
    }

    return true;
  }
}
