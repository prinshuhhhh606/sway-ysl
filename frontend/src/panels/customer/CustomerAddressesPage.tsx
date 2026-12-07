import { useState } from 'react';
import { Check, Edit3, MapPin, Plus, Star, Trash2, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { marketplaceApi } from '../../api/marketplace.api';
import { usePageMeta } from '../../utils/usePageMeta';
import {
  ConfirmModal,
  EmptyStateCard,
  StatusBadge,
  extractApiError,
  useCustomerToast,
} from '../../components/customer/CustomerUi';
import type { SavedAddress } from '../../types/auth.types';

const EMPTY_FORM = {
  label: 'Home',
  fullName: '',
  line1: '',
  city: '',
  state: '',
  pincode: '',
  phone: '',
  isDefault: false,
};

export function CustomerAddressesPage() {
  usePageMeta({
    title: 'Saved Addresses · SWAYYSL',
    description: 'Manage your delivery addresses and default shipping details.',
  });

  const { user, refreshUser } = useAuth();
  const { pushToast } = useCustomerToast();

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<SavedAddress | null>(null);
  const [deleting, setDeleting] = useState(false);

  const addresses = user?.savedAddresses || [];

  const openAddForm = () => {
    setEditingId(null);
    setForm({
      ...EMPTY_FORM,
      fullName: user?.name || '',
      city: user?.location?.city || '',
      state: user?.location?.state || '',
      pincode: user?.location?.pincode || '',
      phone: user?.phone || '',
      isDefault: addresses.length === 0,
    });
    setFormOpen(true);
  };

  const openEditForm = (addr: SavedAddress) => {
    setEditingId(addr._id || null);
    setForm({
      label: addr.label || 'Home',
      fullName: addr.fullName || '',
      line1: addr.line1 || '',
      city: addr.city || '',
      state: addr.state || '',
      pincode: addr.pincode || '',
      phone: addr.phone || '',
      isDefault: Boolean(addr.isDefault),
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.fullName.trim().length < 2 || form.line1.trim().length < 4) {
      pushToast('Please complete full name and street address.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        label: form.label.trim() || 'Home',
        fullName: form.fullName.trim(),
        line1: form.line1.trim(),
        city: form.city.trim(),
        state: form.state.trim(),
        pincode: form.pincode.trim(),
        phone: form.phone.trim(),
        isDefault: form.isDefault,
      };
      if (editingId) {
        await marketplaceApi.updateAddress(editingId, payload);
        pushToast('Address updated.');
      } else {
        await marketplaceApi.addAddress(payload);
        pushToast('Address added to your address book.');
      }
      setFormOpen(false);
      setEditingId(null);
      await refreshUser();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not save address.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async (addressId: string) => {
    try {
      await marketplaceApi.updateAddress(addressId, { isDefault: true });
      pushToast('Default delivery address updated.');
      await refreshUser();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not set default address.'), 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget?._id) return;
    setDeleting(true);
    try {
      await marketplaceApi.deleteAddress(deleteTarget._id);
      pushToast('Saved address removed.');
      setDeleteTarget(null);
      await refreshUser();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not delete address.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="customer-card flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Saved Addresses</h1>
          <p className="text-xs text-slate-500">
            Manage delivery addresses used during SWAYYSL checkout and meetup scheduling.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddForm}
          className="customer-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
        >
          <Plus className="h-4 w-4" /> Add Address
        </button>
      </div>

      {formOpen && (
        <form onSubmit={handleSave} className="customer-card space-y-4 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              {editingId ? 'Edit Saved Address' : 'Add New Delivery Address'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditingId(null);
              }}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <input
              value={form.label}
              onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
              placeholder="Label (Home / Office)"
              className="customer-input rounded-xl px-3.5 py-2.5 text-xs"
            />
            <input
              value={form.fullName}
              onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
              placeholder="Recipient Full Name"
              required
              className="customer-input rounded-xl px-3.5 py-2.5 text-xs"
            />
            <input
              value={form.phone}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              placeholder="Phone Number"
              required
              className="customer-input rounded-xl px-3.5 py-2.5 text-xs"
            />
            <input
              value={form.line1}
              onChange={(e) => setForm((f) => ({ ...f, line1: e.target.value }))}
              placeholder="Flat, Street & Landmark"
              required
              className="customer-input rounded-xl px-3.5 py-2.5 text-xs sm:col-span-2 lg:col-span-3"
            />
            <input
              value={form.city}
              onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
              placeholder="City"
              required
              className="customer-input rounded-xl px-3.5 py-2.5 text-xs"
            />
            <input
              value={form.state}
              onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}
              placeholder="State"
              required
              className="customer-input rounded-xl px-3.5 py-2.5 text-xs"
            />
            <input
              value={form.pincode}
              onChange={(e) => setForm((f) => ({ ...f, pincode: e.target.value }))}
              placeholder="Pincode"
              required
              className="customer-input rounded-xl px-3.5 py-2.5 text-xs"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={form.isDefault}
              onChange={(e) => setForm((f) => ({ ...f, isDefault: e.target.checked }))}
              className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
            />
            Set as default shipping address
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="customer-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="customer-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
            >
              <Check className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : editingId ? 'Update Address' : 'Save Address'}
            </button>
          </div>
        </form>
      )}

      {addresses.length === 0 ? (
        <EmptyStateCard
          icon={MapPin}
          title="No saved delivery addresses yet."
          subtitle="Save your home or office address once so SWAYYSL checkout fills it automatically."
          actionLabel="Add Address"
          onAction={openAddForm}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {addresses.map((addr) => (
            <div key={addr._id} className="customer-card flex flex-col justify-between p-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">{addr.label}</span>
                    {addr.isDefault && <StatusBadge label="Default" tone="rose" />}
                  </div>
                  <div className="flex items-center gap-1">
                    {!addr.isDefault && addr._id && (
                      <button
                        type="button"
                        onClick={() => handleSetDefault(addr._id!)}
                        title="Set as default"
                        className="customer-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                      >
                        <Star className="h-3 w-3 text-rose-600" /> Set Default
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditForm(addr)}
                      title="Edit address"
                      className="customer-btn-secondary rounded-lg p-1.5"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(addr)}
                      title="Delete address"
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="mt-2 text-xs font-semibold text-slate-800">
                  {addr.fullName} · {addr.phone}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {addr.line1}, {addr.city}, {addr.state} - {addr.pincode}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Saved Address"
        description={`Remove "${deleteTarget?.label || ''}" (${deleteTarget?.city || ''}) from your saved addresses?`}
        confirmLabel="Delete Address"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
