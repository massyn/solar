// The two SVG drawings: a one-day Sankey and a flow of days running downwards.

const NS = "http://www.w3.org/2000/svg";

function add(parent, tag, attributes, text) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

// A filled band from the edge (x0, y0 to y0 + h0) across to (x1, y1 to y1 + h1).
function across(x0, y0, h0, x1, y1, h1) {
  const mid = (x0 + x1) / 2;
  return `M${x0},${y0}C${mid},${y0} ${mid},${y1} ${x1},${y1}V${y1 + h1}` +
    `C${mid},${y1 + h1} ${mid},${y0 + h0} ${x0},${y0 + h0}Z`;
}

// The same, running down the page from one row's bar to the next.
function down(x0, w0, y0, x1, w1, y1) {
  const mid = (y0 + y1) / 2;
  return `M${x0},${y0}C${x0},${mid} ${x1},${mid} ${x1},${y1}H${x1 + w1}` +
    `C${x1 + w1},${mid} ${x0 + w0},${mid} ${x0 + w0},${y0}Z`;
}

export function sankey({ width, left, right, links }) {
  const height = 240;
  const gap = 34; // room for a two-line label even beside a sliver
  const margin = 78;
  const node = 12;
  const total = (nodes) => nodes.reduce((sum, n) => sum + n.value, 0);
  const scale = Math.min(
    ...[left, right].map((side) => (height - gap * side.length) / (total(side) || 1)),
  );
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", links.map((l) => `${l.from} to ${l.to} ${l.value.toFixed(1)} kWh`).join(", "));

  const place = (nodes) => {
    const used = total(nodes) * scale + gap * (nodes.length - 1);
    let y = (height - used) / 2;
    return new Map(nodes.map((n) => {
      const placed = { ...n, y, h: n.value * scale, filled: 0 };
      y += placed.h + gap;
      return [n.key, placed];
    }));
  };
  const from = place(left);
  const to = place(right);

  for (const link of links) {
    const a = from.get(link.from);
    const b = to.get(link.to);
    const h = link.value * scale;
    if (h > 0) {
      add(svg, "path", {
        d: across(margin + node, a.y + a.filled, h, width - margin - node, b.y + b.filled, h),
        class: `ribbon ${link.className}`,
      });
    }
    a.filled += h;
    b.filled += h;
  }
  for (const [side, x, textX, anchor] of [
    [from, margin, margin - 8, "end"],
    [to, width - margin - node, width - margin + 8, "start"],
  ]) {
    for (const n of side.values()) {
      add(svg, "rect", { x, y: n.y, width: node, height: Math.max(n.h, 2), rx: 2, class: n.className });
      const middle = n.y + n.h / 2;
      add(svg, "text", { x: textX, y: middle - 2, "text-anchor": anchor, class: "muted" }, n.label);
      add(svg, "text", { x: textX, y: middle + 13, "text-anchor": anchor }, `${n.value.toFixed(1)} kWh`);
    }
  }
  return svg;
}

// One row per day. `right` series stack rightwards from a shared axis and `left`
// series leftwards; ribbons join each series to the same one on the next day.
export function timeline({ width, days, left = [], right, label, tip }) {
  const row = 40;
  const bar = 18;
  const dates = 78;
  const figure = 38;
  const sum = (day, series) => series.reduce((total, s) => total + day[s.key], 0);
  const maxLeft = Math.max(0, ...days.map((d) => sum(d, left)));
  const maxRight = Math.max(0, ...days.map((d) => sum(d, right)));
  const start = dates + (left.length ? figure : 0);
  const scale = (width - start - figure) / (maxLeft + maxRight || 1);
  const axis = start + maxLeft * scale;

  const svg = document.createElementNS(NS, "svg");
  const height = days.length * row;
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Daily totals, newest first. The table below has the figures.");

  const spans = days.map((day) => {
    const found = new Map();
    for (const [series, direction] of [[left, -1], [right, 1]]) {
      let edge = axis;
      for (const s of series) {
        const size = day[s.key] * scale;
        found.set(s.key, { x: direction < 0 ? edge - size : edge, w: size });
        edge += direction * size;
      }
    }
    return found;
  });

  days.forEach((day, i) => {
    const y = i * row + (row - bar) / 2;
    for (const s of [...left, ...right]) {
      const { x, w } = spans[i].get(s.key);
      if (i + 1 < days.length) {
        const next = spans[i + 1].get(s.key);
        add(svg, "path", { d: down(x, w, y + bar, next.x, next.w, y + row), class: `ribbon ${s.className}` });
      }
      // The 2px taken off leaves a gap between neighbouring segments.
      if (w > 0) add(svg, "rect", { x: x + 1, y, width: Math.max(w - 2, 1), height: bar, rx: 2, class: s.className });
    }
    const baseline = y + 13;
    add(svg, "text", { x: 0, y: baseline, class: "muted" }, label(day));
    add(svg, "text", { x: width, y: baseline, "text-anchor": "end" }, sum(day, right).toFixed(1));
    if (left.length) {
      add(svg, "text", { x: start - 4, y: baseline, "text-anchor": "end" }, sum(day, left).toFixed(1));
    }
    hover(add(svg, "rect", { x: 0, y: i * row, width, height: row, class: "hit" }), tip(day));
  });
  return svg;
}

function hover(target, text) {
  const tooltip = document.getElementById("tooltip");
  const show = (event) => {
    tooltip.textContent = text;
    tooltip.hidden = false;
    const x = Math.min(event.clientX + 12, window.innerWidth - tooltip.offsetWidth - 8);
    const y = Math.min(event.clientY + 12, window.innerHeight - tooltip.offsetHeight - 8);
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${y}px`;
  };
  target.addEventListener("pointermove", show);
  target.addEventListener("pointerdown", show);
  target.addEventListener("pointerleave", () => { tooltip.hidden = true; });
}
