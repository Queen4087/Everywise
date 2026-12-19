import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Lightbulb, Send, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { apiClient, extractApiErrorMessage } from '@/services/apiClient';

interface Conversation {
  id: string;
  title: string;
  updatedAt: string;
}

interface AiMessage {
  id: string;
  role: 'USER' | 'ASSISTANT' | 'TOOL';
  content: string;
  citationsJson: Array<{ label: string; route: string; metric?: string }> | null;
  feedback: 'UP' | 'DOWN' | null;
}

interface InsightItem {
  id: string;
  severity: 'INFO' | 'POSITIVE' | 'WARNING' | 'CRITICAL';
  title: string;
  summary: string;
  supportingRoute: string | null;
}

export function AiAssistantPage() {
  const { activeBusinessId } = useAuth();
  const queryClient = useQueryClient();
  const [activeConvId, setActiveConvId] = React.useState<string | null>(null);
  const [prompt, setPrompt] = React.useState('');
  const [err, setErr] = React.useState<string | null>(null);

  const { data: conversations = [] } = useQuery({
    queryKey: ['ai-conversations', activeBusinessId],
    queryFn: async () => (await apiClient.get<Conversation[]>('/ai/conversations')).data,
    enabled: Boolean(activeBusinessId),
  });

  const currentConvId = activeConvId ?? conversations[0]?.id ?? null;

  const { data: conversationDetail } = useQuery({
    queryKey: ['ai-conversation', currentConvId],
    queryFn: async () =>
      (await apiClient.get<{ id: string; title: string; messages: AiMessage[] }>(`/ai/conversations/${currentConvId}`)).data,
    enabled: Boolean(currentConvId),
  });

  const { data: insights = [] } = useQuery({
    queryKey: ['ai-insights', activeBusinessId],
    queryFn: async () => (await apiClient.get<InsightItem[]>('/insights')).data,
    enabled: Boolean(activeBusinessId),
  });

  const newConvMutation = useMutation({
    mutationFn: async () => (await apiClient.post<Conversation>('/ai/conversations', { title: 'Business Analysis' })).data,
    onSuccess: (conv) => {
      setActiveConvId(conv.id);
      void queryClient.invalidateQueries({ queryKey: ['ai-conversations'] });
    },
  });

  const sendMutation = useMutation({
    mutationFn: async (text: string) => {
      let convId = currentConvId;
      if (!convId) {
        const created = (await apiClient.post<Conversation>('/ai/conversations', { title: text.slice(0, 48) })).data;
        convId = created.id;
        setActiveConvId(convId);
        void queryClient.invalidateQueries({ queryKey: ['ai-conversations'] });
      }
      return (await apiClient.post(`/ai/conversations/${convId}/messages`, { message: text })).data;
    },
    onSuccess: () => {
      setPrompt('');
      setErr(null);
      void queryClient.invalidateQueries({ queryKey: ['ai-conversation'] });
    },
    onError: (e) => setErr(extractApiErrorMessage(e)),
  });

  const feedbackMutation = useMutation({
    mutationFn: ({ id, feedback }: { id: string; feedback: 'UP' | 'DOWN' }) =>
      apiClient.post(`/ai/messages/${id}/feedback`, { feedback }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['ai-conversation'] }),
  });

  const suggestions = [
    'How is my profit margin and revenue?',
    'What is my liquid cash across Cash, Bank, and Telebirr?',
    'Which expenses are driving costs?',
    'Do I have any low stock items?',
  ];

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
              <Sparkles className="h-6 w-6 text-everwise-teal" />
              Everwise AI Assistant
            </h1>
            <p className="mt-1 text-sm text-everwise-muted">
              Tool-gated business intelligence grounded strictly in your posted General Ledger and inventory data.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => newConvMutation.mutate()}>
            New Conversation
          </Button>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardContent className="flex h-[520px] flex-col p-4">
              <div className="flex-1 space-y-3 overflow-y-auto pr-1">
                {!conversationDetail?.messages.length ? (
                  <div className="space-y-4 pt-6 text-center">
                    <p className="text-sm text-everwise-muted">Ask a grounded question about your live financial data:</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      {suggestions.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => sendMutation.mutate(s)}
                          className="rounded-full border border-everwise-border bg-white px-3 py-1.5 text-xs hover:border-everwise-teal dark:border-[#233856] dark:bg-navy-dark"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  conversationDetail.messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`rounded-xl p-3 text-sm ${
                        msg.role === 'USER'
                          ? 'ml-10 bg-navy-deep text-white'
                          : 'mr-10 border border-everwise-border bg-slate-50 dark:border-[#233856] dark:bg-navy-dark'
                      }`}
                    >
                      <p className="whitespace-pre-line">{msg.content}</p>
                      {msg.role === 'ASSISTANT' && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-everwise-border/60 pt-2 text-xs dark:border-[#233856]">
                          <div className="flex flex-wrap gap-1.5">
                            {(msg.citationsJson ?? []).map((c) => (
                              <Link key={c.label} to={c.route}>
                                <Badge variant="neutral">
                                  {c.label}
                                  {c.metric ? `: ${c.metric}` : ''}
                                </Badge>
                              </Link>
                            ))}
                          </div>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              aria-label="Helpful"
                              onClick={() => feedbackMutation.mutate({ id: msg.id, feedback: 'UP' })}
                              className={`rounded p-1 ${msg.feedback === 'UP' ? 'text-emerald-600' : 'text-everwise-muted'}`}
                            >
                              <ThumbsUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Not helpful"
                              onClick={() => feedbackMutation.mutate({ id: msg.id, feedback: 'DOWN' })}
                              className={`rounded p-1 ${msg.feedback === 'DOWN' ? 'text-red-600' : 'text-everwise-muted'}`}
                            >
                              <ThumbsDown className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              {err && <p className="mt-2 text-xs text-red-600">{err}</p>}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (prompt.trim().length >= 2) sendMutation.mutate(prompt.trim());
                }}
                className="mt-3 flex gap-2 border-t border-everwise-border pt-3 dark:border-[#233856]"
              >
                <input
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Ask about profit, cash flow, expenses, AR/AP, or stock..."
                  className="h-10 flex-1 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
                />
                <Button type="submit" disabled={prompt.trim().length < 2 || sendMutation.isPending}>
                  <Send className="h-4 w-4" />
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <Lightbulb className="h-4 w-4 text-everwise-teal" />
                Business Insights
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {insights.length === 0 ? (
                <p className="text-xs text-everwise-muted">Post transactions to unlock live insights.</p>
              ) : (
                insights.map((ins) => (
                  <div key={ins.id} className="rounded-lg border border-everwise-border p-3 text-xs dark:border-[#233856]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{ins.title}</span>
                      <Badge
                        variant={
                          ins.severity === 'POSITIVE'
                            ? 'success'
                            : ins.severity === 'WARNING' || ins.severity === 'CRITICAL'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {ins.severity}
                      </Badge>
                    </div>
                    <p className="mt-1 text-everwise-muted">{ins.summary}</p>
                    {ins.supportingRoute && (
                      <Link to={ins.supportingRoute} className="mt-1.5 inline-block font-medium text-everwise-teal hover:underline">
                        Open supporting report →
                      </Link>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
