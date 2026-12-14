// Pure alert logic for «تشغيل بيونير» (no Firebase here, so it can be tested).
export const DAY_START = 8;
const WD = ['الأحد','الاتنين','التلات','الأربع','الخميس','الجمعة','السبت'];
export function cairo(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
  return { key: `${p.year}-${p.month}-${p.day}`, h: +p.hour, mi: +p.minute };
}
export const opDay = (now = new Date()) => cairo(new Date(now.getTime() - DAY_START * 3600e3)).key;
export function addDays(k, n) { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); }
export function arDay(k) { const [y, m, d] = k.split('-').map(Number); return `${WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d}/${m}`; }
export function t12(t) { let [h, mi] = t.split(':').map(Number); const s = h < 12 ? 'الصبح' : (h < 17 ? 'العصر' : 'بالليل'); return `${h % 12 || 12}${mi ? ':' + String(mi).padStart(2, '0') : ''} ${s}`; }
const opMins = (h, mi) => ((h - DAY_START + 24) % 24) * 60 + mi;            // minutes since 8 AM
export const orderVer = o => { let v = (o && o.createdAt) || 0; for (const l of (o && o.lines) || []) v = Math.max(v, l.addedAt || 0, l.editedAt || 0); return v; };
const tst = t => (t && ['load', 'road', 'done'].includes(t.s)) ? t.s : 'done';
const DIVN = { stone: 'سن', cement: 'أسمنت' };
const unit = div => div === 'cement' ? 'نقلة' : 'عربية';

/**
 * data: { day, prevDay, divs: { stone|cement: { orders:{sid:o}, exec:{sid:e}, hours:{stid:{t}}, prevOrders, prevExec } } }
 * state: { day, sent:{}, execTotals:{}, orderVers:{}, closed:{}, init }
 * returns { admin:[{title,body,tag}], suppliers:[{sid,title,body,tag}], state }
 */
export function evaluate(data, stateIn, now = new Date()) {
  const state = JSON.parse(JSON.stringify(stateIn || {}));
  const first = !state.init;
  if (state.day !== data.day) { state.day = data.day; state.sent = {}; state.execTotals = {}; state.orderVers = {}; }
  state.sent ||= {}; state.execTotals ||= {}; state.orderVers ||= {}; state.closed ||= {};
  const admin = [], suppliers = [];
  const once = (k, fn) => { if (state.sent[k]) return; state.sent[k] = 1; fn(); };
  const c = cairo(now), nowM = opMins(c.h, c.mi), nowMs = now.getTime();

  for (const div of ['stone', 'cement']) {
    const D = data.divs[div]; if (!D) continue;
    const T = `تشغيل بيونير — ${DIVN[div]}`;
    for (const sid in D.orders) {
      const o = D.orders[sid]; const lines = (o.lines || []).filter(l => (+l.qty || 0) > 0);
      if (!lines.length) continue;
      const e = D.exec[sid] || {}; const sup = o.supplier || sid; const v = orderVer(o); const k = `${div}_${sid}`;
      const tq = lines.reduce((a, l) => a + (+l.qty || 0), 0);
      const doneOf = l => (e.done && +e.done[l.id]) || 0;
      const total = lines.reduce((a, l) => a + doneOf(l), 0);

      // 1) new / changed order → the supplier
      const prevV = state.orderVers[k];
      if (!first && v && prevV !== v) {
        const what = lines.map(l => `${l.mat} ${l.qty}`).join(' + ');
        const where = [...new Set(lines.map(l => `${l.customer || ''} ${l.station || ''}`.trim()))].join('، ');
        suppliers.push({ sid, title: T, body: `${prevV ? '✏️ أوردرك اتعدّل' : '📦 نزلك أوردر جديد'}: ${what} — ${where}`, tag: `ord_${k}` });
      }
      state.orderVers[k] = v;

      // 2) not received an hour after the order
      if ((e.ackAt || 0) < v && v && nowMs - v >= 60 * 60e3 && total === 0)
        once(`ack_${k}_${v}`, () => admin.push({ title: T, body: `⚠️ ${sup} لسه ما أكّدش استلام الأوردر (${tq} ${unit(div)}) — ${e.seenAt >= v ? 'شافه ومداسش استلمت' : 'لسه ماشافهوش'}`, tag: `ack_${k}` }));

      // 3) execution recorded
      const pt = state.execTotals[k] ?? 0;
      if (!first && total > pt)
        admin.push({ title: T, body: `✅ ${sup} سجّل ${total - pt} ${unit(div)} — بقى ${total} من ${tq}`, tag: `ex_${k}` });
      state.execTotals[k] = total;

      // 4) station closing soon / closed while short
      const bySt = {};
      for (const l of lines) (bySt[l.stid || l.station] ||= { name: `${l.customer || ''} ${l.station || ''}`.trim(), L: [] }).L.push(l);
      for (const stid in bySt) {
        const hr = D.hours[stid]; if (!hr || !hr.t) continue;
        const [h, mi] = hr.t.split(':').map(Number); const left = opMins(h, mi) - nowM;
        const q = bySt[stid].L.reduce((a, l) => a + (+l.qty || 0), 0), d = bySt[stid].L.reduce((a, l) => a + doneOf(l), 0);
        if (d >= q) continue;
        if (left > 0 && left <= 60) once(`dl_${k}_${stid}`, () => admin.push({ title: T, body: `⏰ ${bySt[stid].name} بتقفل ${t12(hr.t)} (باقي ${left} دقيقة) — ${sup}: اتنفذ ${d} من ${q}`, tag: `dl_${k}_${stid}` }));
        else if (left <= 0 && left > -180) once(`dlx_${k}_${stid}`, () => admin.push({ title: T, body: `🔴 ${bySt[stid].name} قفلت — ${sup} نفّذ ${d} من ${q} (ناقص ${q - d})`, tag: `dlx_${k}_${stid}` }));
      }

      // 5) cement trip arrived without waybill / weight
      if (div === 'cement') for (const l of lines) ((e.trips || {})[l.id] || []).forEach((t, i) => {
        if (tst(t) !== 'done') return; const miss = [!t.p && 'رقم البوليصة', !t.w && 'الوزن'].filter(Boolean);
        if (miss.length) once(`miss_${k}_${l.id}_${i}`, () => admin.push({ title: T, body: `🧾 ${sup}: نقلة وصلت ${l.customer || ''} ${l.station || ''} من غير ${miss.join(' و')}`, tag: `miss_${k}` }));
      });
    }

    // 6) day-close summary (once, after 8 AM)
    if (state.closed[div] !== data.prevDay) {
      if (!first) {
        let Q = 0, Dn = 0; const short = [], okL = [];
        for (const sid in D.prevOrders) {
          const o = D.prevOrders[sid]; const e = D.prevExec[sid] || {}; let q = 0, d = 0;
          for (const l of o.lines || []) { q += +l.qty || 0; d += Math.min((e.done && +e.done[l.id]) || 0, +l.qty || 0); }
          if (!q) continue; Q += q; Dn += d; (d < q ? short : okL).push({ n: o.supplier || sid, s: q - d });
        }
        if (Q) admin.push({ title: `${T} — قفلة اليوم`, body: `📊 ${arDay(data.prevDay)}: مطلوب ${Q} — اتنفذ ${Dn} — ناقص ${Q - Dn}.` + (short.length ? ` اللي نقصوا: ${short.sort((a, b) => b.s - a.s).map(x => `${x.n} (${x.s})`).join('، ')}` : ' الكل خلّص ✓'), tag: `close_${div}` });
      }
      state.closed[div] = data.prevDay;
    }
  }
  state.init = true;
  return { admin, suppliers, state };
}
