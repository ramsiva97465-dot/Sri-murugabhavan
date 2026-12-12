import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Eye, Plus, Trash2 } from 'lucide-react';
import { apiRequest, getApiErrorMessage, newIdempotencyKey } from '../lib/api';
import { formatCurrency, formatDateDisplay, formatQty, todayIsoDate } from '../lib/format';
import { useToast } from '../lib/toast';
import type { IngredientSummary, PaymentMethod, PurchaseBill, Supplier, UnitType } from '../lib/types';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  Modal,
  PageHeader,
  PaginationBar,
  StatusBadge,
} from '../components/UiPrimitives';

const PAYMENT_METHODS: PaymentMethod[] = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'];

interface BillItemDraft {
  key: string;
  ingredientId: string;
  inputUnit: UnitType;
  itemName: string;
  quantity: string;
  unitLabel: string;
  unitPrice: string;
}

function compatibleUnitsFor(baseUnit: UnitType): UnitType[] {
  if (baseUnit === 'KILOGRAMS' || baseUnit === 'GRAMS') return ['KILOGRAMS', 'GRAMS'];
  if (baseUnit === 'LITRES' || baseUnit === 'MILLILITRES') return ['LITRES', 'MILLILITRES'];
  return [baseUnit];
}

function emptyItemRow(): BillItemDraft {
  return {
    key: crypto.randomUUID(),
    ingredientId: '',
    inputUnit: 'KILOGRAMS',
    itemName: '',
    quantity: '1',
    unitLabel: 'KG',
    unitPrice: '',
  };
}

export function PurchasesPage({ embedded = false }: { embedded?: boolean }) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [billIdemKey, setBillIdemKey] = useState(() => newIdempotencyKey());
  const [supplierId, setSupplierId] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [billDate, setBillDate] = useState(todayIsoDate());
  const [items, setItems] = useState<BillItemDraft[]>([emptyItemRow()]);
  const [initialPayAmount, setInitialPayAmount] = useState('');
  const [initialPayMethod, setInitialPayMethod] = useState<PaymentMethod>('CASH');
  const [formError, setFormError] = useState<string | null>(null);

  const [detailBillId, setDetailBillId] = useState<string | null>(null);

  const [payBill, setPayBill] = useState<PurchaseBill | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('UPI');
  const [payDate, setPayDate] = useState(todayIsoDate());

  const [returnBillId, setReturnBillId] = useState<string | null>(null);
  const [selectedReturnItemId, setSelectedReturnItemId] = useState('');
  const [returnQty, setReturnQty] = useState('');
  const [returnInputUnit, setReturnInputUnit] = useState<UnitType>('KILOGRAMS');
  const [returnAmount, setReturnAmount] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const [returnDate, setReturnDate] = useState(todayIsoDate());
  const [returnError, setReturnError] = useState<string | null>(null);

  const suppliersQuery = useQuery({
    queryKey: ['suppliers-active'],
    queryFn: () => apiRequest<Supplier[]>('/purchases/suppliers?isActive=true&limit=100'),
  });

  const billsQuery = useQuery({
    queryKey: ['purchase-bills', page],
    queryFn: () =>
      apiRequest<PurchaseBill[], { page: number; totalPages: number; total: number }>(
        `/purchases/bills?page=${page}&limit=20`,
      ),
  });

  const detailBillQuery = useQuery({
    queryKey: ['purchase-bill-detail', detailBillId ?? returnBillId],
    enabled: Boolean(detailBillId || returnBillId),
    queryFn: () => apiRequest<PurchaseBill>(`/purchases/bills/${detailBillId ?? returnBillId}`),
  });

  const suppliers = suppliersQuery.data?.data ?? [];
  const ingredients: IngredientSummary[] = [];
  const ingredientMap = new Map<string, IngredientSummary>();
  const bills = billsQuery.data?.data ?? [];

  const grandTotalPreview = items.reduce((sum, row) => {
    const q = Number(row.quantity);
    const p = Number(row.unitPrice);
    if (Number.isNaN(q) || Number.isNaN(p) || q < 0 || p < 0) return sum;
    return sum + q * p;
  }, 0);

  const createBillMutation = useMutation({
    mutationFn: () =>
      apiRequest<PurchaseBill>('/purchases/bills', {
        method: 'POST',
        idempotencyKey: billIdemKey,
        body: JSON.stringify({
          supplierId: supplierId || suppliers[0]?.id,
          billNumber: billNumber.trim(),
          billDate,
          items: items.map((row) => ({
            ingredientId: row.ingredientId || null,
            inputUnit: row.ingredientId ? row.inputUnit : null,
            itemName: row.itemName.trim(),
            quantity: row.quantity,
            unitLabel: row.unitLabel.trim(),
            unitPrice: row.unitPrice,
          })),
          ...(initialPayAmount && Number(initialPayAmount) > 0
            ? {
                initialPayment: {
                  amount: initialPayAmount,
                  paymentDate: billDate,
                  paymentMethod: initialPayMethod,
                },
              }
            : {}),
        }),
      }),
    onSuccess: () => {
      showToast('Purchase bill saved and inventory updated');
      setCreateOpen(false);
      setBillIdemKey(newIdempotencyKey());
      setBillNumber('');
      setItems([emptyItemRow()]);
      setInitialPayAmount('');
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ['purchase-bills'] });
      void queryClient.invalidateQueries({ queryKey: ['suppliers-active'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory-transactions'] });
    },
    onError: (err) => {
      const msg = getApiErrorMessage(err, 'Failed to create bill');
      setFormError(msg);
      showToast(msg, 'error');
    },
  });

  const payMutation = useMutation({
    mutationFn: () =>
      apiRequest<PurchaseBill>(`/purchases/bills/${payBill!.id}/payments`, {
        method: 'POST',
        idempotencyKey: newIdempotencyKey(),
        body: JSON.stringify({
          amount: payAmount,
          paymentDate: payDate,
          paymentMethod: payMethod,
        }),
      }),
    onSuccess: () => {
      showToast('Supplier payment recorded');
      setPayBill(null);
      setPayAmount('');
      void queryClient.invalidateQueries({ queryKey: ['purchase-bills'] });
      void queryClient.invalidateQueries({ queryKey: ['purchase-bill-detail'] });
    },
    onError: (err) => {
      showToast(getApiErrorMessage(err, 'Payment failed'), 'error');
    },
  });

  const returnMutation = useMutation({
    mutationFn: (payload: {
      billId: string;
      ingredientId: string | null;
      returnQuantity: string | null;
      inputUnit: UnitType | null;
    }) =>
      apiRequest<PurchaseBill>(`/purchases/bills/${payload.billId}/returns`, {
        method: 'POST',
        idempotencyKey: newIdempotencyKey(),
        body: JSON.stringify({
          returnDate,
          returnAmount,
          ingredientId: payload.ingredientId,
          returnQuantity: payload.returnQuantity,
          inputUnit: payload.inputUnit,
          reason: returnReason.trim(),
        }),
      }),
    onSuccess: () => {
      showToast('Purchase return recorded');
      setReturnBillId(null);
      setSelectedReturnItemId('');
      setReturnQty('');
      setReturnAmount('');
      setReturnReason('');
      setReturnError(null);
      void queryClient.invalidateQueries({ queryKey: ['purchase-bills'] });
      void queryClient.invalidateQueries({ queryKey: ['purchase-bill-detail'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory-transactions'] });
    },
    onError: (err) => {
      const msg = getApiErrorMessage(err, 'Return failed');
      setReturnError(msg);
      showToast(msg, 'error');
    },
  });

  const updateRow = (key: string, patch: Partial<BillItemDraft>) => {
    setItems((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const handleSelectIngredient = (rowKey: string, nextIngId: string) => {
    const ing = ingredientMap.get(nextIngId);
    if (!ing) {
      updateRow(rowKey, { ingredientId: '' });
      return;
    }
    updateRow(rowKey, {
      ingredientId: ing.id,
      inputUnit: ing.baseUnit,
      unitLabel: ing.customUnitName ?? ing.baseUnit,
      itemName: ing.name,
      unitPrice: Number(ing.lastUnitCost) > 0 ? ing.lastUnitCost : '',
    });
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    for (const row of items) {
      if (!row.itemName.trim()) {
        setFormError('Every purchase item requires an item name.');
        return;
      }
      if (Number(row.quantity) <= 0 || Number.isNaN(Number(row.quantity))) {
        setFormError('Every purchase item quantity must be greater than 0.');
        return;
      }
      if (Number(row.unitPrice) < 0 || Number.isNaN(Number(row.unitPrice)) || row.unitPrice === '') {
        setFormError('Every purchase item requires a valid non-negative unit price.');
        return;
      }
    }
    if (initialPayAmount && Number(initialPayAmount) > grandTotalPreview) {
      setFormError('Initial payment cannot exceed bill total.');
      return;
    }
    createBillMutation.mutate();
  };

  const activeReturnBill = detailBillQuery.data?.data;
  const returnItems = activeReturnBill?.items ?? [];
  const selectedReturnItem =
    returnItems.find((i) => i.id === selectedReturnItemId) ?? returnItems[0];

  const previouslyReturnedForIngredient = selectedReturnItem?.ingredientId
    ? (activeReturnBill?.returns ?? [])
        .filter((r) => r.ingredientId === selectedReturnItem.ingredientId)
        .reduce((sum, r) => sum + Number(r.returnQuantity ?? 0), 0)
    : 0;

  const maxReturnQty = selectedReturnItem
    ? Math.max(0, Number(selectedReturnItem.quantity) - previouslyReturnedForIngredient)
    : 0;

  const handleReturnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setReturnError(null);
    if (!activeReturnBill) return;

    if (Number(returnAmount) <= 0 || Number(returnAmount) > Number(activeReturnBill.outstandingBalance)) {
      setReturnError(
        `Return amount must be between ₹0.01 and ${formatCurrency(activeReturnBill.outstandingBalance)}.`,
      );
      return;
    }

    if (selectedReturnItem?.ingredientId) {
      const rq = Number(returnQty);
      if (!returnQty || Number.isNaN(rq) || rq <= 0) {
        setReturnError('Return quantity is required for inventory-linked items.');
        return;
      }
      if (rq > maxReturnQty) {
        setReturnError(`Return quantity (${rq}) exceeds remaining returnable quantity (${maxReturnQty}).`);
        return;
      }
    }

    returnMutation.mutate({
      billId: activeReturnBill.id,
      ingredientId: selectedReturnItem?.ingredientId ?? null,
      returnQuantity: selectedReturnItem?.ingredientId ? returnQty : null,
      inputUnit: selectedReturnItem?.ingredientId ? returnInputUnit : null,
    });
  };

  const totalBilled = bills.reduce((s, b) => s + Number(b.totalAmount || 0), 0);
  const totalDue = bills.reduce((s, b) => s + Number(b.outstandingBalance || 0), 0);

  const newBillButton = (
    <button
      type="button"
      onClick={() => {
        setBillIdemKey(newIdempotencyKey());
        setFormError(null);
        if (!billNumber) {
          setBillNumber(`BILL-${todayIsoDate().replace(/-/g, '')}-${bills.length + 1}`);
        }
        setCreateOpen(true);
      }}
      className="btn-primary"
    >
      <Plus className="h-4 w-4" />
      <span>New Bill</span>
    </button>
  );

  return (
    <div className="space-y-4">
      {!embedded ? (
        <PageHeader title="Purchases" actions={newBillButton} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {bills.length > 0 ? (
            <span className="text-xs font-medium text-ember-muted">
              {bills.length} bill{bills.length === 1 ? '' : 's'} recorded
            </span>
          ) : (
            <span />
          )}
          {newBillButton}
        </div>
      )}

      {bills.length > 0 && (
        <div className="card-surface grid grid-cols-3 divide-x divide-ember-border/60 overflow-hidden rounded-2xl text-center">
          <div className="bg-[#FAF7F2] p-3">
            <p className="text-[11px] font-medium text-ember-muted">Bills</p>
            <p className="num-cell mt-0.5 text-lg font-semibold text-ember-text">{bills.length}</p>
          </div>
          <div className="bg-ember-card p-3">
            <p className="text-[11px] font-medium text-ember-muted">Total</p>
            <p className="num-cell mt-0.5 truncate text-sm font-semibold text-ember-text sm:text-base">
              {formatCurrency(totalBilled)}
            </p>
          </div>
          <div className="bg-[#D49A53]/10 p-3">
            <p className="text-[11px] font-medium text-ember-muted">Balance Due</p>
            <p className="num-cell mt-0.5 truncate text-sm font-semibold text-ember-primary sm:text-base">
              {formatCurrency(totalDue)}
            </p>
          </div>
        </div>
      )}

      {billsQuery.isLoading && <LoadingState />}
      {billsQuery.isError && <ErrorState message="Failed to load purchase bills" />}
      {!billsQuery.isLoading && bills.length === 0 && (
        <EmptyState title="No purchase bills yet" description="Add your first supplier purchase bill." />
      )}

      {bills.length > 0 && (
        <>
          {/* Mobile Card List */}
          <div className="space-y-3 md:hidden">
            {bills.map((b) => (
              <div key={b.id} className="card-surface space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-ember-text">{b.supplier.name}</p>
                    <p className="text-xs text-ember-muted">
                      Bill #{b.billNumber} · {formatDateDisplay(b.billDate)}
                    </p>
                  </div>
                  <StatusBadge
                    status={b.status}
                    tone={b.status === 'PAID' ? 'green' : b.status === 'PARTIAL' ? 'amber' : 'red'}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-lg bg-ember-bg p-2.5 text-xs">
                  <div>
                    <p className="text-ember-muted">Total</p>
                    <p className="num-cell font-semibold">{formatCurrency(b.totalAmount)}</p>
                  </div>
                  <div>
                    <p className="text-ember-muted">Paid</p>
                    <p className="num-cell font-semibold text-ember-success">{formatCurrency(b.totalPaid)}</p>
                  </div>
                  <div>
                    <p className="text-ember-muted">Due</p>
                    <p className="num-cell font-bold text-ember-primary">
                      {formatCurrency(b.outstandingBalance)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setDetailBillId(b.id)}
                    className="btn-sm-secondary flex-1"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>View</span>
                  </button>
                  {b.status !== 'PAID' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setPayBill(b);
                          setPayAmount(b.outstandingBalance);
                        }}
                        className="btn-sm-primary flex-1"
                      >
                        Pay
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReturnError(null);
                          setSelectedReturnItemId('');
                          setReturnQty('');
                          setReturnAmount('');
                          setReturnReason('');
                          setReturnBillId(b.id);
                        }}
                        className="btn-sm-secondary flex-1"
                      >
                        Return
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="card-surface hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="table-header">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Bill #</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3 text-right">Items</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Returned</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ember-border/60">
                {bills.map((b) => (
                  <tr key={b.id} className="table-row">
                    <td className="px-4 py-3">{formatDateDisplay(b.billDate)}</td>
                    <td className="px-4 py-3 font-semibold">{b.billNumber}</td>
                    <td className="px-4 py-3">{b.supplier.name}</td>
                    <td className="num-cell px-4 py-3 text-right">{b._count?.items ?? '—'}</td>
                    <td className="num-cell px-4 py-3 text-right font-semibold">{formatCurrency(b.totalAmount)}</td>
                    <td className="num-cell px-4 py-3 text-right text-ember-success">{formatCurrency(b.totalPaid)}</td>
                    <td className="num-cell px-4 py-3 text-right text-ember-muted">{formatCurrency(b.totalReturned)}</td>
                    <td className="num-cell px-4 py-3 text-right font-bold text-ember-primary">
                      {formatCurrency(b.outstandingBalance)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        status={b.status}
                        tone={b.status === 'PAID' ? 'green' : b.status === 'PARTIAL' ? 'amber' : 'red'}
                      />
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5">
                      <button
                        type="button"
                        onClick={() => setDetailBillId(b.id)}
                        className="btn-sm-secondary"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>View</span>
                      </button>
                      {b.status !== 'PAID' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setPayBill(b);
                              setPayAmount(b.outstandingBalance);
                            }}
                            className="btn-sm-primary"
                          >
                            Pay
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReturnError(null);
                              setSelectedReturnItemId('');
                              setReturnQty('');
                              setReturnAmount('');
                              setReturnReason('');
                              setReturnBillId(b.id);
                            }}
                            className="btn-sm-secondary"
                          >
                            Return
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={billsQuery.data?.meta?.page ?? 1}
            totalPages={billsQuery.data?.meta?.totalPages ?? 1}
            total={billsQuery.data?.meta?.total ?? bills.length}
            onPageChange={setPage}
          />
        </>
      )}

      {/* New Multi-Item Purchase Bill Modal */}
      <Modal open={createOpen} title="New Purchase Bill" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-ember-accent bg-ember-primary/10 px-3 py-2 text-xs font-semibold text-ember-primary">
              {formError}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold">Supplier *</label>
              <select
                value={supplierId || suppliers[0]?.id || ''}
                onChange={(e) => setSupplierId(e.target.value)}
                className="input-field mt-1 w-full"
                required
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold">Bill Number *</label>
              <input
                type="text"
                value={billNumber}
                onChange={(e) => setBillNumber(e.target.value)}
                className="input-field mt-1 w-full"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold">Bill Date *</label>
              <input
                type="date"
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
                className="input-field mt-1 w-full"
                required
              />
            </div>
          </div>

          <div className="space-y-3 border-t border-ember-border pt-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-ember-text">Bill Items ({items.length})</h3>
              <button
                type="button"
                onClick={() => setItems((prev) => [...prev, emptyItemRow()])}
                className="btn-sm-secondary"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Item Row</span>
              </button>
            </div>

            {items.map((row, idx) => {
              const linkedIng = ingredientMap.get(row.ingredientId);
              const unitOpts = linkedIng ? compatibleUnitsFor(linkedIng.baseUnit) : null;
              const linePreview = (Number(row.quantity) || 0) * (Number(row.unitPrice) || 0);

              return (
                <div
                  key={row.key}
                  className="rounded-xl border border-ember-border bg-ember-bg p-3 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs font-bold text-ember-muted">
                    <span>
                      Item #{idx + 1}
                      {linePreview > 0 && (
                        <span className="ml-2 font-semibold text-ember-success">
                          · {formatCurrency(linePreview)}
                        </span>
                      )}
                    </span>
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((r) => r.key !== row.key))}
                        className="inline-flex items-center gap-1 text-ember-primary hover:underline"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>

                  <div className={`grid gap-2 ${ingredients.length > 0 ? 'sm:grid-cols-2' : ''}`}>
                    <div>
                      <label className="block text-[11px] font-semibold text-ember-muted">
                        Item Name *
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Ponni Rice, Cooking Oil"
                        value={row.itemName}
                        onChange={(e) => updateRow(row.key, { itemName: e.target.value })}
                        className="input-field mt-1 w-full"
                        required
                      />
                    </div>
                    {ingredients.length > 0 && (
                      <div>
                        <label className="block text-[11px] font-semibold text-ember-muted">
                          Add to Stock (Optional)
                        </label>
                        <select
                          value={row.ingredientId}
                          onChange={(e) => handleSelectIngredient(row.key, e.target.value)}
                          className="input-field mt-1 w-full"
                        >
                          <option value="">Not linked to stock</option>
                          {ingredients.map((ing) => (
                            <option key={ing.id} value={ing.id}>
                              {ing.name} ({ing.baseUnit})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-ember-muted">Qty *</label>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.001"
                        min="0.001"
                        value={row.quantity}
                        onChange={(e) => updateRow(row.key, { quantity: e.target.value })}
                        className="input-field mt-1 w-full"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-ember-muted">Unit *</label>
                      {unitOpts ? (
                        <select
                          value={row.inputUnit}
                          onChange={(e) =>
                            updateRow(row.key, {
                              inputUnit: e.target.value as UnitType,
                              unitLabel: e.target.value,
                            })
                          }
                          className="input-field mt-1 w-full"
                        >
                          {unitOpts.map((u) => (
                            <option key={u} value={u}>{u}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={row.unitLabel}
                          onChange={(e) => updateRow(row.key, { unitLabel: e.target.value })}
                          className="input-field mt-1 w-full"
                          required
                        />
                      )}
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-ember-muted">
                        Price (₹) *
                      </label>
                      <input
                        type="number" inputMode="decimal"
                        step="0.01"
                        min="0"
                        value={row.unitPrice}
                        onChange={(e) => updateRow(row.key, { unitPrice: e.target.value })}
                        className="input-field mt-1 w-full"
                        required
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between rounded-xl border border-ember-border bg-ember-cream/40 px-4 py-3">
            <span className="text-sm font-bold text-ember-text">Estimated Bill Grand Total</span>
            <span className="num-cell text-lg font-bold text-ember-primary">
              {formatCurrency(grandTotalPreview)}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 border-t border-ember-border pt-3">
            <div>
              <label className="block text-xs font-semibold">
                Initial Payment (Leave blank for full Credit)
              </label>
              <input
                type="number" inputMode="decimal"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={initialPayAmount}
                onChange={(e) => setInitialPayAmount(e.target.value)}
                className="input-field mt-1 w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold">Payment Method</label>
              <select
                value={initialPayMethod}
                onChange={(e) => setInitialPayMethod(e.target.value as PaymentMethod)}
                className="input-field mt-1 w-full"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>{pm}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button
              type="submit"
              disabled={createBillMutation.isPending || suppliers.length === 0}
              className="btn-primary"
            >
              {createBillMutation.isPending ? 'Saving...' : 'Save Bill'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Bill Details Modal */}
      <Modal
        open={Boolean(detailBillId)}
        title={`Purchase Bill Details: ${activeReturnBill?.billNumber ?? ''}`}
        onClose={() => setDetailBillId(null)}
      >
        {detailBillQuery.isLoading && <LoadingState />}
        {activeReturnBill && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-ember-border bg-ember-cream/25 p-3">
              <div>Supplier: <strong>{activeReturnBill.supplier.name}</strong></div>
              <div>Date: <strong>{formatDateDisplay(activeReturnBill.billDate)}</strong></div>
              <div>Total: <strong>{formatCurrency(activeReturnBill.totalAmount)}</strong></div>
              <div>Outstanding: <strong className="text-ember-primary">{formatCurrency(activeReturnBill.outstandingBalance)}</strong></div>
            </div>

            <div>
              <h4 className="mb-2 font-bold">Line Items</h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="table-header">
                    <tr>
                      <th className="px-2 py-2">Item</th>
                      <th className="px-2 py-2 text-right">Qty</th>
                      <th className="px-2 py-2 text-right">Unit Price</th>
                      <th className="px-2 py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ember-border/60">
                    {(activeReturnBill.items ?? []).map((it) => (
                      <tr key={it.id}>
                        <td className="px-2 py-2 font-semibold">
                          {it.itemName} {it.ingredientId ? <StatusBadge status="Stock Linked" tone="green" /> : null}
                        </td>
                        <td className="num-cell px-2 py-2 text-right">{formatQty(it.quantity)} {it.unitLabel}</td>
                        <td className="num-cell px-2 py-2 text-right">{formatCurrency(it.unitPrice)}</td>
                        <td className="num-cell px-2 py-2 text-right font-bold">{formatCurrency(it.lineTotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Pay Bill Modal */}
      <Modal open={Boolean(payBill)} title={`Pay Bill ${payBill?.billNumber ?? ''}`} onClose={() => setPayBill(null)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            payMutation.mutate();
          }}
          className="space-y-4"
        >
          <p className="text-sm">
            Outstanding Balance: <strong>{formatCurrency(payBill?.outstandingBalance)}</strong>
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <input type="number" inputMode="decimal" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="input-field" required />
            <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="input-field" required />
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)} className="input-field">
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm} value={pm}>{pm}</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPayBill(null)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={payMutation.isPending} className="btn-primary">Record Payment</button>
          </div>
        </form>
      </Modal>

      {/* Purchase Return Modal */}
      <Modal
        open={Boolean(returnBillId)}
        title={`Return Items on ${activeReturnBill?.billNumber ?? ''}`}
        onClose={() => setReturnBillId(null)}
      >
        {detailBillQuery.isLoading ? (
          <LoadingState />
        ) : (
          <form onSubmit={handleReturnSubmit} className="space-y-4">
            {returnError && (
              <div className="rounded-lg border border-ember-accent bg-ember-primary/10 px-3 py-2 text-xs font-semibold text-ember-primary">
                {returnError}
              </div>
            )}

            {returnItems.length > 0 && (
              <div>
                <label className="block text-xs font-semibold">Select Purchase Item</label>
                <select
                  value={selectedReturnItem?.id ?? ''}
                  onChange={(e) => {
                    setSelectedReturnItemId(e.target.value);
                    const nextItem = returnItems.find((i) => i.id === e.target.value);
                    if (nextItem?.ingredientId) {
                      const ing = ingredientMap.get(nextItem.ingredientId);
                      if (ing) setReturnInputUnit(ing.baseUnit);
                    }
                  }}
                  className="input-field mt-1 w-full"
                >
                  {returnItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.itemName} (Purchased: {formatQty(it.quantity)} {it.unitLabel})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {selectedReturnItem?.ingredientId && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold">
                    Return Quantity * (Max: {formatQty(maxReturnQty)})
                  </label>
                  <input
                    type="number" inputMode="decimal"
                    step="0.001"
                    min="0.001"
                    value={returnQty}
                    onChange={(e) => setReturnQty(e.target.value)}
                    className="input-field mt-1 w-full"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold">Return Unit</label>
                  <select
                    value={returnInputUnit}
                    onChange={(e) => setReturnInputUnit(e.target.value as UnitType)}
                    className="input-field mt-1 w-full"
                  >
                    {compatibleUnitsFor(
                      ingredientMap.get(selectedReturnItem.ingredientId)?.baseUnit ?? 'KILOGRAMS',
                    ).map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold">
                  Return Amount (₹) * (Max: {formatCurrency(activeReturnBill?.outstandingBalance)})
                </label>
                <input
                  type="number" inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  value={returnAmount}
                  onChange={(e) => setReturnAmount(e.target.value)}
                  className="input-field mt-1 w-full"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold">Return Date *</label>
                <input
                  type="date"
                  value={returnDate}
                  onChange={(e) => setReturnDate(e.target.value)}
                  className="input-field mt-1 w-full"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold">Return Reason *</label>
              <input
                type="text"
                placeholder="Reason for return"
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                className="input-field mt-1 w-full"
                required
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReturnBillId(null)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={returnMutation.isPending} className="btn-primary">
                Record Return
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
