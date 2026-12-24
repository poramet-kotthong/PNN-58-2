let eventInfo = null,
  phase = 'OFFLINE',
  failures = 0, pending=false, revision='', qrEvent='';
async function refresh() {
  if(document.hidden||pending)return; pending=true;
  try {
    const d = await api('getDisplay', {revision}, { retry: false });
    serverOffset=d.serverTime-Date.now();
    if(d.notModified){failures=0; $('fresh').textContent='อัปเดต '+clock(); return;}
    revision=d.revision||'';
    failures = 0;
    serverOffset = d.serverTime - Date.now();
    applySettings(d.settings);
    eventInfo = d.event;
    phase = d.state;
    $('live-state').innerHTML = badge(phase);
    $('name').textContent = d.event?.event_name || stateText.NO_EVENT;
    $('numbers').hidden = !d.summary;
    $('live-total').textContent = d.summary?.attended ?? '';
    $('den').textContent = d.summary ? '/ ' + d.summary.total : '';
    $('live-progress').value=d.summary?.rate||0;
    $('live-percent').textContent=d.summary?d.summary.rate+'%':'';
    $('recent').hidden=!d.recent?.length;
    $('recent-list').innerHTML=(d.recent||[]).map(r=>'<li>'+esc(r.name||'ผู้เข้าร่วม')+' '+badge(r.status)+'</li>').join('');
    $('remaining').textContent = d.summary ? 'ยังไม่มา ' + d.summary.remaining + ' คน' : '';
    $('teams').innerHTML = d.groups
      .map(
        (g) =>
          '<section class="card"><strong>' +
          esc(g.name) +
          '</strong><div class="ratio">' +
          g.attended +
          ' / ' +
          g.total +
          '</div></section>',
      )
      .join('');
    $('fresh').textContent = (d.legacy ? 'ข้อมูลสิทธิ์อาจไม่ครบ · ' : '') + 'อัปเดต ' + clock();
    $('qr').hidden = !eventInfo;
    $('hint').textContent = eventInfo ? 'สแกนเพื่อเช็กชื่อ' : '';
    if (eventInfo && qrEvent!==eventInfo.event_id) {
      qrEvent=eventInfo.event_id;
      try {
        drawQR($('qr'), location.origin + '/?e=' + encodeURIComponent(eventInfo.event_id));
      } catch {
        qrEvent=''; $('qr').hidden=true; $('hint').textContent='URL ยาวเกินกำหนด ให้เปิดหน้าเช็กชื่อโดยตรง';
      }
    }
  } catch (e) {
    failures++; revision=''; qrEvent=''; phase='OFFLINE';
    $('fresh').textContent = 'ข้อมูลอาจไม่เป็นปัจจุบัน · ' + e.message;
    $('live-state').innerHTML = badge('OFFLINE');
    $('qr').hidden = true;
    $('numbers').hidden = true;
    $('teams').replaceChildren(); $('recent').hidden=true;
  } finally {
    pending=false;
  }
}
setInterval(() => {
  $('time').textContent = phase === 'OFFLINE' ? '—' : clock();
  $('timer').textContent = ['OPEN', 'LATE', 'WAITING'].includes(phase)
    ? (phase === 'WAITING' ? 'เปิดในอีก ' : 'ปิดในอีก ') + countdown(eventInfo, phase)
    : '';
}, 1000);
$('fullscreen').onclick = () =>
  busy(null, () =>
    document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(),
  );
async function loop(){await refresh();setTimeout(loop,pollDelay(failures));}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
window.addEventListener('online',refresh);
loop();
