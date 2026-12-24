import './globals.css';

export const metadata = {
  title: 'Lexile Lab · 蓝思值阅读自测',
  description: '基于 Next.js 构建的本地自适应蓝思值（Lexile）阅读测评与英文文本难度估算工具。',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#f6f2ea',
};

export default function RootLayout({ children }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
