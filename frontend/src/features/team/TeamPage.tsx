import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, MailPlus, Shield, Trash2, Users } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { extractApiErrorMessage } from '@/services/apiClient';
import {
  createInvitation,
  listBranches,
  listInvitations,
  listRoles,
  listTeamMembers,
  removeTeamMember,
  revokeInvitation,
  updateTeamMember,
} from '@/services/business.service';

export function TeamPage() {
  const { activeBusinessId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission('team:manage');

  const [inviteEmail, setInviteEmail] = React.useState('');
  const [roleId, setRoleId] = React.useState('');
  const [allBranches, setAllBranches] = React.useState(true);
  const [selectedBranchIds, setSelectedBranchIds] = React.useState<string[]>([]);
  const [sharePath, setSharePath] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const { data: roles = [] } = useQuery({
    queryKey: ['roles', activeBusinessId],
    queryFn: listRoles,
    enabled: Boolean(activeBusinessId),
  });

  const { data: members = [] } = useQuery({
    queryKey: ['team-members', activeBusinessId],
    queryFn: listTeamMembers,
    enabled: Boolean(activeBusinessId),
  });

  const { data: invitations = [] } = useQuery({
    queryKey: ['invitations', activeBusinessId],
    queryFn: listInvitations,
    enabled: Boolean(activeBusinessId),
  });

  const { data: branches = [] } = useQuery({
    queryKey: ['branches', activeBusinessId],
    queryFn: listBranches,
    enabled: Boolean(activeBusinessId),
  });

  React.useEffect(() => {
    if (!roleId && roles.length > 0) {
      const defaultRole = roles.find((r) => r.code === 'ACCOUNTANT') ?? roles[0];
      setRoleId(defaultRole.id);
    }
  }, [roles, roleId]);

  const inviteMut = useMutation({
    mutationFn: createInvitation,
    onSuccess: (res) => {
      setInviteEmail('');
      setError(null);
      setSharePath(window.location.origin + res.shareableInvitePath);
      void queryClient.invalidateQueries({ queryKey: ['invitations', activeBusinessId] });
    },
    onError: (err) => setError(extractApiErrorMessage(err)),
  });

  const updateMemberMut = useMutation({
    mutationFn: ({ memberId, nextRoleId }: { memberId: string; nextRoleId: string }) =>
      updateTeamMember(memberId, { roleId: nextRoleId }),
    onSuccess: () => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['team-members', activeBusinessId] });
    },
    onError: (err) => setError(extractApiErrorMessage(err)),
  });

  const removeMemberMut = useMutation({
    mutationFn: removeTeamMember,
    onSuccess: () => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['team-members', activeBusinessId] });
    },
    onError: (err) => setError(extractApiErrorMessage(err)),
  });

  const revokeInviteMut = useMutation({
    mutationFn: revokeInvitation,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invitations', activeBusinessId] });
    },
  });

  const toggleBranch = (id: string) => {
    setSelectedBranchIds((prev) =>
      prev.includes(id) ? prev.filter((b) => b !== id) : [...prev, id],
    );
  };

  const handleInvite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || !roleId) return;
    inviteMut.mutate({
      email: inviteEmail.trim(),
      roleId,
      allBranches,
      branchIds: allBranches ? [] : selectedBranchIds,
    });
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Team & Permissions</h1>
          <p className="text-sm text-everwise-muted">
            Invite employees with server-enforced roles and branch restrictions.
          </p>
        </div>

        {error && (
          <div className="rounded-lg bg-red-50 p-3 text-sm text-everwise-error">{error}</div>
        )}

        {sharePath && (
          <div className="flex flex-col justify-between gap-2 rounded-xl border border-everwise-teal/40 bg-everwise-mint p-4 text-sm text-[#0B6B58] sm:flex-row sm:items-center">
            <div>
              <p className="font-semibold">Invitation created (manual share link)</p>
              <p className="break-all text-xs">{sharePath}</p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void navigator.clipboard.writeText(sharePath)}
            >
              <Copy className="mr-1.5 h-3.5 w-3.5" />
              Copy Link
            </Button>
          </div>
        )}

        {canManage && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <MailPlus className="h-4 w-4 text-everwise-teal" />
                Invite Team Member
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleInvite} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <input
                    type="email"
                    required
                    placeholder="colleague@business.et"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    className="h-10 rounded-lg border border-everwise-border px-3 text-sm"
                  />
                  <select
                    value={roleId}
                    onChange={(e) => setRoleId(e.target.value)}
                    className="h-10 rounded-lg border border-everwise-border bg-white px-3 text-sm"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  <Button type="submit" disabled={inviteMut.isPending}>
                    {inviteMut.isPending ? 'Creating invite...' : 'Create Invitation'}
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={allBranches}
                      onChange={(e) => setAllBranches(e.target.checked)}
                    />
                    Access all branches
                  </label>
                  {!allBranches &&
                    branches.map((b) => (
                      <label key={b.id} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={selectedBranchIds.includes(b.id)}
                          onChange={() => toggleBranch(b.id)}
                        />
                        {b.name}
                      </label>
                    ))}
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Users className="h-4 w-4 text-everwise-teal" />
              Active Members ({members.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-everwise-border">
            {members.map((m) => (
              <div
                key={m.id}
                className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm">{m.user.fullName}</span>
                    <Badge variant={m.status === 'ACTIVE' ? 'success' : 'warning'}>
                      {m.status}
                    </Badge>
                  </div>
                  <p className="text-xs text-everwise-muted">
                    {m.user.email} •{' '}
                    {m.allBranches
                      ? 'All branches'
                      : m.branchAccess.map((ba) => ba.branch.name).join(', ') || 'No branches'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {canManage ? (
                    <>
                      <select
                        aria-label={`Role for ${m.user.fullName}`}
                        value={m.role.id}
                        onChange={(e) =>
                          updateMemberMut.mutate({ memberId: m.id, nextRoleId: e.target.value })
                        }
                        className="h-8 rounded-lg border border-everwise-border bg-white px-2 text-xs"
                      >
                        {roles.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => removeMemberMut.mutate(m.id)}
                        aria-label={`Remove ${m.user.fullName}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-everwise-error" />
                      </Button>
                    </>
                  ) : (
                    <Badge variant="neutral">{m.role.name}</Badge>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Shield className="h-4 w-4 text-everwise-teal" />
              Invitations ({invitations.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-everwise-border">
            {invitations.length === 0 ? (
              <p className="text-sm text-everwise-muted">No invitations yet.</p>
            ) : (
              invitations.map((inv) => {
                const state = inv.acceptedAt
                  ? 'Accepted'
                  : inv.revokedAt
                    ? 'Revoked'
                    : 'Pending';
                return (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm"
                  >
                    <div>
                      <p className="font-medium">{inv.email}</p>
                      <p className="text-xs text-everwise-muted">
                        Role: {inv.role.name} • Expires {new Date(inv.expiresAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={
                          state === 'Accepted'
                            ? 'success'
                            : state === 'Revoked'
                              ? 'error'
                              : 'warning'
                        }
                      >
                        {state}
                      </Badge>
                      {canManage && state === 'Pending' && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => revokeInviteMut.mutate(inv.id)}
                        >
                          Revoke
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
