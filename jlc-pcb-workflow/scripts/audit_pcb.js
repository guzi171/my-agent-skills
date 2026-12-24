// 嘉立创 EDA Pro (V4+) 全板只读体检脚本
// 用法：lceda-pro.exe invoke --session <ID> --ext-uuid eda --code-file audit_pcb.js --timeout 30000
// 可按需修改下方板框/卡槽与重点电源网配置

const CONFIG = {
  // 铝壳导轨禁布区（mm），若无铝壳卡槽可设为 0
  slotKeepoutMm: 3.5,
  // 重点电源/功率网络及建议最小线宽（mm）
  keyTargetsMm: {
    'VIN_24V': 0.70, '+24V': 0.70, '24V': 0.70,
    '+12V': 0.50, '12V': 0.50,
    '+5V': 0.45, '5V': 0.45, 'VCC': 0.45, '+3V3': 0.35, '3.3V': 0.35,
    'EXC+': 0.45, 'EXC-': 0.45, 'EXC_3V': 0.35,
  },
  // 单信号网络推荐最大过孔数（电源/地除外）
  maxSignalVias: 2,
};

const lines = await eda.pcb_PrimitiveLine.getAll();
const vias = await eda.pcb_PrimitiveVia.getAll();
const comps = await eda.pcb_PrimitiveComponent.getAll();
const pads = await eda.pcb_PrimitivePad.getAll();
const attrs = await eda.pcb_PrimitiveAttribute.getAll();
const freeTexts = await eda.pcb_PrimitiveString.getAll();
const drc = await eda.pcb_Drc.check(false, false, true);

// 1. 导线线宽与长细颈段检查
const netStats = {};
const sub6mil = [];
const thinKeySegments = [];
for (const l of lines) {
  const net = (l.getState_Net && l.getState_Net()) || '(NO_NET)';
  const wMil = l.getState_LineWidth();
  const wMm = +(wMil * 0.0254).toFixed(3);
  const x1 = l.getState_StartX(), y1 = l.getState_StartY();
  const x2 = l.getState_EndX(), y2 = l.getState_EndY();
  const lenMm = +(Math.hypot(x2 - x1, y2 - y1) * 0.0254).toFixed(2);
  if (!netStats[net]) netStats[net] = { count: 0, minMm: 999, maxMm: 0, totalLenMm: 0 };
  const st = netStats[net];
  st.count++;
  st.totalLenMm = +(st.totalLenMm + lenMm).toFixed(2);
  if (wMm < st.minMm) st.minMm = wMm;
  if (wMm > st.maxMm) st.maxMm = wMm;
  if (wMil < 5.9 && lenMm > 0.05) {
    sub6mil.push({ id: l.getState_PrimitiveId(), net, wMil: +wMil.toFixed(2), lenMm });
  }
  const targetMm = CONFIG.keyTargetsMm[net];
  if (targetMm && wMm < targetMm && lenMm > 1.5) {
    thinKeySegments.push({
      id: l.getState_PrimitiveId(), net, wMm, lenMm,
      layer: l.getState_Layer() === 1 ? 'Top' : 'Bot',
      p1: [+(x1 * 0.0254).toFixed(1), +(y1 * 0.0254).toFixed(1)],
      p2: [+(x2 * 0.0254).toFixed(1), +(y2 * 0.0254).toFixed(1)],
    });
  }
}

// 2. 过孔统计（识别超过阈值的普通信号网）
const viaByNet = {};
for (const v of vias) {
  const net = (v.getState_Net && v.getState_Net()) || '(NO_NET)';
  viaByNet[net] = (viaByNet[net] || 0) + 1;
}
const highViaSignals = Object.entries(viaByNet)
  .filter(([net, cnt]) => cnt > CONFIG.maxSignalVias && !/^(GND|AGND|DGND|\+?5V|\+?12V|\+?24V|\+?3V3|VIN|VCC|VDD)/i.test(net))
  .map(([net, cnt]) => ({ net, count: cnt }));

// 3. 器件焊盘外框碰撞检查
const padBoxes = pads.map(p => {
  const x = p.getState_X(), y = p.getState_Y();
  const rot = ((p.getState_Rotation ? p.getState_Rotation() : 0) % 180 + 180) % 180;
  let w = 24, h = 24;
  try {
    const po = p.getState_Pad ? p.getState_Pad() : null;
    if (Array.isArray(po) && po.length >= 3) { w = Number(po[1]) || 24; h = Number(po[2]) || w; }
  } catch {}
  if (rot > 45 && rot < 135) [w, h] = [h, w];
  return { cid: p.getState_ComponentPrimitiveId ? p.getState_ComponentPrimitiveId() : '', x1: x - w / 2, x2: x + w / 2, y1: y - h / 2, y2: y + h / 2 };
});

const compBoxes = [];
for (const c of comps) {
  const cid = c.getState_PrimitiveId();
  const cp = padBoxes.filter(p => p.cid === cid);
  if (!cp.length) continue;
  compBoxes.push({
    cid, des: c.getState_Designator(),
    x1: Math.min(...cp.map(p => p.x1)), x2: Math.max(...cp.map(p => p.x2)),
    y1: Math.min(...cp.map(p => p.y1)), y2: Math.max(...cp.map(p => p.y2)),
  });
}

function ov(a, b, tol = 2) {
  return (a.x1 + tol < b.x2) && (a.x2 - tol > b.x1) && (a.y1 + tol < b.y2) && (a.y2 - tol > b.y1);
}

const compOverlaps = [];
for (let i = 0; i < compBoxes.length; i++) {
  for (let j = i + 1; j < compBoxes.length; j++) {
    if (ov(compBoxes[i], compBoxes[j], 2)) {
      compOverlaps.push([compBoxes[i].des, compBoxes[j].des]);
    }
  }
}

// 4. 丝印体检（AlignMode=3 为左中对齐，兼容各 AlignMode）
function textBox(x, y, str, hMil, rot, align) {
  let cw = 0;
  for (const ch of String(str || '')) cw += ch.charCodeAt(0) > 127 ? 1.05 : 0.66;
  const w = Math.max(hMil * 0.7, cw * hMil);
  let dx1 = 0, dx2 = w, dy1 = 0, dy2 = hMil;
  if (align === 4 || align === 1 || align === 7) { dx1 = -w / 2; dx2 = w / 2; }
  else if (align === 2 || align === 5 || align === 8) { dx1 = -w; dx2 = 0; }
  if (align === 3 || align === 4 || align === 5) { dy1 = -hMil / 2; dy2 = hMil / 2; }
  else if (align === 6 || align === 7 || align === 8) { dy1 = -hMil; dy2 = 0; }
  const rad = (rot || 0) * Math.PI / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const pts = [[dx1, dy1], [dx2, dy1], [dx2, dy2], [dx1, dy2]].map(([px, py]) => [x + px * cos - py * sin, y + px * sin + py * cos]);
  return { x1: Math.min(...pts.map(p => p[0])), x2: Math.max(...pts.map(p => p[0])), y1: Math.min(...pts.map(p => p[1])), y2: Math.max(...pts.map(p => p[1])) };
}

const silks = [];
const smallFonts = [];
const hiddenDesigs = [];
for (const a of attrs) {
  if (a.getState_Key() === 'Designator' && !a.getState_ValueVisible()) { hiddenDesigs.push(a.getState_Value()); continue; }
  if (!a.getState_ValueVisible()) continue;
  const layer = a.getState_Layer();
  if (layer !== 3 && layer !== 4) continue;
  const val = a.getState_Value();
  const h = a.getState_FontSize(), lw = a.getState_LineWidth();
  const hMm = +(h * 0.0254).toFixed(2), lwMm = +(lw * 0.0254).toFixed(2);
  if (hMm < 0.80 || lwMm < 0.14) smallFonts.push({ text: val, hMm, lwMm });
  silks.push({ text: val, layer: layer === 3 ? 'Top' : 'Bot', box: textBox(a.getState_X(), a.getState_Y(), val, h, a.getState_Rotation(), a.getState_AlignMode()) });
}
for (const t of freeTexts) {
  const layer = t.getState_Layer();
  if (layer !== 3 && layer !== 4) continue;
  const val = t.getState_Text(), h = t.getState_FontSize(), lw = t.getState_LineWidth();
  const hMm = +(h * 0.0254).toFixed(2), lwMm = +(lw * 0.0254).toFixed(2);
  if (hMm < 0.80 || lwMm < 0.14) smallFonts.push({ text: val, hMm, lwMm });
  silks.push({ text: val, layer: layer === 3 ? 'Top' : 'Bot', box: textBox(t.getState_X(), t.getState_Y(), val, h, t.getState_Rotation(), t.getState_AlignMode ? t.getState_AlignMode() : 0) });
}

const hitPads = [], textOverlaps = [];
for (let i = 0; i < silks.length; i++) {
  const s = silks[i];
  if (s.layer === 'Top') {
    for (const pb of padBoxes) {
      if (ov(s.box, pb, 2)) { hitPads.push(s.text); break; }
    }
  }
  for (let j = i + 1; j < silks.length; j++) {
    if (s.layer === silks[j].layer && ov(s.box, silks[j].box, 2)) {
      textOverlaps.push([s.text, silks[j].text]);
    }
  }
}

return {
  summary: {
    components: comps.length,
    pads: pads.length,
    tracks: lines.length,
    vias: vias.length,
    gndVias: viaByNet['GND'] || 0,
    drcErrorGroups: Array.isArray(drc) ? drc.length : drc,
  },
  drcSummary: Array.isArray(drc) ? drc.map(g => ({ name: g.name, count: g.count })) : drc,
  widthCheck: { sub6milCount: sub6mil.length, thinKeySegmentsCount: thinKeySegments.length, thinKeySegments: thinKeySegments.slice(0, 20) },
  viaCheck: { highViaSignals },
  courtyardCheck: { compOverlapsCount: compOverlaps.length, compOverlaps: compOverlaps.slice(0, 15) },
  silkCheck: {
    totalVisible: silks.length,
    hiddenDesigs,
    smallFonts,
    hitPadsCount: hitPads.length,
    hitPads: hitPads.slice(0, 20),
    textOverlapsCount: textOverlaps.length,
    textOverlaps: textOverlaps.slice(0, 20),
  },
};
