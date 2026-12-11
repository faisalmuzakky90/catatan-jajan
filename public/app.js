const CATEGORIES = {
  income: ['Uang Jajan', 'Kiriman', 'Bonus / Lainnya'],
  expense: ['Makan & Minum', 'Transport', 'Belanja', 'Hiburan', 'Lainnya'],
};

const MONTH_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const MONTH_SHORT_ID = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Juni',
  'Juli', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

const isReadOnly = new URLSearchParams(window.location.search).get('mode') === 'ortu';

let state = {
  settings: { ownerName: 'Pocket Money', dailyRate: 50000, monthlyBudget: 1000000 },
  jajanDates: [],
  transactions: [],
};

let calYear = new Date().getFullYear();
let calMonth = new Date().getMonth(); // 0-indexed
let pendingMutations = 0;
let lastMutationAt = 0;
let toggleQueue = Promise.resolve();

const formatRp = (num) => 'Rp ' + Number(num || 0).toLocaleString('id-ID');

function getTodayStr() {
  return new Date().toISOString().slice(0, 10);
}

function formatDateID(dateStr) {
  if (!dateStr) return '-';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return `${d} ${MONTH_NAMES_ID[m - 1]} ${y}`;
}

function setSyncBadge(online) {
  const badge = document.getElementById('syncBadge');
  if (!badge) return;
  if (online) {
    badge.className = 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
    badge.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span> Sync';
  } else {
    badge.className = 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30';
    badge.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span> Offline';
  }
}

async function fetchData() {
  if (pendingMutations > 0 || Date.now() - lastMutationAt < 15000) return;
  try {
    const res = await fetch('/api/data', { cache: 'no-store' });
    if (!res.ok) throw new Error('Server error');
    if (pendingMutations > 0 || Date.now() - lastMutationAt < 15000) return;
    state = await res.json();
    localStorage.setItem('pocketmoney_backup', JSON.stringify(state));
    setSyncBadge(true);
    if (!isReadOnly && sessionStorage.getItem('dev_unlocked') !== '1') {
      showPinModal();
      return;
    }
    render();
  } catch {
    setSyncBadge(false);
    const cached = localStorage.getItem('pocketmoney_backup');
    if (cached) {
      state = JSON.parse(cached);
      render();
    }
  }
}

function switchTab(tab) {
  const beranda = document.getElementById('tab-beranda');
  const riwayat = document.getElementById('tab-riwayat');

  if (tab === 'riwayat') {
    beranda.classList.add('hidden');
    riwayat.classList.remove('hidden');
  } else {
    riwayat.classList.add('hidden');
    beranda.classList.remove('hidden');
    if (tab === 'kalender') {
      document.getElementById('calendarGrid').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  // Update desktop nav styles
  ['beranda', 'riwayat', 'kalender'].forEach((t) => {
    const btn = document.getElementById(`nav-${t}`);
    if (!btn) return;
    if (t === tab) {
      btn.className = 'nav-btn w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-semibold bg-gradient-to-r from-violet-600 to-purple-600 text-white shadow-lg shadow-violet-700/30 transition';
    } else {
      btn.className = 'nav-btn w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium text-violet-200/70 hover:bg-violet-500/10 hover:text-white transition';
    }
  });

  // Update mobile nav styles
  ['beranda', 'riwayat', 'kalender'].forEach((t) => {
    const mbtn = document.getElementById(`mnav-${t}`);
    if (!mbtn) return;
    mbtn.className = `mnav-btn flex flex-col items-center gap-0.5 px-3 py-1 ${t === tab ? 'text-violet-400' : 'text-slate-400'}`;
  });
}

function changeCalMonth(delta) {
  calMonth += delta;
  if (calMonth < 0) {
    calMonth = 11;
    calYear -= 1;
  } else if (calMonth > 11) {
    calMonth = 0;
    calYear += 1;
  }
  renderCalendar();
}

async function toggleJajanDate(dateStr) {
  if (isReadOnly) return;
  const exists = state.jajanDates.includes(dateStr);
  if (exists) {
    state.jajanDates = state.jajanDates.filter((d) => d !== dateStr);
  } else {
    state.jajanDates.push(dateStr);
    state.jajanDates.sort();
  }
  localStorage.setItem('pocketmoney_backup', JSON.stringify(state));
  renderCalendar();
  renderMonthDatesSummary();

  pendingMutations++;
  lastMutationAt = Date.now();
  toggleQueue = toggleQueue.then(async () => {
    try {
      const res = await fetch('/api/jajan-dates/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: dateStr }),
      });
      if (res.ok) {
        lastMutationAt = Date.now();
        const result = await res.json();
        if (pendingMutations === 1 && Array.isArray(result.jajanDates)) {
          state.jajanDates = result.jajanDates;
          localStorage.setItem('pocketmoney_backup', JSON.stringify(state));
          renderCalendar();
          renderMonthDatesSummary();
        }
        setSyncBadge(true);
      } else {
        const errData = await res.json().catch(() => ({}));
        console.error('Toggle jajan gagal:', res.status, errData);
        setSyncBadge(false);
        alert(`Gagal menyimpan ke server (${res.status}): ${errData.error || 'Periksa koneksi / Environment Variables Vercel'}`);
      }
    } catch (err) {
      console.error('Toggle jajan error:', err);
      setSyncBadge(false);
    } finally {
      pendingMutations = Math.max(0, pendingMutations - 1);
    }
  });
}

function renderCalendar() {
  document.getElementById('calMonthLabel').textContent = `${MONTH_NAMES_ID[calMonth]} ${calYear}`;
  const grid = document.getElementById('calendarGrid');
  const firstDay = new Date(calYear, calMonth, 1).getDay(); // 0=Min
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const prevMonthDays = new Date(calYear, calMonth, 0).getDate();

  let html = '';

  // Previous month trailing days
  for (let i = firstDay - 1; i >= 0; i--) {
    html += `<div class="py-2 text-slate-600 font-medium">${prevMonthDays - i}</div>`;
  }

  // Current month days
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const isMarked = state.jajanDates.includes(dateStr);
    const isToday = dateStr === getTodayStr();

    if (isMarked) {
      html += `
        <button onclick="toggleJajanDate('${dateStr}')" class="w-8 h-8 mx-auto rounded-full bg-gradient-to-br from-violet-500 to-purple-600 text-white font-bold shadow-md shadow-violet-600/40 flex items-center justify-center hover:scale-105 transition">
          ${d}
        </button>`;
    } else {
      html += `
        <button onclick="toggleJajanDate('${dateStr}')" class="w-8 h-8 mx-auto rounded-full ${isToday ? 'border border-violet-400 text-violet-200' : 'text-slate-200 hover:bg-violet-500/20'} font-semibold flex items-center justify-center transition">
          ${d}
        </button>`;
    }
  }

  grid.innerHTML = html;
}

function renderMonthDatesSummary() {
  const container = document.getElementById('monthDatesSummary');
  const grouped = {};

  state.jajanDates.forEach((dateStr) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return;
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (!grouped[key]) grouped[key] = { label: MONTH_SHORT_ID[m - 1], days: [] };
    grouped[key].days.push(d);
  });

  const keys = Object.keys(grouped).sort().slice(-4);
  const cardThemes = [
    'bg-indigo-950/70 border-indigo-500/30 text-indigo-300',
    'bg-emerald-950/60 border-emerald-500/30 text-emerald-300',
    'bg-pink-950/60 border-pink-500/30 text-pink-300',
    'bg-violet-950/70 border-violet-500/30 text-violet-300',
  ];

  if (keys.length === 0) {
    container.innerHTML = `
      <div class="col-span-2 sm:col-span-4 text-center py-6 text-xs text-violet-300/60">
        Belum ada tanggal jajan yang ditandai. Klik tanggal di Kalender Jatah!
      </div>`;
    return;
  }

  container.innerHTML = keys
    .map((k, idx) => {
      const item = grouped[k];
      const theme = cardThemes[idx % cardThemes.length];
      return `
        <div class="rounded-xl border p-3 ${theme}">
          <div class="text-xs font-bold mb-1.5">${item.label}</div>
          <div class="text-[11px] text-slate-200/90 leading-relaxed">${item.days.join(', ')}</div>
        </div>`;
    })
    .join('');
}

function render() {
  document.getElementById('sidebarTitle').textContent = state.settings.ownerName || 'Pocket Money';

  const totalIncome = state.transactions.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const totalExpense = state.transactions.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const balance = totalIncome - totalExpense;
  const dailyRate = Number(state.settings.dailyRate) || 50000;
  const daysLeft = balance > 0 ? Math.round(balance / dailyRate) : 0;

  document.getElementById('statBalance').textContent = formatRp(balance);
  document.getElementById('statIncome').textContent = formatRp(totalIncome);
  document.getElementById('statExpense').textContent = formatRp(totalExpense);
  document.getElementById('statDaysLeft').innerHTML = `<i class="ph-bold ph-clock"></i> ± ${daysLeft} hari lagi`;
  document.getElementById('summaryLastBalance').textContent = `${formatRp(balance)} (± ${daysLeft} hari)`;

  const pct = totalIncome > 0 ? Math.max(0, Math.min(100, Math.round((balance / totalIncome) * 100))) : 0;
  document.getElementById('balanceBar').style.width = `${pct}%`;

  // Recent Income (Riwayat Pemberian)
  const incomes = state.transactions.filter((t) => t.type === 'income').slice(0, 8);
  const recentEl = document.getElementById('recentIncomeList');
  if (incomes.length === 0) {
    recentEl.innerHTML = `
      <div class="text-center py-10 text-xs text-violet-300/60">
        Belum ada riwayat pemberian. Klik <b>+ Catat</b> untuk menambahkan!
      </div>`;
  } else {
    recentEl.innerHTML = incomes
      .map((t) => {
        const estDays = Math.max(1, Math.round(t.amount / dailyRate));
        return `
          <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#1a1433]/90 border border-violet-500/15 hover:border-violet-400/35 transition">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-400/20 flex items-center justify-center text-lg shrink-0">
                🎁
              </div>
              <div class="min-w-0">
                <p class="text-xs sm:text-sm font-bold text-white truncate">${formatDateID(t.date)}</p>
                <p class="text-[11px] text-violet-200/70 truncate">${t.note || 'Jajan'} ${formatRp(t.amount)} (${estDays} hari)</p>
              </div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <span class="text-xs sm:text-sm font-bold text-emerald-400 tabular-nums">${formatRp(t.amount)}</span>
              ${isReadOnly ? '' : `<button onclick="deleteTransaction('${t.id}')" title="Hapus" class="p-1 text-slate-500 hover:text-rose-400 transition">
                <i class="ph-bold ph-trash text-xs"></i>
              </button>`}
            </div>
          </div>`;
      })
      .join('');
  }

  // All Transactions (Tab Riwayat)
  const search = (document.getElementById('searchInput')?.value || '').toLowerCase();
  const typeFilter = document.getElementById('typeFilter')?.value || 'all';
  const filtered = state.transactions.filter((t) => {
    if (typeFilter !== 'all' && t.type !== typeFilter) return false;
    if (search && !(t.note || '').toLowerCase().includes(search) && !(t.category || '').toLowerCase().includes(search)) {
      return false;
    }
    return true;
  });

  const allEl = document.getElementById('allTransactionList');
  if (allEl) {
    if (filtered.length === 0) {
      allEl.innerHTML = `<div class="text-center py-10 text-xs text-violet-300/60">Tidak ada transaksi ditemukan.</div>`;
    } else {
      allEl.innerHTML = filtered
        .map((t) => {
          const isInc = t.type === 'income';
          return `
            <div class="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#1a1433]/90 border border-violet-500/15">
              <div class="flex items-center gap-3 min-w-0">
                <div class="w-10 h-10 rounded-xl ${isInc ? 'bg-emerald-500/15 text-emerald-400' : 'bg-pink-500/15 text-pink-400'} flex items-center justify-center text-lg shrink-0">
                  <i class="ph-fill ${isInc ? 'ph-gift' : 'ph-shopping-bag'}"></i>
                </div>
                <div class="min-w-0">
                  <p class="text-sm font-bold text-white truncate">${t.note || t.category}</p>
                  <p class="text-xs text-violet-200/70">${t.category} • ${formatDateID(t.date)}</p>
                </div>
              </div>
              <div class="flex items-center gap-2.5 shrink-0">
                <span class="text-sm font-bold tabular-nums ${isInc ? 'text-emerald-400' : 'text-pink-400'}">
                  ${isInc ? '+' : '-'}${formatRp(t.amount)}
                </span>
                ${isReadOnly ? '' : `<button onclick="deleteTransaction('${t.id}')" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 transition">
                  <i class="ph-bold ph-trash text-sm"></i>
                </button>`}
              </div>
            </div>`;
        })
        .join('');
    }
  }

  renderCalendar();
  renderMonthDatesSummary();
}

// Modals
function setTxType(type) {
  document.getElementById('txType').value = type;
  const btnInc = document.getElementById('btnTypeIncome');
  const btnExp = document.getElementById('btnTypeExpense');
  if (type === 'income') {
    btnInc.className = 'py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white transition';
    btnExp.className = 'py-2 rounded-lg text-xs font-semibold text-slate-400 transition';
  } else {
    btnInc.className = 'py-2 rounded-lg text-xs font-semibold text-slate-400 transition';
    btnExp.className = 'py-2 rounded-lg text-xs font-semibold bg-pink-600 text-white transition';
  }
  document.getElementById('txCategory').innerHTML = CATEGORIES[type]
    .map((c) => `<option value="${c}">${c}</option>`)
    .join('');
}

function openAddModal(type = 'income') {
  setTxType(type);
  document.getElementById('txDate').value = getTodayStr();
  const modal = document.getElementById('addModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeAddModal() {
  const modal = document.getElementById('addModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

async function handleTxSubmit(e) {
  e.preventDefault();
  const type = document.getElementById('txType').value;
  const amount = Number(document.getElementById('txAmount').value);
  const category = document.getElementById('txCategory').value;
  const date = document.getElementById('txDate').value;
  const note = document.getElementById('txNote').value.trim();

  if (!amount || amount <= 0) return;

  const newTx = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    type,
    amount,
    category,
    date,
    note,
    createdAt: new Date().toISOString(),
  };

  state.transactions.unshift(newTx);
  localStorage.setItem('pocketmoney_backup', JSON.stringify(state));
  document.getElementById('txAmount').value = '';
  document.getElementById('txNote').value = '';
  closeAddModal();
  render();

  try {
    const res = await fetch('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newTx),
    });
    if (res.ok) setSyncBadge(true);
  } catch {
    setSyncBadge(false);
  }
}

async function deleteTransaction(id) {
  if (!confirm('Hapus transaksi ini?')) return;
  state.transactions = state.transactions.filter((t) => t.id !== id);
  localStorage.setItem('pocketmoney_backup', JSON.stringify(state));
  render();

  try {
    await fetch(`/api/transactions/${id}`, { method: 'DELETE' });
  } catch {
    setSyncBadge(false);
  }
}

function openSettingsModal() {
  document.getElementById('settingOwner').value = state.settings.ownerName || 'Pocket Money';
  document.getElementById('settingDailyRate').value = state.settings.dailyRate || 50000;
  document.getElementById('settingDevPin').value = state.settings.devPin || '1234';
  const modal = document.getElementById('settingsModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeSettingsModal() {
  const modal = document.getElementById('settingsModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

async function saveSettings() {
  state.settings.ownerName = document.getElementById('settingOwner').value.trim() || 'Pocket Money';
  state.settings.dailyRate = Number(document.getElementById('settingDailyRate').value) || 50000;
  state.settings.devPin = document.getElementById('settingDevPin').value.trim() || '1234';
  localStorage.setItem('pocketmoney_backup', JSON.stringify(state));
  closeSettingsModal();
  render();

  try {
    await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state.settings),
    });
  } catch {
    setSyncBadge(false);
  }
}

function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pocketmoney-backup-${getTodayStr()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

async function importData(e) {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed.transactions)) throw new Error('Format tidak valid');
    state = parsed;
    localStorage.setItem('pocketmoney_backup', JSON.stringify(state));
    await fetch('/api/data', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    });
    closeSettingsModal();
    render();
    alert('Data berhasil diimport!');
  } catch {
    alert('File JSON tidak valid.');
  }
}

async function editSaldoDirect() {
  if (isReadOnly) return;
  const totalIncome = state.transactions.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const totalExpense = state.transactions.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const currentBalance = totalIncome - totalExpense;

  const input = prompt('Masukkan Saldo Aktif saat ini (Rp):', currentBalance);
  if (input === null) return;
  const target = Number(input.replace(/[^\d-]/g, ''));
  if (Number.isNaN(target)) return alert('Nominal tidak valid.');

  const diff = target - currentBalance;
  if (diff === 0) return;

  const newTx = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    type: diff > 0 ? 'income' : 'expense',
    amount: Math.abs(diff),
    category: diff > 0 ? 'Uang Jajan' : 'Lainnya',
    date: getTodayStr(),
    note: 'Penyesuaian Saldo',
    createdAt: new Date().toISOString(),
  };

  state.transactions.unshift(newTx);
  localStorage.setItem('pocketmoney_backup', JSON.stringify(state));
  render();

  try {
    await fetch('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newTx),
    });
  } catch {
    setSyncBadge(false);
  }
}

// Init
function togglePasswordVisibility(inputId, iconId) {
  const input = document.getElementById(inputId);
  const icon = document.getElementById(iconId);
  if (!input || !icon) return;
  if (input.type === 'password') {
    input.type = 'text';
    icon.classList.remove('ph-eye');
    icon.classList.add('ph-eye-slash');
  } else {
    input.type = 'password';
    icon.classList.remove('ph-eye-slash');
    icon.classList.add('ph-eye');
  }
}

function showPinModal() {
  const modal = document.getElementById('pinModal');
  const input = document.getElementById('devPinInput');
  const err = document.getElementById('pinErrorMsg');
  const eye = document.getElementById('devPinEye');
  if (!modal || !input) return;
  input.value = '';
  input.type = 'password';
  if (eye) {
    eye.classList.remove('ph-eye-slash');
    eye.classList.add('ph-eye');
  }
  if (err) err.classList.add('hidden');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  setTimeout(() => input.focus(), 50);
}

function submitPinModal(e) {
  e.preventDefault();
  const input = document.getElementById('devPinInput');
  const err = document.getElementById('pinErrorMsg');
  const modal = document.getElementById('pinModal');
  const expectedPin = state.settings?.devPin || '1234';
  if (input.value === expectedPin) {
    sessionStorage.setItem('dev_unlocked', '1');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    render();
  } else {
    if (err) err.classList.remove('hidden');
    input.value = '';
    input.focus();
  }
}

function cancelPinModal() {
  window.location.search = '?mode=ortu';
}

if (isReadOnly) {
  document.querySelectorAll('button[onclick*="openAddModal"], button[onclick*="openSettingsModal"], #btnEditSaldo').forEach((el) => {
    el.classList.add('hidden');
  });
  const h2 = document.querySelector('header h2');
  if (h2) {
    h2.insertAdjacentHTML(
      'beforeend',
      '<span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-violet-500/20 text-violet-200 border border-violet-400/30">Mode Pantau (Ortu)</span>'
    );
  }
}

document.getElementById('todayDateText').textContent = formatDateID(getTodayStr());
fetchData();
if (isReadOnly) {
  setInterval(fetchData, 5000);
}
