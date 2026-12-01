/**
 * 浏览器网页游戏注册表（RPG Maker MV/MZ 本身就是 HTML5 引擎、Twine/SugarCube 纯网页游戏，
 * 都是 www/ 目录静态托管 + iframe 嵌入，见 RpgGameBody）。
 * 加新游戏：data/games/<id>/ 放 www/ 目录（可选 preview.png 卡片预览图）+ 本表加一项。
 * ⚠️ 存档走 localStorage 键前缀收集：RPG Maker 同源多款会互相覆盖，复制后必须给 www/js/rpg_managers.js
 *    的 StorageManager.webStorageKey 打上游戏专属前缀补丁（如 'RPG ' → 'DL_RPG '），savePrefixes 与之一致；
 *    Twine/SugarCube 键前缀 = slugify(故事名)（Config.saves.id 默认取 Story.domId），mod 散装的
 *    localStorage 设置键也要一并列入。
 */
export interface RpgGame {
  /** URL 与云端存档标识（game_saves.game） */
  id: string;
  title: string;
  orig: string;
  desc: string;
  tags: string[];
  /** 游戏存档的 localStorage 键前缀列表（云同步打包时 startsWith 任一前缀即收集） */
  savePrefixes: string[];
  /** www/ 内入口文件 */
  entry: string;
  footer: string;
  /** 卡片与详情页角标（引擎家族，缺省「RPG Maker · Browser」） */
  badge?: string;
  /** 舞台宽高比（CSS aspect-ratio 值，缺省 816/624 即 RPG Maker MV 分辨率） */
  aspect?: string;
}

export const RPG_GAMES: RpgGame[] = [
  {
    id: "daily-lives",
    title: "乡间日常",
    orig: "Daily Lives of My Countryside · RPG Maker MV",
    desc: "RPG Maker MV 田园生活题材作 —— 经营乡间日常、与邻里互动推进剧情，中文版即点即玩，进度自动云同步。",
    tags: ["RPG Maker", "田园生活", "账号存档"],
    savePrefixes: ["DL_RPG"],
    entry: "index.html",
    footer: "首次加载约 1.9GB · 按需流式",
  },
  {
    id: "dol",
    title: "堕落学位",
    orig: "Degrees of Lewdity 0.5.10.12 · Twine/SugarCube（Lyra mod + 美化包）",
    desc: "Twine 文字生活模拟巨作 —— 小镇孤儿的求生日常：学业与打工、遭遇与反抗，属性系统深度联动剧情，全事件美术包，进度自动云同步。",
    tags: ["Twine", "文字冒险", "生活模拟", "账号存档"],
    // SugarCube 档位键 = slugify("Degrees of Lewdity")（Config.saves.id=Story.domId）；其余为 mod 散装键。
    // weather/time 是运行时缓存（且键名过于通用）刻意不收；idb-settings 为图片缓存设置，随档无害
    savePrefixes: ["degrees-of-lewdity.", "dol", "worldCorruption", "gwylanTalk", "hopelessCycle", "verifiedAge", "idb-settings"],
    entry: "index.html",
    footer: "首次加载约 153MB · 图片按需流式",
    badge: "Twine · Browser",
    aspect: "16 / 9",
  },
];

export function getRpgGame(id: string | undefined): RpgGame | undefined {
  return RPG_GAMES.find((g) => g.id === id);
}
