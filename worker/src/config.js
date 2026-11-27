// BARBER LAB — все настройки салона в одном месте.
// Меняйте адрес, часы, услуги и цены здесь, затем в папке worker: npx wrangler deploy
// Поля *_uz — текст на узбекском.

export const NAME = "BARBER LAB";
export const TAGLINE_RU = "Лаборатория дизайна волос";
export const TAGLINE_UZ = "Soch dizayni laboratoriyasi";

// ---------- контакты и локация (ЗАМЕНИТЕ НА НАСТОЯЩИЕ) ----------
export const PHONE = "+998 88 609 88 33";
export const INSTAGRAM = "barberlab.uz"; // без @, пусто — не показывать
export const ADDRESS_RU = "г. Ташкент, ул. Примерная, 1";
export const ADDRESS_UZ = "Toshkent sh., Namuna ko'chasi, 1";
export const LANDMARK_RU = "Ориентир: рядом с Tesko"; // пусто — не показывать
export const LANDMARK_UZ = "Mo'ljal: Tesko yonida";
export const LAT = 41.311081, LON = 69.240562; // точка на карте (админ может прислать геопозицию в бот)

// ---------- часы работы ----------
export const TZ_OFFSET_HOURS = 5; // Ташкент = UTC+5

// 0 = понедельник … 6 = воскресенье. null — выходной.
export const WORK_HOURS = {
  0: ["10:00", "21:00"],
  1: ["10:00", "21:00"],
  2: ["10:00", "21:00"],
  3: ["10:00", "21:00"],
  4: ["10:00", "21:00"],
  5: ["10:00", "21:00"],
  6: ["11:00", "19:00"],
};
export const BREAK = ["13:00", "14:00"]; // обед каждый рабочий день; null — без перерыва

export const SLOT_STEP_MIN = 30;       // шаг времени начала записи, минут
export const DAYS_AHEAD = 14;          // на сколько дней вперёд можно записаться
export const MIN_LEAD_MIN = 30;        // не раньше, чем через N минут от текущего времени
export const MAX_ACTIVE_PER_USER = 3;  // максимум будущих записей у одного клиента
export const REMIND_BEFORE_MIN = 120;  // напоминание клиенту за N минут (0 — не напоминать)

// ---------- услуги ----------
// key: латиница без пробелов (не меняйте у существующих — по ним хранятся записи)
// price — сум, duration — минут
export const SERVICES = [
  { key: "haircut", name: "Мужская стрижка", name_uz: "Erkaklar soch turmagi",
    desc: "Консультация, мытьё головы, стрижка, укладка", desc_uz: "Maslahat, bosh yuvish, soch olish, turmaklash",
    price: 100000, duration: 60 },
  { key: "machine", name: "Стрижка машинкой", name_uz: "Mashinka bilan olish",
    desc: "Одна или несколько насадок", desc_uz: "Bitta yoki bir nechta nasadka",
    price: 60000, duration: 30 },
  { key: "fade", name: "Фейд", name_uz: "Feyd",
    desc: "Плавный переход от кожи", desc_uz: "Teridan silliq o'tish",
    price: 110000, duration: 60 },
  { key: "edging", name: "Окантовка", name_uz: "Kontur (okantovka)",
    desc: "Контур висков и шеи", desc_uz: "Chakka va bo'yin konturi",
    price: 40000, duration: 30 },
  { key: "beard", name: "Моделирование бороды", name_uz: "Soqol modellash",
    desc: "Форма, контур, горячее полотенце", desc_uz: "Shakl, kontur, issiq sochiq",
    price: 60000, duration: 30 },
  { key: "combo", name: "Стрижка + борода", name_uz: "Soch + soqol",
    desc: "Комплекс со скидкой", desc_uz: "Chegirmali kompleks",
    price: 140000, duration: 90 },
  { key: "shave", name: "Королевское бритьё", name_uz: "Qirollik soqol olish",
    desc: "Опасная бритва, горячее полотенце", desc_uz: "Ustara, issiq sochiq",
    price: 70000, duration: 30 },
  { key: "face", name: "Чистка лица", name_uz: "Yuzni tozalash",
    desc: "Очищение, скраб, маска", desc_uz: "Tozalash, skrab, niqob",
    price: 80000, duration: 30 },
  { key: "kids", name: "Детская стрижка", name_uz: "Bolalar soch turmagi",
    desc: "До 12 лет", desc_uz: "12 yoshgacha",
    price: 70000, duration: 30 },
  { key: "camo", name: "Камуфляж седины", name_uz: "Oq sochni bo'yash",
    desc: "Тонирование волос или бороды", desc_uz: "Soch yoki soqolni tonlash",
    price: 90000, duration: 30 },
];
