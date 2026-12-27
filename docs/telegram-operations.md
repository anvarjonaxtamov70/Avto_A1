# Avto A1 Telegram botini tiklash va tekshirish

Manba — bot/bot.py. Bu koddagi sozlamalar ro‘yxati. Jonli BotFather va hosting qiymatlari mustaqil tasdiqlanmagan. Maxfiy qiymatlarni repozitoriyga, xabarga yoki sinov jurnaliga kiritmang.

## Muhit

- BOT_TOKEN — bot uchun maxfiy token. Worker ham shu botning Telegram ma’lumotlarini tekshirishi kerak. Sinovga boshqa bot ajrating.
- MINI_APP_URL — HTTPS Mini App manzili. Standart manzil https://anvarjonaxtamov70.github.io/Avto_A1/ . Oddiy klaviatura, inline tugma va BotFather menyusi ochadigan domenni solishtiring. Havolaning mijozga tegishli parametrlarini saqlamang.
- WORKER_URL va FIREBASE_DB_URL — bir muhitga tegishli bo‘lsin. SERVICE_ACCOUNT_FILE mavjud bo‘lmasa SERVICE_ACCOUNT_JSON orqali tiklash yo‘lini tekshiring. Maxfiy faylni alohida himoyalangan joyda saqlang.
- ADMIN_IDS — vergul bilan ajratilgan administratorlar. OWNER_TG_ID — egasi. ADMIN_ALERT_CHAT_ID — bildirishnoma manzili. Ko‘rinadigan menyu ruxsat tekshiruvining o‘rnini bosmaydi.
- SHOP_NAME, SHOP_ADMIN, SHOP_PHONE, SHOP_OWNER_NAME, SHOP_TELEGRAM, SHOP_ADDRESS, SHOP_ADDRESS_RU, SHOP_HOURS, SHOP_HOURS_RU, SHOP_LAT, SHOP_LNG, SHOP_MAP_URL va LOCAL_UTC_OFFSET — aloqa, joylashuv va ish vaqti.
- GROQ_API_KEY, GROQ_TEXT_MODEL, GROQ_VISION_MODEL, STT_ENABLED, STT_MODEL, STT_MAX_SEC, STT_MAX_SEC_OWNER — AI va ovoz. RL_AI_MAX, RL_AI_WINDOW, RL_PHOTO_MAX va RL_PHOTO_WINDOW — so‘rov chegaralari.
- PORT, KEEP_ALIVE_URL, KEEP_ALIVE_INTERVAL, ORDER_WATCHDOG_INTERVAL va ADMIN_NOTIFY_LIFECYCLE — xizmat holati va xabarnomalar.

## Tekshirish tartibi

1. Avval ishlayotgan versiya va muhit nomlarini qayd eting. Egasi /versiya orqali bot kodini tekshiradi. Mini App nashri alohida tekshiriladi.
2. Bir token uchun faqat bitta polling jarayoni ishlasin. Ishga tushish paytida delete_webhook(drop_pending_updates=True) navbatdagi xabarlarni tashlaydi. Jonli botni tekshirish uchun qayta ishga tushirmang.
3. Ajratilgan botda mijoz menyusida /start, /help, /til, /bekor, admin menyusida qo‘shimcha /storis va /hisobot borligini tekshiring. Egada /versiya, /panel va /orqaga ham ko‘rinadi. Tekshiruv uchun /orqaga ni ishga tushirmang.
4. iOS va Android orqali do‘konni klaviatura va inline tugmadan oching. Profil egasi, katalog va savatni tekshiring. Sinov buyurtmalari faqat ajratilgan bazada bajariladi.
5. Nosozlikda avvalgi kod va mos muhit versiyasini tiklang. Bir vaqtning o‘zida ikki nusxani ishga tushirmang. Versiya, menyu va ochilishni qayta tekshiring.

Baza eksportidagi Telegram file_id va tashqi URL media nusxasi hisoblanmaydi. Asl fayllar uchun yopiq arxiv va undan alohida muhitda tiklash sinovi kerak.
