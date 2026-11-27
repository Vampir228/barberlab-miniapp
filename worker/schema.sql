-- База D1 для бота BARBER LAB. Применяется командой из README.
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  date TEXT NOT NULL,             -- YYYY-MM-DD по Ташкенту
  start_min INTEGER NOT NULL,     -- минуты от полуночи
  duration INTEGER NOT NULL,      -- минут
  status TEXT NOT NULL DEFAULT 'new',  -- new | confirmed | canceled | done
  reminded INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL,
  data TEXT NOT NULL              -- JSON: имя, телефон, услуги, цена, язык, сообщения админам
);
CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings(date, status);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id);

CREATE TABLE IF NOT EXISTS users (
  user_id INTEGER PRIMARY KEY,
  lang TEXT NOT NULL              -- 'ru' | 'uz'
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,           -- days_off | address | location
  value TEXT NOT NULL             -- JSON
);
