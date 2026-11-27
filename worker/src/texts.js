// Тексты бота на русском и узбекском.

const TX = {
  ru: {
    welcome: "Здравствуйте, {name}!\n\n<b>BARBER LAB</b> — лаборатория дизайна волос.\n\n" +
             "Выберите услугу, удобный день и время — запись займёт меньше минуты.\n\n" +
             "Tilni tanlang / Выберите язык 👇",
    friend: "гость",
    open: "Записаться",
    lang_set: "Язык: русский",
    fallback: "Запись, цены и адрес — в приложении 👇",
    sum: "сум", min: "мин",
    booking: "Запись №{id}",
    when: "Когда", services: "Услуги", total: "Итого", duration: "Длительность",
    address: "Адрес", status: "Статус", map: "Открыть на карте",
    thanks: "Мы ждём вас! Если планы изменятся — отмените запись в приложении.",
    confirmed: "✅ Запись №{id} подтверждена. Ждём вас {when}.",
    canceled_admin: "Запись №{id} на {when} отменена мастером. " +
                    "Выберите другое время в приложении или позвоните: {phone}",
    canceled_self: "Запись №{id} на {when} отменена.",
    remind: "⏰ Напоминаем: сегодня в <b>{time}</b> вы записаны в BARBER LAB.\n{services}\n\n📍 {address}",
    st_new: "Ожидает подтверждения", st_confirmed: "Подтверждена",
    st_canceled: "Отменена", st_done: "Завершена",
    e_auth: "Откройте приложение через Telegram",
    e_stale: "Сессия устарела — откройте приложение заново",
    e_services: "Выберите хотя бы одну услугу",
    e_slot: "Это время уже занято — выберите другое",
    e_name: "Укажите имя",
    e_phone: "Проверьте номер телефона. Пример: +998 90 123 45 67",
    e_limit: "У вас уже {n} активные записи. Отмените одну, чтобы записаться снова",
    e_notfound: "Запись не найдена",
    e_late: "Эту запись уже нельзя отменить",
    e_bad: "Неверные данные",
  },
  uz: {
    welcome: "Assalomu alaykum, {name}!\n\n<b>BARBER LAB</b> — soch dizayni laboratoriyasi.\n\n" +
             "Xizmat, qulay kun va vaqtni tanlang — yozilish bir daqiqadan kam vaqt oladi.\n\n" +
             "Tilni tanlang / Выберите язык 👇",
    friend: "mehmon",
    open: "Yozilish",
    lang_set: "Til: o'zbekcha",
    fallback: "Yozilish, narxlar va manzil — ilovada 👇",
    sum: "so'm", min: "daq",
    booking: "Yozilish №{id}",
    when: "Qachon", services: "Xizmatlar", total: "Jami", duration: "Davomiyligi",
    address: "Manzil", status: "Holat", map: "Xaritada ochish",
    thanks: "Sizni kutamiz! Rejalar o'zgarsa — yozilishni ilovada bekor qiling.",
    confirmed: "✅ №{id} yozilish tasdiqlandi. Sizni {when} kutamiz.",
    canceled_admin: "№{id} yozilish ({when}) usta tomonidan bekor qilindi. " +
                    "Ilovada boshqa vaqtni tanlang yoki qo'ng'iroq qiling: {phone}",
    canceled_self: "№{id} yozilish ({when}) bekor qilindi.",
    remind: "⏰ Eslatma: bugun soat <b>{time}</b> da BARBER LABga yozilgansiz.\n{services}\n\n📍 {address}",
    st_new: "Tasdiqlanishi kutilmoqda", st_confirmed: "Tasdiqlangan",
    st_canceled: "Bekor qilingan", st_done: "Yakunlangan",
    e_auth: "Ilovani Telegram orqali oching",
    e_stale: "Sessiya eskirgan — ilovani qayta oching",
    e_services: "Kamida bitta xizmatni tanlang",
    e_slot: "Bu vaqt band — boshqasini tanlang",
    e_name: "Ismingizni kiriting",
    e_phone: "Telefon raqamini tekshiring. Namuna: +998 90 123 45 67",
    e_limit: "Sizda allaqachon {n} ta faol yozilish bor. Qayta yozilish uchun bittasini bekor qiling",
    e_notfound: "Yozilish topilmadi",
    e_late: "Bu yozilishni endi bekor qilib bo'lmaydi",
    e_bad: "Noto'g'ri ma'lumot",
  },
};

export const LANGS = ["ru", "uz"];
export const normLang = l => (LANGS.includes(l) ? l : "ru");

export function t(lang, key, kw) {
  let s = TX[normLang(lang)][key];
  if (kw) for (const [k, v] of Object.entries(kw)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export const ADMIN_STATUS = {
  new: "🕓 Ожидает подтверждения", confirmed: "✅ Подтверждена",
  canceled: "❌ Отменена", done: "🏁 Клиент пришёл",
};
