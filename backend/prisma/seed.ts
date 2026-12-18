import { PrismaClient } from '@prisma/client';
import { SYSTEM_PERMISSIONS, SYSTEM_ROLE_TEMPLATES } from '../src/common/constants/rbac.constants';

export async function seedRbacBaseline(prisma: PrismaClient): Promise<void> {
  const permissionIdByCode = new Map<string, string>();

  for (const perm of SYSTEM_PERMISSIONS) {
    const upserted = await prisma.permission.upsert({
      where: { code: perm.code },
      update: { module: perm.module, description: perm.description },
      create: { code: perm.code, module: perm.module, description: perm.description },
    });
    permissionIdByCode.set(perm.code, upserted.id);
  }

  for (const template of SYSTEM_ROLE_TEMPLATES) {
    let role = await prisma.role.findFirst({
      where: { businessId: null, code: template.code },
    });

    if (!role) {
      role = await prisma.role.create({
        data: {
          businessId: null,
          code: template.code,
          name: template.name,
          isSystem: true,
        },
      });
    }

    for (const permCode of template.permissions) {
      const permissionId = permissionIdByCode.get(permCode);
      if (!permissionId) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId } },
        update: {},
        create: { roleId: role.id, permissionId },
      });
    }
  }
}

async function main() {
  const prisma = new PrismaClient();
  try {
    await seedRbacBaseline(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  void main();
}
