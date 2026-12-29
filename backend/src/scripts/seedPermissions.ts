import { disconnectPrisma, prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";
import { ensureSystemPermissions, syncSystemRoleTemplates } from "../modules/rbac/rbac.service.js";

async function main(): Promise<void> {
  const map = await ensureSystemPermissions(prisma);
  const backfilled = await syncSystemRoleTemplates(prisma);
  logger.info(
    { permissionsCount: map.size, rolePermissionsBackfilled: backfilled },
    "System permissions catalog synchronized"
  );
}

main()
  .catch((err) => {
    logger.error({ err }, "Failed to seed system permissions");
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
