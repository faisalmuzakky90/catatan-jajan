const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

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

const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const DATA_KEY = 'pocketmoney_data';

async function readData() {
  if (UPSTASH_URL && UPSTASH_TOKEN) {
    const res = await fetch(`${UPSTASH_URL}/get/${DATA_KEY}`, {
      headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`Upstash read error: ${res.status}`);
    const json = await res.json();
    const parsed = json.result ? JSON.parse(json.result) : {};
    return {
      settings: { ...DEFAULT_DATA.settings, ...(parsed.settings || {}) },
      jajanDates: Array.isArray(parsed.jajanDates) ? parsed.jajanDates : [],
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
    };
  }
  try {
    if (!fs.existsSync(DATA_FILE)) {
      fs.writeFileSync(DATA_FILE, JSON.stringify(DEFAULT_DATA, null, 2), 'utf8');
      return JSON.parse(JSON.stringify(DEFAULT_DATA));
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      settings: { ...DEFAULT_DATA.settings, ...(parsed.settings || {}) },
      jajanDates: Array.isArray(parsed.jajanDates) ? parsed.jajanDates : [],
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
    };
  } catch (err) {
    console.error('Error reading data.json:', err);
    return JSON.parse(JSON.stringify(DEFAULT_DATA));
  }
}

async function writeData(data) {
  if (UPSTASH_URL && UPSTASH_TOKEN) {
    const res = await fetch(`${UPSTASH_URL}/set/${DATA_KEY}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${UPSTASH_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(`Upstash write error: ${res.status}`);
    return;
  }
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function getLocalIPs() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(payload));
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
      if (body.length > 2e6) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const urlPath = req.url.split('?')[0];

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  // API Routes
  if (urlPath === '/api/data' && req.method === 'GET') {
    return sendJson(res, 200, await readData());
  }

  if (urlPath === '/api/data' && req.method === 'PUT') {
    try {
      const body = await parseBody(req);
      const nextData = {
        settings: { ...DEFAULT_DATA.settings, ...(body.settings || {}) },
        jajanDates: Array.isArray(body.jajanDates) ? body.jajanDates : [],
        transactions: Array.isArray(body.transactions) ? body.transactions : [],
      };
      await writeData(nextData);
      return sendJson(res, 200, nextData);
    } catch (err) {
      return sendJson(res, 400, { error: 'Invalid JSON payload' });
    }
  }

  if (urlPath === '/api/jajan-dates/toggle' && req.method === 'POST') {
    try {
      const { date } = await parseBody(req);
      if (!date) return sendJson(res, 400, { error: 'Missing date' });
      const data = await readData();
      const exists = data.jajanDates.includes(date);
      if (exists) {
        data.jajanDates = data.jajanDates.filter((d) => d !== date);
      } else {
        data.jajanDates.push(date);
        data.jajanDates.sort();
      }
      await writeData(data);
      return sendJson(res, 200, { jajanDates: data.jajanDates });
    } catch (err) {
      return sendJson(res, 400, { error: 'Invalid request' });
    }
  }

  if (urlPath === '/api/transactions' && req.method === 'POST') {
    try {
      const tx = await parseBody(req);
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
      return sendJson(res, 201, newTx);
    } catch (err) {
      return sendJson(res, 400, { error: 'Invalid transaction data' });
    }
  }

  if (urlPath.startsWith('/api/transactions/') && req.method === 'DELETE') {
    const id = urlPath.replace('/api/transactions/', '');
    const data = readData();
    const before = data.transactions.length;
    data.transactions = data.transactions.filter((t) => t.id !== id);
    if (data.transactions.length === before) {
      return sendJson(res, 404, { error: 'Transaction not found' });
    }
    writeData(data);
    return sendJson(res, 200, { ok: true });
  }

  if (urlPath === '/api/settings' && req.method === 'PUT') {
    try {
      const body = await parseBody(req);
      const data = await readData();
      data.settings = { ...data.settings, ...body };
      await writeData(data);
      return sendJson(res, 200, data.settings);
    } catch (err) {
      return sendJson(res, 400, { error: 'Invalid settings data' });
    }
  }

  // Static files from /public
  let filePath = path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLocalIPs();
  console.log('\n==================================================');
  console.log('  DompetJajan Server Aktif!');
  console.log('==================================================');
  console.log(`  Buka di Laptop : http://localhost:${PORT}`);
  if (ips.length > 0) {
    ips.forEach((ip) => {
      console.log(`  Buka di HP     : http://${ip}:${PORT}`);
    });
  } else {
    console.log('  Buka di HP     : Pastikan HP & Laptop di Wi-Fi yang sama');
  }
  console.log('==================================================\n');
});
