import { Prisma } from '@prisma/client';
import { UpdateProfileDto } from './dto/update-profile.dto';

export function personalFields(payload: UpdateProfileDto) {
  return {
    name: payload.name,
    fatherName: payload.fatherName,
    motherName: payload.motherName,
    address: payload.address,
    occupation: payload.occupation,
    mobileNumber: payload.mobileNumber,
    nationalIdNumber: payload.nationalIdNumber,
    nomineeName: payload.nomineeName,
    nomineePhone: payload.nomineePhone,
  } satisfies Prisma.UserUpdateInput;
}
