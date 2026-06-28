import { useState } from 'react';
import ThreeColumnLayout from '../components/layout/ThreeColumnLayout';
import { tutorTurn } from '../api/aiTutorApi';
import useAuthStore from '../auth/authStore';

function parseJwtSub(token: string): string {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload.sub ?? '';
  } catch {
    return '';
  }
}

function AiTutorSidebar() {
  const [question, setQuestion] = useState('');
  const [reply, setReply] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const accessToken = useAuthStore((s) => s.accessToken);

  async function handleAsk() {
    if (!question.trim()) return;
    setLoading(true);
    setReply(null);
    try {
      const data = await tutorTurn({
        student_id: accessToken ? parseJwtSub(accessToken) : '',
        capability: 'chat',
        query: question,
      }) as { answer?: string; reply?: string; message?: string };
      setReply(data.answer ?? data.reply ?? data.message ?? JSON.stringify(data));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="p-4 flex flex-col gap-3 h-full">
      <h2 className="text-sm font-semibold">AI 辅导助手</h2>
      <textarea
        className="border rounded p-2 text-sm flex-1 resize-none"
        placeholder="有什么问题？"
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
      />
      <button
        className="bg-primary text-primary-foreground rounded px-3 py-1 text-sm disabled:opacity-50"
        onClick={handleAsk}
        disabled={loading}
      >
        {loading ? '思考中…' : '提问'}
      </button>
      {reply && <div className="text-sm border rounded p-2 bg-muted/30 whitespace-pre-wrap">{reply}</div>}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <ThreeColumnLayout
      nav={<div className="p-4 text-sm font-medium">Navigation</div>}
      content={<div className="p-6"><h1 className="text-lg font-semibold">Dashboard</h1></div>}
      aside={<AiTutorSidebar />}
    />
  );
}
