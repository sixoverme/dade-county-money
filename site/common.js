/*
  Helpers shared by the overview, county budget and SPLOST pages.
  Each page script reads them from window.DM.
*/

(function () {
  "use strict";

  function parseCSV(text) {
    text = text.replace(/^﻿/, "");
    const rows = [];
    let row = [], field = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') quoted = false;
        else field += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else if (c !== "\r") field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    const [head, ...body] = rows;
    const keys = head.map((h) => h.trim().toLowerCase());
    return body
      .filter((r) => r.some((v) => v.trim() !== ""))
      .map((r) => Object.fromEntries(keys.map((k, j) => [k, (r[j] ?? "").trim()])));
  }

  const csv = async (path) => parseCSV(await (await fetch(path, { cache: "no-cache" })).text());
  const json = async (path) => (await fetch(path, { cache: "no-cache" })).json();
  const num = (v) => (v === "" || v == null ? null : +v);

  const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

  function millions(v) {
    const a = Math.abs(v);
    if (a >= 1e6) return "$" + (v / 1e6).toFixed(a >= 1e7 ? 1 : 2) + "M";
    if (a >= 1e4) return "$" + Math.round(v / 1e3) + "K";
    if (a >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
    return dollars.format(v);
  }

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "style") node.style.cssText = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  function svg(tag, attrs, ...children) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    children.flat(Infinity).forEach((c) => c != null && node.append(c instanceof Node ? c : document.createTextNode(String(c))));
    return node;
  }

  const link = (href, text) => el("a", { href, target: "_blank", rel: "noopener" }, text);
  const css = (name) => getComputedStyle(document.querySelector(".viz-root")).getPropertyValue(name).trim();

  // Picks a round tick step that covers the data in at most five steps.
  function niceScale(v) {
    if (v <= 0) return { max: 1, ticks: [0, 1] };
    const raw = v / 4;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= raw);
    const n = Math.ceil(v / step);
    return { max: step * n, ticks: Array.from({ length: n + 1 }, (_, i) => i * step) };
  }

  // A column for one bar of a stacked chart: rounded top, 2px gaps between segments.
  function stackedColumn(x, colW, y, parts) {
    const g = svg("g", { class: "col" });
    let base = 0;
    const segs = parts.filter((p) => p.value > 0);
    segs.forEach((p, j) => {
      const top = y(base + p.value), bottom = y(base);
      const h = Math.max(0, bottom - top - (j > 0 ? 2 : 0));
      const isTop = j === segs.length - 1, r = isTop ? Math.min(3, h, colW / 2) : 0;
      const d = isTop
        ? `M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + colW - r} Q${x + colW},${top} ${x + colW},${top + r} V${top + h} Z`
        : `M${x},${top} H${x + colW} V${top + h} H${x} Z`;
      g.append(svg("path", { d, fill: p.color, class: p.cls || "" }));
      base += p.value;
    });
    return g;
  }

  const tip = () => document.getElementById("tooltip");

  function showTip(e, title, rows) {
    const t = tip();
    t.replaceChildren(el("div", { class: "t-title" }, title),
      ...rows.map((r) => el("div", { class: "t-row" }, el("span", { class: `t-key ${r.cls || ""}` }),
        el("span", { class: "t-val" }, typeof r.value === "number" ? dollars.format(r.value) : r.value), el("span", { class: "t-name" }, r.name))));
    t.hidden = false;
    let x, y;
    if (e.clientX || e.clientY) { x = e.clientX; y = e.clientY; }
    else { const b = e.target.getBoundingClientRect(); x = b.left + b.width / 2; y = b.top; }
    const w = t.offsetWidth, h = t.offsetHeight;
    t.style.left = Math.min(window.innerWidth - w - 8, Math.max(8, x + 14)) + "px";
    t.style.top = (y - h - 12 < 8 ? y + 16 : y - h - 12) + "px";
  }

  function hideTip() { tip().hidden = true; }

  // Follows the system setting until the viewer picks one, then remembers it.
  function setupTheme(redraw) {
    const root = document.documentElement;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const buttons = document.querySelectorAll("[data-set-theme]");
    const current = () => root.getAttribute("data-theme") || (media.matches ? "dark" : "light");
    const sync = () => buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.setTheme === current())));
    buttons.forEach((b) => b.addEventListener("click", () => {
      root.setAttribute("data-theme", b.dataset.setTheme);
      try { localStorage.setItem("theme", b.dataset.setTheme); } catch (e) { /* private mode */ }
      sync();
      redraw();
    }));
    media.addEventListener("change", () => { sync(); redraw(); });
    sync();
  }

  function onWidthChange(fn) {
    let timer, last = window.innerWidth;
    window.addEventListener("resize", () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (window.innerWidth !== last) { last = window.innerWidth; fn(); } }, 150);
    });
  }

  // Header, notice and credit from config.json.
  function frame(cfg, notice) {
    document.getElementById("jurisdiction").textContent = cfg.jurisdiction;
    const n = document.getElementById("notice");
    n.textContent = notice;
    n.hidden = !notice;
    const credit = document.getElementById("credit");
    if (cfg.credit && cfg.credit.text) {
      credit.replaceChildren(cfg.credit.text, ...(cfg.credit.url ? [" · ", link(cfg.credit.url, cfg.credit.link_text || cfg.credit.url)] : []));
      credit.hidden = false;
    }
  }

  function fail(err) {
    document.querySelector(".page").append(el("p", { class: "notice" }, "The data files could not be loaded. ", String(err)));
    console.error(err);
  }

  window.DM = { parseCSV, csv, json, num, dollars, millions, el, svg, link, css, niceScale, stackedColumn,
    showTip, hideTip, setupTheme, onWidthChange, frame, fail };
})();
