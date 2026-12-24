---
name: jlc-pcb-workflow
description: 嘉立创 EDA 专业版（EasyEDA Pro V4+）PCB 体检、零碰撞精修、网表同步、制板包导出与嘉立创 FA（ke.jlcfa.com）3D 铝合金外壳在线精准开孔工作流。适用于审校原理图/PCB、查线宽与丝印、唤醒孤铜与缝合地孔、清零 DRC、导出 Gerber/3D STEP（含绿油板色修正）及外壳 3D 装配开孔。
---

# 嘉立创 EDA Pro PCB 与 3D 铝合金外壳实战工作流

本 Skill 沉淀自真实量产打板闭环（参考 `easyeda/easyeda-api-skill`、`easyeda/easyeda-cli-skill`、`easyeda/eext-freerouting-intergration` 与实机 V4.1.140 API 实测）。

## 1. 第一性原理分工（核心铁律）

PCB 布局布线是带硬几何约束的连续二维求解问题；大语言模型擅长规则、拓扑、归因和写脚本，不擅长直接“盲算坐标”穿密线。务必遵循分层解耦：

1. **禁止盲挪盲拉**：移动任何元器件前，必须先计算全板器件**真实焊盘外框（Courtyard）**防重叠（嘉立创默认 DRC 不检器件外框碰撞）。
2. **大面积密集走线交专业引擎**：密集布线优先用人工拉骨干或导出 `.dsn` 交 **Freerouting**（`eext-freerouting-intergration`）推挤布线，严禁让 AI 凭空在密线区硬塞斜线或来回打多个过孔（普通信号线控制在 `0~2` 颗过孔）。
3. **电源与去耦铁律**：严守“电源干线 → 储能/去耦电容焊盘 → 芯片电源脚”拓扑，高频去耦电容紧贴对应电源脚；功率/激励/开关节点按载流阶梯加粗。
4. **任何改线/加粗/挪孔后必须真实重灌铜 + DRC 闭环**：
   - 必须调用 **`await eda.pcb_PrimitivePour.rebuildAllCopperRegions()`** 重灌双面覆铜；
   - 紧接着跑 **`await eda.pcb_Drc.check(false, true, true)`**，触发任何 1 处间距冲突立即自动退档或回滚，**绝不带错继续**。
5. **修改工程前先备份**：大幅改图前先备份 `.eprj2` 文件。

## 2. 嘉立创 Pro CLI 标准调用方式（Windows PowerShell 5.1）

嘉立创 Pro 客户端（如 `C:\Program Files\lceda-pro\lceda-pro.exe`）支持直接向运行中的用户窗口注入执行官方 `eda.*` API：

```powershell
# 1. 获取活跃会话 ID
$LC = "C:\Program Files\lceda-pro\lceda-pro.exe"
Start-Process $LC -ArgumentList "session","list" -NoNewWindow -Wait -RedirectStandardOutput "$env:TEMP\lc_sess.json"
Get-Content -Raw -Encoding UTF8 "$env:TEMP\lc_sess.json"

# 2. 执行脚本（必须用 Start-Process + -RedirectStandardOutput 避免 PowerShell 5.1 截断或中文乱码）
Start-Process $LC -ArgumentList "invoke","--session","<SESSION_ID>","--ext-uuid","eda","--code-file","C:/path/to/script.js","--timeout","30000" -NoNewWindow -Wait -RedirectStandardOutput "$env:TEMP\lc_out.json"
Get-Content -Raw -Encoding UTF8 "$env:TEMP\lc_out.json"
```

### 高频必知 API 避坑速查（V4.1.140 实测）

| 场景 | 正确 API | 常见踩坑 |
|---|---|---|
| 重灌双面覆铜 | `await eda.pcb_PrimitivePour.rebuildAllCopperRegions()` | 不要猜 `rePourAll()`（不存在） |
| 无弹窗导入变更（清零网表误报） | `await eda.pcb_Document.importChanges(undefined, true)` | 漏传第二个参数 `true` 只会弹确认框不执行 |
| 完整实时 DRC 检查 | `await eda.pcb_Drc.check(false, true, true)` | 传第 3 参数 `true` 才返回完整错误树 |
| 读取全板器件可见位号丝印 | `await eda.pcb_PrimitiveAttribute.getAll()` | `PrimitiveString` 只含自由文本，不含器件位号；`AlignMode=3` 为左中对齐 |
| 导出 Gerber / STEP / BOM / iBOM | `eda.pcb_ManufactureData.getGerberFile` / `get3DFile` / `getBomFile` / `getInteractiveBomFile` | 保存到本地用 `eda.sys_FileSystem.saveFileToFileSystem(path, file)` |
| 避免超时 | 几何边距先用纯 JS 计算，全流程只调 1~2 次 `rebuildAllCopperRegions()` | 循环里调 10+ 次重灌铜会触发 45s 超时 |

## 3. 内置可复用脚本（位于 `scripts/`）

| 脚本 | 用途 |
|---|---|
| `scripts/audit_pcb.js` | **一键全板体检**：统计全部网络线宽、定位关键电源/功率细颈段、检测 100% 器件位号与自由丝印的字号/线宽/朝向/压焊盘/压器件/叠字/铝壳卡槽越界、输出当前 DRC 状态 |
| `scripts/widen_safe.js` | **0 碰撞安全加粗模板**：先纯几何计算到最近非同网导线/过孔的边缘净距，按安全上限加粗后仅重灌 1 次双面铜皮并验证 `DRC = 0` |
| `scripts/export_release.js` | **一键封板出图**：核对无电气差异 → `importChanges(undefined, true)` → 验 `DRC = 0` → 导出 Gerber / STEP / BOM / iBOM |
| `scripts/step_to_green.ps1` | **STEP 基板改阻焊绿油色**：嘉立创 CLI 导出的 `.step` 默认将 FR-4 基板写成淡米黄色，本脚本流式将唯一基板 `COLOUR_RGB` 替换为标准嘉立创阻焊绿 `0.10,0.45,0.22`（不改任何几何尺寸） |

## 4. 嘉立创 FA 3D 铝合金外壳（`ke.jlcfa.com`）精准开孔规范

涉及嘉立创 FA 在线 3D 外壳装配与开孔时，优先通过 **`ego-browser`** 在独立 TaskSpace 中操作：

1. **先用 `step_to_green.ps1` 转绿板再导入**：导出的 `.step` 尺寸精准，上传并装入目标卡槽（如 `卡槽 1`），旋转对正后开启半透明模式核对元件限高（实测比纸面估算可靠）与卡槽退让（常规导轨留 `3.5 mm` 禁件、`3.8 mm` 退铜）。
2. **落孔防射线遮挡技巧**：在 3D 视图放孔时，不要直接点突出的 3D 金属接插件表面（会被 PCBA 挡住），先点端板上方无遮挡空白铝面激活落点，再在右侧属性栏精确输入 `水平间距 / 垂直间距 / 直径 / 外扩`。
3. **标尺方向必看图确认**：前盖板与后盖板的水平标尺零点方向会镜像翻转，每次切面放第 1 颗孔时必须看蓝线箭头确认起点，再套公式精准定位。
4. **接插件实用开孔经验**：
   - **DB9**：直接选用标准孔库 **`DB9 9`**（自带 D 口 + 左右螺孔），设 `开口外扩 = 0.3 mm`（装盖板时先拆下 DB9 六角螺柱，扣上铝盖板后再从外侧拧回锁紧）；
   - **3 mm 90° 弯插 LED**：按实际中心坐标（勿盲目假设等距！）开 `Φ3.40 mm` 圆孔；
   - **5.08 mm 插拔式凤凰端子（带固定耳）**：必须按**配套插头端面外廓**开窗（2P 带耳建议 `21.2 × 15.6 mm`，圆角 `R0.50`，底边齐平 PCB 顶面），切勿只按插座本体高度 `8.5 mm` 开窗导致插头顶壳插不进去。
5. **每完成一面立刻云端保存**：若后台 `Auto-saving` 撞车提示保存失败，等进度条结束再重存一次，亲眼确认出现 `保存成功` 与新版本号。

## 5. 打板前必核 5 项清单

- [ ] 全板实时 DRC 彻底 `0` 错误（`Clearance = 0`、`Connection = 0`、`Netlist = 0`）；
- [ ] 全板器件实体外框 `0` 重叠、关键丝印未侵入铝壳卡槽区且无压焊盘/叠字；
- [ ] 导出 Gerber ZIP 校验含完整 14 个制造与钻孔文件（GTL/GBL/GTO/GBO/GTS/GBS/GTP/GKO/DRL 等）；
- [ ] 若走 SMT 或直接按导出 BOM 采购，核对改过图面值的器件其底层 `Supplier Part / partId` 是否已同步更新；
- [ ] 3D 壳体已完成前/后盖板全孔透视核验并云端存盘，确认底耳是否需要追加固定安装孔。
