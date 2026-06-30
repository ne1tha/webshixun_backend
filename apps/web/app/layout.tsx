import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Python Data Nexus — 智慧教育平台",
  description: "以 Python 编程与数据分析基础课程为场景的 AI 教育管理与学习辅助平台",
  keywords: ["Python", "数据分析", "教育", "AI辅导"],
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "学习",
  },
};

export const viewport: Viewport = {
  themeColor: "#D97000",
  width: "device-width",
  initialScale: 1,
  // Note: userScalable intentionally omitted (defaults to true, per accessibility requirements)
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body suppressHydrationWarning className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
