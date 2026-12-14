// Runs on GitHub every ~10 minutes: reads today's orders and sends phone notifications.
import admin from 'firebase-admin';
import { evaluate, opDay, addDays } from './logic.mjs';

if (!process.env.FIREBASE_SA) { console.log('FIREBASE_SA secret not set yet — skipping'); process.exit(0); }
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SA)) });
const db = admin.firestore(), fcm = admin.messaging();
const COL = (div, n) => div === 'cement' ? 'c_' + n : n;

const day = opDay(), prevDay = addDays(day, -1);
const data = { day, prevDay, divs: {} };
for (const div of ['stone', 'cement']) {
  const D = { orders: {}, exec: {}, prevOrders: {}, prevExec: {}, hours: {} };
  for (const [n, a, b] of [['orders', 'orders', 'prevOrders'], ['exec', 'exec', 'prevExec']]) {
    const s = await db.collection(COL(div, n)).where('dayKey', 'in', [day, prevDay]).get();
    s.forEach(x => { const d = x.data(); (d.dayKey === day ? D[a] : D[b])[d.sid] = d; });
  }
  const h = await db.collection(COL(div, 'days')).doc(day).get();
  D.hours = h.exists ? (h.data().hours || {}) : {};
  data.divs[div] = D;
}
const stRef = db.collection('meta').doc('alerts_state');
const st = await stRef.get();
const { admin: A, suppliers: SP, state } = evaluate(data, st.exists ? st.data() : null);

const push = await db.collection('push').get();
const devs = []; push.forEach(x => { const d = x.data(); for (const t of d.tokens || []) devs.push({ uid: x.id, role: d.role, sid: d.sid, token: t }); });
const bad = [];
async function send(tokens, m) {
  if (!tokens.length) return;
  const r = await fcm.sendEachForMulticast({ tokens, data: { title: m.title, body: m.body, tag: m.tag }, webpush: { headers: { Urgency: 'high', TTL: '21600' } } });
  r.responses.forEach((x, i) => { if (!x.success && /not-registered|invalid-registration|invalid-argument/.test(x.error?.code || '')) bad.push(tokens[i]); });
}
const adminTokens = devs.filter(d => d.role === 'admin').map(d => d.token);
for (const m of A) await send(adminTokens, m);
for (const m of SP) await send(devs.filter(d => d.role === 'supplier' && d.sid === m.sid).map(d => d.token), m);
for (const d of devs.filter(d => bad.includes(d.token))) await db.collection('push').doc(d.uid).update({ tokens: admin.firestore.FieldValue.arrayRemove(d.token) });
await stRef.set(state);
console.log(`day ${day}: ${A.length} admin alerts, ${SP.length} supplier alerts, ${adminTokens.length} admin devices`);
