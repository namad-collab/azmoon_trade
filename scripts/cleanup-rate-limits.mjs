import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

try {
  const now = new Date();
  const result = await prisma.rateLimitBucket.deleteMany({
    where: { expiresAt: { lt: now } },
  });

  process.stdout.write(
    `Removed ${result.count} expired authentication rate-limit bucket(s).\\n`,
  );
} catch (error) {
  console.error("Expired rate-limit cleanup failed", error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
