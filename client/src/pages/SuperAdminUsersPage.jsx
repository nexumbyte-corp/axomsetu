import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Plus,
  Search,
  Filter,
  KeyRound,
  Edit2,
  Building,
  UserCheck,
  RefreshCw,
  MoreVertical,
  ShieldCheck,
  Mail,
  Phone,
  Calendar,
  Lock,
} from 'lucide-react';
import { Badge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Input } from '../components/ui/Input.jsx';
import { Select } from '../components/ui/Select.jsx';
import { Modal } from '../components/ui/Modal.jsx';
import { Alert } from '../components/ui/Alert.jsx';
import { Spinner } from '../components/ui/Spinner.jsx';
import { Dropdown, DropdownItem } from '../components/ui/Dropdown.jsx';
import { ModulePageHeader } from '../components/ui/ModulePageHeader.jsx';
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '../components/ui/Table.jsx';
import { Pagination } from '../components/ui/Pagination.jsx';
import { TableSkeleton } from '../components/ui/Skeleton.jsx';
import { adminService } from '../services/adminService.js';
import { formatDate } from '../utils/formatters.js';

export const SuperAdminUsersPage = () => {
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 15, totalPages: 1, total: 0 });
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');

  // Modal States
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [isResetPasswordModalOpen, setIsResetPasswordModalOpen] = useState(false);

  const [selectedUser, setSelectedUser] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  // Forms State
  const [createForm, setCreateForm] = useState({
    name: '',
    email: '',
    password: '',
    phone: '',
  });

  const [editForm, setEditForm] = useState({
    name: '',
    email: '',
    phone: '',
  });

  const [roleForm, setRoleForm] = useState({
    role: 'SUPER_ADMIN',
  });

  const [passwordForm, setPasswordForm] = useState({
    newPassword: '',
    confirmPassword: '',
  });

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.listUsers({
        page: pagination.page,
        limit: pagination.limit,
        search,
        role: roleFilter,
      });

      setUsers(res.data || []);
      if (res.pagination) {
        setPagination((prev) => ({
          ...prev,
          total: res.pagination.total,
          totalPages: res.pagination.totalPages,
        }));
      }
    } catch (err) {
      console.error('Error fetching users:', err);
      setError(err.message || 'Failed to fetch platform users.');
    } finally {
      setLoading(false);
    }
  }, [pagination.page, pagination.limit, search, roleFilter]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPagination((prev) => ({ ...prev, page: 1 }));
    fetchUsers();
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await adminService.createSuperAdmin(createForm);
      setSuccessMsg(`Super Admin account created for ${createForm.email}!`);
      setIsCreateModalOpen(false);
      setCreateForm({ name: '', email: '', password: '', phone: '' });
      fetchUsers();
    } catch (err) {
      setError(err.message || 'Failed to create Super Admin account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenEdit = (u) => {
    setSelectedUser(u);
    setEditForm({ name: u.name, email: u.email, phone: u.phone || '' });
    setIsEditModalOpen(true);
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!selectedUser) return;
    setSubmitting(true);
    try {
      await adminService.updateUserProfile(selectedUser.id, editForm);
      setSuccessMsg(`Profile for ${editForm.email} updated successfully!`);
      setIsEditModalOpen(false);
      fetchUsers();
    } catch (err) {
      setError(err.message || 'Failed to update user profile.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenRole = (u) => {
    setSelectedUser(u);
    setRoleForm({ role: u.role });
    setIsRoleModalOpen(true);
  };

  const handleRoleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedUser) return;
    setSubmitting(true);
    try {
      await adminService.changeUserRole(selectedUser.id, roleForm.role);
      setSuccessMsg(`Role for ${selectedUser.email} updated to ${roleForm.role}!`);
      setIsRoleModalOpen(false);
      fetchUsers();
    } catch (err) {
      setError(err.message || 'Failed to update user role.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenResetPassword = (u) => {
    setSelectedUser(u);
    setPasswordForm({ newPassword: '', confirmPassword: '' });
    setIsResetPasswordModalOpen(true);
  };

  const handleResetPasswordSubmit = async (e) => {
    e.preventDefault();
    if (!selectedUser) return;
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    setSubmitting(true);
    try {
      await adminService.resetUserPassword(selectedUser.id, passwordForm.newPassword);
      setSuccessMsg(`Password for ${selectedUser.email} reset successfully!`);
      setIsResetPasswordModalOpen(false);
    } catch (err) {
      setError(err.message || 'Failed to reset user password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 font-sans">
      <ModulePageHeader
        title="Platform Users Directory"
        description="Oversee Super Admins, School Administrators, associated school scopes, credentials, and access roles."
        actions={
          <Button
            variant="primary"
            size="sm"
            icon={Plus}
            onClick={() => {
              setCreateForm({ name: '', email: '', password: '', phone: '' });
              setIsCreateModalOpen(true);
            }}
          >
            Create Super Admin
          </Button>
        }
      />

      {successMsg && <Alert type="success" message={successMsg} onClose={() => setSuccessMsg(null)} />}
      {error && <Alert type="error" message={error} onClose={() => setError(null)} />}

      {/* Filter and Search Bar */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200/90 shadow-2xs">
        <form onSubmit={handleSearchSubmit} autoComplete="off" className="flex flex-col sm:flex-row items-center gap-3">
          <div className="flex-1 w-full">
            <Input
              placeholder="Search user by name, email, or phone number..."
              icon={Search}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="w-full sm:w-56">
            <Select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPagination((p) => ({ ...p, page: 1 }));
              }}
              options={[
                { value: '', label: 'All Roles' },
                { value: 'SUPER_ADMIN', label: 'Super Admin' },
                { value: 'SCHOOL_ADMIN', label: 'School Admin' },
              ]}
            />
          </div>

          <Button type="submit" variant="secondary" size="sm" icon={Filter}>
            Filter
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            icon={RefreshCw}
            onClick={fetchUsers}
          >
            Refresh
          </Button>
        </form>
      </div>

      {/* Users Table */}
      {loading ? (
        <TableSkeleton rows={7} cols={6} />
      ) : (
        <>
          <Table minWidth="min-w-[850px]">
            <TableHeader>
              <TableRow>
                <TableHead>User & Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Associated School(s)</TableHead>
                <TableHead>Created Date</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-12 text-slate-400 text-xs">
                    No users matching criteria found.
                  </TableCell>
                </TableRow>
              ) : (
                users.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell className="font-bold text-slate-900">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold text-xs shrink-0 border border-indigo-100">
                          {u.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <span className="block text-xs font-bold text-slate-900 truncate max-w-[170px]">{u.name}</span>
                          <span className="text-[10px] text-slate-400 font-mono block truncate">{u.email}</span>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell>
                      <Badge variant={u.role === 'SUPER_ADMIN' ? 'danger' : 'indigo'}>
                        {u.role}
                      </Badge>
                    </TableCell>

                    <TableCell className="font-mono text-xs text-slate-600 font-medium">
                      {u.phone || '-'}
                    </TableCell>

                    <TableCell>
                      {Array.isArray(u.schools) && u.schools.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {u.schools.map((s) => (
                            <span
                              key={s.id}
                              className="inline-flex items-center gap-1 bg-slate-100 text-slate-800 text-[10px] font-semibold px-2 py-0.5 rounded-md border border-slate-200"
                            >
                              <Building className="w-3 h-3 text-indigo-600" />
                              <span>{s.name} ({s.code})</span>
                              {s.isOwner && (
                                <span className="text-[9px] font-bold text-emerald-700 bg-emerald-100/70 px-1 rounded">
                                  Owner
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400 italic text-[11px]">Platform Level / Global</span>
                      )}
                    </TableCell>

                    <TableCell className="font-mono text-xs text-slate-500">
                      {formatDate(u.createdAt)}
                    </TableCell>

                    <TableCell className="text-right">
                      <Dropdown
                        align="right"
                        trigger={
                          <button className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer">
                            <MoreVertical className="w-4 h-4" />
                          </button>
                        }
                      >
                        <DropdownItem icon={Edit2} onClick={() => handleOpenEdit(u)}>
                          Edit Profile
                        </DropdownItem>
                        <DropdownItem icon={UserCheck} onClick={() => handleOpenRole(u)}>
                          Change Role
                        </DropdownItem>
                        <DropdownItem icon={KeyRound} onClick={() => handleOpenResetPassword(u)}>
                          Reset Password
                        </DropdownItem>
                      </Dropdown>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>

          <Pagination
            page={pagination.page}
            limit={pagination.limit}
            total={pagination.total}
            onPageChange={(p) => setPagination((prev) => ({ ...prev, page: p }))}
          />
        </>
      )}

      {/* MODAL 1: Create Super Admin */}
      {isCreateModalOpen && (
        <Modal
          isOpen={isCreateModalOpen}
          onClose={() => setIsCreateModalOpen(false)}
          title="Create New Super Admin Account"
          size="md"
        >
          <form onSubmit={handleCreateSubmit} autoComplete="off" className="space-y-4 text-xs font-sans">
            <Input
              label="Full Name *"
              placeholder="Full Name"
              value={createForm.name}
              onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Email Address *"
                type="email"
                placeholder="Email Address"
                value={createForm.email}
                onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                required
              />

              <Input
                label="Phone Number"
                placeholder="Phone Number"
                value={createForm.phone}
                onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
              />
            </div>

            <Input
              label="Initial Password *"
              type="password"
              placeholder="Password (min 8 chars)"
              value={createForm.password}
              onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
              required
            />

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <Button variant="outline" size="sm" onClick={() => setIsCreateModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" type="submit" loading={submitting}>
                Create Super Admin
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL 2: Edit Profile */}
      {isEditModalOpen && selectedUser && (
        <Modal
          isOpen={isEditModalOpen}
          onClose={() => setIsEditModalOpen(false)}
          title={`Edit User Profile: ${selectedUser.name}`}
          size="md"
        >
          <form onSubmit={handleEditSubmit} autoComplete="off" className="space-y-4 text-xs font-sans">
            <Input
              label="Full Name *"
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Email Address *"
                type="email"
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                required
              />

              <Input
                label="Phone Number"
                value={editForm.phone}
                onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <Button variant="outline" size="sm" onClick={() => setIsEditModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" type="submit" loading={submitting}>
                Save Profile Changes
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL 3: Change Role */}
      {isRoleModalOpen && selectedUser && (
        <Modal
          isOpen={isRoleModalOpen}
          onClose={() => setIsRoleModalOpen(false)}
          title={`Change Access Role: ${selectedUser.email}`}
          size="md"
        >
          <form onSubmit={handleRoleSubmit} autoComplete="off" className="space-y-4 text-xs font-sans">
            <Select
              label="Select Role *"
              value={roleForm.role}
              onChange={(e) => setRoleForm({ role: e.target.value })}
              options={[
                { value: 'SUPER_ADMIN', label: 'SUPER_ADMIN (Full Platform Access)' },
                { value: 'SCHOOL_ADMIN', label: 'SCHOOL_ADMIN (School Scoped)' },
              ]}
            />

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <Button variant="outline" size="sm" onClick={() => setIsRoleModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" type="submit" loading={submitting}>
                Update Role
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL 4: Reset Password */}
      {isResetPasswordModalOpen && selectedUser && (
        <Modal
          isOpen={isResetPasswordModalOpen}
          onClose={() => setIsResetPasswordModalOpen(false)}
          title={`Reset Password: ${selectedUser.email}`}
          size="md"
        >
          <form onSubmit={handleResetPasswordSubmit} autoComplete="off" className="space-y-4 text-xs font-sans">
            <Input
              label="New Password *"
              type="password"
              placeholder="New Password"
              value={passwordForm.newPassword}
              onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
              required
            />

            <Input
              label="Confirm New Password *"
              type="password"
              placeholder="Confirm Password"
              value={passwordForm.confirmPassword}
              onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
              required
            />

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <Button variant="outline" size="sm" onClick={() => setIsResetPasswordModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="danger" size="sm" type="submit" loading={submitting}>
                Reset Password
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
