import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

const COMMANDS = [
  { label: 'Dashboard', path: '/dashboard' },
  { label: 'Courses', path: '/courses' },
  { label: 'Community', path: '/community' },
  { label: 'Knowledge Graph', path: '/knowledge-graph' },
  { label: 'AI Tutor', path: '/ai-tutor' },
];

export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = query
    ? COMMANDS.filter((c) => c.label.toLowerCase().includes(query.toLowerCase()))
    : COMMANDS;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
        setQuery('');
        setSelected(0);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      setSelected((s) => Math.min(s + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      setSelected((s) => Math.max(s - 1, 0));
    } else if (e.key === 'Enter' && filtered[selected]) {
      navigate(filtered[selected].path);
      setOpen(false);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-black/40"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-md rounded-lg border bg-background shadow-lg p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          className="w-full rounded border px-3 py-2 text-sm"
          placeholder="Type a command…"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setSelected(0); }}
          onKeyDown={handleKeyDown}
        />
        <ul className="mt-2 max-h-64 overflow-y-auto">
          {filtered.map((cmd, i) => (
            <li
              key={cmd.path}
              className={`cursor-pointer rounded px-3 py-2 text-sm ${i === selected ? 'bg-accent text-accent-foreground' : ''}`}
              onMouseEnter={() => setSelected(i)}
              onClick={() => { navigate(cmd.path); setOpen(false); }}
            >
              {cmd.label}
            </li>
          ))}
          {filtered.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted-foreground">No results</li>
          )}
        </ul>
      </div>
    </div>
  );
}
