(async function () {
  const u = document.getElementById('u');
  const st = document.getElementById('st');
  if (window.desk && window.desk.getConnectionConfig) {
    const cfg = await window.desk.getConnectionConfig();
    u.value = cfg.remoteUrl || '';
  }
  document.getElementById('r').addEventListener('click', async () => {
    const cfg = await window.desk.getConnectionConfig();
    st.textContent = 'جاري إعادة الاتصال...';
    await window.desk.setConnectionConfig({ mode: 'remote', remoteUrl: cfg.remoteUrl });
  });
  document.getElementById('s').addEventListener('click', async () => {
    const raw = u.value.trim();
    if (!raw) { st.textContent = 'اكتب رابط السيرفر الأول'; return; }
    st.textContent = 'جاري اختبار الاتصال...';
    const chk = await window.desk.testServerUrl(raw);
    if (!chk.ok) { st.textContent = chk.error || 'تعذر الوصول للسيرفر'; return; }
    await window.desk.setConnectionConfig({ mode: 'remote', remoteUrl: chk.normalizedUrl });
  });
  document.getElementById('l').addEventListener('click', async () => {
    st.textContent = 'جاري التشغيل محلياً...';
    await window.desk.setConnectionConfig({ mode: 'local', remoteUrl: u.value.trim() });
  });
})();
