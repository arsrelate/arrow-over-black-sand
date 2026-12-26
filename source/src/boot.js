// ЭКРАН ЗАГРУЗКИ: полоса прогресса — световой след, впереди маленькая стрелка. Подписи — то, что сейчас и правда собирается
const $ = id => document.getElementById(id), box = $('load'), rest = () => new Promise(r => setTimeout(r, 34));      // пауза, чтобы браузер успел показать подпись до тяжёлой работы
let at = 0;
export const boot = {
  // p — доля всей загрузки 0…1; назад полоса не идёт
  show(label, p = at) { at = Math.max(at, Math.min(p, 1)); if (!box.isConnected) return; if (label && $('lstep').textContent !== label) $('lstep').textContent = label; box.style.setProperty('--p', (at * 100).toFixed(1) + '%'); box.style.setProperty('--k', at.toFixed(4)); $('lpct').textContent = Math.round(at * 100) + '%'; $('lbar').setAttribute('aria-valuenow', Math.round(at * 100)); },
  async step(label, p) { boot.show(label, p); await rest(); },
  // кусок загрузки a…b для работы, которая сама знает свою долю
  part: (a, b) => async (label, k = 0) => { boot.show(label, a + (b - a) * k); await rest(); },
  done() { boot.show('Ready', 1); setTimeout(() => { box.classList.add('off'); setTimeout(() => box.remove(), 1100); }, 260); },
};
