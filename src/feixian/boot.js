import { mountFeixian } from './county.js';

mountFeixian({
  view: document.getElementById('view'),
  labels: document.getElementById('labels'),
  status: document.getElementById('status'),
  metrics: document.getElementById('metrics'),
  retry: document.getElementById('retry'),
  whole: document.getElementById('whole'),
  seat: document.getElementById('seat'),
}).then(engine => engine?.setActive(true)).catch(error => {
  console.error(error);
  const status = document.getElementById('status');
  if (status) status.textContent = '全县数据没有打开。';
});
