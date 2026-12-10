# TELCOMFORT boshqaruv PIN sozlamasi

Bu papkadagi Edge Function PIN-kodni server tomonda tekshiradi. PIN hech qachon HTML/JavaScript fayliga yozilmaydi.

## 1. SQL jadvalini yaratish
Supabase loyihasida SQL Editor ni oching. `supabase/migrations/20261211_admin_pin_attempts.sql` faylidagi SQL kodni to‘liq joylab, Run bosing.

## 2. Edge Function ni yaratish
Supabase → Edge Functions → Deploy a new function → Via Editor.
Funksiya nomi: `admin-pin`.
`supabase/functions/admin-pin/index.ts` faylidagi kodni to‘liq joylang va Deploy qiling.

## 3. Maxfiy sozlamalarni kiritish
Edge Functions → Secrets bo‘limida quyidagi nomlarni kiriting:
- `TELCOMFORT_ADMIN_PIN` = siz tanlagan 4 xonali PIN (hozirgi tanlov: 0808)
- `SUPABASE_URL` = loyiha URL
- `SUPABASE_SERVICE_ROLE_KEY` = loyiha service_role kaliti

Service role kalitini hech qachon saytga, GitHub kodiga yoki chatga joylamang. Uni faqat Supabase Secrets ichiga kiriting.

## 4. Tekshirish
Function deploy bo‘lgach, uning manzili:
`https://ekkvjkuzhkrqtodpywmi.supabase.co/functions/v1/admin-pin`

Saytdagi PIN oynasini ulashdan oldin shu funksiya deploy qilinganini tekshirish kerak. Hozircha mijoz sahifasidagi Boshqaruv tugmasi o‘zgartirilmagan; shu sababli sozlama tugallanmaguncha jonli saytga ta’sir qilmaydi.

## Himoya
5 ta noto‘g‘ri urinishdan keyin IP manzil 15 daqiqaga bloklanadi. Boshqaruv sahifasidagi mavjud Supabase elektron pochta/parol orqali kirish himoyasi ham saqlanadi. PIN oynasi qo‘shimcha to‘siq, asosiy administrator autentifikatsiyasi esa baribir zarur.
