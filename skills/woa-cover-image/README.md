# woa-cover-image

基于本地 Qwen 接口生成文章封面图的技能（MVP）。

## 启动方式

```bash
npx -y bun .agents/skills/woa-cover-image/scripts/main.ts [input-or-options]
```

## 输入方式（二选一）

- 方式 1：传文章文件路径（位置参数）
- 方式 2：传直接内容 `--content "..."`

> 至少提供一种输入，否则会报错。

## 参数说明

### 内容与输出

- `--content <text>`：直接输入文章内容
- `--image <path>`：输出图片路径（默认输出到 `Resources/Attachments/cover-image/<slug>/cover.png`，若配置 `default_output_dir` 会按偏好规则输出）

### 5D 维度参数

- `--type <name>`：`hero` / `conceptual` / `typography` / `metaphor` / `scene` / `minimal`
- `--palette <name>`：`warm` / `elegant` / `cool` / `dark` / `earth` / `vivid` / `pastel` / `mono` / `retro`
- `--rendering <name>`：`flat-vector` / `hand-drawn` / `painterly` / `digital` / `pixel` / `chalk`
- `--text <level>`：`none` / `title-only` / `title-subtitle` / `text-rich`
- `--mood <level>`：`subtle` / `balanced` / `bold`

### 便捷参数

- `--style <name>`：风格预设（会展开为 `palette + rendering`）
- `--no-title`：等价于 `--text none`
- `--quick`：兼容参数（MVP 默认即为缺失维度自动选择）

自动策略补充：

- 对技术/观点类文章，默认自动选择 `text=none`（尽量无字封面）。
- 若需要文字，请显式传 `--text title-only` 或其他文本级别。

### 画幅与语言

- `--aspect <ratio>`：`16:9`（默认）/ `2.35:1` / `4:3` / `3:2` / `1:1` / `3:4`
- `--lang <code>`：`auto`（默认）/ `zh` / `en` / `ja` 等

## 常用示例

```bash
# 1) 从 Markdown 文章生成（默认参数）
npx -y bun .agents/skills/woa-cover-image/scripts/main.ts Articles/example.md

# 2) 指定完整 5D 参数
npx -y bun .agents/skills/woa-cover-image/scripts/main.ts Articles/example.md \
  --type conceptual --palette cool --rendering digital --text title-only --mood balanced

# 3) 使用预设 + 指定画幅
npx -y bun .agents/skills/woa-cover-image/scripts/main.ts Articles/example.md \
  --style blueprint --aspect 2.35:1

# 4) 直接内容输入 + 输出到指定路径
npx -y bun .agents/skills/woa-cover-image/scripts/main.ts \
  --content "AI 时代我们还能深度思考吗" \
  --quick --image /tmp/cover.png
```

## 本地接口要求

脚本固定调用：

- `POST http://localhost:5678/webhook/qwen_image_2512`
- JSON body: `{ "prompt": string, "width": number, "height": number }`
- 接口返回：PNG 二进制

请求失败会自动重试 1 次。

## Prompt 策略

- 提示词主语言为中文。
- 提示词结构参考 Qwen 官方文生图指南：主体 + 场景 + 风格，并补充镜头语言、氛围词、细节修饰。
- 封面任务会额外强调：文字排版清晰、缩略图可读、图文混排稳定。

## 偏好配置（可选）

按优先级读取：

1. `.baoyu-skills/woa-cover-image/EXTEND.md`
2. `$HOME/.baoyu-skills/woa-cover-image/EXTEND.md`

支持键：`quick_mode`、`preferred_type`、`preferred_palette`、`preferred_rendering`、`preferred_text`、`preferred_mood`、`default_aspect`、`default_output_dir`、`language`。
