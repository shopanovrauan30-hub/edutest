# EduTest — Mock test platformasi

O'quv markaz uchun: o'quvchi ro'yxatdan o'tadi, kabinetda guruhini tanlaydi, o'qituvchi darsda aytgan **guruh kodi** bilan testni boshlaydi. Test avtomatik tekshiriladi, natijalar admin panelda ko'rinadi, **Excel** qilib yuklab olinadi va **Telegram** chatingizga keladi.

Interfeys o'zbek tilida (lotin), telefonda qulay. Tashqi kutubxonalar yo'q (`npm install` kerak emas), faqat **Node.js 22.13 yoki yangi**.

## 1. Kompyuterda ishga tushirish (Visual Studio Code)

1. https://nodejs.org dan **LTS** versiyasini o'rnating (22.13 yoki yangi).
2. Visual Studio Code → **File → Open Folder** → shu `edutest` papkasini oching.
3. `.env.example` faylidan nusxa olib, nomini `.env` qiling va ichida `ADMIN_PASSWORD=` ga o'zingizning parolingizni yozing.
4. Terminal (**Terminal → New Terminal**) da:
   ```
   npm start
   ```
5. Brauzerda oching:
   - O'quvchilar: http://localhost:3100
   - Admin panel: http://localhost:3100/admin

**Admin kirishi:** `.env` ga `ADMIN_PHONE=` (o'z telefon raqamingiz) ni ham yozing. Shunda oddiy kirish sahifasida shu raqam va admin parolini kiritsangiz, sayt sizni admin deb taniydi va admin panelga o'tkazadi. `/admin` sahifasi ham (faqat parol bilan) ishlayveradi. Admin raqami bilan o'quvchi sifatida ro'yxatdan o'tib bo'lmaydi.

Sinov uchun: `npm test` — barcha qoidalarni (kod, taymer, aralashtirish, bloklash, Excel, Telegram...) avtomatik tekshiradi.

## 2. Ishlash tartibi (o'qituvchi uchun)

1. **Admin panel → Guruhlar**: guruhlarni yozing (masalan `5-A`, vaqti `14:00 – 15:00`). "Boshqalar uchun" guruhi tayyor, u doim ro'yxat oxirida turadi.
2. **Testlar bazasi**: har guruhga Word (.docx) test yuklang, davomiylik (daqiqa), **guruh kodi** va "variantlarni aralashtirish" belgisini tanlang. Yangi test eskisini almashtiradi, eski natijalar saqlanadi.
3. Darsda o'quvchilarga guruh kodini ayting. O'quvchi: ro'yxatdan o'tadi → guruhini tanlaydi → kodni kiritadi → testni ishlaydi.
4. Tugagach **Testni yopish** tugmasini bosing. Yopilgan test yangi boshlanmaydi. Hamma yakunlagach o'quvchilar o'z javoblari va to'g'ri javoblarni ko'radi.
5. **Natijalar**: jadval va **Excel** (ikki varaq: "Natijalar" va "Tahlil").
6. **O'quvchilar**: telefon bo'yicha topib, parolini yangilash yoki testni qayta ishlashga ruxsat berish.

### Word shabloni
Admin paneldan namunani yuklab oling ("Word shablonini yuklab olish").

```
1. [2] Savol matni
A) variant
*B) to'g'ri variant
C) variant
D) variant
```

- `[2]` — savol bali (yozilmasa 1 ball). To'g'ri javob oldiga `*` qo'yiladi.
- Variant harflarini (A, B, C...) qo'lda yozing (Word'ning avtomatik raqamlashi ishlamaydi).
- Rasmni savol yoki variant yonida Word ichiga qo'ying (PNG/JPG, har biri 3 MB gacha). EMF/WMF rasm qabul qilinmaydi.
- **Formulalarni rasm qilib qo'ying.** Word formulasi (tenglama) topilsa, yuklagandan keyin ogohlantirish chiqadi.
- Xato savollar raqami bilan ko'rsatiladi va o'tkazib yuboriladi, qolganlari yuklanadi.
- Aralashtirilganda variant harflari qayta tartiblanadi.

## 3. Telegram bot (natijalar chatingizga kelishi uchun)

1. Telegramda **@BotFather** → `/newbot` → bot nomini bering → **token** olasiz.
2. Yangi botingizni toping va unga `/start` yozing.
3. O'z **chat ID** ngizni bilish: brauzerda `https://api.telegram.org/bot<TOKEN>/getUpdates` oching (`<TOKEN>` o'rniga o'z tokeningiz), natijada `"chat":{"id":123456789` — shu raqam.
4. `.env` (yoki Render → Environment) ga yozing:
   ```
   TELEGRAM_BOT_TOKEN=...
   TELEGRAM_CHAT_ID=...
   ```
5. Admin panel → **Sozlamalar → Sinov xabarini yuborish**.

Token faqat muhit o'zgaruvchisida saqlanadi (kodda yo'q, GitHub'ga tushmaydi). Telegram ishlamasa ham natija saqlanadi; yuborilmaganlarni **Sozlamalar** dan qayta yuborasiz.

## 4. GitHub'ga yuklash

1. https://github.com da yangi **Private** repozitoriy yarating (masalan `edutest`).
2. Papkada terminal ochib:
   ```
   git init
   git add .
   git commit -m "EduTest"
   git branch -M main
   git remote add origin https://github.com/SIZNING-NOM/edutest.git
   git push -u origin main
   ```
   `.env` va `data/` papkasi `.gitignore` da — parollar va natijalar GitHub'ga tushmaydi.

## 5. Render'ga chiqarish

1. https://render.com → **New → Web Service** → GitHub repozitoriyni tanlang.
2. Sozlamalar: **Runtime: Node**, **Build Command:** `echo no build`, **Start Command:** `node server.js`.
3. **Environment** bo'limiga qo'shing:

| Nomi | Qiymati |
|---|---|
| `ADMIN_PASSWORD` | kuchli admin parol |
| `TRUST_PROXY` | `1` |
| `DATA_DIR` | `/var/data` |
| `ADMIN_PHONE` | admin telefon raqami (ixtiyoriy, oddiy kirish formasidan admin bo'lib kirish uchun) |
| `CENTER_NAME` | o'quv markaz nomi |
| `NODE_VERSION` | `22.14.0` |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Telegram (ixtiyoriy) |

4. **Disks → Add Disk**: Mount Path `/var/data`, 1 GB.

> **Muhim:** Render'ning **bepul tarifida disk yo'q** — saytni qayta ishga tushganda (har 15 daqiqa harakatsizlikdan keyin ham) barcha o'quvchilar va natijalar **o'chib ketadi**. Doimiy ishlashi uchun disk qo'shiladigan pullik tarif (Starter, taxminan 7$/oy) kerak. Bepul sinab ko'rish mumkin, lekin haqiqiy testlar uchun pullik tarifni oling va Excel/zaxirani muntazam yuklab oling (Sozlamalar → "Bazani yuklab olish").

`render.yaml` fayli ham tayyor (New → Blueprint orqali).

## 6. Qoidalar (qisqacha)

- Yopilgan testni boshlab bo'lmaydi, unga qayta ruxsat berilmaydi; boshlaganlar o'z vaqtida yakunlaydi.
- Taymer serverda: sahifa yangilansa qaytadan boshlanmaydi. Internet sababli 2 daqiqagacha kechikkan javob qabul qilinadi; undan keyin saqlangan javoblar bilan avtomatik yakunlanadi.
- Javoblar har o'zgarishda emas, kechiktirib (har ~2 soniyada) saqlanadi; xatoda avtomatik qayta uriniladi. Natija bitta marta yoziladi va Telegramga bitta marta yuboriladi.
- Ball, guruh kodi, admin paroli faqat serverda tekshiriladi; to'g'ri javoblar test paytida brauzerga yuborilmaydi.
- Parollar `scrypt` bilan xeshlanadi. 5 marta xato parolda 10 daqiqa bloklanadi (admin uchun ham).
- Excel'da matnlar oddiy matn sifatida yoziladi (formula ishga tushmaydi). Ismda `=`, `+`, `-`, `@` bilan boshlanuvchi belgilar qabul qilinmaydi.
- Qayta ishlaganda eski natija o'chmaydi; "Tahlil" varag'ida har o'quvchining faqat oxirgi urinishi hisoblanadi.
- 30–100 o'quvchi bir vaqtda: so'rovlar kam, ma'lumotlar bazasi yozuvlari ketma-ket (bitta jarayon) bajariladi, shuning uchun Google'dagi `LockService` kabi qulf kerak emas.

## 7. Fayllar

| Fayl | Vazifasi |
|---|---|
| `server.js` | Butun server: API, baza, taymer, Telegram |
| `lib/docx.js`, `lib/parse.js` | Word o'qish (matn, rasm, formula aniqlash) va savollarni ajratish |
| `lib/xlsx.js`, `lib/zip.js` | Excel yaratish, ZIP o'qish/yozish |
| `public/app.js` | O'quvchi sahifalari |
| `public/admin.js` | Admin panel |
| `public/style.css` | Dizayn (ranglar `:root` da) |
| `test/e2e.mjs` | Avtomatik sinov |
