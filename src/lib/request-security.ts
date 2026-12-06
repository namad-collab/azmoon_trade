import { NextRequest, NextResponse } from "next/server";
import { originPolicy } from "@/lib/origin-policy";

/**
 * Reject browser mutations that do not originate from the configured application origin.
 * Set APP_URL to the canonical origin, for example https://example.com.
 */
export function rejectCrossOriginMutation(request: NextRequest): NextResponse | null {
  const status = originPolicy({
    fetchSite: request.headers.get("sec-fetch-site"),
    origin: request.headers.get("origin"),
    appUrl: process.env.APP_URL,
  });

  if (status === null) return null;
  if (status === 503) {
    return NextResponse.json({ error: "تنظیمات امنیتی سرور کامل نیست." }, { status });
  }
  return NextResponse.json({ error: "درخواست از مبدأ غیرمجاز پذیرفته نیست." }, { status });
}
