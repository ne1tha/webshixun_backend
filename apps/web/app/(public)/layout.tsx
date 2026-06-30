import Link from "next/link";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="sticky top-0 z-50 border-b bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2 font-semibold text-lg">
            <span className="text-orange-600">PDN</span>
            <span className="hidden sm:inline text-sm text-gray-600">Python Data Nexus</span>
          </Link>
          <nav className="flex items-center gap-6 text-sm">
            <Link href="/courses" className="text-gray-700 hover:text-orange-600 transition-colors">
              课程
            </Link>
            <Link href="/resources" className="text-gray-700 hover:text-orange-600 transition-colors">
              资源
            </Link>
            <Link
              href="/auth/login"
              className="rounded-md bg-orange-600 px-4 py-1.5 text-white text-sm font-medium hover:bg-orange-700 transition-colors"
            >
              登录
            </Link>
          </nav>
        </div>
      </header>
      <main className="flex-1">{children}</main>
    </>
  );
}
