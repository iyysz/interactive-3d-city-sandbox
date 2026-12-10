import { mountFeixian } from './county.js';

const root = document.getElementById('fx-experience');

export function createFeixianController() {
  const status = document.getElementById('fx-status');
  let token = 0;
  let job = null;
  let engine = null;

  function mark(current = engine) {
    const counts = current?.resources?.() || { decoded: 0, gpu: 0, tasks: 0 };
    root.dataset.decoded = String(counts.decoded);
    root.dataset.gpu = String(counts.gpu);
    root.dataset.tasks = String(job && token ? counts.tasks : counts.tasks);
    if (!current) {
      root.dataset.decoded = '0';
      root.dataset.gpu = '0';
      root.dataset.tasks = '0';
    }
  }

  function activate(show) {
    const mine = ++token;
    const run = (async () => {
      if (job) await job.catch(() => {});
      if (mine !== token) return;
      if (!show) {
        engine?.dispose();
        engine = null;
        job = null;
        root.hidden = true;
        mark(null);
        return;
      }
      root.hidden = false;
      if (engine) {
        engine.setActive(true);
        mark();
        return;
      }
      status.textContent = '正在打开费县…';
      const mounted = await mountFeixian({
        view: document.getElementById('fx-stage'),
        canvas: document.getElementById('fx-canvas'),
        labels: document.getElementById('fx-labels'),
        status,
        metrics: document.getElementById('fx-metrics'),
        retry: document.getElementById('fx-retry'),
        whole: document.getElementById('fx-whole'),
        seat: document.getElementById('fx-seat'),
        cancelled: () => mine !== token,
      });
      if (mine !== token || !mounted) {
        mounted?.dispose();
        if (mine === token) mark(null);
        return;
      }
      engine = mounted;
      if (!root.hidden) engine.setActive(true);
      mark();
    })();
    job = run;
    return run;
  }

  return {
    activate,
    resources() {
      return engine?.resources() || { decoded: 0, gpu: 0, tasks: 0 };
    },
  };
}
