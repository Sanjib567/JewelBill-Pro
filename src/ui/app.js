const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const m = Calc.money;
const fmtDate = d => d ? d.split('-').reverse().join('/') : '';
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const iso = (y, mo, d) => `${y}-${String(mo + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const span = (y, mo) => [iso(y, mo, 1), iso(y, mo, new Date(y, mo + 1, 0).getDate())];
const invLabel = n => Calc.formatInv(n, shop?.invoicePrefix || '');

const main = $('#main'), dlg = $('#dlg');
let shop, draft, currentPage = 'home', currentUser = null;
let chartState = { range: '30d', type: 'bar' };

/* ---------- Theme & Daily Rates (Saved Locally) ---------- */
function applyTheme(name) {
  const allowed = ['royal-gold', 'emerald-velvet', 'ruby-noir'];
  const theme = allowed.includes(name) ? name : 'royal-gold';
  document.body.dataset.theme = theme;
  localStorage.setItem('jb_theme', theme);
}
function getRates() {
  try { return JSON.parse(localStorage.getItem('jb_rates') || '{}'); }
  catch { return {}; }
}
function saveRates(r) {
  localStorage.setItem('jb_rates', JSON.stringify({ ...r, updated: today() }));
  updateRatePill();
}
function updateRatePill() {
  const el = $('#ratePillText');
  if (!el) return;
  const r = getRates();
  const parts = [];
  if (r.g22 > 0) parts.push(`22K: ₹${Number(r.g22).toLocaleString('en-IN')}/g`);
  if (r.silver > 0) parts.push(`Ag: ₹${Number(r.silver).toLocaleString('en-IN')}/g`);
  el.textContent = parts.length ? parts.join('  •  ') : 'Rates: Not Set';
}

/* ---------- Toast & Connection Pill ---------- */
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.style.display = 'block';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.style.display = 'none', 3800);
}
window.toast = toast;
window.addEventListener('unhandledrejection', e => toast(e.reason?.message || 'Something went wrong'));

function updateConn() {
  const pill = $('#connStatus'), txt = $('#connText');
  if (!pill || !txt) return;
  const online = navigator.onLine;
  pill.classList.toggle('offline', !online);
  txt.textContent = online ? 'Online • Local Saved' : 'Offline Mode';
}
window.addEventListener('online', updateConn);
window.addEventListener('offline', updateConn);

/* ---------- Helpers ---------- */
const field = (name, label, value = '', attrs = '', cls = '') =>
  `<label class="${cls}">${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;

const kpi = (label, value, note = '', tone = '') =>
  `<div class="kpi ${tone}"><span class="label">${label}</span><b>${value}</b>${note ? `<small>${note}</small>` : ''}</div>`;

const rangeFor = p => {
  const n = new Date(), y = n.getFullYear(), mo = n.getMonth();
  if (p === 'today') { const t = today(); return [t, t]; }
  if (p === 'month') return span(y, mo);
  if (p === 'last') { const d = new Date(y, mo - 1, 1); return span(d.getFullYear(), d.getMonth()); }
  if (p === 'year') return [`${y}-01-01`, `${y}-12-31`];
  return ['', ''];
};

function exportCsv(filename, headers, rows) {
  const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(cell).join(','), ...rows.map(r => r.map(cell).join(','))].join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('CSV exported');
}

/* ---------- Close Row Action Menus on Outside Click ---------- */
document.addEventListener('click', e => {
  if (!e.target.closest('.row-menu-wrap')) $$('.row-menu.open').forEach(x => x.classList.remove('open'));
});

/* ---------- Invoice Table (With Print, PDF & More Menu) ---------- */
function billTable(bills, showActions = true) {
  if (!bills.length) return '<div class="empty">No invoices found. Click <b>+ Add Sale</b> to create your first bill.</div>';
  return `<div class="table-wrap"><table>
    <thead><tr>
      <th>Date</th><th>Invoice</th><th>Customer</th><th>Payment</th>
      <th class="r">Total</th><th class="r">Balance</th><th>Status</th>
      ${showActions ? '<th class="r">Actions</th>' : ''}
    </tr></thead>
    <tbody>
    ${bills.map(b => {
      const status = b.cancelled
        ? '<span class="badge void">Cancelled</span>'
        : b.balance > 0 ? '<span class="badge warn">Due</span>' : '<span class="badge ok">Paid</span>';
      return `<tr class="click ${b.cancelled ? 'void' : ''}" data-bill="${b.id}">
        <td>${fmtDate(b.date)}</td>
        <td><b>${esc(invLabel(b.number))}</b></td>
        <td>${esc(b.name)}${b.phone ? `<br><small style="color:#64748b">${esc(b.phone)}</small>` : ''}</td>
        <td>${esc(b.mode)}</td>
        <td class="r"><b>${m(b.total)}</b></td>
        <td class="r">${m(b.balance)}</td>
        <td>${status}</td>
        ${showActions ? `<td class="r"><div class="row-actions">
          <button type="button" class="sm soft" data-act="print" data-id="${b.id}" title="Print Invoice">🖨</button>
          <button type="button" class="sm soft" data-act="pdf" data-id="${b.id}" title="Download PDF">PDF</button>
          <div class="row-menu-wrap">
            <button type="button" class="sm soft" data-menu="${b.id}" title="More options">⋮</button>
            <div class="row-menu" id="menu-${b.id}">
              <button type="button" data-act="view" data-id="${b.id}">👁 View / Preview</button>
              ${!b.cancelled && b.balance > 0 ? `<button type="button" data-act="receive" data-id="${b.id}" data-bal="${(b.balance / 100).toFixed(2)}">💰 Receive Balance</button>` : ''}
              ${!b.cancelled ? `<button type="button" class="danger" data-act="cancel" data-id="${b.id}">✕ Cancel Bill</button>` : ''}
            </div>
          </div>
        </div></td>` : ''}
      </tr>`;
    }).join('')}
    </tbody></table></div>`;
}

function bindBills(el, onChange) {
  $$('[data-bill]', el).forEach(tr => tr.onclick = e => {
    if (e.target.closest('[data-act]') || e.target.closest('.row-menu-wrap')) return;
    showBill(Number(tr.dataset.bill));
  });
  $$('[data-menu]', el).forEach(btn => btn.onclick = e => {
    e.stopPropagation();
    const target = $(`#menu-${btn.dataset.menu}`);
    const wasOpen = target.classList.contains('open');
    $$('.row-menu.open').forEach(x => x.classList.remove('open'));
    if (!wasOpen) target.classList.add('open');
  });
  $$('[data-act]', el).forEach(btn => btn.onclick = async e => {
    e.stopPropagation();
    $$('.row-menu.open').forEach(x => x.classList.remove('open'));
    const id = Number(btn.dataset.id), act = btn.dataset.act;
    if (act === 'view') showBill(id);
    if (act === 'print') await api('print', id);
    if (act === 'pdf' && await api('pdf', id)) toast('PDF saved');
    if (act === 'receive') {
      const amt = prompt('Enter amount received:', btn.dataset.bal);
      if (amt == null || amt === '') return;
      await api('receive', [id, amt]);
      toast('Payment recorded');
      if (onChange) onChange(); else go(currentPage);
    }
    if (act === 'cancel') {
      if (!confirm('Cancel this bill? It stays in records marked Cancelled.')) return;
      await api('cancel', id);
      toast('Bill cancelled');
      if (onChange) onChange(); else go(currentPage);
    }
  });
}

async function showBill(id) {
  const b = await api('bill', id);
  const label = invLabel(b.number);
  dlg.innerHTML = `<div class="dlg-head">
      <strong>Tax Invoice ${esc(label)} · ${esc(b.customer.name)}</strong>
      <button type="button" class="sm soft" id="closeTop">✕ Close</button>
    </div>
    <iframe sandbox></iframe>
    <div class="actions">
      <button type="button" id="print">🖨 Direct Print</button>
      <button type="button" class="gold" id="pdf">📄 Download PDF</button>
      ${!b.cancelled && b.balance > 0 ? `<input id="amt" type="number" min="0" step="0.01" style="width:165px" placeholder="Amount received"><button type="button" class="outline" id="receive">Receive Balance</button>` : ''}
      ${b.cancelled ? '' : '<button type="button" class="outline" id="cancel">Cancel Bill</button>'}
    </div>`;
  $('iframe', dlg).srcdoc = invoiceHtml(b);
  $('#print').onclick = () => api('print', id);
  $('#pdf').onclick = async () => { if (await api('pdf', id)) toast('PDF saved'); };
  if ($('#receive')) $('#receive').onclick = async () => {
    await api('receive', [id, $('#amt').value]);
    toast('Payment recorded');
    dlg.close(); go(currentPage);
  };
  if ($('#cancel')) $('#cancel').onclick = async () => {
    if (!confirm('Cancel this bill?')) return;
    await api('cancel', id);
    toast('Bill cancelled');
    dlg.close(); go(currentPage);
  };
  $('#closeTop').onclick = () => dlg.close();
  dlg.showModal();
}

/* ---------- Interactive Sales Graph (Bar + Smooth Area, Crisp Hover Tooltip) ---------- */
function buildChartSeries(bills, range) {
  const active = bills.filter(b => !b.cancelled && b.date);
  const now = new Date();
  const buckets = [];

  if (range === '7d' || range === '30d') {
    const count = range === '7d' ? 7 : 30;
    const map = {};
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = iso(d.getFullYear(), d.getMonth(), d.getDate());
      const label = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      const b = { key, label, short: count === 7 ? d.toLocaleDateString('en-IN', { weekday: 'short' }) : String(d.getDate()), total: 0, count: 0 };
      buckets.push(b);
      map[key] = b;
    }
    for (const bill of active) {
      if (map[bill.date]) { map[bill.date].total += bill.total; map[bill.date].count += 1; }
    }
  } else {
    const count = range === '6m' ? 6 : 12;
    const map = {};
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
      const short = d.toLocaleDateString('en-IN', { month: 'short' });
      const b = { key, label, short, total: 0, count: 0 };
      buckets.push(b);
      map[key] = b;
    }
    for (const bill of active) {
      const mk = bill.date.slice(0, 7);
      if (map[mk]) { map[mk].total += bill.total; map[mk].count += 1; }
    }
  }
  return buckets;
}

function niceCeil(val) {
  if (val <= 0) return 5000000; // ₹50,000 default scale when empty
  const exp = Math.pow(10, Math.floor(Math.log10(val)));
  const n = val / exp;
  const nice = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return nice * exp;
}

function smoothPath(pts) {
  if (pts.length < 2) return '';
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i], p1 = pts[i + 1];
    const cx = (p0[0] + p1[0]) / 2;
    d += ` C${cx.toFixed(1)},${p0[1].toFixed(1)} ${cx.toFixed(1)},${p1[1].toFixed(1)} ${p1[0].toFixed(1)},${p1[1].toFixed(1)}`;
  }
  return d;
}

function renderInteractiveChart(container, bills) {
  const series = buildChartSeries(bills, chartState.range);
  const sum = series.reduce((a, b) => a + b.total, 0);
  const count = series.reduce((a, b) => a + b.count, 0);
  const maxRaw = Math.max(...series.map(b => b.total), 0);
  const maxVal = niceCeil(maxRaw);

  const rangeName = { '7d': 'Last 7 Days', '30d': 'Last 30 Days', '6m': 'Last 6 Months', '1y': 'Last 12 Months' }[chartState.range];
  const avg = count ? Math.round(sum / count) : 0;

  const yLabels = [1, 0.75, 0.5, 0.25, 0].map(f => `<span>${Calc.moneyShort(maxVal * f)}</span>`).join('');
  const xStep = series.length > 15 ? 5 : series.length > 8 ? 2 : 1;
  const xLabels = series.map((b, i) =>
    `<span style="opacity:${i === 0 || i === series.length - 1 || i % xStep === 0 ? 1 : 0}">${esc(b.short)}</span>`
  ).join('');

  let chartBody = '';
  if (chartState.type === 'bar') {
    chartBody = `<div class="chart-bar-layer">
      ${series.map((b, i) => {
        const pct = maxVal > 0 ? Math.max((b.total / maxVal) * 100, b.total > 0 ? 4 : 1) : 1;
        return `<div class="bar-col" data-idx="${i}">
          <div class="bar-fill ${b.total === 0 ? 'zero' : ''}" style="height:${pct.toFixed(1)}%;animation-delay:${Math.min(i * 15, 240)}ms"></div>
        </div>`;
      }).join('')}
    </div>`;
  } else {
    const W = 1000, H = 220;
    const pts = series.map((b, i) => [
      series.length === 1 ? W / 2 : (i / (series.length - 1)) * W,
      H - (b.total / maxVal) * (H - 8)
    ]);
    const line = smoothPath(pts);
    const area = `${line} L${W},${H} L0,${H} Z`;
    const dots = pts.map(([x, y], i) => series[i].total > 0
      ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" fill="#fff" stroke="var(--chart-stroke)" stroke-width="2.5" style="pointer-events:none"/>`
      : '').join('');
    const hits = series.map((_, i) => {
      const w = W / series.length;
      return `<rect x="${(i * w).toFixed(1)}" y="0" width="${w.toFixed(1)}" height="${H}" fill="transparent" data-idx="${i}" style="cursor:pointer"/>`;
    }).join('');
    chartBody = `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <defs>
        <linearGradient id="luxArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#c6a15b" stop-opacity="0.30"/>
          <stop offset="100%" stop-color="#c6a15b" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      <path d="${area}" fill="url(#luxArea)"/>
      <path d="${line}" fill="none" stroke="#171717" stroke-width="2.4" stroke-linecap="round" class="chart-line-anim"/>
      ${dots}
      ${hits}
    </svg>`;
  }

  container.innerHTML = `
    <div class="graph-header">
      <div>
        <span style="color:#64748b;font-weight:700;font-size:12.5px;text-transform:uppercase;letter-spacing:.4px">Sales Trend · ${rangeName}</span>
        <div class="graph-total">${m(sum)}</div>
        <div class="graph-meta">
          <span class="badge">${count} ${count === 1 ? 'invoice' : 'invoices'}</span>
          <span class="badge ok">Avg ${m(avg)}</span>
        </div>
      </div>
      <div class="chart-controls">
        <div class="seg-group" id="chartTypeGrp">
          <button type="button" data-ctype="bar" class="${chartState.type === 'bar' ? 'active' : ''}">Bars</button>
          <button type="button" data-ctype="area" class="${chartState.type === 'area' ? 'active' : ''}">Curve</button>
        </div>
        <div class="seg-group" id="chartRangeGrp">
          ${[['7d', '7D'], ['30d', '30D'], ['6m', '6M'], ['1y', '1Y']].map(([k, lbl]) =>
            `<button type="button" data-crange="${k}" class="${chartState.range === k ? 'active' : ''}">${lbl}</button>`
          ).join('')}
        </div>
      </div>
    </div>
    <div class="chart-stage" id="chartStage">
      <div class="chart-y-axis">${yLabels}</div>
      <div class="chart-grid"><span></span><span></span><span></span><span></span><span></span></div>
      ${chartBody}
      <div class="chart-x-axis">${xLabels}</div>
      <div class="chart-tooltip" id="chartTip"></div>
      ${sum === 0 ? '<div class="chart-empty">No sales in this period yet — create a bill to see your live graph.</div>' : ''}
    </div>`;

  // Wire controls
  $$('[data-ctype]', container).forEach(btn => btn.onclick = () => {
    chartState.type = btn.dataset.ctype;
    renderInteractiveChart(container, bills);
  });
  $$('[data-crange]', container).forEach(btn => btn.onclick = () => {
    chartState.range = btn.dataset.crange;
    renderInteractiveChart(container, bills);
  });

  // Wire crisp HTML hover tooltip (never stretches!)
  const stage = $('#chartStage', container);
  const tip = $('#chartTip', container);
  $$('[data-idx]', stage).forEach(el => {
    el.addEventListener('mouseenter', () => {
      const idx = Number(el.dataset.idx);
      const item = series[idx];
      if (!item) return;
      const pctX = (idx + 0.5) / series.length;
      const leftPx = 56 + pctX * (stage.clientWidth - 68);
      const ratioY = maxVal > 0 ? item.total / maxVal : 0;
      const topPx = 12 + (1 - ratioY) * (stage.clientHeight - 42);
      tip.innerHTML = `<span>${esc(item.label)} · ${item.count} ${item.count === 1 ? 'bill' : 'bills'}</span><strong>${m(item.total)}</strong>`;
      tip.style.left = `${Math.min(Math.max(leftPx, 100), stage.clientWidth - 75)}px`;
      tip.style.top = `${Math.max(topPx, 54)}px`;
      tip.style.display = 'block';
    });
    el.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
  });
}

const TITLES = {
  home: 'Dashboard',
  new: 'Add Sale',
  purchase: 'Purchase',
  bills: 'Sale Invoices',
  customers: 'Parties',
  reports: 'Reports & GST',
  settings: 'Shop Settings',
  advanced: 'Advanced Control Center',
  admin: 'Admin Panel'
};

const pages = {
  async home() {
    const [d, bills] = await Promise.all([api('dashboard'), api('bills', {})]);
    main.innerHTML = `
      <div class="kpi-duo cols-4">
        <div class="kpi-card recv">
          <div>
            <span class="label">Total Receivable</span>
            <b>${m(d.all.balance)}</b>
            <small>${d.customers} ${d.customers === 1 ? 'Party' : 'Parties'}</small>
          </div>
          <div class="kpi-icon green">↓</div>
        </div>
        <div class="kpi-card pay">
          <div>
            <span class="label">Total Payable</span>
            <b>${m(d.payable || 0)}</b>
            <small>${d.purchasesCount || 0} purchase ${(d.purchasesCount || 0) === 1 ? 'bill' : 'bills'}</small>
          </div>
          <div class="kpi-icon red">↑</div>
        </div>
        <div class="kpi-card">
          <div>
            <span class="label">This Month Sales</span>
            <b>${m(d.month.total)}</b>
            <small>${d.month.bills} ${d.month.bills === 1 ? 'invoice' : 'invoices'} generated</small>
          </div>
          <div class="kpi-icon gold">₹</div>
        </div>
        <div class="kpi-card">
          <div>
            <span class="label">Total Purchases</span>
            <b>${m(d.purchasesTotal || 0)}</b>
            <small>${d.purchasesCount || 0} recorded ${(d.purchasesCount || 0) === 1 ? 'entry' : 'entries'}</small>
          </div>
          <div class="kpi-icon gold">▤</div>
        </div>
      </div>

      <div class="card" id="chartCard"></div>

      <div class="card">
        <div class="card-head">
          <h3>Most Used Reports</h3>
          <button type="button" class="sm outline" id="viewAllRep">View All</button>
        </div>
        <div class="quick-reports">
          <div class="qr-card" data-go="bills"><span>Sale Report</span><span class="arrow">→</span></div>
          <div class="qr-card" data-go="bills"><span>All Transactions</span><span class="arrow">→</span></div>
          <div class="qr-card" data-go="reports"><span>GST Summary</span><span class="arrow">→</span></div>
          <div class="qr-card" data-go="customers"><span>Party Statement</span><span class="arrow">→</span></div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>Recent Sale Invoices</h3>
          <button type="button" class="sm" id="viewAll">View All →</button>
        </div>
        ${billTable(bills.slice(0, 6))}
      </div>`;

    renderInteractiveChart($('#chartCard'), bills);
    $('#viewAll').onclick = () => go('bills');
    $('#viewAllRep').onclick = () => go('reports');
    $$('[data-go]', main).forEach(el => el.onclick = () => go(el.dataset.go));
    bindBills(main);
  },

  async purchase() {
    const purchases = await api('purchases', {});
    const pDraft = {
      partyName: '', partyPhone: '', billNo: '', date: today(),
      mode: 'Cash', withGst: true, otherState: false, paid: '',
      items: [{ name: '', qty: '', price: '', making: '' }]
    };

    main.innerHTML = `<form id="pf" class="sale-shell">
      <div class="sale-topbar">
        <div class="sale-title-group">
          <h2>Purchase</h2>
          <span class="badge">Old Gold / Wholesaler Stock</span>
        </div>
        <span class="badge">HSN/SAC ${Calc.HSN}</span>
      </div>

      <div class="sale-meta">
        <div class="sale-meta-left">
          <div class="grid cols-2">
            ${field('partyName', 'Party / Supplier *', '', 'placeholder="Wholesaler or customer name"')}
            ${field('partyPhone', 'Phone No.', '', 'maxlength="15" placeholder="10-digit mobile"')}
          </div>
        </div>
        <div class="sale-meta-right">
          <div class="meta-row-inline"><span>Bill Number</span><input name="billNo" placeholder="Supplier bill no."></div>
          <div class="meta-row-inline"><span>Bill Date</span><input name="date" type="date" value="${today()}" required></div>
          <div class="meta-row-inline">
            <span>Tax Type</span>
            <select name="taxType">
              <option value="same">GST 3% (CGST+SGST)</option>
              <option value="other">GST 3% (IGST)</option>
              <option value="none">No GST (Old Gold / Unreg.)</option>
            </select>
          </div>
        </div>
      </div>

      <div class="table-wrap">
        <table class="sheet">
          <thead>
            <tr>
              <th class="r" style="width:36px">#</th>
              <th style="min-width:240px">ITEM</th>
              <th style="width:68px;text-align:center">HSN</th>
              <th style="width:94px">QTY / WT</th>
              <th style="width:52px;text-align:center">UNIT</th>
              <th style="width:116px">PRICE / UNIT</th>
              <th style="width:104px">MAKING</th>
              <th class="r" style="width:110px">GST</th>
              <th class="r" style="width:120px">AMOUNT</th>
              <th style="width:40px"></th>
            </tr>
          </thead>
          <tbody id="prows"></tbody>
          <tfoot>
            <tr class="sheet-total">
              <td colspan="2" style="padding:7px 8px">
                <button type="button" class="sm outline" id="pAdd">＋ ADD ROW</button>
              </td>
              <td></td>
              <td class="r" id="pTotQty">0</td>
              <td style="text-align:center">Gm</td>
              <td></td>
              <td></td>
              <td class="r" id="pTotGst">₹ 0.00</td>
              <td class="r" id="pTotAmt">₹ 0.00</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div class="sale-bottom">
        <div class="grid cols-2">
          <label>Payment Type
            <select name="mode">${['Cash', 'UPI', 'Bank transfer', 'Cheque', 'Credit'].map(x => `<option>${x}</option>`).join('')}</select>
          </label>
          ${field('paid', 'Amount Paid (blank = full)', '', 'type="number" min="0" step="0.01" placeholder="Auto"')}
        </div>
        <div><table class="totals" id="pTotals"></table></div>
      </div>

      <div class="sale-footer">
        <button type="submit">Save Purchase</button>
      </div>
    </form>

    <div class="card" style="margin-top:18px">
      <div class="card-head">
        <h3>Recent Purchases</h3>
        <span class="badge">${purchases.length} records</span>
      </div>
      ${purchases.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>Bill No</th><th>Party</th><th>Payment</th><th class="r">Total</th><th class="r">Paid</th><th class="r">Payable</th><th>Status</th><th class="r">Actions</th></tr></thead>
        <tbody>${purchases.map(p => `<tr class="${p.cancelled ? 'void' : ''}">
          <td>${fmtDate(p.date)}</td>
          <td>${esc(p.bill_no || '—')}</td>
          <td><b>${esc(p.party_name)}</b>${p.party_phone ? `<br><small style="color:#64748b">${esc(p.party_phone)}</small>` : ''}</td>
          <td>${esc(p.mode)}</td>
          <td class="r"><b>${m(p.total)}</b></td>
          <td class="r">${m(p.paid)}</td>
          <td class="r">${m(p.balance)}</td>
          <td>${p.cancelled ? '<span class="badge void">Cancelled</span>' : p.balance > 0 ? '<span class="badge warn">Payable</span>' : '<span class="badge ok">Paid</span>'}</td>
          <td class="r"><div class="row-actions">
            ${!p.cancelled && p.balance > 0 ? `<button type="button" class="sm" data-ppay="${p.id}" data-bal="${(p.balance / 100).toFixed(2)}">Pay</button>` : ''}
            ${!p.cancelled ? `<button type="button" class="sm outline" data-pcan="${p.id}">Cancel</button>` : ''}
          </div></td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<div class="empty">No purchases recorded yet.</div>'}
    </div>`;

    const pf = $('#pf'), prows = $('#prows');
    const rowHtml = (i = {}, idx = 0) => `<tr>
      <td class="r pad prow-num" style="color:#64748b">${idx + 1}</td>
      <td><input data-k="name" value="${esc(i.name)}" placeholder="e.g. Old Gold 22ct / Bullion"></td>
      <td class="pad" style="text-align:center;color:#475569;font-size:12px">${Calc.HSN}</td>
      <td><input data-k="qty" type="number" min="0" step="0.001" value="${esc(i.qty)}" placeholder="0.000"></td>
      <td class="pad" style="text-align:center;color:#475569;font-size:12px">Gm</td>
      <td><input data-k="price" type="number" min="0" step="0.01" value="${esc(i.price)}" placeholder="0.00"></td>
      <td><input data-k="making" type="number" min="0" step="0.01" value="${esc(i.making)}" placeholder="0.00"></td>
      <td class="r pad pgst">₹ 0.00</td>
      <td class="r pad pamt"><b>₹ 0.00</b></td>
      <td class="pad" style="text-align:center"><button type="button" class="del" title="Remove row">✕</button></td>
    </tr>`;
    prows.innerHTML = pDraft.items.map((it, idx) => rowHtml(it, idx)).join('');

    const calcP = () => {
      const taxType = pf.elements.taxType.value;
      pDraft.partyName = pf.elements.partyName.value;
      pDraft.partyPhone = pf.elements.partyPhone.value;
      pDraft.billNo = pf.elements.billNo.value;
      pDraft.date = pf.elements.date.value;
      pDraft.mode = pf.elements.mode.value;
      pDraft.paid = pf.elements.paid.value;
      pDraft.withGst = taxType !== 'none';
      pDraft.otherState = taxType === 'other';
      pDraft.items = $$('tr', prows).map(tr => Object.fromEntries($$('input', tr).map(i => [i.dataset.k, i.value])));

      let t;
      if (pDraft.withGst) {
        t = Calc.calculate({ ...pDraft, received: pDraft.paid }, false);
      } else {
        const items = pDraft.items.map(i => {
          const qty = Number(i.qty) || 0;
          const taxable = Math.round(Calc.paise(i.price) * qty + 1e-7) + Calc.paise(i.making);
          return { ...i, qty, gst: 0, amount: taxable };
        });
        const subTotal = items.reduce((a, i) => a + i.amount, 0);
        const received = pDraft.paid === '' ? subTotal : Calc.paise(pDraft.paid);
        const totalQty = Math.round(items.reduce((a, i) => a + i.qty, 0) * 1000) / 1000;
        t = { items, totalQty, subTotal, cgst: 0, sgst: 0, igst: 0, itemsGst: 0, itemsTotal: subTotal, total: subTotal, received, balance: subTotal - received };
      }

      $$('.pgst', prows).forEach((td, n) => td.textContent = m(t.items[n].gst));
      $$('.pamt', prows).forEach((td, n) => td.innerHTML = `<b>${m(t.items[n].amount)}</b>`);
      $('#pTotQty').textContent = t.totalQty;
      $('#pTotGst').textContent = m(t.itemsGst);
      $('#pTotAmt').textContent = m(t.itemsTotal);
      const line = (k, x, cls = '') => `<tr class="${cls}"><td>${k}</td><td>${m(x)}</td></tr>`;
      $('#pTotals').innerHTML =
        line('Sub Total', t.subTotal) +
        (pDraft.withGst ? (pDraft.otherState ? line('IGST @ 3.0%', t.igst) : line('CGST @ 1.5%', t.cgst) + line('SGST @ 1.5%', t.sgst)) : '') +
        line('Total', t.total, 'big') +
        line('Paid', t.received) +
        line('Balance Payable', t.balance);
    };

    pf.oninput = pf.onchange = calcP;
    prows.onclick = e => {
      if (e.target.classList.contains('del') && prows.rows.length > 1) {
        e.target.closest('tr').remove();
        $$('.prow-num', prows).forEach((td, i) => td.textContent = i + 1);
        calcP();
      }
    };
    $('#pAdd').onclick = () => { prows.insertAdjacentHTML('beforeend', rowHtml({}, prows.rows.length)); calcP(); };
    pf.onsubmit = async e => {
      e.preventDefault(); calcP();
      const btn = $('button[type="submit"]', pf); btn.disabled = true;
      try {
        await api('savePurchase', pDraft);
        toast('Purchase saved');
        await go('purchase');
      } finally { btn.disabled = false; }
    };
    $$('[data-ppay]', main).forEach(btn => btn.onclick = async () => {
      const amt = prompt('Enter amount paid:', btn.dataset.bal);
      if (amt == null || amt === '') return;
      await api('payPurchase', [Number(btn.dataset.ppay), amt]);
      toast('Payment recorded');
      go('purchase');
    });
    $$('[data-pcan]', main).forEach(btn => btn.onclick = async () => {
      if (!confirm('Cancel this purchase entry?')) return;
      await api('cancelPurchase', Number(btn.dataset.pcan));
      toast('Purchase cancelled');
      go('purchase');
    });
    calcP();
  },

  async new() {
    const [number, customers] = await Promise.all([api('nextNumber'), api('customers', '')]);
    draft ??= { customer: {}, items: [{ name: '', qty: '', price: '', making: '' }], huid: shop.defaultHuid, date: today(), mode: 'Cash', received: '', oldGold: '', oldGoldNote: '', otherState: false };
    const c = draft.customer;
    let isCredit = draft.mode === 'Credit';
    let printAfterSave = false;

    main.innerHTML = `<form id="f" class="sale-shell">
      <div class="sale-topbar">
        <div class="sale-title-group">
          <h2>Sale</h2>
          <div class="pay-toggle">
            <button type="button" id="togCredit" class="${isCredit ? 'active' : ''}">Credit</button>
            <button type="button" id="togCash" class="${!isCredit ? 'active' : ''}">Cash</button>
          </div>
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          <span class="badge">HSN/SAC ${Calc.HSN} • GST 3%</span>
          <span class="badge ok">Invoice ${esc(invLabel(number))}</span>
        </div>
      </div>

      <div class="sale-meta">
        <div class="sale-meta-left">
          <div class="grid cols-2">
            ${field('name', 'Customer *', c.name, 'list="known" autocomplete="off" placeholder="Enter customer name"')}
            ${field('phone', 'Phone No.', c.phone, 'maxlength="15" placeholder="10-digit mobile"')}
          </div>
          <div style="margin-top:10px">
            <button type="button" class="sm soft" id="toggleKyc">＋ Customer KYC (Address / PAN / Aadhaar / Bank)</button>
          </div>
          <div class="kyc-drawer" id="kycBox" style="display:none">
            <div class="grid cols-2">
              ${field('address', 'Address', c.address, 'placeholder="Village / City"', 'wide')}
              ${field('pan', 'PAN', c.pan, 'maxlength="10" placeholder="ABCDE1234F"')}
              ${field('aadhaar', 'Aadhaar (last 4 digits)', c.aadhaar, 'maxlength="14" placeholder="XXXX XXXX 1234"')}
              ${field('bank_name', 'Bank Name', c.bank_name, 'placeholder="Optional"')}
              ${field('bank_account', 'Bank A/c No.', c.bank_account, 'placeholder="Optional"')}
              ${field('ifsc', 'IFSC Code', c.ifsc, 'maxlength="11" placeholder="Optional"')}
            </div>
          </div>
        </div>

        <div class="sale-meta-right">
          <div class="meta-row-inline"><span>Invoice Number</span><input value="${esc(invLabel(number))}" disabled></div>
          <div class="meta-row-inline"><span>Invoice Date</span><input name="date" type="date" value="${esc(draft.date)}" required></div>
          <div class="meta-row-inline">
            <span>State of Supply</span>
            <select name="supplyState">
              <option value="same" ${!draft.otherState ? 'selected' : ''}>Same State (CGST+SGST)</option>
              <option value="other" ${draft.otherState ? 'selected' : ''}>Other State (IGST 3%)</option>
            </select>
          </div>
        </div>
      </div>

      <datalist id="known">${customers.map(x => `<option value="${esc(x.name)}">${esc(x.phone)}</option>`).join('')}</datalist>
      <datalist id="itemnames">
        <option value="916 22ct/Hallmark HUID Gold Ornaments">
        <option value="999 24ct Gold Coin / Bar">
        <option value="925 Sterling Silver Ornaments">
        <option value="Diamond Studded Gold Jewellery">
      </datalist>

      <div class="table-wrap">
        <table class="sheet">
          <thead>
            <tr>
              <th class="r" style="width:36px">#</th>
              <th style="min-width:240px">ITEM</th>
              <th style="width:68px;text-align:center">HSN</th>
              <th style="width:94px">QTY / WT</th>
              <th style="width:52px;text-align:center">UNIT</th>
              <th style="width:120px">PRICE / UNIT</th>
              <th style="width:104px">MAKING</th>
              <th class="r" style="width:110px">GST (3%)</th>
              <th class="r" style="width:120px">AMOUNT</th>
              <th style="width:40px"></th>
            </tr>
          </thead>
          <tbody id="rows"></tbody>
          <tfoot>
            <tr class="sheet-total">
              <td colspan="2" style="padding:7px 8px">
                <button type="button" class="sm outline" id="add">＋ ADD ROW</button>
                <button type="button" class="sm soft" id="presetGold" style="margin-left:6px">916 22ct Gold</button>
              </td>
              <td></td>
              <td class="r" id="totQty">0</td>
              <td style="text-align:center">Gm</td>
              <td></td>
              <td></td>
              <td class="r" id="totGst">₹ 0.00</td>
              <td class="r" id="totAmt">₹ 0.00</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div class="sale-bottom">
        <div class="grid cols-2">
          <label>Payment Type
            <select name="mode">${['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque', 'Credit'].map(x => `<option ${x === draft.mode ? 'selected' : ''}>${x}</option>`).join('')}</select>
          </label>
          ${field('received', 'Received (blank = full)', draft.received, 'type="number" min="0" step="0.01" placeholder="Full amount"')}
          ${field('huid', 'HUID / POLLA (₹)', draft.huid, 'type="number" min="0" step="0.01" placeholder="0.00"')}
          ${field('oldGold', 'Old Gold Exchange (₹)', draft.oldGold, 'type="number" min="0" step="0.01" placeholder="0.00"')}
          ${field('oldGoldNote', 'Old Gold Note', draft.oldGoldNote, 'placeholder="e.g. 2 gm 22ct"', 'wide')}
        </div>
        <div>
          <table class="totals" id="totals"></table>
          <div id="warn"></div>
        </div>
      </div>

      <div class="sale-footer">
        <button type="button" class="soft" id="clear">Clear</button>
        <button type="submit" class="outline" id="savePrintBtn">Save & Print</button>
        <button type="submit" id="saveBtn">Save Bill</button>
      </div>
    </form>`;

    const f = $('#f'), rows = $('#rows');
    const rowHtml = (i = {}, idx = 0) => `<tr>
      <td class="r pad row-num" style="color:#64748b">${idx + 1}</td>
      <td><input data-k="name" list="itemnames" value="${esc(i.name)}" placeholder="Item description"></td>
      <td class="pad" style="text-align:center;color:#475569;font-size:12px">${Calc.HSN}</td>
      <td><input data-k="qty" type="number" min="0" step="0.001" value="${esc(i.qty)}" placeholder="0.000"></td>
      <td class="pad" style="text-align:center;color:#475569;font-size:12px">Gm</td>
      <td><input data-k="price" type="number" min="0" step="0.01" value="${esc(i.price)}" placeholder="0.00"></td>
      <td><input data-k="making" type="number" min="0" step="0.01" value="${esc(i.making)}" placeholder="0.00"></td>
      <td class="r pad gst-cell">₹ 0.00</td>
      <td class="r pad amt"><b>₹ 0.00</b></td>
      <td class="pad" style="text-align:center"><button type="button" class="del" title="Remove row">✕</button></td>
    </tr>`;
    rows.innerHTML = draft.items.map((it, idx) => rowHtml(it, idx)).join('');

    const read = () => {
      const v = n => f.elements[n].value;
      for (const k of ['name', 'phone', 'address', 'pan', 'aadhaar', 'bank_name', 'bank_account', 'ifsc']) c[k] = v(k);
      for (const k of ['date', 'mode', 'huid', 'received', 'oldGold', 'oldGoldNote']) draft[k] = v(k);
      draft.otherState = f.elements.supplyState.value === 'other';
      draft.items = $$('tr', rows).map(tr => Object.fromEntries($$('input', tr).map(i => [i.dataset.k, i.value])));
    };

    const update = () => {
      read();
      const t = Calc.calculate(draft, shop.gstOnHuid === '1');
      $$('.gst-cell', rows).forEach((td, n) => td.textContent = m(t.items[n].gst));
      $$('.amt', rows).forEach((td, n) => td.innerHTML = `<b>${m(t.items[n].amount)}</b>`);
      $('#totQty').textContent = t.totalQty;
      $('#totGst').textContent = m(t.itemsGst);
      $('#totAmt').textContent = m(t.itemsTotal);
      const line = (k, x, cls = '') => `<tr class="${cls}"><td>${k}</td><td>${m(x)}</td></tr>`;
      $('#totals').innerHTML =
        line('Sub Total', t.subTotal) +
        (draft.otherState ? line('IGST @ 3.0%', t.igst) : line('CGST @ 1.5%', t.cgst) + line('SGST @ 1.5%', t.sgst)) +
        line('HUID / POLLA', t.huid) +
        line('Grand Total', t.total, 'big') +
        (t.oldGold ? line('Less: Old Gold', t.oldGold) + line('Amount to Pay', t.payable) : '') +
        line('Received', t.received) +
        line('Balance Due', t.balance);

      const warns = [];
      if (t.total >= 20000000 && !c.pan) warns.push('Bill is ₹2 lakh or more: customer PAN is required.');
      if (draft.mode === 'Cash' && t.received >= 20000000) warns.push('Cash receipt of ₹2 lakh or more is restricted under Income Tax law. Prefer Bank/UPI.');
      $('#warn').innerHTML = warns.map(w => `<div class="warn-box">${w}</div>`).join('');
    };

    $('#togCredit').onclick = () => {
      isCredit = true;
      $('#togCredit').classList.add('active'); $('#togCash').classList.remove('active');
      f.elements.mode.value = 'Credit'; f.elements.received.value = '0'; update();
    };
    $('#togCash').onclick = () => {
      isCredit = false;
      $('#togCash').classList.add('active'); $('#togCredit').classList.remove('active');
      if (f.elements.mode.value === 'Credit') f.elements.mode.value = 'Cash';
      if (f.elements.received.value === '0') f.elements.received.value = '';
      update();
    };
    $('#toggleKyc').onclick = () => {
      const box = $('#kycBox');
      const open = box.style.display === 'none';
      box.style.display = open ? 'block' : 'none';
      $('#toggleKyc').textContent = (open ? '− ' : '＋ ') + 'Customer KYC (Address / PAN / Aadhaar / Bank)';
    };
    f.oninput = f.onchange = e => {
      if (e.target.name === 'name') {
        const known = customers.filter(x => x.name === e.target.value);
        delete c.id;
        if (known.length === 1) {
          c.id = known[0].id;
          for (const k of ['phone', 'address', 'pan', 'aadhaar', 'bank_name', 'bank_account', 'ifsc']) f.elements[k].value = known[0][k] || '';
        }
      }
      update();
    };
    rows.onclick = e => {
      if (e.target.classList.contains('del') && rows.rows.length > 1) {
        e.target.closest('tr').remove();
        $$('.row-num', rows).forEach((td, i) => td.textContent = i + 1);
        update();
      }
    };
    $('#add').onclick = () => { rows.insertAdjacentHTML('beforeend', rowHtml({}, rows.rows.length)); update(); };
    $('#presetGold').onclick = () => {
      const trs = $$('tr', rows);
      const targetTr = trs.find(tr => !$('[data-k="name"]', tr).value.trim()) || trs[trs.length - 1];
      if (!targetTr) return;
      $('[data-k="name"]', targetTr).value = '916 22ct/Hallmark HUID Gold Ornaments';
      const rates = getRates();
      const priceInput = $('[data-k="price"]', targetTr);
      if (!priceInput.value && rates.g22 > 0) priceInput.value = rates.g22;
      update();
    };
    $('#clear').onclick = () => { draft = null; go('new'); };
    $('#savePrintBtn').onclick = () => { printAfterSave = true; };
    $('#saveBtn').onclick = () => { printAfterSave = false; };
    f.onsubmit = async e => {
      e.preventDefault(); update();
      $('#saveBtn').disabled = $('#savePrintBtn').disabled = true;
      try {
        const saved = await api('saveBill', draft);
        draft = null;
        toast(`Invoice ${invLabel(saved.number)} saved`);
        await go('new');
        if (printAfterSave) await api('print', saved.id);
        else showBill(saved.id);
      } finally {
        if ($('#saveBtn')) $('#saveBtn').disabled = false;
        if ($('#savePrintBtn')) $('#savePrintBtn').disabled = false;
      }
    };
    update();
  },

  async bills() {
    main.innerHTML = `
      <div class="card">
        <div class="grid">
          <label>Filter Period
            <select name="period">
              <option value="month">This Month</option>
              <option value="today">Today</option>
              <option value="last">Last Month</option>
              <option value="year">This Year</option>
              <option value="all">All Time</option>
              <option value="custom">Custom Dates</option>
            </select>
          </label>
          ${field('from', 'From Date', '', 'type="date"')}
          ${field('to', 'To Date', '', 'type="date"')}
          ${field('search', 'Search', '', 'placeholder="Name, phone or invoice no."')}
        </div>
      </div>
      <div class="stats" id="sum"></div>
      <div class="card">
        <div class="card-head">
          <h3>Transactions</h3>
          <div class="tool-icons">
            <button type="button" class="icon-btn" id="printList">🖨 Print</button>
            <button type="button" class="icon-btn" id="exportCsv">⬇ Excel / CSV</button>
          </div>
        </div>
        <div id="list"></div>
      </div>`;

    const q = n => $(`[name=${n}]`, main);
    let lastBills = [];
    const load = async () => {
      const bills = await api('bills', { search: q('search').value, from: q('from').value, to: q('to').value });
      lastBills = bills;
      const live = bills.filter(b => !b.cancelled);
      const sum = k => live.reduce((a, b) => a + b[k], 0);
      $('#sum').innerHTML =
        kpi('Total Sales Amount', m(sum('total')), `${live.length} active bills`, '') +
        kpi('Received', m(sum('received')), 'Collected', 'green') +
        kpi('Balance Due', m(sum('balance')), 'Pending', sum('balance') > 0 ? 'red' : 'blue') +
        kpi('Invoices', bills.length, `${bills.length - live.length} cancelled`, 'blue');
      $('#list').innerHTML = billTable(bills);
      bindBills($('#list'), load);
    };
    const period = () => {
      const custom = q('period').value === 'custom';
      if (!custom) [q('from').value, q('to').value] = rangeFor(q('period').value);
      q('from').disabled = q('to').disabled = !custom;
      load();
    };
    $('#printList').onclick = () => window.print();
    $('#exportCsv').onclick = () => exportCsv(
      `invoices-${today()}.csv`,
      ['Date', 'Invoice No', 'Customer', 'Phone', 'Payment Mode', 'Total', 'Received', 'Balance', 'Status'],
      lastBills.map(b => [fmtDate(b.date), invLabel(b.number), b.name, b.phone, b.mode, (b.total / 100).toFixed(2), (b.received / 100).toFixed(2), (b.balance / 100).toFixed(2), b.cancelled ? 'Cancelled' : 'Active'])
    );
    q('period').onchange = period;
    q('from').oninput = q('to').oninput = q('search').oninput = load;
    period();
  },

  async customers() {
    main.innerHTML = `
      <div class="card">${field('q', 'Search Parties', '', 'placeholder="Enter customer name or phone number"')}</div>
      <div class="card">
        <div class="card-head"><h3>Party / Customer Directory</h3></div>
        <div id="list"></div>
      </div>`;
    const load = async () => {
      const list = await api('customers', $('[name=q]').value);
      $('#list').innerHTML = list.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Name</th><th>Phone</th><th>Address</th><th class="r">Bills</th><th class="r">Total Purchase</th><th class="r">Balance</th></tr></thead>
        <tbody>${list.map((c, n) => `<tr class="click" data-n="${n}">
          <td><b>${esc(c.name)}</b></td><td>${esc(c.phone || '—')}</td><td>${esc(c.address || '—')}</td>
          <td class="r">${c.bills}</td><td class="r"><b>${m(c.total)}</b></td><td class="r">${m(c.balance)}</td>
        </tr>`).join('')}</tbody></table></div>` : '<div class="empty">No customers yet.</div>';
      $$('[data-n]', main).forEach(tr => tr.onclick = () => customer(list[tr.dataset.n]));
    };
    $('[name=q]').oninput = load;
    await load();
  },

  async reports() {
    main.innerHTML = `
      <div class="card">
        <div class="grid cols-3">
          <label>Report Period
            <select name="period">
              <option value="month">This Month</option>
              <option value="last">Last Month</option>
              <option value="year">This Year</option>
              <option value="all">All Time</option>
              <option value="custom">Custom Dates</option>
            </select>
          </label>
          ${field('from', 'From Date', '', 'type="date"')}
          ${field('to', 'To Date', '', 'type="date"')}
        </div>
      </div>
      <div class="stats" id="repSum"></div>
      <div class="split-even">
        <div class="card">
          <div class="card-head">
            <h3>GST Tax Summary (HSN 7113)</h3>
            <button type="button" class="sm" id="expGst">⬇ Export GST CSV</button>
          </div>
          <div id="gstTable"></div>
        </div>
        <div class="card">
          <div class="card-head"><h3>Payment Mode Breakdown</h3></div>
          <div id="modeTable"></div>
        </div>
      </div>`;

    const q = n => $(`[name=${n}]`, main);
    let lastReport = null;
    const load = async () => {
      const r = await api('reports', { from: q('from').value, to: q('to').value });
      lastReport = r;
      $('#repSum').innerHTML =
        kpi('Taxable Value', m(r.subTotal), `${r.bills} active bills`, '') +
        kpi('Total GST Collected', m(r.cgst + r.sgst + r.igst), 'CGST + SGST + IGST', 'green') +
        kpi('HUID / POLLA', m(r.huid), 'Hallmarking charges', 'blue') +
        kpi('Gross Revenue', m(r.total), 'Incl. GST & HUID', '');

      $('#gstTable').innerHTML = `<table class="totals">
        <tr><td>Taxable Value (Sub Total)</td><td>${m(r.subTotal)}</td></tr>
        <tr><td>CGST @ 1.5%</td><td>${m(r.cgst)}</td></tr>
        <tr><td>SGST @ 1.5%</td><td>${m(r.sgst)}</td></tr>
        <tr><td>IGST @ 3.0%</td><td>${m(r.igst)}</td></tr>
        <tr><td>Total GST</td><td><b>${m(r.cgst + r.sgst + r.igst)}</b></td></tr>
        <tr><td>HUID / POLLA Charges</td><td>${m(r.huid)}</td></tr>
        <tr class="big"><td>Total Sales</td><td>${m(r.total)}</td></tr>
      </table>`;

      const modes = Object.entries(r.byMode || {});
      $('#modeTable').innerHTML = modes.length ? `<table>
        <thead><tr><th>Mode</th><th class="r">Bills</th><th class="r">Amount</th></tr></thead>
        <tbody>${modes.map(([mode, info]) => `<tr><td>${esc(mode)}</td><td class="r">${info.count}</td><td class="r"><b>${m(info.total)}</b></td></tr>`).join('')}</tbody>
      </table>` : '<div class="empty">No sales in this period.</div>';
    };
    const period = () => {
      const custom = q('period').value === 'custom';
      if (!custom) [q('from').value, q('to').value] = rangeFor(q('period').value);
      q('from').disabled = q('to').disabled = !custom;
      load();
    };
    $('#expGst').onclick = () => {
      if (!lastReport) return;
      const r = lastReport;
      exportCsv(
        `gst-report-${today()}.csv`,
        ['Metric', 'Amount (INR)'],
        [
          ['Active Bills', r.bills],
          ['Taxable Value', (r.subTotal / 100).toFixed(2)],
          ['CGST 1.5%', (r.cgst / 100).toFixed(2)],
          ['SGST 1.5%', (r.sgst / 100).toFixed(2)],
          ['IGST 3.0%', (r.igst / 100).toFixed(2)],
          ['Total GST', ((r.cgst + r.sgst + r.igst) / 100).toFixed(2)],
          ['HUID / POLLA', (r.huid / 100).toFixed(2)],
          ['Total Sales', (r.total / 100).toFixed(2)]
        ]
      );
    };
    q('period').onchange = period;
    q('from').oninput = q('to').oninput = load;
    period();
  },

  async settings() {
    const net = await api('network');
    main.innerHTML = `<form id="s" class="card">
      <div class="card-head">
        <h3>Business Profile & Invoice Settings</h3>
        <span class="badge ok">Multi-Shop Ready</span>
      </div>
      <div class="grid">
        ${field('shopName', 'Shop / Business Name', shop.shopName, '', 'wide')}
        ${field('gstin', 'GSTIN', shop.gstin)}
        ${field('state', 'State (Code-Name)', shop.state)}
        ${field('phone', 'Phone', shop.phone)}
        ${field('email', 'Email', shop.email)}
        ${field('address', 'Shop Address', shop.address, '', 'wide')}
        ${field('invoicePrefix', 'Invoice Prefix (optional)', shop.invoicePrefix || '', 'placeholder="e.g. RJ/"')}
        ${field('nextInvoice', 'Next Invoice Number From', shop.nextInvoice)}
        ${field('defaultHuid', 'Default HUID / POLLA (₹)', shop.defaultHuid)}
        <label>Charge 3% GST on HUID / POLLA
          <select name="gstOnHuid">
            <option value="0" ${shop.gstOnHuid !== '1' ? 'selected' : ''}>No (Match Invoice #65)</option>
            <option value="1" ${shop.gstOnHuid === '1' ? 'selected' : ''}>Yes</option>
          </select>
        </label>
        <label class="full">Terms and Conditions<textarea name="terms">${esc(shop.terms)}</textarea></label>
        <label>Shop Logo (PNG/JPG, max 500 KB)<input type="file" accept="image/png,image/jpeg" data-img="logo"></label>
        <label>Signature / Stamp Image (PNG/JPG)<input type="file" accept="image/png,image/jpeg" data-img="signature"></label>
        <label>Phone / Laptop Wi-Fi Access
          <select name="phoneAccess">
            <option value="0" ${shop.phoneAccess !== '1' ? 'selected' : ''}>Off</option>
            <option value="1" ${shop.phoneAccess === '1' ? 'selected' : ''}>On</option>
          </select>
        </label>
        <label>Access PIN (4 to 8 digits)<input name="phonePin" value="${esc(shop.phonePin)}" maxlength="8" inputmode="numeric" pattern="\\d{4,8}"></label>
        <div class="full info-strip">
          ${shop.phoneAccess === '1' && net.addresses.length
            ? '📱 On your mobile (same Wi-Fi, works without internet), open: ' + net.addresses.map(a => `<b>http://${a}:${net.port}</b>`).join(' or ')
            : 'Turn Wi-Fi Access <b>On</b> and save to get the mobile URL for your shop.'}
        </div>
      </div>
      <div class="actions">
        <button type="submit">Save Settings</button>
        <button type="button" class="gold" id="openAdv">⚙ Open Advanced Controls</button>
      </div>
    </form>`;

    const images = {};
    $$('[data-img]').forEach(i => i.onchange = () => {
      const file = i.files[0];
      if (!file || file.size > 500000) { i.value = ''; return toast('Choose an image under 500 KB'); }
      const r = new FileReader();
      r.onload = () => images[i.dataset.img] = r.result;
      r.readAsDataURL(file);
    });
    $('#s').onsubmit = async e => {
      e.preventDefault();
      shop = await api('saveSettings', { ...Object.fromEntries(new FormData(e.target)), ...images });
      applyBrand();
      await go('settings');
      toast('Settings saved');
    };
    $('#openAdv').onclick = () => go('advanced');
  },

   async advanced() {
    const rates = getRates();
    const curTheme = document.body.dataset.theme || 'royal-gold';
    const isDesktop = !!window.desktop;
    const isAdmin = currentUser?.role === 'admin';

    let info = null, net = null;
    let cloudConnected = false;

    try { net = await api('network'); } catch {}
    if (isDesktop) {
      try { info = await api('dataInfo'); } catch {}
    }

    main.innerHTML = `<div class="adv-grid">

      <div class="adv-card full">
        <div class="adv-card-head">
          <div class="adv-ico">🎨</div>
          <div>
            <h3>App Theme & Look</h3>
            <p>Instant luxury theme switcher for your showroom laptop & mobile.</p>
          </div>
        </div>
        <div class="theme-grid">
          <button type="button" class="theme-swatch ${curTheme === 'royal-gold' ? 'active' : ''}" data-pick-theme="royal-gold">
            <div class="swatch-bar royal"></div>
            <b>Royal Obsidian & Gold</b>
            <small>Best for black & gold logos</small>
          </button>
          <button type="button" class="theme-swatch ${curTheme === 'emerald-velvet' ? 'active' : ''}" data-pick-theme="emerald-velvet">
            <div class="swatch-bar emerald"></div>
            <b>Emerald Velvet & Gold</b>
            <small>Classic heritage jewellery look</small>
          </button>
          <button type="button" class="theme-swatch ${curTheme === 'ruby-noir' ? 'active' : ''}" data-pick-theme="ruby-noir">
            <div class="swatch-bar ruby"></div>
            <b>Ruby Noir & Gold</b>
            <small>Matches the red Tax Invoice PDF</small>
          </button>
        </div>
      </div>

      <div class="adv-card">
        <div class="adv-card-head">
          <div class="adv-ico">₹</div>
          <div>
            <h3>Today's Gold & Silver Rates</h3>
            <p>Shows on top bar and auto-fills <b>916 22ct Gold</b> in Add Sale.</p>
          </div>
        </div>
        <form id="rateForm" class="grid cols-3">
          ${field('g22', '22K Gold (₹/g)', rates.g22 || '', 'type="number" min="0" step="0.01" placeholder="e.g. 12580"')}
          ${field('g24', '24K Gold (₹/g)', rates.g24 || '', 'type="number" min="0" step="0.01" placeholder="e.g. 13720"')}
          ${field('silver', 'Silver (₹/g)', rates.silver || '', 'type="number" min="0" step="0.01" placeholder="e.g. 105"')}
          <div class="full actions" style="margin-top:4px">
            <button type="submit" class="gold">Save Today's Rates</button>
            ${rates.updated ? `<span class="badge ok">Updated ${fmtDate(rates.updated)}</span>` : ''}
          </div>
        </form>
      </div>

      <div class="adv-card">
        <div class="adv-card-head">
          <div class="adv-ico">🔐</div>
          <div>
            <h3>Owner Security PIN</h3>
            <p>Optional 4 to 8 digit PIN to protect sensitive owner actions.</p>
          </div>
        </div>
        <form id="pinForm" class="grid cols-2">
          ${field('ownerPin', 'Owner PIN (blank to remove)', shop.ownerPin || '', 'maxlength="8" inputmode="numeric" placeholder="4–8 digits"')}
          <div style="display:flex;align-items:flex-end">
            <button type="submit">Save PIN</button>
          </div>
        </form>
        <div class="info-strip">${shop.ownerPin ? 'Status: <b>Protected</b> (PIN active)' : 'Status: <b>Not set</b> (anyone using the laptop can edit settings)'}</div>
      </div>

      ${isAdmin ? `
      <div class="adv-card full">
        <div class="adv-card-head">
          <div class="adv-ico">☁️</div>
          <div>
            <h3>Cloud Sync Center</h3>
            <p>Connect this desktop to your secure cloud account and synchronize billing records.</p>
          </div>
        </div>

        <div class="info-strip" id="cloudSyncStatus">
          Checking cloud connection...
        </div>

        <form id="cloudConnectForm" class="grid cols-2">
          ${field('baseUrl', 'Cloud Server URL', 'http://localhost:5000', 'type="url" required placeholder="https://your-server.onrender.com"')}
          ${field('email', 'Cloud Account Email', '', 'type="email" required placeholder="Registered cloud email"')}
          <label>Password
            <input name="password" type="password" required autocomplete="new-password" placeholder="Cloud account password">
          </label>
          <div style="display:flex;align-items:flex-end">
            <button type="submit" id="cloudConnectBtn">🔗 Connect Cloud Account</button>
          </div>
        </form>

        <div class="actions" style="margin-top:12px">
          <button type="button" id="cloudSyncBtn" class="gold" disabled>🔄 Sync Now</button>
          <button type="button" id="cloudDisconnectBtn" class="outline" disabled>Disconnect Cloud</button>
        </div>

        <div class="info-strip">
          <b>Offline-first:</b> Your local billing database remains available offline.
          Cloud synchronization runs separately when the server is reachable.
        </div>
      </div>
      ` : ''}

      <div class="adv-card">
        <div class="adv-card-head">
          <div class="adv-ico">💾</div>
          <div>
            <h3>Backup & Recovery Center</h3>
            <p>Automatic daily backup runs every time the app starts.</p>
          </div>
        </div>
        ${info ? `<div class="info-strip"><b>${info.backupCount}</b> saved backups found.<br>Database: ${esc(info.dbFile)}</div>` : '<div class="info-strip">Backup & Restore is available on the main shop laptop.</div>'}
        <div class="actions" style="margin-top:2px">
          ${isDesktop ? `
            <button type="button" id="advBackup">💾 Backup Now</button>
            <button type="button" class="outline" id="advRestore">↩ Restore Backup</button>
            <button type="button" class="soft" id="advFolder">📂 Open Backups Folder</button>
          ` : '<span class="badge">Desktop Only</span>'}
        </div>
      </div>

      <div class="adv-card">
        <div class="adv-card-head">
          <div class="adv-ico">📊</div>
          <div>
            <h3>1-Click Excel / CSV Exports</h3>
            <p>Download clean spreadsheets for your CA or personal records.</p>
          </div>
        </div>
        <div class="actions" style="margin-top:2px">
          <button type="button" class="soft" id="expAllSales">⬇ All Sales CSV</button>
          <button type="button" class="soft" id="expAllCust">⬇ All Customers CSV</button>
          <button type="button" class="soft" id="expAllPur">⬇ All Purchases CSV</button>
        </div>
        ${net && shop.phoneAccess === '1' && net.addresses.length
          ? `<div class="info-strip">📱 Mobile Wi-Fi Link: <b>http://${net.addresses[0]}:${net.port}</b> · PIN: <b>${esc(shop.phonePin || '—')}</b></div>`
          : '<div class="info-strip">Mobile Wi-Fi Access is currently <b>Off</b>. Turn it on in <b>Shop Settings</b>.</div>'}
      </div>

    </div>`;

    // Theme switcher
    $$('[data-pick-theme]', main).forEach(btn => btn.onclick = () => {
      applyTheme(btn.dataset.pickTheme);
      $$('[data-pick-theme]', main).forEach(x => x.classList.toggle('active', x === btn));
      toast('Theme updated');
    });

    // Cloud Sync
    if (isAdmin) {
      const statusEl = $('#cloudSyncStatus');
      const connectBtn = $('#cloudConnectBtn');
      const syncBtn = $('#cloudSyncBtn');
      const disconnectBtn = $('#cloudDisconnectBtn');
      const connectForm = $('#cloudConnectForm');

      const refreshCloudStatus = async () => {
        try {
          const status = await api('cloudStatus');
          cloudConnected = !!status.connected;

          statusEl.innerHTML = cloudConnected
            ? `<b>🟢 Connected</b><br>Server: ${esc(status.baseUrl || '')}<br>Cloud account: ${esc(status.email || '')}`
            : '<b>⚪ Not connected</b><br>Connect your registered cloud account to continue.';

          syncBtn.disabled = !cloudConnected;
          disconnectBtn.disabled = !cloudConnected;

          if (cloudConnected && status.baseUrl) {
            connectForm.elements.baseUrl.value = status.baseUrl;
          }
        } catch (err) {
          cloudConnected = false;
          statusEl.textContent = 'Cloud status unavailable: ' + (err.message || 'Unknown error');
          syncBtn.disabled = true;
          disconnectBtn.disabled = true;
        }
      };

      connectForm.onsubmit = async e => {
        e.preventDefault();

        const fd = Object.fromEntries(new FormData(connectForm));
        connectBtn.disabled = true;
        connectBtn.textContent = 'Connecting...';

        try {
          await api('cloudConnect', {
            baseUrl: fd.baseUrl,
            email: fd.email,
            password: fd.password
          });

          connectForm.elements.password.value = '';
          toast('Cloud account connected');
          await refreshCloudStatus();
        } catch (err) {
          toast(err.message || 'Cloud connection failed');
        } finally {
          connectBtn.disabled = false;
          connectBtn.textContent = '🔗 Connect Cloud Account';
        }
      };

      syncBtn.onclick = async () => {
        if (!cloudConnected) return toast('Connect your cloud account first');

        if (!confirm('Start cloud synchronization?')) return;

        syncBtn.disabled = true;
        syncBtn.textContent = 'Synchronizing...';

        try {
          const result = await api('cloudSyncNow');

          statusEl.innerHTML = `
            <b>Synchronization completed</b><br>
            Uploaded: ${Number(result.uploaded || 0)}<br>
            Downloaded: ${Number(result.downloaded || 0)}<br>
            Conflicts: ${Number(result.conflicts || 0)}<br>
            Pending: ${Number(result.pending || 0)}<br>
            ${esc(result.message || '')}
          `;

          toast('Cloud synchronization completed');
        } catch (err) {
          toast(err.message || 'Cloud synchronization failed');
          await refreshCloudStatus();
        } finally {
          syncBtn.disabled = !cloudConnected;
          syncBtn.textContent = '🔄 Sync Now';
        }
      };

      disconnectBtn.onclick = async () => {
        if (!confirm('Disconnect this desktop from the cloud account?')) return;

        disconnectBtn.disabled = true;

        try {
          await api('cloudDisconnect');
          toast('Cloud account disconnected');
          await refreshCloudStatus();
        } catch (err) {
          toast(err.message || 'Cloud disconnect failed');
          disconnectBtn.disabled = false;
        }
      };

      refreshCloudStatus();
    }

    // Daily rates
    $('#rateForm').onsubmit = e => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target));
      saveRates({
        g22: Number(fd.g22) || 0,
        g24: Number(fd.g24) || 0,
        silver: Number(fd.silver) || 0
      });
      toast("Today's rates saved");
      go('advanced');
    };

    // Owner PIN
    $('#pinForm').onsubmit = async e => {
      e.preventDefault();
      const pin = new FormData(e.target).get('ownerPin').trim();

      if (pin && !/^\d{4,8}$/.test(pin)) {
        return toast('PIN must be 4 to 8 digits');
      }

      shop = await api('saveSettings', { ownerPin: pin });
      toast(pin ? 'Owner PIN saved' : 'Owner PIN removed');
      go('advanced');
    };

    // Backup and restore
    if (isDesktop) {
      $('#advBackup').onclick = async () => {
        if (await api('backup')) {
          toast('Backup saved');
          go('advanced');
        }
      };

      $('#advRestore').onclick = async () => {
        if (!confirm('Restore a backup database? A safety copy of your current data will be saved first.')) return;

        const res = await api('restoreBackup');
        if (res) {
          shop = await api('settings');
          applyBrand();
          toast('Backup restored successfully');
          go('advanced');
        }
      };

      $('#advFolder').onclick = () => api('openBackups');
    }

    // CSV exports
    $('#expAllSales').onclick = async () => {
      const list = await api('bills', {});
      exportCsv(
        `all-sales-${today()}.csv`,
        ['Date', 'Invoice', 'Customer', 'Phone', 'Mode', 'Total', 'Received', 'Balance', 'Status'],
        list.map(b => [
          fmtDate(b.date), invLabel(b.number), b.name, b.phone, b.mode,
          (b.total / 100).toFixed(2), (b.received / 100).toFixed(2),
          (b.balance / 100).toFixed(2), b.cancelled ? 'Cancelled' : 'Active'
        ])
      );
    };

    $('#expAllCust').onclick = async () => {
      const list = await api('customers', '');
      exportCsv(
        `all-customers-${today()}.csv`,
        ['Name', 'Phone', 'Address', 'PAN', 'Aadhaar (Last 4)', 'Bills', 'Total Purchase', 'Balance Due'],
        list.map(c => [
          c.name, c.phone, c.address, c.pan,
          c.aadhaar ? 'XXXX-' + c.aadhaar : '',
          c.bills, (c.total / 100).toFixed(2), (c.balance / 100).toFixed(2)
        ])
      );
    };

    $('#expAllPur').onclick = async () => {
      const list = await api('purchases', {});
      exportCsv(
        `all-purchases-${today()}.csv`,
        ['Date', 'Bill No', 'Party', 'Phone', 'Mode', 'Total', 'Paid', 'Payable', 'Status'],
        list.map(p => [
          fmtDate(p.date), p.bill_no, p.party_name, p.party_phone, p.mode,
          (p.total / 100).toFixed(2), (p.paid / 100).toFixed(2),
          (p.balance / 100).toFixed(2), p.cancelled ? 'Cancelled' : 'Active'
        ])
      );
    };
  },

  async admin() {
    if (!currentUser || currentUser.role !== 'admin') {
      main.innerHTML = '<div class="card"><div class="empty">Admin access only.</div></div>';
      return;
    }
    const users = await api('adminUsers');
    main.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h3>Create New User / Shop Account</h3>
          <span class="badge ok">Separate Database Per User</span>
        </div>
        <form id="admAddForm" class="grid">
          ${field('fullName', 'Full Name *', '', 'required placeholder="e.g. Amit Soni"')}
          ${field('shopName', 'Shop Name *', '', 'required placeholder="e.g. Soni Jewellers"')}
          ${field('username', 'Username *', '', 'required placeholder="e.g. amit"')}
          ${field('password', 'Password *', '', 'type="password" required minlength="4" placeholder="Min 4 chars"')}
          <label>Role
            <select name="role">
              <option value="user">User (Own Data Only)</option>
              <option value="admin">Admin (Manage Users)</option>
            </select>
          </label>
          <div style="display:flex;align-items:flex-end">
            <button type="submit">＋ Add Account</button>
          </div>
        </form>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>All Registered Accounts</h3>
          <span class="badge">${users.length} ${users.length === 1 ? 'account' : 'accounts'}</span>
        </div>
        <div class="table-wrap"><table>
          <thead><tr><th>ID</th><th>Name</th><th>Shop Name</th><th>Username</th><th>Role</th><th>Database File</th><th>Status</th><th class="r">Actions</th></tr></thead>
          <tbody>
            ${users.map(u => `<tr>
              <td>#${u.id}</td>
              <td><b>${esc(u.fullName)}</b></td>
              <td>${esc(u.shopName)}</td>
              <td>${esc(u.username)}</td>
              <td><span class="badge ${u.role === 'admin' ? 'ok' : ''}">${esc(u.role.toUpperCase())}</span></td>
              <td><small style="color:#64748b">${esc(u.dbFile)}</small></td>
              <td>${u.active ? '<span class="badge ok">Active</span>' : '<span class="badge void">Disabled</span>'}</td>
              <td class="r"><div class="row-actions">
                <button type="button" class="sm soft" data-pw="${u.id}">Reset PW</button>
                <button type="button" class="sm ${u.active ? 'outline' : ''}" data-tog="${u.id}" data-active="${u.active ? '0' : '1'}">${u.active ? 'Disable' : 'Enable'}</button>
              </div></td>
            </tr>`).join('')}
          </tbody>
        </table></div>
      </div>`;

    $('#admAddForm').onsubmit = async e => {
      e.preventDefault();
      await api('adminCreateUser', Object.fromEntries(new FormData(e.target)));
      toast('New account created');
      go('admin');
    };
    $$('[data-tog]', main).forEach(btn => btn.onclick = async () => {
      await api('adminSetActive', [Number(btn.dataset.tog), btn.dataset.active === '1']);
      toast('Account status updated');
      go('admin');
    });
    $$('[data-pw]', main).forEach(btn => btn.onclick = async () => {
      const pw = prompt('Enter new password (min 4 characters):');
      if (!pw) return;
      await api('adminResetPassword', [Number(btn.dataset.pw), pw]);
      toast('Password reset successfully');
    });
  }
};

async function customer(c) {
  const bills = await api('bills', { customerId: c.id });
  const info = [
    ['Phone', c.phone], ['Address', c.address], ['PAN', c.pan],
    ['Aadhaar', c.aadhaar ? 'XXXX XXXX ' + c.aadhaar : ''],
    ['Bank', c.bank_name], ['A/c No.', c.bank_account], ['IFSC', c.ifsc]
  ];
  main.innerHTML = `
    <div style="margin-bottom:12px"><button type="button" class="sm soft" id="back">← Back to Parties</button></div>
    <div class="stats cols-3">
      ${kpi('Total Bills', c.bills, '', 'blue')}
      ${kpi('Total Purchase', m(c.total), '', 'green')}
      ${kpi('Balance Due', m(c.balance), '', c.balance > 0 ? 'red' : '')}
    </div>
    <div class="card">
      <div class="card-head"><h3>${esc(c.name)}</h3></div>
      <table><tbody>${info.map(([k, v]) => `<tr><td style="width:160px;color:#64748b">${k}</td><td><b>${esc(v || '—')}</b></td></tr>`).join('')}</tbody></table>
    </div>
    <div class="card">
      <div class="card-head"><h3>Invoice History</h3></div>
      ${billTable(bills)}
    </div>`;
  $('#back').onclick = () => go('customers');
  bindBills(main, () => customer(c));
}

function applyBrand() {
  const name = shop.shopName || 'Jewellery Billing';
  document.title = name;
  $('#brand').textContent = name;
  $('#brandSub').textContent = shop.gstin ? `GSTIN: ${shop.gstin}` : 'GST • HSN 7113';
  const mark = $('#brandMark');
  if (/^data:image\//.test(shop.logo || '')) {
    mark.classList.add('has-logo');
    mark.innerHTML = `<img src="${esc(shop.logo)}" alt="${esc(name)}">`;
  } else {
    mark.classList.remove('has-logo');
    const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'JB';
    mark.textContent = initials;
  }
}

async function go(page) {
  currentPage = page;
  $('#pageTitle').textContent = TITLES[page] || 'Dashboard';
  $$('[data-page]').forEach(b => b.classList.toggle('on', b.dataset.page === page));
  await pages[page]();
  window.scrollTo({ top: 0 });
}

$$('[data-page]').forEach(b => b.onclick = () => go(b.dataset.page));
if ($('#topAddSale')) $('#topAddSale').onclick = () => go('new');
if ($('#topAddPurchase')) $('#topAddPurchase').onclick = () => go('purchase');
if ($('#ratePill')) $('#ratePill').onclick = () => go('advanced');

async function enterApp(user) {
  currentUser = user;
  $('#authScreen').style.display = 'none';
  $('#appShell').style.display = 'flex';
  if ($('#bottomNav')) $('#bottomNav').style.display = '';
  if ($('#userChipName')) $('#userChipName').textContent = `${user.fullName}${user.role === 'admin' ? ' (Admin)' : ''}`;
  if ($('#topUserBadge')) {
    $('#topUserBadge').textContent = `${user.fullName} • ${user.role.toUpperCase()}`;
    $('#topUserBadge').style.display = 'inline-flex';
  }
  if ($('#adminNavBtn')) $('#adminNavBtn').style.display = user.role === 'admin' ? 'flex' : 'none';
  shop = await api('settings');
  applyBrand();
  await go('home');
  toast(`Welcome, ${user.fullName}!`);
}

function showAuth(mode = 'login', firstSetup = false) {
  currentUser = null;
  draft = null;
  $('#appShell').style.display = 'none';
  if ($('#bottomNav')) $('#bottomNav').style.display = 'none';
  $('#authScreen').style.display = 'grid';

  const isReg = mode === 'register';
  $('#tabLogin').classList.toggle('active', !isReg);
  $('#tabRegister').classList.toggle('active', isReg);
  $('#wrapFullName').style.display = isReg ? 'flex' : 'none';
  $('#wrapShopName').style.display = isReg ? 'flex' : 'none';
  $('#authSubmitBtn').textContent = isReg ? (firstSetup ? 'Create Admin Account' : 'Create Account') : 'Sign In';
  $('#authSubtitle').textContent = firstSetup
    ? 'First-time setup: create your Admin account to unlock JewelBill Pro.'
    : (isReg ? 'Create a private account with its own separate billing database.' : 'Sign in to access your private jewellery billing data.');
  $('#authError').style.display = 'none';
  $('#authForm').dataset.mode = mode;
}

if ($('#tabLogin')) $('#tabLogin').onclick = () => showAuth('login', false);
if ($('#tabRegister')) $('#tabRegister').onclick = () => showAuth('register', false);
if ($('#logoutBtn')) $('#logoutBtn').onclick = async () => {
  await api('logout');
  showAuth('login', false);
  toast('Logged out safely');
};
if ($('#authForm')) $('#authForm').onsubmit = async e => {
  e.preventDefault();
  const errEl = $('#authError');
  errEl.style.display = 'none';
  const fd = Object.fromEntries(new FormData(e.target));
  const mode = e.target.dataset.mode || 'login';
  try {
    const user = mode === 'register'
      ? await api('register', fd)
      : await api('login', { username: fd.username, password: fd.password });
    e.target.reset();
    await enterApp(user);
  } catch (err) {
    errEl.textContent = err.message || 'Authentication failed';
    errEl.style.display = 'block';
  }
};

(async () => {
  applyTheme(localStorage.getItem('jb_theme') || 'royal-gold');
  updateRatePill();
  $('#topDate').textContent = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  updateConn();

  // Phone Wi-Fi browser uses PIN auth instead of desktop user login.
  if (document.body.hasAttribute('data-web')) {
    shop = await api('settings');
    $('#authScreen').style.display = 'none';
    $('#appShell').style.display = 'flex';
    applyBrand();
    await go('home');
    return;
  }

  const status = await api('authStatus');
  if (status.user) await enterApp(status.user);
  else showAuth(status.hasUsers ? 'login' : 'register', !status.hasUsers);
})();
