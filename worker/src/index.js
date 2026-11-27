// BARBER LAB — бот + API для Mini App записи на Cloudflare Workers (работает 24/7, ПК не нужен).
//
//  POST /tg-webhook  — обновления от Telegram (защищено секретом WEBHOOK_SECRET)
//  POST /setup       — один раз после деплоя: webhook, команды, кнопка «Запись» (тот же секрет в заголовке)
//  GET  /api/info    — салон: адрес, часы, услуги, открыто ли сейчас
//  GET  /api/slots   — свободное время на DAYS_AHEAD дней для выбранных услуг
//  POST /api/book    — новая запись (проверяется подпись Telegram initData)
//  GET  /api/my      — записи текущего клиента
//  POST /api/cancel  — клиент отменяет свою запись
//  cron каждые 5 минут — напоминания клиентам за REMIND_BEFORE_MIN минут
//
// Секреты (wrangler secret put): BOT_TOKEN, WEBHOOK_SECRET, ADMIN_IDS.
// Переменные (wrangler.toml): WEBAPP_URL — адрес страницы на GitHub Pages.

import * as C from "./config.js";
import { t, normLang, ADMIN_STATUS } from "./texts.js";

const INIT_DATA_TTL = 24 * 3600;
const ACTIVE = ["new", "confirmed"];
const SERVICES = Object.fromEntries(C.SERVICES.map(s => [s.key, s]));
const WD_RU = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const WD_UZ = ["Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"];
const MON_RU = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа",
  "сентября", "октября", "ноября", "декабря"];
const MON_UZ = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust",
  "sentabr", "oktabr", "noyabr", "dekabr"];

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/tg-webhook" && request.method === "POST") return await webhook(request, env, ctx);
      if (url.pathname === "/setup" && request.method === "POST") return await setup(request, env);
      if (url.pathname.startsWith("/api/")) {
        if (request.method === "OPTIONS") return cors(env, new Response(null, { status: 204 }));
        return cors(env, await api(url, request, env, ctx));
      }
      if (url.pathname === "/") return new Response("BARBER LAB bot is running 💈");
      return new Response("Not found", { status: 404 });
    } catch (e) {
      console.error(e.stack || e);
      return cors(env, json({ error: "Server error" }, 500));
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(sendReminders(env).catch(e => console.error("reminders failed", e.stack || e)));
  },
};

// ---------- помощники ----------
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });

function cors(env, res) {
  const origin = new URL(env.WEBAPP_URL).origin;
  const r = new Response(res.body, res);
  r.headers.set("Access-Control-Allow-Origin", origin);
  r.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  r.headers.set("Access-Control-Allow-Headers", "Content-Type, X-Init-Data, X-Lang");
  r.headers.set("Access-Control-Max-Age", "86400");
  r.headers.set("Vary", "Origin");
  return r;
}

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const adminIds = env => (String(env.ADMIN_IDS || "").match(/-?\d+/g) || []).map(Number);
const isAdmin = (env, uid) => adminIds(env).includes(uid);
const webBase = env => env.WEBAPP_URL.replace(/\/$/, "");
const appUrl = (env, lang) => `${webBase(env)}/?lang=${normLang(lang)}`;

const hm = m => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const mins = s => { const [h, m] = String(s).split(":").map(Number); return h * 60 + m; };

/** Текущее время в часовом поясе салона. */
function now() {
  const d = new Date(Date.now() + C.TZ_OFFSET_HOURS * 3600e3);
  const date = d.toISOString().slice(0, 10);
  const min = d.getUTCHours() * 60 + d.getUTCMinutes();
  return { date, min, stamp: `${date} ${hm(min)}` };
}
const addDays = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 86400e3).toISOString().slice(0, 10);
const weekday = iso => (new Date(iso + "T00:00:00Z").getUTCDay() + 6) % 7; // 0 = понедельник
const isIsoDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"))
  && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;

function fmtSum(n, lang = "ru") {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " " + t(lang, "sum");
}
function fmtDur(m, lang = "ru") {
  const h = Math.floor(m / 60), r = m % 60;
  const [hu, mu] = lang === "uz" ? ["soat", "daq"] : ["ч", "мин"];
  return ((h ? `${h} ${hu} ` : "") + (r ? `${r} ${mu}` : "")).trim();
}
function fmtDate(iso, lang = "ru") {
  const [, m, d] = iso.split("-").map(Number);
  return lang === "uz" ? `${d}-${MON_UZ[m - 1]}, ${WD_UZ[weekday(iso)]}` : `${d} ${MON_RU[m - 1]}, ${WD_RU[weekday(iso)]}`;
}
const svcName = (key, lang = "ru") => {
  const s = SERVICES[key];
  if (!s) return key;
  return lang === "uz" ? (s.name_uz || s.name) : s.name;
};

async function tg(env, method, payload) {
  if (env.DEBUG_TG && payload.text) console.log(`[tg ${method}]\n${payload.text}`); // только для локальной проверки
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await r.json();
  if (!data.ok) console.warn(`${method} failed: ${data.description}`);
  return data;
}

function safeEqual(a, b) {
  a = String(a || ""); b = String(b || "");
  if (!a || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

// ---------- настройки, которые админ меняет в боте ----------
async function getSettings(env) {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings").all();
  const s = Object.fromEntries(results.map(r => [r.key, JSON.parse(r.value)]));
  s.days_off ??= [];
  return s;
}
const putSetting = (env, key, value) =>
  env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(key, JSON.stringify(value)).run();

const address = (s, lang) => s.address || (lang === "uz" ? C.ADDRESS_UZ : C.ADDRESS_RU);
const geo = s => (s.location ? s.location : [C.LAT, C.LON]);
const mapUrl = s => { const [lat, lon] = geo(s); return `https://yandex.uz/maps/?pt=${lon},${lat}&z=17&l=map`; };

// ---------- язык клиента ----------
async function getLang(env, user) {
  const row = await env.DB.prepare("SELECT lang FROM users WHERE user_id = ?").bind(user.id).first();
  if (row) return normLang(row.lang);
  return (user.language_code || "").startsWith("uz") ? "uz" : "ru";
}
const setLang = (env, userId, lang) =>
  env.DB.prepare("INSERT INTO users (user_id, lang) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET lang = excluded.lang")
    .bind(userId, normLang(lang)).run();

// ---------- записи ----------
function rowToBooking(row) {
  return { ...JSON.parse(row.data), id: row.id, user_id: row.user_id, date: row.date, start_min: row.start_min,
    duration: row.duration, status: row.status, created: row.created };
}
async function loadBooking(env, id) {
  const row = await env.DB.prepare("SELECT * FROM bookings WHERE id = ?").bind(id).first();
  return row ? rowToBooking(row) : null;
}
const bookingWhen = (b, lang) => `${fmtDate(b.date, lang)}, ${b.time}`;
/** Минуты от полуночи сегодняшнего дня (по салону) до начала записи. */
const minutesFromToday = (b, n) => Math.round((Date.parse(b.date) - Date.parse(n.date)) / 60000) + b.start_min;
const isUpcoming = (b, n) => minutesFromToday(b, n) > n.min;

// ---------- расписание ----------
function dayHours(iso, daysOff) {
  if (daysOff.includes(iso)) return null;
  const h = C.WORK_HOURS[weekday(iso)];
  return h ? [mins(h[0]), mins(h[1])] : null;
}

/** busy — [[start, end], …] активных записей этого дня. */
function freeSlots(iso, duration, busy, daysOff, n) {
  const hours = dayHours(iso, daysOff);
  if (!hours || iso < n.date) return [];
  const ranges = [...busy];
  if (C.BREAK) ranges.push([mins(C.BREAK[0]), mins(C.BREAK[1])]);
  const earliest = iso === n.date ? n.min + C.MIN_LEAD_MIN : -1;
  const out = [];
  for (let m = hours[0]; m + duration <= hours[1]; m += C.SLOT_STEP_MIN) {
    if (m >= earliest && ranges.every(([a, b]) => m + duration <= a || m >= b)) out.push(m);
  }
  return out;
}

async function busyByDay(env, from, to) {
  const { results } = await env.DB.prepare(
    "SELECT date, start_min, duration FROM bookings WHERE date >= ? AND date < ? AND status IN ('new','confirmed')"
  ).bind(from, to).all();
  const by = {};
  for (const r of results) (by[r.date] ??= []).push([r.start_min, r.start_min + r.duration]);
  return by;
}

// ---------- тексты записей ----------
function bookingText(b, s, forAdmin = false) {
  const lang = forAdmin ? "ru" : normLang(b.lang);
  const L = [forAdmin ? `<b>Запись №${b.id}</b>` : `<b>${t(lang, "booking", { id: b.id })}</b>`, ""];
  L.push(`🗓 ${t(lang, "when")}: <b>${bookingWhen(b, lang)}</b> — ${hm(b.start_min + b.duration)}`);
  L.push(`✂️ ${t(lang, "services")}:`);
  for (const k of b.services) {
    const sv = SERVICES[k];
    L.push(`   • ${esc(svcName(k, lang))} — ${sv ? fmtSum(sv.price, lang) : ""}`);
  }
  L.push(`💰 ${t(lang, "total")}: <b>${fmtSum(b.price, lang)}</b> · ${fmtDur(b.duration, lang)}`);
  if (forAdmin) {
    const uname = b.username ? `@${b.username}` : "профиль";
    L.push("", `👤 ${esc(b.name)}`, `📱 ${esc(b.phone)}`,
      `🔗 <a href="tg://user?id=${b.user_id}">${esc(uname)}</a> · ${b.lang === "uz" ? "узбекский" : "русский"}`);
    if (b.comment) L.push(`💬 ${esc(b.comment)}`);
    L.push("", `Статус: <b>${ADMIN_STATUS[b.status]}</b>`);
  } else {
    L.push(`📍 ${t(lang, "address")}: ${esc(address(s, lang))}`);
    L.push("", `${t(lang, "status")}: <b>${t(lang, "st_" + b.status)}</b>`);
  }
  return L.join("\n");
}

function adminKb(b) {
  if (b.status === "new") return { inline_keyboard: [[
    { text: "✅ Подтвердить", callback_data: `adm:confirmed:${b.id}` },
    { text: "❌ Отменить", callback_data: `adm:canceled:${b.id}` }]] };
  if (b.status === "confirmed") return { inline_keyboard: [[
    { text: "🏁 Клиент пришёл", callback_data: `adm:done:${b.id}` },
    { text: "❌ Отменить", callback_data: `adm:canceled:${b.id}` }]] };
  return { inline_keyboard: [] };
}

const openAppKb = (env, lang) => ({ inline_keyboard: [[{ text: t(lang, "open"), web_app: { url: appUrl(env, lang) } }]] });

function startView(env, user, lang) {
  return {
    caption: t(lang, "welcome", { name: esc(user.first_name || t(lang, "friend")) }),
    reply_markup: { inline_keyboard: [
      [{ text: t(lang, "open"), web_app: { url: appUrl(env, lang) } }],
      [
        { text: (lang === "ru" ? "· " : "") + "Русский", callback_data: "lang:ru" },
        { text: (lang === "uz" ? "· " : "") + "O'zbekcha", callback_data: "lang:uz" },
      ],
    ] },
  };
}

// ---------- Telegram webhook ----------
async function webhook(request, env, ctx) {
  if (!safeEqual(request.headers.get("X-Telegram-Bot-Api-Secret-Token"), env.WEBHOOK_SECRET)) {
    return new Response("forbidden", { status: 403 });
  }
  const update = await request.json();
  ctx.waitUntil(handleUpdate(env, update).catch(e => console.error("update failed", e.stack || e)));
  return new Response("ok");
}

async function handleUpdate(env, update) {
  if (update.message) return handleMessage(env, update.message);
  if (update.callback_query) {
    const cb = update.callback_query, data = cb.data || "", user = cb.from;
    if (data.startsWith("lang:")) {
      const lang = normLang(data.slice(5));
      await setLang(env, user.id, lang);
      await tg(env, "answerCallbackQuery", { callback_query_id: cb.id, text: t(lang, "lang_set") });
      const v = startView(env, user, lang);
      if (cb.message) await tg(env, "editMessageCaption", { chat_id: cb.message.chat.id, message_id: cb.message.message_id,
        parse_mode: "HTML", caption: v.caption, reply_markup: v.reply_markup });
      return tg(env, "setChatMenuButton", { chat_id: user.id,
        menu_button: { type: "web_app", text: t(lang, "open"), web_app: { url: appUrl(env, lang) } } });
    }
    if (data.startsWith("adm:")) return adminAction(env, cb);
    return tg(env, "answerCallbackQuery", { callback_query_id: cb.id });
  }
}

async function handleMessage(env, msg) {
  const user = msg.from, chat_id = msg.chat.id;
  if (!user || msg.chat.type !== "private") return;
  const text = (msg.text || "").trim();
  const cmd = text.startsWith("/") ? text.split(/[\s@]/)[0].toLowerCase() : null;
  const arg = text.replace(/^\S+\s*/, "").trim();
  const send = (text, extra = {}) => tg(env, "sendMessage", { chat_id, text, parse_mode: "HTML",
    disable_web_page_preview: true, ...extra });

  if (cmd === "/start" || cmd === "/lang") {
    const lang = await getLang(env, user);
    return tg(env, "sendPhoto", { chat_id, photo: `${webBase(env)}/img/logo.jpg`, parse_mode: "HTML",
      ...startView(env, user, lang) });
  }
  if (cmd === "/myid") return send(`Ваш Telegram ID: <code>${user.id}</code>`);
  if (cmd === "/contacts") {
    const lang = await getLang(env, user), s = await getSettings(env);
    let out = `<b>${C.NAME}</b>\n\n📍 ${esc(address(s, lang))}\n📞 ${C.PHONE}`;
    if (C.INSTAGRAM) out += `\n📷 <a href="https://instagram.com/${C.INSTAGRAM}">@${C.INSTAGRAM}</a>`;
    out += `\n\n<a href="${mapUrl(s)}">${t(lang, "map")}</a>`;
    await send(out);
    const [latitude, longitude] = geo(s);
    return tg(env, "sendLocation", { chat_id, latitude, longitude });
  }

  if (isAdmin(env, user.id)) {
    const n = now();
    if (cmd === "/today") return send(await daySchedule(env, n.date));
    if (cmd === "/tomorrow") return send(await daySchedule(env, addDays(n.date, 1)));
    if (cmd === "/week") {
      const parts = [];
      for (let i = 0; i < 7; i++) parts.push(await daySchedule(env, addDays(n.date, i)));
      return send(parts.join("\n\n"));
    }
    if (cmd === "/day") {
      const d = parseDay(arg, n);
      return send(d ? await daySchedule(env, d) : "Формат: /day 05.12");
    }
    if (cmd === "/off" || cmd === "/on") return dayOff(env, send, cmd === "/off", parseDay(arg, n), n);
    if (cmd === "/address") {
      const s = await getSettings(env);
      const value = arg.slice(0, 200);
      if (!value) return send(`Сейчас: <b>${esc(address(s, "ru"))}</b>\n\n` +
        "Изменить: /address г. Ташкент, ул. Амира Темура, 15\nГеопозицию отправьте через 📎 → Геопозиция.");
      await putSetting(env, "address", value);
      return send(`✅ Адрес сохранён: <b>${esc(value)}</b>`);
    }
    if (msg.location) {
      const lat = +msg.location.latitude.toFixed(6), lon = +msg.location.longitude.toFixed(6);
      await putSetting(env, "location", [lat, lon]);
      const s = await getSettings(env);
      return send(`📍 Локация салона сохранена: <code>${lat}, ${lon}</code>\n` +
        "Она уже на карте в приложении и в /contacts.\n\n" +
        `Текст адреса: <b>${esc(address(s, "ru"))}</b>\nИзменить: /address ул. Амира Темура, 15`);
    }
  }

  if (msg.contact || msg.web_app_data) return; // контакт из «Из Telegram» в приложении
  const lang = await getLang(env, user);
  return send(t(lang, "fallback"), { reply_markup: openAppKb(env, lang) });
}

function parseDay(arg, n) {
  arg = String(arg || "").trim();
  if (!arg) return n.date;
  const m = arg.match(/^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?$/);
  let iso = arg;
  if (m) {
    let y = Number(m[3] || n.date.slice(0, 4));
    if (y < 100) y += 2000;
    iso = `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return isIsoDate(iso) ? iso : null;
}

async function daySchedule(env, iso) {
  const s = await getSettings(env);
  const hours = dayHours(iso, s.days_off);
  let head = `<b>${fmtDate(iso)}</b>` + (hours ? ` · ${hm(hours[0])}–${hm(hours[1])}` : " — выходной");
  const { results } = await env.DB.prepare(
    "SELECT * FROM bookings WHERE date = ? AND status IN ('new','confirmed','done') ORDER BY start_min"
  ).bind(iso).all();
  if (!results.length) return head + "\nЗаписей нет";
  const rows = [];
  let total = 0;
  for (const r of results) {
    const b = rowToBooking(r);
    total += b.price;
    const mark = { new: "🕓", confirmed: "✅", done: "🏁" }[b.status];
    const svc = b.services.map(k => svcName(k)).join(", ");
    rows.push(`${mark} <b>${b.time}–${hm(b.start_min + b.duration)}</b> ${esc(b.name)} · ${esc(b.phone)}\n` +
      `      ${esc(svc)} · ${fmtSum(b.price)}`);
  }
  return head + "\n\n" + rows.join("\n") + `\n\nИтого: ${results.length} зап. · ${fmtSum(total)}`;
}

async function dayOff(env, send, off, d, n) {
  if (!d) return send("Формат: /off 05.12 — сделать день выходным, /on 05.12 — вернуть рабочим");
  const s = await getSettings(env);
  const set = new Set(s.days_off);
  off ? set.add(d) : set.delete(d);
  await putSetting(env, "days_off", [...set].filter(x => x >= n.date).sort());
  const row = await env.DB.prepare("SELECT COUNT(*) AS c FROM bookings WHERE date = ? AND status IN ('new','confirmed')")
    .bind(d).first();
  let out = `${fmtDate(d)} — ${off ? "выходной, запись закрыта" : "снова рабочий день"}.`;
  if (off && row.c) out += `\n⚠️ На этот день уже есть записи (${row.c}). Отмените их кнопками в карточках или /day ${d.slice(8, 10)}.${d.slice(5, 7)}.`;
  return send(out);
}

const ALLOWED_FROM = { confirmed: ["new"], canceled: ["new", "confirmed"], done: ["confirmed"] };

async function adminAction(env, cb) {
  const answer = (text, alert = false) => tg(env, "answerCallbackQuery", { callback_query_id: cb.id, text, show_alert: alert });
  if (!isAdmin(env, cb.from.id)) return answer("Нет доступа", true);
  const [, status, idStr] = cb.data.split(":");
  if (!Object.hasOwn(ALLOWED_FROM, status)) return answer("Неизвестное действие", true);
  const res = await changeStatus(env, Number(idStr), status, ALLOWED_FROM[status], "admin");
  const b = await loadBooking(env, Number(idStr));
  if (!b) return answer("Запись не найдена", true);
  if (!res) return answer(`Уже: ${ADMIN_STATUS[b.status]}`, true);
  await answer(ADMIN_STATUS[status]);
  await afterStatus(env, b, cb.from.first_name || "админ", false);
}

/** Атомарно меняет статус, только если запись ещё в одном из состояний from. */
async function changeStatus(env, id, status, from, by) {
  const n = now();
  const res = await env.DB.prepare(
    `UPDATE bookings SET status = ?, data = json_set(data, '$.updated', ?, '$.canceled_by', ?)
     WHERE id = ? AND status IN (${from.map(() => "?").join(",")})`
  ).bind(status, n.stamp, status === "canceled" ? by : null, id, ...from).run();
  return res.meta.changes > 0;
}

async function afterStatus(env, b, who, byClient) {
  const s = await getSettings(env);
  const text = bookingText(b, s, true) + `\n<i>— ${esc(who)}</i>`;
  for (const [chat_id, message_id] of b.admin_msgs || []) {
    await tg(env, "editMessageText", { chat_id, message_id, text, parse_mode: "HTML", reply_markup: adminKb(b) });
  }
  const lang = normLang(b.lang), when = bookingWhen(b, lang);
  let notice = null;
  if (b.status === "confirmed") notice = t(lang, "confirmed", { id: b.id, when });
  else if (b.status === "canceled") notice = t(lang, byClient ? "canceled_self" : "canceled_admin", { id: b.id, when, phone: C.PHONE });
  if (notice) await tg(env, "sendMessage", { chat_id: b.user_id, text: notice });
  if (byClient) {
    for (const aid of adminIds(env)) {
      await tg(env, "sendMessage", { chat_id: aid, parse_mode: "HTML",
        text: `❌ Клиент отменил запись №${b.id}: ${bookingWhen(b, "ru")}, ${esc(b.name)}` });
    }
  }
}

// ---------- напоминания (cron) ----------
async function sendReminders(env) {
  if (!C.REMIND_BEFORE_MIN) return;
  const n = now();
  const { results } = await env.DB.prepare(
    "SELECT * FROM bookings WHERE status IN ('new','confirmed') AND reminded = 0 AND date >= ? AND date <= ?"
  ).bind(n.date, addDays(n.date, 1)).all();
  const s = results.length ? await getSettings(env) : null;
  for (const r of results) {
    const b = rowToBooking(r);
    const until = minutesFromToday(b, n) - n.min;
    if (until <= 0 || until > C.REMIND_BEFORE_MIN) continue;
    const res = await env.DB.prepare("UPDATE bookings SET reminded = 1 WHERE id = ? AND reminded = 0").bind(b.id).run();
    if (!res.meta.changes) continue;
    const lang = normLang(b.lang);
    const svc = b.services.map(k => svcName(k, lang)).join(", ");
    await tg(env, "sendMessage", { chat_id: b.user_id, parse_mode: "HTML",
      text: t(lang, "remind", { time: b.time, services: esc(svc), address: esc(address(s, lang)) }) });
  }
}

// ---------- API для Mini App ----------
class ApiError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

async function hmac(key, msg) {
  const k = await crypto.subtle.importKey("raw", typeof key === "string" ? new TextEncoder().encode(key) : key,
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)));
}
const hex = b => [...b].map(x => x.toString(16).padStart(2, "0")).join("");

/** Проверяет подпись initData (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app). */
async function authUser(env, initData, lang) {
  const fail = key => { throw new ApiError(t(lang, key), 401); };
  const params = new URLSearchParams(initData || "");
  const hash = params.get("hash");
  if (!hash) fail("e_auth");
  params.delete("hash");
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = await hmac("WebAppData", env.BOT_TOKEN);
  if (!safeEqual(hex(await hmac(secret, check)), hash)) fail("e_auth");
  if (Date.now() / 1000 - Number(params.get("auth_date") || 0) > INIT_DATA_TTL) fail("e_stale");
  let user;
  try { user = JSON.parse(params.get("user") || "null"); } catch { user = null; }
  if (!user || !user.id) fail("e_auth");
  return user;
}

async function api(url, request, env, ctx) {
  const path = url.pathname;
  try {
    if (path === "/api/info" && request.method === "GET") return await apiInfo(env);
    if (path === "/api/slots" && request.method === "GET") return await apiSlots(env, url);
    if (path === "/api/book" && request.method === "POST") return await apiBook(request, env, ctx);
    if (path === "/api/my" && request.method === "GET") return await apiMy(request, env);
    if (path === "/api/cancel" && request.method === "POST") return await apiCancel(request, env, ctx);
    return json({ error: "Not found" }, 404);
  } catch (e) {
    if (e instanceof ApiError) return json({ error: e.message }, e.status);
    throw e;
  }
}

async function apiInfo(env) {
  const s = await getSettings(env), n = now();
  const today = dayHours(n.date, s.days_off);
  const [lat, lon] = geo(s);
  return json({
    name: C.NAME,
    tagline: { ru: C.TAGLINE_RU, uz: C.TAGLINE_UZ },
    address: { ru: address(s, "ru"), uz: address(s, "uz") },
    landmark: { ru: C.LANDMARK_RU, uz: C.LANDMARK_UZ },
    lat, lon,
    phone: C.PHONE, instagram: C.INSTAGRAM,
    hours: [0, 1, 2, 3, 4, 5, 6].map(wd => {
      const h = C.WORK_HOURS[wd];
      return { wd, open: h ? h[0] : null, close: h ? h[1] : null };
    }),
    break: C.BREAK ? [...C.BREAK] : null,
    today: n.date, now: hm(n.min),
    open_now: !!(today && today[0] <= n.min && n.min < today[1]),
    today_hours: today ? [hm(today[0]), hm(today[1])] : null,
    services: C.SERVICES.map(sv => ({ key: sv.key, name: { ru: sv.name, uz: sv.name_uz || sv.name },
      desc: { ru: sv.desc || "", uz: sv.desc_uz || sv.desc || "" }, price: sv.price, duration: sv.duration })),
  });
}

function parseServices(raw, lang) {
  if (!Array.isArray(raw)) throw new ApiError(t(lang, "e_services"));
  const keys = [];
  for (const k of raw) if (typeof k === "string" && Object.hasOwn(SERVICES, k) && !keys.includes(k)) keys.push(k);
  if (!keys.length) throw new ApiError(t(lang, "e_services"));
  return keys;
}

async function apiSlots(env, url) {
  let keys;
  try { keys = parseServices((url.searchParams.get("services") || "").split(","), "ru"); }
  catch { keys = [C.SERVICES.reduce((a, b) => (b.duration < a.duration ? b : a)).key]; }
  const duration = keys.reduce((a, k) => a + SERVICES[k].duration, 0);
  const n = now(), s = await getSettings(env);
  const busy = await busyByDay(env, n.date, addDays(n.date, C.DAYS_AHEAD));
  const days = [];
  for (let i = 0; i < C.DAYS_AHEAD; i++) {
    const d = addDays(n.date, i), hours = dayHours(d, s.days_off);
    days.push({
      date: d, wd: weekday(d), day: Number(d.slice(8, 10)), month: Number(d.slice(5, 7)),
      open: !!hours,
      hours: hours ? [hm(hours[0]), hm(hours[1])] : null,
      slots: freeSlots(d, duration, busy[d] || [], s.days_off, n).map(hm),
    });
  }
  return json({ duration, days });
}

function cleanPhone(raw, lang) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 15) throw new ApiError(t(lang, "e_phone"));
  return digits.length > 9 ? "+" + digits : "+998" + digits;
}

async function readJson(request) {
  try {
    const body = await request.json();
    if (body && typeof body === "object") return body;
  } catch { /* ниже */ }
  throw new ApiError(t("ru", "e_bad"));
}

async function apiBook(request, env, ctx) {
  const body = await readJson(request);
  const lang = normLang(body.lang);
  const user = await authUser(env, body.initData, lang);
  const keys = parseServices(body.services, lang);
  const name = String(body.name || "").trim().slice(0, 64);
  if (!name) throw new ApiError(t(lang, "e_name"));
  const phone = cleanPhone(body.phone, lang);
  const comment = String(body.comment || "").trim().slice(0, 300) || null;
  const d = String(body.date || ""), time = String(body.time || "");
  if (!isIsoDate(d) || !/^\d{1,2}:\d{2}$/.test(time)) throw new ApiError(t(lang, "e_bad"));
  const start = mins(time);
  const duration = keys.reduce((a, k) => a + SERVICES[k].duration, 0);
  const price = keys.reduce((a, k) => a + SERVICES[k].price, 0);

  const n = now(), s = await getSettings(env);
  const { results: mine } = await env.DB.prepare(
    "SELECT date, start_min FROM bookings WHERE user_id = ? AND status IN ('new','confirmed') AND date >= ?"
  ).bind(user.id, n.date).all();
  const active = mine.filter(b => isUpcoming(b, n)).length;
  if (active >= C.MAX_ACTIVE_PER_USER) throw new ApiError(t(lang, "e_limit", { n: active }));
  if (d >= addDays(n.date, C.DAYS_AHEAD)) throw new ApiError(t(lang, "e_slot"), 409);
  const busy = await busyByDay(env, d, addDays(d, 1));
  if (!freeSlots(d, duration, busy[d] || [], s.days_off, n).includes(start)) throw new ApiError(t(lang, "e_slot"), 409);

  const b = { username: user.username || null, name, phone, comment, lang, services: keys, price,
    time: hm(start), admin_msgs: [] };
  // вставка только если время всё ещё свободно — две записи на одно время невозможны
  const row = await env.DB.prepare(
    `INSERT INTO bookings (user_id, date, start_min, duration, status, created, data)
     SELECT ?, ?, ?, ?, 'new', ?, ?
     WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE date = ? AND status IN ('new','confirmed')
                       AND start_min < ? AND start_min + duration > ?)
     RETURNING id`
  ).bind(user.id, d, start, duration, n.stamp, JSON.stringify(b), d, start + duration, start).first();
  if (!row) throw new ApiError(t(lang, "e_slot"), 409);
  Object.assign(b, { id: row.id, user_id: user.id, date: d, start_min: start, duration, status: "new", created: n.stamp });
  await setLang(env, user.id, lang);
  ctx.waitUntil(dispatchBooking(env, b, s).catch(e => console.error("dispatch failed", e.stack || e)));
  return json({ id: b.id, date: d, time: b.time, price, duration });
}

async function dispatchBooking(env, b, s) {
  const msgs = [];
  for (const aid of adminIds(env)) {
    const m = await tg(env, "sendMessage", { chat_id: aid, text: "🆕 " + bookingText(b, s, true), parse_mode: "HTML",
      reply_markup: adminKb(b) });
    if (m.ok) msgs.push([aid, m.result.message_id]);
  }
  if (!msgs.length) console.warn(`Запись №${b.id} никому не доставлена — проверьте ADMIN_IDS`);
  // пишем только список сообщений, чтобы не затереть статус, если его успели поменять
  await env.DB.prepare("UPDATE bookings SET data = json_set(data, '$.admin_msgs', json(?)) WHERE id = ?")
    .bind(JSON.stringify(msgs), b.id).run();
  const lang = normLang(b.lang);
  await tg(env, "sendMessage", { chat_id: b.user_id, parse_mode: "HTML",
    text: bookingText(b, s) + "\n\n" + t(lang, "thanks"),
    reply_markup: { inline_keyboard: [[{ text: t(lang, "map"), url: mapUrl(s) }]] } });
}

async function apiMy(request, env) {
  const lang = normLang(request.headers.get("X-Lang"));
  const user = await authUser(env, request.headers.get("X-Init-Data"), lang);
  const n = now();
  const { results } = await env.DB.prepare(
    "SELECT * FROM bookings WHERE user_id = ? ORDER BY date DESC, start_min DESC LIMIT 15"
  ).bind(user.id).all();
  return json({ bookings: results.map(rowToBooking).map(b => ({
    id: b.id, date: b.date, time: b.time, end: hm(b.start_min + b.duration),
    services: b.services, price: b.price, duration: b.duration,
    status: b.status, upcoming: isUpcoming(b, n),
  })) });
}

async function apiCancel(request, env, ctx) {
  const body = await readJson(request);
  const lang = normLang(body.lang);
  const user = await authUser(env, body.initData, lang);
  const b = await loadBooking(env, Number(body.id) || 0);
  if (!b || b.user_id !== user.id) throw new ApiError(t(lang, "e_notfound"), 404);
  if (!ACTIVE.includes(b.status) || !isUpcoming(b, now())) throw new ApiError(t(lang, "e_late"));
  if (!(await changeStatus(env, b.id, "canceled", ACTIVE, "client"))) throw new ApiError(t(lang, "e_late"));
  b.status = "canceled";
  ctx.waitUntil(afterStatus(env, b, b.name, true).catch(e => console.error("cancel notify failed", e.stack || e)));
  return json({ ok: true });
}

// ---------- первичная настройка ----------
async function setup(request, env) {
  if (!safeEqual(request.headers.get("X-Setup-Secret"), env.WEBHOOK_SECRET)) return new Response("forbidden", { status: 403 });
  const base = new URL(request.url).origin;
  const out = {};
  out.webhook = await tg(env, "setWebhook", { url: `${base}/tg-webhook`, secret_token: env.WEBHOOK_SECRET,
    allowed_updates: ["message", "callback_query"], drop_pending_updates: false });
  out.menu = await tg(env, "setChatMenuButton", { menu_button: { type: "web_app", text: "Запись", web_app: { url: appUrl(env, "ru") } } });
  const client = [
    { command: "start", description: "Записаться" },
    { command: "contacts", description: "Адрес и контакты" },
    { command: "lang", description: "Язык / Til" },
  ];
  out.cmd_ru = await tg(env, "setMyCommands", { commands: client });
  out.cmd_uz = await tg(env, "setMyCommands", { language_code: "uz", commands: [
    { command: "start", description: "Yozilish" },
    { command: "contacts", description: "Manzil va kontaktlar" },
    { command: "lang", description: "Til / Язык" },
  ] });
  out.cmd_admins = [];
  for (const aid of adminIds(env)) {
    const r = await tg(env, "setMyCommands", { scope: { type: "chat", chat_id: aid }, commands: [...client,
      { command: "today", description: "Записи на сегодня" },
      { command: "tomorrow", description: "Записи на завтра" },
      { command: "week", description: "Записи на 7 дней" },
      { command: "day", description: "Записи на дату: /day 05.12" },
      { command: "off", description: "Выходной: /off 05.12" },
      { command: "on", description: "Отменить выходной: /on 05.12" },
      { command: "address", description: "Адрес салона" },
    ] });
    out.cmd_admins.push(r.ok);
  }
  // у тех, кто выбирал язык, своя кнопка — переводим её на новый адрес
  const { results } = await env.DB.prepare("SELECT user_id, lang FROM users").all();
  for (const u of results) {
    await tg(env, "setChatMenuButton", { chat_id: u.user_id,
      menu_button: { type: "web_app", text: t(u.lang, "open"), web_app: { url: appUrl(env, u.lang) } } });
  }
  out.users_updated = results.length;
  return json(out);
}
