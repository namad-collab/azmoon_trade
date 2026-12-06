import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { rejectCrossOriginMutation } from "@/lib/request-security";
import { parseReplayCsv } from "@/lib/replay-csv";
import { isSupportedReplayTimeframe } from "@/lib/replay-validation.js";

export const runtime = "nodejs";

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const requestSchema = z.object({
  challengeId: z.string().uuid(),
  timeframe: z.string().refine(isSupportedReplayTimeframe, "تایم‌فریم پشتیبانی نمی‌شود."),
});

export async function POST(request: NextRequest) {
  const blocked = rejectCrossOriginMutation(request);
  if (blocked) return blocked;

  const admin = await getCurrentUser();
  if (!admin || admin.role !== "ADMIN") {
    return NextResponse.json({ error: "فقط مدیر می‌تواند دیتاست تاریخی بارگذاری کند." }, { status: 403 });
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_UPLOAD_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "حجم درخواست بیش از حد مجاز است (حداکثر ۲۰ مگابایت)." }, { status: 413 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "فرم بارگذاری یا فایل ارسالی معتبر نیست." }, { status: 400 });
  }

  const parsedRequest = requestSchema.safeParse({
    challengeId: form.get("challengeId"),
    timeframe: form.get("timeframe"),
  });
  const file = form.get("file");
  if (!parsedRequest.success || !(file instanceof File)) {
    return NextResponse.json({ error: "شناسه آزمون، تایم‌فریم یا فایل CSV معتبر نیست." }, { status: 400 });
  }
  if (!file.name.toLowerCase().endsWith(".csv")) {
    return NextResponse.json({ error: "فقط فایل با پسوند CSV پذیرفته می‌شود." }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "فایل CSV خالی است." }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: "حجم فایل از سقف ۲۰ مگابایت بیشتر است." }, { status: 413 });
  }

  const { challengeId, timeframe } = parsedRequest.data;
  let rows: ReturnType<typeof parseReplayCsv>;
  try {
    rows = parseReplayCsv(await file.text(), { timeframe });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "اعتبارسنجی CSV ناموفق بود.",
    }, { status: 400 });
  }

  try {
    await prisma.$transaction(async (tx) => {
      const challenge = await tx.challenge.findUnique({
        where: { id: challengeId },
        select: {
          id: true,
          status: true,
          allowedTimeframes: true,
          _count: { select: { participants: true, accounts: true } },
        },
      });
      if (!challenge) throw new Error("آزمون موردنظر پیدا نشد.");
      if (!["DRAFT", "PENDING_REVIEW"].includes(challenge.status)) {
        throw new Error("پس از انتشار یا رد آزمون امکان تغییر دیتاست وجود ندارد.");
      }
      if (!challenge.allowedTimeframes.includes(timeframe)) {
        throw new Error("این تایم‌فریم در تنظیمات آزمون مجاز نیست.");
      }
      if (challenge._count.participants !== 0 || challenge._count.accounts !== 0) {
        throw new Error("پس از ایجاد حساب یا شرکت‌کننده، جایگزینی دیتاست مجاز نیست.");
      }

      await tx.challengeReplayCandle.deleteMany({ where: { challengeId, timeframe } });
      for (let offset = 0; offset < rows.length; offset += 1000) {
        await tx.challengeReplayCandle.createMany({
          data: rows.slice(offset, offset + 1000).map((row) => ({
            challengeId,
            timeframe,
            ...row,
          })),
        });
      }
      await tx.auditLog.create({
        data: {
          actorUserId: admin.id,
          action: "REPLAY_DATASET_IMPORTED",
          entityType: "Challenge",
          entityId: challengeId,
          metadata: {
            rowCount: rows.length,
            timeframe,
            firstCandleAt: rows[0].openedAt.toISOString(),
            lastCandleAt: rows[rows.length - 1].openedAt.toISOString(),
            sourceFileName: file.name.slice(0, 255),
            uploadMethod: "ADMIN_PANEL",
          },
        },
      });
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10_000,
      timeout: 120_000,
    });

    return NextResponse.json({
      success: true,
      challengeId,
      timeframe,
      rowCount: rows.length,
      firstCandleAt: rows[0].openedAt.toISOString(),
      lastCandleAt: rows[rows.length - 1].openedAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "درخواست هم‌زمانی رخ داد؛ دوباره تلاش کنید." }, { status: 409 });
    }
    const message = error instanceof Error ? error.message : "";
    const expected = [
      "آزمون موردنظر پیدا نشد.",
      "پس از انتشار یا رد آزمون امکان تغییر دیتاست وجود ندارد.",
      "این تایم‌فریم در تنظیمات آزمون مجاز نیست.",
      "پس از ایجاد حساب یا شرکت‌کننده، جایگزینی دیتاست مجاز نیست.",
    ];
    if (expected.includes(message)) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    console.error("Admin replay CSV upload failed", error);
    return NextResponse.json({ error: "ثبت دیتاست انجام نشد؛ خطای داخلی رخ داده است." }, { status: 500 });
  }
}
