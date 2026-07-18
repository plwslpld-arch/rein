const $ = (id) => document.getElementById(id);
const tok = () => $('token').value.trim();
const ws = () => $('ws').value.trim() || '1';

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { authorization: 'Bearer ' + tok(), 'content-type': 'application/json', ...(opts.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'HTTP ' + res.status);
  return body;
}

$('load').onclick = async () => {
  try {
    const d = await api('/api/manifests?workspace=' + ws());
    $('manifests').textContent = JSON.stringify(d, null, 2);
    $('conn').textContent = 'connected';
  } catch (e) {
    $('conn').textContent = 'error: ' + e.message;
  }
};

$('snap').onclick = async () => {
  try {
    const manifest = JSON.parse($('manifest').value);
    const d = await api('/api/manifests?workspace=' + ws(), {
      method: 'POST',
      body: JSON.stringify(manifest),
    });
    $('manifests').textContent = 'snapshotted v' + d.snapshot.version + '  ' + d.snapshot.hash;
    $('load').click();
  } catch (e) {
    $('manifests').textContent = 'error: ' + e.message;
  }
};

$('loop').onclick = async () => {
  const el = $('loopout');
  el.style.display = 'block';
  try {
    const d = await api('/api/loop/demo', { method: 'POST' });
    el.textContent = JSON.stringify(d, null, 2);
  } catch (e) {
    el.textContent = 'error: ' + e.message;
  }
};
