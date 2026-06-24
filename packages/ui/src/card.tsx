import type { HTMLAttributes } from 'react';

export function Card(props: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...props}
      style={{
        borderRadius: 8,
        border: '1px solid #e5e7eb',
        background: '#fff',
        padding: 16,
        ...props.style
      }}
    />
  );
}
