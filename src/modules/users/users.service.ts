import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role, UserStatus as AccountStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AdminUpdateProfileDto } from '../../auth/dto/update-profile.dto';
import { CLEAR_RECOVERY } from '../../auth/recovery.constants';
import {
  ListUsersQuery,
  UserStatus,
  UpdateUserStatusDto,
} from './user-management.dto';
import {
  ACTIVE_USER,
  NOT_DELETED_USER,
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
    if (query.status === UserStatus.ACTIVE) filters.push(ACTIVE_USER);
    if (query.status === UserStatus.TERMINATED)
      filters.push({
        AND: [NOT_DELETED_USER, { status: AccountStatus.TERMINATED }],
      });
    if (query.status === UserStatus.DELETED)
      filters.push({ deletedAt: { not: null } });
    if (query.role) filters.push({ role: query.role });
    if (query.search) {
      filters.push({
        OR: ['name', 'email', 'membershipNumber', 'mobileNumber'].map(
          (field) => ({
            [field]: { contains: query.search, mode: 'insensitive' },
          }),
        ),
      });
    }
    const where: Prisma.UserWhereInput = { AND: filters };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
          membershipNumber: true,
          mobileNumber: true,
          purchasedShareCount: true,
          monthlyInstallmentAmount: true,
          createdAt: true,
          updatedAt: true,
          deletedAt: true,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      items: items.map((user) => ({
        ...user,
        status: user.status ?? AccountStatus.ACTIVE,
      })),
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
    return { ...user, status: user.status ?? AccountStatus.ACTIVE };
  }

  async update(actor: UserActor, id: string, dto: AdminUpdateProfileDto) {
    const user = await this.get(actor, id);
    assertUserAccess(actor, user, true);
    if (user.deletedAt)
      throw new ConflictException('Deleted users cannot be updated');
    if (!Object.values(dto).some((value) => value !== undefined))
      throw new BadRequestException('Provide at least one profile field');
    // Explicit whitelist also protects internal callers from assigning security fields.
    const data = {
      name: dto.name,
      fatherName: dto.fatherName,
      motherName: dto.motherName,
      permanentAddress: dto.permanentAddress,
      presentAddress: dto.presentAddress,
      occupation: dto.occupation,
      mobileNumber: dto.mobileNumber,
      nationalIdNumber: dto.nationalIdNumber,
      nomineeName: dto.nomineeName,
      nomineeRelationship: dto.nomineeRelationship,
      nomineeMobileNumber: dto.nomineeMobileNumber,
      purchasedShareCount: dto.purchasedShareCount,
      monthlyInstallmentAmount: dto.monthlyInstallmentAmount,
    } satisfies Prisma.UserUpdateInput;
    try {
      const updated = await this.prisma.user.update({
        where: { id, role: user.role, AND: [NOT_DELETED_USER] },
        data,
        select: USER_PROFILE_SELECT,
      });
      return { ...updated, status: updated.status ?? AccountStatus.ACTIVE };
    } catch (error) {
      this.rethrowUpdate(error);
    }
  }

  async delete(actor: UserActor, id: string) {
    const user = await this.get(actor, id);
    assertUserAccess(actor, user, true);
    if (actor.id === id)
      throw new ForbiddenException('You cannot delete your own account');
    if (user.role === Role.SUPER_ADMIN)
      throw new ForbiddenException('Super admin accounts cannot be deleted');
    if (user.deletedAt)
      return {
        id: user.id,
        deletedAt: user.deletedAt,
        deletedBy: user.deletedBy,
      };
    try {
      return await this.prisma.user.update({
        where: { id, role: user.role, AND: [NOT_DELETED_USER] },
        data: {
          deletedAt: new Date(),
          deletedBy: actor.id,
          sessionVersion: randomUUID(),
          ...CLEAR_RECOVERY,
        },
        select: { id: true, deletedAt: true, deletedBy: true },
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
    if (user.deletedAt)
      throw new ConflictException(
        'Deleted users cannot be reactivated through status updates',
      );
    const currentStatus = user.status ?? AccountStatus.ACTIVE;
    if (currentStatus === dto.status) return user;
    const statusSnapshot: Prisma.UserWhereInput =
      currentStatus === AccountStatus.ACTIVE
        ? {
            OR: [
              { status: AccountStatus.ACTIVE },
              { status: null },
              { status: { isSet: false } },
            ],
          }
        : { status: currentStatus };
    try {
      return await this.prisma.user.update({
        where: { id, role: user.role, AND: [NOT_DELETED_USER, statusSnapshot] },
        data: {
          status: dto.status,
          sessionVersion: randomUUID(),
          ...CLEAR_RECOVERY,
        },
        select: USER_PROFILE_SELECT,
      });
    } catch (error) {
      this.rethrowUpdate(error);
    }
  }

  private rethrowUpdate(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2025'
    ) {
      throw new ConflictException(
        'User changed or was deleted. Refresh and retry.',
      );
    }
    throw error;
  }
}
