import Link from 'next/link'

export default function Home() {
  return (
    <main>
      <h1>Python Data Nexus</h1>
      <nav>
        <Link href="/dashboard">Dashboard</Link>
        <Link href="/community">Community</Link>
        <Link href="/discuss">Discuss</Link>
        <Link href="/profile">Profile</Link>
      </nav>
    </main>
  )
}
