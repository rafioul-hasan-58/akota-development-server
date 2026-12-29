import { ForbiddenException } from '@nestjs/common';
import { Prisma, Role, UserStatus } from '@prisma/client';

export type UserActor = { id: string; role: Role };
export const ACTIVE_USER: Prisma.UserWhereInput = { status: UserStatus.ACTIVE };

export function visibleUsers(actor: UserActor): Prisma.UserWhereInput {
  if (actor.role === Role.SUPER_ADMIN) return {};
  if (actor.role === Role.ADMIN)
    return { OR: [{ role: Role.USER }, { id: actor.id }] };
  throw new ForbiddenException('Administrator access required');
}

export function assertUserAccess(
  actor: UserActor,
  target: UserActor,
  mutation = false,
) {
  visibleUsers(actor);
  if (
    actor.role === Role.ADMIN &&
    target.role !== Role.USER &&
    actor.id !== target.id
  ) {
    throw new ForbiddenException(
      'Admins can manage members and their own profile only',
    );
  }
  if (mutation && target.role === Role.SUPER_ADMIN && actor.id !== target.id) {
    throw new ForbiddenException('Another super admin cannot be modified');
  }
}

export const USER_PROFILE_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  status: true,
  membershipNumber: true,
  fatherName: true,
  motherName: true,
  address: true,
  occupation: true,
  mobileNumber: true,
  nationalIdNumber: true,
  nomineeName: true,
  nomineePhone: true,
  shares: true,
  createdAt: true,
} satisfies Prisma.UserSelect;
