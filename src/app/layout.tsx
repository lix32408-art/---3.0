import type { Metadata } from 'next';
import { Inspector } from 'react-dev-inspector';
import './globals.css';

export const metadata: Metadata = {
  title: '文章实体识别工具 | 文字标注规范 3.0',
  description: '基于文字标注规范3.0的文化历史文献实体识别工具，支持人物、地点、机构、时间、文化、事件、建筑等实体识别与关系抽取',
  keywords: ['实体识别', '标注规范', '文化历史', '知识图谱', '关系抽取'],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const isDev = process.env.COZE_PROJECT_ENV === 'DEV';

  return (
    <html lang="zh-CN">
      <body className={`antialiased font-sans`}>
        {isDev && <Inspector />}
        {children}
      </body>
    </html>
  );
}