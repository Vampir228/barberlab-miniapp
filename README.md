# BARBER LAB — запись к барберу · Telegram Mini App (облако, 24/7)

- `docs/` — страница приложения, публикуется на **GitHub Pages**: https://vampir228.github.io/barberlab-miniapp/
- `worker/` — бот и API на **Cloudflare Workers** (база записей — Cloudflare D1): https://barberlab-bot.maison-bot.workers.dev

ПК для работы не нужен. Токен бота и ID админов хранятся в секретах Cloudflare, в репозитории их нет.
Напоминания клиентам за 2 часа отправляются автоматически (проверка каждые 5 минут).

## Изменить услуги, цены, часы, адрес
1. Поправьте `worker/src/config.js`.
2. В папке `worker`: `npx wrangler deploy`.

Адрес и точку на карте админ может поменять и прямо в боте: `/address ул. Амира Темура, 15`
и 📎 → Геопозиция.

## Команды админа в боте
`/today`, `/tomorrow`, `/week`, `/day 05.12` — расписание; `/off 05.12` — выходной, `/on 05.12` — вернуть;
`/address` — адрес салона. Новые записи приходят карточкой с кнопками «Подтвердить / Отменить / Клиент пришёл».

## Изменить внешний вид
Правьте `docs/index.html`, затем `git commit` и `git push` — GitHub Pages обновится за минуту.

## Сменить токен бота или админов
1. В папке `worker`: `npx wrangler secret put BOT_TOKEN` (или `ADMIN_IDS` — ID через запятую).
2. Повторите настройку webhook:
   `curl -X POST https://barberlab-bot.maison-bot.workers.dev/setup -H "X-Setup-Secret: <WEBHOOK_SECRET>"`
   (секрет лежит в `worker/.webhook_secret` на ПК, в репозиторий он не попадает).

## Записи и логи
- Записи: Cloudflare → Storage & Databases → D1 → `barberlab` → таблица `bookings`.
- Логи: Cloudflare → Workers → `barberlab-bot` → Logs.

## Проверка на ПК
В папке `worker` создайте `.dev.vars` с тестовыми `BOT_TOKEN`, `WEBHOOK_SECRET`, `ADMIN_IDS`, затем
`npx wrangler d1 execute barberlab --local --file schema.sql` и `npx wrangler dev`.
