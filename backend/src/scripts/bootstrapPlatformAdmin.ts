import "dotenv/config";
import { z } from "zod";
import { disconnectPrisma, prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";
import { hashPassword } from "../lib/security.js";
import { emailSchema, optionalPhoneSchema, passwordSchema } from "../lib/validation.js";

const bootstrapSchema = z.object({
  fullName: z.string().trim().min(2, "PLATFORM_ADMIN_FULL_NAME must be at least 2 characters").max(150),
  email: emailSchema,
  password: passwordSchema,
  phone: optionalPhoneSchema,
});

function readCliArg(flag: string): string | undefined {
  const prefix = `--${flag}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : undefined;
}

async function main(): Promise<void> {
  const parsed = bootstrapSchema.safeParse({
    fullName: readCliArg("fullName") ?? process.env.PLATFORM_ADMIN_FULL_NAME,
    email: readCliArg("email") ?? process.env.PLATFORM_ADMIN_EMAIL,
    password: readCliArg("password") ?? process.env.PLATFORM_ADMIN_PASSWORD,
    phone: readCliArg("phone") ?? process.env.PLATFORM_ADMIN_PHONE ?? null,
  });

  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(
      `Missing or invalid Platform Admin inputs (${issues}). Pass --fullName=... --email=... --password=... [--phone=10digits] or set PLATFORM_ADMIN_* env vars.`
    );
  }

  const existing = await prisma.platformAdmin.findUnique({
    where: { email: parsed.data.email },
    select: { id: true, email: true },
  });

  if (existing) {
    logger.info({ email: existing.email, id: existing.id }, "Platform Super Admin already exists");
    return;
  }

  const passwordHash = await hashPassword(parsed.data.password);

  const created = await prisma.$transaction(async (tx) => {
    const admin = await tx.platformAdmin.create({
      data: {
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        passwordHash,
        phone: parsed.data.phone ?? null,
        role: "PLATFORM_SUPER_ADMIN",
        status: "ACTIVE",
      },
      select: { id: true, fullName: true, email: true, role: true, status: true },
    });

    await tx.platformAuditLog.create({
      data: {
        platformAdminId: admin.id,
        category: "Governance",
        outcome: "Success",
        action: "PLATFORM_ADMIN_BOOTSTRAPPED",
        entityType: "PlatformAdmin",
        entityId: admin.id,
        newValues: { fullName: admin.fullName, email: admin.email, role: admin.role },
      },
    });

    return admin;
  });

  logger.info({ id: created.id, email: created.email }, "Platform Super Admin bootstrapped successfully");
}

main()
  .catch((err) => {
    logger.error({ err }, "Failed to bootstrap Platform Super Admin");
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
