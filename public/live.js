let eventInfo = null,
  phase = 'OFFLINE',
  failures = 0;
async function refresh() {
  try {
    const d = await api('getDisplay', {}, { retry: false });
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
    if (eventInfo) {
      try {
        drawQR($('qr'), location.origin + '/?e=' + encodeURIComponent(eventInfo.event_id));
      } catch {
        drawQR($('qr'), location.origin + '/');
      }
    }
  } catch (e) {
    failures++;
    $('fresh').textContent = 'ข้อมูลอาจไม่เป็นปัจจุบัน · ' + e.message;
    $('live-state').innerHTML = badge('OFFLINE');
    $('qr').hidden = true;
    $('numbers').hidden = true;
    $('teams').replaceChildren();
  } finally {
    setTimeout(refresh, Math.min(60000, 8000 * 2 ** failures));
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
refresh();
