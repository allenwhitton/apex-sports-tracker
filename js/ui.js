// Shared UI helpers.
import { LEAGUES } from './api.js';

export const $ = s => document.querySelector(s);
export const view = $('#view');
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const logo = (t, cls = '') => t.logo
  ? `<img src="${esc(t.logo)}" alt="" loading="lazy" class="${cls}">`
  : `<span class="logo-ph">${esc((t.abbr || '?').slice(0, 3))}</span>`;
export const timeOf = iso => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const pct = x => (x * 100).toFixed(0) + '%';

export function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 2400);
}

const closers = [];
export const onSheetClose = fn => closers.push(fn);
export function sheet(html, wide = false) {
  const s = $('#sheet'); s.innerHTML = `<div class="sheet-in${wide ? ' wide' : ''}">${html}</div>`; s.hidden = false;
}
export function closeSheet() {
  $('#sheet').hidden = true;
  closers.forEach(f => f());
}

export function bars(vals, labels, color = 'var(--acc)') {
  const W = 320, H = 130, pad = 18, max = Math.max(...vals, 1);
  const bw = (W - pad * 2) / vals.length;
  const rects = vals.map((v, i) => {
    const h = Math.round((H - 40) * v / max);
    return `<rect x="${pad + i * bw + 4}" y="${H - 20 - h}" width="${bw - 8}" height="${Math.max(h, 2)}" rx="4" fill="${color}" opacity="${i === vals.length - 1 ? 1 : .6}"/>`
      + `<text x="${pad + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(labels[i])}</text>`
      + (v ? `<text x="${pad + i * bw + bw / 2}" y="${H - 24 - h}" text-anchor="middle">${v}</text>` : '');
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart">${rects}</svg>`;
}
export function winProb(wp, home, away) {
  if (!wp?.length) return '';
  const W = 320, H = 70, n = wp.length;
  const pts = wp.map((v, i) => `${(i / (n - 1 || 1) * W).toFixed(1)},${(H - v * H).toFixed(1)}`).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H + 14}" role="img" aria-label="Win probability">
    <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="var(--line)" stroke-dasharray="3 3"/>
    <polyline points="${pts}" fill="none" stroke="var(--acc2)" stroke-width="2"/>
    <text x="2" y="${H + 11}">${esc(home)} win probability ↑ / ${esc(away)} ↓</text></svg>`;
}
export const skeleton = n => Array.from({ length: n }, () => '<div class="sk"></div>').join('');
export const errorCard = (msg, act = 'refresh') => `<div class="card err"><b>Couldn't load data.</b><div class="sub">${esc(msg)}</div><button class="btn sm" data-action="${act}">Try again</button></div>`;
export const empty = (t, s) => `<div class="empty"><b>${esc(t)}</b>${esc(s || '')}</div>`;
export const leagueSeg = (cur, action, only) => `<div class="seg">${Object.entries(LEAGUES).filter(([k]) => !only || only.includes(k)).map(([k, v]) => `<button class="${k === cur ? 'on' : ''}" data-action="${action}" data-v="${k}">${v.label}</button>`).join('')}</div>`;
export const seg = (cur, action, items) => `<div class="seg">${items.map(([k, label]) => `<button class="${k === cur ? 'on' : ''}" data-action="${action}" data-v="${k}">${esc(label)}</button>`).join('')}</div>`;
