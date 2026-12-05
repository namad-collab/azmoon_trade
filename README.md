# Azmoon Trade

پلتفرم شبیه‌ساز معاملات و آزمون ترید با حالت تمرین، حالت آزمون، پنل کاربر و پنل مدیریت.

## وضعیت پروژه

مخزن شامل دو بخش است:

- `index.html`: نمونه اولیه مرورگری برای بررسی جریان کار نمودار و معاملات؛ داده‌ها ساختگی و localStorage قابل دستکاری است.
- `feat/backend-foundation`: زیرساخت اولیه Next.js، TypeScript، PostgreSQL، Prisma و APIهای احراز هویت و گردش‌کار آزمون.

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

## نکته امنیتی

این پروژه هنوز آماده استفاده عمومی یا معاملات واقعی نیست. موتور Replay سمت سرور، اجرای سفارش و کنترل ریسک سمت سرور، رتبه‌بندی قطعی، rate limiting، تأیید ایمیل، تست امنیت و استقرار عملیاتی هنوز باید تکمیل شوند. داده‌های آینده بازار و اطلاعات محرمانه آزمون نباید به مرورگر شرکت‌کننده ارسال شوند؛ مخفی کردن عناصر در UI به‌تنهایی ضدتقلب نیست.
