import type { ButtonHTMLAttributes } from 'react';

export function Button(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      style={{
        borderRadius: 8,
        border: '1px solid #d1d5db',
        padding: '10px 14px',
        background: '#111827',
        color: '#fff',
        ...props.style
      }}
    />
  );
}
