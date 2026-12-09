import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const posts = sqliteTable("posts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  slug: text("slug").notNull().unique(),
  excerpt: text("excerpt").notNull().default(""),
  content: text("content").notNull(),
  coverImage: text("cover_image"),
  tags: text("tags").notNull().default("[]"), // JSON array stored as text
  published: integer("published", { mode: "boolean" }).notNull().default(false),
  isPrivate: integer("is_private").notNull().default(0), // 隐私文章：仅具 NSFW 权限的登录账户可见（开关需打开）
  views: integer("views").notNull().default(0), // 浏览量：详情页每次渲染 +1
  createdAt: text("created_at")
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
});

export const comments = sqliteTable("comments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  postId: integer("post_id")
    .notNull()
    .references(() => posts.id, { onDelete: "cascade" }),
  parentId: integer("parent_id"), // 回复目标（仅一层：必须是顶层评论）
  author: text("author").notNull().default("匿名"),
  content: text("content").notNull(),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
});

export const likes = sqliteTable("likes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  postId: integer("post_id")
    .notNull()
    .unique()
    .references(() => posts.id, { onDelete: "cascade" }),
  count: integer("count").notNull().default(0),
});

export const profile = sqliteTable("profile", {
  id: integer("id").primaryKey().default(1),
  name: text("name").notNull().default("kaven"),
  bio: text("bio").notNull().default("前端开发者，热爱 Web 技术与开源。"),
  city: text("city").default(""),
  gender: text("gender").default(""),
  avatar: text("avatar").default(""), // base64 data URL
  github: text("github").default(""),
  website: text("website").default(""),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
});

/** 登录账户（多账户）：id=1 恒为超管 kavenyyds；canNsfw/canManage 由超管在账户管理页逐账户授予 */
export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  account: text("account").notNull().unique(), // 2~20 位小写字母开头的登录名
  passwordHash: text("password_hash").notNull(), // scrypt: "<salt hex>:<hash hex>"
  role: text("role").notNull().default("user"), // 'admin'（唯一超管）| 'user'
  canNsfw: integer("can_nsfw", { mode: "boolean" }).notNull().default(false), // 能否访问 NSFW 区
  canManage: integer("can_manage", { mode: "boolean" }).notNull().default(false), // 能否上传/编辑内容
  avatar: text("avatar").default(""), // 头像（base64 data URL，未启用则按账号首字母显示）
  tokenVersion: integer("token_version").notNull().default(1), // +1 即踢掉该账户全部会话
  createdAt: text("created_at")
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
});

/** 旧单管理员凭证表（已由 users 取代，保留仅作迁移溯源，代码不再读写） */
export const credentials = sqliteTable("credentials", {
  id: integer("id").primaryKey().default(1),
  passwordHash: text("password_hash").notNull(),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
});

/** 网页游戏云端存档：每用户每游戏一条，data 为 base64 的 .sol 文件字节（Flash SharedObject） */
export const gameSaves = sqliteTable("game_saves", {
  userId: integer("user_id").notNull(), // 单管理员体系恒为 credentials.id=1
  game: text("game").notNull(), // 游戏标识（如 kakutoumusume）
  data: text("data").notNull(), // base64(.sol)
  size: integer("size").notNull().default(0), // 解码后字节数，列表展示用
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
});

/** 内置小游戏公共十佳榜：所有访客可上榜（匿名填名字），每游戏只留前十（服务端插入后修剪） */
export const builtinScores = sqliteTable("builtin_scores", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  game: text("game").notNull(), // 内置游戏 id（tetris/snake/2048/pacman/mines）
  name: text("name").notNull(), // 展示名（≤12 字，匿名缺省）
  score: integer("score").notNull(), // 分数（mines 为用时秒，升序榜）
  createdAt: text("created_at")
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
});

/** 相册：分类型存放照片的相册，封面取 photos 中的第一张 */
export const galleries = sqliteTable("galleries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  category: text("category").notNull().default("other"), // 分类标识，见 lib/gallery-categories
  description: text("description").notNull().default(""),
  views: integer("views").notNull().default(0), // 浏览量：浏览页每次渲染 +1
  isPrivate: integer("is_private").notNull().default(0), // 隐私相册：仅登录可见
  sort: integer("sort").notNull().default(0),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
});

/** 相册点赞：每相册一行，原子累加（与文章 likes 同款并发方案） */
export const galleryLikes = sqliteTable("gallery_likes", {
  galleryId: integer("gallery_id")
    .primaryKey()
    .references(() => galleries.id, { onDelete: "cascade" }),
  count: integer("count").notNull().default(0),
});

/** 相册评论：盖楼回复（只做一层），随相册级联删除 */
export const galleryComments = sqliteTable("gallery_comments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  galleryId: integer("gallery_id")
    .notNull()
    .references(() => galleries.id, { onDelete: "cascade" }),
  parentId: integer("parent_id"), // 回复目标（仅一层：必须是顶层评论）
  author: text("author").notNull().default("匿名"),
  content: text("content").notNull(),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
});

/** 相册内的照片：路径指向 /uploads/ 下的图片，sort 顺序即浏览顺序 */
export const galleryPhotos = sqliteTable("gallery_photos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  galleryId: integer("gallery_id")
    .notNull()
    .references(() => galleries.id, { onDelete: "cascade" }),
  path: text("path").notNull(),
  sort: integer("sort").notNull().default(0),
});

/** 浏览历史（随账号走）：kind = post | gallery | game | video，ref_id 为 slug 或数字 id 字符串；(user_id,kind,ref_id) 唯一，重复浏览 upsert 置顶 */
export const browseHistory = sqliteTable("browse_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(), // 单管理员体系恒为 1
  kind: text("kind").notNull(),
  refId: text("ref_id").notNull(),
  title: text("title").notNull(),
  url: text("url").notNull(),
  viewedAt: text("viewed_at")
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
});

/** 视频：文件在 data/videos/，url 指向 /media/<文件名>；poster 为 /uploads/ 封面图（可空，空则播放器显示首帧） */
export const videos = sqliteTable("videos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  url: text("url").notNull(),
  poster: text("poster").notNull().default(""),
  isPrivate: integer("is_private").notNull().default(0), // 隐私视频：仅登录可见
  views: integer("views").notNull().default(0),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
});

/** 视频点赞：每视频一行，原子累加（与文章/相册同款并发方案） */
export const videoLikes = sqliteTable("video_likes", {
  videoId: integer("video_id")
    .primaryKey()
    .references(() => videos.id, { onDelete: "cascade" }),
  count: integer("count").notNull().default(0),
});

/** 视频评论：盖楼回复（只做一层），随视频级联删除 */
export const videoComments = sqliteTable("video_comments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  videoId: integer("video_id")
    .notNull()
    .references(() => videos.id, { onDelete: "cascade" }),
  parentId: integer("parent_id"), // 回复目标（仅一层：必须是顶层评论）
  author: text("author").notNull().default("匿名"),
  content: text("content").notNull(),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
});

