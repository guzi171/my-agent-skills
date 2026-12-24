// 嘉立创 EDA Pro 0 碰撞几何安全加粗脚本模板
// 原理：先纯几何秒算目标导线到所有非同网导线/过孔的最小边缘距，再按安全余量一次性加粗、重灌 1 次双面铜皮并跑 DRC 验证，避免循环重灌超时。
// 使用前按需修改 TARGET_NETS 与 MIN_CLEARANCE_MIL（应略大于当前 DRC 间距规则）。

const TARGET_NETS = {
  'VIN_24V': 32,   // 目标线宽（mil），32 mil ≈ 0.81 mm
  '+12V': 24,      // 24 mil ≈ 0.61 mm
  '+5V': 20,       // 20 mil ≈ 0.51 mm
  'EXC+': 20,
  'EXC-': 20,
  'EXC_3V': 16,    // 16 mil ≈ 0.41 mm
};
const MIN_CLEARANCE_MIL = 8.2; // 保守安全间距（mil），适配 6~8 mil DRC 规则
const DRY_RUN = true;          // 首次建议 true 预览，确认无误改为 false 落盘

const lines = await eda.pcb_PrimitiveLine.getAll();
const vias = await eda.pcb_PrimitiveVia.getAll();

function ptSegDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
function segSegDist(a1, a2, b1, b2) {
  return Math.min(
    ptSegDist(a1[0], a1[1], b1[0], b1[1], b2[0], b2[1]),
    ptSegDist(a2[0], a2[1], b1[0], b1[1], b2[0], b2[1]),
    ptSegDist(b1[0], b1[1], a1[0], a1[1], a2[0], a2[1]),
    ptSegDist(b2[0], b2[1], a1[0], a1[1], a2[0], a2[1])
  );
}

const planned = [];
for (const seg of lines) {
  const net = seg.getState_Net ? seg.getState_Net() : '';
  const wantMil = TARGET_NETS[net];
  if (!wantMil) continue;
  const curMil = seg.getState_LineWidth();
  if (curMil >= wantMil - 0.1) continue;
  const layer = seg.getState_Layer();
  const a1 = [seg.getState_StartX(), seg.getState_StartY()];
  const a2 = [seg.getState_EndX(), seg.getState_EndY()];

  let minEdge = 9999;
  for (const o of lines) {
    if (o.getState_Layer() !== layer || o.getState_Net() === net) continue;
    const d = segSegDist(a1, a2, [o.getState_StartX(), o.getState_StartY()], [o.getState_EndX(), o.getState_EndY()]) - o.getState_LineWidth() / 2;
    if (d < minEdge) minEdge = d;
  }
  for (const v of vias) {
    if (v.getState_Net() === net) continue;
    const d = ptSegDist(v.getState_X(), v.getState_Y(), a1[0], a1[1], a2[0], a2[1]) - v.getState_Diameter() / 2;
    if (d < minEdge) minEdge = d;
  }
  const safeMil = Math.min(wantMil, Math.floor(2 * (minEdge - MIN_CLEARANCE_MIL)));
  if (safeMil > curMil + 0.5) {
    planned.push({ id: seg.getState_PrimitiveId(), net, fromMil: +curMil.toFixed(2), toMil: safeMil });
  }
}

if (!DRY_RUN && planned.length > 0) {
  for (const p of planned) {
    await eda.pcb_PrimitiveLine.modify(p.id, { lineWidth: p.toMil });
  }
  await eda.pcb_PrimitivePour.rebuildAllCopperRegions();
  const drc = await eda.pcb_Drc.check(false, true, true);
  if (Array.isArray(drc) && drc.length > 0) {
    // 若触发任何冲突，回退冲突线段并重灌一次保 0 错误
    const s = JSON.stringify(drc);
    for (const p of planned) {
      if (s.includes(p.id)) await eda.pcb_PrimitiveLine.modify(p.id, { lineWidth: p.fromMil });
    }
    await eda.pcb_PrimitivePour.rebuildAllCopperRegions();
  }
  const finalDrc = await eda.pcb_Drc.check(false, true, true);
  return { dryRun: false, updated: planned.length, finalDrcCount: Array.isArray(finalDrc) ? finalDrc.length : finalDrc, planned: planned.slice(0, 30) };
}

return { dryRun: true, candidates: planned.length, planned: planned.slice(0, 30) };
