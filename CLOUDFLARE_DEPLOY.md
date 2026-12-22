# RESTART AI — Cloudflare Workers & Pages Deployment Guide

এই প্রজেক্টটি **Cloudflare Workers (Static Assets)** এবং **Cloudflare Pages** — দুই প্ল্যাটফর্মের জন্যই প্রস্তুত।

## ১. Cloudflare Workers-এ ডিপ্লয় (প্রস্তাবিত — `restart-27-ai`)
`wrangler.jsonc` + `worker.ts` ফাইলগুলো সরাসরি Workers Static Assets ও `/api/*` Edge API রাউটিংয়ের জন্য সেট করা আছে।
- **Build command:** `npm run build` (অথবা `bun run build`)
- **Deploy command:** `npx wrangler deploy`
- **Secret যোগ করুন:** Cloudflare Dashboard → **Workers & Pages → `restart-27-ai` → Settings → Variables and Secrets** → `GEMINI_API_KEYS` (Type: **Secret**) সেভ করুন (কমা-সেপারেটেড Key বা সরাসরি CSV টেক্সট)।
- **Firebase Authorized Domain:** ডিপ্লয় হওয়ার পর পাওয়া `*.workers.dev` (এবং চাইলে কাস্টম ডোমেইন) ডোমেইনটি Firebase Console → **Authentication → Settings → Authorized domains**-এ যোগ করুন।

## ২. Cloudflare Pages-এ ডিপ্লয়
`functions/api/[[path]].ts` ফাইলটি Cloudflare Pages Functions হিসেবে `/api/*` চালায়।
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Secret যোগ করুন:** **Workers & Pages → আপনার Pages প্রজেক্ট → Settings → Variables and Secrets → Production** → `GEMINI_API_KEYS` (Type: **Secret**) সেভ করে Redeploy দিন।
- এক সিক্রেটে ~৮০টি key ধরার পর জায়গা ভরে গেলে `GEMINI_API_KEYS_2` থেকে `GEMINI_API_KEYS_20` পর্যন্ত আরও ব্যাচ যোগ করতে পারবেন।
