# Azmoon Trade

پلتفرم شبیه‌ساز معاملات و آزمون ترید با حالت تمرین، حالت آزمون، پنل کاربر و پنل مدیریت.

## وضعیت پروژه

مخزن شامل نمونه اولیه و نسخه Backend در حال آماده‌سازی انتشار است:

- `index.html`: نمونه اولیه مرورگری؛ داده‌های آن ساختگی و localStorage قابل دستکاری است و نباید برای آزمون رسمی استفاده شود.
- `feat/backend-foundation`: برنامه Next.js، TypeScript، PostgreSQL و Prisma با احراز هویت، آزمون‌های شبیه‌سازی‌شده، Replay سمت سرور با دیتاست مستقل برای هر تایم‌فریم، کنترل ریسک و رتبه‌بندی.
- فایل‌های `Dockerfile` و `deploy/` بسته استقرار تک‌سرور با PostgreSQL و HTTPS خودکار را فراهم می‌کنند؛ هنوز هیچ میزبان یا دامنه‌ای به این مخزن متصل نشده است.

## اجرای نمونه اولیه

فایل `index.html` را مستقیماً در مرورگر باز کنید. نیازی به نصب وابستگی نیست.

## اجرای Backend

نیازمندی: Node.js 20+ و Docker.

1. `npm install`
2. `cp .env.example .env` و تنظیم `JWT_SECRET` تصادفی با حداقل ۳۲ کاراکتر.
3. `docker compose up -d db`
4. `npm run db:generate`
5. `npm run db:migrate`
6. `npm run dev`

جزئیات APIها و ملاحظات امنیتی در [README_BACKEND.md](README_BACKEND.md) آمده است.

## APIهای پیاده‌سازی‌شده در شاخه Backend

- `GET /api/health`
- `POST /api/auth/register`، `POST /api/auth/login`، `POST /api/auth/logout`، `GET /api/auth/me`
- `POST /api/organizer/request`
- `GET /api/challenges` و `POST /api/challenges`
- `POST /api/challenges/:id/join`
- `GET /api/admin/organizers/pending`
- `POST /api/admin/users/:id/approve-organizer`
- `GET /api/admin/challenges/pending`
- `POST /api/admin/challenges/:id/review`

## نکته انتشار و امنیت

این پروژه فقط شبیه‌ساز آموزشی است و هیچ معامله واقعی یا اتصال به کارگزار انجام نمی‌دهد. Backend، Replay و کنترل ریسک شبیه‌سازی‌شده، رتبه‌بندی و rate limiting پایگاه‌داده‌ای پیاده‌سازی شده‌اند؛ ثبت‌نام عمومی در تنظیمات تولید به‌صورت پیش‌فرض بسته است و فقط با `REGISTRATION_ENABLED=true` باز می‌شود. بااین‌حال تأیید ایمیل، بازیابی رمز، بازبینی امنیت مستقل، تست بار، پایش و بازیابی نسخه پشتیبان هنوز پیش‌نیاز انتشار عمومی گسترده‌اند. تا تکمیل این موارد، فقط بتای محدود و تحت نظارت مناسب است. راهنمای استقرار: [deploy/README.md](deploy/README.md). داده‌های آینده بازار و اطلاعات محرمانه آزمون نباید به مرورگر شرکت‌کننده ارسال شوند؛ مخفی کردن عناصر در UI به‌تنهایی ضدتقلب نیست.
