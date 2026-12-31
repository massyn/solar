// The two SVG drawings: a one-day Sankey and a flow of days running downwards.
// A `more` amount is what is still expected, drawn striped after the actual one.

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

// Solid for what has happened, striped (patterns in index.html) for what has not.
function paint(colour, expected) {
  return expected ? { fill: `url(#stripe-${colour})`, class: "expected" } : { class: colour };
}

// The same, running down the page from one row's bar to the next.
function down(x0, w0, y0, x1, w1, y1) {
  const mid = (y0 + y1) / 2;
  return `M${x0},${y0}C${x0},${mid} ${x1},${mid} ${x1},${y1}H${x1 + w1}` +
    `C${x1 + w1},${mid} ${x0 + w0},${mid} ${x0 + w0},${y0}Z`;
}

// A percentage is a share of the finished period, so it has no "so far".
export function amountText(value, unit) {
  if (unit === "$") return `${value <= -0.005 ? "-" : ""}$${Math.abs(value).toFixed(2)}`;
  if (unit !== "%") return value.toFixed(1);
  return value > 0 && value < 0.5 ? "<1%" : `${Math.round(value)}%`;
}

// `columns` is two or three lists of nodes, left to right. A middle node has flows
// both in and out, which need not be equal (a battery keeps some for later).
// `links` are stacked on their nodes in the order given.
export function sankey({ width, columns, links, unit }) {
  const percent = unit === "%";
  const suffix = unit === "kWh" ? " kWh" : "";
  const estimating = links.some((l) => l.more > 0);
  const height = estimating ? 360 : 260;
  const gap = estimating ? 50 : 34; // room for the label even beside a sliver
  const margin = 78;
  const node = 12;
  const full = (item) => item.value + (item.more || 0);
  const through = (key, end) =>
    links.filter((l) => l[end] === key).reduce((sum, l) => sum + full(l), 0);
  const size = (n) => Math.max(through(n.key, "from"), through(n.key, "to"));
  const total = (nodes) => nodes.reduce((sum, n) => sum + size(n), 0);
  const scale = Math.min(
    ...columns.map((nodes) => (height - gap * nodes.length) / (total(nodes) || 1)),
  );
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", links.map((l) =>
    `${l.from} to ${l.to} ${amountText(percent ? full(l) : l.value, unit)}${suffix}` +
    (l.more && !percent ? `, ${full(l).toFixed(1)} expected` : "")).join("; "));

  const step = (width - 2 * margin - node) / (columns.length - 1);
  const placed = new Map();
  columns.forEach((nodes, column) => {
    let y = (height - total(nodes) * scale - gap * (nodes.length - 1)) / 2;
    for (const n of nodes) {
      const h = size(n) * scale;
      placed.set(n.key, { ...n, column, x: margin + column * step, y, h, in: 0, out: 0 });
      y += h + gap;
    }
  });

  for (const link of links) {
    const a = placed.get(link.from);
    const b = placed.get(link.to);
    for (const [amount, expected] of [[link.value, false], [link.more || 0, true]]) {
      const h = amount * scale;
      if (h > 0) {
        const look = paint(link.colour, expected);
        add(svg, "path", {
          d: across(a.x + node, a.y + a.out, h, b.x, b.y + b.in, h),
          ...look,
          class: `ribbon ${look.class}`,
        });
      }
      a.out += h;
      b.in += h;
    }
  }

  for (const n of placed.values()) {
    const middle = n.column > 0 && n.column < columns.length - 1;
    // The actual and expected totals on each side of the node that has flows.
    const sides = ["to", "from"]
      .map((end) => links.filter((l) => l[end] === n.key))
      .filter((own) => own.length)
      .map((own) => ({
        value: own.reduce((sum, l) => sum + l.value, 0),
        total: own.reduce((sum, l) => sum + full(l), 0),
      }));
    const solid = Math.max(0, ...sides.map((side) => side.value)) * scale;
    add(svg, "rect", { x: n.x, y: n.y, width: node, height: Math.max(solid, 2), ...paint(n.colour, false) });
    if (n.h > solid) {
      add(svg, "rect", { x: n.x, y: n.y + solid, width: node, height: n.h - solid, ...paint(n.colour, true) });
    }

    const expected = sides.some((side) => side.total > side.value);
    // A line per side, so a middle node reads "in" then "out".
    const lines = [[n.label, "muted"]];
    sides.forEach((side, i) => {
      const after = sides.length > 1 ? [" in", " out"][i] : suffix;
      lines.push([`${expected ? "~" : ""}${amountText(side.total, unit)}${after}`]);
      if (expected && !percent) lines.push([`${side.value.toFixed(1)} so far`, "muted"]);
    });
    const [x, anchor] = middle ? [n.x + node / 2, "middle"]
      : n.column === 0 ? [n.x - 8, "end"] : [n.x + node + 8, "start"];
    const top = middle
      ? Math.max(12, n.y - 8 - (lines.length - 1) * 14)
      : n.y + n.h / 2 - ((lines.length - 1) * 15) / 2 + 4;
    if (middle) {
      // Ribbons pass behind a middle node's label, so it gets its own backing.
      add(svg, "rect", { x: x - 36, y: top - 13, width: 72, height: lines.length * 14 + 4, rx: 6, class: "backing" });
    }
    lines.forEach(([text, className = ""], i) => {
      add(svg, "text", { x, y: top + i * (middle ? 14 : 15), "text-anchor": anchor, class: className }, text);
    });
  }
  return svg;
}

// One row per day. `right` series stack rightwards from a shared axis and `left`
// series leftwards; ribbons join each series to the same one on the next day.
// `figure`, if given, words the number at the end of each side of a row.
export function timeline({ width, days, left = [], right, label, tip, unit, figure: words }) {
  const percent = unit === "%";
  const row = 40;
  const bar = 18;
  const dates = 78;
  // Room for a year's total, wider with a dollar sign; every % row is 100.
  const figure = percent ? 0 : unit === "$" ? 58 : 46;
  const amount = (day, key) => day[key] + (day.more?.[key] || 0);
  const sum = (day, series) => series.reduce((total, s) => total + amount(day, s.key), 0);
  const figures = words ?? ((day, series) => `${day.more ? "~" : ""}${amountText(sum(day, series), unit)}`);
  const maxLeft = Math.max(0, ...days.map((d) => sum(d, left)));
  const maxRight = Math.max(0, ...days.map((d) => sum(d, right)));
  const start = dates + (left.length ? figure : 0);
  const scale = (width - start - figure) / (maxLeft + maxRight || 1);
  const axis = start + maxLeft * scale;

  const svg = document.createElementNS(NS, "svg");
  const height = days.length * row;
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Totals by period, newest first. The table below has the figures.");

  const spans = days.map((day) => {
    const found = new Map();
    for (const [series, direction] of [[left, -1], [right, 1]]) {
      let edge = axis;
      for (const s of series) {
        const size = amount(day, s.key) * scale;
        const x = direction < 0 ? edge - size : edge;
        // The actual part sits nearer the axis, the expected part beyond it.
        const solid = day[s.key] * scale;
        found.set(s.key, { x, w: size, solid, direction });
        edge += direction * size;
      }
    }
    return found;
  });

  days.forEach((day, i) => {
    const y = i * row + (row - bar) / 2;
    for (const s of [...left, ...right]) {
      const { x, w, solid, direction } = spans[i].get(s.key);
      if (i + 1 < days.length) {
        const next = spans[i + 1].get(s.key);
        add(svg, "path", { d: down(x, w, y + bar, next.x, next.w, y + row), class: `ribbon ${s.colour}` });
      }
      // The 2px taken off leaves a gap between neighbouring segments.
      if (w <= 0) continue;
      const box = { y, height: bar, rx: 2 };
      const inner = Math.max(w - 2, 1);
      const actual = day.more ? Math.min(solid, inner) : inner;
      const actualX = direction < 0 ? x + 1 + inner - actual : x + 1;
      add(svg, "rect", { ...box, x: actualX, width: actual, ...paint(s.colour, false) });
      if (inner > actual) {
        const moreX = direction < 0 ? x + 1 : x + 1 + actual;
        add(svg, "rect", { ...box, x: moreX, width: inner - actual, ...paint(s.colour, true) });
      }
    }
    const baseline = y + 13;
    add(svg, "text", { x: 0, y: baseline, class: "muted" }, label(day));
    if (percent) {
      // The figures sit on the segments, where there is room for them.
      for (const s of right) {
        const { x, w } = spans[i].get(s.key);
        if (w >= 34) {
          add(svg, "text", { x: x + w / 2, y: baseline, "text-anchor": "middle", class: "on-bar" },
            `${day.more ? "~" : ""}${amountText(amount(day, s.key), unit)}`);
        }
      }
    } else {
      add(svg, "text", { x: width, y: baseline, "text-anchor": "end" }, figures(day, right));
    }
    if (left.length) {
      add(svg, "text", { x: start - 4, y: baseline, "text-anchor": "end" }, figures(day, left));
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
