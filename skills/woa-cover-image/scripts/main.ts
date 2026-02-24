#!/usr/bin/env bun
import { mkdir, readFile, writeFile, copyFile, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { existsSync } from "node:fs";

type TypeName = "hero" | "conceptual" | "typography" | "metaphor" | "scene" | "minimal";
type PaletteName = "warm" | "elegant" | "cool" | "dark" | "earth" | "vivid" | "pastel" | "mono" | "retro";
type RenderingName = "flat-vector" | "hand-drawn" | "painterly" | "digital" | "pixel" | "chalk";
type TextName = "none" | "title-only" | "title-subtitle" | "text-rich";
type MoodName = "subtle" | "balanced" | "bold";

type ExtendPrefs = {
  quick_mode?: boolean;
  preferred_type?: string;
  preferred_palette?: string;
  preferred_rendering?: string;
  preferred_text?: string;
  preferred_mood?: string;
  default_aspect?: string;
  default_output_dir?: string;
  language?: string;
};

type Args = {
  input?: string;
  content?: string;
  type?: string;
  palette?: string;
  rendering?: string;
  style?: string;
  text?: string;
  mood?: string;
  aspect?: string;
  lang?: string;
  noTitle?: boolean;
  quick?: boolean;
  image?: string;
};

const ENDPOINT = "http://localhost:5678/webhook/qwen_image_2512";

const STYLE_PRESETS: Record<string, { palette: PaletteName; rendering: RenderingName }> = {
  elegant: { palette: "elegant", rendering: "hand-drawn" },
  blueprint: { palette: "cool", rendering: "digital" },
  chalkboard: { palette: "dark", rendering: "chalk" },
  "dark-atmospheric": { palette: "dark", rendering: "digital" },
  "editorial-infographic": { palette: "cool", rendering: "digital" },
  "fantasy-animation": { palette: "pastel", rendering: "painterly" },
  "flat-doodle": { palette: "pastel", rendering: "flat-vector" },
  "intuition-machine": { palette: "retro", rendering: "digital" },
  minimal: { palette: "mono", rendering: "flat-vector" },
  nature: { palette: "earth", rendering: "hand-drawn" },
  notion: { palette: "mono", rendering: "digital" },
  "pixel-art": { palette: "vivid", rendering: "pixel" },
  playful: { palette: "pastel", rendering: "hand-drawn" },
  retro: { palette: "retro", rendering: "digital" },
  "sketch-notes": { palette: "warm", rendering: "hand-drawn" },
  "vector-illustration": { palette: "retro", rendering: "flat-vector" },
  vintage: { palette: "retro", rendering: "hand-drawn" },
  warm: { palette: "warm", rendering: "hand-drawn" },
  watercolor: { palette: "earth", rendering: "painterly" }
};

const ASPECT_MAP: Record<string, { width: number; height: number }> = {
  "16:9": { width: 1536, height: 864 },
  "2.35:1": { width: 1920, height: 816 },
  "4:3": { width: 1366, height: 1024 },
  "3:2": { width: 1536, height: 1024 },
  "1:1": { width: 1024, height: 1024 },
  "3:4": { width: 1024, height: 1366 }
};

const TYPES = new Set(["hero", "conceptual", "typography", "metaphor", "scene", "minimal"]);
const PALETTES = new Set(["warm", "elegant", "cool", "dark", "earth", "vivid", "pastel", "mono", "retro"]);
const RENDERINGS = new Set(["flat-vector", "hand-drawn", "painterly", "digital", "pixel", "chalk"]);
const TEXTS = new Set(["none", "title-only", "title-subtitle", "text-rich"]);
const MOODS = new Set(["subtle", "balanced", "bold"]);

function parseArgs(argv: string[]): Args {
  const args: Args = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith("--")) {
      positional.push(token);
      continue;
    }
    const key = token.slice(2);
    if (key === "quick") {
      args.quick = true;
      continue;
    }
    if (key === "no-title") {
      args.noTitle = true;
      continue;
    }
    const value = argv[i + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for --${key}`);
    }
    i += 1;
    if (key === "type") args.type = value;
    else if (key === "palette") args.palette = value;
    else if (key === "rendering") args.rendering = value;
    else if (key === "style") args.style = value;
    else if (key === "text") args.text = value;
    else if (key === "mood") args.mood = value;
    else if (key === "aspect") args.aspect = value;
    else if (key === "lang") args.lang = value;
    else if (key === "content") args.content = value;
    else if (key === "image") args.image = value;
    else throw new Error(`Unknown option --${key}`);
  }
  if (positional.length > 0) args.input = positional.join(" ");
  return args;
}

function normalizeText(input: string): string {
  return input.replace(/\r\n/g, "\n").trim();
}

function parseBool(value: string): boolean | undefined {
  const v = value.trim().toLowerCase();
  if (["true", "yes", "on", "1"].includes(v)) return true;
  if (["false", "no", "off", "0"].includes(v)) return false;
  return undefined;
}

function parseExtendMarkdown(content: string): ExtendPrefs {
  const prefs: ExtendPrefs = {};
  const lines = content.split("\n");
  for (const line of lines) {
    const match = line.match(/^\s*([a-zA-Z_][a-zA-Z0-9_-]*)\s*:\s*(.+?)\s*$/);
    if (!match) continue;
    const key = match[1];
    const raw = match[2].replace(/^['"]|['"]$/g, "");
    if (key === "quick_mode") prefs.quick_mode = parseBool(raw);
    else if (key === "preferred_type") prefs.preferred_type = raw;
    else if (key === "preferred_palette") prefs.preferred_palette = raw;
    else if (key === "preferred_rendering") prefs.preferred_rendering = raw;
    else if (key === "preferred_text") prefs.preferred_text = raw;
    else if (key === "preferred_mood") prefs.preferred_mood = raw;
    else if (key === "default_aspect") prefs.default_aspect = raw;
    else if (key === "default_output_dir") prefs.default_output_dir = raw;
    else if (key === "language") prefs.language = raw;
  }
  return prefs;
}

async function loadPrefs(cwd: string): Promise<{ prefs: ExtendPrefs; source: string }> {
  const projectPath = join(cwd, ".baoyu-skills", "woa-cover-image", "EXTEND.md");
  const userPath = join(process.env.HOME || "", ".baoyu-skills", "woa-cover-image", "EXTEND.md");
  const source = existsSync(projectPath) ? projectPath : existsSync(userPath) ? userPath : "";
  if (!source) return { prefs: {}, source: "defaults" };
  const text = await readFile(source, "utf8");
  return { prefs: parseExtendMarkdown(text), source };
}

function detectLanguage(text: string): string {
  if (/[\u4e00-\u9fff]/.test(text)) return "zh";
  if (/[\u3040-\u30ff]/.test(text)) return "ja";
  return "en";
}

function extractTitle(content: string, fallbackLang: string): string {
  const heading = content.match(/^#\s+(.+)$/m);
  if (heading) return heading[1].trim();
  const firstLine = content.split("\n").map((l) => l.trim()).find((l) => l.length > 0);
  if (firstLine && firstLine.length <= 80) return firstLine;
  if (fallbackLang === "zh") return "未命名文章封面";
  return "Untitled Article Cover";
}

function extractSummary(content: string): string {
  const cleaned = content
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  const joined = cleaned.join(" ").replace(/\s+/g, " ");
  if (!joined) return "";
  return joined.slice(0, 240);
}

function extractKeywords(content: string): string[] {
  const english = content.toLowerCase().match(/[a-z][a-z-]{2,}/g) || [];
  const chinese = content.match(/[\u4e00-\u9fff]{2,}/g) || [];
  const stop = new Set(["this", "that", "with", "from", "have", "will", "about", "article", "cover", "image", "生成", "文章", "我们", "可以", "一个", "这个"]);
  const count = new Map<string, number>();
  for (const token of [...english, ...chinese]) {
    if (stop.has(token)) continue;
    count.set(token, (count.get(token) || 0) + 1);
  }
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([k]) => k);
}

function compactTitleForCover(title: string): string {
  const clean = title.replace(/[#*`"'“”‘’]/g, "").trim();
  const parts = clean.split(/[：:，,。！？?!.]/).map((p) => p.trim()).filter(Boolean);
  const picked = parts.length >= 2 ? `${parts[0]} ${parts[1]}` : (parts[0] || clean);
  if (picked.length <= 18) return picked;
  return picked.slice(0, 18).trim();
}

function inferVisualMetaphor(title: string, keywords: string[]): string {
  const text = `${title} ${keywords.join(" ")}`;
  const hasBuild = /建造|builder|构建|系统|开发|工程|code|api|architecture/i.test(text);
  const hasThink = /思考|think|认知|深度|学习|理解|brain/i.test(text);
  const hasAI = /ai|人工智能|模型|copilot|claude/i.test(text);
  if (hasBuild && hasThink) {
    return "左右对照隐喻：左侧为建造符号（模块、齿轮、代码括号），右侧为思考符号（抽象大脑、书页、光晕）";
  }
  if (hasAI) {
    return "人机协作隐喻：抽象电路与思维流线交汇，形成单一视觉焦点";
  }
  return "单焦点概念隐喻：以一个核心符号表达文章主旨，避免元素堆叠";
}

function compactSummaryForPrompt(summary: string): string {
  const clean = summary.replace(/\s+/g, " ").trim();
  if (!clean) return "无";
  if (clean.length <= 70) return clean;
  return `${clean.slice(0, 70).trim()}…`;
}

function chooseByKeywords<T extends string>(text: string, groups: Array<{ keywords: string[]; value: T }>, fallback: T): T {
  const lower = text.toLowerCase();
  let best: { value: T; score: number } = { value: fallback, score: -1 };
  for (const group of groups) {
    let score = 0;
    for (const keyword of group.keywords) {
      if (lower.includes(keyword)) score += 1;
    }
    if (score > best.score) best = { value: group.value, score };
  }
  return best.score <= 0 ? fallback : best.value;
}

function autoType(content: string): TypeName {
  return chooseByKeywords<TypeName>(
    content,
    [
      { keywords: ["launch", "announcement", "release", "product"], value: "hero" },
      { keywords: ["architecture", "framework", "system", "api", "technical", "模型", "架构"], value: "conceptual" },
      { keywords: ["quote", "opinion", "insight", "观点", "思考"], value: "typography" },
      { keywords: ["philosophy", "growth", "reflection", "哲学", "成长"], value: "metaphor" },
      { keywords: ["story", "journey", "lifestyle", "travel", "故事"], value: "scene" },
      { keywords: ["focus", "essential", "simple", "极简"], value: "minimal" }
    ],
    "conceptual"
  );
}

function autoPalette(content: string): PaletteName {
  return chooseByKeywords<PaletteName>(
    content,
    [
      { keywords: ["emotion", "lifestyle", "human", "个人", "生活"], value: "warm" },
      { keywords: ["business", "professional", "leadership", "商业"], value: "elegant" },
      { keywords: ["architecture", "system", "api", "technical", "code", "技术", "工程"], value: "cool" },
      { keywords: ["cinematic", "dark", "entertainment", "暗色"], value: "dark" },
      { keywords: ["nature", "wellness", "eco", "自然"], value: "earth" },
      { keywords: ["launch", "promotion", "event", "gaming", "发布"], value: "vivid" },
      { keywords: ["fantasy", "children", "creative", "童话"], value: "pastel" },
      { keywords: ["focus", "essential", "simple", "极简"], value: "mono" },
      { keywords: ["history", "vintage", "retro", "历史"], value: "retro" }
    ],
    "cool"
  );
}

function autoRendering(content: string): RenderingName {
  return chooseByKeywords<RenderingName>(
    content,
    [
      { keywords: ["modern", "tech", "icon", "infographic", "技术"], value: "flat-vector" },
      { keywords: ["sketch", "note", "doodle", "手绘"], value: "hand-drawn" },
      { keywords: ["watercolor", "dreamy", "creative", "水彩"], value: "painterly" },
      { keywords: ["dashboard", "saas", "corporate", "数据"], value: "digital" },
      { keywords: ["gaming", "retro", "8-bit", "像素"], value: "pixel" },
      { keywords: ["education", "tutorial", "classroom", "教学"], value: "chalk" }
    ],
    "digital"
  );
}

function autoText(content: string): TextName {
  const policyText = content.toLowerCase();
  if (/(技术|观点|思考|架构|系统|工程|开发|api|opinion|thinking|architecture|system|builder)/i.test(policyText)) {
    return "none";
  }

  return chooseByKeywords<TextName>(
    content,
    [
      { keywords: ["visual-only", "photography", "abstract"], value: "none" },
      { keywords: ["series", "tutorial", "技术", "教程"], value: "title-subtitle" },
      { keywords: ["announcement", "features", "infographic", "要点"], value: "text-rich" },
      { keywords: ["article", "blog", "文章"], value: "title-only" }
    ],
    "title-only"
  );
}

function autoMood(content: string): MoodName {
  return chooseByKeywords<MoodName>(
    content,
    [
      { keywords: ["professional", "corporate", "academic", "专业"], value: "subtle" },
      { keywords: ["launch", "promotion", "event", "gaming", "发布"], value: "bold" },
      { keywords: ["general", "educational", "blog", "documentation", "教程"], value: "balanced" }
    ],
    "balanced"
  );
}

function toSlug(input: string): string {
  const ascii = input
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
  if (ascii) return ascii.slice(0, 48);
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  return `cover-${stamp}`;
}

function validateEnum(value: string, set: Set<string>, label: string): void {
  if (!set.has(value)) {
    throw new Error(`Invalid ${label}: ${value}`);
  }
}

function ensureAspect(aspect: string): { width: number; height: number } {
  const entry = ASPECT_MAP[aspect];
  if (!entry) throw new Error(`Invalid aspect: ${aspect}`);
  return { width: entry.width % 2 === 0 ? entry.width : entry.width + 1, height: entry.height % 2 === 0 ? entry.height : entry.height + 1 };
}

function buildPrompt(data: {
  title: string;
  summary: string;
  keywords: string[];
  type: string;
  palette: string;
  rendering: string;
  text: string;
  mood: string;
  aspect: string;
  lang: string;
}): string {
  const compactSummary = compactSummaryForPrompt(data.summary);
  const topKeywords = data.keywords.slice(0, 5);
  const textRule =
    data.text === "none"
      ? "不添加任何文字元素，仅保留纯视觉封面。"
      : data.text === "title-only"
        ? `仅添加主标题：${data.title}`
        : data.text === "title-subtitle"
          ? `添加主标题：${data.title}；并添加一行简短副标题（由摘要提炼）。`
          : `添加主标题：${data.title}；副标题（摘要提炼）；并添加 2-4 个关键词标签。`;

  const shot = data.type === "hero" ? "中近景" : data.type === "scene" ? "中景" : data.type === "minimal" ? "特写" : "中景";
  const angle = data.type === "metaphor" ? "平视略仰视" : "平视";
  const lens = data.rendering === "digital" ? "标准镜头" : data.rendering === "pixel" ? "中景构图" : "标准镜头";
  const lighting =
    data.mood === "bold"
      ? "高对比氛围光"
      : data.mood === "subtle"
        ? "柔和自然光"
        : "均衡自然光";

  return [
    "# 内容上下文",
    `标题：${data.title}`,
    `摘要：${compactSummary}`,
    `关键词：${topKeywords.join("、") || "无"}`,
    "",
    "# 五维设置",
    `类型：${data.type}`,
    `配色：${data.palette}`,
    `渲染：${data.rendering}`,
    `文字密度：${data.text}`,
    `氛围强度：${data.mood}`,
    `画幅比例：${data.aspect}`,
    `语言：${data.lang}`,
    "",
    "# 提示词公式（主体+场景+风格+镜头+氛围+细节）",
    `主体：围绕“${data.title}”的核心隐喻视觉主体`,
    "场景：科技/思考/建造主题的抽象或具象场景，避免堆砌元素",
    `风格：${data.rendering}，并符合 ${data.palette} 的色彩倾向`,
    `镜头语言：${shot}，${angle}，${lens}`,
    `光线与氛围：${lighting}`,
    "细节修饰：画面干净、层级清晰、细节真实、边缘清楚",
    "",
    "# 文本渲染要求",
    textRule,
    "文字排版要求：多行文本稳定、无乱码、无错别字、字重层次清晰、在缩略图下仍可读。",
    "",
    "# 负向约束",
    "避免：构图拥挤、主体不明确、低清晰度、过曝或过暗、文字扭曲、重复字符、拼写错误。"
  ].join("\n");
}

async function postImage(prompt: string, width: number, height: number): Promise<Uint8Array> {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, width, height })
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`API error ${res.status}: ${body.slice(0, 300)}`);
  }

  const ct = (res.headers.get("content-type") || "").toLowerCase();
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!ct.includes("image/png") && bytes.length < 64) {
    throw new Error("API response is not valid PNG content");
  }
  return bytes;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const cwd = process.cwd();
  const args = parseArgs(process.argv.slice(2));
  const { prefs, source: prefSource } = await loadPrefs(cwd);

  let sourceContent = "";
  let sourceFilePath = "";

  if (args.content) {
    sourceContent = normalizeText(args.content);
  } else if (args.input) {
    const maybePath = resolve(cwd, args.input);
    if (await fileExists(maybePath)) {
      sourceFilePath = maybePath;
      sourceContent = normalizeText(await readFile(maybePath, "utf8"));
    } else {
      sourceContent = normalizeText(args.input);
    }
  }

  if (!sourceContent) {
    throw new Error("No source content. Provide an article path or --content text.");
  }

  const lang = args.lang || prefs.language || detectLanguage(sourceContent);
  const title = extractTitle(sourceContent, lang);
  const summary = extractSummary(sourceContent);
  const keywords = extractKeywords(sourceContent);
  const slug = toSlug(title);

  const quick = args.quick ?? prefs.quick_mode ?? false;
  const style = args.style;
  const styleExpanded = style ? STYLE_PRESETS[style] : undefined;
  if (style && !styleExpanded) {
    throw new Error(`Invalid style: ${style}`);
  }

  const typeCandidate = args.type || prefs.preferred_type || "auto";
  const paletteCandidate = args.palette || styleExpanded?.palette || prefs.preferred_palette || "auto";
  const renderingCandidate = args.rendering || styleExpanded?.rendering || prefs.preferred_rendering || "auto";
  const textCandidate = args.noTitle ? "none" : args.text || prefs.preferred_text || "auto";
  const moodCandidate = args.mood || prefs.preferred_mood || "balanced";
  const aspect = args.aspect || prefs.default_aspect || "16:9";

  const typeValue = typeCandidate === "auto" ? autoType(sourceContent) : typeCandidate;
  const paletteValue = paletteCandidate === "auto" ? autoPalette(sourceContent) : paletteCandidate;
  const renderingValue = renderingCandidate === "auto" ? autoRendering(sourceContent) : renderingCandidate;
  const textValue = textCandidate === "auto" ? autoText(sourceContent) : textCandidate;
  const moodValue = moodCandidate === "auto" ? autoMood(sourceContent) : moodCandidate;

  validateEnum(typeValue, TYPES, "type");
  validateEnum(paletteValue, PALETTES, "palette");
  validateEnum(renderingValue, RENDERINGS, "rendering");
  validateEnum(textValue, TEXTS, "text");
  validateEnum(moodValue, MOODS, "mood");

  const outputMode = prefs.default_output_dir || "independent";
  const baseDir =
    args.image
      ? dirname(resolve(cwd, args.image))
      : outputMode === "same-dir" && sourceFilePath
        ? dirname(sourceFilePath)
        : outputMode === "imgs-subdir" && sourceFilePath
          ? join(dirname(sourceFilePath), "imgs")
          : join(cwd, "Resources", "Attachments", "cover-image", slug);

  await mkdir(baseDir, { recursive: true });
  await mkdir(join(baseDir, "prompts"), { recursive: true });

  const sourceOutputPath = join(baseDir, `source-${slug}.md`);
  const promptOutputPath = join(baseDir, "prompts", "cover.md");
  const imageOutputPath = args.image ? resolve(cwd, args.image) : join(baseDir, "cover.png");

  if (sourceFilePath && sourceFilePath !== sourceOutputPath) {
    await copyFile(sourceFilePath, sourceOutputPath).catch(async () => {
      await writeFile(sourceOutputPath, sourceContent, "utf8");
    });
  } else {
    await writeFile(sourceOutputPath, sourceContent, "utf8");
  }

  const promptDoc = buildPrompt({
    title,
    summary,
    keywords,
    type: typeValue,
    palette: paletteValue,
    rendering: renderingValue,
    text: textValue,
    mood: moodValue,
    aspect,
    lang
  });
  await writeFile(promptOutputPath, promptDoc, "utf8");

  const { width, height } = ensureAspect(aspect);
  const shortTitle = compactTitleForCover(title);
  const metaphor = inferVisualMetaphor(title, keywords);
  const textConstraint =
    textValue === "none"
      ? "禁止任何文字元素。"
      : textValue === "title-only"
        ? `仅允许 0-1 行短标题：${shortTitle}。除该标题外禁止出现任何其他文字；如排版冲突则不显示文字。`
        : textValue === "title-subtitle"
          ? `最多 2 行文字：标题“${shortTitle}”+ 1 行极短副标题（不超过 12 字）；其余文字一律禁止；排版冲突时只保留标题或不显示文字。`
          : "最多 3 行极简文字，优先保证画面设计感；禁止大段文字与密集排版。";

  const apiPrompt = [
    "请生成一张中文文章封面图（视觉优先、极简文本）。",
    `五维参数：类型=${typeValue}，配色=${paletteValue}，渲染=${renderingValue}，文字密度=${textValue}，氛围=${moodValue}，比例=${aspect}。`,
    `主题：${shortTitle}`,
    `视觉隐喻：${metaphor}`,
    "构图：单一主视觉 + 大留白，避免信息堆叠，缩略图仍有辨识度。",
    textConstraint,
    "负向约束：禁止长段文本、禁止重复字、禁止乱码、禁止画面拥挤、禁止低清晰度。"
  ]
    .filter(Boolean)
    .join("\n");

  let image: Uint8Array;
  let retried = false;
  try {
    image = await postImage(apiPrompt, width, height);
  } catch {
    retried = true;
    image = await postImage(apiPrompt, width, height);
  }

  await mkdir(dirname(imageOutputPath), { recursive: true });
  await writeFile(imageOutputPath, image);

  const report = {
    ok: true,
    prefSource,
    quick,
    endpoint: ENDPOINT,
    type: typeValue,
    palette: paletteValue,
    rendering: renderingValue,
    text: textValue,
    mood: moodValue,
    aspect,
    width,
    height,
    lang,
    retried,
    files: {
      source: sourceOutputPath,
      prompt: promptOutputPath,
      image: imageOutputPath
    }
  };
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: String(error?.message || error) }, null, 2));
  process.exit(1);
});
