const test = require('node:test');
const assert = require('node:assert');
const { calculate, words, formatInv } = require('../src/ui/calc');
const invoiceHtml = require('../src/ui/invoice');
const { open } = require('../src/db');

const items = [
  { name: '916 22ct/Hallmark HUID Gold Ornaments', qty: 1.68, price: 12580 },
  { name: '916 22ct/Hallmark HUID Gold Ornaments', qty: 1.5, price: 12580 }
];

test('matches the sample invoice 65 (no GST on HUID)', () => {
  const t = calculate({ items, huid: 520 }, false);
  assert.deepStrictEqual([t.subTotal, t.cgst, t.sgst, t.total, t.totalQty], [4000440, 60007, 60007, 4172454, 3.18]);
});

test('GST on HUID adds 15.60', () => assert.strictEqual(calculate({ items, huid: 520 }, true).total, 4174014));

test('making charges, old gold and part payment', () => {
  const t = calculate({ items: [{ qty: 1, price: 10000, making: 500 }], oldGold: 2000, received: 5000 });
  assert.deepStrictEqual([t.total, t.payable, t.balance], [1081500, 881500, 381500]);
});

test('amount in words', () => assert.strictEqual(words(4172454), 'Forty One Thousand Seven Hundred Twenty Four Rupees and Fifty Four Paisa only'));

test('invoice prefix formatting', () => {
  assert.strictEqual(formatInv(65, ''), '65');
  assert.strictEqual(formatInv(65, 'RJ/'), 'RJ/65');
});

test('database flow and reports', () => {
  const db = open(':memory:');
  db.saveSettings({ shopName: 'Test Jewellers', gstin: '21ABCDE1234F1Z5', invoicePrefix: 'TJ/' });
  const bill = db.saveBill({ customer: { name: 'Test', phone: '9', address: 'Jajpur Town', aadhaar: '1234 5678 9012' }, items, huid: 520, received: 1000 });
  assert.strictEqual(bill.customer.aadhaar, '9012');
  assert.ok(invoiceHtml(bill).includes('TJ/1'));
  assert.ok(invoiceHtml(bill).includes('Address'));
  db.saveBill({ customer: { name: 'test', phone: '9' }, items, mode: 'UPI' });
  assert.strictEqual(db.dashboard().customers, 1);
  assert.strictEqual(db.dashboard().month.bills, 2);
  const rep = db.reports();
  assert.strictEqual(rep.bills, 2);
  assert.strictEqual(rep.byMode.Cash.count, 1);
  assert.strictEqual(rep.byMode.UPI.count, 1);
  db.receive(bill.id, bill.balance / 100);
  assert.strictEqual(db.dashboard().all.balance, 0);
  db.cancel(bill.id);
  assert.strictEqual(db.dashboard().all.bills, 1);
  assert.strictEqual(db.reports().bills, 1);
  assert.strictEqual(db.nextNumber(), 3);
  assert.throws(() => db.saveBill({ customer: { name: 'x' }, items: [] }));
  db.close();
});