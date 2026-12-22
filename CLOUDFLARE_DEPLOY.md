# RESTART AI — Cloudflare Pages Deployment Guide

এই গাইডটি অনুসরণ করে **RESTART AI** সরাসরি **Cloudflare Pages (`restartai.pages.dev`)**-এ চালাতে পারবেন।

## ১. Cloudflare Pages সেটআপ
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- API রুটগুলো স্বয়ংক্রিয়ভাবে `functions/api/[[path]].ts` থেকে Cloudflare Pages Functions হিসেবে চলে।

## ২. GitHub রিপোজিটরি কানেক্ট না হলে (Branch না আসলে)
- GitHub-এ `https://github.com/settings/installations` খুলে **Cloudflare Pages** অ্যাপের **Configure**-এ গিয়ে কাঙ্ক্ষিত রিপোজিটরি (যেমন `restart-27-ai`) অনুমোদন করে **Save** করুন, তারপর Pages ড্যাশবোর্ড রিফ্রেশ করে কানেক্ট দিন।
- অথবা আগে থেকে কানেক্টেড বিল্ড থেকে সরাসরি Pages-এ ডিপ্লয় করতে চাইলে Deploy command ব্যবহার করুন:
  ```bash
  npx wrangler pages deploy dist --project-name=restartai
  ```

## ৩. `GEMINI_API_KEYS` Secret সেটআপ
- **Workers & Pages → `restartai` → Settings → Variables and Secrets → Production** → `GEMINI_API_KEYS` (Type: **Secret**) হিসেবে পেস্ট করে Save ও নতুন করে ডিপ্লয় দিন।
- একটি সিক্রেটে ~৮০টি key ধরার পর জায়গা ভরে গেলে `GEMINI_API_KEYS_2` থেকে `GEMINI_API_KEYS_20` পর্যন্ত যোগ করতে পারবেন (CSV `failing` রো সার্ভার নিজে থেকেই বাদ দেয়)।
