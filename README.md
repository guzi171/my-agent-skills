# My Agent Skills

个人沉淀的 AI Agent 技能集合（适用于 Antigravity / Codex / Claude Code 等支持 `SKILL.md` 规范的工具），按领域分目录维护。

## 目录结构

```text
my-agent-skills/
├─ install-skills.ps1                 # Windows 一键同步安装到各 Agent 全局目录
├─ memory/                            # 记忆与会话接续类 Skills
│  ├─ codex-project-memory/           # 单项目 .project-memory/ 长期记忆管理
│  ├─ cross-pc-shared-memory/         # 公司 ⇄ 家里 OneDrive 跨机共享记忆
│  └─ session-handoff/                # 跨 Agent（Codex ↔ ZCode）本地会话接续
└─ jlc-pcb-workflow/                  # 嘉立创 EDA Pro PCB 体检、精修与 3D 铝壳工作流
   ├─ SKILL.md                        # 第一性原理分工、V4 API 避坑与 3D 壳体开孔指南
   └─ scripts/
      ├─ audit_pcb.js                 # 全板线宽/丝印/外框/过孔/DRC 一键体检
      ├─ widen_safe.js                # 几何边距 + 重灌铜皮 + DRC 0 碰撞安全加粗模板
      ├─ export_release.js            # 同步网表 + DRC 验零 + 一键出 Gerber/STEP/BOM/iBOM
      └─ step_to_green.ps1            # CLI 导出米黄 STEP 基板一键转标准阻焊绿油色
```

## 快速安装（Windows PowerShell）

```powershell
git clone git@github.com:guzi171/my-agent-skills.git
cd my-agent-skills
.\install-skills.ps1
```

脚本会自动将仓库内全部 Skills 同步安装至：
- `%USERPROFILE%\.agents\skills\`
- `%USERPROFILE%\.codex\skills\`
- `%USERPROFILE%\.gemini\config\skills\`

## 精简全局提示词建议

全局规则（如 `GEMINI.md`）保持轻量，只留高频铁律和 Skill 路由索引，具体操作步骤按需从对应 `SKILL.md` 加载。
