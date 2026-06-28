import React from 'react';
import { cn } from '../../lib/utils';

interface ThreeColumnLayoutProps {
  nav: React.ReactNode;
  content: React.ReactNode;
  aside: React.ReactNode;
  className?: string;
}

export default function ThreeColumnLayout({ nav, content, aside, className }: ThreeColumnLayoutProps) {
  return (
    <div className={cn('flex h-screen overflow-hidden', className)}>
      <nav className="w-48 flex-shrink-0 border-r bg-muted/40 overflow-y-auto">{nav}</nav>
      <main className="flex-1 overflow-y-auto">{content}</main>
      <aside className="w-72 flex-shrink-0 border-l overflow-y-auto">{aside}</aside>
    </div>
  );
}
