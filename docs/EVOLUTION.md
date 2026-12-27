# Avto A1 Evolution — ish doskasi

## 01 · Barqarorlik va yuklanish

Boshlang‘ich versiya [#490](https://github.com/anvarjonaxtamov70/Avto_A1/pull/490) · `667b7171be4f428195fb5e894bfbf3d58038b2f7`

| Yo‘nalish | Paketdagi o‘zgarish | Qabul mezoni |
|---|---|---|
| Katalog | So‘rov rad etilsa kutish oynasida qayta urinish | Eski kesh rad etilgan so‘rov o‘rniga ochilmaydi. Javob kechiksa avvalgi 8 soniyalik kesh qoidasi saqlanadi |
| Ochilish | Kamaytirilgan harakatni hisobga olish | Majburiy kutish va titrash o‘chadi. Katalog, shrift va birinchi chizish shartlari qoladi |
| Banner | Yashirin sahifa, qaytish, faol nuqta | Fon rejimida avtomatik o‘tish yo‘q. Qaytishda bitta taymer. Bir slayd ichida indikatsiya qayta yozilmaydi |
| Ombor | Mavjud filtrlar va bir vaqtdagi o‘zgarishlar | Raqamli artikul, o‘lchamlar va qoldiq sinovlari yashil |
| Orqaga qaytish | Kod nusxasi | `backup/a1-pre-evolution-20261228-667b717` |

### Har bir o‘zgarishdagi sinovlar

```sh
node .github/test-lifecycle-cache.js
node .github/test-light-banner-carousel.js
node .github/test-catalog-render.js
node .github/test-product-render.js
node .github/test-admin-inventory-transaction.js
node .github/test-smart-search.js
```

## Keyingi tekshiruvlar

- [ ] Telegram iOS va Android ichida kirish, uyqu rejimi, orqaga qaytish, sekin internet va harakatni kamaytirish holatlarini tekshirish.
- [ ] Sinov hisoblarida mahsulot tahriri, buyurtma, bekor qilish va qoldiqni boshidan oxirigacha tekshirish.
- [ ] Rasm va video fayllari zaxirasini ma’lumotlar bazasidan alohida tekshirish.
- [ ] Alohida muhitda tiklash mashqi, mahsulot soni va media havolalarini solishtirish.
- [ ] Sovuq va takroriy yuklanishlarni bir xil qurilma va tarmoqda o‘lchash. Katalog sinovi vaqtini telefon yuklanish vaqtidan alohida yuritish.
- [ ] Katta dizayn o‘zgarishlarini sinov versiyasida ko‘rib chiqish.

## Tiklash

1. Joriy main va bazaviy commit farqini tekshiring. Keyingi o‘zgarishlar mavjud bo‘lsa ularni saqlang.
2. Muammoli paketni alohida revert PR orqali qaytaring. CI va Pages yakunini tekshiring.
3. Kirish, banner, qidiruv va savatni qayta sinang. Bu frontend paketi bazani o‘zgartirmaydi, uni qaytarish uchun bazaga yozish kerak emas.
