// ══════════════════════════════════════════════════════
//  BALLOON POP — Node.js Backend
//  Обрабатывает Telegram Stars платежи
// ══════════════════════════════════════════════════════
const express = require('express');
const crypto  = require('crypto');
const path    = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname)));  // отдаёт index.html

const BOT_TOKEN = process.env.BOT_TOKEN; // из .env

// ── Пакеты монет ──────────────────────────────
const PACKS = {
  '15':  { coins: 150,  stars: 15  },
  '45':  { coins: 500,  stars: 45  },
  '99':  { coins: 1200, stars: 99  },
};

// ── Верификация Telegram initData ─────────────
function verifyTelegramData(initData) {
  try {
    const params = new URLSearchParams(initData);
    const hash   = params.get('hash');
    params.delete('hash');
    const dataStr = [...params.entries()]
      .sort(([a],[b]) => a.localeCompare(b))
      .map(([k,v]) => `${k}=${v}`)
      .join('\n');
    const secret = crypto.createHmac('sha256', 'WebAppData')
      .update(BOT_TOKEN).digest();
    const expected = crypto.createHmac('sha256', secret)
      .update(dataStr).digest('hex');
    return hash === expected;
  } catch { return false; }
}

// ── POST /api/create-invoice ──────────────────
// Фронтенд вызывает этот эндпоинт → получает ссылку → открывает tg.openInvoice()
app.post('/api/create-invoice', async (req, res) => {
  const { userId, coins, stars, initData } = req.body;

  // Верифицируем, что запрос реально из Telegram
  if(!verifyTelegramData(initData)) {
    return res.status(403).json({ error: 'Invalid Telegram data' });
  }

  const pack = Object.values(PACKS).find(p => p.stars === stars && p.coins === coins);
  if(!pack) return res.status(400).json({ error: 'Invalid pack' });

  // Создаём invoice через Telegram Bot API
  const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/createInvoiceLink`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title:       '🎈 Монеты для Balloon Pop',
      description: `${pack.coins} монет для игры`,
      payload:     JSON.stringify({ userId, coins: pack.coins }), // получим при подтверждении
      currency:    'XTR',   // ← Telegram Stars!
      provider_token: '',   // для Stars оставляем пустым
      prices: [{ label: `${pack.coins} монет`, amount: pack.stars }]
    })
  });

  const data = await response.json();
  if(!data.ok) return res.status(500).json({ error: data.description });

  res.json({ invoiceLink: data.result });
});

// ── POST /webhook — Telegram шлёт сюда всё ───
app.post('/webhook', async (req, res) => {
  const update = req.body;

  // pre_checkout_query — обязательно подтвердить в течение 10 сек
  if(update.pre_checkout_query) {
    const pq = update.pre_checkout_query;
    await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/answerPreCheckoutQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pre_checkout_query_id: pq.id, ok: true })
    });
    return res.sendStatus(200);
  }

  // successful_payment — платёж прошёл, зачисляем монеты
  if(update.message?.successful_payment) {
    const payment = update.message.successful_payment;
    const payload = JSON.parse(payment.invoice_payload);
    const { userId, coins } = payload;

    // !! Здесь добавь в свою БД:
    // await db.query('UPDATE users SET coins = coins + $1 WHERE telegram_id = $2', [coins, userId]);
    console.log(`✅ Зачислено ${coins} монет пользователю ${userId}`);
    console.log(`   Stars потрачено: ${payment.total_amount}`);
  }

  res.sendStatus(200);
});

// ── Запуск ────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`✅ Сервер запущен на порту ${PORT}`));
