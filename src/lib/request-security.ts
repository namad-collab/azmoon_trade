import { NextRequest, NextResponse } from "next/server";

/**
 * Reject cross-site browser requests before a state-changing route performs work.
 * APP_URL must be the canonical application origin (for example https://example.com).
 */
export function rejectCrossOriginMutation(request: NextRequest): NextResponse | null {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") {
    return NextResponse.json({ error: "درخواست از مبدأ غیرمجاز پذیرفته نیست." }, { status: 403 });
  }

  const origin = request.headers.get("origin");
  if (!origin) return null;

  const configuredUrl = process.env.APP_URL;
  if (!configuredUrl) {
    return NextResponse.json({ error: "تنظیمات امنیتی سرور کامل نیست." }, { status: 503 });
  }

  try {
    const expectedOrigin = new URL(configuredUrl).origin;
    if (new URL(origin).origin !== expectedOrigin) {
      return NextResponse.json({ error: "درخواست از مبدأ غیرمجاز پذیرفته نیست." }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ error: "مبدأ درخواست نامعتبر است." }, { status: 403 });
  }

  return null;
}
