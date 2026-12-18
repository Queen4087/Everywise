import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GitBranch, Plus, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { extractApiErrorMessage } from '@/services/apiClient';
import { createBranch, deleteBranch, listBranches, updateBranch } from '@/services/business.service';

export function BranchesPage() {
  const { activeBusinessId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission('branch:manage');

  const [code, setCode] = React.useState('');
  const [name, setName] = React.useState('');
  const [city, setCity] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  const { data: branches = [], isLoading } = useQuery({
    queryKey: ['branches', activeBusinessId],
    queryFn: listBranches,
    enabled: Boolean(activeBusinessId),
  });

  const createMut = useMutation({
    mutationFn: createBranch,
    onSuccess: () => {
      setCode('');
      setName('');
      setCity('');
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['branches', activeBusinessId] });
    },
    onError: (err) => setError(extractApiErrorMessage(err)),
  });

  const toggleActiveMut = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateBranch(id, { isActive }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['branches', activeBusinessId] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: deleteBranch,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['branches', activeBusinessId] });
    },
    onError: (err) => setError(extractApiErrorMessage(err)),
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    createMut.mutate({ code: code.trim(), name: name.trim(), city: city.trim() || undefined });
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Branches</h1>
          <p className="text-sm text-everwise-muted">
            Manage physical stores, warehouses, and branch-level access boundaries.
          </p>
        </div>

        {error && (
          <div className="rounded-lg bg-red-50 p-3 text-sm text-everwise-error">{error}</div>
        )}

        {canManage && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <Plus className="h-4 w-4 text-everwise-teal" />
                Add Branch
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-4">
                <input
                  placeholder="Code (e.g. SABIAN)"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  required
                  className="h-10 rounded-lg border border-everwise-border px-3 text-sm"
                />
                <input
                  placeholder="Branch Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className="h-10 rounded-lg border border-everwise-border px-3 text-sm"
                />
                <input
                  placeholder="City (optional)"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="h-10 rounded-lg border border-everwise-border px-3 text-sm"
                />
                <Button type="submit" disabled={createMut.isPending}>
                  {createMut.isPending ? 'Adding...' : 'Create Branch'}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <GitBranch className="h-4 w-4 text-everwise-teal" />
              Authorized Branches ({branches.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <p className="text-sm text-everwise-muted">Loading branches...</p>
            ) : branches.length === 0 ? (
              <p className="text-sm text-everwise-muted">No branches available for your role.</p>
            ) : (
              <div className="divide-y divide-everwise-border">
                {branches.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">{b.name}</span>
                        <Badge variant="neutral">{b.code}</Badge>
                        {b.isHeadquarters && <Badge variant="success">HQ</Badge>}
                        {!b.isActive && <Badge variant="warning">Inactive</Badge>}
                      </div>
                      <p className="text-xs text-everwise-muted">
                        {[b.city, b.region, b.address].filter(Boolean).join(' • ') || 'Location not set'}
                      </p>
                    </div>
                    {canManage && (
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            toggleActiveMut.mutate({ id: b.id, isActive: !b.isActive })
                          }
                        >
                          {b.isActive ? 'Deactivate' : 'Activate'}
                        </Button>
                        {!b.isHeadquarters && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => deleteMut.mutate(b.id)}
                            aria-label={`Archive ${b.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-everwise-error" />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
