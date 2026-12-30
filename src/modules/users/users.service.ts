import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AdminUpdateProfileDto } from '../../auth/dto/update-profile.dto';
import { personalFields } from '../../auth/profile-fields';
import {
  ListUsersQuery,
  UserStatus,
  UpdateUserStatusDto,
  UpdateUserRoleDto,
} from './user-management.dto';
import {
  assertUserAccess,
  UserActor,
  USER_PROFILE_SELECT,
  visibleUsers,
} from './user-access';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}
  async list(actor: UserActor, query: ListUsersQuery) {
    const filters: Prisma.UserWhereInput[] = [visibleUsers(actor)];
    if (query.status !== UserStatus.ALL) filters.push({ status: query.status });
    if (query.role) filters.push({ role: query.role });
    if (query.search)
      filters.push({
        OR: ['name', 'email', 'membershipNumber', 'mobileNumber'].map(
          (field) => ({
            [field]: { contains: query.search, mode: 'insensitive' },
          }),
        ),
      });
    const where: Prisma.UserWhereInput = { AND: filters };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: USER_PROFILE_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    };
  }
  async get(actor: UserActor, id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: USER_PROFILE_SELECT,
    });
    if (!user) throw new NotFoundException('User not found');
    assertUserAccess(actor, user);
    return user;
  }
  async update(actor: UserActor, id: string, dto: AdminUpdateProfileDto) {
    const user = await this.get(actor, id);
    assertUserAccess(actor, user, true);
    if (!Object.values(dto).some((value) => value !== undefined))
      throw new BadRequestException('Provide at least one profile field');
    try {
      return await this.prisma.user.update({
        where: { id, role: user.role },
        data: { ...personalFields(dto), shares: dto.shares },
        select: USER_PROFILE_SELECT,
      });
    } catch (error) {
      this.rethrowUpdate(error);
    }
  }
  async updateStatus(actor: UserActor, id: string, dto: UpdateUserStatusDto) {
    const user = await this.get(actor, id);
    assertUserAccess(actor, user, true);
    if (actor.id === id)
      throw new ForbiddenException('You cannot change your own account status');
    if (user.role === Role.SUPER_ADMIN)
      throw new ForbiddenException('Super admin status cannot be changed');
    if (user.status === dto.status) return user;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.user.update({
          where: { id, role: user.role, status: user.status },
          data: { status: dto.status },
          select: USER_PROFILE_SELECT,
        });
        await tx.otp.deleteMany({ where: { userId: id } });
        return updated;
      });
    } catch (error) {
      this.rethrowUpdate(error);
    }
  }
  async updateRole(actor: UserActor, id: string, dto: UpdateUserRoleDto) {
    if (actor.role !== Role.SUPER_ADMIN)
      throw new ForbiddenException('Only super admins can change roles');
    if (actor.id === id)
      throw new ForbiddenException('You cannot change your own role');
    if (dto.role !== Role.ADMIN && dto.role !== Role.USER)
      throw new BadRequestException('Role must be ADMIN or USER');
    const user = await this.get(actor, id);
    if (user.role === Role.SUPER_ADMIN)
      throw new ForbiddenException('Super admin roles cannot be changed');
    if (user.role === dto.role) return user;
    try {
      // AuthGuard reads the current database role on each request.
      return await this.prisma.user.update({
        where: { id, role: user.role },
        data: { role: dto.role },
        select: USER_PROFILE_SELECT,
      });
    } catch (error) {
      this.rethrowUpdate(error);
    }
  }

  private rethrowUpdate(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ['P2025', 'P2034'].includes(error.code)
    )
      throw new ConflictException('User changed. Refresh and retry.');
    throw error;
  }
}
