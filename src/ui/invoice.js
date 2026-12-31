(function (root) {
  const C = typeof require !== 'undefined' ? require('./calc') : root.Calc;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const date = d => d ? d.split('-').reverse().join('-') : '';

  const ICONS = {
    phone: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
    mail: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>',
    pin: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>'
  };

  function invoice(b) {
    const s = b.shop || {}, c = b.customer || {}, m = C.money;
    const invNo = C.formatInv(b.number, s.invoicePrefix || '');
    const hasLogo = /^data:image\//.test(s.logo || '');
    const hasSig = /^data:image\//.test(s.signature || '');
    const hasMaking = (b.items || []).some(i => i.making > 0);
    const totalQty = b.totalQty ?? Math.round((b.items || []).reduce((a, i) => a + (Number(i.qty) || 0), 0) * 1000) / 1000;
    const totalGst = b.itemsGst ?? (b.items || []).reduce((a, i) => a + (i.gst || 0), 0);
    const totalAmt = b.itemsTotal ?? (b.items || []).reduce((a, i) => a + (i.amount || 0), 0);
    const line = (k, v, cls = '') => `<tr class="${cls}"><td>${k}</td><td class="r">${v}</td></tr>`;

    const extraCust = [
      ['PAN', c.pan],
      ['Aadhaar', c.aadhaar ? 'XXXX XXXX ' + c.aadhaar : ''],
      ['Bank', c.bank_name],
      ['A/c No.', c.bank_account],
      ['IFSC', c.ifsc]
    ].filter(x => x[1]);

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Invoice ${esc(invNo)}</title>
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font: 12px/1.4 "Segoe UI", Arial, sans-serif; color: #111827; margin: 0; background: #fff; }
  .page { position: relative; min-height: 296mm; padding: 12mm 12mm 22mm; display: flex; flex-direction: column; }
  .void-banner { color: #b91c1c; background: #fee2e2; border: 2px solid #dc2626; font-size: 18px; font-weight: 800; text-align: center; padding: 6px; margin-bottom: 10px; letter-spacing: 2px; }

  .banner { position: relative; width: 100%; height: 148px; margin-bottom: 12px; }
  .banner-red {
    position: absolute; top: 0; left: 0; right: 0; height: 74px;
    background: #e11d3b;
    display: flex; align-items: center; justify-content: flex-end; gap: 22px;
    padding: 0 22px 0 155px; color: #fff; font-size: 11px; font-weight: 500;
  }
  .contact-item {
    display: inline-flex; align-items: center; gap: 7px;
    padding-left: 12px; border-left: 1.5px solid rgba(255,255,255,.75);
    max-width: 240px;
  }
  .contact-item svg { flex-shrink: 0; }
  .banner-dark {
    position: absolute; top: 0; left: 0; width: 61%; height: 146px;
    background: #28313b;
    border-radius: 0 0 88px 0;
    padding: 16px 28px 16px 22px; color: #fff;
    display: flex; flex-direction: column; justify-content: space-between;
  }
  .logo-slot {
    width: 66px; height: 66px; background: #0f0f0f; border: 1px solid #3f3f46;
    display: flex; align-items: center; justify-content: center; overflow: hidden;
  }
  .logo-slot img { width: 100%; height: 100%; object-fit: contain; }
  .logo-fallback { color: #e8c36d; font: 700 20px Georgia, serif; letter-spacing: 1px; }
  .shop-name { margin: 8px 0 2px; font-size: 20px; font-weight: 600; color: #fff; line-height: 1.15; }
  .shop-tax { font-size: 10.5px; color: #e5e7eb; line-height: 1.45; }

  .doc-title {
    position: absolute; right: 16px; bottom: 8px;
    font-size: 28px; font-weight: 400; color: #111827; margin: 0; letter-spacing: -.3px;
  }

  .meta-grid { display: flex; justify-content: space-between; gap: 24px; padding: 10px 4px 18px; }
  .red-lbl { color: #e11d3b; font-size: 12.5px; font-weight: 600; margin: 0 0 5px; }
  .cust-name { font-size: 16px; font-weight: 800; color: #111827; margin: 0 0 4px; }
  .cust-line { font-size: 11.5px; color: #111827; margin: 2px 0; }
  .inv-table td { padding: 2px 0 2px 18px; font-size: 11.5px; vertical-align: top; }
  .inv-table td:first-child { font-weight: 700; padding-left: 0; white-space: nowrap; }

  table.items { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  .items th {
    background: #e11d3b; color: #fff; font-size: 11px; font-weight: 600;
    padding: 9px 7px; border: 1px solid #1f2937; text-align: left;
  }
  .items td {
    padding: 10px 7px; border: 1px solid #1f2937; font-size: 11px; vertical-align: top;
  }
  .items td.bold { font-weight: 700; }
  .items tr.total-row td {
    background: #e11d3b; color: #fff; font-weight: 700; font-size: 11.5px;
    padding: 9px 7px; border: 1px solid #1f2937;
  }
  .r { text-align: right; }
  .c { text-align: center; }

  .lower { display: flex; justify-content: space-between; gap: 24px; margin-top: 10px; break-inside: avoid; }
  .lower-left { flex: 1.15; padding-top: 4px; }
  .lower-right { flex: 0.9; }
  .words { font-size: 11.5px; color: #111827; margin: 0 0 18px; }
  .terms { font-size: 11.5px; color: #111827; margin: 0 0 26px; white-space: pre-line; }

  table.sum { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  .sum td { padding: 6px 9px; border: 1px solid #1f2937; font-size: 11.5px; }
  .sum tr.total td {
    background: #e11d3b; color: #fff; font-weight: 700; font-size: 12.5px; padding: 9px 9px;
  }

  .sig-wrap { margin-top: 10px; width: 200px; text-align: center; }
  .sig-for { font-size: 11px; margin-bottom: 6px; }
  .sig-img { height: 54px; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .sig-img img { max-height: 54px; max-width: 190px; object-fit: contain; }
  .sig-title { font-size: 12px; font-weight: 800; margin-top: 10px; }

  .foot-ribbon { position: absolute; left: 0; right: 0; bottom: 0; height: 42px; overflow: hidden; }
  .foot-red { position: absolute; left: 0; bottom: 0; width: 46%; height: 22px; background: #e11d3b; }
  .foot-dark { position: absolute; left: 40%; right: 0; bottom: 0; height: 40px; background: #28313b; border-radius: 60px 0 0 0; }
</style>
</head>
<body>
<div class="page">
  ${b.cancelled ? '<div class="void-banner">CANCELLED INVOICE</div>' : ''}

  <div class="banner">
    <div class="banner-red">
      ${s.phone ? `<span class="contact-item">${ICONS.phone}<span>${esc(s.phone)}</span></span>` : ''}
      ${s.email ? `<span class="contact-item">${ICONS.mail}<span>${esc(s.email)}</span></span>` : ''}
      ${s.address ? `<span class="contact-item">${ICONS.pin}<span>${esc(s.address)}</span></span>` : ''}
    </div>
    <div class="banner-dark">
      <div class="logo-slot">
        ${hasLogo ? `<img src="${esc(s.logo)}" alt="Logo">` : `<span class="logo-fallback">${esc((s.shopName || 'JB').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join(''))}</span>`}
      </div>
      <div>
        <h1 class="shop-name">${esc(s.shopName)}</h1>
        <div class="shop-tax">
          ${s.gstin ? `GSTIN: ${esc(s.gstin)}<br>` : ''}
          ${s.state ? `State: ${esc(s.state)}` : ''}
        </div>
      </div>
    </div>
    <div class="doc-title">Tax Invoice</div>
  </div>

  <div class="meta-grid">
    <div>
      <div class="red-lbl">Bill To</div>
      <div class="cust-name">${esc(c.name)}</div>
      ${c.phone ? `<div class="cust-line"><b>Contact No.:</b> ${esc(c.phone)}</div>` : ''}
      ${extraCust.map(([k, v]) => `<div class="cust-line"><b>${k}:</b> ${esc(v)}</div>`).join('')}
    </div>
    <div>
      <table class="inv-table">
        <tr><td>Invoice No.:</td><td>${esc(invNo)}</td></tr>
        <tr><td>Date:</td><td>${date(b.date)}</td></tr>
        ${c.address ? `<tr><td>Address:</td><td>${esc(c.address)}</td></tr>` : ''}
        <tr><td>Payment:</td><td>${esc(b.mode)}</td></tr>
      </table>
    </div>
  </div>

  <table class="items">
    <thead>
      <tr>
        <th style="width:28px">#</th>
        <th>Item Name</th>
        <th style="width:70px">HSN/ SAC</th>
        <th class="r" style="width:66px">Quantity</th>
        <th class="c" style="width:44px">Unit</th>
        <th class="r" style="width:94px">Price/ Unit</th>
        ${hasMaking ? '<th class="r" style="width:72px">Making</th>' : ''}
        <th class="r" style="width:112px">GST</th>
        <th class="r" style="width:98px">Amount</th>
      </tr>
    </thead>
    <tbody>
      ${(b.items || []).map((i, n) => `<tr>
        <td>${n + 1}</td>
        <td class="bold">${esc(i.name)}</td>
        <td>${esc(i.hsn || C.HSN)}</td>
        <td class="r">${i.qty}</td>
        <td class="c">${esc(i.unit || 'Gm')}</td>
        <td class="r">${m(C.paise(i.price))}</td>
        ${hasMaking ? `<td class="r">${m(i.making || 0)}</td>` : ''}
        <td class="r">${m(i.gst)} (3.0%)</td>
        <td class="r">${m(i.amount)}</td>
      </tr>`).join('')}
      <tr class="total-row">
        <td></td>
        <td>Total</td>
        <td></td>
        <td class="r">${totalQty}</td>
        <td></td>
        <td></td>
        ${hasMaking ? '<td></td>' : ''}
        <td class="r">${m(totalGst)}</td>
        <td class="r">${m(totalAmt)}</td>
      </tr>
    </tbody>
  </table>

  <div class="lower">
    <div class="lower-left">
      <div class="red-lbl">Invoice Amount In Words</div>
      <p class="words">${C.words(b.total)}</p>

      <div class="red-lbl">Terms And Conditions</div>
      <p class="terms">${esc(s.terms || '')}</p>

      <div class="sig-wrap">
        <div class="sig-for">For: ${esc(s.shopName)}</div>
        <div class="sig-img">${hasSig ? `<img src="${esc(s.signature)}" alt="Authorized Signatory">` : ''}</div>
        <div class="sig-title">Authorized Signatory</div>
      </div>
    </div>

    <div class="lower-right">
      <table class="sum">
        ${line('Sub Total', m(b.subTotal))}
        ${b.igst ? line('IGST@3.0%', m(b.igst)) : line('SGST@1.5%', m(b.sgst)) + line('CGST@1.5%', m(b.cgst))}
        ${b.huid ? line('HUID/POOLA', m(b.huid)) : ''}
        ${line('Total', m(b.total), 'total')}
        ${b.oldGold ? line('Less: Old Gold' + (b.oldGoldNote ? ` (${esc(b.oldGoldNote)})` : ''), '- ' + m(b.oldGold)) + line('Payable Amount', m(b.total - b.oldGold)) : ''}
        ${line('Received', m(b.received))}
        ${line('Balance', m(b.balance))}
      </table>
    </div>
  </div>
</div>

<div class="foot-ribbon">
  <div class="foot-red"></div>
  <div class="foot-dark"></div>
</div>
</body>
</html>`;
  }

  if (typeof module !== 'undefined') module.exports = invoice; else root.invoiceHtml = invoice;
})(this);