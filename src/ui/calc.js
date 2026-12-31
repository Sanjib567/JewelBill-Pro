// All money is handled in paise (integers) so totals never drift by a paisa.
(function (root) {
  const HSN = '7113';
  const paise = v => Math.round((Number(v) || 0) * 100 + 1e-7);

  function calculate(bill, gstOnHuid = false) {
    const igst = !!bill.otherState;
    // CGST and SGST are each 1.5% and always equal; other-state sales use 3% IGST.
    const tax = t => igst
      ? { cgst: 0, sgst: 0, igst: Math.round(t * 3 / 100) }
      : { cgst: Math.round(t * 15 / 1000), sgst: Math.round(t * 15 / 1000), igst: 0 };

    const items = (bill.items || []).map(i => {
      const qty = Number(i.qty) || 0;
      const gross = Math.round(paise(i.price) * qty + 1e-7);
      const making = paise(i.making);
      const taxable = gross + making;
      const t = tax(taxable);
      const gst = t.cgst + t.sgst + t.igst;
      return { ...i, qty, hsn: HSN, unit: i.unit || 'Gm', making, taxable, ...t, gst, amount: taxable + gst };
    });

    const sum = k => items.reduce((a, i) => a + i[k], 0);
    const huid = paise(bill.huid);
    const huidTax = gstOnHuid ? tax(huid) : { cgst: 0, sgst: 0, igst: 0 };
    const r = {
      items,
      huid,
      gstOnHuid,
      totalQty: Math.round(items.reduce((a, i) => a + i.qty, 0) * 1000) / 1000,
      subTotal: sum('taxable'),
      itemsGst: sum('gst'),
      itemsTotal: sum('amount'),
      cgst: sum('cgst') + huidTax.cgst,
      sgst: sum('sgst') + huidTax.sgst,
      igst: sum('igst') + huidTax.igst,
      oldGold: paise(bill.oldGold)
    };
    r.total = r.subTotal + r.cgst + r.sgst + r.igst + huid;
    r.payable = r.total - r.oldGold;
    r.received = bill.received === '' || bill.received == null ? r.payable : paise(bill.received);
    r.balance = r.payable - r.received;
    return r;
  }

  const money = p => '₹ ' + (p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const moneyShort = p => {
    const rs = p / 100;
    if (rs >= 1e7) return '₹' + (rs / 1e7).toFixed(1) + 'Cr';
    if (rs >= 1e5) return '₹' + (rs / 1e5).toFixed(1) + 'L';
    if (rs >= 1e3) return '₹' + (rs / 1e3).toFixed(1) + 'k';
    return '₹' + Math.round(rs);
  };

  function words(p) {
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const two = n => n < 20 ? ones[n] : [tens[Math.floor(n / 10)], ones[n % 10]].filter(Boolean).join(' ');
    const num = n => {
      const out = [];
      if (n >= 1e7) { out.push(num(Math.floor(n / 1e7)), 'Crore'); n %= 1e7; }
      for (const [v, name] of [[1e5, 'Lakh'], [1e3, 'Thousand'], [100, 'Hundred']]) {
        if (n >= v) { out.push(two(Math.floor(n / v)), name); n %= v; }
      }
      if (n) out.push(two(n));
      return out.join(' ');
    };
    const rs = Math.floor(p / 100), ps = p % 100;
    return `${num(rs) || 'Zero'} Rupees${ps ? ` and ${two(ps)} Paisa` : ''} only`;
  }

  const formatInv = (number, prefix = '') => prefix ? `${prefix}${number}` : String(number);

  const api = { HSN, paise, calculate, money, moneyShort, words, formatInv };
  if (typeof module !== 'undefined') module.exports = api; else root.Calc = api;
})(this);