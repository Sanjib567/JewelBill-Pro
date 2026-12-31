// Used only when the app is opened in a phone / laptop browser (the PC app has its own bridge).
(function () {
  if (window.api) return;
  document.documentElement.dataset.web = '1';
  const get = () => { try { return sessionStorage.getItem('pin') || ''; } catch { return ''; } };
  const put = v => { try { v ? sessionStorage.setItem('pin', v) : sessionStorage.removeItem('pin'); } catch {} };

  async function call(name, arg) {
    for (;;) {
      let pin = get();
      if (!pin) {
        pin = prompt('Enter the access PIN (shown on the PC in Shop Settings)');
        if (!pin) throw new Error('PIN is required.');
      }
      const r = await fetch('/api/' + name, { method: 'POST', headers: { 'content-type': 'application/json', 'x-pin': pin }, body: JSON.stringify({ arg }) });
      if (r.status === 401) { put(''); alert('Wrong PIN. Try again.'); continue; }
      if (r.status === 429) throw new Error('Too many wrong PIN attempts. Wait a minute.');
      put(pin);
      const j = await r.json();
      if (j.error) throw new Error(j.error);
      return j.ok;
    }
  }
  function printHtml(html) {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    f.onload = () => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); };
    f.srcdoc = html; document.body.appendChild(f);
  }
  const local = {
    async print(id) { printHtml(invoiceHtml(await call('bill', id))); return true; },
    async pdf(id) { printHtml(invoiceHtml(await call('bill', id))); if (window.toast) toast('In the print window choose "Save as PDF"'); return false; },
    async backup() { throw new Error('Backup is done from the PC app.'); }
  };
  window.api = (name, arg) => (local[name] || (() => call(name, arg)))(arg);
})();
