import type { Metadata } from "next";
import "./globals.css";
import Sidebar from "@/components/Sidebar";

export const metadata: Metadata = {
  title: "Nova Flow",
  description:
    "AI-native workflow management — Nova (Mojo) backend, Next.js frontend, PostgreSQL storage",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-surface text-ink antialiased">
        <div className="flex min-h-screen">
          <Sidebar />
          <main className="flex-1 min-w-0 px-8 py-8 lg:px-10">{children}</main>
        </div>
      </body>
    </html>
  );
}
