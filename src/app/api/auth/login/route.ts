import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createSession } from "@/lib/auth";
import { consumeRateLimit, rateLimitResponseHeaders } from "@/lib/rate-limit";

const schema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
});

function tooManyRequests(retryAfterSeconds: number, remaining = 0) {
  return NextResponse.json(
    { error: "تعداد درخواست‌های ورود بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید." },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSeconds),
        "X-RateLimit-Remaining": String(remaining),
      },
    },
  );
}

export async function POST(request: NextRequest) {
  const blocked = rejectCrossOriginMutation(request);
  if (blocked) return blocked;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "ایمیل یا رمز عبور نامعتبر است." }, { status: 400 });
  }

  const email = parsed.data.email.toLowerCase();
  try {
    // The global bucket protects the password-hash endpoint even when an
    // attacker rotates email addresses. The per-email bucket slows targeted
    // password guessing. Neither relies on spoofable forwarded-IP headers.
    const globalLimit = await consumeRateLimit({
      scope: "auth:login:global",
      identifier: "all",
      limit: 600,
      windowMs: 15 * 60 * 1000,
    });
    if (!globalLimit.allowed) return tooManyRequests(globalLimit.retryAfterSeconds, globalLimit.remaining);

    const emailLimit = await consumeRateLimit({
      scope: "auth:login:email",
      identifier: email,
      limit: 8,
      windowMs: 15 * 60 * 1000,
    });
    if (!emailLimit.allowed) return tooManyRequests(emailLimit.retryAfterSeconds, emailLimit.remaining);
  } catch (error) {
    console.error("Login rate-limit storage failed", error);
    return NextResponse.json({ error: "سرویس ورود موقتاً در دسترس نیست." }, { status: 503 });
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    return NextResponse.json({ error: "ایمیل یا رمز عبور اشتباه است." }, { status: 401 });
  }
  await createSession(user.id);
  return NextResponse.json({
    user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role },
  });
}
