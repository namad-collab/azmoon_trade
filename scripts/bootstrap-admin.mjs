import bcrypt from "bcryptjs";
import { Prisma, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const displayName = process.env.ADMIN_DISPLAY_NAME?.trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Error("Set a valid ADMIN_EMAIL.");
  }
  if (!password || password.length < 12 || password.length > 128) {
    throw new Error("ADMIN_PASSWORD must contain between 12 and 128 characters.");
  }
  if (!displayName || displayName.length > 80) {
    throw new Error("Set ADMIN_DISPLAY_NAME (1-80 characters).");
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const admin = await prisma.$transaction(async (tx) => {
    const count = await tx.user.count({ where: { role: "ADMIN" } });
    if (count > 0) throw new Error("An administrator already exists; bootstrap is disabled.");
    return tx.user.create({
      data: { email, passwordHash, displayName, role: "ADMIN" },
      select: { id: true, email: true, displayName: true, role: true },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  process.stdout.write(`Created initial administrator: ${admin.email} (id: ${admin.id})\n`);
}

main()
  .catch((error) => {
    process.stderr.write(`Administrator bootstrap failed: ${error instanceof Error ? error.message : "unknown error"}\n`);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
