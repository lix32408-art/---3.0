# 项目上下文

## 项目概述
文章实体识别工具 - 基于《文字标注规范3.0》的文化历史文献实体识别工具。支持从地方志、族谱、碑刻、古籍等文本中自动识别人物、地点、机构、时间、文化、事件、建筑等实体，抽取实体间关系，并生成摘要与语义标签。

### 版本技术栈
- **Framework**: Next.js 16 (App Router)
- **Core**: React 19
- **Language**: TypeScript 5
- **UI 组件**: shadcn/ui
- **Styling**: Tailwind CSS 4

## 目录结构
```
src/
├── app/
│   ├── api/
│   │   ├── extract-entities/
│   │   │   └── route.ts        # 实体识别 API（SSE 流式）
│   │   ├── fetch-content/
│   │   │   └── route.ts        # URL 链接内容抓取 API
│   │   ├── upload-file/
│   │   │   └── route.ts        # 文件上传解析 API（TXT/PDF/DOC）
│   ├── globals.css              # 全局样式
│   ├── layout.tsx               # 根布局
│   ├── page.tsx                 # 主页面
│   └── ...
├── components/ui/               # shadcn/ui 组件
├── hooks/
└── lib/
```

## 核心功能
### 1. 实体识别 API (`/api/extract-entities`)
- **方法**: POST
- **输入**: `{ "text": "待分析文本" }`（最长 20 万字）
- **输出**: SSE 流式响应，逐步返回 LLM 生成的内容
- **模型**: `doubao-seed-2-0-lite-260215`（temperature=0.1）
- **System Prompt**: 包含完整的文字标注规范3.0规则

### 2. URL 内容抓取 API (`/api/fetch-content`)
- **方法**: POST
- **输入**: `{ "url": "文章链接" }`
- **输出**: `{ "title": "...", "content": "...", "url": "..." }`
- **依赖**: FetchClient (coze-coding-dev-sdk)

### 3. 文件上传解析 API (`/api/upload-file`)
- **方法**: POST (FormData)
- **输入**: `file` 字段（支持 .txt/.pdf/.doc/.docx）
- **输出**: `{ "filename": "...", "content": "...", "title": "..." }` 或错误提示
- **处理**:
  - .txt: 直接读取文本内容返回
  - .pdf/.doc/.docx: 上传到对象存储，用 FetchClient 解析文档内容
- **依赖**: S3Storage (对象存储) + FetchClient (文档解析)

### 4. 前端页面
- 左侧输入区：三种输入模式切换（粘贴文本 / 输入链接 / 上传文件）+ 标注规则摘要
- 右侧结果区：流式输出 → 实体分组展示 → 关系列表 → 关键信息（摘要+标签）
- 实体类型颜色映射：人物(玫瑰红)、地点(翠绿)、机构(紫)、时间(琥珀)、文化(青蓝)、事件(橙红)、建筑(石板灰)

### 5. 批量处理与大文件支持
- **多文件上传**: 支持同时上传多个文件（拖拽或选择）
- **大文件分块**: 单个文件超过 5 万字时自动分块处理（每块 5 万字）
- **批量进度**: 显示实时进度（"正在分析第 X/Y 段"）
- **结果合并**: 分块结果自动合并为统一展示
- **导出功能**: 支持导出所有结果为单个 JSON 文件

## 标注规范（文字标注规范 3.0）
- **实体类型**: 人物、地点、机构、时间、文化、事件、建筑
- **标注原则**: 最小标注、完整名称、唯一标注、客观标注
- **语义标签**: 历史沿革、人物事迹、教育文化、建筑园林、文学艺术、戏曲民俗、宗族信仰、城市发展、文化景观、文化基因

## 开发规范
- 包管理：仅使用 pnpm
- TypeScript strict 模式
- 禁止隐式 any
- shadcn/ui 组件位于 `src/components/ui/`