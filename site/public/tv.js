/* eslint-env browser */
// Android opens the scanned link in Glide itself; this page shows only when it didn't (Glide missing or
// older, or a browser that keeps links). The button asks Android for Glide by name, so no other app gets
// the code. Without Glide, the browser opens its Google Play page.
const code = location.hash;
if (/^#\d{1,4}\.[\w-]+$/.test(code) && /android/i.test(navigator.userAgent)) {
    const open = document.getElementById('open');
    open.href = `intent://${location.host}${location.pathname}${code}#Intent;scheme=https;package=com.glide.player;end`;
    open.hidden = false;
}
