import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createSession } from "@/lib/auth";
import { consumeRateLimit } from "@/lib/rate-limit";

const schema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(12).max(128),
  displayName: z.string().trim().min(2).max(60),
});

export async function POST(request: NextRequest) {
  const blocked = rejectCrossOriginMutation(request);
  if (blocked) return blocked;

  if (process.env.REGISTRATION_ENABLED !== "true") {
    return NextResponse.json(
      { error: "ثبت‌نام کاربران در حال حاضر غیرفعال است." },
      { status: 403 },
    );
  }

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "اطلاعات نامعتبر است؛ رمز عبور باید حداقل ۱۲ کاراکتر باشد." },
      { status: 400 },
    );
  }

  const email = parsed.data.email.toLowerCase();

  try {
    // A global bucket limits bulk account creation; a per-email bucket keeps
    // repeated attempts against one address inexpensive and predictable.
    const globalLimit = await consumeRateLimit({
      scope: "auth:register:global",
      identifier: "all",
      limit: 100,
      windowMs: 60 * 60 * 1000,
    });
    if (!globalLimit.allowed) {
      return NextResponse.json(
        { error: "ظرفیت ثبت‌نام موقتاً تکمیل شده است؛ بعداً دوباره تلاش کنید." },
        { status: 429, headers: { "Retry-After": String(globalLimit.retryAfterSeconds) } },
      );
    }

    const emailLimit = await consumeRateLimit({
      scope: "auth:register:email",
      identifier: email,
      limit: 3,
      windowMs: 60 * 60 * 1000,
    });
    if (!emailLimit.allowed) {
      return NextResponse.json(
        { error: "تعداد تلاش‌های ثبت‌نام برای این ایمیل بیش از حد مجاز است." },
        { status: 429, headers: { "Retry-After": String(emailLimit.retryAfterSeconds) } },
      );
    }
  } catch (error) {
    console.error("Registration rate-limit storage failed", error);
    return NextResponse.json({ error: "سرویس ثبت‌نام موقتاً در دسترس نیست." }, { status: 503 });
  }

  const exists = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (exists) {
    return NextResponse.json({ error: "این ایمیل قبلاً ثبت شده است." }, { status: 409 });
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 12);
  try {
    const user = await prisma.user.create({
      data: { email, passwordHash, displayName: parsed.data.displayName },
      select: { id: true, email: true, displayName: true, role: true },
    });
    await createSession(user.id);
    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    // The preflight lookup is only a friendly response; the unique index is
    // the concurrency-safe authority when two registrations race.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "این ایمیل قبلاً ثبت شده است." }, { status: 409 });
    }
    console.error("Registration failed", error);
    return NextResponse.json({ error: "ثبت‌نام انجام نشد؛ خطای داخلی رخ داده است." }, { status: 500 });
  }
}
