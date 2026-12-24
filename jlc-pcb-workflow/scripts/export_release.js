// 嘉立创 EDA Pro 一键封板导出脚本（同步网表 + 验 DRC 归零 + 导出 Gerber/STEP/BOM/iBOM）
// 使用前请修改 OUT_DIR 与 PREFIX

const OUT_DIR = 'C:\\Temp\\JLC_Release';
const PREFIX = 'Board_V1';

// 1. 无弹窗同步原理图变更（清零纯元数据差异）
await eda.pcb_Document.importChanges(undefined, true);
await new Promise(r => setTimeout(r, 600));

// 2. 跑完整 DRC，若不为 0 则直接中止导出防止带错打板
const drc = await eda.pcb_Drc.check(false, true, true);
if (Array.isArray(drc) && drc.length > 0) {
  return { ok: false, reason: 'DRC_NOT_ZERO', drcCount: drc.length, drcSummary: drc.map(g => ({ name: g.name, count: g.count })) };
}

// 3. 保存当前 PCB
await eda.pcb_Document.save();

// 4. 导出 Gerber / 3D STEP / BOM / iBOM
const results = {};
const tasks = [
  { key: 'gerber', name: `Gerber_${PREFIX}.zip`, fn: () => eda.pcb_ManufactureData.getGerberFile(`Gerber_${PREFIX}.zip`) },
  { key: 'step', name: `3D_${PREFIX}.step`, fn: () => eda.pcb_ManufactureData.get3DFile(`3D_${PREFIX}.step`) },
  { key: 'bom', name: `BOM_${PREFIX}.xlsx`, fn: () => eda.pcb_ManufactureData.getBomFile(`BOM_${PREFIX}.xlsx`) },
  { key: 'ibom', name: `iBOM_${PREFIX}.html`, fn: () => eda.pcb_ManufactureData.getInteractiveBomFile(`iBOM_${PREFIX}.html`) },
];

for (const t of tasks) {
  const f = await t.fn();
  const fullPath = `${OUT_DIR}\\${t.name}`;
  const saved = f ? await eda.sys_FileSystem.saveFileToFileSystem(fullPath, f) : false;
  results[t.key] = { path: fullPath, size: f ? f.size : 0, saved };
}

return { ok: true, drcCount: 0, results };
