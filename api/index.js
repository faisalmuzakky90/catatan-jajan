const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const DATA_KEY = 'pocketmoney_data';

const DEFAULT_DATA = {
  settings: {
    ownerName: 'Pocket Money',
    dailyRate: 50000,
    monthlyBudget: 1000000,
    devPin: '1234',
  },
  jajanDates: [],
  transactions: [],
};

async function readData() {
  if (!UPSTASH_URL || !UPSTASH_TOKEN) {
    throw new Error('UPSTASH_REDIS_REST_URL dan UPSTASH_REDIS_REST_TOKEN belum diatur di Environment Variables Vercel');
  }
  const res = await fetch(`${UPSTASH_URL}/get/${DATA_KEY}`, {
    headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Upstash read error: ${res.status}`);
  const json = await res.json();
  const record = json.result ? JSON.parse(json.result) : {};
  return {
    settings: { ...DEFAULT_DATA.settings, ...(record.settings || {}) },
    jajanDates: Array.isArray(record.jajanDates) ? record.jajanDates : [],
    transactions: Array.isArray(record.transactions) ? record.transactions : [],
  };
}

async function writeData(data) {
  if (!UPSTASH_URL || !UPSTASH_TOKEN) {
    throw new Error('UPSTASH_REDIS_REST_URL dan UPSTASH_REDIS_REST_TOKEN belum diatur di Environment Variables Vercel');
  }
  const res = await fetch(`${UPSTASH_URL}/set/${DATA_KEY}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${UPSTASH_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error(`Upstash write error: ${res.status}`);
  return data;
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const rawPath = (req.url || '').split('?')[0];
  const queryPath = req.query && req.query.path ? `/api/${Array.isArray(req.query.path) ? req.query.path.join('/') : req.query.path}` : null;
  const urlPath = queryPath || rawPath;

  try {
    if (urlPath === '/api/data' && req.method === 'GET') {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const data = await readData();
      return res.status(200).json(data);
    }

    if (urlPath === '/api/data' && req.method === 'PUT') {
      const body = req.body || {};
      const nextData = {
        settings: { ...DEFAULT_DATA.settings, ...(body.settings || {}) },
        jajanDates: Array.isArray(body.jajanDates) ? body.jajanDates : [],
        transactions: Array.isArray(body.transactions) ? body.transactions : [],
      };
      await writeData(nextData);
      return res.status(200).json(nextData);
    }

    if (urlPath === '/api/jajan-dates/toggle' && req.method === 'POST') {
      const { date } = req.body || {};
      if (!date) return res.status(400).json({ error: 'Missing date' });
      const data = await readData();
      if (data.jajanDates.includes(date)) {
        data.jajanDates = data.jajanDates.filter((d) => d !== date);
      } else {
        data.jajanDates.push(date);
        data.jajanDates.sort();
      }
      await writeData(data);
      return res.status(200).json({ jajanDates: data.jajanDates });
    }

    if (urlPath === '/api/transactions' && req.method === 'POST') {
      const tx = req.body || {};
      const data = await readData();
      const newTx = {
        id: tx.id || Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        type: tx.type === 'income' ? 'income' : 'expense',
        amount: Number(tx.amount) || 0,
        category: String(tx.category || 'Lainnya'),
        note: String(tx.note || ''),
        date: tx.date || new Date().toISOString().slice(0, 10),
        createdAt: tx.createdAt || new Date().toISOString(),
      };
      data.transactions.unshift(newTx);
      await writeData(data);
      return res.status(201).json(newTx);
    }

    if (urlPath.startsWith('/api/transactions/') && req.method === 'DELETE') {
      const id = urlPath.replace('/api/transactions/', '');
      const data = await readData();
      data.transactions = data.transactions.filter((t) => t.id !== id);
      await writeData(data);
      return res.status(200).json({ ok: true });
    }

    if (urlPath === '/api/settings' && req.method === 'PUT') {
      const body = req.body || {};
      const data = await readData();
      data.settings = { ...data.settings, ...body };
      await writeData(data);
      return res.status(200).json(data.settings);
    }

    return res.status(404).json({ error: 'Not Found', urlPath });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
