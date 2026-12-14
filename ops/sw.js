self.addEventListener('install',e=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
// phone push from the follow-up checks (arrives even when the page is closed)
self.addEventListener('push',e=>{
  let j={};try{j=e.data?e.data.json():{};}catch(x){try{j={data:{body:e.data.text()}};}catch(y){}}
  const d=j.data||{},n=j.notification||{};
  const title=d.title||n.title||'تشغيل بيونير',body=d.body||n.body||'',tag=d.tag||n.tag||'ops';
  e.waitUntil(self.registration.showNotification(title,{body,tag,icon:'icon-192.png',badge:'favicon.png',renotify:true,dir:'rtl',lang:'ar',data:{url:'./'}}));
});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{for(const c of cs){if('focus' in c)return c.focus();}return self.clients.openWindow('./');}));});
