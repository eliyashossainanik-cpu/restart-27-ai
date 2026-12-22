# RESTART AI — Cloudflare Pages Deployment Guide

এই গাইডটি অনুসরণ করে মাত্র কয়েক মিনিটে **RESTART AI** ওয়েব অ্যাপটি Cloudflare Pages-এ লাইভ করতে পারবেন।

## ১. বিল্ড তৈরি করুন
```bash
npm install
npm run build
```
এটি `dist/` ফোল্ডারে স্ট্যাটিক অ্যাপ তৈরি করবে। API রুটগুলো অটোমেটিক `functions/api/[[path]].ts` থেকে Cloudflare Edge Function হিসেবে চলবে।

## ২. Cloudflare-এ ডিপ্লয় করুন
```bash
npx wrangler login
npx wrangler pages deploy dist --project-name=restart-ai
```
অথবা GitHub রিপোজিটরি যুক্ত করে Cloudflare Dashboard → **Workers & Pages → Create → Pages** নির্বাচন করুন:
- **Build command:** `npm run build`
- **Build output directory:** `dist`

## ৩. `GEMINI_API_KEY` ও শত শত ফ্রি Key (বা সরাসরি CSV) কোথায় দেবেন?
1. ফ্রি Key তৈরি: [Google AI Studio (aistudio.google.com/apikey)](https://aistudio.google.com/apikey)-তে গিয়ে আলাদা ফ্রি Google Cloud Project (বা আলাদা অ্যাকাউন্ট) থেকে যত খুশি (শত শত) ফ্রি API Key নিন — এতে **৳০** খরচ হয়।
2. সবগুলো Key কমা দিয়ে সাজান (`KEY1,KEY2,KEY3,...`) **অথবা সরাসরি আপনার CSV-এর টেক্সট (`label,model,status,key`)** কপি করুন — সার্ভার নিজে থেকেই `failing` রো বাদ দিয়ে শুধু `ok` key গুলো নেবে এবং কাজ অনুযায়ী (`sketch` / `teach` / `video` / `tts`) সেরা মডেলে অটো রাউট করবে।
3. **AI Studio-তে টেস্ট করার জন্য:** বাম/উপরের **Settings → Secrets**-এ গিয়ে `GEMINI_API_KEYS` নামে পেস্ট করুন।
4. **Cloudflare Pages (লাইভ ওয়েবসাইট)-এ দেওয়ার জন্য:** Cloudflare Dashboard → **Workers & Pages → তোমার প্রজেক্ট (restartai) → Settings → Variables and Secrets → Production** → `GEMINI_API_KEYS` (Type: **Secret / Encrypted**) হিসেবে পেস্ট করে Save ও Redeploy করুন, অথবা CLI-তে চালান:
```bash
npx wrangler pages secret put GEMINI_API_KEYS --project-name=restartai
```
*(এক সিক্রেটে ~৮০টি key ধরার পর জায়গা ভরে গেলে `GEMINI_API_KEYS_2` থেকে `GEMINI_API_KEYS_20` পর্যন্ত আরও ব্যাচ যোগ করতে পারবেন—সর্বোচ্চ ২,০০০টি key পর্যন্ত অটো সাপোর্ট করে!)*

## ৪. টাকা ছাড়া (৳০) ১০০+ শিক্ষার্থীর জন্য সেরা সেটআপ
- **গ্লোবাল Firebase শেয়ার্ড ক্যাশ (`/shared_lessons`)**: কোনো শিক্ষার্থী একটি নতুন প্রশ্ন করলে লেসনটি Firebase-এ স্থায়ীভাবে সেভ হয়। পরের সব শিক্ষার্থী একই প্রশ্ন (বা সামান্য বানান ভিন্ন প্রশ্ন) করলে **০টি Gemini API কল** খরচ হয়ে সাথে সাথে ২ডি লেসন দেখা যায়।
- **মাল্টি-কী অটো ফেইলওভার**: `GEMINI_API_KEYS`-এ ২–৪টি ফ্রি প্রজেক্টের key দিলে একটি key-তে `429` লিমিট আসলে সার্ভার সাথে সাথে পরের key দিয়ে কাজ চালায়।
- **অ্যাডমিন প্যানেল ফ্রি প্রিসেট**: অ্যাডমিন অ্যাকাউন্ট দিয়ে Google সাইন ইন করে **"১০০+ স্টুডেন্ট ফ্রি প্রিসেট"** বাটনে চাপ দিন — এতে প্রতিদিন প্রতি শিক্ষার্থী ৮টি নতুন AI প্রশ্ন + আনলিমিটেড ক্যাশ/বিল্ট-ইন লেসন ও ফাস্ট MP3 ভয়েস চালু থাকবে, এবং **৳০** খরচেই দারুণ মান বজায় থাকবে।
- **Cloudflare + Firebase Authorized Domain**: ডিপ্লয় করার পর Cloudflare Pages-এর URL-টি (`your-app.pages.dev`) Firebase Console → **Authentication → Settings → Authorized domains**-এ যোগ করতে ভুলবেন না।
